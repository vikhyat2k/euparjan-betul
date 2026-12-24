/**
 * ============================================================
 * E-Uparjan Reconciliation Scraper (PND & Procurement)
 * ============================================================
 * This script extracts real-time data for:
 *   1. Purchase Not Done (Farmers who haven't turned up)
 *   2. District Daily Purchase (Actual procurement totals)
 * 
 * Results saved to: scraper/output/pnd_live.json
 *                   scraper/output/procurement_live.json
 * ============================================================
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const {
  loadUrls,
  launchBrowser,
  waitForReportReady,
  getReportPageStatus,
  advanceReportPage,
  isNonInteractive,
  isTransientNavError,
  createAuthRequiredError,
  AUTH_REQUIRED_EXIT_CODE,
} = require('./lib/portal_core');
const PORTAL_URLS = loadUrls();
const LOGIN_URL = PORTAL_URLS.LOGIN_URL;
const PND_URL = PORTAL_URLS.PND_URL;
const PROC_URL = PORTAL_URLS.PROC_URL;
const OUTPUT_DIR = path.join(__dirname, 'output');

const NAV_TIMEOUT = 60000;



function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

async function clickReportNext(page, frame) {
  const res = await advanceReportPage(page, frame, { timeoutMs: 25000 });
  return res.moved;
}

async function safeWait(page, ms) {
  try {
    if (page.isClosed()) return;
    await page.waitForTimeout(ms).catch(() => {});
  } catch (_) { }
}

async function tryClickViewReport(pageOrFrame) {
  const btn = pageOrFrame.locator('input[value*="View Report"], input[value*="देखें"], button:has-text("View Report")').first();
  if (await btn.isVisible().catch(() => false)) {
    log('    Found a "View Report" button. Clicking to load data...');
    await btn.click().catch(() => { });
    return true;
  }
  return false;
}

async function findReportFrame(page) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let bestFrame = null;
    let maxTrs = 0;

    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '');
      if (!html.includes('table')) continue;

      const text = html.toLowerCase();
      // Skip toolbar and layout frames
      if (text.includes('select a format') || text.includes('पिछले पृष्ठ पर जाये') || text.includes('export')) {
        continue;
      }

      const trCount = await frame.$$eval('tr', trs => trs.length).catch(() => 0);
      if (trCount > maxTrs) {
        maxTrs = trCount;
        bestFrame = frame;
      }
    }

    if (bestFrame && maxTrs > 5) {
      return bestFrame;
    }

    // Fallback: If no frame matches, try clicking "View Report"
    if (attempt === 5) {
      await tryClickViewReport(page);
    }
    await safeWait(page, 1500);
  }
  return null;
}

async function scrape() {
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Set terminal title and bring to focus so user can easily see prompts
  try {
    process.stdout.write('\x1b]2;E-Uparjan Scraper\x1b\\');
  } catch (_) { }

  log('Launching browser (optimized)...');
  const statePath = path.join(OUTPUT_DIR, 'state.json');
  const hasState = fs.existsSync(statePath);

  const browser = await launchBrowser({
    headless: false,
    args: [
      '--window-size=1200,800',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-setuid-sandbox'
    ]
  });

  if (process.platform === 'win32') {
    try {
      const { execSync } = require('child_process');
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'E-Uparjan Scraper\')"').catch(() => { });
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'cmd.exe\')"').catch(() => { });
      execSync('powershell -Command "(New-Object -ComObject WScript.Shell).AppActivate(\'Command Prompt\')"').catch(() => { });
    } catch (_) { }
  }

  try {
    const contextOptions = { viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true };
    if (hasState) {
      contextOptions.storageState = statePath;
      log('  Found existing login session. Reusing it to skip login.');
    }
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();

    let isLoggedIn = false;
    if (hasState) {
      log('  Found existing login session. Reusing it to skip login.');
      // Quick check if we are already logged in by trying to go to a protected URL
      try {
        await page.goto(PND_URL, { timeout: 15000, waitUntil: 'domcontentloaded' });
        if (page.url().toLowerCase().includes('district') && !page.url().toLowerCase().includes('login')) {
          log('  Session is still valid! Proceeding...');
          isLoggedIn = true;
        } else {
          log('  Session expired or redirected to login.');
        }
      } catch (err) {
        if (isNonInteractive() && isTransientNavError(err?.message)) {
          await context.close().catch(() => {});
          throw err;
        }
        log('  Session check failed. Proceeding with manual login...');
      }
    }

    if (!isLoggedIn) {
      if (isNonInteractive()) {
        const reason = hasState ? 'session_expired' : 'missing_state';
        log(`[AUTH_REQUIRED] ${reason}`);
        await context.close().catch(() => {});
        throw createAuthRequiredError(reason);
      }
      log('Navigating to login page...');
      await page.goto(LOGIN_URL, { timeout: NAV_TIMEOUT });

      log('');
      log('========================================================');
      log('  ACTION REQUIRED: Please log in manually.');
      log('  Waiting for you to reach the dashboard...');
      log('  PRESS [ENTER] IN THIS TERMINAL ONCE LOGGED IN.');
      log('========================================================');

      const readline = require('readline');
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        await new Promise(resolve => rl.question('   Press [Enter] after login...', resolve));
      } finally {
        rl.close();
      }

      // Validate that login actually succeeded
      const loginLanded = await page.waitForURL(
        /District|Reports|Dashboard|frm_District/i,
        { timeout: 30000 }
      ).then(() => true).catch(() => false);

      if (!loginLanded) {
        throw new Error('Login validation failed. Please ensure you are logged into the dashboard before pressing Enter.');
      }

      // Save the state for next time
      await context.storageState({ path: statePath });
      log('  Login session saved.');
    }

    const isProcOnly = process.argv.includes('--procurement-only');

    if (!isProcOnly) {
      // ── Step 1: Scrape PND (Purchase Not Done) ────────────────
      log('Navigating to Purchase Not Done Report...');
      await page.goto(PND_URL, { timeout: NAV_TIMEOUT, waitUntil: 'networkidle' });
      await safeWait(page, 3000);

      const pndBodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
      if (/Sorry,\s*Page not found|Please Try After sometime/i.test(pndBodyText)) {
        log(`WARNING: PND report URL is currently unavailable on PPMS2026 (${PND_URL}). Skipping PND extraction.`);
      } else {
        await tryClickViewReport(page);

        log('Extracting PND data (Farmer list)...');
        const pndData = await scrapeTableData(page, 'PND', (row) => {
          const text = row.join(' ').toLowerCase();
          const hasFarmerCode = row.some(cell => /\b\d{11,13}\b/.test(String(cell)));
          const isTotal = (text.includes('total') || text.includes('योग')) && (text.includes('grand') || text.includes('district') || text.includes('जिला') || text.includes('कुल'));
          const isHeader = !hasFarmerCode && (text.includes('page') || text.includes('print') || text.includes('date :') || text.includes('report') || text.includes('दिनांक'));

          return !isHeader && !isTotal && hasFarmerCode;
        }, (row) => row);

        const pndOutPath = path.join(OUTPUT_DIR, 'pnd_live.json');
        if (pndData.length > 0 || !fs.existsSync(pndOutPath)) {
          fs.writeFileSync(pndOutPath, JSON.stringify(pndData, null, 2));
          log(`PND Extraction Complete: ${pndData.length} records found.`);
        } else {
          log('WARNING: PND returned 0 rows — preserving previous non-empty pnd_live.json snapshot.');
        }
      }
    } else {
      log('Skipping PND extraction (--procurement-only mode).');
    }

    // ── Step 2: Scrape Procurement ────────────────────────────
    log('Navigating to Paddy Purchase Report...');
    await page.goto(PROC_URL, { timeout: NAV_TIMEOUT, waitUntil: 'networkidle' });
    await safeWait(page, 3000);
    const procBodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    if (/Sorry,\s*Page not found|Please Try After sometime/i.test(procBodyText)) {
      throw new Error(`Procurement report URL returned a portal error on PPMS2026: ${PROC_URL}`);
    }
    await tryClickViewReport(page);

    let printed = 0;
    const procData = await scrapeTableData(page, 'Procurement', (row) => {
      const text = row.join(' ').toLowerCase();
      const hasValidPC = row.some(cell => {
        const str = String(cell).trim();
        return /\b5\d{7}\b/.test(str) || /\b\d{12}\b/.test(str);
      });
      const isHeader = !hasValidPC && (text.includes('page') || text.includes('print') || text.includes('date :') || text.includes('report') || text.includes('दिनांक'));
      const isTotal = (text.includes('total') || text.includes('योग')) && (text.includes('grand') || text.includes('district') || text.includes('जिला') || text.includes('कुल'));

      if (printed < 5) {
        log(`    [Proc Filter Check] Row starts with: "${row[0]}", isHeader: ${isHeader}, isTotal: ${isTotal}, hasValidPC: ${hasValidPC}`);
        printed++;
      }

      return !isHeader && !isTotal && hasValidPC;
    }, (row) => row);

    const procOutPath = path.join(OUTPUT_DIR, 'procurement_live.json');
    if (procData.length > 0 || !fs.existsSync(procOutPath)) {
      fs.writeFileSync(procOutPath, JSON.stringify(procData, null, 2));
      log(`Procurement Extraction Complete: ${procData.length} records found.`);
    } else {
      log('WARNING: Procurement returned 0 rows — preserving previous non-empty procurement_live.json snapshot.');
    }

    const meta = {
      scraped_at: new Date().toLocaleString('en-IN', { hour12: false }),
      procurementRecords: procData.length
    };
    fs.writeFileSync(path.join(OUTPUT_DIR, 'scraper_metadata.json'), JSON.stringify(meta, null, 2));

    log('');
    log('========================================================');
    log('  ALL DATA FETCHED SUCCESSFULLY!');
    log(`  PND JSON: ${path.join(OUTPUT_DIR, 'pnd_live.json')}`);
    log(`  Proc JSON: ${path.join(OUTPUT_DIR, 'procurement_live.json')}`);
    log('========================================================');
  } finally {
    await browser.close();
    log('Browser closed.');
  }
}

/**
 * Generic MS Report Viewer Table Scraper with Pagination
 */
async function scrapeTableData(page, label, rowFilter, rowProcessor) {
  const allData = [];
  let pageNum = 1;
  const seenRows = new Set();

  while (true) {
    await waitForReportReady(page, 18000);
    const pgStatus = await getReportPageStatus(page);
    const pageLabel = pgStatus.totalPages ? `${pgStatus.currentPage || pageNum}/${pgStatus.totalPages}` : `${pageNum}`;
    log(`  [${label}] Reading page ${pageLabel}...`);

    const targetFrame = await findReportFrame(page);

    if (!targetFrame) {
      log(`  [${label}] Could not find data frame on page ${pageLabel}. Stopping.`);
      break;
    }

    const pageRows = await targetFrame.$$eval('table tr', (rows, lbl) => {
      return rows.map(r => {
        // If row contains a child table, ignore it and let the child row be extracted
        if (r.querySelector('table')) return null;
        const cells = Array.from(r.querySelectorAll('td'));
        return cells.map(c => (c.textContent || '').trim());
      }).filter(cells => cells && cells.length > 2);
    }, label);

    log(`    Extracted ${pageRows.length} raw rows.`);
    if (pageRows.length > 0) {
      log(`    Example row: ${JSON.stringify(pageRows[0])}`);
      if (pageRows.length > 1) log(`    Example row 2: ${JSON.stringify(pageRows[1])}`);
    }

    const filtered = [];
    for (const row of pageRows) {
      if (!rowFilter(row)) continue;

      // Filter out empty or too short rows
      const cleanRow = row.filter(cell => cell.length > 0);
      if (cleanRow.length < 2) continue;

      const rowKey = row.map(c => c.replace(/\s+/g, ' ').trim()).join('|');
      if (seenRows.has(rowKey)) continue;
      seenRows.add(rowKey);

      filtered.push(rowProcessor(row));
    }

    allData.push(...filtered);
    log(`    Found ${filtered.length} records on page ${pageNum}. Running total extracted: ${allData.length}`);

    if (await clickReportNext(page, targetFrame)) {
      log(`    Clicking Next Page...`);
      pageNum++;
    } else {
      log(`    Reached last page (${pageNum}).`);
      break;
    }
  }

  // Final deduplication pass
  const finalSeen = new Set();
  const dedupedData = [];
  for (const row of allData) {
    const key = Array.isArray(row) ? row.join('|') : JSON.stringify(row);
    if (!finalSeen.has(key)) {
      finalSeen.add(key);
      dedupedData.push(row);
    }
  }

  log(`\n    Extraction Complete: ${dedupedData.length} unique records found.`);
  return dedupedData;
}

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
