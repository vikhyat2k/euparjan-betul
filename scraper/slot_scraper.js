/**
 * ============================================================
 * E-Uparjan Slot Booking Scraper — Betul District
 * ============================================================
 * Usage:
 *   1. cd scraper && npm install
 *   2. node slot_scraper.js
 *   3. A Chrome browser window will open — log in manually.
 *   4. Once logged in, the scraper takes over automatically.
 *   5. Results saved to: scraper/output/slot_raw.json
 *                        scraper/output/slot_report.xlsx
 * ============================================================
 */

const { chromium } = require('playwright');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

// ── Constants (from url_registry.json via portal_core) ──────
const {
  loadUrls,
  launchBrowser,
  cleanupOldOutputs,
  ensureAuthenticatedSession,
  nextButtonLocator,
  isReportButtonDisabled,
  waitForReportReady,
  getReportPageStatus,
  advanceReportPage,
  isNonInteractive,
  AUTH_REQUIRED_EXIT_CODE,
} = require('./lib/portal_core');
const {
  MIN_SLOT_INCREASE,
  getBaselineSlotCount,
  sumPortalSlotCounts,
  evaluateSlotScrapeDecision,
  formatSlotThresholdLog,
} = require('./lib/slot_threshold');
const PORTAL_URLS = loadUrls();
const LOGIN_URL = PORTAL_URLS.LOGIN_URL;
const HOME_URL_PATTERN = PORTAL_URLS.HOME_URL_PATTERN;
const MAIN_SLOT_URL = PORTAL_URLS.MAIN_SLOT_URL;
const VERIFY_URL = PORTAL_URLS.VERIFY_URL;
const OUTPUT_DIR = path.join(__dirname, 'output');
const MAX_WAIT_LOGIN_MS = 1 * 60 * 1000; // 1 minute for manual login
const NAV_TIMEOUT = 60000;
const TABLE_TIMEOUT = 30000;
const MAX_EMPTY_RETRY_PASSES = 2;

// ── Runtime Flags ─────────────────────────────────────────────
// Set environment variable SLOW_MODE=1 to activate slow mode on sluggish portal days.
// Example: SLOW_MODE=1 node slot_scraper.js
const SLOW_MODE = process.env.SLOW_MODE === '1';
const FORCE_SLOT_SCRAPE =
  process.argv.includes('--force') ||
  process.argv.includes('--force-slots') ||
  process.env.FORCE_SLOT_SCRAPE === '1';

// ── Helpers ──────────────────────────────────────────────────

/**
 * Deletes diagnostic/debug files from previous runs to keep output clean.
 */
function cleanupDebugFiles() {
  if (!fs.existsSync(OUTPUT_DIR)) return;

  const files = fs.readdirSync(OUTPUT_DIR);
  const debugPatterns = [
    /^detail_frame_missing_.*\.json$/,
    /^frames_dump\.json$/,
    /^found_frame\.html$/,
    /^verify_frame_.*\.html$/,
    /^debug_.*\.html$/,
    /^debug_screenshot\.png$/
  ];

  let deletedCount = 0;
  files.forEach(file => {
    if (debugPatterns.some(pattern => pattern.test(file))) {
      try {
        fs.unlinkSync(path.join(OUTPUT_DIR, file));
        deletedCount++;
      } catch (err) {
        // Silently ignore errors (e.g. file locked)
      }
    }
  });

  if (deletedCount > 0) {
    log(`Cleaned up ${deletedCount} diagnostic files from previous runs.`);
  }
}


/**
 * Calculates working days elapsed between two dates.
 * Working days = Mon–Fri (Sat, Sun & 25th Dec excluded).
 * @param {Date} fromDate
 * @param {Date} toDate
 * @returns {number} count of working days
 */
function workingDaysElapsed(fromDate, toDate = new Date()) {
  let count = 0;
  const current = new Date(fromDate);
  current.setHours(0, 0, 0, 0);
  const end = new Date(toDate);
  end.setHours(0, 0, 0, 0);
  while (current < end) {
    const dow = current.getDay(); // 0=Sun, 6=Sat
    const isDec25 = current.getMonth() === 11 && current.getDate() === 25;
    if (dow !== 0 && dow !== 6 && !isDec25) count++;
    current.setDate(current.getDate() + 1);
  }
  return count;
}

/**
 * Parses dates from portal format: D/M/YYYY or DD/MM/YYYY
 */
function parsePortalDate(str) {
  if (!str || !str.trim()) return null;
  const match = str.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match;
  return new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
}

function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

function normalizeText(value) {
  return (value || '')
    .normalize('NFC')      // Canonical Unicode form — prevents NFC vs NFD mismatches in Devanagari
    .replace(/\s+/g, ' ')
    .trim();
}

function hasPcId(html) {
  // Match exactly 8 digits starting with 5 (valid PC ID)
  return /(?:^|[^\d])(5\d{7})(?:[^\d]|$)/.test(html || '');
}

function looksLikeDetailFrame(html, pcId = '') {
  const text = normalizeText(html);
  const hasFarmerIds = /(?:^|[^\d])(\d{12})(?:[^\d]|$)/.test(text);
  const hasDetailHeaders =
    text.includes('किसान') ||
    text.includes('स्लॉट') ||
    text.includes('Sloat') ||
    text.includes('Farmer') ||
    text.toLowerCase().includes('upaj');

  const hasCentreHeader =
    text.includes('उपार्जन केंद्र') ||
    Boolean(pcId && (text.includes(`(${pcId})`) || text.includes(pcId)));

  return hasFarmerIds || (hasDetailHeaders && hasCentreHeader);
}

async function findFrame(page, predicate, attempts = 15, delayMs = 1000) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '') || '';
      if (predicate(html, frame)) return frame;
    }
    await page.waitForTimeout(delayMs);
  }
  return null;
}

/**
 * Tries to find and click a "View Report" button if the report didn't load automatically.
 */
async function tryClickViewReport(pageOrFrame) {
  const btn = pageOrFrame.locator('input[value*="View Report"], input[value*="देखें"], button:has-text("View Report")').first();
  if (await btn.isVisible().catch(() => false)) {
    log('    Found a "View Report" button. Clicking to load data...');
    await btn.click().catch(() => { });
    return true;
  }
  return false;
}

async function findMainDataFrame(page, attempts = 60) {
  // Phase A: Strict match
  for (let attempt = 0; attempt < attempts; attempt++) {
    let matchingFrames = [];
    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '') || '';
      const isNavToolbarFrame =
        html.includes('Icons.PrevPage.gif') ||
        html.includes('Icons.PrevPage.png') ||
        html.includes('Icons.PrevPage.svg') ||
        (html.includes('ReportViewer') && html.length < 3000);
      if (hasPcId(html) && html.length > 5000 && !isNavToolbarFrame) {
        matchingFrames.push({ frame, htmlLength: html.length });
      }
    }
    if (matchingFrames.length > 0) {
      matchingFrames.sort((a, b) => b.htmlLength - a.htmlLength);
      return matchingFrames[0].frame;
    }
    await page.waitForTimeout(500);
  }

  // Phase B: Try clicking view report and find using hasPcId only
  log('    No frame found matching strict criteria. Retrying with view report click...');
  await tryClickViewReport(page);

  for (let attempt = 0; attempt < 10; attempt++) {
    let matchingFrames = [];
    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '') || '';
      const isNavToolbarFrameB =
        html.includes('Icons.PrevPage.gif') ||
        html.includes('Icons.PrevPage.png') ||
        html.includes('Icons.PrevPage.svg') ||
        (html.includes('ReportViewer') && html.length < 3000);
      if (hasPcId(html) && !isNavToolbarFrameB) {
        matchingFrames.push({ frame, htmlLength: html.length });
      }
    }
    if (matchingFrames.length > 0) {
      matchingFrames.sort((a, b) => b.htmlLength - a.htmlLength);
      return matchingFrames[0].frame;
    }
    await page.waitForTimeout(500);
  }

  // Phase C: Fallback to the largest frame that has ANY content (just to be safe)
  let allFrames = [];
  for (const frame of page.frames()) {
    const html = await frame.content().catch(() => '') || '';
    const isNavToolbarFrameC =
      html.includes('Icons.PrevPage.gif') ||
      html.includes('Icons.PrevPage.png') ||
      html.includes('Icons.PrevPage.svg');
    if (html.length > 500 && !isNavToolbarFrameC && html.includes('<table') && html.includes('<td')) {
      allFrames.push({ frame, htmlLength: html.length });
    }
  }
  if (allFrames.length > 0) {
    allFrames.sort((a, b) => b.htmlLength - a.htmlLength);
    log(`    Fallback: Selected largest frame with length ${allFrames[0].htmlLength}`);
    return allFrames[0].frame;
  }

  return null;
}

async function findDetailFrame(page, pcId, attempts = 60) {
  // Phase A: Strict match
  for (let attempt = 0; attempt < attempts; attempt++) {
    let matchingFrames = [];
    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '') || '';
      if (html.includes('Select a format')) continue;
      if (looksLikeDetailFrame(html, pcId) && (html.includes('Icons.PrevPage.gif') || html.includes('ReportViewer') || html.includes('स्लॉट'))) {
        matchingFrames.push({ frame, htmlLength: html.length });
      }
    }
    if (matchingFrames.length > 0) {
      matchingFrames.sort((a, b) => b.htmlLength - a.htmlLength);
      return matchingFrames[0].frame;
    }
    await page.waitForTimeout(500);
  }

  // Phase B: Any frame containing the PC ID
  for (let attempt = 0; attempt < 20; attempt++) {
    let matchingFrames = [];
    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '') || '';
      if (html.includes(pcId) && (html.includes('Icons.PrevPage.gif') || html.includes('ReportViewer') || html.includes('स्लॉट'))) {
        matchingFrames.push({ frame, htmlLength: html.length });
      }
    }
    if (matchingFrames.length > 0) {
      matchingFrames.sort((a, b) => b.htmlLength - a.htmlLength);
      return matchingFrames[0].frame;
    }
    await page.waitForTimeout(500);
  }

  // Phase C: Fallback to the largest frame that has ANY content (just to be safe)
  let allFrames = [];
  for (const frame of page.frames()) {
    const html = await frame.content().catch(() => '') || '';
    const isNavFrameDetailC =
      html.includes('Icons.PrevPage.gif') ||
      html.includes('Icons.PrevPage.png') ||
      html.includes('Icons.PrevPage.svg');
    if (html.length > 500 && !isNavFrameDetailC && html.includes('<table') && html.includes('<td')) {
      allFrames.push({ frame, htmlLength: html.length });
    }
  }
  if (allFrames.length > 0) {
    allFrames.sort((a, b) => b.htmlLength - a.htmlLength);
    log(`    Fallback Detail: Selected largest frame with length ${allFrames[0].htmlLength}`);
    return allFrames[0].frame;
  }

  return null;
}

function backButtonLocator(page) {
  return page
    .locator('input[title="Go back to the parent report"], a[title="Go back to the parent report"], [title="Go back to the parent report"] input, [title="Go back to the parent report"] a')
    .first();
}

function mergeSlotLists(existingSlots = [], incomingSlots = []) {
  const merged = new Map();
  const addAll = (list) => {
    for (const s of list || []) {
      if (!s || !s.farmer_id) continue;
      const fid = String(s.farmer_id).replace(/\D/g, '').replace(/^0+/, '');
      if (fid.length < 8 || fid.length > 15 || /^2331/.test(fid)) continue;
      if (!s.booking_date || !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(s.booking_date).trim())) continue;
      const key = `${fid}|${String(s.booking_date).trim()}`;
      if (!merged.has(key)) {
        merged.set(key, { ...s, farmer_id: fid, booking_date: String(s.booking_date).trim() });
      } else {
        const prev = merged.get(key);
        if ((s.upaj_qtl || 0) > 0 && !(prev.upaj_qtl > 0)) {
          merged.set(key, { ...s, farmer_id: fid, booking_date: String(s.booking_date).trim() });
        }
      }
    }
  };
  addAll(existingSlots);
  addAll(incomingSlots);
  return Array.from(merged.values());
}

async function waitForFrameChange(frame, previousHtml, page, attempts = 30, checkDataKeywords = false) {
  await waitForReportReady(page, 12000);
  for (let i = 0; i < attempts; i++) {
    await page.waitForTimeout(450);
    const html = await frame.content().catch(() => '') || '';

    if (html && html !== previousHtml) {
      if (checkDataKeywords) {
        const isBlank = html.length < 500;
        const isLoading = html.includes('Loading...');
        const hasData = html.includes('किसान') || html.includes('स्लॉट') || html.includes('Sloat') || html.includes('Farmer') || html.includes('PC ID') || html.includes('ReportViewer') ||
          html.includes('स्लॉट बुकिंग दिनांक') || html.includes('ग्राम') || html.includes('किसान कोड') || html.includes('किसान का नाम') || html.includes('पिता /पति का नाम') || html.includes('मोबाइल नंबर') || html.toLowerCase().includes('upaj');
        if (!isBlank && !isLoading && hasData) return true;
      } else if (!html.includes('>Loading...<')) {
        return true;
      }
    }
  }
  return false;
}

async function clickReportNext(page, frame) {
  const res = await advanceReportPage(page, frame, { timeoutMs: 25000 });
  return res.moved;
}

async function findCenterLinkInFrame(frame, pcId) {
  let direct = await frame.$(`a:has-text("${pcId}")`).catch(() => null);
  if (direct) return direct;

  const rows = await frame.$$('table tr').catch(() => []);
  for (const row of rows) {
    if (await row.$('table').catch(() => null)) continue;
    const text = await row.textContent().catch(() => '') || '';
    if (!text.includes(pcId)) continue;

    const links = await row.$$('a').catch(() => []);
    if (links.length > 0) return links[0];
  }

  return null;
}

// ── Main Scraper ─────────────────────────────────────────────

async function scrape() {
  // Ensure output directory exists
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Clear previous debug logs
  cleanupDebugFiles();

  if (SLOW_MODE) {
    log('');
    log('========================================================');
    log('  SLOW MODE IS ACTIVE (SLOW_MODE=1 detected).');
    log('  Extra delays will be applied after each navigation.');
    log('  Use this mode when the portal is responding slowly.');
    log('========================================================');
    log('');
  }
  // Set terminal title and bring to focus so user can easily see prompts
  try {
    process.stdout.write('\x1b]2;E-Uparjan Scraper\x1b\\');
  } catch (_) { }

  log('Launching browser (optimized)...');
  const browser = await launchBrowser({
    headless: false,
    args: [
      '--window-size=1200,800',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ],
  });

  if (process.platform === 'win32') {
    try {
      const { execSync } = require('child_process');
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'E-Uparjan Scraper\')"').catch(() => { });
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'cmd.exe\')"').catch(() => { });
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'Command Prompt\')"').catch(() => { });
    } catch (_) { }
  }

  const { context, page } = await ensureAuthenticatedSession(browser, PORTAL_URLS);

  log('Session ready! Navigating to Slot Reports...');



  // ── Step 2: Navigate to Slot Reports ──────────────────────
  log('Navigating to Slot Reports...');

  // ── Step 2: Navigate to Slot Reports ──────────────────────
  log('Navigating to Slot Reports...');
  log('   (Please ensure you have clicked the Slot Reports submenu in the browser)');

  // Try to find the specific slot report link
  try {
    const targetLink = page.locator('text="दिनांकवार स्लॉट बुकिंग की जानकारी"').first();
    const isVisible = await targetLink.isVisible().catch(() => false);
    if (isVisible) {
      await targetLink.click();
      await page.waitForTimeout(3000);
    } else {
      throw new Error('Link not visible');
    }
  } catch {
    log('   Could not find/click menu link. Navigating directly to report URL...');
    await page.goto(MAIN_SLOT_URL, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
    // Wait for an iframe or table to appear — more reliable than a fixed 3s sleep
    await page.waitForSelector('iframe, table', { timeout: TABLE_TIMEOUT }).catch(() => {
      log('   WARNING: No iframe or table detected after navigation. Will proceed anyway.');
    });
  }

  // Ensure we are in a state to see the report
  await tryClickViewReport(page);

  // ── Step 3: Collect all 64 Centre Links ───────────────────
  log('Collecting centre list from main table...');

  const allCentres = [];

  // Iterate through pages of the main list (usually 2 pages)
  let mainPageNum = 1;
  while (true) {
    log(`  Reading main list page ${mainPageNum}...`);
    const countBeforePage = allCentres.length;

    let targetFrame = null;
    let rows = [];

    targetFrame = await findMainDataFrame(page);
    if (targetFrame) {
      const domHtml = await targetFrame.content().catch(() => '') || '';
      rows = await targetFrame.$$('table tr').catch(() => []);

      const hasTotal = domHtml.includes('Total') || domHtml.includes('योग');
      if (hasTotal) {
        log('    Detected Total row in frame. This might be the last page.');
      }

      fs.writeFileSync(path.join(OUTPUT_DIR, 'found_frame.html'), domHtml);
    }

    if (!targetFrame || rows.length === 0) {
      log('    ERROR: Could not find any frame containing data (8-digit PC ID).');
      log('    [DEBUG] Dumping all frames to output/frames_dump.json ...');
      const dump = [];
      for (const f of page.frames()) {
        const html = await f.content().catch(() => 'Error reading HTML');
        dump.push({ url: f.url(), htmlLength: html.length, html });
      }
      fs.writeFileSync(path.join(OUTPUT_DIR, 'frames_dump.json'), JSON.stringify(dump, null, 2));
      break;
    }

    log(`    Found data frame! Rows in view: ${rows.length}`);

    // Detect "Tol" column index from table header row on DateWise_SendingSMS_detailsslt.aspx
    let tolColIdx = -1;
    for (const row of rows) {
      const ths = await row.$$('th, td').catch(() => []);
      if (ths.length < 3) continue;
      const texts = [];
      for (const cell of ths) {
        texts.push((await cell.textContent().catch(() => '') || '').trim());
      }
      const idx = texts.findIndex((t) => /^tol$/i.test(t) || /\btol\b/i.test(t));
      if (idx !== -1) {
        tolColIdx = idx;
        log(`    Detected "Tol" column at index ${tolColIdx}.`);
        break;
      }
    }


    for (const row of rows) {
      const cells = await row.$$('td').catch(() => []);
      if (cells.length < 2) continue;

      const cellTexts = [];
      for (const cell of cells) {
        const t = (await cell.textContent().catch(() => '') || '').trim();
        cellTexts.push(t);
      }
      const rowText = cellTexts.join(' ');

      const isExcluded = rowText.toLowerCase().includes('total') ||
        rowText.toLowerCase().includes('page') ||
        rowText.toLowerCase().includes('कुल') ||
        rowText.includes('पृष्ठ') ||
        rowText.includes('ReportViewer') ||
        rowText.includes('PC ID') ||
        rowText.includes('Center Name') ||
        rowText.includes('Centre Name') ||
        rowText.length > 500;
      if (isExcluded) continue;

      const hasNestedTable = await row.$('table').catch(() => null);
      if (hasNestedTable) continue;

      let pcId = '';
      let centerName = '';
      let linkEl = null;

      const links = await row.$$('a').catch(() => []);

      // Extract all exactly 8-digit numbers in the row text that start with '5'
      const matches = [...rowText.matchAll(/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/g)].map(m => m[1]);
      if (matches.length > 0 && links.length > 0) {
        pcId = matches[0];
        linkEl = links[0];
      }

      if (pcId && linkEl) {
        // Find best center candidate text
        let nameCandidate = '';
        for (const cell of cells) {
          const t = (await cell.textContent().catch(() => '') || '').trim();
          if (t && t !== pcId && !/^\d+$/.test(t) && t.length > 3 && !t.includes('पिछले पृष्ठ') && !t.includes('अगले पृष्ठ')) {
            nameCandidate = t;
            break;
          }
        }
        centerName = nameCandidate || `Centre_${pcId}`;

        const href = await linkEl.getAttribute('href');
        let expectedCount = null;
        if (tolColIdx !== -1 && cells[tolColIdx]) {
          const tolText = (await cells[tolColIdx].textContent().catch(() => '') || '').trim().replace(/,/g, '');
          if (/^\d+$/.test(tolText)) {
            expectedCount = parseInt(tolText, 10);
          }
        }
        if (expectedCount === null) {
          for (let i = cells.length - 1; i >= 0; i--) {
            const text = (await cells[i].textContent().catch(() => '') || '').trim().replace(/,/g, '');
            if (/^\d+$/.test(text)) {
              expectedCount = parseInt(text, 10);
              break;
            }
          }
        }

        if (allCentres.some(c => c.pc_id === pcId)) {
          log(`    [!] Skipping duplicate PC ID: ${pcId}`);
          continue;
        }

        allCentres.push({
          pc_id: pcId,
          center_name: centerName,
          href,
          expected_count: expectedCount ?? 0,
          tol_count: expectedCount,
        });
        log(`    [+] Found Center: ${pcId} - ${centerName.substring(0, 40)} (Tol: ${expectedCount ?? 'MISSING'})`);
      }
    }

    const countAfterPage = allCentres.length;
    log(`    Found ${countAfterPage - countBeforePage} centers on page ${mainPageNum}.`);

    // Force debug dump if nothing was found on page 1
    if (allCentres.length === 0 && mainPageNum === 1 && rows.length > 5) {
      log(`    [DEBUG] Failed to find centres. Dumping HTML of row 5 for inspection:`);
      const html = await rows[5].innerHTML();
      log(`    ${html.substring(0, 300)}...`);
    }

    log(`    Current backlog: ${allCentres.length} centres.`);

    // Try to go to next page (toolbar is in the main page, not the iframe)
    const nextBtn = nextButtonLocator(page);
    const isVisible = await nextBtn.isVisible().catch(() => false);

    // In MS Report Viewer, the Next button stays visible but turns into a disabled image
    // We check the src to see if it's disabled
    let isDisabled = false;
    if (isVisible) isDisabled = await isReportButtonDisabled(nextBtn);

    if (isVisible && !isDisabled) {
      log('    Clicking Next Page...');
      const reloaded = await clickReportNext(page, targetFrame);
      if (!reloaded) {
        log('    WARNING: Next Page click did not change the report frame.');
        break;
      }

      mainPageNum++;
      if (mainPageNum > 100) break;
    } else {
      break;
    }
  }

  // Remove duplicate PC IDs — keep the entry with the highest expected_count
  // (same PC ID can appear twice if the report was updated between page 1 and page 2 load)
  const seenMap = new Map();
  allCentres.forEach(c => {
    const normId = String(c.pc_id).replace(/\D/g, '');
    c.pc_id = normId;
    if (!seenMap.has(normId)) {
      seenMap.set(normId, c);
    } else {
      const existing = seenMap.get(normId);
      if ((c.expected_count || 0) > (existing.expected_count || 0)) {
        log(`    Deduplicating: ${c.pc_id} — replacing with higher expected_count (${c.expected_count} > ${existing.expected_count}).`);
        seenMap.set(normId, c);
      } else {
        log(`    Deduplicating: ${c.pc_id} (${c.center_name.substring(0, 50)}) — keeping first occurrence.`);
      }
    }
  });
  const uniqueCentres = [...seenMap.values()];

  log(``);
  log(`========================================================`);
  log(`  COLLECTION SUMMARY`);
  log(`  Total centers found (raw): ${allCentres.length}`);
  log(`  Unique centers found     : ${uniqueCentres.length}`);
  log(`========================================================`);
  log(``);

  if (uniqueCentres.length === 0) {
    log('FATAL ERROR: No centers found in main table. Extraction cannot proceed.');
    await browser.close();
    process.exit(1);
  }

  // ── Step 3.5: Conditional Execution Rule (Skip if slot increase < 50) ──
  const rawJsonPath = path.join(OUTPUT_DIR, 'slot_raw.json');
  const partialJsonPath = path.join(OUTPUT_DIR, 'slot_raw.partial.json');
  const baseline = getBaselineSlotCount(rawJsonPath);
  const preliminaryCounts = sumPortalSlotCounts(uniqueCentres, null);

  let preVerifyCounts = null;
  if (
    !FORCE_SLOT_SCRAPE &&
    baseline.valid &&
    preliminaryCounts.smsTotal - baseline.totalSlots < MIN_SLOT_INCREASE
  ) {
    log('Checking SloatbookingD verification counts for exact portal slot total...');
    try {
      await page.goto(VERIFY_URL, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
      await page.waitForSelector('iframe, table', { timeout: TABLE_TIMEOUT }).catch(() => {});
      if (!/login|signin|Login|SignIn/i.test(page.url())) {
        const preVerify = await scrapeVerificationCounts(page);
        if (preVerify && preVerify.counts && preVerify.counts.size > 0) {
          preVerifyCounts = preVerify.counts;
        }
      }
    } catch (err) {
      log(`  [Slot Threshold] Pre-check on VERIFY_URL failed (${err.message}); falling back to SendingSMS summary count.`);
    }
  }

  const portalTotals = sumPortalSlotCounts(uniqueCentres, preVerifyCounts);
  const thresholdDecision = evaluateSlotScrapeDecision({
    currentSlots: portalTotals.currentSlots,
    baselineSlots: baseline.totalSlots,
    hasBaseline: baseline.valid,
    minIncrease: MIN_SLOT_INCREASE,
    force: FORCE_SLOT_SCRAPE,
  });

  log(formatSlotThresholdLog(thresholdDecision));
  log(
    `[Slot Threshold] Breakdown — SendingSMS: ${portalTotals.smsTotal}, SloatbookingD: ${portalTotals.verifyTotal || 'N/A'}, Baseline Centers: ${baseline.centerCount}`
  );

  try {
    fs.writeFileSync(
      path.join(OUTPUT_DIR, 'slot_threshold_status.json'),
      JSON.stringify(
        {
          checkedAt: new Date().toISOString(),
          ...thresholdDecision,
          smsTotal: portalTotals.smsTotal,
          verifyTotal: portalTotals.verifyTotal,
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (_) {
    // Non-fatal status write
  }

  if (!thresholdDecision.shouldScrape) {
    log(
      `[Slot Threshold] Skipping fresh slot scrape: increase (${thresholdDecision.delta}) is below ${thresholdDecision.minIncrease} slots. Preserving existing slot_raw.json.`
    );
    await browser.close();
    return;
  }

  // ── Step 4: Scrape each Centre's Detail Page (write to partial file until verified) ──
  const prevSlotsByPc = new Map();
  if (fs.existsSync(rawJsonPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(rawJsonPath, 'utf8'));
      if (Array.isArray(prev)) {
        prev.forEach((c) => {
          if (c?.pc_id && Array.isArray(c.slots) && c.slots.length > 0) {
            prevSlotsByPc.set(String(c.pc_id).trim(), c.slots);
          }
        });
      }
    } catch (_) {
      // Ignore corrupt previous slot_raw.json
    }
  }

  let allRawData = [];

  // Start with fresh data array for every run (incremental checkpoint goes to partial file)
  log('Starting fresh scrape of all centres...');

  for (let i = 0; i < uniqueCentres.length; i++) {
    const centre = uniqueCentres[i];

    log(`[${i + 1}/${uniqueCentres.length}] Scraping: ${centre.center_name.substring(0, 50)} (PC: ${centre.pc_id})`);

    // First centre in a session starts fresh, others use 'Back' button for performance
    const isFresh = (i === 0);
    const result = await scrapeCentreDetail(page, centre, 2, isFresh, SLOW_MODE);
    log(`    ✓ Scraped ${result.slots.length} records.`);

    const cleanSlots = mergeSlotLists([], result.slots);
    const entry = {
      pc_id: centre.pc_id,
      center_name: centre.center_name,
      expected_count: centre.expected_count || 0,
      slots: cleanSlots,
      _success: result.success,
      scraped_at: new Date().toLocaleString('en-IN', { hour12: false })
    };

    allRawData.push(entry);

    // Checkpoint to partial file so an aborted/expired run never corrupts canonical slot_raw.json
    fs.writeFileSync(partialJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');

    await page.waitForTimeout(800);
  }

  // ── Step 5: Retry only failed/empty centres (SendingSMS drilldown omits unsent-SMS rows which Step 6 recovers from SloatbookingD) ──
  let retryCentres = allRawData.filter(c => {
    const actual = (c.slots || []).length;
    return !c._success || actual === 0;
  });

  if (retryCentres.length > 0) {
    log('');
    log('========================================================');
    log(`  WARNING: ${retryCentres.length} failed/empty centres need re-scraping!`);
    retryCentres.forEach(c => {
      const expected = c.expected_count || 0;
      const actual = (c.slots || []).length;
      log(`   - ${c.pc_id} : ${c.center_name} (Expected: ${expected}, Scraped: ${actual})`);
    });
    log('  Initiating up to 2 recovery passes for failed centres...');
    log('========================================================');

    let passCount = 1;
    while (retryCentres.length > 0 && passCount <= 2) {
      log(`\n--- Retry Pass ${passCount} of 2 for ${retryCentres.length} failed centres... ---`);
      for (const targetData of retryCentres) {
        log(`>> Retrying: ${targetData.center_name} (PC: ${targetData.pc_id})`);
        const retryRes = await scrapeCentreDetail(page, { pc_id: targetData.pc_id, center_name: targetData.center_name }, 2, true, SLOW_MODE);
        const merged = mergeSlotLists(targetData.slots, retryRes.slots);
        if (merged.length >= (targetData.slots || []).length) {
          targetData.slots = merged;
        }
        targetData._success = Boolean(targetData._success || retryRes.success);
        fs.writeFileSync(partialJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');
      }

      retryCentres = allRawData.filter(c => {
        const actual = (c.slots || []).length;
        return !c._success || actual === 0;
      });

      if (retryCentres.length > 0) {
        log(`\nWARNING: ${retryCentres.length} centres still failed after Pass ${passCount}.`);
        if (passCount >= 2) break;
        await page.waitForTimeout(5000);
        passCount++;
      } else {
        log(`\nAll failed/empty centres recovered!`);
      }
    }
  }

  // ── Step 6: Verification Cross-Check + Targeted Re-Scrape ──
  log('');
  log('============================================================');
  log('  STEP 6: Cross-checking slot counts against verification report...');
  log('============================================================');

  log('Navigating to verification report...');
  await page.goto(VERIFY_URL, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
  // Wait for an iframe or table — confirms the report shell has loaded before scraping
  await page.waitForSelector('iframe, table', { timeout: TABLE_TIMEOUT }).catch(() => {
    log('   WARNING: Verification page did not show iframe/table within timeout. Proceeding anyway.');
  });
  // Safety check: if we were redirected to login, verification data will be empty — warn early
  if (/login|signin|Login|SignIn/i.test(page.url())) {
    log('   WARNING: Redirected to login page when navigating to verification report.');
    log('   Session may have expired during the main scrape. Verification cross-check will be skipped.');
  }

  const { counts: expectedCounts, entries: verifyEntries } = await scrapeVerificationCounts(page);
  let crossReport = buildSlotCrossVerification(allCentres, verifyEntries, allRawData);
  fs.writeFileSync(path.join(OUTPUT_DIR, 'slot_cross_verification.json'), JSON.stringify(crossReport, null, 2));
  log(`Cross-verification summary: ${crossReport.summary.matchCount} match, ${crossReport.summary.mismatchCount} mismatch, ${crossReport.summary.missingInSmsCount} missing in SMS, ${crossReport.summary.missingInVerifyCount} missing in Verify, ${crossReport.summary.missingValueCount} missing values.`);

  if (expectedCounts.size > 0 || allCentres.length > 0) {
    log(`Verification data loaded: ${expectedCounts.size} centers from SloatbookingD, ${allCentres.length} from SendingSMS (Tol).`);
    fs.writeFileSync(path.join(OUTPUT_DIR, 'verification_counts.json'), JSON.stringify(Object.fromEntries(expectedCounts), null, 2));

    // Attach expected & Tol counts to each center for Excel report
    allRawData.forEach(c => {
      const matchRow = crossReport.rows.find(r => r.pc_id === c.pc_id);
      c._expectedCount = expectedCounts.get(c.pc_id) ?? null;
      c._tolCount = matchRow ? matchRow.sms_tol_count : null;
      c._verifyStatus = matchRow ? matchRow.status : null;
    });

    // Step 6A: Recover omitted unsent-SMS slots directly from Slot Booking Report (SloatbookingD) using Back navigation for speed
    const underScrapedForVerify = allRawData.filter(c => {
      const expTol = c._tolCount ?? null;
      const expVerify = expectedCounts.get(c.pc_id) ?? null;
      const target = expTol !== null ? expTol : (expVerify || 0);
      return target > 0 && c.slots.length < target;
    });

    if (underScrapedForVerify.length > 0) {
      log(`\n[SloatbookingD Recovery] ${underScrapedForVerify.length} centers have omitted slots in SendingSMS — recovering from Slot Booking Report (SloatbookingD)...`);
      for (let vi = 0; vi < underScrapedForVerify.length; vi++) {
        const targetData = underScrapedForVerify[vi];
        const expTol = targetData._tolCount ?? (expectedCounts.get(targetData.pc_id) || 0);
        log(`>> [${vi + 1}/${underScrapedForVerify.length}] [SloatbookingD Recovery] ${targetData.pc_id} (${targetData.slots.length}/${expTol})`);
        // Already on VERIFY_URL for vi === 0? Still use fresh=false for vi > 0 so Back button keeps navigation instant
        const vRes = await scrapeCentreDetail(
          page,
          { pc_id: targetData.pc_id, center_name: targetData.center_name },
          2,
          vi === 0,
          SLOW_MODE,
          VERIFY_URL
        );
        const merged = mergeSlotLists(targetData.slots, vRes.slots);
        if (expTol > 0 && vRes.slots.length === expTol) {
          log(`   ✓ SloatbookingD matched exact Tol (${expTol}/${expTol}); replacing partial SendingSMS slots with clean SloatbookingD dataset.`);
          targetData.slots = vRes.slots;
          targetData._success = targetData._success || vRes.success;
          fs.writeFileSync(partialJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');
        } else if (merged.length > targetData.slots.length) {
          log(`   ✓ Recovered ${merged.length - targetData.slots.length} missing slot(s) (${targetData.slots.length} -> ${merged.length}/${expTol}).`);
          targetData.slots = merged;
          targetData._success = targetData._success || vRes.success;
          fs.writeFileSync(partialJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');
        } else {
          log(`   SloatbookingD returned ${vRes.slots.length} slots (merged total: ${merged.length}/${expTol}).`);
        }
      }
    }

    // Step 6B: Up to 1 targeted SendingSMS re-scrape ONLY if a center STILL remains below Tol after SloatbookingD recovery
    const remainingShort = allRawData.filter(c => {
      const expTol = c._tolCount ?? null;
      const target = expTol !== null ? expTol : (expectedCounts.get(c.pc_id) || 0);
      return target > 0 && c.slots.length < target;
    });
    if (remainingShort.length > 0) {
      log(`\n[Final Retry] ${remainingShort.length} center(s) still below target after SloatbookingD — retrying once on SendingSMS:`);
      for (let ri = 0; ri < remainingShort.length; ri++) {
        const targetData = remainingShort[ri];
        const retryRes = await scrapeCentreDetail(page, { pc_id: targetData.pc_id, center_name: targetData.center_name }, 2, ri === 0, SLOW_MODE);
        const merged = mergeSlotLists(targetData.slots, retryRes.slots);
        if (merged.length > targetData.slots.length) {
          log(`   + Recovered ${merged.length - targetData.slots.length} additional slot(s) (${targetData.slots.length} -> ${merged.length}).`);
          targetData.slots = merged;
          targetData._success = targetData._success || retryRes.success;
          fs.writeFileSync(partialJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');
        }
      }
    }

    const stillMissing = allRawData.filter(c => {
      const expTol = c._tolCount ?? null;
      const target = expTol !== null ? expTol : (expectedCounts.get(c.pc_id) || 0);
      return target > 0 && c.slots.length < target;
    });
    if (stillMissing.length > 0) {
      log(`\nNOTE: ${stillMissing.length} centers still differ after recovery — using DateWise_SendingSMS ("Tol") as final authoritative count:`);
      stillMissing.forEach(c => {
        log(`   - ${c.pc_id}: Scraped ${c.slots.length}, SMS (Tol) ${c._tolCount ?? 'N/A'}, SloatbookingD ${expectedCounts.get(c.pc_id) ?? 'N/A'}`);
      });
    } else {
      log(`\nVERIFICATION PASSED: All ${allRawData.length} centers match authoritative slot counts (100% coverage)!`);
    }
    // Preserve prior valid center data if any center completely failed due to transient timeout
    allRawData.forEach((c) => {
      if ((!c._success || c.slots.length === 0) && prevSlotsByPc.has(c.pc_id)) {
        const fallback = prevSlotsByPc.get(c.pc_id);
        if (fallback.length > c.slots.length) {
          log(`  [Guard] Preserving previous ${fallback.length} slots for failed center ${c.pc_id} instead of 0.`);
          c.slots = mergeSlotLists([], fallback);
          c._preservedPrevious = true;
        }
      }
      c.slots = mergeSlotLists([], c.slots);
    });

    // Refresh cross-verification report after retries and fallback guard
    crossReport = buildSlotCrossVerification(allCentres, verifyEntries, allRawData);
    fs.writeFileSync(path.join(OUTPUT_DIR, 'slot_cross_verification.json'), JSON.stringify(crossReport, null, 2));
    allRawData.forEach(c => {
      const matchRow = crossReport.rows.find(r => r.pc_id === c.pc_id);
      if (matchRow) c._verifyStatus = matchRow.status;
    });
  } else {
    log('WARNING: Could not load verification data. Skipping cross-check.');
    allRawData.forEach((c) => {
      c.slots = mergeSlotLists([], c.slots);
    });
  }

  // Atomic write so an interrupted run can never leave canonical slot_raw.json at 0 bytes
  const tmpRawJsonPath = `${rawJsonPath}.tmp`;
  fs.writeFileSync(tmpRawJsonPath, JSON.stringify(allRawData, null, 2), 'utf8');
  fs.renameSync(tmpRawJsonPath, rawJsonPath);
  if (fs.existsSync(partialJsonPath)) {
    try { fs.unlinkSync(partialJsonPath); } catch (_) { /* ignore */ }
  }

  await browser.close();
  cleanupOldOutputs();
  log('Browser closed. Processing data...');

  // ── Step 7: Build Reports & Export Excel ──────────────────
  buildExcelReport(allRawData, crossReport);
}

function normalizeSocietyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\[\d+\]|^\d+[-,\s]*/g, '')
    .replace(/[().,\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSlotCrossVerification(smsCentres, verifyEntries, allRawData) {
  const scrapedMap = new Map((allRawData || []).map((c) => [c.pc_id, c.slots.length]));
  const verifyByCode = new Map();
  const verifyByName = new Map();
  (verifyEntries || []).forEach((v) => {
    if (v.pcId) verifyByCode.set(v.pcId, v);
    const norm = normalizeSocietyName(v.societyName);
    if (norm) verifyByName.set(norm, v);
  });

  const smsByCode = new Map();
  const smsByName = new Map();
  (smsCentres || []).forEach((s) => {
    if (s.pc_id) smsByCode.set(s.pc_id, s);
    const norm = normalizeSocietyName(s.center_name);
    if (norm) smsByName.set(norm, s);
  });

  const allKeys = new Set([...verifyByCode.keys(), ...smsByCode.keys()]);
  const matchedVerifyKeys = new Set();
  const rows = [];

  for (const key of allKeys) {
    let v = verifyByCode.get(key) || null;
    let s = smsByCode.get(key) || null;
    let matchedBy = v && s ? 'code' : 'single_source';

    if (s && !v) {
      const norm = normalizeSocietyName(s.center_name);
      if (norm && verifyByName.has(norm)) {
        v = verifyByName.get(norm);
        matchedBy = 'name';
      }
    } else if (v && !s) {
      const norm = normalizeSocietyName(v.societyName);
      if (norm && smsByName.has(norm)) {
        s = smsByName.get(norm);
        matchedBy = 'name';
      }
    }

    if (v?.pcId) matchedVerifyKeys.add(v.pcId);
    const pcId = s?.pc_id || v?.pcId || key;
    const societyName = s?.center_name || v?.societyName || `Centre_${pcId}`;
    const verifyCount = v ? v.slotCount : null;
    const smsTolCount = s ? (s.tol_count ?? null) : null;
    const scrapedCount = scrapedMap.get(pcId) ?? 0;
    const diffVerifyVsTol = verifyCount !== null && smsTolCount !== null ? verifyCount - smsTolCount : null;
    const authoritativeSlots = smsTolCount !== null ? smsTolCount : (verifyCount !== null ? verifyCount : scrapedCount);
    const authoritativeSource = smsTolCount !== null ? 'DateWise_SendingSMS (Tol)' : (verifyCount !== null ? 'SloatbookingD' : 'Scraped');

    let status = 'MATCH';
    if (!v) status = 'MISSING_IN_VERIFY';
    else if (!s) status = 'MISSING_IN_SMS';
    else if (verifyCount === null || smsTolCount === null) status = 'MISSING_VALUE';
    else if (verifyCount !== smsTolCount || scrapedCount !== smsTolCount) status = 'MISMATCH_SMS_FINAL';

    rows.push({
      pc_id: pcId,
      society_name: societyName,
      verify_society_name: v?.societyName || null,
      matched_by: matchedBy,
      verify_slots: verifyCount,
      sms_tol_count: smsTolCount,
      diff_verify_vs_tol: diffVerifyVsTol,
      scraped_detail_slots: scrapedCount,
      authoritative_slots: authoritativeSlots,
      authoritative_source: authoritativeSource,
      status,
    });
  }

  rows.sort((a, b) => a.pc_id.localeCompare(b.pc_id));
  return {
    verifiedAt: new Date().toISOString(),
    verifyUrl: VERIFY_URL,
    smsUrl: MAIN_SLOT_URL,
    summary: {
      totalSocieties: rows.length,
      matchCount: rows.filter((r) => r.status === 'MATCH').length,
      mismatchCount: rows.filter((r) => r.status === 'MISMATCH_SMS_FINAL' || r.status === 'MISMATCH').length,
      missingInSmsCount: rows.filter((r) => r.status === 'MISSING_IN_SMS').length,
      missingInVerifyCount: rows.filter((r) => r.status === 'MISSING_IN_VERIFY').length,
      missingValueCount: rows.filter((r) => r.status === 'MISSING_VALUE').length,
    },
    rows,
  };
}

// ── Verification Scraper ─────────────────────────────────────
/**
 * Scrapes the verification report at VERIFY_URL.
 * Returns { counts: Map<pcId, number>, entries: Array<{ pcId, societyName, slotCount }> }
 */
async function scrapeVerificationCounts(page) {
  const counts = new Map();
  const entryMap = new Map();

  let pageNum = 1;
  while (true) {
    log(`  [Verify] Reading verification page ${pageNum}...`);

    // Find the data frame
    let dataFrame = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      for (const frame of page.frames()) {
        const html = await frame.content().catch(() => '') || '';
        // The verification report should contain PC codes (8 digits starting with 5) and farmer counts
        if (/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/.test(html) && (html.includes('किसान') || html.includes('स्लॉट') || html.includes('Farmer') || html.includes('Slot'))) {
          dataFrame = frame;
          break;
        }
      }
      if (dataFrame) break;
      await page.waitForTimeout(1000);
    }

    if (!dataFrame) {
      log('  [Verify] ERROR: Could not find verification data frame.');
      break;
    }

    // Save the verification frame for debugging
    const verifyHtml = await dataFrame.content().catch(() => '');
    fs.writeFileSync(path.join(OUTPUT_DIR, `verify_frame_p${pageNum}.html`), verifyHtml);

    // Extract rows: find 8-digit PC codes and the slot count column
    const extracted = await dataFrame.$$eval('table tr', (rows) => {
      const result = [];
      for (const row of rows) {
        const cells = row.querySelectorAll('td');
        if (cells.length < 3) continue;

        const rowText = (row.textContent || '').toLowerCase();
        // Skip header/total rows
        if (rowText.includes('योग') || rowText.includes('total') || rowText.includes('कुल')) continue;

        let pcId = '';
        let societyName = '';
        let slotCount = null;

        for (let i = 0; i < cells.length; i++) {
          const text = (cells[i].textContent || '').trim();
          // Find exactly 8-digit PC code starting with '5' (कोड column)
          const pcMatch = text.match(/^(5\d{7})$/);
          if (pcMatch) {
            pcId = pcMatch[1];
            continue;
          }
          if (!societyName && text.length > 3 && !/^\d[\d,]*$/.test(text)) {
            societyName = text;
          }
          // The slot count column (किसान जिन्होने स्लॉट बुक किए) — find the first pure number after PC ID is set
          const numVal = parseInt(text.replace(/,/g, ''), 10);
          if (pcId && !isNaN(numVal) && numVal > 0 && slotCount === null) {
            slotCount = numVal;
          }
        }

        if (pcId && slotCount !== null) {
          result.push({ pcId, societyName, slotCount });
        }
      }
      return result;
    }).catch(() => []);

    extracted.forEach(({ pcId, societyName, slotCount }) => {
      counts.set(pcId, (counts.get(pcId) || 0) + slotCount);
      const prev = entryMap.get(pcId);
      entryMap.set(pcId, {
        pcId,
        societyName: societyName || prev?.societyName || '',
        slotCount: (prev?.slotCount || 0) + slotCount,
      });
    });
    log(`  [Verify] Page ${pageNum}: Extracted ${extracted.length} center counts.`);

    // Paginate
    const nextBtn = nextButtonLocator(page);
    const isVisible = await nextBtn.isVisible().catch(() => false);
    let isDisabled = false;
    if (isVisible) isDisabled = await isReportButtonDisabled(nextBtn);
    if (isVisible && !isDisabled) {
      const moved = await clickReportNext(page, dataFrame);
      if (!moved) break;
      pageNum++;
      if (pageNum > 10) break;
    } else {
      break;
    }
  }

  return { counts, entries: Array.from(entryMap.values()) };
}

// ── Excel Report Builder ─────────────────────────────────────

function buildExcelReport(allRawData, crossReport = null) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Collect all unique dates
  const dateSet = new Set();
  allRawData.forEach(c => c.slots.forEach(s => dateSet.add(s.booking_date)));

  // Sort dates ascending
  const allDates = [...dateSet].sort((a, b) => {
    const da = parsePortalDate(a);
    const db = parsePortalDate(b);
    return (da?.getTime() ?? 0) - (db?.getTime() ?? 0);
  });

  // ── REPORT 1: All Slots — Date-wise ──────────────────────
  // Rows = dates, Cols = one per centre (PC ID), plus Total
  const report1 = buildDateWiseSheet(allRawData, allDates, () => true);

  // ── REPORT 2: Valid Slots — Exclude > 7 working days ─────
  const report2 = buildDateWiseSheet(allRawData, allDates, (slotDate) => {
    const d = parsePortalDate(slotDate);
    if (!d) return false;
    return workingDaysElapsed(d, today) <= 7;
  });

  // ── REPORT 3: Centre Summary ──────────────────────────────
  const report3Rows = [['PC ID', 'Centre Name', 'Total Booked Upaj (Qtl)', 'Valid Booked Upaj (≤7 wk days)', 'Expired Upaj (>7 wk days)']];

  allRawData.forEach(centre => {
    let totalAll = 0;
    let totalValid = 0;
    let totalExpired = 0;

    centre.slots.forEach(s => {
      const d = parsePortalDate(s.booking_date);
      const wdays = d ? workingDaysElapsed(d, today) : 999;
      totalAll += s.upaj_qtl;
      if (wdays <= 7) totalValid += s.upaj_qtl;
      else totalExpired += s.upaj_qtl;
    });

    report3Rows.push([
      centre.pc_id,
      centre.center_name,
      parseFloat(totalAll.toFixed(3)),
      parseFloat(totalValid.toFixed(3)),
      parseFloat(totalExpired.toFixed(3)),
    ]);
  });

  // Totals row for report 3
  const totals3 = ['', 'TOTAL',
    report3Rows.slice(1).reduce((s, r) => s + r[2], 0).toFixed(3),
    report3Rows.slice(1).reduce((s, r) => s + r[3], 0).toFixed(3),
    report3Rows.slice(1).reduce((s, r) => s + r[4], 0).toFixed(3),
  ];
  report3Rows.push(totals3);

  // ── Build Workbook ────────────────────────────────────────
  const wb = XLSX.utils.book_new();

  const ws1 = XLSX.utils.aoa_to_sheet(report1);
  styleHeaderRow(ws1);
  XLSX.utils.book_append_sheet(wb, ws1, 'All Slots (Date-wise)');

  const ws2 = XLSX.utils.aoa_to_sheet(report2);
  styleHeaderRow(ws2);
  XLSX.utils.book_append_sheet(wb, ws2, 'Valid Slots (≤7 Working Days)');

  const ws3 = XLSX.utils.aoa_to_sheet(report3Rows);
  styleHeaderRow(ws3);
  XLSX.utils.book_append_sheet(wb, ws3, 'Centre Summary');

  // ── Verification Sheet (SloatbookingD vs SendingSMS "Tol" vs Scraped) ──
  const verifyRows = [['PC ID', 'Society Name', 'Slot Booking Verify (SloatbookingD)', 'Date-wise SMS (Tol)', 'Diff (Verify - Tol)', 'Scraped Detail Slots', 'Matched By', 'Status']];
  let verifyMismatchCount = 0;
  if (crossReport && Array.isArray(crossReport.rows) && crossReport.rows.length > 0) {
    crossReport.rows.forEach((r) => {
      if (r.status !== 'MATCH') verifyMismatchCount++;
      verifyRows.push([
        r.pc_id,
        r.society_name,
        r.verify_slots ?? '—',
        r.sms_tol_count ?? '—',
        r.diff_verify_vs_tol ?? '—',
        r.scraped_detail_slots,
        r.matched_by,
        r.status,
      ]);
    });
  } else {
    allRawData.forEach(c => {
      const scraped = c.slots.length;
      const expected = c._expectedCount !== undefined && c._expectedCount !== null ? c._expectedCount : '—';
      let status = 'MATCH';
      if (expected !== '—') {
        if (scraped < expected) { status = `MISMATCH (missing ${expected - scraped})`; verifyMismatchCount++; }
        else if (scraped > expected) { status = `EXTRA (${scraped - expected} extra)`; }
      } else {
        status = 'MISSING_IN_VERIFY';
      }
      verifyRows.push([c.pc_id, c.center_name, expected, c._tolCount ?? '—', '—', scraped, 'code', status]);
    });
  }
  // Summary total row
  verifyRows.push(['', 'TOTAL', '', '', '', allRawData.reduce((s, c) => s + c.slots.length, 0), '', `${verifyMismatchCount} flagged`]);

  const wsVerify = XLSX.utils.aoa_to_sheet(verifyRows);
  styleHeaderRow(wsVerify);
  XLSX.utils.book_append_sheet(wb, wsVerify, 'Verification');

  const xlsxPath = path.join(OUTPUT_DIR, 'slot_report.xlsx');
  XLSX.writeFile(wb, xlsxPath);

  log('');
  log('============================================================');
  log(`  SCRAPING COMPLETE!`);
  log(`  Centres processed : ${allRawData.length}`);
  log(`  Verify mismatches : ${verifyMismatchCount}`);
  log(`  Output JSON       : ${path.join(OUTPUT_DIR, 'slot_raw.json')}`);
  log(`  Output Excel      : ${xlsxPath}`);
  log('  Import slot_raw.json into the Slot Reports dashboard tab.');
  log('============================================================');
}

/**
 * Build a 2D array for a date-wise pivot sheet.
 * filterFn(booking_date_string) → boolean
 */
function buildDateWiseSheet(allRawData, allDates, filterFn) {
  const headers = ['Date', ...allRawData.map(c => `${c.pc_id}`), 'Total'];
  const nameRow = ['Centre Name', ...allRawData.map(c => c.center_name.substring(0, 40)), ''];
  const rows = [headers, nameRow];

  let grandTotal = 0;
  const centreTotals = new Array(allRawData.length).fill(0);

  allDates.forEach(date => {
    if (!filterFn(date)) return;

    const row = [date];
    let rowTotal = 0;

    allRawData.forEach((centre, idx) => {
      const upaj = centre.slots
        .filter(s => s.booking_date === date && filterFn(s.booking_date))
        .reduce((sum, s) => sum + s.upaj_qtl, 0);
      row.push(parseFloat(upaj.toFixed(3)));
      rowTotal += upaj;
      centreTotals[idx] += upaj;
    });

    row.push(parseFloat(rowTotal.toFixed(3)));
    grandTotal += rowTotal;
    rows.push(row);
  });

  // Total row
  const totalRow = ['TOTAL', ...centreTotals.map(t => parseFloat(t.toFixed(3))), parseFloat(grandTotal.toFixed(3))];
  rows.push(totalRow);

  return rows;
}

function styleHeaderRow(ws) {
  // Set column widths
  if (!ws['!cols']) ws['!cols'] = [];
  ws['!cols'][0] = { wch: 14 };
  for (let i = 1; i < 500; i++) {
    ws['!cols'][i] = { wch: 10 };
  }
}

/**
 * Extracts slot table data from SSRS ReportViewer across all pages with
 * header-aware column detection, blank-cell tolerance, and page-counter checks.
 */
async function scrapeTableData(page, frame, pageNum, isSlowMode = false, pcId = '') {
  const extractedMap = new Map();
  let currentPage = pageNum;
  let lastKnownDate = null;
  let activeFrame = frame;

  while (true) {
    await waitForReportReady(page, 18000);
    if (isSlowMode) {
      log(`    [Slow Mode] Pausing 3s for full data load on page ${currentPage}...`);
      await page.waitForTimeout(3000);
    }

    // Re-resolve active detail frame in case SSRS swapped the iframe during postback
    if (pcId) {
      const freshFrame = await findDetailFrame(page, pcId, 6);
      if (freshFrame) activeFrame = freshFrame;
    }

    const pgStatus = await getReportPageStatus(page);
    const pageLabel = pgStatus.totalPages ? `${pgStatus.currentPage || currentPage}/${pgStatus.totalPages}` : `${currentPage}`;
    log(`    Reading detail page ${pageLabel}...`);

    const pageData = await activeFrame.$$eval('table tr', (rows, initialDate) => {
      let currentDate = initialDate;
      let firstDateFound = null;
      const data = [];
      let colMap = { dateIdx: -1, farmerIdx: -1, upajIdx: -1, headerCols: 0 };

      const clean = (el) => String(el?.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

      for (const row of rows) {
        // Ignore outer SSRS layout wrapper rows containing child tables
        if (row.querySelector('table')) continue;
        const cells = Array.from(row.querySelectorAll('td, th'));
        if (cells.length < 2) continue;

        const cellTexts = cells.map(clean);
        const lowerTexts = cellTexts.map((t) => t.toLowerCase());

        // Header detection (best-effort)
        const isHeaderRow =
          lowerTexts.some((t) => t.includes('किसान कोड') || t.includes('farmer') || t.includes('sloat') || t.includes('स्लॉट')) &&
          lowerTexts.some((t) => t.includes('उपज') || t.includes('upaj') || t.includes('yield') || t.includes('दिनांक') || t.includes('date'));
        if (isHeaderRow && cells.length >= 4) {
          colMap.headerCols = cells.length;
          lowerTexts.forEach((t, idx) => {
            if (colMap.dateIdx === -1 && (t.includes('दिनांक') || t.includes('date'))) colMap.dateIdx = idx;
            if (colMap.farmerIdx === -1 && (t.includes('किसान कोड') || t.includes('farmer id') || t.includes('farmer code'))) colMap.farmerIdx = idx;
            if (colMap.upajIdx === -1 && (t.includes('उपज') || t.includes('upaj') || t.includes('yield') || t.includes('मात्रा') || t.includes('qty'))) colMap.upajIdx = idx;
          });
          continue;
        }

        // Skip true summary/total rows (never skip farmer names like योगेश/योगेन्द्र)
        const isSummaryRow = lowerTexts.some(
          (t) => t === 'योग' || t === 'कुल' || t === 'कुल योग' || t === 'total' || t === 'grand total' || /^(कुल\s*योग|योग|total|grand\s*total)\s*[:\-]/.test(t)
        );
        if (isSummaryRow) continue;

        const colsAligned = colMap.headerCols === 0 || cellTexts.length === colMap.headerCols;

        // 1) Detect booking_date across all cells (preferring detected dateIdx when cols aligned)
        let rowDate = null;
        let rowDateCellIdx = -1;
        if (colsAligned && colMap.dateIdx !== -1 && cellTexts[colMap.dateIdx]) {
          const dm = cellTexts[colMap.dateIdx].match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
          if (dm) {
            rowDate = dm[1];
            rowDateCellIdx = colMap.dateIdx;
          }
        }
        if (!rowDate) {
          for (let ci = 0; ci < cellTexts.length; ci++) {
            const dm = cellTexts[ci].match(/^(\d{1,2}\/\d{1,2}\/\d{4})(?:\s|$)/);
            if (dm) {
              rowDate = dm[1];
              rowDateCellIdx = ci;
              break;
            }
          }
        }
        if (rowDate) {
          currentDate = rowDate;
          if (!firstDateFound) firstDateFound = rowDate;
        }

        // 2) Extract 11-13 digit Farmer ID
        let farmerId = null;
        let farmerCellIdx = -1;
        if (colsAligned && colMap.farmerIdx !== -1 && cellTexts[colMap.farmerIdx]) {
          const fm = cellTexts[colMap.farmerIdx].replace(/\s+/g, '').match(/(\d{11,13})/);
          if (fm && !/^0+$/.test(fm[1])) {
            farmerId = fm[1];
            farmerCellIdx = colMap.farmerIdx;
          }
        }
        if (!farmerId) {
          const dateDigits = (currentDate || '').replace(/\D/g, '');
          const candidates = [];
          for (let i = 0; i < cellTexts.length; i++) {
            const cellTxt = cellTexts[i];
            // Never pick a 12-digit Warehouse/Godown ID embedded inside center name strings
            if (/warehouse|godown|वेयरहाउस|गोदाम|समिति|केंद्र\s*क्र|\[\d{8}\]/i.test(cellTxt)) continue;
            const compact = cellTxt.replace(/\s+/g, '');
            if (/^\d{11,13}$/.test(compact) && compact !== dateDigits && !/^0+$/.test(compact)) {
              candidates.push({ id: compact, len: compact.length, exact: true, idx: i });
              continue;
            }
            const rawDigits = cellTxt.replace(/\D/g, '');
            const fm12 = cellTxt.match(/\b(\d{11,13})\b/);
            if (fm12 && fm12[1] !== dateDigits && !/^0+$/.test(fm12[1])) {
              candidates.push({ id: fm12[1], len: fm12[1].length, exact: false, idx: i });
            } else if (rawDigits.length >= 8 && rawDigits.length <= 15 && rawDigits !== dateDigits && !/^0+$/.test(rawDigits)) {
              candidates.push({ id: rawDigits, len: rawDigits.length, exact: false, idx: i });
            }
          }
          if (candidates.length > 0) {
            candidates.sort((a, b) => Number(b.exact) - Number(a.exact) || (b.len === 12 ? 1 : 0) - (a.len === 12 ? 1 : 0) || b.len - a.len);
            farmerId = candidates[0].id;
            farmerCellIdx = candidates[0].idx;
          }
        }
        if (!farmerId) continue;

        // 3) Extract Upaj Qty (aligned upajIdx -> decimal right before SloatbookingD date -> rightmost non-ID numeric cell)
        let upajVal = NaN;
        if (colsAligned && colMap.upajIdx !== -1 && colMap.upajIdx < cellTexts.length && colMap.upajIdx !== farmerCellIdx && colMap.upajIdx !== rowDateCellIdx) {
          const txt = cellTexts[colMap.upajIdx].replace(/,/g, '');
          if (/^-?\d+(?:\.\d+)?$/.test(txt)) {
            upajVal = parseFloat(txt);
          }
        }
        if (Number.isNaN(upajVal) && rowDateCellIdx > 0 && rowDateCellIdx - 1 !== farmerCellIdx) {
          const prevTxt = cellTexts[rowDateCellIdx - 1].replace(/,/g, '');
          if (/^\d+(?:\.\d+)?$/.test(prevTxt) && !(prevTxt.length >= 8 && !prevTxt.includes('.'))) {
            const parsed = parseFloat(prevTxt);
            if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 5000) {
              upajVal = parsed;
            }
          }
        }
        if (Number.isNaN(upajVal)) {
          for (let i = cellTexts.length - 1; i >= 0; i--) {
            if (i === farmerCellIdx || i === rowDateCellIdx) continue;
            const t = cellTexts[i].replace(/,/g, '');
            if (!/^\d+(?:\.\d+)?$/.test(t)) continue;
            // Skip 10-digit mobile numbers or serial numbers when decimal/quantity cells exist
            if (t.length >= 8 && !t.includes('.')) continue;
            const parsed = parseFloat(t);
            if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 5000) {
              upajVal = parsed;
              break;
            }
          }
        }
        if (Number.isNaN(upajVal)) upajVal = 0;

        data.push({ booking_date: currentDate || '__PENDING_DATE__', farmer_id: farmerId, upaj_qtl: upajVal });
      }

      // Backfill any rows above the first date cell on Page 1
      if (firstDateFound) {
        data.forEach((d) => {
          if (d.booking_date === '__PENDING_DATE__') d.booking_date = firstDateFound;
        });
      }

      return {
        slots: data.filter((d) => d.booking_date !== '__PENDING_DATE__'),
        lastDate: currentDate,
      };
    }, lastKnownDate).catch(() => null);

    if (!pageData) break;
    let addedOnPage = 0;
    for (const s of pageData.slots) {
      const fid = String(s.farmer_id).replace(/\D/g, '').replace(/^0+/, '');
      const key = `${fid}|${s.booking_date}`;
      if (!extractedMap.has(key)) {
        extractedMap.set(key, s);
        addedOnPage++;
      }
    }
    log(`      → Page ${pageLabel}: Extracted ${pageData.slots.length} rows (${addedOnPage} new, total ${extractedMap.size}).`);
    if (pageData.lastDate) lastKnownDate = pageData.lastDate;

    // Check SSRS TotalPages before deciding whether we are done
    const beforeAdv = await getReportPageStatus(page);
    if (beforeAdv.currentPage !== null && beforeAdv.totalPages !== null && beforeAdv.currentPage >= beforeAdv.totalPages) {
      break;
    }

    const moved = await clickReportNext(page, activeFrame);
    if (!moved) {
      // If SSRS says more pages remain, pause once and retry advancing before giving up
      const checkAfter = await getReportPageStatus(page);
      if (checkAfter.currentPage !== null && checkAfter.totalPages !== null && checkAfter.currentPage < checkAfter.totalPages) {
        log(`    WARNING: Page ${checkAfter.currentPage}/${checkAfter.totalPages} did not advance on first try. Waiting 2s and retrying Next...`);
        await page.waitForTimeout(2000);
        const retryMoved = await clickReportNext(page, activeFrame);
        if (!retryMoved) break;
      } else {
        break;
      }
    }
    if (isSlowMode) {
      log(`    [Slow Mode] Pausing 2s after clicking Next...`);
      await page.waitForTimeout(2000);
    }
    currentPage++;
    if (currentPage > 200) break;
  }
  return Array.from(extractedMap.values());
}


// ── Detail Scraper Helper ────────────────────────────────────

async function scrapeCentreDetail(page, centre, attemptLimit = 2, isFresh = false, isSlowMode = false, baseUrl = MAIN_SLOT_URL) {
  let finalSlots = [];
  let success = false;

  for (let attemptNum = 1; attemptNum <= attemptLimit; attemptNum++) {
    const useFresh = isFresh || attemptNum > 1;
    if (attemptNum > 1) {
      log(`    [Retry ${attemptNum}/${attemptLimit}] Retrying extraction for ${centre.pc_id}...`);
    }

    try {
      if (useFresh) {
        log(`    Navigating to report page (${baseUrl === VERIFY_URL ? 'SloatbookingD' : 'SendingSMS'})...`);
        await page.goto('about:blank').catch(() => { });
        await page.goto(baseUrl, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
        await page.waitForSelector('iframe, table', { timeout: TABLE_TIMEOUT }).catch(() => { });
        if (isSlowMode) {
          log('    [Slow Mode] Extra 2s wait after navigation for portal to settle...');
          await page.waitForTimeout(2000);
        }
      } else {
        log(`    Going back to parent report...`);
        const backBtn = backButtonLocator(page);
        if (await backBtn.isVisible().catch(() => false)) {
          await backBtn.click();
          await page.waitForTimeout(isSlowMode ? 4000 : 1000);
        } else {
          log(`    Back button not visible, reloading report page...`);
          await page.goto('about:blank').catch(() => { });
          await page.goto(baseUrl, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' });
          await page.waitForSelector('iframe, table', { timeout: TABLE_TIMEOUT }).catch(() => { });
          if (isSlowMode) {
            log('    [Slow Mode] Extra 2s wait after navigation for portal to settle...');
            await page.waitForTimeout(2000);
          }
        }
      }

      // Ensure we are in a state to see the report
      await tryClickViewReport(page);

      // 1. Find Data Frame
      const dataFrame = await findMainDataFrame(page);
      if (!dataFrame) throw new Error('Could not find main data frame');

      // 2. Multi-Page Hunt for Center Link
      let centerLink = null;
      let currentPage = 1;
      while (true) {
        centerLink = await findCenterLinkInFrame(dataFrame, centre.pc_id);
        if (centerLink) break;

        log(`    Center ${centre.pc_id} not on page. Clicking Next...`);
        const reloaded = await clickReportNext(page, dataFrame);
        if (!reloaded) break;
        if (isSlowMode) {
          await page.waitForTimeout(2000);
        }
        currentPage++;
        if (currentPage > 100) break;
      }

      // Fallback if not found on current page
      if (!centerLink) {
        log(`    Not found on current page. Reloading report to try from page 1...`);
        await page.goto('about:blank').catch(() => { });
        await page.goto(baseUrl, { timeout: NAV_TIMEOUT });
        await page.waitForTimeout(isSlowMode ? 4000 : 1000);
        await tryClickViewReport(page);
        const df2 = await findMainDataFrame(page);
        if (df2) {
          currentPage = 1;
          while (true) {
            centerLink = await findCenterLinkInFrame(df2, centre.pc_id);
            if (centerLink) break;
            log(`    Center ${centre.pc_id} not on page ${currentPage}. Clicking Next...`);
            const reloaded = await clickReportNext(page, df2);
            if (!reloaded) break;
            if (isSlowMode) {
              await page.waitForTimeout(2000);
            }
            currentPage++;
            if (currentPage > 100) break;
          }
        }
      }

      if (!centerLink) throw new Error(`PC ${centre.pc_id} not found in list.`);

      // 3. Click and Scrape Details
      if (isSlowMode) {
        log(`    [Slow Mode] Extra 3s wait before clicking center link...`);
        await page.waitForTimeout(3000);
      }
      await centerLink.click();
      log(`    Clicked center link. Waiting for detail frame...`);

      if (isSlowMode) {
        log(`    [Slow Mode] Extra 5s wait after clicking center link...`);
        await page.waitForTimeout(5000);
      }

      const detailFrame = await findDetailFrame(page, centre.pc_id, 24);
      if (!detailFrame) {
        const dump = [];
        for (const f of page.frames()) {
          const html = await f.content().catch(() => '');
          dump.push({ url: f.url(), htmlLength: html.length, textSample: normalizeText(html).slice(0, 500) });
        }
        fs.writeFileSync(path.join(OUTPUT_DIR, `detail_frame_missing_${centre.pc_id}.json`), JSON.stringify(dump, null, 2));
        throw new Error('Could not find detail frame');
      }

      const slots = await scrapeTableData(page, detailFrame, 1, isSlowMode, centre.pc_id);
      const tagged = slots.map(s => ({ ...s, pc_id: centre.pc_id, center_name: centre.center_name }));
      finalSlots = mergeSlotLists(finalSlots, tagged);
      if (finalSlots.length > 0) {
        success = true;
        break;
      }
      log(`    WARNING: Extracted 0 slots on attempt ${attemptNum} for ${centre.pc_id}. Retrying cleanly...`);
    } catch (err) {
      log(`    ERROR: ${err.message}`);
    }
  }

  return { slots: finalSlots, success };
}
// ── Run ───────────────────────────────────────────────────────
scrape().catch(async (err) => {
  console.error('\n========================================================');
  console.error('FATAL ERROR OCCURRED:');
  console.error(err);
  console.error('========================================================\n');

  if (!isNonInteractive()) {
    console.log('Press [Enter] to exit and close this window...');
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await new Promise(resolve => rl.question('', resolve));
    rl.close();
  }
  process.exit(err?.exitCode === AUTH_REQUIRED_EXIT_CODE ? AUTH_REQUIRED_EXIT_CODE : 1);
});
