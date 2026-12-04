# CHARM location tracking and playback

## Architecture

Live monitoring and historical playback use the existing `charm.workdays` and `charm.location_points` records. The migration adds `charm.employee_location_sessions`, which represents each explicit start/stop sharing interval and links points to that interval. Existing consented points are backfilled into a session per workday; unconsented legacy points are not exposed in the playback functions.

Every GPS event keeps its UUID `submission_key`, device capture time (`recorded_at`), server receipt time (`received_at`), GPS accuracy, workday ID, session ID, and session sequence. The UUID makes retries idempotent. Historical upload retries are accepted only when the original timestamp falls inside a recorded consented session and within the configured retention window. A consent withdrawal closes the session and clears the device queue in the employee UI. The database is the source of truth; the browser queue is a temporary offline retry buffer.

The browser watches location only while an eligible salesperson has an active workday, has explicitly started sharing, has granted browser location permission, and the tab remains active. GPS points are saved as they arrive. If a request fails, points and their original timestamps are queued locally and retried when connectivity returns. Browser location is not guaranteed while the tab is closed, suspended, or the phone is locked.

The Admin Sales Trip Tracking workspace separates **Live monitoring** from **Historical playback**. Live mode subscribes to saved `location_points` inserts and also refreshes every 30 seconds to recover missed updates. Playback fetches a bounded, paginated session list, then retrieves points for only the selected session. The playback map draws actual GPS coordinates on OpenStreetMap tiles. Gaps over five minutes break the drawn trail and are marked. Straight segments between samples are approximate recorded trails, not verified road paths. Playback has play/pause, stop/reset, previous/next point, timeline scrubbing, 0.5× through 16× speed, marker follow, timestamp, coordinates, and GPS accuracy.

## Permissions and privacy

The database requires both the Admin role and an explicit user capability for each administrative action:

- `location_tracking.view_live` — live map and live updates.
- `location_tracking.view_history` — session search and playback.
- `location_tracking.manage_settings` — retention and collection settings.

These capabilities are assignable in **Settings → Role Management**. An admin can grant or remove only the three location capabilities on their own account; other capabilities remain protected by the existing self-change rule. Direct `location_points` reads and Realtime change events are covered by RLS as well as the secure RPC checks. Session retrieval and playback calls are audited without copying coordinates into audit details.

Only active salespeople with an active payroll employee record can start location sharing. Consent is explicit and can be withdrawn. Uploads must match a consented workday session, and records expire based on their original GPS capture time. Retention defaults to 30 days and can be configured from 7 to 365 days by an admin with the settings capability. The scheduled `charm.cleanup_employee_location_history()` job deletes expired GPS points and empty expired sessions.

## Database API

- `charm.employee_location_sharing(boolean)` starts or closes the current workday's location session.
- `charm.location_batch(bigint,jsonb)` persists an idempotent batch and accepts delayed uploads whose original timestamps fall within the session.
- `charm.admin_sales_location_sessions(date,date,bigint,text,integer,integer)` returns a date-bounded, salesperson-searchable, paginated session summary.
- `charm.admin_sales_location_playback(bigint,integer,integer)` returns a bounded chronological page for one session.
- Existing `charm.admin_live_sales_locations()` supplies the current live snapshot. It now returns capture and synchronization timestamps, employee photo path and territory.

The legacy `admin_sales_location_history` endpoint remains for compatibility and now also requires the history capability.

## Deploy

1. Apply `supabase/migrations/202612040001_location_history_playback.sql` after the existing tracking migration `202612030115_employee_workday_location_tracking.sql`. With the Supabase CLI linked to the intended project, run `npx supabase db push`. For a manual deployment, run the new migration file in the Supabase SQL Editor as one transaction.
2. Deploy the web application using the normal project build and hosting process. No Edge Function or service-role key is required for GPS ingestion or playback.
3. In the Admin sidebar, open **Settings → Role Management**, select the intended administrator, and enable only the required location capabilities. An admin selecting their own account can grant these three location capabilities directly.
4. Confirm Supabase Realtime includes the `charm.location_points` table in the `supabase_realtime` publication. The migration attempts to add it when `pg_cron`/publication privileges are available; if the notice says it could not, enable the table in Supabase Realtime settings.
5. Confirm Supabase Cron runs `charm.workforce_close_sessions()` every minute and `charm.cleanup_employee_location_history()` daily. The existing tracking migration schedules these when `pg_cron` is installed. Otherwise, add those two schedules in Supabase Cron.

## Operational notes

- Existing GPS points and business records are preserved; the migration adds session links and backfills only consented history.
- The browser temporarily queues up to 5,000 points per signed-in employee in local storage. If browser storage is unavailable or cleared before a retry, that unsynchronized data cannot be recovered from Supabase.
- OSM tiles are loaded on demand for the selected playback area. OpenStreetMap attribution is displayed in the map legend.
- The server bounds session listing to 30 sessions per page and one playback fetch to 5,000 points. Normal one-day sessions are expected to fit in one fetch; unusually long sessions can be loaded through additional RPC pages.
- GPS quality and availability depend on the employee's device, location permission, network, and browser lifecycle. No route is interpolated across a missing-data gap.
