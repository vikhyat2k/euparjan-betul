# Date-Wise Unique Trucks Reconciliation, Column Order & Width Tightening — Short Design

**Date:** 2026-12-13  
**Project:** Euparjan KMS 2026-27 (Betul District)  
**Scope:** Small focused update to [societyTransportAnalytics.js](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/societyTransportAnalytics.js), [SocietyTransportReport.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/SocietyTransportReport.jsx), and unit tests.

---

## 1. Intent & Why

- Enforce each vehicle's actual **Truck Master** load capacity (from `maxChallanQtyQtl` / `maxTripQtyQtl`) in `Truck Trips`, plus normalize/handle missing-vehicle edge cases and surface same-day repeat trips right alongside **Unique Trucks** in the Date-wise view.
- Reorder Date-wise columns so `Dispatched (MT)` sits directly next to `Bags`, followed by `AC Accepted (MT)`, `Pending AC (MT)`, and `Societies`.
- Eliminate unnecessary horizontal whitespace (`176px–231px` empty gaps around 1–2 digit integers across the `1326px` Date-wise table) using compact two-line wrapped headers and tight, balanced column widths.

## 2. Approaches Considered

- **Option A (Chosen):** Keep **Unique Trucks** (`अद्वितीय ट्रक`) as the count of distinct normalized physical vehicles active that day (with missing-vehicle cluster fallback + inline repeat-trip badge/tooltip showing repeat trucks e.g. `33` + `6×2 trips` on `12-Dec`) while tightening `Truck Trips` (`ट्रक ट्रिप`) to enforce each truck's own Truck Master ceiling (`max(benchmarkQtl, truckPeak * 1.10)` instead of a `275 Qtl` floor). Preserves clarity between "distinct trucks" (`33`) and "physical trips dispatched" (`39`).
- **Option B (Rejected):** Conflate `Unique Trucks` with clustered `Truck Trips`, hiding how many distinct trucks were on the road vs how many trucks turned around for a 2nd trip.

## 3. Exact Design Changes

### A. Analytics Logic (`src/utils/societyTransportAnalytics.js`)
1. **Normalize vehicle registration consistently:** Add `normalizeVehicleNo(v)` (`String(v || '').replace(/\s+/g, '').toUpperCase()`) and apply it in `clusterDayChallans`, `detectMultiChallanAudit`, `buildTruckMasterView`, and `aggregateTransportViews` (`vehicleSet`, `sRow.vehicles`, `tRow.vehicles`, `dRow.vehicles`) so minor spacing differences never double-count unique vehicles.
2. **Truck Master capacity without `275 Qtl` floor:** In `clusterDayChallans`, replace `Math.max(275, round2(truckPeak * 1.15))` with `Math.max(benchmarkQtl, round2(truckPeak * 1.10))` (capped at `maxTripQtl`), so `24 MT`–`26 MT` trucks use their own real capacity ceiling + 10% headroom instead of a forced `27.5 MT` minimum. Also support untagged/missing-`vehicleNo` same-society consecutive/capacity fallback cleanly inside `clusterDayChallans` when `vehicleNo === ''`.
3. **Date-wise `uniqueTrucks` + Repeat-Trip Breakdown (`byDate`):** Compute `clusters = clusterDayChallans(d.items, rulesInput, persistedMaster)`:
   - Track per-vehicle trip counts for the day:
     - `uniqueTrucks` / `vehicleCount`: distinct normalized `vehicleNo` count (plus `untaggedClusterCount` if any challan lacks a `vehicleNo`, so missing-plate dispatches are never silently dropped from daily truck counts).
     - `repeatTripTrucks`: count and list of vehicles making `>= 2` trips that day (e.g., `6` trucks on `2026-12-12`: `MP09HG4071`, `MP09HG3979`, `MP19HA5340`, `MP28H1242`, `MP28H1252`, `PB13Z7797`).
     - `multiTripExtraCount`: `truckTrips - uniqueTrucks`.
4. **Filter Out Already-Confirmed & Out-of-Window False Alarms from `suspectedPairs` (`detectMultiChallanAudit`):**
   - Only flag genuine unresolved suspects (missing `vehicleNo` OR unclustered orphan `<20 MT` consecutive challans within `timeGapMin <= maxGapMinutes` whose combined load fits a plausible load without contradicting confirmed same-vehicle clusters).
   - Pairs where **both** challans have different verified `vehicleNo`s AND each already belongs to a separate confirmed full truck load (`bothPairedElsewhere === true`, such as `594310560040+0041` and `594310760020+0021`), or exceed `maxGapMinutes` (`265.52m`), move into `resolvedCrossVehiclePairs` instead of triggering false-alarm `suspectedPairs` alerts.

### B. Date-wise UI, Excel Export & Portal Theme Alignment (`src/modules/transport/SocietyTransportReport.jsx`)
1. **Unified Portal Soft-UI Theme (Matching Dashboard & Slot Reports):**
   - Replace the dark slate-950/navy-950 header banner with the portal's standard light `.section-card border-l-4 border-l-navy-600` header (matching [SlotReports.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/slot/SlotReports.jsx) and [SummaryDashboard.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/dashboard/SummaryDashboard.jsx)), light `MT`/`Qtl` pill toggle, and bordered white/soft action buttons.
   - Replace custom inline KPI cards with the shared [`KPICard`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/components/ui/KPICard.jsx) component (`navy`, `blue`, `amber`, `emerald`, `teal`/`indigo` accents with 4px gradient top bars and Soft UI depth), and fix the misleading **Transporters & Fleet** card: replace `1 / N Trucks` (which puts `uniqueTransporters` next to `uniqueVehicles` like a fraction) and the `totalQtyQtl / totalChallans` bug (`MT/trip`) with clear **Unique Trucks / Truck Trips (`N Trucks / M Trips`)** + accurate **`Avg (totalQty / totalTruckTrips) MT/trip`**.
   - Align filter panels, rule bars, chart panels, tab bar, and table cards to `.section-card`, `.well`, and `.data-table` / `.table-container` primitives from [index.css](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/index.css).
2. **Exact Date-wise Column Sequence (UI + `Date_Wise` Excel sheet):**
   1. `क्र.` (`w-10 text-center`)
   2. `दिनांक (Date)`
   3. `ट्रक ट्रिप / Truck Trips`
   4. `अद्वितीय ट्रक / Unique Trucks` (shows count + compact repeat-trip badge/tooltip when `repeatTripTrucks > 0`, e.g., `33` + `6×2 trips` on hover)
   5. `Dispatched (MT)`
   6. `Bags`
   7. `AC Accepted (MT)`
   8. `Pending AC (MT)`
   9. `Societies`
3. **Compact Column Widths & Wrapped Headers:**
   - Wrap multi-word headers cleanly on 2 compact lines (`leading-tight`), keep `.data-table` / `.section-card` visual consistency, and size Date-wise columns/headers tightly so short numbers (`1–39`, `25.00`) sit cleanly without wide `176px–231px` empty gaps, while keeping portal-wide table aesthetics (`bg-navy-900 text-white`, zebra rows, `hover:bg-blue-50/40`).
4. **Back Navigation (In-Module Drill-Down + Portal TopBar):**
   - **In `SocietyTransportReport.jsx`:** Clicking any row in `Date-wise`, `Societies`, `Transporters`, or `Truck Master` pushes `{ tab, filterSnapshot }` onto a `drillBackStack` before jumping to filtered `Challans`. A crisp `← Back to <Tab>` button appears in the Filter/Challans bar so one click restores the exact previous tab and filters.
   - **Portal-Wide (`App.jsx` + `TopBar.jsx`):** Maintain a navigation history stack (`navHistory`) across modules and show a matching Soft-UI `← Back` button in `TopBar` whenever a previous module exists.

## 4. Constraints & Non-Goals
- Original portal challan records remain immutable in `society_transport_db.json`.
- Zero changes to `Challans`, `Societies`, or `Truck Master` row calculations except shared vehicle normalization & per-truck ceiling refinement.

## 5. Verification Plan
1. Unit tests (`node --test`): verify vehicle whitespace/case normalization in unique truck counts, `benchmarkQtl` floor replacing `275 Qtl` on light trucks, missing-plate fallback in `uniqueTrucks`, `repeatTripTrucks` per day, and `detectMultiChallanAudit` separating `resolvedCrossVehiclePairs` from unresolved `suspectedPairs`.
2. `npx eslint` on edited files + `npm run build` (`0` errors).
3. Headless Chromium check on `server.js` measuring rendered Date-wise column order, compact column widths without unnecessary blank space, repeat-trip display, Soft-UI KPI cards (`Avg MT/trip`), Back navigation (both Date-wise drill-down Back and TopBar module Back), Audit tab showing `0` unresolved suspected pairs, and `0` console/page errors.
