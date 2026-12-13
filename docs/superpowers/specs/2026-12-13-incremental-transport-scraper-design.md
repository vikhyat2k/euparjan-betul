# Design Spec: Scheduled Incremental Society Transport Scraper, Completeness Verification & Consolidated Society-Day Report

**Date:** 2026-12-13  
**Module:** परिवहन एवं परिवहनकर्ता (Society-Level Transportation & Transporter Information Module)  
**Primary Source:** `https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx`  
**Status:** Updated After Builder Review — Pending Final User Approval

---

## 1. Intent & Why

Currently, `scraper/society_transport_scraper.js` scrapes `frm_rpt_CenterTypeWise_procurD.aspx` exclusively in cumulative **आज तक (`#RadioButton3`)** mode on every 60-minute cycle of `daemon_sync.js`, visiting all societies and all pages from scratch and writing only society-level extraction summaries into `scraper/output/society_transport_db.json`.

As the procurement season progresses and daily dispatch pages accumulate:
1. Full cumulative re-scraping wastes portal round-trips on dates that are already complete and unchanged.
2. There is no persistent **(date, society, page)** checkpointing, crash resume, bounded retry accounting, overlap lock, or record-level diff audit (`extracted / updated / duplicate / missed`).
3. Society totals (`समिति स्तरीय`) and daily totals (`दिनांकवार`) live in separate UI tabs, whereas district monitoring needs **one consolidated society-wise, day-wise transportation report** (with drill-down and Excel export) backed by provably complete data.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. Schedule incremental society transport extraction **twice daily** inside two configurable IST time windows (**Morning: `08:00–10:00` IST**, **Night: `22:00–24:00` IST**, spaced `>= 6h` apart), catching up immediately on `daemon_sync.js` startup if a slot was missed, while preserving 6-minute ASP.NET session keep-alive.
2. Track granular persistent status separately at **date**, **society (`pcId`)**, and **pagination page** levels (`PENDING`, `IN_PROGRESS`, `COMPLETE`, `PARTIAL`, `FAILED`, `STALE_REVERIFY`) in `scraper/output/transport_scrape_state.json` (with Mode 2 cumulative ledger mapped deterministically into daily `(date, society)` entries).
3. Scrape only new, incomplete, failed, or re-verification-due work — skipping verified-complete work outside re-verification policy.
4. Implement **Mode 1 (`दिनांकवार` `#RadioButton2`)** date-filtered fetching with **automatic verification & fallback to Mode 2 (`आज तक` `#RadioButton3` cumulative parent delta gate)**.
5. Enforce strict multi-gate completeness verification (**pagination completeness**, **quantity & AC reconciliation**, and **record-level diff checks**) before marking any `(date, society)` or `date` as `COMPLETE`.
6. Stage incomplete pages atomically inside `transport_scrape_state.json`, resume cleanly from `lastCheckpointPage + 1` after mid-run crashes/restarts, retry transient failures automatically (`maxRetriesPerTask = 3`), consume the scheduled slot on `partial` failure (waiting until the next scheduled window instead of looping continuously), and prevent overlapping jobs via an atomic PID lockfile.
7. Detect newly added or modified late-updated records (especially late **AC Notes**) via configurable re-verification (`trailingDays: 3`, uncapped age for `reverifyPendingAcDates: true` by default).
8. Provide detailed run audit counters (`extracted`, `updated`, `duplicate`, `archived`, `missed`) and a read-only **Completeness & Task Status Dashboard** in `परिवहन एवं परिवहनकर्ता`, backed by a local JSON config file (`scraper/output/transport_sync_config.json`).
9. Deliver a **Single Consolidated Society-Wise Day-Wise Report** tab and Excel sheet (`Society_Day_Wise`) combining society and daily breakdowns in one unified view.

### Non-Goals
- Breaking or altering existing schema keys/consumers of `scraper/output/society_transport_db.json`.
- Bypassing MP eUparjan login/CAPTCHA or changing `slot_scraper.js` / `recon_scraper.js` schedules.
- Building remote write APIs or Admin-PIN config editing on Render (configuration is strictly local JSON + CLI flags; UI displays read-only schedule/completeness state).

### Anti-Goals (Unacceptable Failure Modes)
- **False `COMPLETE` status:** Marking a date or society `COMPLETE` merely because a script returned exit code `0`, when `pagesCompleted < totalPages`, parent totals fail reconciliation, or child subreport dates leak outside the requested date.
- **Silent data loss or missed AC updates:** Overwriting cached challans on partial failure, or skipping pending-AC dates beyond an arbitrary day cutoff before warehouse AC Notes are issued.
- **Unnecessary full-DB churn or false reconciliation breaks:** Rewriting unchanged challans, losing `firstSeenAt`, or retaining portal-cancelled records that break `reconcileSocietyTotals`.

---

## 3. Constraints & Codebase Integration Boundaries

- **Existing DB Contract (`scraper/lib/society_transport_db.js`):** Existing keys (`metadata`, `societies`, `transporters`, `truckMaster`, `challans`, `dailySummary`, `extractionLogs`) remain intact. Optional non-breaking additions (`archivedChallans`, per-run `audit` counters) leave existing UI consumers unaffected.
- **Cleanup Allowlist (`scraper/lib/portal_core.js`):** `cleanupOldOutputs()` deletes files outside its `canonical` Set. `transport_scrape_state.json`, `transport_sync_config.json`, and `transport_scrape.lock` **must** be added to `canonical` in `cleanupOldOutputs()`.
- **Portal Auth & Session:** `frm_rpt_CenterTypeWise_procurD.aspx` requires an authenticated ASP.NET session (`scraper/output/state.json`), maintained by `daemon_sync.js`'s 6-minute keep-alive ping.
- **Late AC Note Mutation Reality:** Challans initially arrive with empty `acNoteNo` and `acceptedQtyQtl = 0` and receive AC Note approvals days later under their original `परिवहन दिनांक` (`transportDateIso`). Pending-AC re-verification **must** re-check dates with open AC Notes regardless of age (`maxReverifyAgeDays: null` by default).
- **Render One-Way Sync (`scraper/push_to_render.js` & `server.js`):** `push_to_render.js` pushes all `*.json` in `scraper/output/` except `state.json`. Adding `transport_scrape_state.json` and `transport_sync_config.json` to `REPORT_TYPES` (`internalOnly: true`) + `SYNC_TARGETS` syncs read-only telemetry to Render automatically without new write APIs.

---

## 4. Approaches Considered & Selected Design

### A. Portal Extraction Strategy
1. **Mode 1 Only (`#RadioButton2` `दिनांकवार` per target date):** Isolate each date on the portal. *Rejected standalone:* Fails if MP eUparjan's SSRS child subreport ignores parent date parameters or uses unexpected date control names.
2. **Mode 2 Only (`#RadioButton3` `आज तक` cumulative delta gate):** Load cumulative summary once, skip unchanged societies outside re-verify policy, scan open societies page-by-page. *Rejected standalone:* Lacks portal date-level query isolation if page depth grows large later.
3. **Mode 1 with Automatic Verification & Fallback to Mode 2 *(Selected)*:** Attempt `#RadioButton2` (`दिनांकवार`) per target date, verify child row dates and daily totals, and read `#RadioButton3` (`आज तक`) parent summary once per run to keep cumulative society totals accurate. If `#RadioButton2` is unavailable/ignored by SSRS/mismatches, record the structured fallback reason and seamlessly execute Mode 2 (`आज तक` cumulative society delta + per-`(date, society, page)` projection & checkpoints).

### B. Configuration Architecture
1. **Local JSON Config (`transport_sync_config.json`) + CLI Flags + Read-Only Dashboard UI *(Selected)*:** Daemon reads local JSON; UI/Render renders read-only schedule & completeness state. Zero Render-vs-PC drift.
2. **Authenticated Web Config Editor (`/api/transport-sync-config`):** *Rejected:* Local daemon wouldn't pull edits made on Render, creating two-way config confusion.

### C. Consolidated Society-Wise Day-Wise Report Layout
1. **Cross-Tab Pivot Matrix (Dates as Columns):** *Rejected:* Horizontal overflow beyond 2 weeks and cannot show Trips, Unique Trucks, Bags, Dispatched, Accepted, Pending AC, AC %, and Godowns together cleanly.
2. **Single Grouped Consolidated Ledger (`Society_Day_Wise`) *(Selected)*:** Unified scrollable/printable table of `Society × Date` rows with toggleable grouping (**Society-wise Daily** with society subtotals vs **Date-wise by Society** with daily subtotals), optional **0-Dispatch Active Society-Days** padding, Grand Total footer, challan drill-down (`Back to Society-Day Consolidated`), and matching Excel sheet.

---

## 5. Architecture & Data Schema

### 5.1 New & Modified Modules
- `scraper/output/transport_sync_config.json` — Local scheduler, retry, and re-verification rules (seeded with defaults if missing).
- `scraper/output/transport_scrape_state.json` — Persistent checkpoint, `stagedPages`, `cumulativeSocieties` ledger, `dates[dateIso]` matrix, fallback status, and `runHistory` audit log.
- `scraper/output/transport_scrape.lock` — Transient atomic PID/timestamp lockfile (git-ignored + in `cleanupOldOutputs()` allowlist).
- `scraper/lib/transport_scheduler.js` — Schedule window evaluator, startup catch-up planner, PID lock manager, target-date selector, and Mode 1 verification assertions.
- `scraper/lib/society_transport_db.js` — `computeRecordDiff()` (`extracted / updated / duplicate / archived / missed`), archived-challan handling on reconciled portal removals, atomic staged-slice merge, and backward-compatible `mergeSocietyTransportDatabase()`.
- `scraper/society_transport_scraper.js` — Mode 1 / Mode 2 incremental orchestrator, `#RadioButton3` cumulative parent sync, per-page checkpoint flush to `stagedPages`, crash resume, bounded retries.
- `scraper/daemon_sync.js` — Runs transport only during scheduled windows (with immediate startup catch-up if missed) plus 6-minute session keep-alive; supports `--force-transport`, `--once`, `--mode`.
- `src/constants/reportSchemas.js` & `src/utils/scraperSync.js` — Register `TRANSPORT_SCRAPE_STATE` & `TRANSPORT_SYNC_CONFIG` (`internalOnly: true`) for automatic read-only IndexedDB sync.
- `src/utils/societyTransportAnalytics.js` — Add `buildSocietyDaySummary()` (using `clusterDayChallans`, subtotals, and filtered `0-dispatch` cross-join).
- `src/modules/transport/SocietyTransportReport.jsx` — Add **Consolidated Society-Day Report** tab + **Completeness & Task Status Dashboard** in Extraction Logs + `Society_Day_Wise` & `Completeness_Status` Excel export sheets.

### 5.2 Local Configuration Schema (`scraper/output/transport_sync_config.json`)
```json
{
  "schemaVersion": 1,
  "enabled": true,
  "schedule": {
    "timezone": "Asia/Kolkata",
    "windows": [
      { "id": "morning", "label": "Morning Window (8 AM - 10 AM)", "start": "08:00", "end": "10:00" },
      { "id": "night", "label": "Night Window (10 PM - 12 AM)", "start": "22:00", "end": "24:00" }
    ],
    "minIntervalHours": 6,
    "catchUpMissedWindowOnStart": true,
    "waitNextSlotOnPartialFailure": true
  },
  "reverification": {
    "trailingDays": 3,
    "reverifyPendingAcDates": true,
    "maxReverifyAgeDays": null,
    "periodicFullVerifyDays": 7
  },
  "execution": {
    "preferredMode": "auto",
    "maxRetriesPerTask": 3,
    "retryBackoffMs": [1500, 4000, 8000],
    "lockStaleMinutes": 45,
    "maxDetailPages": 50
  }
}
```
*Schedule Evaluation Rules (in `Asia/Kolkata` / IST):*
- Each configured window yields a slot key `<YYYY-MM-DD>#<window.id>`. `24:00` means end-of-day midnight (`23:59:59.999` on that calendar date).
- **Scheduled Daemon (`daemon_sync.js`):**
  1. On **startup**: if `now` falls inside an active window (`start <= now <= end`) that hasn't been attempted today (`!attemptedSlots[slotKey]`), run it. Else if `catchUpMissedWindowOnStart` is true and an earlier window today (`now > window.end`) was never attempted today (`!attemptedSlots[slotKey]`), run **that latest missed window once immediately** on startup.
  2. On **background ticks**: trigger only when `now` enters an active window `[start, end]` whose `slotKey` is not yet in `attemptedSlots` (and `now - lastScheduledRunAt >= minIntervalHours * 3600_000` is respected unless catching up an earlier missed window on startup, where `night` still runs cleanly on time at `22:00` if spacing from catch-up >= `minIntervalHours`, or if gap between scheduled windows itself governs — *Engineering call: allow `night` (`22:00–24:00`) whenever `catchUpAt` happened at least `minIntervalHours` (`6h`) before `24:00` i.e. before `18:00`; if PC started at `19:30` and just ran catch-up, skip duplicate `22:00` night run if `minIntervalHours` hasn't elapsed, unless `--force-transport` is passed*).
  3. **Partial/Failed Outcome:** When any scheduled run completes (`ok`, `partial`, or `failed`), mark `attemptedSlots[slotKey] = { status, finishedAt, runId }` cleanly. If `waitNextSlotOnPartialFailure === true`, `daemon_sync.js` does **not** re-trigger during the same window; failed `(date, society)` checkpoints wait for the next scheduled window cleanly.
  4. **Standalone CLI (`node society_transport_scraper.js`):** Always executes immediately unless `--scheduled` is passed (preserving expected manual CLI behavior). Supported flags: `--headless`, `--scheduled`, `--ignore-schedule`, `--mode=auto|date_filter|cumulative`, `--date=YYYY-MM-DD`, `--from=YYYY-MM-DD`, `--to=YYYY-MM-DD`, `--reverify`, `--full`.

### 5.3 Persistent State & Crash-Staging Schema (`scraper/output/transport_scrape_state.json`)
```json
{
  "schemaVersion": 1,
  "district": "बैतूल (Betul)",
  "attemptedSlots": {
    "2026-12-13#morning": { "status": "ok", "runId": "tr_...", "finishedAt": "..." }
  },
  "lastFullReverifyAt": "2026-12-13T08:15:00.000Z",
  "portalCapabilities": {
    "mode1Supported": null,
    "lastCheckedAt": null,
    "fallbackReason": null
  },
  "activeCheckpoint": {
    "status": "idle",
    "runId": null,
    "mode": null,
    "scopeKey": null,
    "currentDateIso": null,
    "currentPcId": null,
    "lastCompletedPage": 0,
    "updatedAt": null
  },
  "stagedPages": {
    "mode2|59431060|p1": {
      "runId": "tr_...",
      "mode": "cumulative_fallback_mode2",
      "pcId": "59431060",
      "dateIso": null,
      "pageNumber": 1,
      "totalPages": 2,
      "challans": [],
      "contentHash": "sha256-...",
      "scrapedAt": "..."
    }
  },
  "cumulativeSocieties": {
    "59431056": {
      "pcId": "59431056",
      "status": "COMPLETE",
      "expectedQtyQtl": 10954.8,
      "expectedAcQtl": 7831.93,
      "extractedQtyQtl": 10954.8,
      "extractedAcQtl": 7831.93,
      "totalPages": 2,
      "pagesCompleted": 2,
      "lastCheckpointPage": 2,
      "reconciled": true,
      "retryCount": 0,
      "lastError": null,
      "lastVerifiedAt": "...",
      "pages": {
        "1": { "pageNumber": 1, "status": "PAGE_VERIFIED", "rowCount": 40, "contentHash": "sha256-...", "attempts": 1, "scrapedAt": "...", "error": null }
      }
    }
  },
  "dates": {
    "2026-12-13": {
      "dateIso": "2026-12-13",
      "status": "COMPLETE",
      "sourceMode": "cumulative_fallback_mode2",
      "hasPendingAc": true,
      "pendingAcChallans": 2,
      "lastRunId": "tr_...",
      "lastVerifiedAt": "...",
      "lastDiff": { "extracted": 4, "updated": 1, "duplicate": 12, "archived": 0, "missed": 0 },
      "societies": {
        "59431056": {
          "pcId": "59431056",
          "status": "COMPLETE",
          "sourceMode": "cumulative_fallback_mode2",
          "expectedQtyQtl": 120.0,
          "expectedAcQtl": 80.0,
          "extractedQtyQtl": 120.0,
          "extractedAcQtl": 80.0,
          "reconciled": true,
          "totalPages": 1,
          "pagesCompleted": 1,
          "lastCheckpointPage": 1,
          "retryCount": 0,
          "lastError": null,
          "lastVerifiedAt": "...",
          "pages": {}
        }
      }
    }
  },
  "runHistory": []
}
```
*Bootstrapping Existing DB:* When `transport_scrape_state.json` does not exist yet on first run alongside an existing `society_transport_db.json`, seed existing dates from `db.challans` with status `STALE_REVERIFY` and copy society cumulative baselines (`societies[pcId]`) so the first incremental run verifies them safely without wiping any existing records.

---

## 6. Execution, Crash Recovery & Verification Logic

### 6.1 Atomic Lock & Staged Page Resume
1. **Overlap Lock:** `acquireLock()` creates `scraper/output/transport_scrape.lock` with `{ flag: 'wx' }` storing `{ pid, runId, startedAt }`. If present: verify PID alive (`process.kill(pid, 0)`) and age `< lockStaleMinutes` (`45m`). Live lock exits cleanly (`status: 'skipped_locked'`) with zero DB writes; dead/stale lock logs recovery and replaces lock. Always released in `finally`.
2. **Per-Page Atomic Staging & Commit Boundary:**
   - While scraping a unit (either `(dateIso, pcId)` in Mode 1 or `(pcId)` in Mode 2), each extracted page saves immediately into `transport_scrape_state.json` under `stagedPages[key]` and advances `activeCheckpoint.lastCompletedPage = p`, flushed via `.tmp` + `renameSync`.
   - `society_transport_db.json` is **never modified mid-society**. Only once all pages `1..totalPages` finish **and pass all 5 Completeness Verification Gates** does `mergeSocietyTransportDatabase()` commit that society's verified records into `society_transport_db.json` (preserving `firstSeenAt` for duplicates) and delete its `stagedPages` keys.
   - If a run crashes on Society #3 Page 2: Societies #1–#2 (already verified & committed, or retained if untouched) remain clean; Society #3's prior DB records remain untouched (`stale_retained`) in `society_transport_db.json`; Page 1 of Society #3 persists in `stagedPages`; and the next run reloads Page 1 from `stagedPages` and resumes directly from `Page 2`! *(If resuming a stale session where Page 1's portal totals or row count shifted since crash, clear stale `stagedPages` for that unit cleanly and re-scan from Page 1 rather than mixing pages across shifted SSRS sorts.)*

### 6.2 Incremental Target Selection
Construct candidate dates `[earliestDbDate ... todayIst]` (or `[todayIst]` on empty DB). Queue a date `dateIso` when **any** applies:
- No `dates[dateIso]` entry exists;
- `dates[dateIso].status !== 'COMPLETE'` (`PENDING | IN_PROGRESS | PARTIAL | FAILED | STALE_REVERIFY`);
- `daysBetween(dateIso, todayIst) <= config.reverification.trailingDays` (default `3` days);
- `config.reverification.reverifyPendingAcDates === true` AND `db.challans` on `dateIso` has challans missing AC Notes (`!acNoteNo && acceptedQtyQtl <= 0`) (respecting `maxReverifyAgeDays` only if non-null);
- `periodicFullVerifyDays` elapsed since `lastFullReverifyAt`;
- Explicit CLI scope (`--date`, `--from..--to`, `--reverify`, `--full`).

If `queuedDates.length === 0` **and** `#RadioButton3` cumulative parent summary check shows no changes vs `cumulativeSocieties` (in Mode 2 / Mode 1 summary check), exit with `skipped_up_to_date` and **zero writes to `society_transport_db.json`**.

### 6.3 Mode 1 → Mode 2 Automatic Verification & Fallback
1. **Cumulative Parent Anchor Check (Always Once per Run):** Load `#RadioButton3` (`आज तक`) parent summary (`discoverAllSocieties`) once at start of run to read each society's season-cumulative `parentExpectedQtyQtl` & `parentExpectedAcQtl`. This keeps `societies[pcId]` and `metadata.reconciledAll` accurate even when older dates are skipped, and flags any society whose portal cumulative qty/AC diverged from DB (even outside the trailing window) for immediate re-verification!
2. **Mode 1 Execution (`#RadioButton2` `दिनांकवार`):** If `preferredMode !== 'cumulative'` and queued dates exist:
   - Attempt `#ddlDistrict = 'S'` + `#RadioButton2` (`दिनांकवार`), setting `From=DD/MM/YYYY`, `To=DD/MM/YYYY` for `targetDateIso`.
   - **Mode 1 Verification Checks:** Controls exist/enabled -> submit succeeds (`inspectPortalPage.ok`) -> every parsed child row with a valid date on Page 1 satisfies `transportDateIso === targetDateIso` -> extracted sum matches daily parent row (`|qtyDiff| <= 0.05` if parent renders daily totals).
   - **Fallback Trigger:** If controls are missing/disabled, submission errors, or **any child row returns a different date (`subreport_ignored_date_filter`)**, log `portalCapabilities.fallbackReason`, switch seamlessly to **Mode 2** for the remainder of the run without counting a failure!
3. **Mode 2 Execution (`#RadioButton3` `आज तक` Delta Gate):**
   - For each society discovered in Step 1: **skip scraping entirely** if `cumulativeSocieties[pcId].status === 'COMPLETE'`, `reconciled === true`, `(expectedQtyQtl, expectedAcQtl)` match parent, AND no `queuedDates` affect that society (or society is already verified complete for those dates and has no pending AC notes).
   - For every society that *does* require scraping/re-verification/resume: scan from `lastCheckpointPage + 1` up to `totalPages` (Note: when cumulative totals changed on a previously scraped society — e.g. late AC Note on Page 1 — scrape `1..totalPages` from Page 1 so older-page edits are never skipped; `lastCheckpointPage` skips pages **only** when resuming an interrupted `IN_PROGRESS` run!).
   - Run the 5 Verification Gates cumulatively on the society, then slice verified challans by `transportDateIso` to update `dates[dateIso].societies[pcId]` (`pagesCompleted`, `totals`, `status: 'COMPLETE'`).

### 6.4 Strict Completeness Verification Gates & Diff Policy
A unit (`(dateIso, pcId)` in Mode 1 or `pcId` in Mode 2) is marked `COMPLETE` **only if ALL 5 Gates pass**:
1. **SSRS Pagination Proof:** `pagesCompleted === totalPages` (from `TotalPages` toolbar span), every page `1..totalPages` reached `PAGE_VERIFIED`, and no `timeout` / premature `button_disabled` occurred.
2. **Non-Empty Table Check:** Non-zero `expectedQtyQtl` produced `challanCount > 0`.
3. **Quantity & AC Reconciliation:** `|extractedQtyQtl - expectedQtyQtl| <= 0.05` AND (when parent provides AC qty) `|extractedAcQtl - expectedAcQtl| <= 0.05`.
4. **Record Diff & Safe Removal Handling (`computeRecordDiff`):** Compare extracted `challanMap` against stored active challans in scope by `recordKey`:
   - New `recordKey` → `extracted++`
   - Existing `recordKey` with changed mutable fields (`acNoteNo`, `acceptedQtyQtl`, `rejectedQtyQtl`, `receivedGodown`, `quantityQtl`, `bags`, `vehicleNo`, `weighbridgeName`, `whrQty`) → `updated++`
   - Identical content hash → `duplicate++` (preserve `firstSeenAt`; skip churn)
   - Vanished `recordKey`:
     - **If portal expected qty dropped AND extracted totals reconcile within `±0.05 Qtl`:** Classify as `archived++` (`removedReason: 'reconciled_portal_removal'`), move from active `challans` to `archivedChallans` (preserving audit history while keeping `reconcileSocietyTotals` accurate).
     - **Otherwise (unexpected missing record / page drop):** Classify as `missed++`, **fail Gate 4**, retain existing DB challans untouched (`stale_retained`), and keep status `FAILED / PARTIAL`.
5. **Date Roll-Up:** `dates[dateIso].status = 'COMPLETE'` iff every active society for `dateIso` is `COMPLETE` and `missed === 0`. Otherwise `PARTIAL` (some succeeded, some failed) or `FAILED`.

---

## 7. UI & Excel Additions (`परिवहन एवं परिवहनकर्ता`)

### 7.1 Single Consolidated Society-Wise Day-Wise Report
- **Tab:** `समिति-दिनांक समेकित / Society-Day Consolidated (${bySocietyDay.length})` inside `SocietyTransportReport.jsx`.
- **Analytics Helper (`buildSocietyDaySummary` in `src/utils/societyTransportAnalytics.js`):**
  - Groups `filteredChallans` by `(pcId, dateIso)` running `clusterDayChallans` for accurate per-society-per-day `truckTrips`, `uniqueTrucks`, `repeatTripTrucks`, `challans`, `qtyQtl`, `bags`, `acQtl`, `pendingAcQtyQtl`, `acPercent`, and `godowns`.
  - Respects two in-tab controls:
    1. **Grouping Mode:** `Society-wise Daily` (sorted by `pcId`, `dateIso` desc, showing a **Society Subtotal** row after each society) vs `Date-wise by Society` (sorted by `dateIso` desc, `pcId` asc, showing a **Daily Subtotal** row after each date).
    2. **Checkbox: `Include 0-Dispatch Active Society-Days`:** Crosses candidate societies (`db.societies` filtered by `pcIdFilter`, `search`, and per-date `centerCategoryFilter` via `resolveCenterCategoryAtDate`) × district active dates (`db.dailySummary` within `[dateFrom, dateTo]`), automatically disabled/suppressed when row-exclusive attribute filters (`transporterFilter`, `godownFilter`, `acStatusFilter === 'issued'`) are active so false `0` rows never contradict those filters.
  - Sticky Grand Total footer row; clicking any `(pcId, dateIso)` row navigates to `चालान विवरण / Challans` filtered to `(pcId, dateIso)` with full `Back to Society-Day Consolidated` navigation stack.
- **Excel Exports:** Add `Society_Day_Wise` sheet to both UI `society_transport_analytics_*.xlsx` and scraper `society_transport_report.xlsx`.

### 7.2 Read-Only Completeness & Task Status Dashboard (`सिंक लॉग / Extraction Logs` Tab)
Preserves existing `Latest Extraction Run` table, adding:
1. **Scheduler & Active Mode Banner (Read-Only):** Shows configured windows (`08:00–10:00` & `22:00–24:00` IST), startup catch-up rule, re-verification rule (`Trailing 3d + All Pending-AC Dates`), lock state, and Mode 1 / Mode 2 Fallback status (+ fallback reason).
2. **4 KPI Summary Cards:** `Complete Dates`, `Pending / Incomplete Tasks`, `Failed Tasks`, `Pending-AC Re-verify Queue`.
3. **Run Audit History Table:** Shows each run's `Run ID`, `Timestamp`, `Slot`, `Mode`, `Status`, **`Extracted`**, **`Updated`**, **`Duplicate`**, **`Archived`**, and **`Missed`**.
4. **Filterable Date × Society Completeness Matrix:** Filter `All / Incomplete & Failed / Complete`; displays `Date`, `PC ID & Society`, `Status` badge (`COMPLETE`, `PARTIAL`, `FAILED`, `STALE_REVERIFY`), `Pages (done/total)`, `Retries`, `Expected vs Extracted Qtl`, `Last Verified`, and explicit error messages.
5. **Excel Sheet (`Completeness_Status`):** Exports the Date × Society task matrix in UI Excel downloads.

---

## 8. Testing & Verification Strategy

1. **Scheduler & Lock Tests (`scraper/tests/transport_scheduler.test.js`):**
   - Morning (`08:00–10:00`) & Night (`22:00–24:00`) IST window detection, `24:00` midnight handling, startup catch-up of missed earlier window, single-attempt consumption on `partial` failure (`waitNextSlotOnPartialFailure`), and min spacing edge cases.
   - Atomic lock creation, live-PID contention rejection (`skipped_locked`), dead/stale PID reclamation.
   - Target date queue selection (`new`, `incomplete`, `trailingDays`, uncapped `pendingAcDates`).
   - Mode 1 verification & fallback trigger checks (`subreport_ignored_date_filter`, disabled controls).
2. **DB Diff & Crash-Resume Simulation Tests (`scraper/tests/society_transport_db.test.js`):**
   - `computeRecordDiff` (`extracted`, `updated`, `duplicate`, `archived` on reconciled portal shrink, `missed` blocking `COMPLETE`).
   - Full crash-resume integration test: mock Run 1 succeeds Societies #1–#2, stages Society #3 Page 1, fails Society #3 Page 2 -> verify `society_transport_db.json` retains #3 untouched (`stale_retained`), `stagedPages` holds Page 1 -> Run 2 resumes at Page 2 and passes all 5 Completeness Gates to `COMPLETE`.
3. **Frontend Analytics & Build Verification:**
   - Unit tests for `buildSocietyDaySummary` (`Society-first` / `Date-first` subtotals, `clusterDayChallans` trips/unique counts, `0-dispatch` cross-join & suppression rules).
   - Scoped ESLint, Vite production build (`npm run build`), and headless Playwright E2E verifying `Society-Day Consolidated` tab, drill-down back button, Completeness Dashboard widgets, and Excel sheet export.

---

## 9. Left to the Builder

- Live runtime DOM control matching on `#RadioButton2` (`दिनांकवार`) date inputs inside `frm_rpt_CenterTypeWise_procurD.aspx` (guaranteed non-fatal automatic fallback to Mode 2 `#RadioButton3` if controls or child subreport parameters don't filter by date).
- UI badge colors/typography reusing existing `SocietyTransportReport.jsx` palette tokens.
- Menu integration shortcuts in `START_LIVE_SYNC.ps1` / `scraper/run.bat` for manual `--force-transport` / `--full` runs.
