# Society-Level Transportation & Transporter Information Module — Design Spec

**Date:** 2026-12-13  
**Project:** Euparjan KMS 2026-27 (Betul District)  
**Source Report:** `https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx`

---

## 1. Intent & Why

District managers currently see aggregate `TC/HC Quantity` totals per center in `kms_reports.json`, without visibility into individual truck challans, transporters, vehicles, drivers, destination godowns, weighbridge records, or per-challan Acceptance Notes (`AC Note`).  

This feature adds end-to-end automated extraction, a structured multi-entity JSON + IndexedDB database, and a dedicated analytical dashboard module covering **all `समिति स्तरीय` (`ddlDistrict = 'S'`) societies** in Betul district.

---

## 2. Verified Source Portal Behavior (Live Inspection)

Live inspection using authenticated session (`scraper/output/state.json`) established:
1. Opening `frm_rpt_CenterTypeWise_procurD.aspx`, selecting `#RadioButton3` (**आज तक**) and `#ddlDistrict = 'S'` (**समिति स्तरीय**), and clicking `#Button1` renders an SSRS `ReportViewer1` frame (`ReportStack=1`).
2. Each society row with dispatches has a drill-through link in the **TC/HC Quantity** column with pattern:  
   `a[onclick*="ClientReportctl00.ActionHandler('Drillthrough','103iT0R0R0x<idx>:0')"]`  
   (e.g., `59431056`, `59431059`, `59431060`, `59431061`, `59431076`).
3. Clicking that link opens **अनाज परिवहन एवं परिवहनकर्ता की जानकारी** (`ReportStack=2`) inside the `ReportViewer1` report area frame.
4. **Pagination:** Multi-page SSRS reports expose standard toolbar navigation (`ReportViewer1` Next Page button + `CurrentPage` / `TotalPages`), verified via `advanceReportPage()` cleanly moving `1 -> 2`.
5. **Merged Cells (`rowspan`/`colspan`):** SSRS groups rows visually by `District Scope`, `Transporter Name`, and `Transport Date`, omitting repeated `<td>` cells on subsequent rows. A **2D `rowspan`/`colspan` matrix resolver** reconstructs a uniform 22-column grid across all pages.
6. **Verified 100% Reconciliation:** On society `59431056`, resolving 2 pages via the 2D grid produced **52 unique challan rows** whose totals matched the parent report to two decimal places:  
   `qtySum = 10954.80 Qtl` (expected `10954.80`), `bags = 27387` (expected `27387`), `acSum = 7831.93 Qtl` (expected `7831.93`).

---

## 3. Extraction Architecture (`scraper/society_transport_scraper.js`)

### Flow
1. Reuse `ensureAuthenticatedSession`, `loadUrls`, `navigateWithRetry`, `waitForReportReady`, `getReportPageStatus`, `advanceReportPage` from `scraper/lib/portal_core.js`.
2. Open `frm_rpt_CenterTypeWise_procurD.aspx`, select `#RadioButton3` + `'S'` + `#Button1`, wait for report frame, and collect **all** society rows dynamically (not limited to any hard-coded sample).
3. Record societies with `0` or non-linked `TC/HC Quantity` in the extraction log as `skipped_zero_qty` rather than silently omitting them.
4. For each society link (`103iT0R0R0x...`):
   - Navigate freshly to `CENTER_TYPE_PROC_URL` and re-select `'S'` + `#Button1` (or click the SSRS target after ensuring we are on the parent `ReportStack=1` view) so stale `ReportStack` state never corrupts subsequent societies.
   - Retry transient timeouts/session redirects cleanly; log failures explicitly per society without fabricating data.
   - Loop through all pages `1..N` using `advanceReportPage()`, checking content stability on every page.
   - Flatten the innermost data `<table>` using a DOM 2D `rowspan`/`colspan` matrix (`resolveTableGrid`).
   - Parse every challan row (identified by `जारी क्रमाँक` / `ट्रक चालान क्रमाँक`, excluding `योग`/`कुल` summary rows) into the canonical 22-field schema while preserving the raw portal array.
   - Verify per-society sums (`qtyQtl`, `bags`, `acQtl`) against parent table values and record `reconciled: true/false` + delta.
5. Also generate an Excel backup workbook (`scraper/output/society_transport_report.xlsx`) and integrate execution into `scraper/daemon_sync.js` (60-minute cycle) and `scraper/master_scraper.js`.

---

## 4. Database & Data Management (`scraper/output/society_transport_db.json` + IndexedDB)

Selected Approach: **Normalized JSON database in `scraper/output/society_transport_db.json` + browser IndexedDB sync + Render `/api/sync-output` push**.

### Schema (`society_transport_db.json`)
- **`metadata`**: `schemaVersion`, `season: "KMS 2026-27"`, `sourceUrl`, `centerType: "समिति स्तरीय"`, `reportType: "आज तक"`, `lastRunId`, `lastExtractedAt`, `reconciledAll`, summary counts.
- **`societies`**: `{ [pcId]: { pcId, name, parentExpectedQtyQtl, parentExpectedAcQtl, extractedQtyQtl, extractedAcQtl, extractedBags, challanCount, pagesScraped, reconciled, qtyDiffQtl, status, lastExtractedAt, lastRunId } }`.
- **`transporters`**: `{ [transporterKey]: { key, name, challanCount, totalQtyQtl, totalAcQtl, totalBags, vehicles[], societies[], godowns[], firstDateIso, lastDateIso } }`.
- **`challans`**: keyed map/array deduplicated cleanly by `${pcId}|${challanNo || issueNo}`:
  - Normalized fields: `recordKey`, `pcId`, `societyName`, `districtScope`, `transporterKey`, `transporterName`, `transportDateRaw`, `transportDateIso`, `godownType`, `issueNo`, `challanNo`, `driverName`, `vehicleNo`, `issuedGodown`, `commodity`, `destination`, `quantityQtl`, `bags`, `acNoteNo`, `acceptedQtyQtl`, `rejectedQtyQtl`, `receivedGodown`, `weighbridgeName`, `loadedWeight`, `emptyWeight`, `whrQty`
  - Traceability & audit fields: `firstSeenAt`, `lastSeenAt`, `lastRunId`, `sourceRef: { url, drillthroughAction, pageNumber, rowIndex }`, `rawRow`
  - Update policy: Upsert existing records on new runs (`lastSeenAt`, updated `acNoteNo`/`acceptedQtyQtl`/weighbridge fields once AC Note is generated on portal); preserve existing valid records from prior runs if a later scrape fails mid-society, flagging `stale` / `failed` in `extractionLogs` without overwriting with blanks.
- **`dailySummary`**: date-wise rolled-up totals (`dateIso`, `dateDisplay`, `challans`, `qtyQtl`, `acQtl`, `bags`, `societyCount`, `vehicleCount`).
- **`extractionLogs`**: bounded array (latest 30 runs) capturing `runId`, `startedAt`, `finishedAt`, `status`, `societiesAttempted`, `societiesSucceeded`, `societiesFailed`, `totalChallans`, `perSocietyResults[]`.

### Frontend Integration
- Add `REPORT_TYPES.SOCIETY_TRANSPORT` in `src/constants/reportSchemas.js`.
- Register `society_transport_db.json` in `src/utils/scraperSync.js` (auto-syncing into IndexedDB `euparjan_db` + React hooks via `useReportData(REPORT_TYPES.SOCIETY_TRANSPORT)`).

---

## 5. UI Module (`src/modules/transport/SocietyTransportReport.jsx`)

- **Sidebar & Routing:** Add `परिवहन एवं परिवहनकर्ता` / `Society Transport` to `src/components/layout/Sidebar.jsx` and `src/App.jsx`.
- **Filters Bar:** Keyword search (Challan No, Issue No, Vehicle No, Driver, Society, Transporter, AC Note), Society filter, Transporter filter, Godown filter, AC Status (`All` / `AC Issued` / `Pending AC`), Date range (`From` – `To`), and `MT / Qtl` unit switch.
- **KPI Summary Cards:** Total Lifted Stock, Total Challans, Unique Transporters & Vehicles, AC Note Verification %, Pending AC Qty, and Extraction/Reconciliation Status indicator.
- **Sub-Views (Tabs):**
  1. **Challans Ledger (चालान विवरण):** Full filterable/sortable paginated table with click-to-inspect Traceability Drawer showing portal `sourceRef`, weights, timestamps, and raw values.
  2. **Society Summary (समिति स्तरीय):** Per-society reconciliation check (`Portal TC/HC` vs `Extracted`), transporters & vehicles active, godown split.
  3. **Transporter Analytics (परिवहनकर्ता विश्लेषण):** Transporter ranking, Recharts volume comparison, fleet vehicle breakdown, and average challan load.
  4. **Date-wise History (दिनांकवार परिवहन):** Recharts daily lifting trend + date-wise dispatch table.
  5. **Extraction Logs (सिंक लॉग व स्रोत ट्रेस):** Last extraction status, per-society pages/counts/errors, and source portal link.
- **Exports:** Filtered CSV (UTF-8 BOM for Hindi compatibility in Excel) and multi-sheet XLSX workbook (`Summary`, `Society_Wise`, `Transporter_Wise`, `Date_Wise`, `All_Challans`, `Extraction_Logs`).

---

## 6. Goals / Non-Goals / Constraints

- **Goals:** 100% society & page coverage, zero fabricated data, strict reconciliation logging, deduplication, seamless Render/local auto-sync.
- **Non-Goals:** Scraping Godown/Mandi-level drilldowns (`'G'`, `'M'`), bypassing CAPTCHA or portal authentication.
- **Constraints:** Live portal scrapes must respect CAPTCHA login (`state.json`); `server.js` sync body limit (`15 MB` JSON) is far above expected dataset size (~200–500 KB).
