# Truck Master & Vehicle-Specific Load Reconciliation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (Native selected) + superpowers:test-driven-development.

**Goal:** Build an auto-updating `truckMaster` inside `society_transport_db.json`, unify canonical godown resolution (`receivedGodown || issuedGodown || destination`), enforce per-truck load ceilings in trip clustering/reconciliation, and expose a **Truck Master** tab and `Truck_Master` Excel sheet.

**Spec:** `docs/superpowers/specs/2026-12-13-truck-master-design.md`

---

### Task 1: Backend `truckMaster` Engine (`scraper/lib/society_transport_db.js` + `scraper/society_transport_scraper.js`)
- Update `scraper/lib/society_transport_db.js`:
  - Fix godown extraction order (`receivedGodown || issuedGodown || destination`) cleanly across transporter/truck/challan aggregates.
  - Build `buildTruckMaster(prevMaster, challans, runId, finishedAt)`: computes `vehicleNo`, `transporterKey`, `transporterName`, `maxChallanQtyQtl`, `maxChallanBags`, `maxTripQtyQtl`, `maxTripBags`, `avgTripQtyQtl`, `capacityClass`, `challanCount`, `tripCount`, `totalQtyQtl`, `totalBags`, `societies[]`, `godowns[]`, `firstSeenAt` (preserved from `prevMaster`), `firstSeenRunId`, `lastSeenAt`, `lastRunId`, `isNewInLastRun`.
  - Detect `newTruckVehicles` introduced in each run and record `newTrucksCount` + `newTruckVehicles[]` in `extractionLogs` and `metadata.counts`.
- Add `Truck_Master` sheet in `writeExcelWorkbook()` in `scraper/society_transport_scraper.js`.
- Pin behavior with failing `node:test` first in `scraper/tests/society_transport_db.test.js`, then make pass (`GREEN`).

### Task 2: Frontend `truckMaster` + `getChallanGodown` Fix + Per-Truck Clustering (`src/utils/societyTransportAnalytics.js`)
- Update `getChallanGodown(ch)` priority to `receivedGodown || issuedGodown || destination` (removing generic agency fallback bias).
- Export `buildTruckMaster(challans, persistedMaster)` + pass `truckMaster` into `clusterDayChallans(dayChallans, rules, truckMaster)` so per-truck load limit uses `Math.min(rules.maxTripQtl, Math.max(275, truckPeakQtl * 1.15))` (or `Math.max(275, truckPeakQtl * 1.15)` when a known heavy truck is `320 Qtl`).
- Pin with failing `node:test` first in `src/utils/societyTransportAnalytics.test.js`, then make pass (`GREEN`).

### Task 3: UI **Truck Master** Tab + Export + Backfill `society_transport_db.json` & Verify
- Update `src/modules/transport/SocietyTransportReport.jsx` with the **ट्रक मास्टर / Truck Master** tab (KPIs, Capacity Class filter, `New` badge, `Max Challan Wt`, `Max Trip Wt`, `Trips`, `Challans`, `Total Qty`, click-to-drill-down) + `Truck_Master` sheet in `handleExportExcel`.
- Rebuild `scraper/output/society_transport_db.json` & `society_transport_report.xlsx` cleanly using `mergeSocietyTransportDatabase` on the existing stored 177 portal challans so live data immediately carries populated `truckMaster` (without losing original records or timestamps).
- Verify all unit tests, `eslint`, `npm run build`, and headless Chrome live UI check before pushing to `origin/main`.
