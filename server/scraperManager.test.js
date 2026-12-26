import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { createScraperManager } from './scraperManager.js';

function withTempDir(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-mgr-'));
  const scraperDir = path.join(tmpDir, 'scraper');
  fs.mkdirSync(path.join(scraperDir, 'output'), { recursive: true });
  return Promise.resolve()
    .then(() => fn({ rootDir: tmpDir, scraperDir, statePath: path.join(scraperDir, '.remote_state.json') }))
    .finally(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
}

function createFakeSpawn() {
  const spawns = [];
  const spawnFn = (command, args, options) => {
    const child = new EventEmitter();
    child.pid = 40000 + spawns.length;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killCalls = [];
    child.kill = (signal) => {
      child.killCalls.push(signal);
      return true;
    };
    child.emitStdout = (text) => child.stdout.emit('data', Buffer.from(text, 'utf8'));
    child.emitStderr = (text) => child.stderr.emit('data', Buffer.from(text, 'utf8'));
    child.finish = (code = 0, signal = null) => child.emit('close', code, signal);
    spawns.push({ command, args, options, child });
    return child;
  };
  return { spawnFn, spawns };
}

test('unknown jobId and invalid transport mode return 400', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
    });
    try {
      const badJob = mgr.start('rm_rf_root');
      assert.equal(badJob.ok, false);
      assert.equal(badJob.statusCode, 400);

      const badMode = mgr.start('transport', { mode: 'invalid_mode' });
      assert.equal(badMode.ok, false);
      assert.equal(badMode.statusCode, 400);

      const badModeCycle = mgr.start('full_cycle', { mode: 'foo;bar' });
      assert.equal(badModeCycle.ok, false);
      assert.equal(badModeCycle.statusCode, 400);

      assert.equal(spawns.length, 0);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('mutual exclusion returns 409 while job running or auth bridge busy', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    let authBusy = true;
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      isAuthBridgeBusy: () => authBusy,
    });
    try {
      const whileAuth = mgr.start('recon');
      assert.equal(whileAuth.ok, false);
      assert.equal(whileAuth.statusCode, 409);
      assert.equal(spawns.length, 0);

      authBusy = false;
      const started = mgr.start('recon');
      assert.equal(started.ok, true);
      assert.equal(started.state, 'running');
      assert.equal(mgr.isBusy(), true);

      const whileRunning = mgr.start('kms_reports');
      assert.equal(whileRunning.ok, false);
      assert.equal(whileRunning.statusCode, 409);

      spawns[0].child.finish(0);
      assert.equal(mgr.isBusy(), false);
      assert.equal(mgr.getStatus().state, 'completed');
    } finally {
      await mgr.shutdown();
    }
  });
});

test('RENDER=true without REMOTE_SCRAPER_ENABLED=1 disables capabilities and start returns 503', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: { RENDER: 'true' },
      spawnFn,
    });
    try {
      const caps = mgr.getCapabilities();
      assert.equal(caps.enabled, false);
      assert.ok(caps.disabledReason);

      const res = mgr.start('recon');
      assert.equal(res.ok, false);
      assert.equal(res.statusCode, 503);
      assert.equal(spawns.length, 0);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('exit code 42 on recon in full_cycle pauses auth_required and resume retries recon then continues queue', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: { RENDER_URL: 'https://example.onrender.com', SYNC_SECRET: 'top-secret-token' },
      spawnFn,
    });
    try {
      const started = mgr.start('full_cycle');
      assert.equal(started.ok, true);
      assert.equal(spawns.length, 1);
      assert.equal(path.basename(spawns[0].args[0]), 'recon_scraper.js');
      assert.equal(spawns[0].options.shell, false);
      assert.equal(spawns[0].options.env.EUPARJAN_NON_INTERACTIVE, '1');
      assert.equal(spawns[0].options.env.HEADLESS, 'true');

      // Exit code 42 halts queue immediately
      spawns[0].child.emitStdout('[AUTH_REQUIRED] redirected_to_login\n');
      spawns[0].child.finish(42);

      const paused = mgr.getStatus();
      assert.equal(paused.state, 'paused_auth_required');
      assert.equal(paused.pausedJob, 'recon');
      assert.deepEqual(paused.remainingQueue, ['recon', 'kms_reports', 'slot', 'transport']);
      assert.equal(paused.notification?.type, 'auth_required');
      assert.equal(spawns.length, 1);

      // onAuthenticated clears notification without auto-starting
      mgr.onAuthenticated();
      assert.equal(mgr.getStatus().notification, null);
      assert.equal(mgr.getStatus().state, 'paused_auth_required');
      assert.equal(spawns.length, 1);

      // resume() retries recon first and then continues queue + auto-push
      const resumed = mgr.resume();
      assert.equal(resumed.ok, true);
      assert.equal(resumed.state, 'running');
      assert.equal(path.basename(spawns[1].args[0]), 'recon_scraper.js');

      spawns[1].child.finish(0);
      assert.equal(path.basename(spawns[2].args[0]), 'kms_reports_scraper.js');

      spawns[2].child.finish(0);
      assert.equal(path.basename(spawns[3].args[0]), 'slot_scraper.js');

      spawns[3].child.finish(0);
      assert.equal(path.basename(spawns[4].args[0]), 'society_transport_scraper.js');

      spawns[4].child.finish(0);
      assert.equal(path.basename(spawns[5].args[0]), 'push_to_render.js');

      spawns[5].child.finish(0);
      const done = mgr.getStatus();
      assert.equal(done.state, 'completed');
      assert.equal(done.lastPush?.status, 'ok');
      assert.deepEqual(done.remainingQueue, []);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('non-auth exit 1 on recon in full_cycle records failedJobs, continues, triggers autoPushRender, and resume retries failedJobs', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: { RENDER_URL: 'https://example.onrender.com', SYNC_SECRET: 'sync-123' },
      spawnFn,
    });
    try {
      mgr.start('full_cycle');
      assert.equal(path.basename(spawns[0].args[0]), 'recon_scraper.js');
      spawns[0].child.emitStderr('SSRS timeout\n');
      spawns[0].child.finish(1);

      assert.equal(path.basename(spawns[1].args[0]), 'kms_reports_scraper.js');
      spawns[1].child.finish(0);

      assert.equal(path.basename(spawns[2].args[0]), 'slot_scraper.js');
      spawns[2].child.finish(0);

      assert.equal(path.basename(spawns[3].args[0]), 'society_transport_scraper.js');
      spawns[3].child.finish(0);

      assert.equal(path.basename(spawns[4].args[0]), 'push_to_render.js');
      spawns[4].child.finish(0);

      const status = mgr.getStatus();
      assert.equal(status.state, 'completed_with_warnings');
      assert.deepEqual(status.failedJobs, ['recon']);
      assert.equal(status.lastPush?.status, 'ok');

      // resume() retries only failedJobs
      const retried = mgr.resume();
      assert.equal(retried.ok, true);
      assert.equal(spawns.length, 6);
      assert.equal(path.basename(spawns[5].args[0]), 'recon_scraper.js');

      spawns[5].child.finish(0);
      assert.equal(path.basename(spawns[6].args[0]), 'push_to_render.js');
      spawns[6].child.finish(0);

      assert.equal(mgr.getStatus().state, 'completed');
      assert.deepEqual(mgr.getStatus().failedJobs, []);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('scheduled vs manual flag gating for transport (--scheduled, --mode) and slot (--force)', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
    });
    try {
      // Scheduled full_cycle: omit --force on slot, pass --scheduled on transport
      mgr.start('full_cycle', { trigger: 'scheduled', forceSlot: true, mode: 'date_filter' });
      spawns[0].child.finish(0); // recon
      spawns[1].child.finish(0); // kms_reports

      const slotScheduledArgs = spawns[2].args.slice(1);
      assert.equal(slotScheduledArgs.includes('--force'), false);
      spawns[2].child.finish(0); // slot

      const transportScheduledArgs = spawns[3].args.slice(1);
      assert.equal(transportScheduledArgs.includes('--scheduled'), true);
      assert.equal(transportScheduledArgs.includes('--mode=date_filter'), true);
      spawns[3].child.finish(0); // transport

      // Manual full_cycle with forceSlot: true -> pass --force on slot, omit --scheduled on transport
      mgr.start('full_cycle', { trigger: 'manual', forceSlot: true, mode: 'cumulative' });
      spawns[4].child.finish(0); // recon
      spawns[5].child.finish(0); // kms_reports

      const slotManualArgs = spawns[6].args.slice(1);
      assert.equal(slotManualArgs.includes('--force'), true);
      spawns[6].child.finish(0); // slot

      const transportManualArgs = spawns[7].args.slice(1);
      assert.equal(transportManualArgs.includes('--scheduled'), false);
      assert.equal(transportManualArgs.includes('--mode=cumulative'), true);
      spawns[7].child.finish(0); // transport
    } finally {
      await mgr.shutdown();
    }
  });
});

test('stop() kills active child and clears remainingQueue', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
    });
    try {
      mgr.start('full_cycle');
      assert.equal(mgr.getStatus().state, 'running');

      const stopPromise = mgr.stop();
      assert.equal(mgr.getStatus().state, 'stopping');
      assert.deepEqual(mgr.getStatus().remainingQueue, []);
      assert.equal(spawns[0].child.killCalls.length, 1);

      spawns[0].child.finish(null, 'SIGTERM');
      const stopRes = await stopPromise;
      assert.equal(stopRes.ok, true);
      assert.equal(stopRes.state, 'idle');
      assert.equal(spawns.length, 1);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('log ring buffer caps at 500 lines and redacts ADMIN_PIN, SYNC_SECRET, Bearer tokens, and extra secrets', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: { ADMIN_PIN: '998877', SYNC_SECRET: 'super-sync-secret' },
      spawnFn,
    });
    try {
      mgr.registerExtraSecret('PortalPass!42');

      const redacted = mgr.redactText(
        'pin=998877 sync=super-sync-secret auth=Bearer abc.def.ghi pass=PortalPass!42',
      );
      assert.equal(redacted.includes('998877'), false);
      assert.equal(redacted.includes('super-sync-secret'), false);
      assert.equal(redacted.includes('abc.def.ghi'), false);
      assert.equal(redacted.includes('PortalPass!42'), false);
      assert.ok(redacted.includes('Bearer [REDACTED]'));

      mgr.start('recon');
      const lines = [];
      for (let i = 1; i <= 520; i += 1) {
        lines.push(`line-${i} secret=998877 pass=PortalPass!42`);
      }
      spawns[0].child.emitStdout(lines.join('\n') + '\n');
      spawns[0].child.finish(0);

      const allLogs = mgr.getLogs(0);
      assert.equal(mgr.getStatus().logCount, 500);
      assert.equal(allLogs.lines.length, 500);
      assert.equal(allLogs.lines.every((l) => !l.text.includes('998877')), true);
      assert.equal(allLogs.lines.every((l) => !l.text.includes('PortalPass!42')), true);
      assert.equal(allLogs.lines.some((l) => l.text.includes('line-520')), true);
      assert.equal(allLogs.lines.some((l) => l.text.includes('line-1 ')), false);
      const stdoutLines = allLogs.lines.filter((l) => l.stream === 'stdout');
      assert.ok(stdoutLines[stdoutLines.length - 1].text.includes('line-520'));

      const tail = mgr.getLogs(allLogs.nextSeq - 2);
      assert.equal(tail.lines.length, 2);

      mgr.clearExtraSecrets();
      assert.equal(mgr.redactText('PortalPass!42').includes('PortalPass!42'), true);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('scheduler defaults, persistence to .remote_state.json, and tickScheduler gating', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    let now = Date.parse('2026-12-24T06:00:00Z');
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      nowFn: () => now,
    });
    try {
      const initial = mgr.getStatus();
      assert.deepEqual(initial.scheduler, {
        enabled: false,
        intervalMinutes: 60,
        cycleType: 'fast_cycle',
        autoPushRender: true,
        quietHoursEnabled: false,
        quietStart: '23:30',
        quietEnd: '06:30',
      });

      // Disabled scheduler does nothing
      assert.equal(mgr.tickScheduler().started, false);
      assert.equal(spawns.length, 0);

      // Update & persist
      const upd = mgr.updateScheduler({ enabled: true, intervalMinutes: 30, cycleType: 'fast_cycle' });
      assert.equal(upd.ok, true);
      assert.equal(fs.existsSync(statePath), true);
      const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      assert.equal(persisted.scheduler.enabled, true);
      assert.equal(persisted.scheduler.intervalMinutes, 30);

      // Starts fast_cycle when idle & due
      const tick1 = mgr.tickScheduler();
      assert.equal(tick1.started, true);
      assert.equal(mgr.getStatus().state, 'running');
      assert.equal(mgr.getStatus().trigger, 'scheduled');
      assert.equal(path.basename(spawns[0].args[0]), 'recon_scraper.js');

      // Does nothing while running
      now += 60 * 60 * 1000;
      assert.equal(mgr.tickScheduler().started, false);

      // Auth pause prevents scheduler from firing
      spawns[0].child.finish(42);
      assert.equal(mgr.getStatus().state, 'paused_auth_required');
      now += 60 * 60 * 1000;
      assert.equal(mgr.tickScheduler().started, false);
      assert.equal(spawns.length, 1);

      // Reload from disk confirms scheduler persisted
      const mgr2 = createScraperManager({
        rootDir,
        scraperDir,
        statePath,
        env: {},
        spawnFn,
        nowFn: () => now,
      });
      try {
        assert.deepEqual(mgr2.getStatus().scheduler, {
          enabled: true,
          intervalMinutes: 30,
          cycleType: 'fast_cycle',
          autoPushRender: true,
          quietHoursEnabled: false,
          quietStart: '23:30',
          quietEnd: '06:30',
        });
      } finally {
        await mgr2.shutdown();
      }
    } finally {
      await mgr.shutdown();
    }
  });
});

test('getStatus reports session metadata from scraper/output/state.json without leaking contents', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      assert.deepEqual(mgr.getStatus().session, { hasStateFile: false, stateUpdatedAt: null, lastCheck: null });

      const cookieFile = path.join(scraperDir, 'output', 'state.json');
      fs.writeFileSync(cookieFile, JSON.stringify({ cookies: [{ value: 'SUPER_SECRET_COOKIE' }] }), 'utf8');

      const status = mgr.getStatus();
      assert.equal(status.session.hasStateFile, true);
      assert.ok(status.session.stateUpdatedAt);
      assert.equal(JSON.stringify(status).includes('SUPER_SECRET_COOKIE'), false);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('output sentinel [AUTH_REQUIRED] triggers auth pause even if exit code is 1', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      mgr.start('fast_cycle');
      spawns[0].child.emitStdout('[AUTH_REQUIRED] session_expired\n');
      spawns[0].child.finish(1);

      const st = mgr.getStatus();
      assert.equal(st.state, 'paused_auth_required');
      assert.equal(st.pausedJob, 'recon');
      assert.deepEqual(st.remainingQueue, ['recon', 'kms_reports']);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('stop() during paused_auth_required resets to idle, clears state, and allows tickScheduler() to run again', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    let now = Date.parse('2026-12-24T06:00:00Z');
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      nowFn: () => now,
    });
    try {
      mgr.updateScheduler({ enabled: true, intervalMinutes: 30, cycleType: 'fast_cycle' });
      mgr.start('full_cycle');
      // Fail recon first (non-auth) so failedJobs is non-empty before auth pause
      spawns[0].child.finish(1);
      // Auth pause on kms_reports
      spawns[1].child.finish(42);

      const paused = mgr.getStatus();
      assert.equal(paused.state, 'paused_auth_required');
      assert.equal(paused.pausedJob, 'kms_reports');
      assert.deepEqual(paused.failedJobs, ['recon']);
      assert.equal(paused.notification?.type, 'auth_required');

      const stopRes = await mgr.stop();
      assert.equal(stopRes.ok, true);
      assert.equal(stopRes.state, 'idle');

      const afterStop = mgr.getStatus();
      assert.equal(afterStop.state, 'idle');
      assert.equal(afterStop.notification, null);
      assert.equal(afterStop.pausedJob, null);
      assert.deepEqual(afterStop.remainingQueue, []);
      assert.deepEqual(afterStop.failedJobs, []);
      assert.equal(mgr.resume().statusCode, 409);

      // Scheduler can fire again after stop cleared paused_auth_required
      now += 60 * 60 * 1000;
      const tick = mgr.tickScheduler();
      assert.equal(tick.started, true);
      assert.equal(mgr.getStatus().state, 'running');
      assert.equal(path.basename(spawns[2].args[0]), 'recon_scraper.js');

      const stopScheduled = mgr.stop();
      spawns[2].child.finish(null, 'SIGTERM');
      await stopScheduled;
    } finally {
      await mgr.shutdown();
    }
  });
});

test('stop() during an active cycle after an earlier phase failed clears failedJobs so resume() returns 409', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      mgr.start('full_cycle');
      // First phase fails (non-auth); cycle continues to kms_reports
      spawns[0].child.finish(1);
      assert.equal(path.basename(spawns[1].args[0]), 'kms_reports_scraper.js');
      assert.deepEqual(mgr.getStatus().failedJobs, ['recon']);

      const stopPromise = mgr.stop();
      spawns[1].child.finish(null, 'SIGTERM');
      const stopRes = await stopPromise;

      assert.equal(stopRes.ok, true);
      assert.equal(stopRes.state, 'idle');
      assert.deepEqual(mgr.getStatus().failedJobs, []);
      assert.deepEqual(mgr.getStatus().remainingQueue, []);
      assert.equal(mgr.getStatus().notification, null);

      const resumeRes = mgr.resume();
      assert.equal(resumeRes.ok, false);
      assert.equal(resumeRes.statusCode, 409);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('lastPush includes sourceHost from hostnameFn and lastRun.error preserves failed phases after auto-push', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: { RENDER_URL: 'https://example.onrender.com', SYNC_SECRET: 'sync-123' },
      spawnFn,
      hostnameFn: () => 'k20-pro-termux',
    });
    try {
      // Warning in recon + successful auto-push
      mgr.start('fast_cycle');
      spawns[0].child.finish(1); // recon fails
      spawns[1].child.finish(0); // kms_reports succeeds
      spawns[2].child.finish(0); // auto-push succeeds

      const st1 = mgr.getStatus();
      assert.equal(st1.state, 'completed_with_warnings');
      assert.equal(st1.lastPush?.sourceHost, 'k20-pro-termux');
      assert.equal(st1.lastRun?.error, 'Failed phase(s): recon');

      // Warning in recon + failing auto-push combines both messages
      mgr.start('fast_cycle');
      spawns[3].child.finish(1); // recon fails
      spawns[4].child.finish(0); // kms_reports succeeds
      spawns[5].child.finish(2); // auto-push fails

      const st2 = mgr.getStatus();
      assert.equal(st2.state, 'completed_with_warnings');
      assert.equal(st2.lastPush?.sourceHost, 'k20-pro-termux');
      assert.equal(st2.lastPush?.status, 'error');
      assert.equal(st2.lastRun?.error, 'Failed phase(s): recon; push_to_render.js exited with code 2');
    } finally {
      await mgr.shutdown();
    }
  });
});

test('double stop() does not call kill() a second time and resolves both callers on exit', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      platform: 'linux',
    });
    try {
      mgr.start('recon');
      const stop1 = mgr.stop();
      const stop2 = mgr.stop();
      assert.equal(spawns[0].child.killCalls.length, 1);

      spawns[0].child.finish(null, 'SIGTERM');
      const [res1, res2] = await Promise.all([stop1, stop2]);
      assert.equal(res1.ok, true);
      assert.equal(res1.state, 'idle');
      assert.equal(res2.ok, true);
      assert.equal(res2.state, 'idle');
    } finally {
      await mgr.shutdown();
    }
  });
});

test('persisted lastScheduledRunAt: null is not coerced to epoch 0', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    fs.writeFileSync(
      statePath,
      JSON.stringify({
        scheduler: { enabled: true, intervalMinutes: 60, cycleType: 'fast_cycle', autoPushRender: false },
        lastScheduledRunAt: null,
      }),
      'utf8',
    );
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      nowFn: () => 1000,
    });
    try {
      const tick = mgr.tickScheduler();
      assert.equal(tick.started, true);
      assert.equal(spawns.length, 1);
      const stopPromise = mgr.stop();
      spawns[0].child.finish(null, 'SIGTERM');
      await stopPromise;
    } finally {
      await mgr.shutdown();
    }
  });
});

test('progress parsing, duplicate timestamp stripping, and TZ=Asia/Kolkata injection', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      mgr.start('slot');
      assert.equal(spawns[0].options.env.TZ, 'Asia/Kolkata');

      spawns[0].child.emitStdout('[17:37:50] [3/13] [SloatbookingD Recovery] 59431074 (397/408)\n');
      const st = mgr.getStatus();
      assert.deepEqual(
        { current: st.progress?.current, total: st.progress?.total, percent: st.progress?.percent },
        { current: 3, total: 13, percent: 23 },
      );
      const logLines = mgr.getLogs(0).lines.filter((l) => l.stream === 'stdout');
      assert.equal(logLines[0].text.startsWith('[3/13]'), true);
      assert.equal(logLines[0].text.includes('[17:37:50]'), false);

      spawns[0].child.finish(0);
      assert.equal(mgr.getStatus().progress, null);
    } finally {
      spawns[0]?.child.finish(0);
      await mgr.shutdown();
    }
  });
});

test('skipCurrent skips active phase without adding to failedJobs and launches next queued phase', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      const idleSkip = mgr.skipCurrent();
      assert.equal(idleSkip.ok, false);
      assert.equal(idleSkip.statusCode, 409);

      mgr.start('fast_cycle');
      const skipRes = mgr.skipCurrent();
      assert.equal(skipRes.ok, true);
      assert.equal(skipRes.skippedJob, 'recon');
      assert.equal(skipRes.nextJob, 'kms_reports');

      spawns[0].child.finish(null, 'SIGTERM');
      assert.equal(spawns.length, 2);
      assert.equal(mgr.getStatus().currentJob, 'kms_reports');
      assert.deepEqual(mgr.getStatus().failedJobs, []);
      spawns[1].child.finish(0);
    } finally {
      for (const s of spawns) {
        s?.child.finish(null, 'SIGTERM');
      }
      await mgr.shutdown();
    }
  });
});

test('quiet hours block overnight IST ticks and advance nextRunAt past quietEnd', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    // 2026-12-25T18:30:00Z = 2026-12-26 00:00 IST (inside 23:30-06:30 quiet hours)
    const midnightIstMs = Date.parse('2026-12-25T18:30:00.000Z');
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      nowFn: () => midnightIstMs,
    });
    try {
      mgr.updateScheduler({
        enabled: true,
        intervalMinutes: 60,
        cycleType: 'fast_cycle',
        quietHoursEnabled: true,
        quietStart: '23:30',
        quietEnd: '06:30',
      });
      const st = mgr.getStatus();
      assert.equal(st.inQuietHours, true);
      // Next run should be 06:30 IST = 01:00 UTC on 2026-12-26
      assert.equal(st.nextRunAt, '2026-12-26T01:00:00.000Z');

      const tick = mgr.tickScheduler();
      assert.equal(tick.started, false);
      assert.equal(tick.reason, 'quiet_hours');
      assert.equal(spawns.length, 0);
    } finally {
      await mgr.shutdown();
    }
  });
});

test('checkSession verifies active/expired/missing states without leaking cookies and outputHealth excludes state.json', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const outDir = path.join(scraperDir, 'output');
    fs.mkdirSync(path.join(outDir, 'history'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'slot_raw.json'), '[{"a":1}]', 'utf8');
    fs.writeFileSync(path.join(outDir, 'history', '2026-12-24.json'), '{}', 'utf8');

    const { spawnFn } = createFakeSpawn();
    const mgrMissing = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      const missingRes = await mgrMissing.checkSession();
      assert.equal(missingRes.status, 'missing');
      const health = mgrMissing.getStatus().outputHealth;
      assert.equal(health.historyFiles, 1);
      assert.equal(health.coreFiles.find((f) => f.name === 'slot_raw.json')?.exists, true);
      assert.equal(health.coreFiles.some((f) => f.name === 'state.json'), false);
    } finally {
      await mgrMissing.shutdown();
    }

    const secretCookieVal = 'ASP_NET_COOKIE_SUPER_SECRET_XYZ';
    fs.writeFileSync(
      path.join(outDir, 'state.json'),
      JSON.stringify({
        cookies: [{ name: 'ASP.NET_SessionId', value: secretCookieVal, domain: 'mpeuparjan.mp.gov.in' }],
      }),
      'utf8',
    );

    const mgrActive = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      fetchFn: async (_url, opts) => {
        assert.match(opts.headers.Cookie, /ASP\.NET_SessionId=/);
        return { status: 200, headers: new Map() };
      },
    });
    try {
      const activeRes = await mgrActive.checkSession();
      assert.equal(activeRes.status, 'active');
      assert.equal(JSON.stringify(activeRes).includes(secretCookieVal), false);
      assert.equal(JSON.stringify(mgrActive.getStatus()).includes(secretCookieVal), false);
    } finally {
      await mgrActive.shutdown();
    }

    const mgrExpired = createScraperManager({
      rootDir,
      scraperDir,
      statePath,
      env: {},
      spawnFn,
      fetchFn: async () => ({
        status: 302,
        headers: { get: (k) => (k.toLowerCase() === 'location' ? '/euparjanmp/PPMS2026/MainPage.aspx' : null) },
      }),
    });
    try {
      const expRes = await mgrExpired.checkSession();
      assert.equal(expRes.status, 'expired');
      assert.equal(JSON.stringify(expRes).includes(secretCookieVal), false);
    } finally {
      await mgrExpired.shutdown();
    }
  });
});

test('resources tracks live CPU/RAM snapshot and records per-run peak history persisted in .remote_state.json', async () => {
  await withTempDir(async ({ rootDir, scraperDir, statePath }) => {
    const { spawnFn, spawns } = createFakeSpawn();
    const mgr = createScraperManager({ rootDir, scraperDir, statePath, env: {}, spawnFn });
    try {
      const live = mgr.getStatus().resources;
      assert.ok(live?.current?.totalMemMb > 0);
      assert.ok(live?.current?.cpuCount >= 1);
      assert.equal(Array.isArray(live?.history), true);

      mgr.start('recon');
      spawns[0].child.finish(0);

      const after = mgr.getStatus().resources;
      assert.equal(after.history.length, 1);
      assert.equal(after.history[0].jobId, 'recon');
      assert.ok(after.history[0].samples >= 1);

      const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      assert.equal(Array.isArray(persisted.resourceHistory), true);
      assert.equal(persisted.resourceHistory.length, 1);
    } finally {
      await mgr.shutdown();
    }
  });
});
