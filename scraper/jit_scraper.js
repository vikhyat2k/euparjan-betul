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

  log('Extracting data from the page...');

  // Extract all textual content and try to find numbers near keywords
  const data = await page.evaluate(() => {
    const textNodes = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    let n;
    while(n = walk.nextNode()) {
      const val = n.nodeValue.trim();
      if(val) textNodes.push(val);
    }

    const extractNearKeyword = (keywords) => {
      // Look for the keyword
      for (let i = 0; i < textNodes.length; i++) {
        const text = textNodes[i].toLowerCase();
        if (keywords.some(kw => text.includes(kw.toLowerCase()))) {
          // Look ahead in the next 10 text nodes for a valid number/amount
          for (let j = 1; j <= 10; j++) {
            if (i + j >= textNodes.length) break;
            const nextText = textNodes[i + j];
            // Match numbers that might contain commas or decimals (e.g. 10.96 or 12,34,567.89)
            const numMatch = nextText.match(/[\d,]+\.\d{2,}|[\d,]+/);
            if (numMatch) {
              return parseFloat(numMatch[0].replace(/,/g, ''));
            }
          }
        }
      }
      return 0.00; // Default if not found
    };

    return {
      payable: extractNearKeyword(['Total Payable', 'भुगतान योग्य']),
      epoSigned: extractNearKeyword(['Signed EPO', 'हस्ताक्षरित ई०पी०ओ०', 'हस्ताक्षरित EPO']),
      bankProcess: extractNearKeyword(['Bank Process', 'बैंक प्रोसेस']),
      success: extractNearKeyword(['Success', 'सफल भुगतान', 'Successful']),
      failed: extractNearKeyword(['Fail', 'असफल भुगतान', 'Failed'])
    };
  });

  log(`Extraction complete!`);
  log(`- Total Payable : ${data.payable}`);
  log(`- Signed EPO    : ${data.epoSigned}`);
  log(`- Bank Process  : ${data.bankProcess}`);
  log(`- Success       : ${data.success}`);
  log(`- Failed        : ${data.failed}`);

  const outputPath = path.join(OUTPUT_DIR, 'jit_payment_data.json');
  fs.writeFileSync(outputPath, JSON.stringify([data], null, 2), 'utf8');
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
