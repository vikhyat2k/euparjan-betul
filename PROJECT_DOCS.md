<!--
  MASTER PROJECT DOCUMENT - EUPARJAN BETUL (KMS 2026-27)
  ======================================================
  This is the SINGLE SOURCE OF TRUTH for the entire Euparjan Betul project.
  Every code change, scraper update, architectural refinement, analytics fix,
  API route change, or module update MUST be reflected here automatically.
  No section in this document requires manual maintenance.
-->

# Euparjan Betul — KMS 2026-27 Master Project Document

> **Organisation:** Madhya Pradesh State Civil Supplies Corporation (MPSCSC), District Betul (Narmadapuram Division)  
> **System:** E-Uparjan Paddy Procurement, Transport, Payment & Slot Monitoring Portal (KMS 2026-27)  
> **Live Production URL:** `https://euparjan-betul.onrender.com/`  
> **Git Repository:** `https://github.com/vikhyat2k/euparjan-betul.git` (`main` branch → Render auto-deploy)  
> **Stack:** React 19.2.4 · Vite 8.0.4 · TailwindCSS 3.4.19 · Recharts 3.8.1 · IndexedDB (`idb` 8.0.3) · Node.js (>=20) · Playwright 1.44.0 · SheetJS (`xlsx` 0.18.5) · jsPDF 4.2.1 · html2canvas 1.4.1  
> **Document Status:** LIVE — authoritative project ledger and single source of truth  
> **Last Sync / Audit Date:** 1 January 2027, 22:24 IST

---

## QUICK STATUS DASHBOARD

| Indicator | Value |
|---|---|
| **Season / Commodity** | **KMS 2026-27** · Paddy Common (`धान सादा`) · MSP **₹2,441/Qtl** (`₹24,410/MT`) |
| **Season Window & Target** | `01 Dec 2026` – `20 Jan 2027` (**51 days**) · District Target: **45,000 MT** (configurable in UI) |
| **Procurement Centers** | **20 active centers** (Society-level & Godown-level; dynamic transitions tracked via `centerRegistryApi.js`) |
| **Automated Test Suite** | **`113/113` passing**, `0` failing across **`11` suites** (`3.20s` via `node --test`) |
| **Active Sidebar Modules** | **9 unified modules** (`Sidebar.jsx`, including merged 2-mode Transport & Mapping hub) |
| **Backend Server** | `server.js` (zero-dependency Node HTTP server serving `dist/` + `/api/*` endpoints) |
| **Live Scraper Pipeline** | Playwright Chromium/system Chrome (`scraper/`) + `daemon_sync.js` + `push_to_render.js` |
| **Society Transport Status** | **`100% Reconciled`** (`5/5` societies, `307` challans, `0` missed after live `pcId` drillthrough fix `5872905`) |
| **Payment Source (Crore)** | `frm_rpt_District_DailyPurchase.aspx` (**`धान सादा` only**) — Payable `₹41.74 Cr`, Net Payable `₹33.15 Cr`, Paid `₹10.66 Cr` (as of 19 Dec 2026) |
| **Client-Side Persistence** | IndexedDB (`idb`) for report datasets + `localStorage` for user settings, gunny sheet cache, saved WhatsApp templates |
| **Export & Print Suite** | Excel (`.xlsx`), PDF (`jspdf` + `jspdf-autotable`), PNG (`html2canvas`), Smart Print Modal, WhatsApp message builder |
| **Cloud Hosting** | **Render.com** Free Web Service (`render.yaml`, Node 20, health check: `/api/scraper-status`) |
| **Last Code Change** | `1 Jan 2027` — `a665b88` (`fix(transport): match 'dada ji'/'paadhr'/'padhar' before sai_punji godown rule`) |

---

## TABLE OF CONTENTS

1. [Project Overview and Stakeholders](#1-project-overview-and-stakeholders)
2. [System Architecture](#2-system-architecture)
3. [Directory Structure](#3-directory-structure)
4. [End-to-End Process Flows](#4-end-to-end-process-flows)
5. [Key Modules Reference](#5-key-modules-reference)
6. [Business Logic, Calculations and Policy Rules](#6-business-logic-calculations-and-policy-rules)
7. [API Reference and Sync Contract](#7-api-reference-and-sync-contract)
8. [Scraper Suite and Output Files](#8-scraper-suite-and-output-files)
9. [Configuration, Security and Environment Variables](#9-configuration-security-and-environment-variables)
10. [Setup, Build, Run and Deployment Guide](#10-setup-build-run-and-deployment-guide)
11. [Export, Print and WhatsApp Messenger Engine](#11-export-print-and-whatsapp-messenger-engine)
12. [Completed Milestones Ledger](#12-completed-milestones-ledger)
13. [Verification Ledger](#13-verification-ledger)
14. [Watchlist — Regression Risks and Edge Cases](#14-watchlist--regression-risks-and-edge-cases)
15. [Change Log (Datewise)](#15-change-log-datewise)
16. [Developer Tips and Troubleshooting Playbook](#16-developer-tips-and-troubleshooting-playbook)

---

## 1. PROJECT OVERVIEW AND STAKEHOLDERS

### Purpose and Philosophy

**Euparjan Betul** is an automated procurement intelligence, logistics monitoring, reconciliation, and operational alerting portal built for **District Betul (MPSCSC)** during **Kharif Marketing Season (KMS) 2026-27**.

The official MP e-Uparjan portal (`mpeuparjan.mp.gov.in`) scatters critical figures across dozens of separate SSRS/ASP.NET reports with slow pagination, inconsistent date/unit formats, and no unified executive view. Euparjan Betul bridges that gap by:
- **Automated Extraction:** Playwright scrapers collect procurement, slot bookings, pending purchases, gunny bags (`बारदाना`), Daily Purchase payment totals, and society-level truck challans in one authenticated session.
- **Strict Reconciliation:** Completeness gates verify pagination, quantity totals, AC Note totals, and record diffs (`extracted / updated / duplicate / archived / missed`) before committing society transport data — preventing corrupted or wrong-society overwrites.
- **Unified Single-Screen Visibility:** Consolidates all 20 procurement centers into one responsive bilingual (Hindi/English) dashboard with drill-down drawers, historical snapshots, and zero-loss module merges.
- **Actionable Field Dispatch:** Generates verified WhatsApp transport alerts, AC Note follow-up summaries, Smart Print custom PDFs, and Excel workbooks for transporters, society managers, and district leadership.

### Stakeholders

| Stakeholder Role | Primary Modules Used | Operational Value |
|---|---|---|
| **District Manager / AGM (MPSCSC)** | Dashboard, Procurement Funnel, Level Reports, Smart Print | Instant visibility into district pace vs 45,000 MT target, payment status (₹ Cr), bottlenecks, and review-ready PDFs |
| **Transporters & Fleet Coordinators** | Transport & Mapping Hub, Messenger (WhatsApp Alerts) | Accurate Ready-to-Transport (R2T) pending quantities, truck trip weights, multi-challan audit, godown deposit tracking |
| **Society Managers & DEOs** | Slot Reports, Pending AC Note, Staff Directory | Farmer slot tracking, true >7-day expired slots, AC Note pending reconciliation, direct contact directory |
| **Procurement / Warehouse Officers** | Gunny Bag Stock, Center Conversions, Procurement Overview | Bales balance & critical stock alerts (<2 days), Society-to-Godown conversion history, daily arrival forecast |

---

## 2. SYSTEM ARCHITECTURE

```
+-----------------------------------------------------------------------------------------+
|                              MP E-UPARJAN PORTAL (EXTERNAL)                             |
|              https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/...              |
|  DailyPurchase · CenterTypeWise · SlotBooking · PND · ReadyToTransport · Bardana        |
+--------------------------------------------+--------------------------------------------+
                                             |
                                             | Playwright (Chromium / System Chrome)
                                             | Saved Session: scraper/output/state.json
                                             v
+-----------------------------------------------------------------------------------------+
|                            LOCAL SCRAPER & SYNC PIPELINE (scraper/)                     |
|  ├── daemon_sync.js               (60-min scheduled cycle + keep-alive ping)            |
|  ├── recon_scraper.js             (Live procurement & center metrics)                   |
|  ├── slot_scraper.js              (Conditional >=50 new slots threshold rule)           |
|  ├── kms_reports_scraper.js       (8 KMS reports + धान सादा Daily Purchase payments)    |
|  ├── society_transport_scraper.js (Incremental Mode 1/Mode 2 + pcId completeness gates) |
|  └── push_to_render.js            (HTTPS POST JSON bundle with SYNC_SECRET)             |
+--------------------------------------------+--------------------------------------------+
                                             |
                         +-------------------+-------------------+
                         | Local Files                           | HTTPS POST /api/sync-output
                         v                                       v
+----------------------------------+          +-------------------------------------------+
|      scraper/output/*.json       |          |     NODE SERVER (server.js / Render)      |
|  (Canonical JSON + Excel + logs) |          |  ├── Serves Vite SPA build (dist/)        |
+----------------------------------+          |  ├── /api/sync-output (authenticated)     |
                                              |  ├── /api/scraper-status (health check)   |
                                              |  └── centerRegistryApi.js (transitions)   |
                                              +---------------------+---------------------+
                                                                    |
                                                                    | HTTP JSON fetch + Sync
                                                                    v
+-----------------------------------------------------------------------------------------+
|                         REACT 19 SPA FRONTEND (src/ · Vite 8)                           |
|  IndexedDB (idb) + localStorage cache + Historical Daily Snapshots                      |
|                                                                                         |
|  ├── SummaryDashboard (5 Pillars: Overview · Operations · Analytics · Exceptions · Hist)|
|  │   ├── DashboardCommandHeader (Compact 2-row executive header)                        |
|  │   ├── ProcurementFunnelCard (Crisp 5-column table, 7 stages, All/Soc/Gdw/Split)     |
|  │   └── SmartPrintModal (Custom report builder + live preview + PDF/Print)             |
|  ├── ProcurementOverview    ├── Messenger (WhatsApp Alerts)   ├── SlotReports           |
|  ├── SocietyTransportReport (Unified 2-Mode Hub + TransportMapping embedded)            |
|  ├── MappingReport (Level)  ├── PendingAcNoteReport           ├── GunnyBagAlerts        |
|  └── StaffDirectory                                                                     |
+-----------------------------------------------------------------------------------------+
```

---

## 3. DIRECTORY STRUCTURE

```
f:\AI Projects\Anti Gravity\Euparjan\
├── server.js                           <- Production Node HTTP server (static dist/ + /api/*)
├── server/
│   ├── centerRegistryApi.js            <- Center category transition API & Render relay
│   └── centerRegistryApi.test.js       <- Unit tests for center registry API
├── render.yaml                         <- Render.com Web Service blueprint (Node 20)
├── vite.config.js                      <- Vite 8 build config (`VITE_BASE_URL` aware)
├── package.json                        <- Root SPA & server dependencies
├── 1_CLICK_UPDATE.bat / .ps1           <- One-click local scrape + build + Render sync
├── START_LIVE_SYNC.bat / .ps1          <- Starts continuous daemon_sync.js background loop
│
├── scraper/                            <- Playwright extraction & reconciliation subsystem
│   ├── package.json                    <- playwright 1.44, xlsx 0.18.5 (CommonJS)
│   ├── daemon_sync.js                  <- Automated sync scheduler & health orchestrator
│   ├── master_scraper.js               <- Full end-to-end scraper runner
│   ├── recon_scraper.js                <- Live procurement / center metrics scraper
│   ├── slot_scraper.js                 <- Slot bookings & PND scraper (with >=50 threshold)
│   ├── kms_reports_scraper.js          <- 8 KMS reports + Daily Purchase (धान सादा) payments
│   ├── society_transport_scraper.js    <- Incremental society challan scraper (Mode 1/2)
│   ├── jit_scraper.js                  <- External JIT e-Payment scraper (optional)
│   ├── beg_analysis_scraper.js         <- Bag/challan analysis scraper
│   ├── push_to_render.js               <- Uploads scraper/output/*.json to Render
│   ├── health_check.js                 <- Portal & session health diagnostics
│   ├── url_registry.json               <- Complete MP e-Uparjan report URL catalog
│   ├── lib/
│   │   ├── portal_core.js              <- Shared Playwright launch, login, SSRS helpers
│   │   ├── society_transport_db.js     <- Completeness gates, diffing, truckMaster builder
│   │   ├── transport_scheduler.js      <- Slot-based transport scheduling logic
│   │   ├── dailySnapshotArchive.js     <- Daily JSON snapshot archiver for backdating
│   │   └── slot_threshold.js           <- >=50 new slots conditional execution gate
│   ├── tests/                          <- Node built-in test runner suites (6 test files)
│   └── output/                         <- Canonical JSON outputs, Excel exports & history/
│
├── src/                                <- React 19 + TailwindCSS 3.4 frontend
│   ├── App.jsx                         <- Root router, lazy module loader & deep-link aliases
│   ├── constants/
│   │   ├── policyRules.js              <- MSP, season dates, alert thresholds, unit factors
│   │   ├── centerMapping.js            <- 20-center master metadata & Hindi/English names
│   │   ├── farmerRegistration2026.js   <- Paddy farmer registration pool (8,099 farmers)
│   │   ├── historical2025_26.js        <- Prior season (KMS 2025-26) benchmark totals
│   │   ├── reportSchemas.js            <- REPORT_TYPES & IndexedDB schema definitions
│   │   └── staffDirectory.js           <- Society managers & DEO phone numbers
│   ├── hooks/                          <- useReportData, useSettings, useGunnySheet, etc.
│   ├── components/
│   │   ├── layout/ (Sidebar, TopBar)
│   │   ├── ui/ (KPICard, AlertBanner, DataTable, ExportActions, CommandPalette, etc.)
│   │   └── upload/ (UploadCard, ColumnMapper)
│   ├── modules/
│   │   ├── dashboard/                  <- SummaryDashboard, CommandHeader, FunnelCard, SmartPrint
│   │   ├── procurement/                <- ProcurementOverview, ProcurementUploader
│   │   ├── transport/                  <- SocietyTransportReport, TransportMapping, Messenger
│   │   ├── slot/                       <- SlotReports (KPIs, reconciliation, AI insights)
│   │   ├── reports/                    <- MappingReport (Level-wise consolidated report + payments)
│   │   ├── acceptance/                 <- PendingAcNoteReport, AcceptanceTracker
│   │   ├── gunnybag/                   <- GunnyBagAlerts (bardana stock & critical days)
│   │   ├── directory/                  <- StaffDirectory
│   │   └── upload/                     <- DataUploadManager
│   └── utils/                          <- Pure analytics, exports, IndexedDB, unit tests
│
├── docs/superpowers/specs/             <- Approved design specs (Smart Print, Unified Transport)
└── PROJECT_DOCS.md                     <- THIS FILE — Master Project Document
```

---

## 4. END-TO-END PROCESS FLOWS

### 4.1 Automated Scrape → Reconcile → Render Sync Cycle
1. `daemon_sync.js` verifies active MP e-Uparjan session (`scraper/output/state.json`) and refreshes keep-alive.
2. `slot_scraper.js` checks `slot_threshold.js` — skips fresh scraping if available slot increase is **< 50 slots** vs last successful baseline; executes full scrape if **≥ 50 slots**.
3. `recon_scraper.js` pulls live district procurement and center metrics (`procurement_live.json`).
4. `kms_reports_scraper.js` extracts all 8 KMS reports including **`frm_rpt_District_DailyPurchase.aspx` (`धान सादा` only)** and computes `paymentSummary` in both ₹ and **Crore** (`÷ 10⁷`).
5. `society_transport_scraper.js` runs incremental extraction (Mode 1 date filter → Mode 2 cumulative fallback):
   - Opens each society's drillthrough **live by matching `soc.pcId` inside the `<tr>`** (never trusts cached positional SSRS actions).
   - Verifies extracted challan numbers match the target 8-digit `pcId` prefix.
   - Runs `verifySocietyCompleteness` (pagination proof, non-empty check, Qty & AC tolerance, zero unexpected missed records).
   - Retains previous verified data (`stale_retained`) if any gate fails; promotes database to **`100% Reconciled`** (`reconciledAll: true`) when all 5 societies pass.
6. `dailySnapshotArchive.js` snapshots daily files into `scraper/output/history/` for historical **As On** backdating.
7. `push_to_render.js` POSTs all JSON files in `scraper/output/` (excluding `state.json`) to `https://euparjan-betul.onrender.com/api/sync-output` authenticated by `SYNC_SECRET`.

### 4.2 Deep-Link & Unified Transport Navigation
- The former **Transport Mapping Plan** (`transportmapping`) and **परिवहन एवं परिवहनकर्ता** (`societytransport`) modules are merged into a single sidebar entry (`societytransport`: **परिवहन, मेपिंग एवं परिवहनकर्ता / Transport & Mapping**).
- `navigateToModule('transportmapping')` in [App.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/App.jsx) automatically opens `societytransport` in `workspaceMode: 'mapping'`, keeping all Funnel/Dashboard/Header deep-links 100% backward compatible.

---

## 5. KEY MODULES REFERENCE

| Module ID | File | Hindi / English Title | Key Capabilities |
|---|---|---|---|
| `dashboard` | `src/modules/dashboard/SummaryDashboard.jsx` | मुख्य डैशबोर्ड / Dashboard | Compact 2-row command header, 6 executive KPI cards (including **Payment Status (Cr)** + **AC Note amt**), crisp 7-stage **Procurement Funnel** table (`All / Society / Godown / Split`), 5-pillar workspace tabs, Smart Print builder |
| `procurement` | `src/modules/procurement/ProcurementOverview.jsx` | खरीदी अवलोकन / Procurement Overview | Center-wise procurement, target %, farmer counts, manual Excel uploader |
| `messenger` | `src/modules/transport/Messenger.jsx` | मैसेंजर / Messenger | Automated WhatsApp transport alert generator (MT), manual override toggle, Excel/PDF export with date/time stamp |
| `societytransport` | `src/modules/transport/SocietyTransportReport.jsx` | परिवहन, मेपिंग एवं परिवहनकर्ता / Transport & Mapping | **2-Mode Unified Hub:** Mode 1 = Transport & Fleet (challans, trucks, weights, multi-challan audit); Mode 2 = `<TransportMapping embedded />` (Godown Deposit Summary, Society→Godown mapping, Conversion History) |
| `slot` | `src/modules/slot/SlotReports.jsx` | स्लॉट रिपोर्ट्स / Slot Reports | Total bookings (% of 8,099 registered paddy farmers), Total Booked Qty (**% of district target**), Purchased vs Pending, true **>7-day expired slots**, AI insights, Email/PDF/Excel exports |
| `mappingreport` | `src/modules/reports/MappingReport.jsx` | केंद्र स्तरीय रिपोर्ट / Level Reports | Consolidated Society/Mandi/Godown matrix + **Daily Purchase (`धान सादा`) payments in Crore** (rows 13–16) + Bardana summary |
| `pendingac` | `src/modules/acceptance/PendingAcNoteReport.jsx` | स्वीकृति पत्रक / Pending AC Note | `TC/HC − AC` pending acceptance tracker, Society vs Godown split, As On date picker, WhatsApp group export |
| `gunny` | `src/modules/gunnybag/GunnyBagAlerts.jsx` | वारदाना / बारदाना / Gunny Bag Stock | Bales received/used/balance (`1 bale = 500 bags`), days remaining, Critical (<2d) & Warning (2–4d) alerts |
| `directory` | `src/modules/directory/StaffDirectory.jsx` | संपर्क निर्देशिका / Staff Directory | Society manager & DEO names/mobile numbers for all 20 procurement centers |

---

## 6. BUSINESS LOGIC, CALCULATIONS AND POLICY RULES

All core constants live in [policyRules.js](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/constants/policyRules.js):

| Rule / Metric | Formula / Threshold | Notes |
|---|---|---|
| **MSP (Paddy Common)** | `₹2,441 / Qtl` = `₹24,410 / MT` | `1 MT = 10 Quintals` |
| **AC Note Generated Amount (Cr)** | `(acceptedMT × 24,410) / 10⁷` | Displayed inside Dashboard **Payment Status** KPI tile |
| **Payment Amounts (Cr)** | `amountRs / 10⁷` | Source: `frm_rpt_District_DailyPurchase.aspx` (**`धान सादा`**): `खरीदी गई मात्रा के विरुद्ध किसानो को देय राशि` (Payable), `ऋण वसूली के पश्चात शुद्ध भुगतान हेतु देय राशि` (Net Payable), `भुगतान की गई राशि (ऋण वसूली सहित)` (Paid) |
| **Slot Booking % of Target** | `((totalBookedQtl / 10) / districtTargetMT) × 100` | Shown on `कुल बुक उपज` KPI card in `SlotReports.jsx` |
| **Slot Booking % of Reg. Farmers** | `(totalSlotsCount / 8,099) × 100` | Uses paddy-only registered farmer pool (`FARMER_REGISTRATION_2026.totals.paddyReg`) |
| **True Expired Slots (>7 Working Days)** | `analyticalReportData.globalExpiredQty` | Strictly distinct from `kpi.totalExpired` (`totalPending` / not-yet-sold bookings) |
| **R2T Overdue Threshold** | `> 72 hrs` 🔴 Critical · `48–72 hrs` 🟠 Warning | Calendar hours from R2T marking |
| **Gunny Bag Stock Alerts** | `< 2 days` 🔴 Critical · `2–4 days` 🟠 Warning | `1 bale (गठान) = 500 bags` |
| **AC Note Overdue** | `> 48 calendar hours` 🔴 Critical | All 7 days count (incl. Sat/Sun) |
| **Transit Loss Tolerance** | `0 MT` (Zero tolerance) | Any shortage > 0 MT triggers deduction alert |
| **Slot Scrape Threshold** | `≥ 50` new slots vs last successful scrape | Implemented in `scraper/lib/slot_threshold.js` |

---

## 7. API REFERENCE AND SYNC CONTRACT

Served by `server.js` (also accepts `/euparjan` base prefix for local dev/proxy compatibility):

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/scraper-status` | None | Render health check & latest scraper metadata / file timestamps |
| `POST` | `/api/sync-output` | `SYNC_SECRET` | Receives `{ files: { "name.json": "<raw JSON>" } }` from `push_to_render.js`, persists atomically |
| `GET` | `/api/center-registry` | None | Returns current center category classifications (Society vs Godown) & transition history |
| `POST` | `/api/center-transitions` | Local / Secret | Records a Society ↔ Godown conversion transition |
| `POST` | `/api/center-registry/push-render` | Local / Secret | Relays updated registry JSON to Render `/api/sync-output` |

---

## 8. SCRAPER SUITE AND OUTPUT FILES

| Output File (`scraper/output/`) | Producer Script | Contents |
|---|---|---|
| `procurement_live.json` | `recon_scraper.js` | Live center-wise procurement, R2T, TC/HC, AC Note figures |
| `slot_raw.json` | `slot_scraper.js` | Farmer-level slot bookings (date, center, qty) |
| `pnd_live.json` | `slot_scraper.js` | Purchase-Not-Done (PND) farmer list for reconciliation |
| `slot_threshold_status.json` | `slot_scraper.js` | Last threshold comparison result (skip vs execute) |
| `kms_reports.json` | `kms_reports_scraper.js` | 8 KMS reports + `reports.daily_purchase.paymentSummary` (`धान सादा`, ₹ & Cr) |
| `society_transport_db.json` | `society_transport_scraper.js` | Normalized challans, `truckMaster`, `extractionLogs`, `metadata.reconciledAll` |
| `transport_scrape_state.json` | `society_transport_scraper.js` | Incremental checkpoint, `stagedPages`, `cumulativeSocieties` |
| `scraper_metadata.json` | `daemon_sync.js` | Overall last-sync timestamps and run status |
| `history/YYYY-MM-DD/*.json` | `dailySnapshotArchive.js` | Daily archived snapshots enabling **As On** backdating |
| `state.json` | `portal_core.js` | Playwright auth session cookies (**NEVER** pushed to Git/Render) |

---

## 9. CONFIGURATION, SECURITY AND ENVIRONMENT VARIABLES

- **Root / Render (`render.yaml`):**
  - `NODE_VERSION=20`
  - `VITE_BASE_URL=/`
  - `SYNC_SECRET` (auto-generated on Render; authenticates `/api/sync-output`)
- **Local Scraper (`scraper/.render.env` — gitignored):**
  - `RENDER_URL=https://euparjan-betul.onrender.com`
  - `SYNC_SECRET=<matching secret from Render>`
- **Browser Fallback:** `portal_core.js` automatically falls back to system Google Chrome if pinned Playwright Chromium is not installed.

---

## 10. SETUP, BUILD, RUN AND DEPLOYMENT GUIDE

```powershell
# 1. Install dependencies (root + scraper)
npm install
cd scraper; npm install; cd ..

# 2. Local development server
npm run dev

# 3. Run full automated test suite (113 tests / 11 suites)
node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js

# 4. Production build & local server
npm run build
npm start

# 5. Run individual scrapers (headless)
node scraper/society_transport_scraper.js --headless --ignore-schedule
node scraper/kms_reports_scraper.js --headless

# 6. Push latest scraper outputs to Render
node scraper/push_to_render.js
```

**Render Deployment:** Every push to `origin/main` triggers an automatic Render build (`npm install && npm run build`) and start (`npm start`), verified via `/api/scraper-status`.

---

## 11. EXPORT, PRINT AND WHATSAPP MESSENGER ENGINE

- **Smart Print Studio (`src/modules/dashboard/smartPrint/`):** Modal directly on Dashboard allowing selective KPI/chart/table assembly, ordering, portrait/landscape A4 layout, live preview, and consolidated PDF/print export.
- **Procurement Funnel Export (`ProcurementFunnelCard.jsx`):** High-contrast landscape PDF & PNG export of the crisp 5-column table (no horizontal bars).
- **WhatsApp Alerts (`Messenger.jsx`):** Automated R2T transport summaries with manual override, Excel/PDF exports with timestamp & boosted font sizes.

---

## 12. COMPLETED MILESTONES LEDGER

| ID | Milestone | Status | Key Commit / Artifact |
|---|---|---|---|
| **M01** | Core KMS 2026-27 Dashboard, Slot, Procurement, AC Note & Gunny modules | ✅ Complete | Initial release |
| **M02** | Automated Playwright Scraper Suite + `daemon_sync.js` + Render Sync | ✅ Complete | `scraper/push_to_render.js` |
| **M03** | Historical Daily Snapshots (`As On` backdating across Dashboard & AC Note) | ✅ Complete | `dailySnapshotArchive.js` |
| **M04** | Slot Scraping Conditional Threshold Rule (skip if `< 50` new slots) | ✅ Complete | `slot_threshold.js` |
| **M05** | 7-Stage End-to-End Procurement Funnel (All / Society / Godown / Split) + Crisp Table | ✅ Complete | `caaa5e5` |
| **M06** | Enterprise Dashboard UI/UX Redesign (5-Pillar Workspace + Compact Command Header) | ✅ Complete | `3860c15` |
| **M07** | Smart Print Custom Report Builder Modal on Dashboard | ✅ Complete | `smartPrint/` |
| **M08** | Unified 2-Mode Hub: Merged Transport Mapping Plan & Society Transport | ✅ Complete | `0cf3bec` |
| **M09** | Fixed SSRS Wrong-Society Drillthrough Bug (`100% Reconciled`, `5/5`, `307` challans) | ✅ Complete | `5872905` |
| **M10** | Daily Purchase (`धान सादा`) Payment Integration (Crore) + Dashboard Payment KPI + AC Note Amount | ✅ Complete | `3899905`, `819eaa8`, `2a620f4`, `c24e60e` |
| **M11** | Slot Reports Target % KPI + Fixed Misleading Expiry Alert & AI Insight Labels | ✅ Complete | `016be44`, `124b869` |

---

## 13. VERIFICATION LEDGER

| Check | Command | Latest Verified Result |
|---|---|---|
| **Full Automated Test Suite** | `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js` | **`113` passed, `0` failed, `11` suites (`3.20s`)** |
| **Production Vite Build** | `npm run build` | **`vite build` succeeded (`4.34s`)** |
| **Society Transport Live Scrape** | `node scraper/society_transport_scraper.js --headless --ignore-schedule` | **`ok (Reconciled: true)` · `5/5` societies · `307` challans · `0` missed** |
| **Daily Purchase Payment Scrape** | `node scraper/kms_reports_scraper.js --headless` | **`धान सादा`: 24 rows · Payable `₹41.74 Cr` · Net `₹33.15 Cr` · Paid `₹10.66 Cr`** |
| **Render Live Data Sync** | `node scraper/push_to_render.js` | **`11` files uploaded to `https://euparjan-betul.onrender.com`** |

---

## 14. WATCHLIST — REGRESSION RISKS AND EDGE CASES

1. **SSRS Row-Order Shifts:** Always resolve drillthrough anchors live by matching `soc.pcId` inside `<tr>` — never re-introduce cached positional action clicks.
2. **Windows `EPERM` Atomic Rename:** Occasional brief antivirus/indexer locks can trigger `EPERM` renaming `transport_scrape_state.json.tmp`; a single retry resolves it.
3. **`kpi.totalExpired` Naming Trap:** In `SlotReports.jsx`, `kpi.totalExpired` holds **Pending / Not-Sold** quantity, NOT >7-day expired slots. Always use `analyticalReportData.globalExpiredQty` for true expiry metrics.
4. **Render Ephemeral Filesystem:** Free-tier Render instances lose disk state on restart/redeploy; local `push_to_render.js` re-syncs all 11 canonical JSON files immediately after deployment.
5. **Pre-existing ESLint Debt in `SlotReports.jsx`:** 12 pre-existing unused-var errors and 5 hook-dep warnings remain untouched to avoid unrelated churn.

---

## 15. CHANGE LOG (DATEWISE)

- **2027-01-01 (`a665b88`):** fix(transport): match 'dada ji'/'paadhr'/'padhar' before sai_punji godown rule
- **2027-01-01 (`2c101f9`):** docs: sync PROJECT_DOCS.md for restored 7-society registry
- **2027-01-01 (`3001192`):** data(registry): void accidental 31 Dec reverse transitions for 59431058 and 59431074
- **2026-12-31 (`90585ea`):** docs: sync PROJECT_DOCS.md for net due funnel bar
- **2026-12-31 (`82df20e`):** feat(dashboard): show Due After - Expired bar in center Procurement Funnel
- **2026-12-31 (`1f5fac4`):** docs: sync PROJECT_DOCS.md for center funnel Expired Slots (>7 Days) addition
- **2026-12-31 (`10de357`):** feat(dashboard): add Expired Slots (>7 Days) bar to center Procurement Funnel & diagnostics
- **2026-12-31 (`8d0280a`):** docs: sync PROJECT_DOCS.md for localhost loopback category conversion PIN bypass
- **2026-12-31 (`b43d692`):** feat(registry): allow localhost loopback category conversions without PIN (Render remains protected)
- **2026-12-31 (`b471ad8`):** docs: sync PROJECT_DOCS.md for 59431074 and 59431058 godown-to-society shift
- **2026-12-31 (`699038c`):** data(registry): shift 59431074 and 59431058 from godown to society effective 2026-12-31
- **2026-12-30 (`53358a6`):** docs: sync PROJECT_DOCS.md for same-day KMS today-qty guard
- **2026-12-30 (`8a8b42c`):** fix(dashboard): do not show yesterday's kms_reports purchase as today's qty
- **2026-12-30 (`c5e9d01`):** docs: sync PROJECT_DOCS.md for MainPage.aspx expired session detection fix
- **2026-12-30 (`124b7b0`):** fix(scraper): detect MainPage.aspx and /login redirects as expired session in inspectPortalPage
- **2026-12-29 (`fad781c`):** docs: sync PROJECT_DOCS.md for K20 one-tap shortcut installer
- **2026-12-29 (`8a86383`):** feat(k20): add one-tap Termux:Widget shortcut installer (Euparjan KMS 2026-27.sh)
- **2026-12-29 (`245ddbf`):** docs: sync PROJECT_DOCS.md for slot_raw atomic write fix
- **2026-12-29 (`45122c6`):** fix(slot-scraper): restore 6651-slot slot_raw.json and write atomically to prevent 0-byte truncation
- **2026-12-27 (`9d59cf1`):** docs: sync PROJECT_DOCS.md for Type-only column update
- **2026-12-27 (`9d6056b`):** chore(dashboard): show Type only instead of Tehsil / Type in Bottleneck Matrix
- **2026-12-27 (`d6f154d`):** docs: sync PROJECT_DOCS.md for Tehsil / Type sort fix
- **2026-12-27 (`92676eb`):** fix(dashboard): sort Tehsil / Type column by tehsil then type
- **2026-12-27 (`5ca7d64`):** docs: sync PROJECT_DOCS.md for Excel export toolbar addition
- **2026-12-27 (`2ff66f8`):** feat(export): add Excel (.xlsx) export button to shared ExportActions toolbar
- **2026-12-27 (`a30f653`):** docs: sync PROJECT_DOCS.md for Bottleneck Matrix column cleanup
- **2026-12-27 (`0cf857d`):** chore(dashboard): remove 6 unwanted columns from Center Performance & Bottleneck Matrix
- **2026-12-27 (`b944ee7`):** docs: sync PROJECT_DOCS.md for dashboard & AC report freshness fix
- **2026-12-27 (`b9d877d`):** fix(analytics): prefer fresher procurement_live.json over stale kms_reports.json in dashboard & AC report
- **2026-12-27 (`1d9cd5c`):** docs: sync PROJECT_DOCS.md for Messenger freshness fix
- **2026-12-27 (`a2c4c5e`):** fix(messenger): prefer fresher procurement_live.json over stale kms_reports.json
- **2026-12-27 (`f2836f1`):** fix(render): lazy-load playwright in portal_core so server.js starts without scraper deps
- **2026-12-26 (`2787a49`):** feat(k20): auto-pull origin/main and smart-rebuild on start-k20.sh restart
- **2026-12-26 (`842b11e`):** feat(mapping): show only each society's active godown from its last AC note
- **2026-12-26 (`f1ae348`):** feat(scraper-panel): add live CPU & RAM monitor and per-run peak history
- **2026-12-26 (`e4cce96`):** fix(dev-sync): add no-store cache headers, history route, and state.json block on Vite 5180
- **2026-12-26 (`5571065`):** feat(scraper-panel): add all 11 productivity, session, quiet-hours, and mobile upgrades
- **2026-12-25 (`fc386e8`):** feat(auth-bridge): pre-select Betul and support OTP + Generate OTP on DistrictLogin
- **2026-12-24 (`71d570e`):** fix(auth-bridge): click #btnLinkDMMPSCSC on MainPage redirect and match live DistrictLogin selectors
- **2026-12-24 (`48a1b6c`):** fix: resolve final whole-branch review findings for remote scraper control
- **2026-12-24 (`3ec6615`):** docs: add Redmi K20 Pro Termux setup and dual-mode guide
- **2026-12-24 (`a3ca66f`):** fix(ui): align Last Run Summary with manager fields and fix bag analysis typo
- **2026-12-24 (`0c8c10c`):** feat(ui): add Remote Scraper Control Panel and manual CAPTCHA login modal
- **2026-12-24 (`6406090`):** feat(server): expose authenticated /api/scraper control and auth-bridge routes
- **2026-12-24 (`6e9c509`):** fix(server): harden auth bridge races, atomic state save, and headless env
- **2026-12-24 (`3eff39b`):** feat(server): add Manual CAPTCHA Image Auth Bridge
- **2026-12-24 (`ba5e085`):** fix(server): reset auth pause and failedJobs cleanly on stop()
- **2026-12-24 (`6c312b5`):** feat(server): add Remote Scraper Job Manager with auth pause, scheduler, and log redaction
- **2026-12-24 (`ecbda4e`):** feat(sync): export authorizeAdminRequest and add gzip support for /api/sync-output
- **2026-12-24 (`1c11ae4`):** feat(scraper): add CHROME_PATH/HEADLESS overrides and non-interactive AUTH_REQUIRED guard
- **2026-12-24 (`e2f648c`):** docs: add remote scraper control design spec and plan
- **2026-12-24 (`79882fe`):** data: push full scrape sync to Render (24 Dec, 10:28)
- **2026-12-24 (`4a0db9e`):** fix(scraper): protect center_category_history.json from cleanupOldOutputs deletion
- **2026-12-24 (`49364bd`):** perf(portal): cache IDB connections/records, scope data-updated events, memoize dates, stop main remounts
- **2026-12-23 (`4e4ce65`):** data: push center category conversion (59431061 -> Godown) and transport Excel to Render
- **2026-12-23 (`3e22213`):** perf(portal): fix useCenterRegistry infinite loop, add shared jsonCache, fix 404 favicon, disable stalling chart animations
- **2026-12-23 (`4e49c31`):** fix(transport): disable stalling Recharts animation so Date-wise and Transporter bars/lines render immediately
- **2026-12-23 (`9601601`):** chore(dashboard): remove Analytics & Forecast tab and draft forecasting spec
- **2026-12-23 (`7f56cfe`):** feat(master): add सांई वेयरहाउस पूंजी (233100401007) to godown master rules
- **2026-12-23 (`0bfeab3`):** feat(dashboard): show AC Note pending qty on AC Note % KPI tile
- **2026-12-23 (`d3d8d3e`):** chore(ui): remove all select-none classes so all text is copyable
- **2026-12-23 (`ddf67dc`):** data: push kms_reports + society_transport sync to Render (23 Dec, 10:36)
- **2026-12-23 (`1c8f311`):** data: push full scrape sync to Render (23 Dec, 09:53)
- **2026-12-22 (`23ef09b`):** data: force-synced slot_raw.json (6057 slots, 20/20 exact match)
- **2026-12-22 (`ad80039`):** chore(slots): relabel Total Leakage Gap to Booking vs Actual Variance
- **2026-12-22 (`c0c26e1`):** fix(smart-print): default all report templates to split funnelScope comparison
- **2026-12-22 (`9810abc`):** data: push full scrape sync to Render (22 Dec, 10:06)
- **2026-12-21 (`2a30140`):** fix(dashboard): show Today's Procurement (+2,108.56 MT) on main KPI badge instead of Today's Pack
- **2026-12-21 (`0f78402`):** chore(ui): set default unit toggle to MT
- **2026-12-21 (`3d62300`):** data: manual full scrape sync (21 Dec, 19:24)
- **2026-12-20 (`86b5cd9`):** fix(analytics): use scored rows for calibration tfoot accuracy instead of circular totals
- **2026-12-20 (`20ecf61`):** fix(analytics): prevent circular 100% forecast accuracy when no independent eval window exists
- **2026-12-20 (`01d7d22`):** fix(sync): fail non-zero on empty kms_reports, retry in daemon, and use freshest timestamp in PendingAcNoteReport
- **2026-12-20 (`b896fc2`):** fix(export): reset ancestor transform/overflow/height in html2canvas clone for accurate multi-page PDF breaks
- **2026-12-20 (`97df51e`):** fix(smart-print): preserve split funnelScope default on Executive Summary open and reset
- **2026-12-20 (`6fe412c`):** fix(smart-print): fix Devanagari/English typography, card alignment, and vector PDF print guidance
- **2026-12-20 (`6919305`):** fix(pdf): normalize letter/word spacing and wait for fonts in html2canvas clone
- **2026-12-20 (`2f34481`):** fix(smart-print): default funnelScope to split so Executive Summary opens in Split Compare
- **2026-12-20 (`24faa5a`):** feat(smart-print): club 5 paired/duplicate sections to cut report page count
- **2026-12-20 (`827867f`):** feat(smart-print): combine R2T Backlog and Unpacked Stock queues into unified table
- **2026-12-20 (`071f38d`):** feat(smart-print): show Payment Status (Paid vs Payable & AC Note) KPI in print reports
- **2026-12-20 (`dc9a335`):** feat(smart-print): auto-scale A4 preview sheet to fit viewport width
- **2026-12-20 (`add18b7`):** fix(pdf): prevent page breaks inside avoid-break cards, table footers, and rows in exportToPDF
- **2026-12-20 (`b0616b3`):** refactor(smart-print): remove duplicate category_benchmark from Executive Summary and Comparative templates
- **2026-12-20 (`c3b0c56`):** chore(smart-print): update default orgName to District Manager, MPSCSC Betul
- **2026-12-20 (`bf1ec7b`):** fix(print): harden A4 print pagination, prevent overflow/orphan totals, and eliminate sub-9.5px fonts
- **2026-12-20 (`638a14d`):** fix(smart-print): prevent Procurement Funnel Grand Total strip from splitting across pages
- **2026-12-20 (`a712ae0`):** style(smart-print): maximize A4 space usage and boost font sizes across all reports
- **2026-12-20 (`d35df57`):** style(smart-print): remove horizontal bars from Procurement Funnel print view
- **2026-12-20 (`3b0be8e`):** chore(server): add read-only /api/probe-portal reachability check
- **2026-12-20 (`d401317`):** feat(ac-note): auto-compute >2d pending AC note qty from scraper data
- **2026-12-20 (`338daa6`):** feat(dashboard): add center-wise Payment Drill-Down modal and fix mappingreport link
- **2026-12-20 (`ac31e9d`):** chore: add quota-optimized .antigravityignore
- **2026-12-19 (`086fd97`):** fix(daemon): retry startup session check with backoff on transient network errors
- **2026-12-19 (`10912dc`):** feat(tables): add Grand Total footer rows across Operations, Analytics, Slot, and Messenger tables
- **2026-12-19 (`97747ff`):** feat(sync): sync and serve scraper/output/history snapshots on Render
- **2026-12-19 (`6daf753`):** chore(docs): auto-sync PROJECT_DOCS.md via agent rules and post-commit hook
- **2026-12-19 (`124b869`):** Fixed `SlotReports.jsx` Expiry Alert to use true >7-working-day `analyticalReportData.globalExpiredQty` and corrected misleading AI insight & email summary labels.
- **2026-12-19 (`016be44`):** Added `% of district target` to `कुल बुक उपज` KPI card in `SlotReports.jsx`.
- **2026-12-19 (`caaa5e5`):** Removed horizontal bars from `ProcurementFunnelCard.jsx`; converted single-view funnel to crisp 5-column table.
- **2026-12-19 (`3860c15`):** Compacted and evenly distributed `DashboardCommandHeader.jsx` into 2 balanced rows.
- **2026-12-19 (`c24e60e`):** Added AC Note generated amount (`acceptedMT × 24,410 ÷ 10⁷` Cr) to Dashboard Payment Status KPI tile.
- **2026-12-19 (`2a620f4`):** Replaced `Due-Slot Conversion` KPI on `SummaryDashboard.jsx` with `Payment Status (Paid vs Payable)` KPI in Crore.
- **2026-12-19 (`819eaa8`):** Restricted `kms_reports_scraper.js` Daily Purchase scraping to `धान सादा` only.
- **2026-12-19 (`3899905`):** Updated `kms_reports_scraper.js` and `MappingReport.jsx` to extract and display payable/net-payable/paid amounts (in Crore) from `frm_rpt_District_DailyPurchase.aspx`.
- **2026-12-19 (`5872905`):** Fixed `society_transport_scraper.js` to match SSRS drillthrough anchor live by `pcId` + added `pcId` prefix guard, restoring **`100% Reconciled`**.
- **2026-12-18 (`0cf3bec`):** Merged **Transport Mapping Plan** and **परिवहन एवं परिवहनकर्ता** into unified 2-mode hub (`SocietyTransportReport.jsx`) with backward-compatible `'transportmapping'` deep-link alias.

---

## 16. DEVELOPER TIPS AND TROUBLESHOOTING PLAYBOOK

- **Portal shows `partial` on Society Level Transport:** Check `extractionLogs.at(-1).perSocietyResults` in `scraper/output/society_transport_db.json`. Re-run `node scraper/society_transport_scraper.js --headless --ignore-schedule` and `node scraper/push_to_render.js`.
- **Payment tile shows `—`:** Ensure `kms_reports.json` has `reports.daily_purchase.paymentSummary` (run `node scraper/kms_reports_scraper.js --headless` then `node scraper/push_to_render.js`).
- **Session Expired (`state.json`):** Run any scraper **without** `--headless` to complete manual login & captcha once in the visible Chrome window; `state.json` refreshes automatically.
- **PowerShell 5.1 Command Syntax:** Use `;` and `if ($?) { ... }` instead of `&&` / `||` when running chained commands on Windows.
