# Workforce workday and location tracking

## Implemented behavior

- Users can sign in and access their normal role-authorized features at any time. From 08:00 on a scheduled workday, the app displays a non-blocking check-in prompt. Salespeople check in by starting their daily route; other active, non-admin employees use the attendance check-in action. Check-in does not gate system access. Admin accounts are not clocked as employees.
- Clock-in is available only during scheduled hours. Off-days do not require a check-in. Sales feature access does not depend on attendance status; GPS location sharing still requires an active salesperson workday and separate consent.
- Schedule is Africa/Nairobi: Monday–Friday 08:00–17:00; Saturday 08:00–13:00. Sunday is not scheduled. HR or Admin records the applicable Kenyan public holidays and declared national/company off-days in HR → Attendance. Dates are not hard-coded because gazetted dates may change.
- Location sharing is optional and separate from clock-in. A salesperson explicitly checks the notice, grants browser permission, and manually starts sharing for each workday. Stopping sharing or withdrawing consent immediately prevents subsequent location uploads. Consent is versioned and audited.
- Only actual browser GPS positions are stored. The server validates salesperson identity, active payroll employee link, workday ownership, consent, accuracy, age, rate and schedule. Positions are not interpolated. Admin's live panel hides coordinates for stopped/not-sharing sessions and marks delayed updates as stale.
- Location history is limited to records made after a recorded sharing start and retained for 30 days by default. Admin can set a 7–365 day retention period and GPS/update thresholds. Scheduled cleanup deletes expired coordinate rows; consent and HR attendance records are kept.
- HR's Attendance page shows recorded work sessions, scheduled end, elapsed hours and employment type for monthly review. This is an attendance source for HR's payroll process; it does not silently alter salary amounts or automatically infer absence from GPS.
- Admin's Sales → Trip Tracking retains visit history and adds live workday locations/history. A database Realtime publication is added when available; the screen also refreshes every 10 seconds to recover after disconnection.

## Privacy and browser constraints

Location identifies a person and their movements under Kenya's [Data Protection Act](https://kenyalaw.org/akn/ke/act/2019/24/eng%402022-12-31). The employee receives the purpose, recipients, work-hour limit, retention period, and stop/withdraw controls before sharing. Do not treat app login or attendance as location consent. The Admin map uses OpenStreetMap embeds; when shown, the browser sends the displayed map bounds and marker coordinates to OpenStreetMap. Browser geolocation is foreground-capable; a browser may pause when a phone is locked, suspended, offline, or the page closes. The interface reports stale/no-fix states and never fabricates a route. Reliable background tracking requires a separately reviewed native app and platform permissions.

Before production use, CHARM's privacy owner should approve the employee notice, lawful basis, access list, retention period, and any required data-protection impact assessment. Section 31 of the Act requires a DPIA before processing likely to create high risk; location data is identifying personal data. Keep a current HR-maintained holiday/off-day calendar. Kenya's [Public Holidays Act](https://kenyalaw.org/akn/ke/act/1912/21) allows additional or substituted Gazette holidays, which is why the calendar is maintained from current declarations rather than relying only on code constants.

## Database deployment

1. Confirm migrations through `202612030114` are applied to the intended Supabase project.
2. Apply `supabase/migrations/202612030115_employee_workday_location_tracking.sql` using the project's existing Supabase migration workflow. With the Supabase CLI installed and project linked, from the repository root run `npm exec supabase -- db push` (or apply the migration in Supabase SQL Editor in migration order).
3. Confirm `pg_cron` is enabled. The migration schedules `charm-workforce-session-close` every minute and `charm-location-retention-cleanup` daily at 02:15 UTC when `pg_cron` is available. If it is not enabled, configure these SQL calls in Supabase Cron:
   - `select charm.workforce_close_sessions();` every minute.
   - `select charm.cleanup_employee_location_history();` daily at 02:15 UTC.
4. Confirm `charm.location_points` is included in `supabase_realtime`; the migration attempts to add it. The table's existing RLS permits an employee's own points and Admin's points only.
5. Deploy the frontend normally. Geolocation requires HTTPS (localhost is permitted for development). No service-role key or external map key is used in the browser; map tiles use OpenStreetMap.

## Permission boundaries

- Existing `workdays` and `location_points` RLS remains owner-or-exact-Admin. HR receives work-session summaries through `hr_work_sessions_list`, not coordinates.
- New consent/preferences, calendar, session, and settings tables have RLS enabled and no direct write grants. State changes go through fixed-search-path RPCs.
- Location-history/live/settings RPCs check exact Admin; HR can maintain the schedule calendar and view work session summaries.
- `location_batch` requires an authenticated salesperson, active linked employee, active workday, current explicit consent, accurate recent GPS, allowed time, and server-side update/movement thresholds.

## Operational verification

After migration, verify with one Admin, one full-time salesperson, one part-time salesperson, one HR account, and one non-sales employee:

1. Users can enter role-authorized workspaces at any time. During scheduled hours, the non-blocking check-in prompt starts today's route for salespeople and records attendance for other employees; GPS consent is not required to check in.
2. Location cannot upload until consent, browser permission, and manual start. Stop/withdraw prevents later uploads; another user cannot read their coordinates.
3. Admin sees only a consenting active share as a current point, sees stale/stopped states clearly, and can filter recorded history by date and salesperson.
4. HR sees the session hours and declared off-days, but not coordinates. Part-time sales remains excluded from payroll slips by the existing payroll guard.
5. Verify weekday and Saturday cutoffs; RPC uploads are rejected at/after the configured end and stored session end is exactly 17:00 or 13:00 Nairobi time.
6. Verify retention cleanup with an approved test row older than the configured retention. Never use a real employee's live coordinates as test data.

The SQL migration is prepared in the repository; it is not applied to the remote Supabase project by this code change.
