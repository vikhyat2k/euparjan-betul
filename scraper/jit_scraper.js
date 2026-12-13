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

  const extractNearKeyword = (keywords) => {
    for (let i = 0; i < allTextNodes.length; i++) {
      const text = allTextNodes[i].toLowerCase();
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
    const betulIdx = tbl.findIndex(
      (r) => r.some((cell) => /\bbetul\b|बैतूल/i.test(cell)) && r.some((cell) => /\d/.test(cell))
    );
    if (betulIdx === -1) continue;

    const betulRow = tbl[betulIdx];
    const headerRow = tbl.slice(0, betulIdx).find((r) =>
      r.some((c) => /payable|epo|bank|success|fail|paid|भुगतान|ई०पी०ओ०|सफल|असफल|देय/i.test(c))
    ) || tbl[0] || [];

    log(`Matched Betul table row: ${JSON.stringify(betulRow)}`);
    if (headerRow.length) log(`Matched table headers: ${JSON.stringify(headerRow)}`);

    const findColVal = (patterns) => {
      const colIdx = headerRow.findIndex((h) => patterns.some((p) => String(h || '').toLowerCase().includes(p)));
      if (colIdx === -1 || colIdx >= betulRow.length) return null;
      return parseNum(betulRow[colIdx]);
    };

    const headerStr = headerRow.join(' ').toLowerCase();
    const scaleToCrore = (v) => {
      if (v === null) return 0;
      if (/lakh|लाख/i.test(headerStr)) return Number((v / 100).toFixed(2));
      if (v > 10000) return Number((v / 1e7).toFixed(2)); // Raw ₹ to Crore
      return v;
    };

    const p = findColVal(['total payable', 'payable amount', 'भुगतान योग्य', 'देय राशि', 'payable']);
    const e = findColVal(['signed epo', 'epo signed', 'हस्ताक्षरित ई', 'हस्ताक्षरित epo', 'epo']);
    const b = findColVal(['bank process', 'under process', 'बैंक प्रोसेस', 'process']);
    const s = findColVal(['success', 'paid amount', 'सफल']);
    const f = findColVal(['fail', 'असफल', 'reject']);

    if (p !== null || e !== null || s !== null) {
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

  const data = tableMatchedData || {
    payable: extractNearKeyword(['total payable', 'payable amount', 'भुगतान योग्य', 'देय राशि']),
    epoSigned: extractNearKeyword(['signed epo', 'epo signed', 'हस्ताक्षरित ई०पी०ओ०', 'हस्ताक्षरित epo']),
    bankProcess: extractNearKeyword(['bank process', 'under process', 'बैंक प्रोसेस', 'process at bank']),
    success: extractNearKeyword(['success amount', 'paid amount', 'successful', 'सफल भुगतान', 'सफल']),
    failed: extractNearKeyword(['failed amount', 'fail', 'असफल भुगतान', 'असफल', 'rejected']),
  };

  log(`Extraction complete (scanned ${frameDumps.length} frames, ${allRows.length} table rows)!`);
  log(`- Total Payable : ${data.payable}`);
  log(`- Signed EPO    : ${data.epoSigned}`);
  log(`- Bank Process  : ${data.bankProcess}`);
  log(`- Success       : ${data.success}`);
  log(`- Failed        : ${data.failed}`);
  log(`Debug tables saved to: ${debugPath}`);

  const outputPath = path.join(OUTPUT_DIR, 'jit_payment_data.json');
  if (data.payable > 0 || data.epoSigned > 0 || data.success > 0) {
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
