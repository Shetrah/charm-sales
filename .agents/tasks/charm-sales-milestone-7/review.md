# Milestone 7: Sidebar fix, employment classification, mandatory password change, trend charts

Milestone 7 delivers four independent features onto the admin and salesperson portal: a desktop sidebar layout fix that pins the sidebar via `position: fixed`, employment type classification for salespersons (with a payroll guard trigger), a mandatory password-change gate for newly provisioned staff, and a 6-month sales trend chart on the AdminDashboard. All changes are confined to the 12 files specified in the task; TypeScript compilation and the production build both exit cleanly (tsc exit 0, build exit 0, 2438 modules). No new npm packages were added.

**Watch for:** (confirmed) The employment-type filter in AdminHROverview hides non-salesperson staff when "Full-time" or "Part-time" is selected, because those rows have `employment_type = null`; (confirmed) `must_change_password` is set silently and non-fatally in the Edge Function — a network hiccup during provisioning leaves the flag unset with no alert; (confirmed) the HR Directory table lost the Staff Code and Phone columns, which is a behavior change not mentioned in the task spec.

**Verdict**: NEEDS_CHANGES

---

## High-level view

The sidebar fix is a one-line addition to `charm-redesign.css` coupled with the removal of a conflicting `position: sticky` override in `admin-executive.css`. Both sides of the conflict are addressed in the same commit, so the fix is complete.

The employment classification feature spans a migration, two admin components, and CSS. The database side is well-guarded: the column has a check constraint, `update_staff` validates the value before writing it, and the payroll trigger blocks part-time inserts at the DB level. The UI side has a filtering gap: the All/Full-time/Part-time buttons in AdminHROverview filter the full directory, not just salesperson rows, so selecting "Full-time" silently hides all admins, finance officers, and logistics managers.

The mandatory password-change gate is architecturally sound. The flag is set server-side by the Edge Function using the service role key, cleared only after the auth password update succeeds, and the interception in `Workspace` runs before the route tree renders. The weak point is the silent `try/catch` around the flag-set in `add-staff` — if the write fails, the new staff member logs in without being prompted to change their password, and no error propagates to the calling admin.

The HR Directory table dropped the Staff Code and Phone columns in this diff and replaced them with the employment type column. The task spec does not mention removing those columns; this is an unspecified behavior change.

---

<details>
<summary>Issues (3)</summary>

1. **Employment filter excludes non-salesperson staff** — `filteredDirRows` filters by `r.employment_type === empFilter`. Non-salesperson rows have `employment_type = null`, so they disappear when any type filter is active. Restrict the employment filter to salesperson rows only: `dirRows.filter(r => r.role !== 'salesperson' || r.employment_type === empFilter)`.

2. **Silent flag-set failure in add-staff Edge Function** — `must_change_password = true` is set in a bare `try/catch` with a `/* non-fatal */` comment. If the write fails (transient DB error, schema mismatch after migration), the provisioned user reaches the app without being forced to set a password. The failure should at minimum be logged to the Edge Function console so it surfaces in Supabase logs, even if the 200 response is preserved.

3. **Unspecified removal of Staff Code and Phone columns from HR Directory** — the diff removes `staff_code` and `phone` from the `team_directory` select query and drops their table columns from AdminHROverview. The task spec (`AdminHROverview.tsx`: employment_type added to Directory query, employment type column with badges, empFilter state) does not authorise removing those columns. This is a behavioral regression for HR admins who use the directory to look up staff codes and phone numbers.

</details>

<details>
<summary>Details</summary>

### Employment type filter silently hides non-salesperson staff

The filter state `empFilter` applies to `filteredDirRows` with:

```ts
const filteredDirRows = empFilter
  ? dirRows.filter((r: Row) => r.employment_type === empFilter)
  : dirRows;
```

The `team_directory` view returns all roles, and only salesperson rows carry a non-null `employment_type`. An HR admin clicking "Full-time" expects to see full-time salespersons, but instead sees full-time salespersons only — all admins, finance officers, and logistics managers (whose `employment_type` is `null`) drop out of the table silently with no message. The fix is to either scope the filter to `role === 'salesperson'` rows or show a UI hint that the filter applies only to salespersons.

### Silent must_change_password failure path

```ts
try {
  await service.from('users').update({ must_change_password: true }).eq('id', linked.data);
} catch { /* non-fatal */ }
return reply(200, { id: linked.data });
```

The `200` response and the success path are correct — a flag-set failure shouldn't roll back staff creation. But swallowing the error entirely means there is no signal in Supabase Edge Function logs when the write fails. A `console.error` or `console.warn` inside the catch block would surface the failure in the Supabase dashboard without changing the caller's response. Without that, an ops team debugging "new staff not prompted to change password" has no log trail to follow.

### HR Directory column removal

The diff removes `staff_code` and `phone` from the select query:

```diff
- .select('id,name,email,role,active,staff_code,phone,territory')
+ .select('id,name,email,role,active,territory,employment_type')
```

And drops the corresponding `<th>` and `<td>` elements from the table. The M7 task spec says to add `employment_type` to the directory query and add an employment badge and filter — it does not say to remove staff code or phone. These columns are used for HR lookups (calling a salesperson, finding a staff code for payroll reference). If the removal is intentional (the view was considered too wide), it should be explicitly approved; if it's incidental, the two columns should be restored alongside the new employment type column.

</details>

---

<details>
<summary>File map</summary>

| File | Change |
|---|---|
| `src/charm-redesign.css` | Added `position: fixed; top: 0; left: 0; height: 100vh; overflow-y: auto; overflow-x: hidden` to `.sidebar` |
| `src/admin-executive.css` | Removed desktop `position: sticky` sidebar override; added trend chart CSS and employment badge CSS |
| `src/AdminDashboard.tsx` | Added `TrendLine` SVG component, `trendsQ` query, 6-month trend section in JSX |
| `src/AdminHROverview.tsx` | Added `employment_type` to directory query, employment badge in table, All/Full-time/Part-time filter buttons; removed staff_code and phone columns |
| `src/AdminUserManagement.tsx` | Added `employment_type` to `UserRow`, edit dialog selector, RPC call, and table badge |
| `src/App.tsx` | Added `must_change_password` to profile select, `MandatoryPasswordChange` component, interception in `Workspace` |
| `src/i18n.tsx` | Added 13 new M7 keys |
| `src/lib/data.ts` | Added `must_change_password?: boolean` to `Profile` type |
| `supabase/functions/add-staff/index.ts` | Set `must_change_password = true` after `link_staff` succeeds |
| `supabase/migrations/202502010092_salesperson_employment_type.sql` | Added `employment_type` column, payroll guard trigger, updated `update_staff` RPC |
| `supabase/migrations/202502010093_mandatory_password_change.sql` | Added `must_change_password` column, `clear_password_change_flag` and `get_user_password_flag` RPCs |
| `docs/ADMIN_M7_IMPLEMENTATION.md` | New implementation notes document |

Full diff: `git -C d:\WEBSITES\charm-sales\.worktrees\milestone-7 diff main...HEAD`

</details>
