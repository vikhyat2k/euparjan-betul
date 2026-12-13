# Date-Wise Unique Trucks, Portal Theme Alignment, KPI Fix & Back Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the Society Transportation module to the portal's Soft-UI theme, refine Date-wise Unique Trucks / Truck Trips logic and column order/widths, fix the Fleet `Avg MT/trip` KPI math, filter resolved cross-vehicle pairs out of active Suspected Audit alerts, and add Back navigation inside drill-downs and across portal modules.

**Architecture:** Pure analytics updates in `src/utils/societyTransportAnalytics.js` (vehicle normalization, `benchmarkQtl` Truck Master floor, missing-plate fallback, repeat-trip metadata, and resolved vs unresolved suspected pair separation) feed updated React Soft-UI components in `src/modules/transport/SocietyTransportReport.jsx` alongside module navigation history in `src/App.jsx` and `src/components/layout/TopBar.jsx`.

**Tech Stack:** React 18, Vite, Tailwind CSS + Soft-UI primitives (`src/index.css`, `KPICard`), Node built-in test runner (`node --test`), `xlsx`, `lucide-react`, Playwright headless Chromium.

**Spec:** [2026-12-13-datewise-unique-trucks-design.md](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/docs/superpowers/specs/2026-12-13-datewise-unique-trucks-design.md)

## Global Constraints
- Preserve original portal challan records untouched inside `scraper/output/society_transport_db.json`.
- Maintain backwards-compatible fields (`vehicleCount`, `truckTrips`, `byDate`) in `aggregateTransportViews`.
- Enforce exact Date-wise column sequence: `क्र.` -> `दिनांक (Date)` -> `ट्रक ट्रिप / Truck Trips` -> `अद्वितीय ट्रक / Unique Trucks` -> `Dispatched (MT)` -> `Bags` -> `AC Accepted (MT)` -> `Pending AC (MT)` -> `Societies`.
- Keep portal theme consistent with `src/index.css`, `KPICard.jsx`, `SlotReports.jsx`, and `SummaryDashboard.jsx` (Soft-UI `#F0F4F8`, `.section-card`, `.data-table`).
- Windows PowerShell 5.1 shell (`;` instead of `&&`).

## Review Focus
1. `vehicleNo` formatting variations (`"mp48 h 0575"` vs `"MP48H0575"`) must collapse to 1 unique truck and share Truck Master profile lookups.
2. Light trucks (`240 Qtl`) with Truck Master cap enabled must split two `140 + 140 = 280 Qtl` dispatches even when below `275 Qtl` (`benchmarkQtl = 240`).
3. Missing `vehicleNo` challans must fall back to same-society/godown consecutive clustering for `truckTrips` & `uniqueTrucks` instead of inflating counts or silently disappearing.
4. `Avg MT/trip` KPI must divide `totalQtyQtl` by `totalTruckTrips` (never `totalChallans`) and handle `0` trips cleanly without `NaN`/`Infinity`.
5. Clicking Back after Date-wise -> Challans drill-down must restore the exact prior tab (`dates`) and clear the injected `dateFrom`/`dateTo` filter without breaking manual tab switching.

---

### Task 1: Refine Analytics Engine & Unit Tests

**Files:**
- Modify: `src/utils/societyTransportAnalytics.js:34-282,381-667`
- Test: `src/utils/societyTransportAnalytics.test.js`

**Interfaces:**
- Produces: `normalizeVehicleNo(v)`, enriched `byDate` items (`uniqueTrucks`, `vehicleCount`, `repeatTripTrucks`, `repeatTripVehicleList`, `multiTripExtraCount`), and `detectMultiChallanAudit` returning `{ rules, confirmedClusters, suspectedPairs, resolvedCrossVehiclePairs, summary }`.

- [ ] **Step 1: Add failing unit tests in `src/utils/societyTransportAnalytics.test.js`**
  - Update the `detectMultiChallanAudit` test to assert `resolvedCrossVehiclePairs.length === 1` for `594310560040+0041` (both paired elsewhere) while adding an unresolved orphan consecutive pair (`<20 MT`, missing vehicle, within `120m`) asserting `suspectedPairs.length === 1`.
  - Add tests covering: whitespace/lowercase vehicle normalization in `uniqueTrucks`/`vehicleCount`, `240 Qtl` truck master cap separating `140 + 140 = 280 Qtl` (`truckTrips === 2`), missing-plate consecutive fallback (`uniqueTrucks === 1`, `truckTrips === 1`), and `repeatTripTrucks` metadata on `byDate`.
- [ ] **Step 2: Run unit tests to verify they fail before implementation**
  - Run: `node --test src/utils/societyTransportAnalytics.test.js`
  - Expected: Failures on new `resolvedCrossVehiclePairs`, `repeatTripTrucks`, `140+140` light truck cap, and missing-plate clustering assertions.
- [ ] **Step 3: Implement analytics refinements in `src/utils/societyTransportAnalytics.js`**
  - Export `normalizeVehicleNo(v)` stripping whitespace + uppercasing; use it consistently across `clusterDayChallans`, `detectMultiChallanAudit`, `buildTruckMasterView`, and `aggregateTransportViews`.
  - In `clusterDayChallans`, replace `Math.max(275, round2(truckPeak * 1.15))` with `Math.max(benchmarkQtl, round2(truckPeak * 1.10))` capped by `maxTripQtl`; cluster missing-plate (`!veh`) challans by matching `(pcId, gdnKey)`, `maxGapSeconds`, `consecutive challan diff === 1`, and `<= benchmarkQtl` / `maxTripQtl`.
  - In `detectMultiChallanAudit`, exclude pairs with `bothPairedElsewhere === true` or `(timeGapMin !== null && timeGapMin > maxGapMinutes)` into `resolvedCrossVehiclePairs`; keep unresolved/missing-vehicle suspects in `suspectedPairs`.
  - In `aggregateTransportViews`, compute `clusters = clusterDayChallans(...)` once per date to populate `truckTrips`, `uniqueTrucks`, `vehicleCount`, `repeatTripTrucks`, `repeatTripVehicleList`, and `multiTripExtraCount`.
- [ ] **Step 4: Run unit test suite to verify all tests pass**
  - Run: `node --test scraper/tests/society_transport_db.test.js src/utils/societyTransportAnalytics.test.js`
  - Expected: All tests pass (`0` failed).

---

### Task 2: Portal Theme Alignment, Date-Wise Columns & Widths, KPI Fix & Drill-Down Back in UI

**Files:**
- Modify: `src/modules/transport/SocietyTransportReport.jsx`
- Modify: `src/App.jsx`
- Modify: `src/components/layout/TopBar.jsx`

**Interfaces:**
- Consumes: `byDate` fields (`truckTrips`, `uniqueTrucks`, `repeatTripTrucks`, `repeatTripVehicleList`), `multiChallanAudit.resolvedCrossVehiclePairs`, `agg.kpis.totalTruckTrips`.
- App -> TopBar props: `canGoBack`, `onBack`.

- [ ] **Step 1: Add module-level Back navigation in `src/App.jsx` and `src/components/layout/TopBar.jsx`**
  - Maintain `navHistory` array in `App.jsx` when navigating between modules; expose `canGoBack` & `handleBack` to `TopBar.jsx`.
  - Render a Soft-UI `← Back` (`ArrowLeft`) button in `TopBar.jsx` when `canGoBack` is true.
- [ ] **Step 2: Align `SocietyTransportReport.jsx` to the portal Soft-UI theme and fix Fleet KPI**
  - Replace the dark gradient header banner with `.section-card border-l-4 border-l-navy-600`, light `MT`/`Qtl` pill toggle, and bordered Soft-UI CSV/Excel buttons matching `SlotReports.jsx`.
  - Replace the 5 inline KPI boxes with shared `<KPICard />` components; change card 3 to `अद्वितीय ट्रक व ट्रिप` / `Unique Trucks & Trips` showing `{agg.kpis.uniqueVehicles} Trucks • {agg.kpis.totalTruckTrips} Trips` and `Avg {avgPerTrip} {uLabel}/trip` (using `agg.kpis.totalTruckTrips`).
  - Wrap Filters, Tabs (`bg-gray-100 rounded-xl p-1`), Charts, Rule Bar, Audit Panels, and Tables in `.section-card`, `.table-container`, and `.data-table` primitives.
- [ ] **Step 3: Reorder Date-wise columns, compact column widths, surface repeat trips & add drill-down Back**
  - Reorder Date-wise UI table and Excel `Date_Wise` sheet columns to: `क्र.`, `दिनांक (Date)`, `ट्रक ट्रिप / Truck Trips`, `अद्वितीय ट्रक / Unique Trucks` (with compact repeat-trip badge/tooltip), `Dispatched (MT)`, `Bags`, `AC Accepted (MT)`, `Pending AC (MT)`, `Societies`.
  - Wrap two-line table headers (`!whitespace-normal leading-tight`) and tighten horizontal cell padding/table sizing so numeric columns fit cleanly without excess horizontal blank gaps.
  - Add `drillBackStack` + `drillToChallans` helper on `Societies`, `Transporters`, `Date-wise`, and `Truck Master` row clicks, with a visible `← Back to <Tab>` button in the filter/challans bar.
  - Update Multi-Challan Audit tab to show `0` unresolved suspected pairs cleanly and render `resolvedCrossVehiclePairs` inside a collapsible reference `<details>` block.

---

### Task 3: End-to-End Verification & Git Push

- [ ] **Step 1: Run unit tests, ESLint, and production build**
  - Run: `node --test scraper/tests/society_transport_db.test.js src/utils/societyTransportAnalytics.test.js`
  - Run: `npx eslint src/modules/transport/SocietyTransportReport.jsx src/utils/societyTransportAnalytics.js src/App.jsx src/components/layout/TopBar.jsx; npm run build`
  - Expected: `0` test failures, `0` lint errors, clean Vite build.
- [ ] **Step 2: Run live headless Chromium smoke verification against `server.js` (`PORT=14524`)**
  - Verify Soft-UI header & `<KPICard />` rendering, exact `Date-wise` 9-column sequence, compact column widths (`Truck Trips` & `Unique Trucks` < `135px`), `repeatTripTrucks` badge on `12-Dec-2026`, clicking `2026-12-08` -> checking `Avg 28.81 MT/trip` -> clicking `← Back to Date-wise` restoring `dates` tab, Audit tab showing `0` unresolved suspected pairs, and TopBar module `← Back`, all with `0` console/page errors.
- [ ] **Step 3: Commit & push to `origin/main`**
  - Commit all verified changes cleanly and push.
