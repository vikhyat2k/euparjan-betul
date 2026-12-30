/**
 * Shared Playwright & URL Registry Core for E-Uparjan Scraper Suite (KMS 2026-27)
 * Single source of truth backed by scraper/url_registry.json.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

function getChromium() {
  return require('playwright').chromium;
}

const SCRAPER_DIR = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(SCRAPER_DIR, 'output');
const STATE_PATH = path.join(OUTPUT_DIR, 'state.json');
const REGISTRY_PATH = path.join(SCRAPER_DIR, 'url_registry.json');
const AUTH_REQUIRED_EXIT_CODE = 42;
const LINUX_LAUNCH_FLAGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
];

function isNonInteractive(env = process.env) {
  return ['1', 'true'].includes(String(env.EUPARJAN_NON_INTERACTIVE || '').toLowerCase());
}

function createAuthRequiredError(reason = 'session_required') {
  const err = new Error(`AUTH_REQUIRED: ${reason}`);
  err.code = 'AUTH_REQUIRED';
  err.exitCode = AUTH_REQUIRED_EXIT_CODE;
  return err;
}

function resolveLaunchOptions(options = {}, env = process.env, platform = process.platform, existsFn = fs.existsSync) {
  const launchOpts = { headless: false, ...options };
  let args = Array.isArray(options.args) ? [...options.args] : ['--start-maximized'];

  const envHeadless = String(env.HEADLESS ?? '').trim().toLowerCase();
  if (envHeadless === 'true' || envHeadless === '1') {
    launchOpts.headless = true;
  } else if (envHeadless === 'false' || envHeadless === '0') {
    launchOpts.headless = false;
  }

  const envChromePath = String(env.CHROME_PATH || '').trim();
  if (envChromePath && !launchOpts.executablePath) {
    if (!existsFn(envChromePath)) {
      throw new Error(`Configured CHROME_PATH does not exist: ${envChromePath}`);
    }
    launchOpts.executablePath = envChromePath;
  }

  if (platform !== 'win32' && (launchOpts.headless === true || Boolean(launchOpts.executablePath))) {
    if (launchOpts.headless === true) {
      args = args.filter((a) => a !== '--start-maximized');
    }
    args = [...new Set([...args, ...LINUX_LAUNCH_FLAGS])];
  }

  launchOpts.args = args;
  return launchOpts;
}

const BASE_URL = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/';

const DEFAULT_URLS = {
  LOGIN_URL: `${BASE_URL}DistrictLogin.aspx`,
  HOME_URL_PATTERN: 'District/frm_DistrictReportsPage_Khareedee.aspx',
  DASHBOARD_URL: `${BASE_URL}District/DistrictWelcomeReg.aspx`,
  MAIN_SLOT_URL: `${BASE_URL}District/Reports/frm_DateWise_SendingSMS_detailsslt.aspx`,
  VERIFY_URL: `${BASE_URL}District/Reports/frm_rpt_SloatbookingD.aspx`,
  DELETED_SLOTS_URL: `${BASE_URL}District/Reports/frm_rpt_SlotbookingD_delete.aspx`,
  DAILY_PURCHASE_URL: `${BASE_URL}District/Reports/frm_rpt_District_DailyPurchase.aspx`,
  PND_URL: `${BASE_URL}District/Reports/frm_rpt_Slot_pur_ntdn.aspx`,
  PROC_URL: `${BASE_URL}District/Reports/frm_rpt_Paddy_RecvTrns_accept_Dist.aspx`,
  READY_TO_TRANSPORT_URL: `${BASE_URL}District/Reports/frm_rpt_ready_to_transport_qtyd.aspx`,
  PENDING_TRANSPORT_7D_URL: `${BASE_URL}District/Reports/frm_rpt_qty_not_issue_frmr.aspx`,
  PENDING_TRANSPORT_PARTIAL_URL: `${BASE_URL}District/Reports/frm_rpt_qty_not_issue_frmr_partial.aspx`,
  PENDING_AC_NOTE_URL: `${BASE_URL}District/Reports/frm_rpt_AccetpencenoteNotGenr_7daysdis.aspx`,
  BARDANA_STATUS_URL: `${BASE_URL}District/Reports/frm_rpt_Bardaba_Prapti_socWise.aspx`,
  CENTER_TYPE_PROC_URL: `${BASE_URL}District/Reports/frm_rpt_CenterTypeWise_procurD.aspx`,
};

function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

function loadRegistry() {
  try {
    if (fs.existsSync(REGISTRY_PATH)) {
      return JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
    }
  } catch (err) {
    log(`Warning: Could not parse url_registry.json (${err.message}); using defaults.`);
  }
  return { summary: {}, urls: [] };
}

function loadUrls() {
  const reg = loadRegistry();
  const urls = { ...DEFAULT_URLS };
  if (Array.isArray(reg.urls)) {
    const findBySuffix = (suffix) => {
      const targetPath = `/PPMS2026/District/Reports${suffix}`;
      const exact = reg.urls.find((u) => u.url && u.url.endsWith(targetPath) && u.status !== 'broken_page_not_found');
      if (exact) return exact.url;
      const hit = reg.urls.find(
        (u) =>
          u.url &&
          u.url.endsWith(suffix) &&
          !u.url.includes('Soyabean_Reports') &&
          !u.url.includes('millet_Reports') &&
          !u.url.includes('CGrain') &&
          u.status !== 'broken_page_not_found'
      );
      return hit ? hit.url : null;
    };
    urls.LOGIN_URL = findBySuffix('/DistrictLogin.aspx') || urls.LOGIN_URL;
    urls.MAIN_SLOT_URL = findBySuffix('/frm_DateWise_SendingSMS_detailsslt.aspx') || urls.MAIN_SLOT_URL;
    urls.VERIFY_URL = findBySuffix('/frm_rpt_SloatbookingD.aspx') || urls.VERIFY_URL;
    urls.DELETED_SLOTS_URL = findBySuffix('/frm_rpt_SlotbookingD_delete.aspx') || urls.DELETED_SLOTS_URL;
    urls.DAILY_PURCHASE_URL = findBySuffix('/frm_rpt_District_DailyPurchase.aspx') || urls.DAILY_PURCHASE_URL;
    urls.READY_TO_TRANSPORT_URL = findBySuffix('/frm_rpt_ready_to_transport_qtyd.aspx') || urls.READY_TO_TRANSPORT_URL;
    urls.PENDING_TRANSPORT_7D_URL = findBySuffix('/frm_rpt_qty_not_issue_frmr.aspx') || urls.PENDING_TRANSPORT_7D_URL;
    urls.PENDING_TRANSPORT_PARTIAL_URL = findBySuffix('/frm_rpt_qty_not_issue_frmr_partial.aspx') || urls.PENDING_TRANSPORT_PARTIAL_URL;
    urls.PENDING_AC_NOTE_URL = findBySuffix('/frm_rpt_AccetpencenoteNotGenr_7daysdis.aspx') || urls.PENDING_AC_NOTE_URL;
    urls.BARDANA_STATUS_URL = findBySuffix('/frm_rpt_Bardaba_Prapti_socWise.aspx') || urls.BARDANA_STATUS_URL;
  }
  return urls;
}

async function inspectPortalPage(page) {
  const url = page.url();
  const title = await page.title().catch(() => '');
  const bodyText = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
  const isLoginRedirect = /DistrictLogin\.aspx|MainPage\.aspx|\/login(\.aspx)?(\?|$)/i.test(url);
  const isOffPortal = !/mpeuparjan\.mp\.gov\.in/i.test(url);
  const isNotFound = /Sorry,\s*Page not found/i.test(bodyText);
  const isServerError = /Please Try After sometime|Runtime Error|Server Error in/i.test(bodyText);
  return {
    url,
    title,
    isLoginRedirect,
    isOffPortal,
    isNotFound,
    isServerError,
    ok: !isLoginRedirect && !isOffPortal && !isNotFound && !isServerError,
    errorReason: isLoginRedirect
      ? 'redirected_to_login'
      : isOffPortal
        ? `redirected_off_portal (${url})`
        : isNotFound
          ? 'broken_page_not_found'
          : isServerError
            ? 'server_error'
            : null,
  };
}

async function navigateWithRetry(page, url, { retries = 2, timeout = 60000, settleMs = 2000 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      await page.goto(url, { timeout, waitUntil: 'networkidle' });
      if (settleMs > 0) await page.waitForTimeout(settleMs).catch(() => {});
      const status = await inspectPortalPage(page);
      return status;
    } catch (err) {
      lastError = err;
      log(`  Attempt ${attempt}/${retries + 1} failed for ${url}: ${err.message}`);
      if (attempt <= retries) {
        await page.waitForTimeout(1500 * attempt).catch(() => {});
      }
    }
  }
  return {
    url,
    title: '',
    isLoginRedirect: false,
    isNotFound: false,
    isServerError: false,
    ok: false,
    errorReason: lastError ? `timeout_or_nav_error: ${lastError.message}` : 'navigation_failed',
  };
}

async function promptEnter(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await new Promise((resolve) => rl.question(message, resolve));
  } finally {
    rl.close();
  }
}

function isTransientNavError(reason) {
  const txt = String(reason || '');
  return /timeout_or_nav_error|server_error|ERR_CONNECTION_RESET|ERR_CONNECTION_TIMED_OUT|ERR_CONNECTION_REFUSED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|Timeout \d+ms exceeded/i.test(txt);
}

/**
 * Ensures an authenticated Playwright browser context.
 * Reuses output/state.json if valid; otherwise opens LOGIN_URL for manual CAPTCHA login.
 */
async function ensureAuthenticatedSession(browser, urls = loadUrls()) {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  let context;
  let page;

  if (fs.existsSync(STATE_PATH)) {
    log('Checking saved session (output/state.json)...');
    context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true, storageState: STATE_PATH });
    page = await context.newPage();
    const check = await navigateWithRetry(page, urls.DASHBOARD_URL, { retries: 1, timeout: 30000, settleMs: 1500 });
    if (check.ok) {
      log('Saved session is active — skipping manual login.');
      return { context, page, reusedSession: true };
    }
    if (isTransientNavError(check.errorReason)) {
      await context.close().catch(() => {});
      const err = new Error(`Portal unreachable during session check (${check.errorReason})`);
      err.isTransientNetwork = true;
      throw err;
    }
    await context.close().catch(() => {});
    if (isNonInteractive()) {
      const reason = check.errorReason || 'session_expired';
      log(`[AUTH_REQUIRED] ${reason}`);
      throw createAuthRequiredError(reason);
    }
    log(`Saved session expired (${check.errorReason}). Prompting fresh login...`);
  }

  if (isNonInteractive()) {
    const reason = 'missing_state';
    log(`[AUTH_REQUIRED] ${reason}`);
    throw createAuthRequiredError(reason);
  }

  context = await browser.newContext({ viewport: null, ignoreHTTPSErrors: true });
  page = await context.newPage();
  try {
    await page.goto(urls.LOGIN_URL, { timeout: 60000, waitUntil: 'domcontentloaded' });
  } catch (navErr) {
    await context.close().catch(() => {});
    if (isTransientNavError(navErr?.message)) {
      navErr.isTransientNetwork = true;
    }
    throw navErr;
  }

  log('');
  log('========================================================');
  log('  ACTION REQUIRED: Please log in inside the Chrome window');
  log('  (Select District -> Enter Password & CAPTCHA -> Login)');
  log('========================================================');
  await promptEnter('   Press [ENTER] here after login is complete... ');

  const landed = await page
    .waitForURL(/District|Reports|Dashboard|frm_District/i, { timeout: 30000 })
    .then(() => true)
    .catch(() => false);

  if (!landed) {
    throw new Error(`Login validation failed. Current URL: ${page.url()}`);
  }

  await context.storageState({ path: STATE_PATH });
  log('Login session saved to output/state.json.');
  return { context, page, reusedSession: false };
}

/**
 * Clicks "View Report" if an SSRS ReportViewer parameter bar is present.
 */
async function tryClickViewReport(page) {
  const selectors = [
    'input[type="submit"][value*="View Report" i]',
    'input[type="submit"][value*="Show" i]',
    'input[id*="btnView" i]',
    'button:has-text("View Report")',
  ];
  for (const sel of selectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(3000).catch(() => {});
      return true;
    }
  }
  return false;
}

function nextButtonLocator(scope) {
  return scope
    .locator('input[title="Next Page"], a[title="Next Page"], [title="Next Page"] input, [title="Next Page"] a')
    .first();
}

async function isReportButtonDisabled(locator) {
  if (!(await locator.isVisible().catch(() => false))) return true;

  return locator
    .evaluate((el) => {
      const attr = (name) => el.getAttribute(name) || '';
      return Boolean(
        el.disabled ||
          attr('disabled') ||
          attr('aria-disabled').toLowerCase() === 'true' ||
          attr('src').includes('Disabled') ||
          attr('class').toLowerCase().includes('disabled') ||
          el.classList.contains('aspNetDisabled') ||
          el.style.color === 'gray'
      );
    })
    .catch(() => true);
}

/**
 * Waits until SSRS AsyncWait / WaitControl spinners finish across page & frames.
 */
async function waitForReportReady(page, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (page.isClosed()) return false;
    let busy = false;
    for (const scope of [page, ...page.frames()]) {
      const isBusy = await scope
        .evaluate(() => {
          const waits = document.querySelectorAll(
            '[id*="AsyncWait"], [id*="WaitControl"], [id*="ReportViewer"][id*="Wait"]'
          );
          for (const w of waits) {
            const st = window.getComputedStyle(w);
            if (st && st.display !== 'none' && st.visibility !== 'hidden' && w.offsetHeight > 0) {
              return true;
            }
          }
          const txt = document.body ? document.body.innerText : '';
          if (txt && txt.trim() === 'Loading...') return true;
          return false;
        })
        .catch(() => false);
      if (isBusy) {
        busy = true;
        break;
      }
    }
    if (!busy) {
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(250).catch(() => {});
      return true;
    }
    await page.waitForTimeout(300).catch(() => {});
  }
  return false;
}

/**
 * Reads SSRS ReportViewer CurrentPage and TotalPages from toolbar inputs/spans.
 */
async function getReportPageStatus(page) {
  for (const scope of [page, ...page.frames()]) {
    const status = await scope
      .evaluate(() => {
        const curInput = document.querySelector(
          'input[name*="CurrentPage"], input[id*="CurrentPage"], input[title="Current Page"]'
        );
        const totSpan = document.querySelector('span[id*="TotalPages"]');
        if (!curInput && !totSpan) return null;
        const cur = curInput ? parseInt(String(curInput.value || '').replace(/\D/g, ''), 10) : NaN;
        const tot = totSpan ? parseInt(String(totSpan.textContent || '').replace(/\D/g, ''), 10) : NaN;
        return {
          currentPage: Number.isNaN(cur) ? null : cur,
          totalPages: Number.isNaN(tot) ? null : tot,
        };
      })
      .catch(() => null);
    if (status && (status.currentPage !== null || status.totalPages !== null)) {
      return status;
    }
  }
  return { currentPage: null, totalPages: null };
}

/**
 * Advances SSRS ReportViewer to the next page and waits until rendering completes
 * and either CurrentPage increments or the data frame content stabilizes cleanly.
 */
async function advanceReportPage(page, frame, { timeoutMs = 25000 } = {}) {
  await waitForReportReady(page, 10000);
  const beforeStatus = await getReportPageStatus(page);
  if (
    beforeStatus.currentPage !== null &&
    beforeStatus.totalPages !== null &&
    beforeStatus.currentPage >= beforeStatus.totalPages
  ) {
    return { moved: false, reason: 'last_page', ...beforeStatus };
  }

  const oldHtml = await (frame ? frame.content() : page.content()).catch(() => '') || '';

  for (let clickTry = 1; clickTry <= 3; clickTry++) {
    let nextBtn = nextButtonLocator(page);
    if (await isReportButtonDisabled(nextBtn)) {
      if (frame) nextBtn = nextButtonLocator(frame);
    }

    if (await isReportButtonDisabled(nextBtn)) {
      // If ReportViewer says more pages remain, wait briefly for toolbar re-enable after postback
      if (
        beforeStatus.currentPage !== null &&
        beforeStatus.totalPages !== null &&
        beforeStatus.currentPage < beforeStatus.totalPages &&
        clickTry < 3
      ) {
        await page.waitForTimeout(1500).catch(() => {});
        continue;
      }
      return { moved: false, reason: 'button_disabled', ...beforeStatus };
    }

    await nextBtn.click().catch(() => {});

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await page.waitForTimeout(400).catch(() => {});
      await waitForReportReady(page, 10000);

      const afterStatus = await getReportPageStatus(page);
      if (
        beforeStatus.currentPage !== null &&
        afterStatus.currentPage !== null &&
        afterStatus.currentPage > beforeStatus.currentPage
      ) {
        // Wait briefly for DOM rows to finish settling
        await page.waitForTimeout(300).catch(() => {});
        return { moved: true, ...afterStatus };
      }

      const curHtml = await (frame ? frame.content() : page.content()).catch(() => '') || '';
      const hasNumericPageTracker = beforeStatus.currentPage !== null && afterStatus.currentPage !== null;
      if (!hasNumericPageTracker && curHtml && curHtml !== oldHtml && curHtml.length > 500 && !curHtml.includes('>Loading...<')) {
        await page.waitForTimeout(300).catch(() => {});
        return { moved: true, ...afterStatus };
      }
    }
  }

  const finalStatus = await getReportPageStatus(page);
  return { moved: false, reason: 'timeout', ...finalStatus };
}

/**
 * Extracts rows from an SSRS ReportViewer (including iframes) across pages.
 */
async function extractReportRows(page, label, maxPages = 50) {
  const allRows = [];
  let pageNum = 1;

  while (pageNum <= maxPages) {
    await waitForReportReady(page, 15000);
    const frames = page.frames();
    let bestFrame = null;
    let pageRows = [];

    for (const scope of [page, ...frames]) {
      const rows = await scope
        .evaluate(() => {
          const out = [];
          const tables = document.querySelectorAll('table');
          for (const tbl of tables) {
            const trs = tbl.querySelectorAll('tr');
            if (trs.length < 2) continue;
            for (const tr of trs) {
              if (tr.querySelector('table')) continue;
              const cells = Array.from(tr.querySelectorAll('td, th')).map((c) => c.innerText.replace(/\s+/g, ' ').trim());
              if (cells.length >= 2 && cells.some((c) => c.length > 0)) {
                out.push(cells);
              }
            }
          }
          return out;
        })
        .catch(() => []);
      if (rows.length > pageRows.length) {
        pageRows = rows;
        bestFrame = scope === page ? null : scope;
      }
    }

    if (pageRows.length > 0) {
      allRows.push(...pageRows);
    }

    const adv = await advanceReportPage(page, bestFrame);
    if (!adv.moved) break;
    pageNum++;
  }

  log(`  [${label}] Extracted ${allRows.length} raw table rows across ${pageNum} page(s).`);
  return allRows;
}

/**
 * Launches Playwright Chromium with automatic fallback to system Chrome
 * or any cached ms-playwright Chromium revision if the pinned build is missing.
 */
async function launchBrowser(options = {}, env = process.env) {
  const chromium = getChromium();
  const envChromePath = String(env.CHROME_PATH || '').trim();
  const explicitChromePath = Boolean(options.executablePath || envChromePath);
  const launchOpts = resolveLaunchOptions(options, env);
  try {
    return await chromium.launch(launchOpts);
  } catch (err) {
    if (explicitChromePath || !/Executable doesn't exist/i.test(err.message)) {
      throw err;
    }

    // Fallback 1: System Google Chrome
    try {
      log('Pinned Playwright Chromium missing; falling back to system Google Chrome...');
      return await chromium.launch({ ...launchOpts, channel: 'chrome' });
    } catch (_) {
      // Continue to cached ms-playwright fallback
    }

    // Fallback 2: Any cached chromium-* folder in %LOCALAPPDATA%\ms-playwright
    const cacheDir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
    if (fs.existsSync(cacheDir)) {
      const dirs = fs.readdirSync(cacheDir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
      for (const dir of dirs) {
        const exe = path.join(cacheDir, dir, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(exe)) {
          log(`Using cached Playwright Chromium (${dir})...`);
          return await chromium.launch({ ...launchOpts, executablePath: exe });
        }
      }
    }

    throw err;
  }
}

/**
 * Removes stale debug HTML files and non-canonical output files in scraper/output/
 * so only the latest canonical report files remain.
 */
function cleanupOldOutputs(extraKeep = []) {
  if (!fs.existsSync(OUTPUT_DIR)) return 0;
  const canonical = new Set([
    'state.json',
    'slot_raw.json',
    'slot_report.xlsx',
    'verification_counts.json',
    'slot_cross_verification.json',
    'url_scan_report.json',
    'pnd_live.json',
    'procurement_live.json',
    'scraper_metadata.json',
    'beg_analysis_raw.json',
    'beg_analysis_report.xlsx',
    'challan_analysis_raw.json',
    'kms_reports.json',
    'kms_reports_summary.xlsx',
    'society_transport_db.json',
    'society_transport_report.xlsx',
    'transport_scrape_state.json',
    'transport_sync_config.json',
    'transport_scrape.lock',
    'center_category_history.json',
    'slot_threshold_status.json',
    ...extraKeep,
  ]);
  let removed = 0;
  for (const name of fs.readdirSync(OUTPUT_DIR)) {
    if (!canonical.has(name)) {
      try {
        fs.unlinkSync(path.join(OUTPUT_DIR, name));
        removed++;
      } catch (_) {
        // Ignore locked files
      }
    }
  }
  if (removed > 0) {
    log(`Cleaned up ${removed} old/debug file(s) from scraper/output/.`);
  }
  return removed;
}

module.exports = {
  SCRAPER_DIR,
  OUTPUT_DIR,
  STATE_PATH,
  REGISTRY_PATH,
  DEFAULT_URLS,
  AUTH_REQUIRED_EXIT_CODE,
  isNonInteractive,
  isTransientNavError,
  createAuthRequiredError,
  resolveLaunchOptions,
  log,
  loadRegistry,
  loadUrls,
  inspectPortalPage,
  navigateWithRetry,
  ensureAuthenticatedSession,
  tryClickViewReport,
  nextButtonLocator,
  isReportButtonDisabled,
  waitForReportReady,
  getReportPageStatus,
  advanceReportPage,
  extractReportRows,
  launchBrowser,
  cleanupOldOutputs,
};
