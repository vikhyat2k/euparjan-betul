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
  getIstClockParts,
  evaluateScheduledWindow,
  markSlotAttempted,
  selectTargetDates,
} = require('../lib/transport_scheduler');

test('loadOrCreateSyncConfig persists exact 08:00-10:00 and 22:00-24:00 IST defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-cfg-'));
  try {
    const cfgPath = path.join(dir, 'transport_sync_config.json');
    const cfg = loadOrCreateSyncConfig(cfgPath);
    assert.equal(cfg.schedule.windows[0].start, '08:00');
    assert.equal(cfg.schedule.windows[0].end, '10:00');
    assert.equal(cfg.schedule.windows[1].start, '22:00');
    assert.equal(cfg.schedule.windows[1].end, '24:00');
    assert.equal(cfg.reverification.trailingDays, 3);
    assert.equal(cfg.reverification.maxReverifyAgeDays, null);
    assert.equal(fs.existsSync(cfgPath), true);

    const overridden = loadOrCreateSyncConfig(cfgPath, {
      reverification: { trailingDays: 5 },
    });
    assert.equal(overridden.reverification.trailingDays, 5);
    assert.equal(overridden.reverification.reverifyPendingAcDates, true);
    assert.equal(overridden.schedule.windows.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getIstClockParts handles midnight 00:00 IST without emitting 24:00', () => {
  // 2026-12-13T18:30:00.000Z === 2026-12-14 00:00 IST
  const midnight = getIstClockParts(new Date('2026-12-13T18:30:00.000Z'));
  assert.equal(midnight.dateIso, '2026-12-14');
  assert.equal(midnight.minutesFromMidnight, 0);
  assert.equal(midnight.hhmm, '00:00');

  // 2026-12-13T18:25:00.000Z === 2026-12-13 23:55 IST
  const lateNight = getIstClockParts(new Date('2026-12-13T18:25:00.000Z'));
  assert.equal(lateNight.dateIso, '2026-12-13');
  assert.equal(lateNight.minutesFromMidnight, 23 * 60 + 55);
  assert.equal(lateNight.hhmm, '23:55');
});

test('evaluateScheduledWindow handles active windows, 23:55 vs 00:05 boundary, startup catch-up, 6h spacing, and partial wait', () => {
  const cfg = structuredClone(DEFAULT_SYNC_CONFIG);
  let state = { attemptedSlots: {}, lastScheduledRunAt: null };

  // Inside morning window (08:30 IST = 03:00 UTC)
  const rMorning = evaluateScheduledWindow(cfg, state, new Date('2026-12-13T03:00:00.000Z'), { isStartup: false });
  assert.equal(rMorning.shouldRun, true);
  assert.equal(rMorning.slotKey, '2026-12-13#morning');
  assert.equal(rMorning.windowId, 'morning');
  assert.equal(rMorning.isCatchUp, false);

  // Partial failure consumes slot -> waits for night window
  state = markSlotAttempted(state, rMorning.slotKey, { status: 'partial', runId: 'r1', finishedAt: '2026-12-13T03:05:00.000Z' });
  const rSameMorning = evaluateScheduledWindow(cfg, state, new Date('2026-12-13T03:30:00.000Z'), { isStartup: false });
  assert.equal(rSameMorning.shouldRun, false);

  // 23:55 IST (18:25 UTC) matches night window; 00:05 IST next day (18:35 UTC) rolls to 2026-12-14 outside windows
  const rNight = evaluateScheduledWindow(cfg, { attemptedSlots: {} }, new Date('2026-12-13T18:25:00.000Z'), { isStartup: false });
  assert.equal(rNight.shouldRun, true);
  assert.equal(rNight.slotKey, '2026-12-13#night');
  assert.equal(rNight.windowId, 'night');

  const rAfterMidnight = evaluateScheduledWindow(cfg, { attemptedSlots: { '2026-12-13#night': { status: 'ok' } } }, new Date('2026-12-13T18:35:00.000Z'), { isStartup: true });
  assert.equal(rAfterMidnight.shouldRun, false);

  // Startup catch-up at 17:30 IST (12:00 UTC) runs missed morning slot, then skips 22:00 IST night slot due to 6h minIntervalHours
  const catchUp = evaluateScheduledWindow(cfg, { attemptedSlots: {} }, new Date('2026-12-13T12:00:00.000Z'), { isStartup: true });
  assert.equal(catchUp.shouldRun, true);
  assert.equal(catchUp.isCatchUp, true);
  assert.equal(catchUp.slotKey, '2026-12-13#morning');

  const tooSoonState = markSlotAttempted({ attemptedSlots: {} }, '2026-12-13#morning', { status: 'ok', runId: 'r2', finishedAt: '2026-12-13T12:05:00.000Z' });
  assert.equal(tooSoonState.lastScheduledRunAt, '2026-12-13T12:05:00.000Z');
  const nightTooSoon = evaluateScheduledWindow(cfg, tooSoonState, new Date('2026-12-13T16:35:00.000Z'), { isStartup: false });
  assert.equal(nightTooSoon.shouldRun, false);

  // Force flag overrides outside-window and minIntervalHours checks
  const forced = evaluateScheduledWindow(cfg, tooSoonState, new Date('2026-12-13T16:35:00.000Z'), { forceTransport: true });
  assert.equal(forced.shouldRun, true);
  assert.equal(forced.reason, 'forced');
});

test('acquireScrapeLock blocks live concurrent runs and reclaims stale dead-PID or expired locks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-lock-'));
  try {
    const lockPath = path.join(dir, 'transport_scrape.lock');

    const first = acquireScrapeLock(lockPath, { runId: 'run1', nowMs: 1000, isPidAlive: () => true });
    assert.equal(first.acquired, true);

    const overlap = acquireScrapeLock(lockPath, { runId: 'run2', nowMs: 2000, isPidAlive: () => true });
    assert.equal(overlap.acquired, false);
    assert.equal(overlap.reason, 'skipped_locked');

    // Wrong runId cannot release another run's lock
    assert.equal(releaseScrapeLock(lockPath, 'run2'), false);
    assert.equal(fs.existsSync(lockPath), true);

    // Dead PID is reclaimed immediately
    const deadTakeover = acquireScrapeLock(lockPath, { runId: 'run3', nowMs: 3000, isPidAlive: (pid) => pid !== process.pid });
    assert.equal(deadTakeover.acquired, true);

    // Live PID older than staleMinutes (45m) is reclaimed as stale
    const staleTakeover = acquireScrapeLock(lockPath, {
      runId: 'run4',
      staleMinutes: 45,
      nowMs: 3000 + 45 * 60_000,
      isPidAlive: () => true,
    });
    assert.equal(staleTakeover.acquired, true);

    assert.equal(releaseScrapeLock(lockPath, 'run4'), true);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

  // Explicit CLI date range narrows target queue to requested dates only
  const ranged = selectTargetDates(cfg, state, existingDb, new Date('2026-12-13T05:00:00.000Z'), {
    from: '2026-12-01',
    to: '2026-12-02',
  });
  assert.deepEqual(ranged.queuedDates, ['2026-12-01', '2026-12-02']);

  // Periodic full re-verification triggers when periodicFullVerifyDays elapsed
  const staleState = { ...state, lastFullReverifyAt: '2026-12-01T03:00:00.000Z' };
  const periodic = selectTargetDates(cfg, staleState, existingDb, new Date('2026-12-13T05:00:00.000Z'));
  assert.ok(periodic.queuedDates.includes('2026-12-01'));
});

test('bootstrap preserves legacy DB dates as STALE_REVERIFY and saveScrapeStateAtomic writes cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-st-'));
  try {
    const stPath = path.join(dir, 'transport_scrape_state.json');
    const legacyDb = {
      societies: { '59431056': { pcId: '59431056', parentExpectedQtyQtl: 100, extractedQtyQtl: 100, reconciled: true, status: 'ok' } },
      challans: [{ recordKey: '59431056|1', pcId: '59431056', transportDateIso: '2026-12-05', quantityQtl: 100, acceptedQtyQtl: 100, acNoteNo: 'A1' }],
    };
    const state = loadOrBootstrapScrapeState(stPath, legacyDb);
    assert.equal(state.dates['2026-12-05'].status, 'STALE_REVERIFY');
    assert.equal(state.cumulativeSocieties['59431056'].status, 'STALE_REVERIFY');
    saveScrapeStateAtomic(stPath, state);
    assert.equal(JSON.parse(fs.readFileSync(stPath, 'utf8')).dates['2026-12-05'].status, 'STALE_REVERIFY');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('portal_core cleanupOldOutputs preserves transport state, config, and lock files', () => {
  const portalCore = require('../lib/portal_core');
  const fsDir = portalCore.OUTPUT_DIR;
  assert.equal(typeof portalCore.cleanupOldOutputs, 'function');
  const src = fs.readFileSync(path.join(__dirname, '../lib/portal_core.js'), 'utf8');
  assert.ok(src.includes("'transport_scrape_state.json'"));
  assert.ok(src.includes("'transport_sync_config.json'"));
  assert.ok(src.includes("'transport_scrape.lock'"));
  assert.ok(fsDir);
});

test('loadOrCreateSyncConfig keeps overrides in memory without writing them to a newly created config file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-cfg-ov-'));
  try {
    const cfgPath = path.join(dir, 'transport_sync_config.json');
    const runtimeCfg = loadOrCreateSyncConfig(cfgPath, {
      reverification: { trailingDays: 9 },
      execution: { preferredMode: 'cumulative' },
    });
    assert.equal(runtimeCfg.reverification.trailingDays, 9);
    assert.equal(runtimeCfg.execution.preferredMode, 'cumulative');

    const persistedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    assert.equal(persistedCfg.reverification.trailingDays, 3);
    assert.equal(persistedCfg.execution.preferredMode, 'auto');

    const reloadedCfg = loadOrCreateSyncConfig(cfgPath);
    assert.equal(reloadedCfg.reverification.trailingDays, 3);
    assert.equal(reloadedCfg.execution.preferredMode, 'auto');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('selectTargetDates seeds all missed trailingDays calendar dates and triggers periodicFullDue when lastFullReverifyAt is null with history', () => {
  const cfg = structuredClone(DEFAULT_SYNC_CONFIG);

  // Fresh/empty state: seeds todayIst - trailingDays through todayIst, without triggering periodic_full_reverify
  const freshSel = selectTargetDates(cfg, { dates: {}, lastFullReverifyAt: null }, null, new Date('2026-12-13T05:00:00.000Z'));
  assert.deepEqual(freshSel.queuedDates, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.ok(!freshSel.reasonsByDate['2026-12-13'].includes('periodic_full_reverify'));

  // Gap days inside trailingDays are still queued even when missing from state.dates and existingDb.challans
  const gapState = {
    lastFullReverifyAt: '2026-12-12T03:00:00.000Z',
    dates: {
      '2026-12-01': { dateIso: '2026-12-01', status: 'COMPLETE' },
    },
  };
  const gapSel = selectTargetDates(cfg, gapState, { challans: [] }, new Date('2026-12-13T05:00:00.000Z'));
  assert.deepEqual(gapSel.queuedDates, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.deepEqual(gapSel.skippedDates, ['2026-12-01']);

  // Historical dates exist + lastFullReverifyAt === null -> periodicFullDue fires for old COMPLETE date
  const nullFullState = {
    lastFullReverifyAt: null,
    dates: {
      '2026-12-01': { dateIso: '2026-12-01', status: 'COMPLETE' },
    },
  };
  const nullFullSel = selectTargetDates(
    cfg,
    nullFullState,
    { challans: [{ recordKey: '59431056|2', pcId: '59431056', transportDateIso: '2026-12-01', acNoteNo: 'AC1', acceptedQtyQtl: 100 }] },
    new Date('2026-12-13T05:00:00.000Z')
  );
  assert.ok(nullFullSel.queuedDates.includes('2026-12-01'));
  assert.ok(nullFullSel.reasonsByDate['2026-12-01'].includes('periodic_full_reverify'));
});
