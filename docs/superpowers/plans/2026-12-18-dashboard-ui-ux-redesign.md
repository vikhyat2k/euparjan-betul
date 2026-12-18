# Main Dashboard UI/UX Redesign (5-Pillar Executive Architecture) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize `SummaryDashboard.jsx` into an uncluttered, 5-pillar enterprise dashboard (`Overview & Funnel`, `Alerts & Exceptions`, `Operations`, `Analytics & Forecast`, `Historical & Reference`) with compact top command header and slim filter bar while preserving 100% of existing data, KPIs, charts, filters, exports, and drilldowns.

**Architecture:** Extract pure route/badge logic into `src/utils/dashboardRouting.js` and decompose the 2,293-line `SummaryDashboard.jsx` into 7 focused presentation components (`DashboardCommandHeader`, `DashboardFilterBar`, `DashboardOverviewTab`, `DashboardExceptionsTab`, `DashboardOperationsTab`, `DashboardAnalyticsTab`, `DashboardHistoryTab`) orchestrated by `SummaryDashboard.jsx`. Every existing memo, utility call, and `.print:block pdf-show` packet remains intact with zero backend or formula changes.

**Tech Stack:** React 19, Vite 8, Tailwind CSS, Recharts, Lucide React, Node built-in test runner (`node:test`).

**Spec:** `docs/superpowers/specs/2026-12-18-dashboard-ui-ux-redesign-design.md`

## Global Constraints

- Do NOT modify any formula or calculation inside `src/utils/dashboardAnalytics.js`, `src/utils/procurementFunnel.js`, `src/utils/gunnySheet.js`, `src/utils/productivityAnalytics.js`, `src/utils/unitUtils.js`, `src/hooks/useReportData.js`, or `src/hooks/useHistoricalSnapshot.js`.
- Keep all 6 center status filters (`all`, `active`, `bottleneck`, `r2t`, `unpacked`, `zero_proc`) filtering `computeDashboardAnalytics` globally identically to today, surfacing an active removable status chip in `DashboardFilterBar` whenever `statusFilter !== 'all'`.
- Keep `Overview`, `Exceptions (Triage)`, `Operations -> Center Matrix` (`matrixRef`), and `History -> YoY Benchmark` (`yoyRef`) mounted inside `hidden print:block pdf-show` wrappers when inactive; render `Analytics -> Charts` (`Recharts` `ResponsiveContainer`), `Analytics -> Forecast`, `Operations -> Transport % Breakdown`, `History -> Registration`, and `History -> Live Folder Sync` conditionally only when active so `Recharts` never measures `0×0`.
- Keep the existing 8-column `table-fixed` `Transport % Breakdown` table (`PC ID / Center`, `Level / Tehsil`, `Procured`, `Total R2T`, `TC/HC Transported`, `Pending Transport`, `Transport % (vs R2T)`, `Transport % (vs Proc.)`) and 2 summary header pills verbatim.
- Keep `Analytics -> Forecast` strictly to the 3 existing tables (`3-Working-Day Pre-Arrival Forecast`, `Center Momentum & Stall Alerts`, `Forecast vs. Actual Self-Training Calibration`).

## Review Focus

- Legacy `savedState.dashTab` strings (`'triage'`, `'matrix'`, `'transport'`, `'analytics'`, `'yoy'`, `'registration'`, `'forecast'`) from browser/module Back navigation history must resolve seamlessly to the right `{ pillar, subTab }` without falling back unexpectedly.
- Unknown, `null`, or empty tab identifiers passed to route helpers must default safely to `{ pillar: 'overview', subTab: 'overview' }` without throwing.
- Active status filter chip label lookup in `DashboardFilterBar` must return `null` for `'all'` or unknown values so spurious chips never appear when no status filter is active.
- Pillar 2 exception badge calculation must sum triage counts + `portalDiscrepancies.length` without `NaN` when any array is missing or empty.
- Clicking any KPI card (`active`, `r2t`, `unpacked`, `zero_proc`, `transport`) or Funnel Stage 1 (`registration`) must build a snapshot carrying both `{ pillar, subTab, dashTab: subTab, statusFilter, selectedPcId }` so `onNavigateSubView` Back navigation restores the exact sub-view.

---

### Task 1: Pure Dashboard Routing, Status Labels, and Exception Count Helpers

**Files:**
- Create: `src/utils/dashboardRouting.js`
- Create: `src/utils/dashboardRouting.test.js`

**Interfaces:**
- Produces in `src/utils/dashboardRouting.js`:
  - `DASHBOARD_PILLARS`: array of `{ id, label, shortLabel }` (`overview`, `exceptions`, `operations`, `analytics`, `history`)
  - `STATUS_FILTER_OPTIONS`: array of `{ id, label }` matching all 6 existing center status filters (`all`, `active`, `bottleneck`, `r2t`, `unpacked`, `zero_proc`)
  - `resolveDashboardRoute(tabOrPillarId: string | null | undefined) -> { pillar: string, subTab: string }`
  - `buildDashboardRouteSnapshot(currentState, overrides) -> { pillar: string, subTab: string, dashTab: string, statusFilter: string, selectedPcId: string | null }`
  - `getStatusFilterLabel(statusId: string) -> string | null`
  - `countExceptionItems(exceptions, portalDiscrepancies) -> number`

- [ ] **Step 1: Write failing tests in `src/utils/dashboardRouting.test.js`**

Tests to write:
1. `resolveDashboardRoute` maps all 5 pillar IDs (`overview`, `exceptions`, `operations`, `analytics`, `history`) to their default `{ pillar, subTab }` pairs (`overview/overview`, `exceptions/exceptions`, `operations/matrix`, `analytics/charts`, `history/yoy`).
2. `resolveDashboardRoute` maps all legacy `dashTab` IDs (`triage`, `matrix`, `transport`, `charts`, `forecast`, `yoy`, `registration`, `sync`) deterministically, and maps `null`/`''`/`'unknown'` to `{ pillar: 'overview', subTab: 'overview' }`.
3. `buildDashboardRouteSnapshot` produces backward-compatible snapshot preserving `dashTab: resolved.subTab`, `pillar: resolved.pillar`, `subTab: resolved.subTab`, `statusFilter`, and `selectedPcId`.
4. `getStatusFilterLabel` returns human labels for non-`'all'` statuses (e.g., `'r2t'` -> `'Pending for Transport'`, `'zero_proc'` -> `'0 MT'`) and returns `null` for `'all'` or unknown values.
5. `countExceptionItems` sums `zeroProcCenters.length + r2tBacklogCenters.length + unpackedCenters.length + portalDiscrepancies.length` and returns `0` when inputs are `{}`/`undefined`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/utils/dashboardRouting.test.js`
Expected: FAIL (`Cannot find module './dashboardRouting.js'`).

- [ ] **Step 3: Implement `src/utils/dashboardRouting.js`**

Implement `DASHBOARD_PILLARS`, `STATUS_FILTER_OPTIONS`, `resolveDashboardRoute`, `buildDashboardRouteSnapshot`, `getStatusFilterLabel`, and `countExceptionItems`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/utils/dashboardRouting.test.js`
Expected: PASS (`5/5`).

- [ ] **Step 5: Commit**

```bash
git add src/utils/dashboardRouting.js src/utils/dashboardRouting.test.js
git commit -m "feat(dashboard): add unit-tested 5-pillar route and filter state helpers"
```

---

### Task 2: Executive Command Header & Slim Global Filter Bar Components

**Files:**
- Create: `src/modules/dashboard/DashboardCommandHeader.jsx`
- Create: `src/modules/dashboard/DashboardFilterBar.jsx`
- Read reference: `src/modules/dashboard/SummaryDashboard.jsx:522-680,1595-1645,2200-2225`

**Interfaces:**
- Consumes: `getStatusFilterLabel`, `STATUS_FILTER_OPTIONS` from `../../utils/dashboardRouting.js`
- Produces:
  - `export function DashboardCommandHeader({ latestSyncStr, settings, setSettings, seasonProgress, pace, districtProcMT, targetMT, formatMT, alertsCount, alertsExpanded, onToggleAlerts, allMeta, showSyncDrawer, onToggleSyncDrawer, onSyncNow, onNavigate, showTargetEditor, onToggleTargetEditor })`
  - `export function DashboardFilterBar({ categoryFilter, setCategoryFilter, unit, setUnit, tehsilFilter, setTehsilFilter, availableTehsils, showAsOnPicker, asOnDate, setAsOnDate, todayYmd, isHistoricalView, searchQuery, setSearchQuery, statusFilter, setStatusFilter, hasActiveFilter, onResetFilters })`

- [ ] **Step 1: Create `src/modules/dashboard/DashboardCommandHeader.jsx`**

Include inside one cohesive dark command bar:
- Status pills (`KMS 2026-27`, `Paddy Common • MSP ₹{POLICY.MSP_PER_QUINTAL}/Qtl`, `Live Auto-Sync Active • {latestSyncStr}`).
- Title (`बैतूल जिला धान उपार्जन कमांड सेंटर`) + compact inline pace summary (`Target: ... MT • Day X of Y • Pace: ... MT/day`).
- Interactive inline `Edit Target / Dates` button (`showTargetEditor`) that toggles the exact 3 inputs (`seasonStart`, `seasonEnd`, `districtTargetMT`) cleanly inline.
- Utility pills (`Alerts` toggle when `alertsCount > 0`, `Sync: {allMeta.length} files` drawer toggle + optional inline collapsible sync grid + `Sync Latest Now`, plus `Slot Reports →`, `Transport Plan`, `WhatsApp Alerts`).

- [ ] **Step 2: Create `src/modules/dashboard/DashboardFilterBar.jsx`**

Slim global bar keeping:
- Category pills (`All Types | Society | Godown`)
- Unit toggle (`MT | Qtl`)
- Tehsil selector (`All Tehsils` + options)
- Historical `As On:` date input + `Snapshot` pill (when `showAsOnPicker`)
- Search box (`Filter center / PC ID...`)
- Conditional active Status badge chip (`Status: {getStatusFilterLabel(statusFilter)} ×`) calling `setStatusFilter('all')` when clicked
- Conditional `Reset` button when `hasActiveFilter` is true.

- [ ] **Step 3: Syntax check both components**

Run: `npx vite build --mode development` (or `npm run build` / syntax import check) after wiring or verify cleanly in Task 5. Wait — we can check JSX syntax immediately using Vite's bundler or `node` after Task 5, or verify zero import typos cleanly.

- [ ] **Step 4: Commit Task 2 files**

```bash
git add src/modules/dashboard/DashboardCommandHeader.jsx src/modules/dashboard/DashboardFilterBar.jsx
git commit -m "feat(dashboard): add compact DashboardCommandHeader and slim DashboardFilterBar"
```

---

### Task 3: Pillar 1 (`DashboardOverviewTab.jsx`) & Pillar 2 (`DashboardExceptionsTab.jsx`)

**Files:**
- Create: `src/modules/dashboard/DashboardOverviewTab.jsx`
- Create: `src/modules/dashboard/DashboardExceptionsTab.jsx`
- Read reference: `src/modules/dashboard/SummaryDashboard.jsx:806-935,987-1108,1646-1680`

**Interfaces:**
- Consumes: `ProcurementFunnelCard`, `ProgressBar`, `formatMT`
- Produces:
  - `export function DashboardOverviewTab({ isActive, analytics, categoryBreakdown, gunnyAnalytics, formatUnitQty, formatMT, settings, seasonProgress, pace, districtProcMT, targetMT, onNavigate, onSelectRegistrationTab })`
  - `export function DashboardExceptionsTab({ isActive, exceptions, portalDiscrepancies, centerMomentum, formatUnitQty, onOpenCenterDetail, onNavigate, onOpenMomentumTab })`

- [ ] **Step 1: Create `src/modules/dashboard/DashboardOverviewTab.jsx`**

Wrap in `<div className={isActive ? 'space-y-4' : 'hidden print:block pdf-show space-y-4'}>` so Full-Page Print/PDF always includes the executive overview:
1. `<ProcurementFunnelCard analytics={analytics} formatUnitQty={formatUnitQty} onNavigate={onNavigate} onSelectRegistrationTab={onSelectRegistrationTab} />`
2. **Society vs Godown Comparative Benchmarking** cards: default compact view showing Procured, Due Conv %, R2T Pending, AC Note, Transport % (vs R2T & Proc) + 1-click **"Show all metrics / Compact"** toggle expanding `Unpacked` (`unpackedMT`), keeping all fields inside `print:block pdf-show` when printing/exporting.
3. **Gunny / Bardana Summary Strip** (exact existing layout & click-to-`'gunny'` handler when `gunnyAnalytics.rows.length > 0`).
4. **Season Target & Pace Progress Card** (`ProgressBar` + elapsed/remaining days + current vs required MT/day pace).

- [ ] **Step 2: Create `src/modules/dashboard/DashboardExceptionsTab.jsx`**

Wrap Triage queues in `<div className={isActive ? 'space-y-4' : 'hidden print:block pdf-show space-y-4'}>`:
1. Exact 3 bottleneck queues (`Queue 1: zeroProcCenters`, `Queue 2: r2tBacklogCenters`, `Queue 3: unpackedCenters`), keeping every click-to-`onOpenCenterDetail(c)` row identical, plus an `EmptyState` message on screen when all 3 queues + discrepancies are `0`.
2. Dedicated **Portal Category Classification Discrepancies** panel (`portalDiscrepancies`) with direct jump to `transportmapping` (`Review & Record Conversion →`).
3. Compact **Stalled Center Momentum Callout** (when `centerMomentum.stalledCount > 0`) with 1-click jump (`onOpenMomentumTab`) to Pillar 4's `Center Momentum & Stall Alerts`.

- [ ] **Step 3: Commit Task 3 files**

```bash
git add src/modules/dashboard/DashboardOverviewTab.jsx src/modules/dashboard/DashboardExceptionsTab.jsx
git commit -m "feat(dashboard): add DashboardOverviewTab and DashboardExceptionsTab"
```

---

### Task 4: Pillar 3 (`DashboardOperationsTab.jsx`) & Pillar 4 (`DashboardAnalyticsTab.jsx`)

**Files:**
- Create: `src/modules/dashboard/DashboardOperationsTab.jsx`
- Create: `src/modules/dashboard/DashboardAnalyticsTab.jsx`
- Read reference: `src/modules/dashboard/SummaryDashboard.jsx:1109-1392,1682-1739,1851-2198`

**Interfaces:**
- Consumes: `STATUS_FILTER_OPTIONS` from `../../utils/dashboardRouting.js`, `ExportActions`, `StatusBadge`, `Recharts`
- Produces:
  - `export function DashboardOperationsTab({ isActive, subTab, onSelectSubTab, sortedCenters, allCentersCount, statusFilter, setStatusFilter, sortBy, toggleSort, matrixRef, summary, transportRows, transportSort, setTransportSort, unitLabel, mult, formatUnitQty, onOpenCenterDetail })`
  - `export function DashboardAnalyticsTab({ isActive, subTab, onSelectSubTab, summary, topAvgSlotCenters, dailyDemandTrend, centerVarianceChart, slotReconMetrics, avgSlotRef, chartsRef, preArrivalForecast, centerMomentum, forecastCalibration, prevSnapshotDate, asOnDate, handleSaveCalibration, calibrationSavedMsg, unitLabel, mult, formatUnitQty, onOpenCenterDetail })`

- [ ] **Step 1: Create `src/modules/dashboard/DashboardOperationsTab.jsx`**

- Render sub-tab switcher (`no-pdf`): `Center Matrix ({sortedCenters.length})` | `Transport % Breakdown ({summary.overallTransportVsR2tPct.toFixed(1)}%)` (only visible when `isActive`).
- **`matrix` section**: Keep mounted inside `<div className={isActive && subTab === 'matrix' ? 'space-y-3' : 'hidden print:block pdf-show space-y-3'}>` so `matrixRef` exports/prints cleanly. Place the **6 Center Status Filter Pills** (`STATUS_FILTER_OPTIONS`) cleanly in a `no-pdf` bar right above `matrixRef` card, then render the exact sortable **Center Performance & Bottleneck Matrix** table + `ExportActions`.
- **`transport` section**: Render conditionally when `isActive && subTab === 'transport'`, preserving the exact 8-column `table-fixed` table, `transportSort` toggles (`Asc`/`Desc`), and 2 header pills (`Overall vs R2T`, `Overall vs Proc`).

- [ ] **Step 2: Create `src/modules/dashboard/DashboardAnalyticsTab.jsx`**

- Render sub-tab switcher (`no-pdf`): `Charts & Slot Pace` | `Logistics Forecast & Momentum` (with badge `{centerMomentum.stalledCount > 0 ? ... : ...}`).
- Render conditionally only when `isActive` (avoiding `Recharts` `0×0` SVG sizing inside `display: none`):
  - When `subTab === 'charts'`: Render `Avg Qty per Slot & Ticket Size` (`avgSlotRef` + `ExportActions`), `Daily Arrival Load` + `Center Variance` bar charts (`chartsRef` + `ExportActions`), and `Slot Reconciliation Summary` (`slotReconMetrics`).
  - When `subTab === 'forecast'`: Render the exact 3 forecast tables (`3-Working-Day Pre-Arrival Forecast`, `Center Momentum & Stall Alerts`, and `Forecast vs Actual Self-Training Calibration` + `Train & Save Weights` button).

- [ ] **Step 3: Commit Task 4 files**

```bash
git add src/modules/dashboard/DashboardOperationsTab.jsx src/modules/dashboard/DashboardAnalyticsTab.jsx
git commit -m "feat(dashboard): add DashboardOperationsTab and DashboardAnalyticsTab"
```

---

### Task 5: Pillar 5 (`DashboardHistoryTab.jsx`) & Orchestrate in `SummaryDashboard.jsx`

**Files:**
- Create: `src/modules/dashboard/DashboardHistoryTab.jsx`
- Modify: `src/modules/dashboard/SummaryDashboard.jsx`
- Read reference: `src/modules/dashboard/SummaryDashboard.jsx:1393-1594,1740-1850,2200-2228`

**Interfaces:**
- Consumes: `resolveDashboardRoute`, `buildDashboardRouteSnapshot`, `countExceptionItems`, `DASHBOARD_PILLARS` from `../../utils/dashboardRouting.js`, plus all 6 new dashboard components
- Produces:
  - `export function DashboardHistoryTab({ isActive, subTab, onSelectSubTab, yoyRef, districtYoy, yoyIntegrity, historicalMeta, hasActiveFilter, summary, yoyRows, unitLabel, formatUnitQty, analytics, allMeta, onSyncNow, onOpenCenterDetail, SyncedSourceCardComponent })`

- [ ] **Step 1: Create `src/modules/dashboard/DashboardHistoryTab.jsx`**

- Sub-tab switcher (`no-pdf`): `2025-26 YoY Benchmark` | `किसान पंजीयन` | `Live Folder Sync ({allMeta.length})`
- **`yoy` section**: Keep mounted inside `<div className={isActive && subTab === 'yoy' ? '' : 'hidden print:block pdf-show'}>` with `yoyRef` + `ExportActions` + all 4 `districtYoy` cards + full YoY ranking table (including `PROV-02` handling).
- **`registration` section**: Render conditionally when `isActive && subTab === 'registration'` with the exact Tehsil-wise Farmer Registration (`FARMER_REGISTRATION_2026`) table & totals.
- **`sync` section**: Render conditionally when `isActive && subTab === 'sync'` with `Sync Latest Now` and `allMeta` `SyncedSourceCard` grid.

- [ ] **Step 2: Refactor `SummaryDashboard.jsx` to compose the 5-Pillar Architecture cleanly**

Keep all state hooks, data fetching (`kmsReports`, `useGunnySheet`, `useCenterRegistry`, `useHistoricalSnapshot`, `fetchTrueScrapedAt`), `analytics`, `gunnyAnalytics`, `preArrivalForecast`, `centerMomentum`, `forecastCalibration`, `slotReconMetrics`, `pace`, `criticalAlerts`, `sortedCenters`, `CenterDrilldownDrawer`, and `WelcomeScreen` intact.
Replace monolithic JSX body with:
1. `<DashboardCommandHeader ... />`
2. `<DashboardFilterBar ... />`
3. Advisory Portal Category Notice + Expandable Critical Alert Strip (cleanly styled)
4. 6 Executive Pulse `KPICard`s (each clicking cleanly into `{ pillar, subTab }` via `openDashboardRoute(...)`)
5. Crisp **5-Pillar Navigation Bar** (`DASHBOARD_PILLARS` with contextual badges: Exceptions count, Centers count, Active sync count)
6. All 5 Pillar components (`DashboardOverviewTab`, `DashboardExceptionsTab`, `DashboardOperationsTab`, `DashboardAnalyticsTab`, `DashboardHistoryTab`)

Route state migration:
- Replace `dashTab` state with `route = resolveDashboardRoute(savedState?.dashTab || savedState?.subTab || savedState?.pillar || 'overview')` (`pillar`, `subTab`), defaulting landing view to `'overview'`.
- Preserve `buildDashSnapshot(overrides)` using `buildDashboardRouteSnapshot(...)` so Back navigation restores `{ pillar, subTab, dashTab, statusFilter, selectedPcId }`.

- [ ] **Step 3: Run unit tests & production build**

Run: `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js`
Run: `npm run build`
Expected: All tests PASS (`0` failures), `vite build` succeeds cleanly.

- [ ] **Step 4: Commit Task 5**

```bash
git add src/modules/dashboard/DashboardHistoryTab.jsx src/modules/dashboard/SummaryDashboard.jsx
git commit -m "refactor(dashboard): reorganize SummaryDashboard into 5-pillar executive architecture"
```

---

### Task 6: Final Parity Audit, Clean Build Verification & Push

**Files:**
- Inspect only (no unneeded edits unless fixing any gap discovered during check)

- [ ] **Step 1: Parity audit across all extracted components**

Verify via `Select-String` / test run that zero KPIs, table sections, filters, or `ExportActions` refs (`avgSlotRef`, `chartsRef`, `matrixRef`, `yoyRef`) were dropped and zero unused imports/dead JSX blocks remain in `SummaryDashboard.jsx`.

- [ ] **Step 2: Run full automated test suite & Vite build after final edit**

Run: `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js; if ($?) { npm run build }`
Expected: Exit code `0`, zero test failures, `dist/` built cleanly.

- [ ] **Step 3: Push verified branch to `origin/main`**

Run: `git push origin main`
Expected: Pushed cleanly to `origin/main`.
