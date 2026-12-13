# Transport Mapping Godown-Wise Deposits Implementation Plan

**Goal:** Show godown-wise and per-society-route **`स्वीकृत मात्रा` (`acceptedQtyQtl`)** and `TC/HC Sent` inside `TransportMapping.jsx` using `society_transport_db.json`, unified under the portal's Soft-UI theme.

**Architecture:** Add pure canonical godown matching and aggregation helpers (`resolveCanonicalGodownKey`, `buildGodownDepositMetrics`) in `src/utils/societyTransportAnalytics.js` (TDD-tested in `societyTransportAnalytics.test.js`), then consume them in `src/modules/transport/TransportMapping.jsx` alongside `.section-card`, `<KPICard />`, `.data-table`, and updated CSV export.

**Tech Stack:** React 18, Vite, Tailwind CSS + Soft-UI primitives, `node --test`, Playwright.

**Spec:** [2026-12-13-transport-mapping-godown-deposits-design.md](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/docs/superpowers/specs/2026-12-13-transport-mapping-godown-deposits-design.md)

## Global Constraints
- Read-only against `society_transport_db.json` (preferring IndexedDB `REPORT_TYPES.SOCIETY_TRANSPORT` with `/scraper/output/society_transport_db.json` fallback).
- Match portal Soft-UI theme (`section-card`, `KPICard`, `data-table`).
- Preserve existing `CENTER_CATEGORIES` routes and surveyor lookups.

---

### Task 1: Add Canonical Godown Matcher & Deposit Aggregator (TDD)
- **Files:** `src/utils/societyTransportAnalytics.js`, `src/utils/societyTransportAnalytics.test.js`
- **Steps:**
  - [ ] Write failing unit tests for `resolveCanonicalGodownKey` and `buildGodownDepositMetrics` in `societyTransportAnalytics.test.js`.
  - [ ] Run `node --test src/utils/societyTransportAnalytics.test.js` to confirm failure.
  - [ ] Implement `resolveCanonicalGodownKey` and `buildGodownDepositMetrics` in `societyTransportAnalytics.js`.
  - [ ] Run `node --test scraper/tests/society_transport_db.test.js src/utils/societyTransportAnalytics.test.js` and verify all pass.

### Task 2: Integrate Godown Deposits & Soft-UI Theme into `TransportMapping.jsx`
- **Files:** `src/modules/transport/TransportMapping.jsx`
- **Steps:**
  - [ ] Load `REPORT_TYPES.SOCIETY_TRANSPORT` via `useReportData` with `/scraper/output/society_transport_db.json` fallback and `extractTransportDb`.
  - [ ] Update header and KPI strip to `.section-card` + `<KPICard />` (adding `कुल स्वीकृत जमा (Godown Deposited)`).
  - [ ] Add Godown-Wise Deposited Stock summary table (`क्र.`, `गोदाम / Godown`, `Societies`, `Challans`, `TC/HC Sent (MT)`, `स्वीकृत मात्रा / Deposited (MT)`, `Pending AC (MT)`, `AC %`, `Deposit Surveyor`).
  - [ ] Add `TC/HC Sent (MT)` and `स्वीकृत मात्रा (MT)` columns to `Society → Godown` route tables + summary badges on each society header, and update CSV export columns.

### Task 3: End-to-End Verification & Git Push
- **Steps:**
  - [ ] Run `node --test`, `npx eslint`, and `npm run build` (`0` errors).
  - [ ] Run headless Chromium check verifying exact godown totals (`783.19`, `685.32`, `529.13`, `135.00`, `2,132.64 MT`) and `0` console/page errors.
  - [ ] Commit and push to `origin/main`.
