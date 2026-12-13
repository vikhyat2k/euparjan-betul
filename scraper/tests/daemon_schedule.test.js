const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  checkAndRunScheduledTransport,
  parseDaemonCliArgs,
  filterChangedOutputFiles,
} = require('../daemon_sync');
const { saveScrapeStateAtomic, loadOrBootstrapScrapeState } = require('../lib/transport_scheduler');

test('checkAndRunScheduledTransport runs missed morning catch-up once on startup and consumes partial slot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-'));
  try {
    const invoked = [];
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
    assert.equal(res1.ok, true);
    assert.equal(res1.decision.slotKey, '2026-12-13#morning');
    assert.equal(res1.decision.isCatchUp, true);
    assert.equal(invoked.length, 1);
    assert.equal(invoked[0][0], 'society_transport_scraper.js');
    assert.deepEqual(invoked[0][1], [
      '--scheduled',
      '--headless',
      '--ignore-schedule',
      '--slot-key=2026-12-13#morning',
    ]);

    // Next tick at 11:05 IST stays skipped (partial consumed morning slot, waiting for night window)
    const res2 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T05:35:00.000Z'),
      isStartup: false,
      runnerFn: async () => {
        invoked.push(['should_not_run']);
        return { ok: true };
      },
    });
    assert.equal(res2.triggered, false);
    assert.equal(invoked.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkAndRunScheduledTransport triggers during active night window (22:00-24:00 IST) and skips duplicate tick', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-night-'));
  try {
    const invoked = [];
    // 2026-12-13T16:45:00.000Z === 22:15 IST
    const res1 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T16:45:00.000Z'),
      isStartup: false,
      runnerFn: async (script, extraArgs) => {
        invoked.push([script, extraArgs]);
        return { ok: true, runStatus: 'ok', runId: 'tr_night_1' };
      },
    });
    assert.equal(res1.triggered, true);
    assert.equal(res1.decision.reason, 'active_window');
    assert.equal(res1.decision.slotKey, '2026-12-13#night');
    assert.deepEqual(invoked[0], [
      'society_transport_scraper.js',
      ['--scheduled', '--headless', '--slot-key=2026-12-13#night'],
    ]);

    // 22:30 IST in same night window must not re-run
    const res2 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T17:00:00.000Z'),
      isStartup: false,
      runnerFn: async () => {
        invoked.push(['should_not_run']);
        return { ok: true };
      },
    });
    assert.equal(res2.triggered, false);
    assert.equal(res2.decision.reason, 'slot_already_attempted');
    assert.equal(invoked.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkAndRunScheduledTransport supports forceTransport and mode flags without polluting out-of-window slot history', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-force-'));
  try {
    const invoked = [];
    // 15:00 IST (09:30 UTC) is outside both windows
    const res = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T09:30:00.000Z'),
      isStartup: false,
      forceTransport: true,
      mode: 'date_filter',
      runnerFn: async (script, extraArgs) => {
        invoked.push([script, extraArgs]);
        return { ok: true, runStatus: 'ok', runId: 'tr_forced_1' };
      },
    });
    assert.equal(res.triggered, true);
    assert.equal(res.decision.reason, 'forced');
    assert.equal(res.decision.slotKey, null);
    assert.deepEqual(invoked[0], [
      'society_transport_scraper.js',
      ['--scheduled', '--headless', '--mode=date_filter', '--ignore-schedule'],
    ]);

    // Subsequent normal night window at 22:15 IST must NOT be blocked by minIntervalHours from out-of-window forced run
    const resNight = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T16:45:00.000Z'),
      isStartup: false,
      runnerFn: async (script, extraArgs) => {
        invoked.push([script, extraArgs]);
        return { ok: true, runStatus: 'ok', runId: 'tr_night_after_force' };
      },
    });
    assert.equal(resNight.triggered, true);
    assert.equal(resNight.decision.slotKey, '2026-12-13#night');
    assert.equal(invoked.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkAndRunScheduledTransport reloads child-written state from disk and defaults ok=false to failed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-reload-'));
  try {
    const statePath = path.join(dir, 'transport_scrape_state.json');

    // 1. Child writes state on disk with dates + runHistory status 'skipped_up_to_date', returns { ok: true }
    const res1 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T03:00:00.000Z'), // 08:30 IST (morning window)
      isStartup: false,
      runnerFn: async () => {
        const childState = loadOrBootstrapScrapeState(statePath, null);
        childState.dates['2026-12-13'] = { dateIso: '2026-12-13', status: 'COMPLETE' };
        childState.runHistory.push({
          runId: 'child_run_1',
          status: 'skipped_up_to_date',
          finishedAt: '2026-12-13T03:01:00.000Z',
        });
        saveScrapeStateAtomic(statePath, childState);
        return { ok: true };
      },
    });
    assert.equal(res1.triggered, true);

    const savedAfter1 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(savedAfter1.dates['2026-12-13'].status, 'COMPLETE');
    assert.equal(savedAfter1.runHistory.length, 1);
    assert.equal(savedAfter1.attemptedSlots['2026-12-13#morning'].status, 'skipped_up_to_date');
    assert.equal(savedAfter1.attemptedSlots['2026-12-13#morning'].runId, 'child_run_1');

    // 2. In night window, runner fails with { ok: false } and no runStatus -> records 'failed' while preserving morning child state
    const res2 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T16:45:00.000Z'), // 22:15 IST (night window)
      isStartup: false,
      runnerFn: async () => ({ ok: false }),
    });
    assert.equal(res2.triggered, true);
    assert.equal(res2.ok, false);

    const savedAfter2 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(savedAfter2.dates['2026-12-13'].status, 'COMPLETE');
    assert.equal(savedAfter2.attemptedSlots['2026-12-13#night'].status, 'failed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseDaemonCliArgs parses --force-transport, --mode, --once, --no-git-push, and --fast-only', () => {
  const parsed = parseDaemonCliArgs([
    '--once',
    '--no-git-push',
    '--fast-only',
    '--force-transport',
    '--mode=cumulative',
  ]);
  assert.equal(parsed.runOnce, true);
  assert.equal(parsed.noGitPush, true);
  assert.equal(parsed.fastOnly, true);
  assert.equal(parsed.forceTransport, true);
  assert.equal(parsed.mode, 'cumulative');

  const spaceMode = parseDaemonCliArgs(['--mode', 'date_filter']);
  assert.equal(spaceMode.mode, 'date_filter');
  assert.equal(spaceMode.forceTransport, false);
});

test('daemon_sync decouples society_transport_scraper.js from runFastAndOptionalSlotCycle', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'daemon_sync.js'), 'utf8');
  const fastCycleMatch = src.match(/async function runFastAndOptionalSlotCycle[\s\S]*?\n\}/);
  assert.ok(fastCycleMatch, 'runFastAndOptionalSlotCycle function must exist');
  assert.equal(
    fastCycleMatch[0].includes('society_transport_scraper.js'),
    false,
    'runFastAndOptionalSlotCycle must not run society_transport_scraper.js'
  );
});

test('checkAndRunScheduledTransport bootstraps transport_scrape_state.json from society_transport_db.json when state is missing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-bootstrap-'));
  try {
    const dbPath = path.join(dir, 'society_transport_db.json');
    const statePath = path.join(dir, 'transport_scrape_state.json');
    fs.writeFileSync(
      dbPath,
      JSON.stringify({
        metadata: { district: 'बैतूल (Betul)' },
        challans: [
          {
            transportDateIso: '2026-12-10',
            pcId: 'PC1',
            quantityQtl: 50,
            acceptedQtyQtl: 0,
            acNoteNo: '',
          },
        ],
        societies: {
          PC1: {
            societyName: 'Soc 1',
            parentExpectedQtyQtl: 50,
            parentExpectedAcQtl: 0,
            extractedQtyQtl: 50,
            extractedAcQtl: 0,
            reconciled: true,
            pagesScraped: 1,
          },
        },
      }),
      'utf8'
    );

    const res = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T03:00:00.000Z'), // 08:30 IST
      isStartup: false,
      runnerFn: async () => ({ ok: true, runStatus: 'ok', runId: 'tr_boot_1' }),
    });
    assert.equal(res.triggered, true);
    assert.equal(res.ok, true);

    const savedState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(savedState.dates['2026-12-10']?.status, 'STALE_REVERIFY');
    assert.equal(savedState.cumulativeSocieties.PC1?.status, 'STALE_REVERIFY');
    assert.equal(savedState.attemptedSlots['2026-12-13#morning']?.status, 'ok');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkAndRunScheduledTransport does not mark slot attempted on skipped_locked (explicit status or live lockfile)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-locked-'));
  try {
    const statePath = path.join(dir, 'transport_scrape_state.json');
    const lockPath = path.join(dir, 'transport_scrape.lock');

    // 1. Explicit runStatus: 'skipped_locked' from runnerFn
    const res1 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T03:00:00.000Z'), // 08:30 IST
      isStartup: false,
      runnerFn: async () => ({ ok: true, runStatus: 'skipped_locked' }),
    });
    assert.equal(res1.triggered, true);
    assert.equal(res1.ok, false);
    assert.equal(res1.runStatus, 'skipped_locked');
    if (fs.existsSync(statePath)) {
      const s1 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      assert.equal(s1.attemptedSlots['2026-12-13#morning'], undefined);
    }

    // 2. Live lockfile on disk without state update (simulates child exiting 0 on skipped_locked)
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, runId: 'other_run' }), 'utf8');
    const res2 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T03:05:00.000Z'), // 08:35 IST
      isStartup: false,
      runnerFn: async () => ({ ok: true }),
    });
    assert.equal(res2.triggered, true);
    assert.equal(res2.ok, false);
    assert.equal(res2.runStatus, 'skipped_locked');
    if (fs.existsSync(statePath)) {
      const s2 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      assert.equal(s2.attemptedSlots['2026-12-13#morning'], undefined);
    }

    // 3. Once lock is released, same morning window still runs and marks 'ok'
    fs.unlinkSync(lockPath);
    const res3 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T03:10:00.000Z'), // 08:40 IST
      isStartup: false,
      runnerFn: async () => ({ ok: true, runStatus: 'ok', runId: 'tr_after_lock' }),
    });
    assert.equal(res3.triggered, true);
    assert.equal(res3.ok, true);
    assert.equal(res3.runStatus, 'ok');
    const s3 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(s3.attemptedSlots['2026-12-13#morning']?.status, 'ok');
    assert.equal(s3.attemptedSlots['2026-12-13#morning']?.runId, 'tr_after_lock');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('filterChangedOutputFiles excludes exact state.json while keeping transport_scrape_state.json', () => {
  assert.equal(typeof filterChangedOutputFiles, 'function');
  const rawStatus = [
    ' M scraper/output/state.json',
    '?? scraper/output/state.json',
    ' M scraper/output/transport_scrape_state.json',
    ' M scraper/output/society_transport_db.json',
    '',
  ].join('\n');

  const changed = filterChangedOutputFiles(rawStatus);
  assert.deepEqual(changed, [
    ' M scraper/output/transport_scrape_state.json',
    ' M scraper/output/society_transport_db.json',
  ]);

  assert.deepEqual(filterChangedOutputFiles(' M scraper/output/state.json\n'), []);
  assert.deepEqual(
    filterChangedOutputFiles(' M scraper/output/transport_scrape_state.json\n'),
    [' M scraper/output/transport_scrape_state.json']
  );
});

test('checkAndRunScheduledTransport ignores skipped_outside_schedule and classifies ok:false with lockfile as failed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-daemon-race-'));
  try {
    const statePath = path.join(dir, 'transport_scrape_state.json');
    const lockPath = path.join(dir, 'transport_scrape.lock');

    // 1a. Explicit runStatus: 'skipped_outside_schedule' does NOT mark attemptedSlots
    const res1 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T04:29:58.000Z'), // 09:59:58 IST
      isStartup: false,
      runnerFn: async () => ({ ok: true, runStatus: 'skipped_outside_schedule' }),
    });
    assert.equal(res1.triggered, true);
    assert.equal(res1.runStatus, 'skipped_outside_schedule');
    if (fs.existsSync(statePath)) {
      const s1 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      assert.equal(s1.attemptedSlots['2026-12-13#morning'], undefined);
    }

    // 1b. Child writes skipped_outside_schedule to disk runHistory and exits 0 -> still does NOT mark attemptedSlots
    const res1b = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T04:29:59.000Z'), // 09:59:59 IST
      isStartup: false,
      runnerFn: async () => {
        const childState = loadOrBootstrapScrapeState(statePath, null);
        childState.runHistory.push({
          runId: 'child_outside_1',
          status: 'skipped_outside_schedule',
          slotKey: '2026-12-13#morning',
          finishedAt: '2026-12-13T04:30:01.000Z',
        });
        saveScrapeStateAtomic(statePath, childState);
        return { ok: true };
      },
    });
    assert.equal(res1b.triggered, true);
    assert.equal(res1b.runStatus, 'skipped_outside_schedule');
    const s1b = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(s1b.attemptedSlots['2026-12-13#morning'], undefined);

    // 2. Child crashes (ok: false) leaving a lockfile behind without updating state -> must classify 'failed' and consume slot
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, runId: 'crashed_run' }), 'utf8');
    const res2 = await checkAndRunScheduledTransport({
      outputDir: dir,
      nowDate: new Date('2026-12-13T04:29:59.000Z'), // 09:59:59 IST
      isStartup: false,
      runnerFn: async () => ({ ok: false }),
    });
    assert.equal(res2.triggered, true);
    assert.equal(res2.ok, false);
    assert.equal(res2.runStatus, 'failed');
    const s2 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(s2.attemptedSlots['2026-12-13#morning']?.status, 'failed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
