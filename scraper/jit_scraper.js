/**
 * ============================================================
 * JIT Payment Data Scraper — Betul District
 * ============================================================
 * Usage:
 *   1. cd scraper && npm install
 *   2. node jit_scraper.js
 *   3. A Chrome browser window will open.
 *   4. Credentials for 'dm betul' are pre-filled.
 *   5. Enter the CAPTCHA and log in manually.
 *   6. Navigate to the Payment Dashboard for Paddy KMS 2026-27.
 *   7. Press [ENTER] in this terminal to extract data.
 *   8. Results saved to: scraper/output/jit_payment_data.json
 * ============================================================
 */

const { launchBrowser } = require('./lib/portal_core');
const fs = require('fs');
const path = require('path');

const LOGIN_URL = 'https://jit.nic.in/PFMS_26K/Default.aspx';
const OUTPUT_DIR = path.join(__dirname, 'output');
const JIT_STATE_PATH = path.join(OUTPUT_DIR, 'jit_state.json');
const JIT_ENV_PATH = path.join(__dirname, '.jit.env');

function loadJitEnv() {
  if (!fs.existsSync(JIT_ENV_PATH)) return;
  const lines = fs.readFileSync(JIT_ENV_PATH, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && !process.env[key]) process.env[key] = val;
  }
}

function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

async function scrape() {
  loadJitEnv();
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  log('Launching browser...');
  const browser = await launchBrowser({
    headless: false,
    args: ['--start-maximized'],
  });

  const context = await browser.newContext({
    viewport: null,
    ignoreHTTPSErrors: true,
    ...(fs.existsSync(JIT_STATE_PATH) ? { storageState: JIT_STATE_PATH } : {}),
  });
  const page = await context.newPage();

  const JIT_USER = process.env.JIT_USERNAME || '';
  const JIT_PASS = process.env.JIT_PASSWORD || '';

  log(`Navigating to JIT PFMS 26K portal (${LOGIN_URL})...`);
  await page.goto(LOGIN_URL, { timeout: 60000 });

  if (JIT_USER && JIT_PASS) {
    log('Pre-filling User ID & Password from local scraper/.jit.env (solve CAPTCHA + fresh OTP manually)...');
    try {
      await page.fill('input[type="text"][name*="user" i], input[id*="User" i]', JIT_USER).catch(() => {});
      await page.fill('input[type="password"]', JIT_PASS).catch(() => {});
    } catch {
      log('Could not auto-fill credentials. Please enter them manually.');
    }
  } else {
    log('Please enter your District username, password, CAPTCHA & OTP in the Chrome window.');
  }

  log('');
  log('========================================================');
  log('  ACTION REQUIRED:');
  log('  1. Solve the CAPTCHA and enter fresh OTP to log in.');
  log('  2. Navigate to the Farmer e-Payment Management System.');
  log('  3. Open the Summary/Dashboard for Paddy KMS 2026-27.');
  log('  4. Once the payment figures are visible on screen,');
  log('     COME BACK HERE AND PRESS [ENTER] TO EXTRACT.');
  log('========================================================');
  log('');

  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise(resolve => rl.question('   Press [Enter] to extract data from the active page...', resolve));
  rl.close();

  log('Extracting data from all open tabs & frames...');

  const pages = context.pages();
  const activePage = pages[pages.length - 1] || page;

  // Collect structured table rows + text nodes across ALL pages and frames
  const frameDumps = [];
  for (const pg of pages) {
    for (const scope of [pg, ...pg.frames()]) {
      const dump = await scope
        .evaluate(() => {
          const tables = Array.from(document.querySelectorAll('table')).map((tbl) =>
            Array.from(tbl.querySelectorAll('tr')).map((tr) =>
              Array.from(tr.querySelectorAll('th, td')).map((c) => c.innerText.replace(/\s+/g, ' ').trim())
            )
          );
          const textNodes = [];
          const walk = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, null, false);
          let n;
          while ((n = walk.nextNode())) {
            const val = n.nodeValue.trim();
            if (val) textNodes.push(val);
          }
          return { url: window.location.href, tables, textNodes };
        })
        .catch(() => null);
      if (dump && (dump.tables.length > 0 || dump.textNodes.length > 0)) {
        frameDumps.push(dump);
      }
    }
  }

  // Save raw table dump for diagnostics so exact column layout is always inspectable
  const debugPath = path.join(OUTPUT_DIR, 'jit_debug.json');
  fs.writeFileSync(debugPath, JSON.stringify({ capturedAt: new Date().toISOString(), frameCount: frameDumps.length, frameDumps }, null, 2), 'utf8');
  await activePage.screenshot({ path: path.join(OUTPUT_DIR, 'jit_page.png'), fullPage: true }).catch(() => {});

  const parseNum = (str) => {
    const m = String(str || '').match(/\d[\d,]*(?:\.\d+)?/);
    if (!m) return null;
    const val = parseFloat(m[0].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  };

  const allTextNodes = frameDumps.flatMap((d) => d.textNodes || []);
  const allTables = frameDumps.flatMap((d) => d.tables || []);
  const allRows = allTables.flat();

  const extractNearKeyword = (keywords, excludeKeywords = []) => {
    for (let i = 0; i < allTextNodes.length; i++) {
      const text = allTextNodes[i].toLowerCase();
      if (excludeKeywords.some((ex) => text.includes(ex.toLowerCase()))) continue;
      if (keywords.some((kw) => text.includes(kw.toLowerCase()))) {
        for (let j = 0; j <= 8; j++) {
          if (i + j >= allTextNodes.length) break;
          const nextText = allTextNodes[i + j];
          const val = parseNum(j === 0 ? nextText.replace(/.*[:-]/, '') : nextText);
          if (val !== null) return val;
        }
      }
    }
    return 0;
  };

  // Prefer extracting the specific "बैतूल" / "Betul" row + matching header columns from any table
  let tableMatchedData = null;
  for (const tbl of allTables) {
    const betulCandidates = tbl
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => r.some((cell) => /\bbetul\b|बैतूल/i.test(cell)) && r.some((cell) => /\d/.test(cell)));
    if (betulCandidates.length === 0) continue;

    // Prefer Paddy ("धान" / "Paddy") row if multiple commodity rows exist for Betul
    const chosen =
      betulCandidates.find(({ r }) => r.some((cell) => /धान|paddy/i.test(cell))) ||
      betulCandidates[0];
    const betulIdx = chosen.idx;
    const betulRow = chosen.r;

    const headerCandidates = tbl
      .slice(0, betulIdx)
      .filter((r) =>
        r.some((c) => /payable|epo|bank|success|fail|paid|payment|भुगतान|ई०पी०ओ०|सफल|असफल|देय|राशि/i.test(c))
      );
    const headerRow =
      headerCandidates.findLast?.((r) => r.length === betulRow.length) ||
      headerCandidates[headerCandidates.length - 1] ||
      tbl[0] ||
      [];

    log(`Matched Betul table row: ${JSON.stringify(betulRow)}`);
    if (headerRow.length) log(`Matched table headers: ${JSON.stringify(headerRow)}`);

    const findColVal = (patterns, excludePatterns = []) => {
      for (const p of patterns) {
        const colIdx = headerRow.findIndex((h) => {
          const text = String(h || '').toLowerCase().trim();
          if (!text.includes(p.toLowerCase())) return false;
          if (excludePatterns.some((ex) => text.includes(ex.toLowerCase()))) return false;
          return true;
        });
        if (colIdx !== -1 && colIdx < betulRow.length) {
          const val = parseNum(betulRow[colIdx]);
          if (val !== null) return val;
        }
      }
      return null;
    };

    const headerStr = headerRow.join(' ').toLowerCase();
    const scaleToCrore = (v) => {
      if (v === null) return 0;
      if (/crore|करोड़/i.test(headerStr)) return Number(v.toFixed(2));
      if (/lakh|लाख/i.test(headerStr)) return Number((v / 100).toFixed(2));
      if (v > 10000) return Number((v / 1e7).toFixed(2)); // Raw ₹ to Crore
      return Number(v.toFixed(2));
    };

    const p = findColVal(
      ['कृषकों को भुगतान योग्य राशि', 'total payable', 'payable amount', 'भुगतान योग्य', 'कुल देय राशि', 'देय राशि', 'payable'],
      ['epo', 'fail', 'pending', 'असफल']
    );
    const e = findColVal(
      ['कृषकों को भुगतान हेतु हस्ताक्षरित ई०पी०ओ० राशि', 'signed epo', 'epo signed', 'हस्ताक्षरित ई०पी०ओ०', 'हस्ताक्षरित ई', 'हस्ताक्षरित epo', 'generated epo amount', 'epo amount'],
      ['pending', 'fail', 'असफल', 'बैंक प्रोसेस', 'bank process']
    );
    const b = findColVal(
      ['किसानों के साइन ई०पी०ओ०-बैंक प्रोसेस भुगतान राशि', 'bank process', 'under process', 'sent to bank', 'बैंक प्रोसेस', 'process'],
      ['fail', 'असफल']
    );
    const s = findColVal(
      ['किसानों को सफल भुगतान राशि', 'successful payment amount', 'सफल भुगतान राशि', 'successful payment', 'success amount', 'paid amount', 'successful', 'सफल भुगतान', 'success', 'सफल'],
      ['असफल', 'unsuccessful', 'fail', 'reject', 'pending']
    );
    const f = findColVal(
      ['किसानों को असफल भुगतान राशि', 'failed payment amount', 'असफल भुगतान राशि', 'failed amount', 'असफल भुगतान', 'unsuccessful', 'असफल', 'fail', 'reject']
    );

    if (p !== null || e !== null || b !== null || s !== null || f !== null) {
      tableMatchedData = {
        payable: scaleToCrore(p),
        epoSigned: scaleToCrore(e),
        bankProcess: scaleToCrore(b),
        success: scaleToCrore(s),
        failed: scaleToCrore(f),
      };
      break;
    }
  }

  const scaleFallback = (v) => (v > 10000 ? Number((v / 1e7).toFixed(2)) : Number(v.toFixed(2)));
  const data = tableMatchedData || {
    payable: scaleFallback(extractNearKeyword(['कृषकों को भुगतान योग्य राशि', 'total payable', 'payable amount', 'भुगतान योग्य', 'देय राशि'], ['epo', 'fail', 'pending', 'असफल'])),
    epoSigned: scaleFallback(extractNearKeyword(['कृषकों को भुगतान हेतु हस्ताक्षरित ई०पी०ओ० राशि', 'signed epo', 'epo signed', 'हस्ताक्षरित ई०पी०ओ०', 'हस्ताक्षरित epo'], ['pending', 'fail', 'असफल', 'बैंक प्रोसेस', 'bank process'])),
    bankProcess: scaleFallback(extractNearKeyword(['किसानों के साइन ई०पी०ओ०-बैंक प्रोसेस भुगतान राशि', 'bank process', 'under process', 'बैंक प्रोसेस', 'process at bank'], ['fail', 'असफल'])),
    success: scaleFallback(extractNearKeyword(['किसानों को सफल भुगतान राशि', 'successful payment amount', 'सफल भुगतान राशि', 'successful payment', 'success amount', 'paid amount', 'सफल भुगतान'], ['असफल', 'unsuccessful', 'fail', 'reject', 'pending'])),
    failed: scaleFallback(extractNearKeyword(['किसानों को असफल भुगतान राशि', 'failed payment amount', 'असफल भुगतान राशि', 'failed amount', 'असफल भुगतान', 'rejected'])),
  };

  log(`Extraction complete (scanned ${frameDumps.length} frames, ${allRows.length} table rows)!`);
  log(`- Total Payable : ${data.payable}`);
  log(`- Signed EPO    : ${data.epoSigned}`);
  log(`- Bank Process  : ${data.bankProcess}`);
  log(`- Success       : ${data.success}`);
  log(`- Failed        : ${data.failed}`);
  log(`Debug tables saved to: ${debugPath}`);

  const outputPath = path.join(OUTPUT_DIR, 'jit_payment_data.json');
  if (data.payable > 0 || data.epoSigned > 0 || data.bankProcess > 0 || data.success > 0 || data.failed > 0) {
    fs.writeFileSync(outputPath, JSON.stringify([data], null, 2), 'utf8');
    log(`Data saved to: ${outputPath}`);
  } else {
    log('WARNING: Extracted all zeros — check scraper/output/jit_debug.json & jit_page.png so we can map exact column names.');
  }
  await context.storageState({ path: JIT_STATE_PATH }).catch(() => {});
  
  log('');
  log('========================================================');
  log(`  Data saved to: ${outputPath}`);
  log('  You can now upload this file in the Level Reports UI.');
  log('========================================================');

  await browser.close();
}

scrape().catch(err => {
  console.error('FATAL ERROR:', err);
  process.exit(1);
});
