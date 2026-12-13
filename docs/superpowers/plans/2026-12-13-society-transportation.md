# Society-Level Transportation & Transporter Information Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract every society's paginated truck-challan & transporter records (`समिति स्तरीय` + `आज तक`) from MP E-Uparjan SSRS drill-through reports into a normalized deduplicated JSON + IndexedDB database synced with Render, and build a dedicated Society Transportation & Transporter Analytics dashboard module with search, filters, charts, traceability drawer, and Excel/CSV export.

**Architecture:** Split cleanly into four units: (1) pure CommonJS database parser/merger/reconciler (`scraper/lib/society_transport_db.js`) covered by `node:test`, (2) Playwright SSRS drill-through scraper (`scraper/society_transport_scraper.js`) integrated into `daemon_sync.js`, `master_scraper.js`, and `scraper/package.json`, (3) ES-module schema, IndexedDB auto-sync, and client filter/aggregation helpers (`src/utils/societyTransportAnalytics.js`, `src/constants/reportSchemas.js`, `src/utils/scraperSync.js`), and (4) the React dashboard module (`src/modules/transport/SocietyTransportReport.jsx`) wired into `Sidebar.jsx` and `App.jsx`.

**Tech Stack:** Node.js 26 (`node:test`), Playwright (system Chrome channel via `portal_core.js`), XLSX (`xlsx` ^0.18.5), React 19, Tailwind CSS, Recharts, Lucide React, IndexedDB (`euparjan_db`), Render `/api/sync-output`.

**Spec:** `docs/superpowers/specs/2026-12-13-society-transportation-design.md`

---

## Global Constraints

- Strictly target `समिति स्तरीय` (`ddlDistrict = 'S'`) and `आज तक` (`#RadioButton3`) on `frm_rpt_CenterTypeWise_procurD.aspx`.
- Never bypass portal authentication or CAPTCHA; reuse `scraper/output/state.json` via `ensureAuthenticatedSession` and handle session redirects (`DistrictLogin.aspx` or `google.com`) without silently skipping records.
- Never fabricate, assume, or overwrite existing valid data with empty values during partial failures; keep `firstSeenAt`, `lastSeenAt`, `sourceRef`, and `rawRow` on every challan.
- Preserve existing JSON sync contract (`scraper/output/society_transport_db.json` under 15 MB limit for `server.js` `/api/sync-output`), IndexedDB store `euparjan_db`, and Hindi/English bilingual UI conventions.
- Scraper files are CommonJS (`scraper/package.json`), frontend files are ESM (`package.json`), and verified before completion with tests, lint, build, and live extraction.

---

## Review Focus

1. **SSRS `rowspan`/`colspan` grouped cells omitting repeated columns on subsequent rows:** Verified on `59431056` Page 1 & Page 2 where `District Scope`, `Transporter Name`, and `Transport Date` are omitted from later `<tr>`s in the same transporter/date group. Pin `resolveHtmlTableGrid()` with nested/merged cell fixtures in Task 1 so no column shifts or drops occur.
2. **Summary/footer rows (`योग`, `कुल`) or blank SSRS spacer rows being ingested as challans:** Total rows carry summed `10954.80` / `27387` without `ट्रक चालान क्रमाँक` / `जारी क्रमाँक`. Pin row-identification rules in Task 1 tests so summary/footer/header rows are strictly excluded while every real challan row is captured.
3. **Deduplication and incremental updates across multiple runs:** Same `recordKey` (`${pcId}|${challanNo || issueNo}`) re-scraped after an Acceptance Note is generated must update `acNoteNo`, `acceptedQtyQtl`, `weighbridgeName`, and `lastSeenAt` without creating duplicate records or clobbering `firstSeenAt`. Pin `mergeSocietyTransportDatabase()` idempotence and preservation in Task 1 tests.
4. **Partial extraction failure preserving previously extracted society records:** If society 3 of 5 hits a network timeout or session expiry mid-run, societies already extracted remain saved, the failed society retains prior cached challans flagged as `stale` instead of being wiped, and `extractionLogs` explicitly marks the run `partial` with the failed `pcId` and error. Pin partial-run preservation in Task 1 tests.
5. **Indian-locale date parsing & formatting (`3-Dec-2026`, `11-Dec-2026`) + Hindi CSV UTF-8 BOM + Qtl/MT math precision:** Ensure `3-Dec-2026` normalizes deterministically to `2026-12-03` for date-range filtering and chronological charts, floating sums round to 2 decimals cleanly, and CSV export includes `\uFEFF` BOM + formula-injection neutralization. Pin both Task 1 and Task 3 tests.

---

### Task 1: Pure SSRS Grid Parser, Normalizer, Reconciler & JSON Database Engine

**Files:**
- Create: `scraper/lib/society_transport_db.js`
- Test: `scraper/tests/society_transport_db.test.js`

**Interfaces:**
- Consumes: Resolved 2D string grids `Array<Array<string>>` + parent society metadata `{ pcId, societyName, expectedTcHcQtl, expectedAcQtl, drillthroughAction }`.
- Produces:
  - `normalizeTransportDate(raw: string) -> { raw: string, iso: string | null }`
  - `resolveGridFromDescriptors(rowDescriptors: Array<Array<{ text: string, rowSpan: number, colSpan: number }>>) -> Array<Array<string>>`
  - `parseChallanRowsFromGrid(grid: Array<Array<string>>, ctx: { pcId: string, societyName: string, pageNumber: number, drillthroughAction: string, sourceUrl: string, runId: string, extractedAt: string }) -> Array<ChallanRecord>`
  - `reconcileSocietyTotals(challans: Array<ChallanRecord>, expected: { expectedTcHcQtl: number, expectedAcQtl?: number }) -> { challanCount: number, extractedQtyQtl: number, extractedBags: number, extractedAcQtl: number, qtyDiffQtl: number, reconciled: boolean }`
  - `mergeSocietyTransportDatabase(existingDb: object | null, runInput: { runId: string, startedAt: string, finishedAt: string, sourceUrl: string, perSocietyResults: Array<object> }) -> object` (bounded `extractionLogs` to last 30 runs; builds normalized `metadata`, `societies`, `transporters`, `challans`, `dailySummary`, `extractionLogs`).

- [ ] **Step 1: Write failing tests covering grid resolution, date normalization, challan parsing, deduplication/updates, partial failure retention, and reconciliation**

Create `scraper/tests/society_transport_db.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTransportDate,
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  reconcileSocietyTotals,
  mergeSocietyTransportDatabase,
} = require('../lib/society_transport_db');

test('resolveGridFromDescriptors expands rowspan/colspan so omitted grouped cells stay aligned across all 22 columns', () => {
  const descriptors = [
    Array.from({ length: 22 }, (_, i) => ({ text: `H${i}`, rowSpan: 1, colSpan: 1 })),
    [
      { text: '', rowSpan: 2, colSpan: 1 },
      { text: 'In District', rowSpan: 2, colSpan: 1 },
      { text: 'SHRI JYOTI ROAD LINES', rowSpan: 2, colSpan: 1 },
      { text: '11-Dec-2026', rowSpan: 1, colSpan: 1 },
      { text: 'MPWLC', rowSpan: 1, colSpan: 1 },
      { text: 'I235943105620261211195534947', rowSpan: 1, colSpan: 1 },
      { text: '594310560033', rowSpan: 1, colSpan: 1 },
      { text: '9531 GABBAR YADAV', rowSpan: 1, colSpan: 1 },
      { text: 'MH18AA9531', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: 'धान सादा', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '260.00', rowSpan: 1, colSpan: 1 },
      { text: '650', rowSpan: 1, colSpan: 1 },
      { text: '2026133100150', rowSpan: 1, colSpan: 1 },
      { text: '260.00', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
    ],
    [
      // District Scope + Transporter omitted via rowspan=2 above
      { text: '12-Dec-2026', rowSpan: 1, colSpan: 1 },
      { text: 'MPWLC', rowSpan: 1, colSpan: 1 },
      { text: 'I235943105620261212114221933', rowSpan: 1, colSpan: 1 },
      { text: '594310560036', rowSpan: 1, colSpan: 1 },
      { text: '5340 MAHENDRA UBRALE', rowSpan: 1, colSpan: 1 },
      { text: 'MP19HA5340', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: 'धान सादा', rowSpan: 1, colSpan: 1 },
      { text: 'OM SHATISH WAREHOUSE', rowSpan: 1, colSpan: 1 },
      { text: '111.20', rowSpan: 1, colSpan: 1 },
      { text: '278', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
      { text: '0.00', rowSpan: 1, colSpan: 1 },
    ],
  ];

  const grid = resolveGridFromDescriptors(descriptors);
  assert.equal(grid[2][1], 'In District');
  assert.equal(grid[2][2], 'SHRI JYOTI ROAD LINES');
  assert.equal(grid[2][3], '12-Dec-2026');
  assert.equal(grid[2][6], '594310560036');
  assert.equal(grid[2][12], '111.20');
});

test('normalizeTransportDate parses DD-MMM-YYYY and DD/MM/YYYY consistently', () => {
  assert.deepEqual(normalizeTransportDate('3-Dec-2026'), { raw: '3-Dec-2026', iso: '2026-12-03' });
  assert.deepEqual(normalizeTransportDate('12/12/2026'), { raw: '12/12/2026', iso: '2026-12-12' });
  assert.deepEqual(normalizeTransportDate(''), { raw: '', iso: null });
});

test('parseChallanRowsFromGrid filters summary/header rows and maps 22 portal columns accurately', () => {
  const grid = [
    ['', 'जहा परिवहन किया गया(जिला)', 'परिवहनकर्ता का नाम', 'परिवहन दिनांक', '', 'जारी क्रमाँक', 'ट्रक चालान क्रमाँक', 'ड्रईवर का नाम', 'गाडी क्रमाँक', 'जारी गोदाम मालिक/ नं0', 'परिवहन विवरण', '', '', '', 'गोदाम', 'वेब्रिज का नाम', 'भरी गाडी का वज़न', 'ख़ाली गाडी का वज़न', 'WHR मात्रा'],
    ['', 'In District', 'SHRI JYOTI ROAD LINES', '3-Dec-2026', 'MPWLC', 'I23594310562026123171222347', '594310560001', '8860 LOKESH YADAV', 'NL01AJ8860', 'OM SHATISH WAREHOUSE', 'धान सादा', 'OM SHATISH WAREHOUSE', '250.00', '625', '2026133100055', '250.58', '', 'OM SHATISH WAREHOUSE', '', '0.00', '0.00', '0.00'],
    ['', 'योग', '', '', '', '', '', '', '', '', '', '', '250.00', '625', '', '250.58', '', '', '', '0.00'],
  ];

  const rows = parseChallanRowsFromGrid(grid, {
    pcId: '59431056',
    societyName: 'Ghodadongri',
    pageNumber: 1,
    drillthroughAction: '103iT0R0R0x0:0',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    runId: 'run-1',
    extractedAt: '2026-12-13T12:00:00.000Z',
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].recordKey, '59431056|594310560001');
  assert.equal(rows[0].transporterName, 'SHRI JYOTI ROAD LINES');
  assert.equal(rows[0].transportDateIso, '2026-12-03');
  assert.equal(rows[0].quantityQtl, 250);
  assert.equal(rows[0].bags, 625);
  assert.equal(rows[0].acceptedQtyQtl, 250.58);
  assert.equal(rows[0].vehicleNo, 'NL01AJ8860');
  assert.equal(rows[0].sourceRef.pageNumber, 1);
});

test('mergeSocietyTransportDatabase deduplicates, updates AC Note fields while preserving firstSeenAt, and preserves data on failed society run', () => {
  const initial = mergeSocietyTransportDatabase(null, {
    runId: 'run-1',
    startedAt: '2026-12-13T10:00:00.000Z',
    finishedAt: '2026-12-13T10:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 0,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            recordKey: '59431056|594310560001',
            pcId: '59431056',
            societyName: 'Ghodadongri',
            districtScope: 'In District',
            transporterKey: 'SHRI JYOTI ROAD LINES',
            transporterName: 'SHRI JYOTI ROAD LINES',
            transportDateRaw: '12-Dec-2026',
            transportDateIso: '2026-12-12',
            godownType: 'MPWLC',
            issueNo: 'I2359431056202612120001',
            challanNo: '594310560001',
            driverName: 'RAM',
            vehicleNo: 'MP48H0618',
            issuedGodown: 'OM SHATISH',
            commodity: 'धान सादा',
            destination: 'OM SHATISH',
            quantityQtl: 250,
            bags: 625,
            acNoteNo: '',
            acceptedQtyQtl: 0,
            rejectedQtyQtl: 0,
            receivedGodown: '',
            weighbridgeName: 'OM SHATISH',
            loadedWeight: 0,
            emptyWeight: 0,
            whrQty: 0,
            firstSeenAt: '2026-12-13T10:01:00.000Z',
            lastSeenAt: '2026-12-13T10:01:00.000Z',
            lastRunId: 'run-1',
            sourceRef: { url: 'u', drillthroughAction: '103iT0R0R0x0:0', pageNumber: 1, rowIndex: 1 },
            rawRow: [],
          },
        ],
      },
    ],
  });

  assert.equal(initial.challans.length, 1);
  assert.equal(initial.transporters.length, 1);
  assert.equal(initial.societies['59431056'].reconciled, true);

  // Second run: 59431056 fails to fetch, must retain existing challan & mark society stale/failed cleanly
  const partialFail = mergeSocietyTransportDatabase(initial, {
    runId: 'run-2',
    startedAt: '2026-12-13T11:00:00.000Z',
    finishedAt: '2026-12-13T11:00:30.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 250,
        pagesScraped: 0,
        status: 'failed',
        error: 'session_expired',
        challans: [],
      },
    ],
  });

  assert.equal(partialFail.challans.length, 1);
  assert.equal(partialFail.societies['59431056'].status, 'stale_retained');
  assert.equal(partialFail.extractionLogs.length, 2);
  assert.equal(partialFail.extractionLogs[1].status, 'failed');

  // Third run: succeeds with AC note populated — updates AC fields while preserving firstSeenAt
  const updated = mergeSocietyTransportDatabase(partialFail, {
    runId: 'run-3',
    startedAt: '2026-12-13T12:00:00.000Z',
    finishedAt: '2026-12-13T12:01:00.000Z',
    sourceUrl: 'https://mpeuparjan.mp.gov.in/...',
    perSocietyResults: [
      {
        pcId: '59431056',
        societyName: 'Ghodadongri',
        expectedTcHcQtl: 250,
        expectedAcQtl: 250,
        pagesScraped: 1,
        status: 'ok',
        challans: [
          {
            ...initial.challans[0],
            acNoteNo: '2026133100199',
            acceptedQtyQtl: 250,
            receivedGodown: 'OM SHATISH',
            firstSeenAt: '2026-12-13T12:01:00.000Z',
            lastSeenAt: '2026-12-13T12:01:00.000Z',
            lastRunId: 'run-3',
          },
        ],
      },
    ],
  });

  assert.equal(updated.challans.length, 1);
  assert.equal(updated.challans[0].firstSeenAt, '2026-12-13T10:01:00.000Z');
  assert.equal(updated.challans[0].lastSeenAt, '2026-12-13T12:01:00.000Z');
  assert.equal(updated.challans[0].acNoteNo, '2026133100199');
  assert.equal(updated.societies['59431056'].status, 'ok');
  assert.equal(updated.dailySummary[0].dateIso, '2026-12-12');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/tests/society_transport_db.test.js`
Expected: FAIL (`Cannot find module '../lib/society_transport_db'`)

- [ ] **Step 3: Implement `scraper/lib/society_transport_db.js`**

Implement clean CommonJS module exporting `normalizeTransportDate`, `normalizeTransporterKey`, `resolveGridFromDescriptors`, `parseChallanRowsFromGrid`, `reconcileSocietyTotals`, `mergeSocietyTransportDatabase`, matching the exact 22-column mapping verified on the live portal:
- Columns: `[1]=districtScope, [2]=transporterName, [3]=transportDateRaw, [4]=godownType, [5]=issueNo, [6]=challanNo, [7]=driverName, [8]=vehicleNo, [9]=issuedGodown, [10]=commodity, [11]=destination, [12]=quantityQtl, [13]=bags, [14]=acNoteNo, [15]=acceptedQtyQtl, [16]=rejectedQtyQtl, [17]=receivedGodown, [18]=weighbridgeName, [19]=loadedWeight, [20]=emptyWeight, [21]=whrQty`.
- Skip header rows and summary rows (`योग`, `कुल`, `Total`) by requiring a non-empty `issueNo` matching `/^I\d{10,}/i` OR numeric `challanNo` (`>= 8` digits) while row col[1]/col[2] is not summary label.
- Deduplicate within and across pages by `recordKey = "${pcId}|${challanNo || issueNo}"`.
- When merging into `existingDb`, preserve prior challans for societies whose status in the current run is `'failed'` or `'error'` (marking society `status: 'stale_retained'`), whereas for `status === 'ok'` (or `'skipped_zero_qty'`), upsert all current challans keeping earliest `firstSeenAt` and rebuild `transporters` + `dailySummary` + `metadata` cleanly.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test scraper/tests/society_transport_db.test.js`
Expected: PASS (4 passed, 0 failed)

- [ ] **Step 5: Commit**

```bash
git add scraper/lib/society_transport_db.js scraper/tests/society_transport_db.test.js
git commit -m "feat(transport-db): add SSRS 2D grid parser, reconciler, and normalized DB engine"
```

---

### Task 2: Playwright SSRS Drill-Through Scraper + Daemon/Master Integration + Live Data Capture

**Files:**
- Create: `scraper/society_transport_scraper.js`
- Modify: `scraper/daemon_sync.js:230-238`
- Modify: `scraper/master_scraper.js:60-110`
- Modify: `scraper/package.json:7-11`

**Interfaces:**
- Consumes: `scraper/lib/portal_core.js` (`OUTPUT_DIR`, `log`, `loadUrls`, `navigateWithRetry`, `ensureAuthenticatedSession`, `waitForReportReady`, `advanceReportPage`, `launchBrowser`) and `scraper/lib/society_transport_db.js` (`resolveGridFromDescriptors`, `parseChallanRowsFromGrid`, `mergeSocietyTransportDatabase`).
- Produces:
  - `scraper/output/society_transport_db.json` (canonical structured DB)
  - `scraper/output/society_transport_report.xlsx` (multi-sheet Excel backup: `Summary`, `Society_Wise`, `Transporter_Wise`, `Date_Wise`, `All_Challans`, `Extraction_Logs`)

- [ ] **Step 1: Write `scraper/society_transport_scraper.js`**

Design the Playwright SSRS extractor:
- Launch headless `false` by default (matching `kms_reports_scraper.js`, or `--headless` flag supported) and obtain authenticated `{ context, page }` via `ensureAuthenticatedSession(browser, urls)`.
- Helper `loadSocietySummaryTable(page, url)` navigates to `urls.CENTER_TYPE_PROC_URL`, checks `#RadioButton3` (*आज तक*), selects `#ddlDistrict = 'S'` (*समिति स्तरीय*), clicks `#Button1`, waits via `waitForReportReady(page, 25000)`, and inspects `page.frames()` for rows containing an 8-digit center code and `a[onclick*="103iT0R0R0x"]` (recording all rows including 0-qty rows without a link).
- For each discovered society:
  - Skip and log `status: 'skipped_zero_qty'` when `expectedTcHcQtl === 0` or no `103iT` link exists.
  - Otherwise, retry up to `2` attempts per society: re-ensure we are on the fresh `समिति स्तरीय` parent report, click the society's exact `a[onclick*="..."]` inside the SSRS report frame, wait for `waitForReportReady(page, 25000)` + verify frame contains `ट्रक चालान क्रमाँक` (or handle redirect/session expiry cleanly via `inspectPortalPage`), extract DOM cell descriptors `{ text, rowSpan, colSpan }` of the innermost transport table, convert via `resolveGridFromDescriptors` + `parseChallanRowsFromGrid`, and paginate across **all pages** with `advanceReportPage(page, null, { timeoutMs: 25000 })` (max 50 pages safety bound, logging `pagesScraped` and stopping when `reason === 'last_page'` or `'button_disabled'`).
  - Handle mid-run session expiry without fabricating or dropping prior societies: catch error cleanly, mark that society `status: 'failed'` with exact `error`, retain prior DB challans in `mergeSocietyTransportDatabase`, and write atomic JSON + multi-sheet Excel (`society_transport_report.xlsx`).
- Print full reconciliation summary (`pcId | count | expected Qtl | extracted Qtl | status`).

- [ ] **Step 2: Integrate into `scraper/daemon_sync.js`, `scraper/master_scraper.js`, and `scraper/package.json`**

- In `scraper/package.json`, add `"transport": "node society_transport_scraper.js"`.
- In `scraper/daemon_sync.js` inside `runFastAndOptionalSlotCycle` (after `kms_reports_scraper.js`), add `await runNodeScript('society_transport_scraper.js');` so both `run.bat` Option `[4]` and `[5] (1+4)` automatically sync `society_transport_db.json` and push it via `pushUpdatesToRender()`.
- In `scraper/master_scraper.js`, add Phase 4 (`await runScript('society_transport_scraper.js')`).

- [ ] **Step 3: Syntax check and run live portal extraction (reusing valid `scraper/output/state.json`)**

Run:
```powershell
node --check scraper/society_transport_scraper.js
node --check scraper/daemon_sync.js
node --check scraper/master_scraper.js
node scraper/society_transport_scraper.js
```
Expected: All syntax checks exit `0`; `society_transport_scraper.js` traverses all active Betul societies, verifies `qtyDiffQtl === 0` per society, and writes `scraper/output/society_transport_db.json` and `scraper/output/society_transport_report.xlsx`.

- [ ] **Step 4: Commit**

```bash
git add scraper/society_transport_scraper.js scraper/daemon_sync.js scraper/master_scraper.js scraper/package.json scraper/output/society_transport_db.json
git commit -m "feat(scraper): extract all society-level transportation & transporter records across all pages"
```

---

### Task 3: Frontend Schema, IndexedDB Sync & Client Analytics Helpers

**Files:**
- Modify: `src/constants/reportSchemas.js:5-18,100-110`
- Modify: `src/utils/scraperSync.js:7-15,153-165`
- Create: `src/utils/societyTransportAnalytics.js`
- Test: `src/utils/societyTransportAnalytics.test.js`

**Interfaces:**
- Consumes: `REPORT_TYPES.SOCIETY_TRANSPORT = 'society_transport_db'` synced into IndexedDB `euparjan_db` from `scraper/output/society_transport_db.json`.
- Produces (`src/utils/societyTransportAnalytics.js`):
  - `extractTransportDb(rawData) -> { metadata, societies, transporters, challans, dailySummary, extractionLogs }`
  - `filterChallans(challans, filters: { search, pcId, transporter, godown, acStatus, dateFrom, dateTo }) -> Array<ChallanRecord>`
  - `aggregateTransportViews(challans) -> { kpis, bySociety, byTransporter, byDate, byGodown, filterOptions }`
  - `formatQuantityValue(qtyQtl: number, unit: 'MT' | 'Qtl') -> number`
  - `buildTransportCsv(challans, unit: 'MT' | 'Qtl') -> string` (with `\uFEFF` UTF-8 BOM + CSV cell formula neutralization matching spreadsheet safety).

- [ ] **Step 1: Write failing ESM unit tests in `src/utils/societyTransportAnalytics.test.js`**

Test filtering across search query (`vehicleNo`, `challanNo`, `issueNo`, `acNoteNo`, `driverName`), `pcId`, `transporter`, `godown`, `acStatus` (`issued` / `pending`), inclusive `dateFrom..dateTo` bounds, unit conversion (`MT = qtyQtl / 10`), aggregations (`bySociety`, `byTransporter`, `byDate`), and CSV UTF-8 BOM + formula prefix protection (`=`, `+`, `-`, `@`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/utils/societyTransportAnalytics.test.js`
Expected: FAIL (`Cannot find module './societyTransportAnalytics.js'`)

- [ ] **Step 3: Implement `src/utils/societyTransportAnalytics.js`, update `src/constants/reportSchemas.js` & `src/utils/scraperSync.js`**

- Add `SOCIETY_TRANSPORT: 'society_transport_db'` to `REPORT_TYPES` and `REPORT_SCHEMAS` (`cardLabel: 'tr'`, `module: [3]`) in `src/constants/reportSchemas.js`.
- Add `{ id: REPORT_TYPES.SOCIETY_TRANSPORT, file: 'society_transport_db.json' }` to `SYNC_TARGETS` in `src/utils/scraperSync.js` (syncing `[data]` cleanly into IndexedDB `euparjan_db`).
- Implement `extractTransportDb`, `filterChallans`, `aggregateTransportViews`, `formatQuantityValue`, `buildTransportCsv` in `src/utils/societyTransportAnalytics.js`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/utils/societyTransportAnalytics.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/constants/reportSchemas.js src/utils/scraperSync.js src/utils/societyTransportAnalytics.js src/utils/societyTransportAnalytics.test.js
git commit -m "feat(transport): wire IndexedDB sync and client analytics/filtering helpers"
```

---

### Task 4: Society Transportation & Transporter UI Module + Navigation

**Files:**
- Create: `src/modules/transport/SocietyTransportReport.jsx`
- Modify: `src/components/layout/Sidebar.jsx:20-82`
- Modify: `src/App.jsx:72-83,94-156,231-269`

**Interfaces:**
- Consumes: `useReportData(REPORT_TYPES.SOCIETY_TRANSPORT)`, helpers from `src/utils/societyTransportAnalytics.js`, `ExportActions` (`src/components/ui/ExportActions.jsx`), `EmptyState` (`src/components/ui/EmptyState.jsx`), `CENTER_CATEGORIES` (`src/constants/centerMapping.js`).
- Produces: Lazy-loaded `SocietyTransportReport` page at `activeModule === 'societytransport'`.

- [ ] **Step 1: Build `src/modules/transport/SocietyTransportReport.jsx`**

Include all features specified in the design doc matching the app's Navy + Wheat + Devanagari styling:
- **Header & Sync Banner:** Source portal link (`frm_rpt_CenterTypeWise_procurD.aspx`), last extraction timestamp, reconciliation badge (`Reconciled` / `Partial Alert`), `MT / Qtl` unit switcher, **Export CSV** button (`buildTransportCsv`), **Export Excel** multi-sheet workbook button (`XLSX.utils.book_new()` with `Summary`, `Society_Wise`, `Transporter_Wise`, `Date_Wise`, `All_Challans`, `Extraction_Logs`), and `<ExportActions />` for PDF/PNG.
- **KPI Strip (5 cards):** Total Dispatched (`MT`/`Qtl` + Bags), Total Challans, Active Transporters & Unique Vehicles, AC Note Verified % (`Accepted` vs `Pending AC`), Societies Covered / Reconciled count.
- **Filter Toolbar:** Text search (Challan No, Issue No, Vehicle, Driver, Transporter, Godown, AC Note), Society dropdown, Transporter dropdown, Godown dropdown, AC Note Status (`All` / `AC Issued` / `Pending AC`), Date From / Date To inputs, plus Clear Filters button.
- **Five Sub-Tabs:**
  1. `Challans` (All granular truck-challan records with sortable columns & pagination + click row to inspect full record & source traceability)
  2. `Societies` (Society-wise summary table comparing Parent `TC/HC` vs Extracted `TC/HC`, transporters, vehicles, godowns, pending AC, reconciliation badge)
  3. `Transporters` (Transporter leaderboard + Recharts horizontal bar chart + vehicles & societies served)
  4. `Date-wise` (Recharts area/bar daily dispatch trend + date-wise dispatch & AC breakdown table)
  5. `Logs & Trace` (Per-run extraction logs table with status, errors, skipped zero-qty societies, pages scraped, exact portal URL)
- **Traceability Modal:** Clean slide-over/modal displaying all 22 portal fields, weighbridge weights (`loadedWeight`, `emptyWeight`), `firstSeenAt`, `lastSeenAt`, `lastRunId`, `sourceRef` (`url`, `drillthroughAction`, `pageNumber`, `rowIndex`), and raw JSON toggle.

- [ ] **Step 2: Register route in `src/components/layout/Sidebar.jsx` and `src/App.jsx`**

- Add `{ id: 'societytransport', labelHindi: 'परिवहन एवं परिवहनकर्ता', labelEnglish: 'Society Transport', icon: Route }` (or `Truck` / `FileSpreadsheet` from `lucide-react`) right next to `transportmapping` in `NAV_ITEMS`.
- Add `SocietyTransportReport` lazy import, `MODULE_META.societytransport`, and conditional render inside `src/App.jsx`.

- [ ] **Step 3: Verify lint, build, and all unit tests**

Run:
```powershell
npm run lint
npm run build
node --test scraper/tests/society_transport_db.test.js src/utils/societyTransportAnalytics.test.js
```
Expected: `eslint` passes cleanly with 0 errors, `vite build` succeeds cleanly, all unit tests pass.

- [ ] **Step 4: Commit & clean up temporary probe debug files**

Remove temporary probe dumps (`scraper/output/transport_probe_debug.json`, `scraper/output/transport_probe_tChc.json`) and commit module + output.
```bash
git add src/modules/transport/SocietyTransportReport.jsx src/components/layout/Sidebar.jsx src/App.jsx
git commit -m "feat(ui): add Society Transportation & Transporter Information module"
```

---

## Self-Review Check

1. **Spec coverage:**
   - All `समिति स्तरीय` + `आज तक` extraction across all societies & pages: Task 2 (`society_transport_scraper.js`).
   - Structured normalized DB (`societies`, `transporters`, deduplicated `challans`, `dailySummary`, `extractionLogs`) + IndexedDB + Render sync: Tasks 1, 2, 3.
   - New module with society/transporter/date views, search + all filters, charts, Excel/CSV export, source traceability drawer, and extraction logs: Task 4.
2. **Type & signature consistency:**
   - `REPORT_TYPES.SOCIETY_TRANSPORT = 'society_transport_db'` matches `SYNC_TARGETS` (`society_transport_db.json`) and `SocietyTransportReport.jsx` (`useReportData(REPORT_TYPES.SOCIETY_TRANSPORT)`).
   - `challan` keys (`recordKey`, `pcId`, `transporterName`, `transportDateIso`, `challanNo`, `issueNo`, `vehicleNo`, `quantityQtl`, `bags`, `acceptedQtyQtl`, `acNoteNo`, `sourceRef`) match identically across Task 1, Task 3, and Task 4.
3. **Proportion & executability:** All four tasks have clear test/verification commands and zero vague placeholders.
