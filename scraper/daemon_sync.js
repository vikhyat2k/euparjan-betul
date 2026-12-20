/**
 * ============================================================
 * E-Uparjan Continuous Live Sync Daemon (Single-Login Session)
 * ============================================================
 * - Logs in ONCE manually (District + Password + CAPTCHA) -> saves output/state.json
 * - Keeps the ASP.NET session alive via a lightweight ping every 6 minutes
 * - Runs fast reports (kms_reports + recon) and slot_scraper together every 60 minutes
 * - Runs incremental society transport scraper twice daily (08:00-10:00 & 22:00-24:00 IST + startup catch-up)
 * - Pushes updated scraper/output JSONs to Render (API + Git) automatically
 * - Detects session expiry (DistrictLogin.aspx) and prompts re-auth cleanly
 *
 * Usage:
 *   node daemon_sync.js                               # Run continuous daemon
 *   node daemon_sync.js --once                        # Run 1 full cycle and exit
 *   node daemon_sync.js --force-transport             # Force transport scrape on startup
 *   node daemon_sync.js --mode=date_filter            # Pass mode to transport scraper
 *   node daemon_sync.js --no-git-push                 # Skip git commit/push
 *   node daemon_sync.js --help                        # Show options
 * ============================================================
 */

const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { archiveDailySnapshot } = require('./lib/dailySnapshotArchive');
const {
  OUTPUT_DIR,
  STATE_PATH,
  loadUrls,
  log,
  launchBrowser,
  ensureAuthenticatedSession,
  inspectPortalPage,
} = require('./lib/portal_core');
const {
  loadOrCreateSyncConfig,
  loadOrBootstrapScrapeState,
  saveScrapeStateAtomic,
  evaluateScheduledWindow,
  markSlotAttempted,
} = require('./lib/transport_scheduler');

const ROOT_DIR = path.resolve(__dirname, '..');
const KEEP_ALIVE_MS = 6 * 60 * 1000; // 6 minutes
const FAST_SYNC_MS = 60 * 60 * 1000; // 60 minutes
const SLOT_SYNC_MS = 90 * 60 * 1000; // 90 minutes
const TRANSPORT_CHECK_MS = 60 * 1000; // 1 minute
const VALID_TRANSPORT_MODES = new Set(['auto', 'date_filter', 'cumulative']);
const VALID_RUN_STATUSES = new Set(['ok', 'partial', 'failed', 'skipped_up_to_date']);

function printUsage() {
  console.log(`
E-Uparjan Continuous Live Sync Daemon

Options:
  --once                                 Run a single full sync cycle and exit
  --no-git-push                          Do not auto-commit/push scraper/output to git
  --fast-only                            Skip slot_scraper.js (run only recon + kms_reports)
  --force-transport                      Force transport scrape on startup outside IST windows
  --mode=<auto|date_filter|cumulative>   Transport scraper mode override
  --help, -h                             Show this help message
`);
}

function parseDaemonCliArgs(argv = process.argv.slice(2)) {
  const rawArgs = Array.isArray(argv) ? argv : [];
  const out = {
    help: false,
    runOnce: false,
    noGitPush: false,
    fastOnly: false,
    forceTransport: false,
    mode: null,
  };

  for (let i = 0; i < rawArgs.length; i++) {
    const raw = String(rawArgs[i] || '').trim();
    if (!raw) continue;
    if (raw === '--help' || raw === '-h') {
      out.help = true;
      continue;
    }
    if (raw === '--once') {
      out.runOnce = true;
      continue;
    }
    if (raw === '--no-git-push') {
      out.noGitPush = true;
      continue;
    }
    if (raw === '--fast-only') {
      out.fastOnly = true;
      continue;
    }
    if (raw === '--force-transport') {
      out.forceTransport = true;
      continue;
    }
    if (raw.startsWith('--mode=')) {
      const val = raw.slice('--mode='.length).trim().toLowerCase();
      if (VALID_TRANSPORT_MODES.has(val)) out.mode = val;
      continue;
    }
    if (raw === '--mode' && i + 1 < rawArgs.length) {
      const val = String(rawArgs[i + 1] || '').trim().toLowerCase();
      if (VALID_TRANSPORT_MODES.has(val)) out.mode = val;
      i += 1;
    }
  }

  return out;
}

const cliFlags = parseDaemonCliArgs(process.argv.slice(2));
const RUN_ONCE = cliFlags.runOnce;
const NO_GIT_PUSH = cliFlags.noGitPush;
const FAST_ONLY = cliFlags.fastOnly;
const FORCE_TRANSPORT = cliFlags.forceTransport;
const TRANSPORT_MODE = cliFlags.mode;

let isSyncing = false;
let stopRequested = false;
let syncQueue = Promise.resolve();

function enqueueSync(fn) {
  syncQueue = syncQueue.then(fn, fn);
  return syncQueue;
}

function alertOperator(title, message) {
  log(`!!! ${title}: ${message}`);
  if (process.platform === 'win32') {
    try {
      const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Console]::Beep(880, 350); [System.Windows.Forms.MessageBox]::Show('${message.replace(/'/g, "''")}', '${title.replace(/'/g, "''")}', 'OK', 'Warning') | Out-Null`;
      spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } catch {
      // Ignore notification errors
    }
  }
}

function runNodeScript(scriptName, timeoutMs = 20 * 60 * 1000, extraArgs = []) {
  return new Promise((resolve) => {
    const argsList = Array.isArray(extraArgs) ? extraArgs : [];
    const argSuffix = argsList.length > 0 ? ` ${argsList.join(' ')}` : '';
    log(`>>> Running ${scriptName}${argSuffix}...`);
    const child = spawn('node', [path.join(__dirname, scriptName), ...argsList], {
      cwd: __dirname,
      stdio: 'inherit',
    });

    const timer = setTimeout(() => {
      log(`>>> WARNING: ${scriptName} timed out after ${Math.round(timeoutMs / 60000)}m. Terminating...`);
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }, timeoutMs);

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        log(`>>> ${scriptName} finished (exit 0).`);
      } else {
        log(`>>> WARNING: ${scriptName} exited with code ${code}.`);
      }
      resolve(code === 0);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      log(`>>> ERROR running ${scriptName}: ${err.message}`);
      resolve(false);
    });
  });
}

function isTransientStartupError(err) {
  if (err?.isTransientNetwork) return true;
  return /timeout_or_nav_error|server_error|ERR_CONNECTION_RESET|ERR_CONNECTION_TIMED_OUT|ERR_CONNECTION_REFUSED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|Timeout \d+ms exceeded/i.test(
    String(err?.message || '')
  );
}

async function verifyOrPromptSession() {
  const urls = loadUrls();
  const retryDelaysMs = [15000, 30000, 60000, 60000, 60000];
  const maxAttempts = retryDelaysMs.length + 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (stopRequested) return { ok: false, error: 'Daemon stopped' };
    const browser = await launchBrowser({ headless: false });
    try {
      const { context, page, reusedSession } = await ensureAuthenticatedSession(browser, urls);
      await context.storageState({ path: STATE_PATH });
      await context.close().catch(() => {});
      return { ok: true, reusedSession, url: page?.url?.() || urls.DASHBOARD_URL };
    } catch (err) {
      const transient = isTransientStartupError(err);
      if (transient && attempt < maxAttempts && !stopRequested) {
        const delayMs = retryDelaysMs[attempt - 1];
        log(
          `Portal/network temporarily unreachable (attempt ${attempt}/${maxAttempts}): ${err.message.split('\n')[0]}. Retrying in ${Math.round(delayMs / 1000)}s...`
        );
        await browser.close().catch(() => {});
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      log(`Session check/login failed: ${err.message}`);
      return { ok: false, error: err.message };
    } finally {
      await browser.close().catch(() => {});
    }
  }
  return { ok: false, error: 'Max startup retries exceeded' };
}

async function keepAlivePing() {
  if (isSyncing || stopRequested) return true;
  if (!fs.existsSync(STATE_PATH)) return false;

  const urls = loadUrls();
  const browser = await launchBrowser({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: null,
      ignoreHTTPSErrors: true,
      storageState: STATE_PATH,
    });
    const page = await context.newPage();
    await page.goto(urls.DASHBOARD_URL, { timeout: 30000, waitUntil: 'domcontentloaded' });
    const status = await inspectPortalPage(page);
    if (status.ok) {
      await context.storageState({ path: STATE_PATH });
      log('Keep-alive ping OK (session refreshed).');
      await context.close().catch(() => {});
      return true;
    }
    log(`Keep-alive detected session expiry (${status.errorReason}).`);
    await context.close().catch(() => {});
    return false;
  } catch (err) {
    log(`Keep-alive ping warning: ${err.message}`);
    return true; // Do not force re-login on transient network blip
  } finally {
    await browser.close().catch(() => {});
  }
}

function filterChangedOutputFiles(gitStatusText) {
  return String(gitStatusText || '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !/[/\s]state\.json$/i.test(line));
}

function pushUpdatesToRender() {
  // 1. Direct API push (if scraper/.render.env is configured)
  try {
    execSync('node push_to_render.js', { cwd: __dirname, stdio: 'inherit' });
  } catch {
    // Non-fatal; git push below also deploys to Render
  }

  if (NO_GIT_PUSH) return;

  // 2. Git commit & push only non-secret scraper/output JSONs when changed
  try {
    const statusRaw = execSync('git status --porcelain scraper/output', {
      cwd: ROOT_DIR,
      encoding: 'utf8',
    });
    const statusOut = filterChangedOutputFiles(statusRaw);

    if (statusOut.length === 0) {
      log('No changes in scraper/output JSONs — skipping git push.');
      return;
    }

    execSync('git add scraper/output/*.json', { cwd: ROOT_DIR, stdio: 'inherit' });
    if (fs.existsSync(path.join(OUTPUT_DIR, 'history'))) {
      execSync('git add scraper/output/history/*.json', { cwd: ROOT_DIR, stdio: 'inherit' });
    }
    // Ensure state.json is never staged
    try {
      execSync('git reset HEAD scraper/output/state.json', { cwd: ROOT_DIR, stdio: 'ignore' });
    } catch {
      // ignore if not staged
    }

    const stamp = new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    execSync(`git commit -m "data: live auto-sync (${stamp})"`, { cwd: ROOT_DIR, stdio: 'inherit' });
    try {
      execSync('git pull --rebase -X theirs origin main', { cwd: ROOT_DIR, stdio: 'inherit' });
    } catch (rebaseErr) {
      log(`Git rebase note (continuing push): ${rebaseErr.message}`);
      try {
        execSync('git rebase --abort', { cwd: ROOT_DIR, stdio: 'ignore' });
      } catch {
        // ignore
      }
    }
    execSync('git push origin HEAD:main', { cwd: ROOT_DIR, stdio: 'inherit' });
    log('Pushed updated scraper/output to origin/main (Render auto-deploy triggered).');
  } catch (err) {
    log(`Git auto-push note: ${err.message}`);
  }
}

function hasSocietyDispatchDelta(outputDir) {
  try {
    const db = readJsonSafe(path.join(outputDir, 'society_transport_db.json'), null);
    const proc = readJsonSafe(path.join(outputDir, 'procurement_live.json'), null);
    if (!db || !Array.isArray(proc) || !db.societies) return false;
    const socIds = new Set(Object.keys(db.societies));
    if (socIds.size === 0) return false;
    const dbTotalQtl = (db.challans || []).reduce((s, c) => s + (Number(c.quantityQtl) || 0), 0);
    let procTotalQtl = 0;
    for (const r of proc) {
      if (!Array.isArray(r) || !socIds.has(String(r[0] || '').trim())) continue;
      procTotalQtl += parseFloat(String(r[6] || r[8] || '0').replace(/,/g, '')) || 0;
    }
    return procTotalQtl - dbTotalQtl > 0.5;
  } catch {
    return false;
  }
}

async function runFastAndOptionalSlotCycle(cycleNum, { includeSlot = false } = {}) {
  isSyncing = true;
  try {
    log('');
    log(`============================================================`);
    log(`  SYNC CYCLE #${cycleNum} STARTED (${new Date().toLocaleTimeString('en-IN')})`);
    log(`============================================================`);

    const alive = await keepAlivePing();
    if (!alive) {
      alertOperator(
        'E-Uparjan Session Expired',
        'Portal session expired. Please log in once in the Chrome window that opens.'
      );
      const auth = await verifyOrPromptSession();
      if (!auth.ok) {
        log('Skipping cycle until session is re-authenticated.');
        return;
      }
    }

    let kmsOk = false;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await runNodeScript('kms_reports_scraper.js');
        kmsOk = true;
        break;
      } catch (err) {
        log(`kms_reports_scraper.js attempt ${attempt}/2 failed: ${err.message}`);
        if (attempt < 2) {
          log('Retrying kms_reports_scraper.js in 15s...');
          await new Promise((r) => setTimeout(r, 15000));
        }
      }
    }
    if (!kmsOk) {
      log('WARNING: kms_reports_scraper.js failed after 2 attempts — existing kms_reports.json preserved (continuing cycle).');
    }
    try {
      await runNodeScript('recon_scraper.js');
    } catch (err) {
      log(`recon_scraper.js failed (continuing cycle): ${err.message}`);
    }
    try {
      const snapRes = archiveDailySnapshot({ outputDir: OUTPUT_DIR });
      if (!snapRes.skipped) log(`Archived daily snapshot: history/${snapRes.date}.json`);
    } catch (snapErr) {
      log(`Daily snapshot archive warning: ${snapErr.message}`);
    }

    if (includeSlot && !FAST_ONLY) {
      try {
        await runNodeScript('slot_scraper.js');
      } catch (err) {
        log(`slot_scraper.js failed (continuing cycle): ${err.message}`);
      }
    }

    if (hasSocietyDispatchDelta(OUTPUT_DIR)) {
      log('Detected new society dispatches in procurement_live.json — triggering incremental transport sync.');
      try {
        await checkAndRunScheduledTransport({
          rootDir: ROOT_DIR,
          outputDir: OUTPUT_DIR,
          nowDate: new Date(),
          isStartup: false,
          forceTransport: true,
          mode: TRANSPORT_MODE,
        });
      } catch (trErr) {
        log(`Delta-triggered transport sync note: ${trErr.message}`);
      }
    }

    pushUpdatesToRender();
    log(`SYNC CYCLE #${cycleNum} COMPLETE.`);
  } finally {
    isSyncing = false;
  }
}

async function runSlotOnlyCycle(slotCycleNum) {
  if (FAST_ONLY) return;
  isSyncing = true;
  try {
    log('');
    log(`============================================================`);
    log(`  SLOT SCRAPE #${slotCycleNum} STARTED (${new Date().toLocaleTimeString('en-IN')})`);
    log(`============================================================`);

    const alive = await keepAlivePing();
    if (!alive) {
      alertOperator(
        'E-Uparjan Session Expired',
        'Portal session expired. Please log in once in the Chrome window that opens.'
      );
      const auth = await verifyOrPromptSession();
      if (!auth.ok) {
        log('Skipping slot scrape until session is re-authenticated.');
        return;
      }
    }

    await runNodeScript('slot_scraper.js');
    pushUpdatesToRender();
    log(`SLOT SCRAPE #${slotCycleNum} COMPLETE.`);
  } finally {
    isSyncing = false;
  }
}

function readJsonSafe(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function readFileRawSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

async function checkAndRunScheduledTransport({
  rootDir = ROOT_DIR,
  outputDir = OUTPUT_DIR,
  nowDate = new Date(),
  isStartup = false,
  forceTransport = false,
  mode = null,
  runnerFn = null,
} = {}) {
  const resolvedOutputDir = outputDir || path.join(rootDir, 'scraper', 'output');
  const configPath = path.join(resolvedOutputDir, 'transport_sync_config.json');
  const statePath = path.join(resolvedOutputDir, 'transport_scrape_state.json');
  const dbPath = path.join(resolvedOutputDir, 'society_transport_db.json');
  const lockPath = path.join(resolvedOutputDir, 'transport_scrape.lock');

  const effectiveDate = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const existingDb = readJsonSafe(dbPath, null);
  const config = loadOrCreateSyncConfig(configPath);
  const stateBefore = loadOrBootstrapScrapeState(statePath, existingDb);

  const decision = evaluateScheduledWindow(config, stateBefore, effectiveDate, {
    isStartup: Boolean(isStartup),
    forceTransport: Boolean(forceTransport),
  });

  if (!decision.shouldRun) {
    return { triggered: false, decision };
  }

  const normalizedMode =
    mode && VALID_TRANSPORT_MODES.has(String(mode).toLowerCase())
      ? String(mode).toLowerCase()
      : null;
  const extraArgs = [
    '--scheduled',
    '--headless',
    ...(normalizedMode ? [`--mode=${normalizedMode}`] : []),
    ...(forceTransport || decision.isCatchUp ? ['--ignore-schedule'] : []),
    ...(decision.slotKey ? [`--slot-key=${decision.slotKey}`] : []),
  ];

  const prevHistory = Array.isArray(stateBefore.runHistory) ? stateBefore.runHistory : [];
  const prevLastRun = prevHistory.length > 0 ? prevHistory[prevHistory.length - 1] : null;
  const stateRawBefore = readFileRawSafe(statePath);

  let rawResult;
  if (typeof runnerFn === 'function') {
    rawResult = await runnerFn('society_transport_scraper.js', extraArgs);
  } else {
    const alive = await keepAlivePing();
    if (!alive) {
      alertOperator(
        'E-Uparjan Session Expired',
        'Portal session expired. Please log in once in the Chrome window that opens.'
      );
      const auth = await verifyOrPromptSession();
      if (!auth.ok) {
        log('Skipping scheduled transport scrape until session is re-authenticated.');
        return {
          triggered: false,
          decision: { ...decision, shouldRun: false, reason: 'auth_failed' },
          ok: false,
        };
      }
    }

    isSyncing = true;
    try {
      log('');
      log('============================================================');
      log(`  SCHEDULED TRANSPORT SYNC (${decision.reason}${decision.slotKey ? ` / ${decision.slotKey}` : ''})`);
      log('============================================================');
      const scriptOk = await runNodeScript('society_transport_scraper.js', 20 * 60 * 1000, extraArgs);
      rawResult = { ok: scriptOk };
    } finally {
      isSyncing = false;
    }
  }

  const runnerResult =
    typeof rawResult === 'boolean'
      ? { ok: rawResult }
      : rawResult && typeof rawResult === 'object'
        ? rawResult
        : { ok: Boolean(rawResult) };
  const ok = runnerResult.ok !== undefined ? Boolean(runnerResult.ok) : true;

  // Reload state from disk if the child scraper wrote updates so daemon never clobbers dates/runHistory
  const stateRawAfter = readFileRawSafe(statePath);
  const diskUpdated = stateRawAfter !== null && stateRawAfter !== stateRawBefore;
  let nextState = diskUpdated
    ? loadOrBootstrapScrapeState(statePath, readJsonSafe(dbPath, existingDb))
    : stateBefore;

  let newDiskRun = null;
  if (diskUpdated) {
    const nextHistory = Array.isArray(nextState.runHistory) ? nextState.runHistory : [];
    const lastDiskRun = nextHistory.length > 0 ? nextHistory[nextHistory.length - 1] : null;
    const historyChanged =
      nextHistory.length !== prevHistory.length ||
      lastDiskRun?.runId !== prevLastRun?.runId ||
      lastDiskRun?.finishedAt !== prevLastRun?.finishedAt;
    if (historyChanged && lastDiskRun) {
      newDiskRun = lastDiskRun;
    }
  }

  const isSkippedLocked =
    runnerResult.runStatus === 'skipped_locked' ||
    newDiskRun?.status === 'skipped_locked' ||
    (ok !== false && !diskUpdated && !runnerResult.runStatus && fs.existsSync(lockPath));
  if (isSkippedLocked) {
    return {
      triggered: true,
      decision,
      ok: false,
      runStatus: 'skipped_locked',
      runId: runnerResult.runId || newDiskRun?.runId || null,
    };
  }

  const isSkippedOutsideSchedule =
    runnerResult.runStatus === 'skipped_outside_schedule' ||
    newDiskRun?.status === 'skipped_outside_schedule';
  if (isSkippedOutsideSchedule) {
    return {
      triggered: true,
      decision,
      ok: false,
      runStatus: 'skipped_outside_schedule',
      runId: runnerResult.runId || newDiskRun?.runId || null,
    };
  }

  const rawStatus =
    runnerResult.runStatus ||
    newDiskRun?.status ||
    (ok === false ? 'failed' : 'ok');
  const resolvedRunStatus = VALID_RUN_STATUSES.has(rawStatus)
    ? rawStatus
    : ok === false
      ? 'failed'
      : 'ok';
  const resolvedRunId = runnerResult.runId || newDiskRun?.runId || null;
  const finishedAt =
    runnerResult.finishedAt ||
    newDiskRun?.finishedAt ||
    effectiveDate.toISOString();

  if (decision.slotKey) {
    nextState = markSlotAttempted(nextState, decision.slotKey, {
      status: resolvedRunStatus,
      runId: resolvedRunId,
      finishedAt,
    });
    saveScrapeStateAtomic(statePath, nextState);
  }

  return {
    triggered: true,
    decision,
    ok,
    runStatus: resolvedRunStatus,
    runId: resolvedRunId,
  };
}

async function main() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  log('============================================================');
  log('  E-UPARJAN CONTINUOUS LIVE SYNC DAEMON');
  log('  Keep-Alive: 6 min | Fast Reports + Slots: 60 min (unified)');
  log('  Transport: 08:00-10:00 & 22:00-24:00 IST (+ startup catch-up)');
  log('============================================================');

  const initialAuth = await verifyOrPromptSession();
  if (!initialAuth.ok) {
    process.exit(1);
  }

  let cycle = 1;
  await enqueueSync(() => runFastAndOptionalSlotCycle(cycle, { includeSlot: !FAST_ONLY }));
  await enqueueSync(async () => {
    const transportRes = await checkAndRunScheduledTransport({
      rootDir: ROOT_DIR,
      outputDir: OUTPUT_DIR,
      nowDate: new Date(),
      isStartup: true,
      forceTransport: FORCE_TRANSPORT,
      mode: TRANSPORT_MODE,
    });
    if (transportRes.triggered && transportRes.runStatus !== 'skipped_locked') {
      pushUpdatesToRender();
    }
  });

  if (RUN_ONCE) {
    log('--once flag set; exiting after single cycle.');
    process.exit(0);
  }

  const keepAliveTimer = setInterval(async () => {
    if (isSyncing || stopRequested) return;
    const ok = await keepAlivePing();
    if (!ok && !isSyncing) {
      alertOperator(
        'E-Uparjan Session Expired',
        'Portal session expired during keep-alive. Please log in once in the Chrome window.'
      );
      await verifyOrPromptSession();
    }
  }, KEEP_ALIVE_MS);

  const fastSyncTimer = setInterval(() => {
    if (stopRequested) return;
    cycle += 1;
    enqueueSync(() => runFastAndOptionalSlotCycle(cycle, { includeSlot: !FAST_ONLY }));
  }, FAST_SYNC_MS);

  let transportCheckQueued = false;
  const transportCheckTimer = setInterval(() => {
    if (stopRequested || transportCheckQueued) return;
    transportCheckQueued = true;
    enqueueSync(async () => {
      try {
        const transportRes = await checkAndRunScheduledTransport({
          rootDir: ROOT_DIR,
          outputDir: OUTPUT_DIR,
          nowDate: new Date(),
          isStartup: false,
          forceTransport: false,
          mode: TRANSPORT_MODE,
        });
        if (
          transportRes.triggered &&
          transportRes.runStatus !== 'skipped_locked' &&
          transportRes.runStatus !== 'skipped_outside_schedule'
        ) {
          pushUpdatesToRender();
        }
      } finally {
        transportCheckQueued = false;
      }
    });
  }, TRANSPORT_CHECK_MS);

  const shutdown = () => {
    stopRequested = true;
    clearInterval(keepAliveTimer);
    clearInterval(fastSyncTimer);
    clearInterval(transportCheckTimer);
    log('Live Sync Daemon stopped cleanly.');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  if (cliFlags.help) {
    printUsage();
    process.exit(0);
  }
  main().catch((err) => {
    log(`Fatal daemon error: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  checkAndRunScheduledTransport,
  parseDaemonCliArgs,
  filterChangedOutputFiles,
};
