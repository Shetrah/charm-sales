import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './lib/supabase';

// Minimum gap between full-scope invalidations triggered by the polling interval.
// Realtime DB events (from Supabase channel) still fire immediately.
// 60 seconds means the background poll refreshes once per minute, not every 10s.
// Individual queries that need fresher data set their own refetchInterval.
const POLL_INTERVAL_MS = 60_000;
// Debounce window: coalesce multiple rapid events into one invalidation pass.
const DEBOUNCE_MS = 500;

export function useLiveUpdates(scope: string) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let includeTrendOnNext = false;

    const flush = () => {
      timer = undefined;
      const withTrend = includeTrendOnNext;
      includeTrendOnNext = false;
      qc.invalidateQueries({
        predicate: q =>
          q.queryKey[0] === scope &&
          (withTrend || q.queryKey[1] !== 'trend'),
      });
    };

    // Coalesce: schedule at most one flush per DEBOUNCE_MS window.
    const schedule = (withTrend = false) => {
      if (document.visibilityState !== 'visible') return;
      includeTrendOnNext ||= withTrend;
      if (!timer) timer = setTimeout(flush, DEBOUNCE_MS);
    };

    // Realtime channel: fires immediately on DB changes (debounce still applies).
    const channel =
      import.meta.env.VITE_REALTIME_ENABLED === 'false'
        ? null
        : supabase
            .channel(`workspace-${scope}`)
            .on('postgres_changes', { event: '*', schema: 'charm' }, payload =>
              schedule(payload.table === 'orders'),
            )
            .subscribe(status => setConnected(status === 'SUBSCRIBED'));

    // Background poll at POLL_INTERVAL_MS (60s) instead of every 10s.
    const interval = setInterval(() => schedule(), POLL_INTERVAL_MS);

    // Resume on tab visibility change but don't hammer — just schedule.
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      if (channel) supabase?.removeChannel(channel);
    };
  }, [scope, qc]);

  return connected;
}
