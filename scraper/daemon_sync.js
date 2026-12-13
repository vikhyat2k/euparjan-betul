/**
 * ============================================================
 * E-Uparjan Continuous Live Sync Daemon (Single-Login Session)
 * ============================================================
 * - Logs in ONCE manually (District + Password + CAPTCHA) -> saves output/state.json
 * - Keeps the ASP.NET session alive via a lightweight ping every 6 minutes
 * - Runs fast reports (recon + kms_reports) every 60 minutes
 * - Runs full slot scrape (slot_scraper) on Cycle 1 and every 90 minutes
 * - Pushes updated scraper/output JSONs to Render (API + Git) automatically
 * - Detects session expiry (DistrictLogin.aspx) and prompts re-auth cleanly
 *
 * Usage:
 *   node daemon_sync.js               # Run continuous daemon
 *   node daemon_sync.js --once        # Run 1 full cycle and exit
 *   node daemon_sync.js --no-git-push # Skip git commit/push
 *   node daemon_sync.js --help        # Show options
 * ============================================================
 */

const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const {
  OUTPUT_DIR,
  STATE_PATH,
  loadUrls,
  log,
  launchBrowser,
  ensureAuthenticatedSession,
  inspectPortalPage,
} = require('./lib/portal_core');

const ROOT_DIR = path.resolve(__dirname, '..');
const KEEP_ALIVE_MS = 6 * 60 * 1000; // 6 minutes
const FAST_SYNC_MS = 60 * 60 * 1000; // 60 minutes
const SLOT_SYNC_MS = 90 * 60 * 1000; // 90 minutes

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
  console.log(`
E-Uparjan Continuous Live Sync Daemon

Options:
  --once          Run a single full sync cycle and exit
  --no-git-push   Do not auto-commit/push scraper/output to git
  --fast-only     Skip slot_scraper.js (run only recon + kms_reports)
  --help, -h      Show this help message
`);
  process.exit(0);
}

const RUN_ONCE = args.has('--once');
const NO_GIT_PUSH = args.has('--no-git-push');
const FAST_ONLY = args.has('--fast-only');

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

function runNodeScript(scriptName, timeoutMs = 20 * 60 * 1000) {
  return new Promise((resolve) => {
    log(`>>> Running ${scriptName}...`);
    const child = spawn('node', [path.join(__dirname, scriptName)], {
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

async function verifyOrPromptSession() {
  const urls = loadUrls();
  const browser = await launchBrowser({ headless: false });
  try {
    const { context, page, reusedSession } = await ensureAuthenticatedSession(browser, urls);
    await context.storageState({ path: STATE_PATH });
    await context.close().catch(() => {});
    return { ok: true, reusedSession, url: page?.url?.() || urls.DASHBOARD_URL };
  } catch (err) {
    log(`Session check/login failed: ${err.message}`);
    return { ok: false, error: err.message };
  } finally {
    await browser.close().catch(() => {});
  }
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
    const statusOut = execSync('git status --porcelain scraper/output', {
      cwd: ROOT_DIR,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.includes('state.json'));

    if (statusOut.length === 0) {
      log('No changes in scraper/output JSONs — skipping git push.');
      return;
    }

    execSync('git add scraper/output/*.json', { cwd: ROOT_DIR, stdio: 'inherit' });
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
    execSync('git push origin main', { cwd: ROOT_DIR, stdio: 'inherit' });
    log('Pushed updated scraper/output to origin/main (Render auto-deploy triggered).');
  } catch (err) {
    log(`Git auto-push note: ${err.message}`);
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

    await runNodeScript('kms_reports_scraper.js');
    await runNodeScript('society_transport_scraper.js');
    await runNodeScript('recon_scraper.js');

    if (includeSlot && !FAST_ONLY) {
      await runNodeScript('slot_scraper.js');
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

async function main() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  log('============================================================');
  log('  E-UPARJAN CONTINUOUS LIVE SYNC DAEMON');
  log('  Keep-Alive: 6 min | Fast Reports: 60 min | Slots: 90 min');
  log('============================================================');

  const initialAuth = await verifyOrPromptSession();
  if (!initialAuth.ok) {
    process.exit(1);
  }

  let cycle = 1;
  let slotCycle = 1;
  await enqueueSync(() => runFastAndOptionalSlotCycle(cycle, { includeSlot: !FAST_ONLY }));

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
    enqueueSync(() => runFastAndOptionalSlotCycle(cycle, { includeSlot: false }));
  }, FAST_SYNC_MS);

  const slotSyncTimer = setInterval(() => {
    if (stopRequested || FAST_ONLY) return;
    slotCycle += 1;
    enqueueSync(() => runSlotOnlyCycle(slotCycle));
  }, SLOT_SYNC_MS);

  const shutdown = () => {
    stopRequested = true;
    clearInterval(keepAliveTimer);
    clearInterval(fastSyncTimer);
    clearInterval(slotSyncTimer);
    log('Live Sync Daemon stopped cleanly.');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  log(`Fatal daemon error: ${err.message}`);
  process.exit(1);
});
