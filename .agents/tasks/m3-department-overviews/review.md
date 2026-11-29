# M3 Department Overview Pages — Review

## Build / TypeScript Evidence
Commit `c6418d0` records: `tsc --noEmit exit 0; npm run build exit 0 (2432 modules, 37.83s)`. Both checks passed.

---

## Criteria Evaluation

### 1. TypeScript check — PASS
Recorded in commit message.

### 2. Build — PASS
Recorded in commit message.

### 3. Four TSX files: existence and correct props — PASS
All four files exist with the correct `export default function …({ scope, profile }: { scope: string; profile: Profile })` signature.

### 4. App.tsx: exactly 4 lazy imports + 4 routes; nothing else changed — FAIL (BLOCKER)
See finding APP-1.

### 5. adminFramework.ts: `to` on 4 department roots, nothing else changed — PASS
Production `/admin/production`, Finance `/admin/finance`, Sales `/admin/sales`, HR `/admin/hr` are set. `adminModuleInfo` additions are consistent with M3 pending modules; no structural changes to the hierarchy.

### 6. admin-executive.css: M3 CSS block appended; nothing else changed — FAIL (BLOCKER)
See finding CSS-1.

### 7. docs/ADMIN_MILESTONE3_MODULES.md — PASS
File exists. Covers all four implemented pages with DB sources, pending modules, attendance coverage note, route registration, and framework navigation summary.

### 8. Protected files unchanged — PASS
`AdminDashboard.tsx`, `AdminNavigation.tsx`, `AdminFrameworkModule.tsx`, `adminOverview.ts` do not appear in `git diff --name-only`.

### 9. Import paths — PASS
All four files import from `./lib/adminOverview`, `./lib/data`, `./lib/presentation`, `./lib/dates`, `./lib/supabase`, `./components`, `./DynamicButton`, `./i18n`.

### 10. No write RPCs — PASS
Only `.select()` and `.rpc()` read calls are present. No `.insert()`, `.update()`, `.upsert()`, or `.delete()`.

### 11. Period selector present; query keys — PASS
`PeriodBar` present in all four. Query keys follow `[scope, 'admin-{dept}', descriptor, from?, to?]`. Snapshot-only queries (HR KPI, HR directory) intentionally omit `from`/`to`.

### 12. KPI strips use `admin-kpi-strip` / `admin-kpi-card` classes — PASS
All four pages render those classes correctly.

### 13. Equipment management shown as pending cards only — PASS
Three pending cards rendered via `admin-pending-grid`; no invented DB queries.

### 14. Attendance disclaimer in AdminHROverview — PASS
`admin-alert-banner admin-alert-warning` with the salesperson-only disclaimer is rendered above the attendance table.

---

## Findings

### APP-1 (BLOCKER) — App.tsx changed beyond "4 lazy imports + 4 routes"

**File/Lines:** `src/App.tsx`, the entire `Workspace` function JSX and import block.

**Specification:** "App.tsx (MODIFIED: 4 lazy imports + 4 routes only)."

The diff contains more than the authorized 4 lazy imports and 4 routes:

1. **3 direct (non-lazy) imports added** (lines +13–15 of diff): `AdminDashboard`, `AdminNavigation`, `AdminFrameworkModule`. The spec says only lazy imports.
2. **5 new routes, not 4**: the `/admin/modules/:moduleId` route using `AdminFrameworkModule` was added in addition to the 4 department overview routes.
3. **`AdminPortals` function deleted** and `/admin` route element replaced: was `<AdminPortals/>`, now `<AdminDashboard scope={scope} profile={profile}/>`. This changes the M2 `/admin` landing page behavior.
4. **Admin sidebar replaced**: the `profile.role==='admin'` sidebar branch was entirely rewritten — from a plain `<nav>` with a single "portal access" link to `<div className="sidebar-layout-admin">` containing `<AdminNavigation/>` with a bottom-bar of icon buttons. CSS classes used by this structure (`sidebar-layout-admin`, `sidebar-profile-row`, `sidebar-profile-link`, `sidebar-profile-text`, `sidebar-nav-scroll`, `sidebar-bottom-bar`, `sidebar-bottom-icon`, `sidebar-bottom-version`, `sidebar-bottom-signout`) are not present in the M3 CSS block appended to `admin-executive.css`.
5. **Header caption changed**: admin role caption was `{t('adminPortal')}` (i18n key), now hardcoded `'CENTRAL ADMINISTRATION'`.
6. **`/dashboard` route guard changed**: admin previously navigated to `/finance`; now navigates to `/admin`.
7. **Phone-tabs for admin changed**: replaced shared tabs with admin-specific `<NavLink end to="/admin">Executive</NavLink>` + Framework button.

**User-visible consequence:** The CSS classes listed in item 4 (`sidebar-layout-admin` etc.) are not in the M3 append block. If they are not defined in an existing base stylesheet, the admin sidebar will render unstyled. This must be verified. Beyond the CSS risk, the `/admin` page, sidebar, header, and bottom-nav all changed in ways not approved by the M3 task.

**Required correction:** (a) Confirm `sidebar-layout-admin` and all related classes exist in the base stylesheet; if not, add them in the same commit or identify where they are already defined. (b) Update the commit description to enumerate all App.tsx changes so they can be explicitly re-reviewed. (c) The `/admin/modules/:moduleId` route is functionally necessary (all `moduleLink()` paths in `adminFramework.ts` require it) — if re-approved, this route should be added to the authorized change list.

---

### CSS-1 (BLOCKER) — admin-executive.css has existing rules modified, not append-only

**File/Lines:** `src/admin-executive.css`, starting at diff hunk `@@ -385,29 +385,28 @@`.

**Specification:** "admin-executive.css (MODIFIED: M3 CSS appended only)."

The diff shows removals and modifications to rules that existed before this commit. Removed/changed lines include:

- `.admin-period-bar`: `gap: 6px` removed; `flex: 1 1 0; min-width: 0` added; `padding: 0 0 2px` and `margin-bottom: 16px` removed.
- `.admin-period-btn`: `gap: 5px` removed; `min-height` changed from 36px to 34px; `padding` changed from `0 14px` to `0 13px`; `font-size: 11.5px` and transition timing removed.
- `.admin-period-custom`: border-radius, font-size, min-height adjusted.
- KPI strip rules: `gap`, `margin-bottom`, padding, border-radius, and transition changed; several `.admin-kpi-*` rules modified.
- `.admin-two-col`: gap changed from 15px to 14px.
- Responsive breakpoint rules inside `@media` modified.

**User-visible consequence:** These modifications change the appearance of the existing M2 executive dashboard KPI strip, period bar, and responsive layout — components that were not part of the M3 scope. If the M2 dashboard relied on the previous measurements (e.g., `gap: 14px` vs `gap: 15px`, `min-height: 36px` vs `min-height: 34px`), those views are now rendered differently without review or approval.

**Required correction:** Revert modifications to pre-existing rules. The M3 CSS additions (the `/* M3: Department overview pages */` block at the end of the file) are acceptable and should be retained; only the hunks that modify rules above that block must be reverted.
