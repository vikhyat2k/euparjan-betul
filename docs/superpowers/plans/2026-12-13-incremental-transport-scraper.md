# Scheduled Incremental Society Transport Scraper & Consolidated Society-Day Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a twice-daily (`08:00–10:00` and `22:00–24:00` IST) incremental, checkpointed, lock-guarded society transport scraper with Mode 1 (`दिनांकवार`) → Mode 2 (`आज तक`) automatic fallback, 5-gate completeness verification, read-only Completeness Dashboard, and a Single Consolidated Society-Wise Day-Wise Report (`Society_Day_Wise`).

**Architecture:** All scheduling, lock acquisition, checkpoint persistence, and page staging live in standalone CommonJS scraper utilities (`scraper/lib/transport_scheduler.js` + `scraper/lib/society_transport_db.js`) backing `scraper/society_transport_scraper.js` and `scraper/daemon_sync.js`. Read-only state (`transport_scrape_state.json`, `transport_sync_config.json`) syncs automatically alongside `society_transport_db.json` into the React UI (`src/utils/societyTransportAnalytics.js` + `src/modules/transport/SocietyTransportReport.jsx`) without modifying existing DB schemas or exposing write endpoints on Render.

**Tech Stack:** Node.js (`>=20`, `node:test`, `node:assert/strict`), Playwright (`playwright`), SheetJS (`xlsx`), React 19, Lucide icons, Vite 8.

**Spec:** [docs/superpowers/specs/2026-12-13-incremental-transport-scraper-design.md](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/docs/superpowers/specs/2026-12-13-incremental-transport-scraper-design.md)

## Global Constraints

- **Backward-compatible `society_transport_db.json`:** Existing top-level keys (`metadata`, `societies`, `transporters`, `truckMaster`, `challans`, `dailySummary`, `extractionLogs`) and existing dashboard fields must remain intact; non-breaking additions (`archivedChallans`, per-run `audit`) must not break consumers.
- **IST Schedule Defaults (`Asia/Kolkata`):** `windows: [{ id: "morning", start: "08:00", end: "10:00" }, { id: "night", start: "22:00", end: "24:00" }]`, `minIntervalHours: 6`, `catchUpMissedWindowOnStart: true`, `waitNextSlotOnPartialFailure: true`.
- **Re-verification Policy:** `trailingDays: 3`, `reverifyPendingAcDates: true`, `maxReverifyAgeDays: null` (uncapped age for pending AC Notes by default), `periodicFullVerifyDays: 7`.
- **Execution Bounds:** `maxRetriesPerTask: 3`, `retryBackoffMs: [1500, 4000, 8000]`, `lockStaleMinutes: 45`, `maxDetailPages: 50`, qty/AC reconciliation tolerance `±0.05 Qtl`.
- **Cleanup & Git Protection:** `transport_scrape_state.json`, `transport_sync_config.json`, and `transport_scrape.lock` must be in `canonical` inside `cleanupOldOutputs()` (`scraper/lib/portal_core.js`); `scraper/output/transport_scrape.lock` must be in `.gitignore`.
- **No Unverified Complete Status:** No `(date, society)` or `date` may be marked `COMPLETE` without passing all 5 gates (SSRS pagination completeness, non-empty check when qty > 0, Qtl/AC reconciliation within `±0.05`, zero `missed` records).
- **Local Config Only:** Config edits happen only in local `scraper/output/transport_sync_config.json` / CLI flags; React UI and Excel exports remain read-only for config & completeness state.

## Review Focus

- **IST midnight boundary (`22:00–24:00`) & catch-up spacing:** `23:55` IST matches today's `night` window, `00:05` IST starts the new calendar day without consuming yesterday's night slot or tomorrow's morning slot, and startup catch-up running within `< minIntervalHours` of `22:00` suppresses duplicate `night` execution unless `forceTransport` is set (covered in Task 1).
- **Stale crash-resume against shifted SSRS page order:** If Run 1 stages Page 1 (`stagedPages`) before crashing on Page 2, and on Run 2 Page 1's live hash or parent expected qty has changed, stale `stagedPages` for that unit must be discarded cleanly and re-scraped from Page 1 instead of stitching mismatched pages (covered in Task 3).
- **Zero-challan society vs non-zero missing drillthrough:** A society with `expectedTcHcQtl === 0` reaches `COMPLETE` (`status: 'skipped_zero_qty'`, `0` pages), whereas `expectedTcHcQtl > 0` with empty rows or missing drillthrough link fails Gate 2 and never emits `COMPLETE` (covered in Task 2).
- **0-Dispatch Active Society-Days interaction with center category transitions & attribute filters:** Under `centerCategory = 'society'`, a center transitioning `godown -> society` emits 0-dispatch rows only on dates on/after its transition date; whenever `transporter`, `godown`, or `acStatus === 'issued'` filters are active, 0-dispatch padding is suppressed so contradictory empty rows never render (covered in Task 5).
- **Cleanup allowlist & locked-run DB immutability:** Running `cleanupOldOutputs()` retains `transport_scrape_state.json`, `transport_sync_config.json`, and `transport_scrape.lock`, and when `acquireScrapeLock()` rejects an overlapping live PID, `society_transport_db.json` and active state remain byte-untouched (`skipped_locked`) (covered in Task 1 & Task 3).

---

### Task 1: Scheduler Config, State Bootstrapping, Lock Manager & Date Target Planner

**Files:**
- Create: `scraper/lib/transport_scheduler.js`
- Modify: `scraper/lib/portal_core.js:468-509`
- Modify: `.gitignore:10-22`
- Test: `scraper/tests/transport_scheduler.test.js`

**Interfaces:**
- Consumes: `DEFAULT_URLS` / `cleanupOldOutputs` (`scraper/lib/portal_core.js`).
- Produces in `scraper/lib/transport_scheduler.js`:
  - `DEFAULT_SYNC_CONFIG`
  - `loadOrCreateSyncConfig(configPath, overrides = {}) -> object`
  - `loadOrBootstrapScrapeState(statePath, existingDb = null) -> object`
  - `saveScrapeStateAtomic(statePath, state) -> void`
  - `acquireScrapeLock(lockPath, { runId, staleMinutes = 45, nowMs = Date.now(), isPidAlive = defaultIsPidAlive }) -> { acquired: boolean, reason?: string, existingLock?: object }`
  - `releaseScrapeLock(lockPath, runId) -> boolean`
  - `getIstClockParts(date = new Date()) -> { dateIso: string, minutesFromMidnight: number, hhmm: string }`
  - `evaluateScheduledWindow(config, state, nowDate = new Date(), { isStartup = false, forceTransport = false } = {}) -> { shouldRun: boolean, reason: string, slotKey: string | null, windowId: string | null, isCatchUp: boolean }`
  - `markSlotAttempted(state, slotKey, { status, runId, finishedAt }) -> object`
  - `selectTargetDates(config, state, existingDb = null, nowDate = new Date(), cliOptions = {}) -> { queuedDates: string[], skippedDates: string[], reasonsByDate: Record<string, string[]> }`

- [ ] **Step 1: Write the failing test**

Create `scraper/tests/transport_scheduler.test.js` covering config defaults, state bootstrapping from legacy `society_transport_db.json`, atomic live/stale PID locks, IST window evaluation (including `23:55` vs `00:05`, startup catch-up, `minIntervalHours: 6` spacing after `17:30` catch-up, and `waitNextSlotOnPartialFailure`), `selectTargetDates` (trailing 3 days + uncapped old pending-AC dates), and `cleanupOldOutputs` preservation:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  DEFAULT_SYNC_CONFIG,
  loadOrCreateSyncConfig,
  loadOrBootstrapScrapeState,
  saveScrapeStateAtomic,
  acquireScrapeLock,
  releaseScrapeLock,
  evaluateScheduledWindow,
  markSlotAttempted,
  selectTargetDates,
} = require('../lib/transport_scheduler');

test('loadOrCreateSyncConfig persists exact 08:00-10:00 and 22:00-24:00 IST defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-cfg-'));
  const cfgPath = path.join(dir, 'transport_sync_config.json');
  const cfg = loadOrCreateSyncConfig(cfgPath);
  assert.equal(cfg.schedule.windows[0].start, '08:00');
  assert.equal(cfg.schedule.windows[0].end, '10:00');
  assert.equal(cfg.schedule.windows[1].start, '22:00');
  assert.equal(cfg.schedule.windows[1].end, '24:00');
  assert.equal(cfg.reverification.trailingDays, 3);
  assert.equal(cfg.reverification.maxReverifyAgeDays, null);
  assert.equal(fs.existsSync(cfgPath), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('evaluateScheduledWindow handles active windows, 23:55 vs 00:05 boundary, startup catch-up, 6h spacing, and partial wait', () => {
  const cfg = structuredClone(DEFAULT_SYNC_CONFIG);
  let state = { attemptedSlots: {}, lastScheduledRunAt: null };

  // Inside morning window (08:30 IST = 03:00 UTC)
  const rMorning = evaluateScheduledWindow(cfg, state, new Date('2026-12-13T03:00:00.000Z'), { isStartup: false });
  assert.equal(rMorning.shouldRun, true);
  assert.equal(rMorning.slotKey, '2026-12-13#morning');
  assert.equal(rMorning.isCatchUp, false);

  // Partial failure consumes slot -> waits for night window
  state = markSlotAttempted(state, rMorning.slotKey, { status: 'partial', runId: 'r1', finishedAt: '2026-12-13T03:05:00.000Z' });
  const rSameMorning = evaluateScheduledWindow(cfg, state, new Date('2026-12-13T03:30:00.000Z'), { isStartup: false });
  assert.equal(rSameMorning.shouldRun, false);

  // 23:55 IST (18:25 UTC) matches night window; 00:05 IST next day (18:35 UTC) rolls to 2026-12-14 outside windows
  const rNight = evaluateScheduledWindow(cfg, { attemptedSlots: {} }, new Date('2026-12-13T18:25:00.000Z'), { isStartup: false });
  assert.equal(rNight.shouldRun, true);
  assert.equal(rNight.slotKey, '2026-12-13#night');

  const rAfterMidnight = evaluateScheduledWindow(cfg, { attemptedSlots: { '2026-12-13#night': { status: 'ok' } } }, new Date('2026-12-13T18:35:00.000Z'), { isStartup: true });
  assert.equal(rAfterMidnight.shouldRun, false);

  // Startup catch-up at 17:30 IST (12:00 UTC) runs missed morning slot, then skips 22:00 IST night slot due to 6h minIntervalHours
  const catchUp = evaluateScheduledWindow(cfg, { attemptedSlots: {} }, new Date('2026-12-13T12:00:00.000Z'), { isStartup: true });
  assert.equal(catchUp.shouldRun, true);
  assert.equal(catchUp.isCatchUp, true);
  assert.equal(catchUp.slotKey, '2026-12-13#morning');

  const tooSoonState = markSlotAttempted({ attemptedSlots: {} }, '2026-12-13#morning', { status: 'ok', runId: 'r2', finishedAt: '2026-12-13T12:05:00.000Z' });
  const nightTooSoon = evaluateScheduledWindow(cfg, tooSoonState, new Date('2026-12-13T16:35:00.000Z'), { isStartup: false });
  assert.equal(nightTooSoon.shouldRun, false);
});

test('acquireScrapeLock blocks live concurrent runs and reclaims stale dead-PID locks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-lock-'));
  const lockPath = path.join(dir, 'transport_scrape.lock');

  const first = acquireScrapeLock(lockPath, { runId: 'run1', nowMs: 1000, isPidAlive: () => true });
  assert.equal(first.acquired, true);

  const overlap = acquireScrapeLock(lockPath, { runId: 'run2', nowMs: 2000, isPidAlive: () => true });
  assert.equal(overlap.acquired, false);
  assert.equal(overlap.reason, 'skipped_locked');

  const deadTakeover = acquireScrapeLock(lockPath, { runId: 'run3', nowMs: 3000, isPidAlive: (pid) => pid !== process.pid ? true : false });
  assert.equal(deadTakeover.acquired, true);

  assert.equal(releaseScrapeLock(lockPath, 'run3'), true);
  assert.equal(fs.existsSync(lockPath), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('selectTargetDates skips old COMPLETE dates with cleared AC, re-verifies trailing 3d and >45d pending AC dates', () => {
  const cfg = structuredClone(DEFAULT_SYNC_CONFIG);
  const existingDb = {
    societies: { '59431056': { pcId: '59431056', status: 'ok', reconciled: true } },
    challans: [
      { recordKey: '59431056|1', pcId: '59431056', transportDateIso: '2026-10-15', acNoteNo: '', acceptedQtyQtl: 0 },
      { recordKey: '59431056|2', pcId: '59431056', transportDateIso: '2026-12-01', acNoteNo: 'AC1', acceptedQtyQtl: 100 },
      { recordKey: '59431056|3', pcId: '59431056', transportDateIso: '2026-12-11', acNoteNo: 'AC2', acceptedQtyQtl: 100 },
    ],
  };
  const state = {
    lastFullReverifyAt: '2026-12-12T03:00:00.000Z',
    dates: {
      '2026-10-15': { dateIso: '2026-10-15', status: 'COMPLETE', societies: { '59431056': { status: 'COMPLETE' } } },
      '2026-12-01': { dateIso: '2026-12-01', status: 'COMPLETE', societies: { '59431056': { status: 'COMPLETE' } } },
      '2026-12-11': { dateIso: '2026-12-11', status: 'COMPLETE', societies: { '59431056': { status: 'COMPLETE' } } },
      '2026-12-12': { dateIso: '2026-12-12', status: 'FAILED', societies: { '59431056': { status: 'FAILED' } } },
    },
  };
  const sel = selectTargetDates(cfg, state, existingDb, new Date('2026-12-13T05:00:00.000Z'));
  assert.ok(sel.queuedDates.includes('2026-10-15')); // old pending AC uncapped
  assert.ok(!sel.queuedDates.includes('2026-12-01')); // old COMPLETE + cleared AC skipped
  assert.ok(sel.skippedDates.includes('2026-12-01'));
  assert.ok(sel.queuedDates.includes('2026-12-11')); // trailing 3 days
  assert.ok(sel.queuedDates.includes('2026-12-12')); // FAILED
  assert.ok(sel.queuedDates.includes('2026-12-13')); // new today
});

test('bootstrap preserves legacy DB dates as STALE_REVERIFY and saveScrapeStateAtomic writes cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-st-'));
  const stPath = path.join(dir, 'transport_scrape_state.json');
  const legacyDb = {
    societies: { '59431056': { pcId: '59431056', parentExpectedQtyQtl: 100, extractedQtyQtl: 100, reconciled: true, status: 'ok' } },
    challans: [{ recordKey: '59431056|1', pcId: '59431056', transportDateIso: '2026-12-05', quantityQtl: 100, acceptedQtyQtl: 100, acNoteNo: 'A1' }],
  };
  const state = loadOrBootstrapScrapeState(stPath, legacyDb);
  assert.equal(state.dates['2026-12-05'].status, 'STALE_REVERIFY');
  saveScrapeStateAtomic(stPath, state);
  assert.equal(JSON.parse(fs.readFileSync(stPath, 'utf8')).dates['2026-12-05'].status, 'STALE_REVERIFY');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('portal_core cleanupOldOutputs preserves transport state, config, and lock files', () => {
  const portalCore = require('../lib/portal_core');
  const fsDir = portalCore.OUTPUT_DIR;
  assert.equal(typeof portalCore.cleanupOldOutputs, 'function');
  // Assert canonical set protects files inside a temp swap or source inspection via behavior on clean files
  const src = fs.readFileSync(path.join(__dirname, '../lib/portal_core.js'), 'utf8');
  assert.ok(src.includes("'transport_scrape_state.json'"));
  assert.ok(src.includes("'transport_sync_config.json'"));
  assert.ok(src.includes("'transport_scrape.lock'"));
  assert.ok(fsDir);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/tests/transport_scheduler.test.js`  
Expected: FAIL with `Cannot find module '../lib/transport_scheduler'`

- [ ] **Step 3: Implement `scraper/lib/transport_scheduler.js`, `.gitignore` lock ignore, and `cleanupOldOutputs` allowlist**

1. Implement all exported symbols in `scraper/lib/transport_scheduler.js`:
   - Format IST calendar dates with `Intl.DateTimeFormat('en-CA', { timeZone: config.schedule.timezone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })` (handling `"24:xx"` formatting edge case cleanly by clamping `hour === 24 -> 0`).
   - Support `end: "24:00"` (`1440` minutes from midnight).
   - Store `attemptedSlots[slotKey]` AND `lastScheduledRunAt` inside `state`; enforce `minIntervalHours` between runs on the same calendar day (`catchUpMissedWindowOnStart` fires at most once per missed window on startup, selecting the latest past window of today not in `attemptedSlots`).
   - Implement `acquireScrapeLock` using `fs.writeFileSync(lockPath, payload, { flag: 'wx' })`, checking `isPidAlive(pid)` and `(nowMs - startedMs) >= staleMinutes * 60_000`.
   - Seed empty/missing `dates` cleanly inside `loadOrBootstrapScrapeState` from `existingDb.challans` (`status: 'STALE_REVERIFY'`).
2. Add `scraper/output/transport_scrape.lock` to `.gitignore`.
3. Add `'transport_scrape_state.json'`, `'transport_sync_config.json'`, and `'transport_scrape.lock'` to `canonical` in `cleanupOldOutputs()` in `scraper/lib/portal_core.js`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test scraper/tests/transport_scheduler.test.js`  
Expected: All 5 tests PASS (`fail 0`).

- [ ] **Step 5: Commit**

```bash
git add .gitignore scraper/lib/portal_core.js scraper/lib/transport_scheduler.js scraper/tests/transport_scheduler.test.js
git commit -m "feat(scraper): add twice-daily IST scheduler, lockfile manager, and state bootstrapper"
```

---

### Task 2: Record Diff Engine, Archiving & 5-Gate Completeness Verification (`society_transport_db.js`)

**Files:**
- Modify: `scraper/lib/society_transport_db.js:428-610`
- Test: `scraper/tests/society_transport_db.test.js`

**Interfaces:**
- Consumes: Task 1 state shapes.
- Produces in `scraper/lib/society_transport_db.js`:
  - `hashChallanPayload(challan) -> string` (SHA-256 hex of sorted mutable fields)
  - `hashPageRows(challans) -> string`
  - `computeRecordDiff(priorChallans = [], nextChallans = [], { expectedQtyQtl = 0, prevExpectedQtyQtl = 0, expectedAcQtl = 0, tol = 0.05 } = {}) -> { extracted: object[], updated: object[], duplicate: object[], archived: object[], missed: object[], counts: { extracted, updated, duplicate, archived, missed }, reconciled: boolean, qtyDiffQtl: number, acDiffQtl: number }`
  - `verifySocietyCompleteness({ expectedQtyQtl, prevExpectedQtyQtl, expectedAcQtl, extractedChallans, priorChallans, pages, totalPages, paginationStoppedPrematurely = false }) -> { passed: boolean, gateFailures: string[], diff: object, extractedQtyQtl: number, extractedAcQtl: number, pagesCompleted: number }`
  - `commitVerifiedSocietySlice(existingDb, { pcId, societyName, challans, archived = [], expectedTcHcQtl, expectedAcQtl, pagesScraped, audit }, runMeta) -> nextDb`
  - Preserves backward-compatible `mergeSocietyTransportDatabase(existingDb, runInput)` (populating non-breaking `archivedChallans` and `audit` totals in `extractionLogs`).

- [ ] **Step 1: Write the failing tests**

Append tests to `scraper/tests/society_transport_db.test.js` covering:
- `computeRecordDiff` counts `extracted` (new key), `updated` (added `acNoteNo` / changed `acceptedQtyQtl` / `receivedGodown`), and `duplicate` (identical payload), preserving `firstSeenAt`.
- Vanished `recordKey` when `expectedQtyQtl < prevExpectedQtyQtl` and extracted matches new `expectedQtyQtl` -> counts `archived`, passes `reconciled === true`.
- Vanished `recordKey` when `expectedQtyQtl >= prevExpectedQtyQtl` -> counts `missed`, fails Gate 4 (`verifySocietyCompleteness.passed === false`).
- `verifySocietyCompleteness` fails Gate 1 if `Object.keys(pages).length < totalPages` or `paginationStoppedPrematurely === true`, and fails Gate 2 if `expectedQtyQtl > 0` with `0` challans, while passing `expectedQtyQtl === 0` with `0` challans (`skipped_zero_qty`).

```js
test('verifySocietyCompleteness enforces all 5 gates including vanished record diff vs reconciled portal removal', () => {
  const {
    computeRecordDiff,
    verifySocietyCompleteness,
  } = require('../lib/society_transport_db');

  const prior = [
    { recordKey: '59431056|1', pcId: '59431056', challanNo: '1', quantityQtl: 100, bags: 250, acNoteNo: '', acceptedQtyQtl: 0, rejectedQtyQtl: 0, receivedGodown: '', vehicleNo: 'MP48H0575', weighbridgeName: '', whrQty: 0, firstSeenAt: 't0' },
    { recordKey: '59431056|2', pcId: '59431056', challanNo: '2', quantityQtl: 50, bags: 125, acNoteNo: 'AC2', acceptedQtyQtl: 50, rejectedQtyQtl: 0, receivedGodown: 'G1', vehicleNo: 'MP48H0575', weighbridgeName: '', whrQty: 0, firstSeenAt: 't0' },
  ];

  // Late AC update on #1, #2 vanished unexpectedly without portal expected shrinking
  const missingDrop = verifySocietyCompleteness({
    expectedQtyQtl: 150,
    prevExpectedQtyQtl: 150,
    expectedAcQtl: 150,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior,
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(missingDrop.passed, false);
  assert.equal(missingDrop.diff.counts.missed, 1);

  // Reconciled portal cancellation (#2 cancelled on portal, expected drops 150 -> 100)
  const cancelledOk = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 150,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior,
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 1,
  });
  assert.equal(cancelledOk.passed, true);
  assert.equal(cancelledOk.diff.counts.updated, 1);
  assert.equal(cancelledOk.diff.counts.archived, 1);
  assert.equal(cancelledOk.diff.counts.missed, 0);

  // Incomplete pagination fails Gate 1 even if qty happens to equal
  const partialPages = verifySocietyCompleteness({
    expectedQtyQtl: 100,
    prevExpectedQtyQtl: 100,
    expectedAcQtl: 100,
    extractedChallans: [{ ...prior[0], acNoteNo: 'AC1', acceptedQtyQtl: 100, receivedGodown: 'G1' }],
    priorChallans: prior.slice(0, 1),
    pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 1 } },
    totalPages: 2,
  });
  assert.equal(partialPages.passed, false);
  assert.ok(partialPages.gateFailures.includes('incomplete_pagination'));

  // Zero-challan society passes only when expectedQtyQtl === 0; non-zero with 0 rows fails Gate 2
  assert.equal(
    verifySocietyCompleteness({ expectedQtyQtl: 0, extractedChallans: [], priorChallans: [], pages: {}, totalPages: 0 }).passed,
    true
  );
  assert.equal(
    verifySocietyCompleteness({ expectedQtyQtl: 40, extractedChallans: [], priorChallans: [], pages: { '1': { status: 'PAGE_VERIFIED', rowCount: 0 } }, totalPages: 1 }).passed,
    false
  );
  assert.equal(typeof computeRecordDiff, 'function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/tests/society_transport_db.test.js`  
Expected: FAIL because `verifySocietyCompleteness` and `computeRecordDiff` are not defined.

- [ ] **Step 3: Implement diff engine, verification gates, and archived removal support in `scraper/lib/society_transport_db.js`**

- Hash challans deterministically with `crypto.createHash('sha256')` over `[quantityQtl, bags, acNoteNo, acceptedQtyQtl, rejectedQtyQtl, receivedGodown, vehicleNo, weighbridgeName, whrQty, transportDateIso]`.
- In `commitVerifiedSocietySlice` and `mergeSocietyTransportDatabase`, retain `archivedChallans` array cleanly (appending/updating archived entries with `removedReason: 'reconciled_portal_removal'` and `removedAt` without polluting active `challans`) and record `audit: { extracted, updated, duplicate, archived, missed }` in `extractionLogs`.
- Never mark a unit complete if `gateFailures.length > 0` or `paginationStoppedPrematurely`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test scraper/tests/society_transport_db.test.js`  
Expected: All existing + new tests PASS (`fail 0`).

- [ ] **Step 5: Commit**

```bash
git add scraper/lib/society_transport_db.js scraper/tests/society_transport_db.test.js
git commit -m "feat(scraper): add record-level diff engine and 5-gate completeness verification"
```

---

### Task 3: Incremental Mode 1 (`दिनांकवार`) → Mode 2 (`आज तक`) Scraper Engine & Crash Resume

**Files:**
- Modify: `scraper/society_transport_scraper.js:1-603`
- Test: `scraper/tests/society_transport_scraper.test.js`

**Interfaces:**
- Consumes: Task 1 (`transport_scheduler.js`), Task 2 (`society_transport_db.js`).
- Produces in `scraper/society_transport_scraper.js`:
  - `parseScraperCliArgs(argv = process.argv.slice(2)) -> { headless, scheduled, ignoreSchedule, mode, date, from, to, reverify, full }`
  - `detectAndRunMode1ForDate(page, urls, dateIso, runId, existingSocieties, stagedHelper) -> { supported: boolean, reason?: string, perSociety?: Array }` (probes `#RadioButton2` `दिनांकवार` date controls, validates returned child rows match `dateIso` strictly before trusting results)
  - `runIncrementalSocietyTransportScraper({ adapter = null, paths = {}, cliOptions = {}, nowDate = new Date(), syncConfig = null } = {}) -> Promise<{ status, modeUsed, fallbackReason, audit, state, db }>` (adapter-injectable core so tests exercise full Playwright-equivalent orchestration & crash recovery without network calls; default adapter drives real Playwright via `portal_core.js`).
  - `writeExcelWorkbook(db, filePath, scrapeState = null)` (adds `Society_Day_Wise` and `Completeness_Status` sheets alongside existing workbook sheets).

- [ ] **Step 1: Write the failing crash-resume, Mode 1→Mode 2 fallback, locked skip, and shifted-page invalidation tests**

Create `scraper/tests/society_transport_scraper.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runIncrementalSocietyTransportScraper, parseScraperCliArgs } = require('../society_transport_scraper');

test('parseScraperCliArgs parses mode, date range, reverify, full, and scheduled flags', () => {
  const parsed = parseScraperCliArgs(['--headless', '--scheduled', '--mode=auto', '--from=2026-12-01', '--to=2026-12-10', '--reverify']);
  assert.deepEqual(parsed, {
    headless: true,
    scheduled: true,
    ignoreSchedule: false,
    mode: 'auto',
    date: null,
    from: '2026-12-01',
    to: '2026-12-10',
    reverify: true,
    full: false,
  });
});

test('Mode 1 fallback to Mode 2 stages page 1 on Society #3 Page 2 failure, keeps DB stale_retained, resumes at Page 2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-e2e-'));
  const paths = {
    dbPath: path.join(dir, 'society_transport_db.json'),
    xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
    statePath: path.join(dir, 'transport_scrape_state.json'),
    configPath: path.join(dir, 'transport_sync_config.json'),
    lockPath: path.join(dir, 'transport_scrape.lock'),
  };

  // Seed Society 59431058 prior challan so stale_retained preservation can be verified
  fs.writeFileSync(paths.dbPath, JSON.stringify({
    metadata: { counts: { societies: 3 } },
    societies: { '59431058': { pcId: '59431058', parentExpectedQtyQtl: 100, extractedQtyQtl: 100, reconciled: true, status: 'ok' } },
    challans: [{ recordKey: '59431058|OLD1', pcId: '59431058', societyName: 'S3', transportDateIso: '2026-12-12', quantityQtl: 100, bags: 250, acNoteNo: '', acceptedQtyQtl: 0, rejectedQtyQtl: 0, receivedGodown: '' }],
    extractionLogs: [],
  }));

  const visitedPages = [];
  let failOnce = true;

  const mockAdapter = {
    fetchCumulativeParentSummary: async () => [
      { pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 50, expectedAcQtl: 50, drillthroughAction: 'act1', parentPage: 1 },
      { pcId: '59431057', societyName: 'S2', expectedTcHcQtl: 60, expectedAcQtl: 60, drillthroughAction: 'act2', parentPage: 1 },
      { pcId: '59431058', societyName: 'S3', expectedTcHcQtl: 180, expectedAcQtl: 100, drillthroughAction: 'act3', parentPage: 1 },
    ],
    probeAndRunMode1Date: async () => ({
      supported: false,
      reason: 'subreport_ignored_date_filter',
    }),
    scrapeCumulativeSocietyPage: async (soc, pageNum) => {
      visitedPages.push(`${soc.pcId}#p${pageNum}`);
      if (soc.pcId === '59431058' && pageNum === 2 && failOnce) {
        failOnce = false;
        throw new Error('simulated_network_drop');
      }
      const data = {
        '59431056#1': [{ recordKey: '59431056|1', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: '1', quantityQtl: 50, bags: 125, acNoteNo: 'A1', acceptedQtyQtl: 50 }],
        '59431057#1': [{ recordKey: '59431057|2', pcId: '59431057', societyName: 'S2', transportDateIso: '2026-12-13', challanNo: '2', quantityQtl: 60, bags: 150, acNoteNo: 'A2', acceptedQtyQtl: 60 }],
        '59431058#1': [{ recordKey: '59431058|OLD1', pcId: '59431058', societyName: 'S3', transportDateIso: '2026-12-12', challanNo: 'OLD1', quantityQtl: 100, bags: 250, acNoteNo: '', acceptedQtyQtl: 0 }],
        '59431058#2': [{ recordKey: '59431058|NEW2', pcId: '59431058', societyName: 'S3', transportDateIso: '2026-12-13', challanNo: 'NEW2', quantityQtl: 80, bags: 200, acNoteNo: 'A3', acceptedQtyQtl: 80 }],
      };
      // wait: keep AC total consistent (OLD1 AC=0, NEW2 AC=100 or match expectedAcQtl=80/100)
      return {
        challans: data[`${soc.pcId}#${pageNum}`].map((c) => soc.pcId === '59431058' && pageNum === 2 ? { ...c, acceptedQtyQtl: 100 } : c),
        totalPages: soc.pcId === '59431058' ? 2 : 1,
        hasNext: soc.pcId === '59431058' && pageNum === 1,
      };
    },
  };

  // Run 1: fails on S3 page 2 after staging page 1; S1 & S2 commit cleanly, S3 retains OLD1 in DB
  const r1 = await runIncrementalSocietyTransportScraper({
    adapter: mockAdapter,
    paths,
    nowDate: new Date('2026-12-13T03:30:00.000Z'),
    syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
  });
  assert.equal(r1.status, 'partial');
  assert.equal(r1.modeUsed, 'mode2_cumulative_fallback');
  assert.equal(r1.fallbackReason, 'subreport_ignored_date_filter');
  const midDb = JSON.parse(fs.readFileSync(paths.dbPath, 'utf8'));
  assert.ok(midDb.challans.some((c) => c.recordKey === '59431058|OLD1'));
  assert.ok(!midDb.challans.some((c) => c.recordKey === '59431058|NEW2'));
  const midState = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
  assert.ok(Object.keys(midState.stagedPages).some((k) => k.includes('59431058')));

  // Run 2: skips S1 & S2 (unchanged COMPLETE) AND skips S3 page 1 (staged resume), visits only S3#p2!
  visitedPages.length = 0;
  const r2 = await runIncrementalSocietyTransportScraper({
    adapter: mockAdapter,
    paths,
    nowDate: new Date('2026-12-13T04:00:00.000Z'),
    syncConfig: { execution: { preferredMode: 'auto', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
  });
  assert.equal(r2.status, 'ok');
  assert.deepEqual(visitedPages, ['59431058#p2']);
  const finalDb = JSON.parse(fs.readFileSync(paths.dbPath, 'utf8'));
  assert.equal(finalDb.challans.length, 4);
  assert.equal(finalDb.societies['59431058'].status, 'ok');
  assert.equal(fs.existsSync(paths.xlsxPath), true);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('runIncrementalSocietyTransportScraper rejects overlapping lock with zero DB mutation and discards stale stagedPages if expected qty shifted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-lck-'));
  const paths = {
    dbPath: path.join(dir, 'society_transport_db.json'),
    xlsxPath: path.join(dir, 'society_transport_report.xlsx'),
    statePath: path.join(dir, 'transport_scrape_state.json'),
    configPath: path.join(dir, 'transport_sync_config.json'),
    lockPath: path.join(dir, 'transport_scrape.lock'),
  };
  fs.writeFileSync(paths.dbPath, '{"challans":[]}');
  fs.writeFileSync(paths.lockPath, JSON.stringify({ pid: process.pid, runId: 'other', startedAt: new Date().toISOString() }));
  const locked = await runIncrementalSocietyTransportScraper({ adapter: { fetchCumulativeParentSummary: async () => [] }, paths });
  assert.equal(locked.status, 'skipped_locked');
  assert.equal(fs.readFileSync(paths.dbPath, 'utf8'), '{"challans":[]}');
  fs.rmSync(paths.lockPath);

  // Shifted expectedQtyQtl discards stale staged page 1 and starts fresh from p1
  fs.writeFileSync(paths.statePath, JSON.stringify({
    schemaVersion: 1,
    stagedPages: {
      'mode2|59431056|p1': { mode: 'mode2_cumulative_fallback', pcId: '59431056', expectedQtyQtl: 50, pageNumber: 1, totalPages: 2, challans: [{ recordKey: '59431056|X', pcId: '59431056', transportDateIso: '2026-12-13', quantityQtl: 50 }] },
    },
    cumulativeSocieties: { '59431056': { status: 'IN_PROGRESS', expectedQtyQtl: 50, lastCheckpointPage: 1 } },
    dates: {},
    runHistory: [],
  }));
  const seen = [];
  await runIncrementalSocietyTransportScraper({
    paths,
    nowDate: new Date('2026-12-13T04:00:00.000Z'),
    syncConfig: { execution: { preferredMode: 'cumulative', maxRetriesPerTask: 1, retryBackoffMs: [10] } },
    adapter: {
      fetchCumulativeParentSummary: async () => [{ pcId: '59431056', societyName: 'S1', expectedTcHcQtl: 75, expectedAcQtl: 75, drillthroughAction: 'a', parentPage: 1 }],
      scrapeCumulativeSocietyPage: async (soc, p) => {
        seen.push(p);
        return { challans: [{ recordKey: '59431056|NEW', pcId: '59431056', societyName: 'S1', transportDateIso: '2026-12-13', challanNo: 'NEW', quantityQtl: 75, bags: 188, acNoteNo: 'A', acceptedQtyQtl: 75 }], totalPages: 1, hasNext: false };
      },
    },
  });
  assert.deepEqual(seen, [1]);
  fs.rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/tests/society_transport_scraper.test.js`  
Expected: FAIL because `runIncrementalSocietyTransportScraper` / `parseScraperCliArgs` are not exported yet.

- [ ] **Step 3: Refactor & implement incremental scraper in `scraper/society_transport_scraper.js`**

- Extract Playwright page navigation into default `createPlaywrightAdapter(urls, headless)` supporting both `probeAndRunMode1Date` (`#ddlDistrict = 'S'`, `#RadioButton2` date fields detection, child date check rejecting off-date rows with `'subreport_ignored_date_filter'`) and page-by-page `scrapeCumulativeSocietyPage`.
- Always fetch `#RadioButton3` cumulative parent summary once per run to keep cumulative society baselines & silent change detection current.
- In `runIncrementalSocietyTransportScraper`: acquire lock (`finally` release), evaluate queued dates (`--date` / `--from..--to` / `--reverify` / `--full`), and in Mode 2 skip any society whose `cumulativeSocieties[pcId].status === 'COMPLETE'`, `reconciled === true`, `(expectedQtyQtl, expectedAcQtl)` match the cumulative parent summary, and that holds no pending-AC or `STALE_REVERIFY`/`FAILED` dates (unless `--reverify` or `--full` is explicitly set). For active/incomplete societies, stage each page atomically into `stagedPages` inside `transport_scrape_state.json` (clearing stale `stagedPages` if `expectedQtyQtl` changed or `lastPageHash` mismatched), retry transient failures up to `maxRetriesPerTask`, run Gate 1–5 (`verifySocietyCompleteness`), commit completed societies into `society_transport_db.json`, project `(date, society)` state entries, push audit summary to `state.runHistory`, and export Excel workbook with `Society_Day_Wise` + `Completeness_Status` sheets.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test scraper/tests/society_transport_scraper.test.js scraper/tests/society_transport_db.test.js scraper/tests/transport_scheduler.test.js`  
Expected: All PASS (`fail 0`).

- [ ] **Step 5: Commit**

```bash
git add scraper/society_transport_scraper.js scraper/tests/society_transport_scraper.test.js
git commit -m "feat(scraper): add Mode 1/2 incremental scraping, staged crash-resume, and Excel completeness sheets"
```

---

### Task 4: Scheduled Daemon Integration (`daemon_sync.js` & `START_LIVE_SYNC.ps1`)

**Files:**
- Modify: `scraper/daemon_sync.js:33-338`
- Modify: `START_LIVE_SYNC.ps1:1-10`
- Test: `scraper/tests/daemon_schedule.test.js`

**Interfaces:**
- Consumes: Task 1 (`loadOrCreateSyncConfig`, `loadOrBootstrapScrapeState`, `saveScrapeStateAtomic`, `evaluateScheduledWindow`, `markSlotAttempted`) and Task 3 (`society_transport_scraper.js --scheduled` / `--force-transport` / `--headless`).
- Produces in `scraper/daemon_sync.js`:
  - `checkAndRunScheduledTransport({ rootDir, outputDir, nowDate, isStartup, forceTransport, runnerFn }) -> Promise<{ triggered: boolean, decision: object, ok?: boolean }>`
  - Decouples `society_transport_scraper.js` out of `runFastAndOptionalSlotCycle` (so fast 60m cycles keep `kms_reports_scraper.js` + `recon_scraper.js`, while `society_transport_scraper.js` runs on the `08:00–10:00` / `22:00–24:00` IST schedule + startup catch-up + 1-minute schedule tick, guarded by `enqueueSync` mutex and 6-minute keep-alive!).
  - Adds `--force-transport` and `--mode=<auto|date_filter|cumulative>` flags + updates `START_LIVE_SYNC.ps1` status banner.

- [ ] **Step 1: Write the failing test**

Create `scraper/tests/daemon_schedule.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkAndRunScheduledTransport } = require('../daemon_sync');

test('checkAndRunScheduledTransport decouples 60m loop, runs missed morning catch-up once on startup, and consumes partial slot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-'));
  let invoked = [];
  const res1 = await checkAndRunScheduledTransport({
    outputDir: dir,
    nowDate: new Date('2026-12-13T05:30:00.000Z'), // 11:00 IST (after 08:00-10:00 morning)
    isStartup: true,
    runnerFn: async (script, extraArgs) => {
      invoked.push([script, extraArgs]);
      return { ok: true, runStatus: 'partial', runId: 'tr_partial_1' };
    },
  });
  assert.equal(res1.triggered, true);
  assert.equal(invoked[0][0], 'society_transport_scraper.js');

  // Next tick at 11:05 IST stays skipped (partial consumed morning slot, waiting for night window)
  const res2 = await checkAndRunScheduledTransport({
    outputDir: dir,
    nowDate: new Date('2026-12-13T05:35:00.000Z'),
    isStartup: false,
    runnerFn: async () => { invoked.push(['should_not_run']); return { ok: true }; },
  });
  assert.equal(res2.triggered, false);
  assert.equal(invoked.length, 1);

  fs.rmSync(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/tests/daemon_schedule.test.js`  
Expected: FAIL (daemon_sync does not export `checkAndRunScheduledTransport` yet; also guard `if (require.main === module)` in `daemon_sync.js` so importing in unit tests never starts Chrome!).

- [ ] **Step 3: Update `scraper/daemon_sync.js` & `START_LIVE_SYNC.ps1`**

- Guard CLI bootstrap in `daemon_sync.js` behind `if (require.main === module)`.
- Remove unconditional `await runNodeScript('society_transport_scraper.js')` from `runFastAndOptionalSlotCycle` (lines `232`), delegating startup catch-up and 1-minute window ticks to `enqueueSync(() => checkAndRunScheduledTransport(...))` + `pushUpdatesToRender()` on trigger.
- Support `--force-transport` and `--mode=...`; update `START_LIVE_SYNC.ps1` startup banner cleanly (`Transport: 08:00-10:00 & 22:00-24:00 IST`).

- [ ] **Step 4: Run test to verify pass**

Run: `node --test scraper/tests/daemon_schedule.test.js`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scraper/daemon_sync.js START_LIVE_SYNC.ps1 scraper/tests/daemon_schedule.test.js
git commit -m "feat(scraper): schedule incremental transport scraper at 08:00-10:00 and 22:00-24:00 IST in daemon_sync"
```

---

### Task 5: Client Schema/Sync Wiring & Consolidated Society-Day Analytics (`societyTransportAnalytics.js`)

**Files:**
- Modify: `src/constants/reportSchemas.js:5-20,147-168`
- Modify: `src/utils/scraperSync.js:7-17`
- Modify: `src/utils/societyTransportAnalytics.js:948-1063`
- Test: `src/utils/societyTransportAnalytics.test.js`

**Interfaces:**
- Produces in `reportSchemas.js` & `scraperSync.js`:
  - `REPORT_TYPES.TRANSPORT_SCRAPE_STATE = 'transport_scrape_state'`
  - `REPORT_TYPES.TRANSPORT_SYNC_CONFIG = 'transport_sync_config'` (`internalOnly: true` schemas + `SYNC_TARGETS`)
- Produces in `src/utils/societyTransportAnalytics.js`:
  - `extractTransportScrapeState(rawData) -> object | null`
  - `extractTransportSyncConfig(rawData) -> object | null`
  - `buildSocietyDaySummary({ challans = [], societies = {}, dailySummary = [], centerRegistry = null, filters = {}, tripRules = {}, persistedMaster = {}, groupingMode = 'society_first', includeZeroDispatch = false } = {}) -> { rows: Array, groups: Array, grandTotal: object, zeroDispatchSuppressed: boolean }`

- [ ] **Step 1: Write the failing test**

Append tests to `src/utils/societyTransportAnalytics.test.js` covering:
- `buildSocietyDaySummary` groups `(pcId, dateIso)` computing `clusterDayChallans` `truckTrips`, `uniqueTrucks`, `repeatTripTrucks`, `challans`, `qtyQtl`, `bags`, `acQtl`, `pendingAcQtyQtl`, `acPercent`, and `godowns`, plus accurate per-society and per-date subtotals under `'society_first'` and `'date_first'`, and `grandTotal`.
- `includeZeroDispatch: true` emits `0-dispatch` active society-days across `societies × dailySummary`, filters dynamically per date with `centerRegistry` (`godown -> society` effective date!), and sets `zeroDispatchSuppressed: true` (emitting zero synthetic 0-rows) whenever `filters.godown`, `filters.transporter`, or `filters.acStatus === 'issued'` is active.

```js
test('buildSocietyDaySummary computes consolidated rows/subtotals, dynamic 0-dispatch category dates, and suppresses 0-rows under attribute filters', async () => {
  const { buildSocietyDaySummary } = await import('./societyTransportAnalytics.js');
  const registry = {
    schemaVersion: 1,
    centres: {
      '59431060': { pcId: '59431060', initialCategory: 'godown' },
    },
    transitions: [
      { id: 't1', pcId: '59431060', newCategory: 'society', effectiveDate: '2026-12-05', status: 'active' },
    ],
  };
  const dailySummary = [
    { dateIso: '2026-12-03', dateDisplay: '03-Dec-2026' },
    { dateIso: '2026-12-05', dateDisplay: '05-Dec-2026' },
  ];

  // Filter centerCategory='society' with includeZeroDispatch=true -> 59431060 appears on 2026-12-05 (0-dispatch) but NOT on 2026-12-03 (when it was godown)
  const padded = buildSocietyDaySummary({
    challans: SAMPLE_DB.challans,
    societies: SAMPLE_DB.societies,
    dailySummary,
    centerRegistry: registry,
    filters: { centerCategory: 'society', dateFrom: '2026-12-03', dateTo: '2026-12-05' },
    groupingMode: 'society_first',
    includeZeroDispatch: true,
  });
  assert.equal(padded.zeroDispatchSuppressed, false);
  const s60Rows = padded.rows.filter((r) => r.pcId === '59431060');
  assert.equal(s60Rows.some((r) => r.dateIso === '2026-12-03'), false);
  assert.equal(s60Rows.some((r) => r.dateIso === '2026-12-05' && r.isZeroDispatch === true), true);

  // When godown filter is set, 0-dispatch rows are suppressed cleanly
  const suppressed = buildSocietyDaySummary({
    challans: [],
    societies: SAMPLE_DB.societies,
    dailySummary,
    filters: { godown: 'OM SHATISH' },
    includeZeroDispatch: true,
  });
  assert.equal(suppressed.zeroDispatchSuppressed, true);
  assert.equal(suppressed.rows.length, 0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/utils/societyTransportAnalytics.test.js`  
Expected: FAIL (`buildSocietyDaySummary` not exported).

- [ ] **Step 3: Implement `buildSocietyDaySummary` + `extractTransportScrapeState` + sync targets**

- Register `TRANSPORT_SCRAPE_STATE` & `TRANSPORT_SYNC_CONFIG` in `src/constants/reportSchemas.js` (`internalOnly: true`) and `src/utils/scraperSync.js`.
- Implement `buildSocietyDaySummary`, `extractTransportScrapeState`, `extractTransportSyncConfig` in `src/utils/societyTransportAnalytics.js` reusing `clusterDayChallans` and `resolveCenterCategoryAtDate`.

- [ ] **Step 4: Run test & ESLint to verify pass**

Run: `node --test src/utils/societyTransportAnalytics.test.js` and `npx eslint src/constants/reportSchemas.js src/utils/scraperSync.js src/utils/societyTransportAnalytics.js`  
Expected: PASS, 0 lint errors.

- [ ] **Step 5: Commit**

```bash
git add src/constants/reportSchemas.js src/utils/scraperSync.js src/utils/societyTransportAnalytics.js src/utils/societyTransportAnalytics.test.js
git commit -m "feat(analytics): add consolidated society-day aggregation and scrape-state sync wiring"
```

---

### Task 6: UI Consolidated Society-Day Report, Completeness Dashboard & Final Full-Stack Verification (`SocietyTransportReport.jsx`)

**Files:**
- Modify: `src/modules/transport/SocietyTransportReport.jsx:1-1711`

**Interfaces:**
- Consumes: Task 5 (`buildSocietyDaySummary`, `extractTransportScrapeState`, `extractTransportSyncConfig`, `REPORT_TYPES.TRANSPORT_SCRAPE_STATE`, `REPORT_TYPES.TRANSPORT_SYNC_CONFIG`).

- [ ] **Step 1: Add data subscriptions & tab state for `society_day` consolidated report**

- Subscribe to `useReportData(REPORT_TYPES.TRANSPORT_SCRAPE_STATE)` + `REPORT_TYPES.TRANSPORT_SYNC_CONFIG` with static `/scraper/output/*.json` fallbacks inside `SocietyTransportReport.jsx`.
- Add `TAB_LABELS.society_day = 'Society-Day Consolidated'` and tab `{ id: 'society_day', label: 'समिति-दिनांक समेकित / Society-Day Consolidated (${societyDayData.rows.length})' }`.
- Persist `societyDayGrouping` (`'society_first'` | `'date_first'`) and `includeZeroDispatch` cleanly in component + view snapshots.

- [ ] **Step 2: Render Consolidated Society-Wise Day-Wise Report tab & `Society_Day_Wise` Excel export**

- Controls bar inside tab: **Society-wise Daily / Date-wise by Society** toggle + **Include 0-Dispatch Active Society-Days** checkbox (showing subtle note when `zeroDispatchSuppressed` is active due to Transporter/Godown/AC-Issued filter).
- Table columns: `क्र.`, `दिनांक (Date)`, `PC ID & समिति / Society`, `ट्रक ट्रिप`, `अद्वितीय ट्रक`, `चालान`, `Dispatched (MT/Qtl)`, `Bags`, `AC Accepted`, `Pending AC`, `AC %`, `गोदाम / Godown(s)`.
- Group subtotal rows (`Society Subtotal` / `Daily Subtotal`), Grand Total footer, row click drilling directly into `drillToChallans({ pcIdFilter, dateFrom: row.dateIso, dateTo: row.dateIso })`, and `Society_Day_Wise` Excel sheet in `handleExportExcel`.

- [ ] **Step 3: Enhance `सिंक लॉग / Extraction Logs` with Completeness & Task Status Dashboard + `Completeness_Status` Excel sheet**

- Read-only **Scheduler & Mode Banner** (`08:00–10:00` & `22:00–24:00` IST, Startup Catch-Up, Re-verify `Trailing 3d + All Pending-AC Dates`, active `Mode 1 / Mode 2 Fallback` + `fallbackReason`).
- 4 KPI cards (`Complete Dates`, `Pending / Incomplete Tasks`, `Failed Tasks`, `Pending-AC Re-verify Queue`).
- **Run Audit History Table** displaying `Extracted`, `Updated`, `Duplicate`, `Archived`, and `Missed` counts per run.
- Filterable **Date × Society Task Matrix** (`All / Incomplete & Failed / Complete`) showing status badges, `pagesCompleted/totalPages`, retries, expected vs extracted qty, and error notes, plus `Completeness_Status` Excel sheet in `handleExportExcel`.

- [ ] **Step 4: Run complete test suite, scoped ESLint, Vite build & Playwright smoke check**

1. Run unit/integration suite:
   `node --test scraper/tests/transport_scheduler.test.js scraper/tests/society_transport_db.test.js scraper/tests/society_transport_scraper.test.js scraper/tests/daemon_schedule.test.js src/utils/societyTransportAnalytics.test.js src/utils/centerCategoryRegistry.test.js src/utils/analyticsCategoryIntegration.test.js server/centerRegistryApi.test.js`
   Expected: All PASS, `0` failed, `0` skipped.
2. Run ESLint on modified source files:
   `npx eslint src/constants/reportSchemas.js src/utils/scraperSync.js src/utils/societyTransportAnalytics.js src/utils/societyTransportAnalytics.test.js src/modules/transport/SocietyTransportReport.jsx`
   Expected: `0` errors.
3. Run production build: `npm run build`
   Expected: `✓ built in ...s`
4. Run headless Playwright E2E check against built dist / dev server verifying `Society-Day Consolidated` tab, grouping switch, 0-dispatch toggle, challan drilldown + `Back to Society-Day Consolidated`, and `Extraction Logs` completeness panel (`0` console/page errors).

- [ ] **Step 5: Commit & Verify Final State**

```bash
git add docs/superpowers/specs/2026-12-13-incremental-transport-scraper-design.md docs/superpowers/plans/2026-12-13-incremental-transport-scraper.md src/modules/transport/SocietyTransportReport.jsx
git commit -m "feat(ui): add consolidated society-day report, completeness dashboard, and Excel sheets"
```
