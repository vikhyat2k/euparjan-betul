/**
 * ============================================================
 * Beg Analysis Scraper (Bag Quantity Verification)
 * ============================================================
 * Extracts bag-level packed quantities and reconciles them with
 * the purchased quantity from the District Daily Purchase report.
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const readline = require('readline');

const { loadUrls, launchBrowser } = require('./lib/portal_core');
const PORTAL_URLS = loadUrls();
const LOGIN_URL = PORTAL_URLS.LOGIN_URL;
const TARGET_URL = PORTAL_URLS.DAILY_PURCHASE_URL;
const OUTPUT_DIR = path.join(__dirname, 'output');

const NAV_TIMEOUT = 60000;

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

function saveIncrementalResults(results, challanResults = []) {
  if (challanResults.length > 0) {
    challanResults.sort((a, b) => {
      const valA = String(a['Challan Number'] || '');
      const valB = String(b['Challan Number'] || '');
      return valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  const RAW_JSON_PATH = path.join(OUTPUT_DIR, 'beg_analysis_raw.json');
  const CHALLAN_JSON_PATH = path.join(OUTPUT_DIR, 'challan_analysis_raw.json');
  const excelPath = path.join(OUTPUT_DIR, 'beg_analysis_report.xlsx');

  fs.writeFileSync(RAW_JSON_PATH, JSON.stringify(results, null, 2));
  fs.writeFileSync(CHALLAN_JSON_PATH, JSON.stringify(challanResults, null, 2));

  try {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(results);
    XLSX.utils.book_append_sheet(wb, ws1, "Bag Analysis");

    if (challanResults.length > 0) {
      const ws2 = XLSX.utils.json_to_sheet(challanResults);
      XLSX.utils.book_append_sheet(wb, ws2, "Challan Details");
    }

    XLSX.writeFile(wb, excelPath);
  } catch (e) { }
}

async function safeWait(page, ms) {
  try {
    if (!page.isClosed()) await page.waitForTimeout(ms).catch(() => { });
  } catch (_) { }
}

async function manualWait(msg) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise(resolve => rl.question(`\n========================================================================\n[ACTION REQUIRED] ${msg}\n>>> Press [ENTER] to execute the click again: `, resolve));
  rl.close();
}

function normalizeText(value) {
  return (value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function nextButtonLocator(scope) {
  return scope.locator('input[title="Next Page"], a[title="Next Page"], [title="Next Page"] input, [title="Next Page"] a').first();
}

async function isReportButtonDisabled(locator) {
  if (!(await locator.isVisible().catch(() => false))) return true;
  return locator.evaluate((el) => {
    const attr = (name) => el.getAttribute(name) || '';
    return Boolean(
      el.disabled ||
      attr('disabled') ||
      attr('aria-disabled').toLowerCase() === 'true' ||
      attr('src').includes('Disabled') ||
      attr('class').toLowerCase().includes('disabled')
    );
  }).catch(() => true);
}

async function waitForFrameChange(frame, previousHtml, page, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    await safeWait(page, 1500);
    const newHtml = await frame.content().catch(() => '');
    if (newHtml && newHtml !== previousHtml) return true;
  }
  return false;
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
  for (let attempt = 0; attempt < 40; attempt++) {
    let bestFrame = null;
    let maxTrs = 0;

    for (const frame of page.frames()) {
      const html = await frame.content().catch(() => '');
      if (!html.includes('table')) continue;

      const text = html.toLowerCase();
      if (text.includes('select a format') || text.includes('export')) continue;

      const trCount = await frame.$$eval('tr', trs => trs.length).catch(() => 0);
      if (trCount > maxTrs) {
        maxTrs = trCount;
        bestFrame = frame;
      }
    }

    if (bestFrame && maxTrs > 5) return bestFrame;
    if (attempt === 5) await tryClickViewReport(page);
    await safeWait(page, 1500);
  }
  return null;
}

async function safeNavigate(page, url, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      // When a user manually stops loading (or it times out), Playwright throws an error here.
      await page.goto(url, { timeout: 45000, waitUntil: 'domcontentloaded' });
    } catch (e) {
      // We ignore the error and check the DOM anyway. The user might have manually stopped the page to help it!
    }

    try {
      const content = await page.content();
      if (content.length > 500) {
        return true; // The page has content! The manual stop worked!
      } else {
        log(`    WARNING: Page appears blank or incomplete. Retrying...`);
      }
    } catch (e) { }

    await safeWait(page, 3000);
  }
  return false;
}

async function waitForReportContent(page, keyword, timeoutSec = 60, requireLinks = false) {
  const maxAttempts = timeoutSec / 2;
  const keywordNoSpace = keyword.replace(/\s+/g, '');
  for (let i = 0; i < maxAttempts; i++) {
    const frame = await findReportFrame(page);
    if (frame) {
      const text = await frame.evaluate(() => document.body.innerText).catch(() => '');
      if (text.includes(keyword) || text.includes(keywordNoSpace)) {
        if (requireLinks) {
          const linkCount = await frame.locator(`a[onclick*="Drillthrough"]`).count().catch(() => 0);
          if (linkCount > 0) return frame;
        } else {
          return frame;
        }
      }
    }
    await safeWait(page, 2000);
  }
  return null;
}

async function extractMainTable(page) {
  log('Extracting PCs from District Daily Purchase report...');
  let pageNum = 1;
  const allCenters = [];

  while (true) {
    log(`  Reading page ${pageNum}...`);
    const targetFrame = await findReportFrame(page);
    if (!targetFrame) {
      log('  Could not find data frame. Stopping main table extraction.');
      break;
    }

    const extractedRows = await targetFrame.$$eval('table tr', (rows) => {
      const results = [];
      for (const row of rows) {
        if (row.querySelector('table')) continue;
        const cells = Array.from(row.querySelectorAll('td, th'));
        if (cells.length < 5) continue;

        let pcId = '';
        let nameIdx = -1;

        for (let i = 0; i < cells.length; i++) {
          const match = cells[i].textContent.match(/\b5\d{7}\b/);
          if (match) {
            pcId = match[0];
            nameIdx = i;
            break;
          }
        }

        if (!pcId) continue;

        const purchaseIdx = nameIdx + 4;
        const transportIdx = nameIdx + 14;

        let centerName = cells[nameIdx].textContent.trim();
        let purchaseQty = 0;
        let transportLinkText = '';
        let transportLinkHref = '';

        if (cells[purchaseIdx]) {
          purchaseQty = parseFloat(cells[purchaseIdx].textContent.replace(/[^\d.-]/g, '')) || 0;
        }

        if (cells[transportIdx]) {
          const aTag = cells[transportIdx].querySelector('a');
          if (aTag) {
            transportLinkText = aTag.textContent.trim();
            transportLinkHref = 'valid_link';
          }
        }

        results.push({
          pcId,
          centerName,
          purchaseQty,
          transportLinkText,
          transportLinkHref,
          transportIdx: transportIdx
        });
      }
      return results;
    });

    for (const r of extractedRows) {
      if (!allCenters.some(c => c.pcId === r.pcId)) {
        allCenters.push(r);
      }
    }

    log(`    Found ${extractedRows.length} valid centers on this page.`);

    const oldHtml = await targetFrame.content();
    let nextBtn = nextButtonLocator(page);
    if (await isReportButtonDisabled(nextBtn)) {
      nextBtn = nextButtonLocator(targetFrame);
    }

    if (await isReportButtonDisabled(nextBtn)) {
      log('    Reached last page.');
      break;
    }

    await safeWait(page, 1500);
    await nextBtn.evaluate(el => el.click()).catch(() => { });
    const changed = await waitForFrameChange(targetFrame, oldHtml, page);
    if (!changed) break;
    pageNum++;
  }

  log(`Total Unique PCs found: ${allCenters.length}`);
  return allCenters;
}

async function extractBagDetails(page) {
  const result = {
    'HDPE Bag': 0,
    'Jute Bag': 0,
    'Single Used Jute Bag': 0,
    'Total Bags': 0,
    'Grand Total Qty': 0,
    'Luster Loss': '0%',
    'Challan Number': 'Unknown'
  };

  const targetFrame = await findReportFrame(page);
  if (!targetFrame) return result;

  const fullText = await targetFrame.evaluate(() => document.body.innerText);
  let bagTypeStr = '';
  const typeMatch = fullText.match(/बारदाने का प्रकार[^:]*:\s*([^\n]+)/i);
  if (typeMatch) bagTypeStr = typeMatch[1].toLowerCase();
  else bagTypeStr = fullText.toLowerCase();

  let bagKey = 'HDPE Bag';
  if (bagTypeStr.includes('hdpe') || bagTypeStr.includes('एच.डी.पी.इ')) bagKey = 'HDPE Bag';
  else if (bagTypeStr.includes('single used') || bagTypeStr.includes('सिंगल यूस्ड')) bagKey = 'Single Used Jute Bag';
  else if (bagTypeStr.includes('jute') || bagTypeStr.includes('जुट')) bagKey = 'Jute Bag';

  let extractedQty = 0;
  let extractedBags = 0;

  const qtyMatch = fullText.match(/मात्रा\s*:\s*([\d\.]+)/);
  if (qtyMatch) extractedQty = parseFloat(qtyMatch[1]) || 0;

  const bagsMatch = fullText.match(/कुल बारदाने\s*:\s*([\d\.]+)/);
  if (bagsMatch) extractedBags = parseInt(bagsMatch[1], 10) || 0;

  const lusterMatch = fullText.match(/Luster Loss Per\.\(%\)\s*:\s*([^\s]+)/i);
  if (lusterMatch) result['Luster Loss'] = lusterMatch[1];

  const challanMatch = fullText.match(/(?:हैंडलिंग|ट्रक)?\s*चालान क्रमांक\s*:\s*([A-Za-z0-9-]+)/i);
  if (challanMatch) result['Challan Number'] = challanMatch[1];

  if (extractedQty === 0) {
    const rows = await targetFrame.$$eval('table tr', rows => {
      return rows.map(r => {
        if (r.querySelector('table')) return null;
        return Array.from(r.querySelectorAll('td, th')).map(c => c.textContent.trim().replace(/\s+/g, ' '));
      }).filter(r => r && r.length > 2);
    });

    let packedQtyIdx = -1;
    let totalBagsIdx = -1;

    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const row = rows[i];
      row.forEach((cell, idx) => {
        const lower = cell.toLowerCase();
        if (lower.includes('पैक्ड मात्रा') || lower.includes('packed qty')) packedQtyIdx = idx;
        if (lower.includes('कुल बारदाने') || lower.includes('total bags')) totalBagsIdx = idx;
      });
      if (packedQtyIdx !== -1) break;
    }

    if (packedQtyIdx !== -1) {
      for (const row of rows) {
        const firstCell = row[0] ? row[0].toLowerCase() : '';
        if (firstCell.includes('कुल') || firstCell.includes('total') || firstCell.includes('योग')) continue;
        if (row.includes('पैक्ड मात्रा') || row.includes('Packed Qty')) continue;

        const qtyStr = row[packedQtyIdx] ? row[packedQtyIdx].replace(/[^\d.-]/g, '') : '0';
        const qty = parseFloat(qtyStr) || 0;

        const bagsStr = (totalBagsIdx !== -1 && row[totalBagsIdx]) ? row[totalBagsIdx].replace(/[^\d.-]/g, '') : '0';
        const bags = parseInt(bagsStr, 10) || 0;

        extractedQty += qty;
        extractedBags += bags;
      }
    }
  }

  result[bagKey] += extractedBags;
  result['Total Bags'] += extractedBags;
  result['Grand Total Qty'] = extractedQty;

  for (const key of Object.keys(result)) {
    if (key === 'Grand Total Qty') {
      result[key] = parseFloat(result[key].toFixed(3));
    }
  }

  return result;
}

async function processCenter(page, center) {
  let totalHDPE = 0, totalJute = 0, totalSU = 0, totalBagsCount = 0, grandTotalQty = 0;
  let lusterDetailsArr = [];
  let challanDetails = [];

  const navSuccess = await safeNavigate(page, TARGET_URL);
  if (!navSuccess) return { error: 'Failed to load main page' };

  await safeWait(page, 1500);
  await tryClickViewReport(page);

  let l1PageNum = 1, l1ClickSuccess = false;
  while (l1PageNum <= 50) {
    let l1Frame = await findReportFrame(page);
    if (!l1Frame) break;
    const rowLocator = l1Frame.locator('table tr').filter({ hasText: center.pcId }).last();
    const cellLocator = rowLocator.locator('td, th').nth(center.transportIdx);
    const linkLocator = cellLocator.locator('a').first();

    if (await linkLocator.isVisible().catch(() => false)) {
      await safeWait(page, 1500);
      await linkLocator.evaluate(el => el.click()).catch(() => { });
      l1ClickSuccess = true;
      break;
    }

    const oldHtml = await l1Frame.content();
    let nextBtn = nextButtonLocator(page);
    if (await isReportButtonDisabled(nextBtn)) nextBtn = nextButtonLocator(l1Frame);
    if (await isReportButtonDisabled(nextBtn)) break;

    await safeWait(page, 1500);
    await nextBtn.evaluate(el => el.click()).catch(() => { });
    await waitForFrameChange(l1Frame, oldHtml, page);
    l1PageNum++;
  }

  if (!l1ClickSuccess) return { error: 'PC not found on Level 1' };

  await safeWait(page, 1500);
  await tryClickViewReport(page);

  let hasMoreL2Pages = true;
  while (hasMoreL2Pages) {
    let l2Frame = await findReportFrame(page);
    if (!l2Frame) break;
    const issueLinksCount = await l2Frame.locator(`a[onclick*="Drillthrough"]`).count();
    for (let i = 0; i < issueLinksCount; i++) {

      let l3Loaded = false;
      let l3Frame = null;
      while (!l3Loaded) {
        l2Frame = await findReportFrame(page);
        const issueLink = l2Frame.locator(`a[onclick*="Drillthrough"]`).nth(i);

        await safeWait(page, 1500);
        await issueLink.evaluate(el => el.click()).catch(() => { });

        await safeWait(page, 1500);
        await tryClickViewReport(page);
        l3Frame = await waitForReportContent(page, 'बारदाने का प्रकार', 20);

        if (l3Frame) {
          l3Loaded = true;
        } else {
          await manualWait(`Failed to load Challan Details for issue index ${i + 1}.\n    If the page is stuck loading, click 'Stop' (X) in your browser.\n    Then press ENTER here to let the scraper click the link again.`);
        }
      }

      if (l3Frame) {
        const bags = await extractBagDetails(page);
        totalHDPE += bags['HDPE Bag'];
        totalJute += bags['Jute Bag'];
        totalSU += bags['Single Used Jute Bag'];
        totalBagsCount += bags['Total Bags'];
        grandTotalQty += bags['Grand Total Qty'];
        if (bags['Grand Total Qty'] > 0) lusterDetailsArr.push(`${bags['Luster Loss']} (${bags['Grand Total Qty']} qtl)`);

        log(`    Extracted Bags (Challan ${bags['Challan Number']}): HDPE=${bags['HDPE Bag']}, Jute=${bags['Jute Bag']}, SU=${bags['Single Used Jute Bag']}, TotalQty=${bags['Grand Total Qty']}, LusterLoss=${bags['Luster Loss']}`);

        challanDetails.push({
          'PC ID': center.pcId,
          'Procurement Center Name': center.centerName,
          'Challan Number': bags['Challan Number'],
          'HDPE Bags Count': bags['HDPE Bag'],
          'Jute Bags Count': bags['Jute Bag'],
          'Single Used Jute Bags Count': bags['Single Used Jute Bag'],
          'Total Bags Count': bags['Total Bags'],
          'Total पैक्ड मात्रा (Qty)': bags['Grand Total Qty'],
          'Luster Loss': bags['Luster Loss']
        });
      }

      let l2Ready = false;
      while (!l2Ready) {
        let l2BackFrame = await waitForReportContent(page, 'परिवहन कर्ता', 2, true);
        if (l2BackFrame) {
          l2Ready = true;
          break;
        }

        const currentFrame = await findReportFrame(page);
        let backBtnClicked = false;

        if (currentFrame) {
          const frameBackBtn = currentFrame.locator('a').filter({ hasText: 'पीछे जाए' }).first();
          if (await frameBackBtn.isVisible().catch(() => false)) {
            await safeWait(page, 1500);
            await frameBackBtn.evaluate(el => el.click()).catch(() => { });
            backBtnClicked = true;
          }
        }

        if (!backBtnClicked) {
          const mainBackBtn = page.locator('a, span').filter({ hasText: 'पीछे जाए' }).first();
          if (await mainBackBtn.isVisible().catch(() => false)) {
            await safeWait(page, 1500);
            await mainBackBtn.evaluate(el => el.click()).catch(() => { });
            backBtnClicked = true;
          }
        }

        if (!backBtnClicked) {
          await manualWait('Could not find the "पीछे जाए" (Go Back) button.\n    Please click it manually in the browser to return to the Challan list.\n    Then press ENTER here to resume.');
        }

        l2BackFrame = await waitForReportContent(page, 'परिवहन कर्ता', 20, true);

        if (l2BackFrame) {
          l2Ready = true;
        } else {
          await manualWait(`Failed to return to Level 2 table.\n    If the page is stuck, click 'Stop' (X) in your browser.\n    Then press ENTER here to trigger the 'Go Back' action again.`);
        }
      }
    }
    l2Frame = await findReportFrame(page);
    let nextL2Btn = nextButtonLocator(page);
    if (await isReportButtonDisabled(nextL2Btn)) nextL2Btn = nextButtonLocator(l2Frame);
    if (await isReportButtonDisabled(nextL2Btn)) hasMoreL2Pages = false;
    else {
      const oldHtml = await l2Frame.content();
      await safeWait(page, 1000);
      await nextL2Btn.evaluate(el => el.click()).catch(() => { });
      await waitForFrameChange(l2Frame, oldHtml, page);
    }
  }

  return {
    summary: {
      'PC ID': center.pcId,
      'Procurement Center Name': center.centerName,
      'कुल खरीदी की मात्रा': center.purchaseQty,
      'HDPE Bags Count': parseFloat(totalHDPE.toFixed(3)),
      'Jute Bags Count': parseFloat(totalJute.toFixed(3)),
      'Single Used Jute Bags Count': parseFloat(totalSU.toFixed(3)),
      'Total Bags Count': totalBagsCount,
      'Total पैक्ड मात्रा (Qty)': parseFloat(grandTotalQty.toFixed(3)),
      'Luster Loss Details': lusterDetailsArr.length > 0 ? lusterDetailsArr.join(', ') : 'N/A',
      'Match with कुल खरीदी की मात्रा (Yes/No)': parseFloat(grandTotalQty.toFixed(3)) === center.purchaseQty ? 'Yes' : 'No',
      'Difference': parseFloat((grandTotalQty - center.purchaseQty).toFixed(3))
    },
    challans: challanDetails
  };
}

async function scrape() {
  log('Starting Beg Analysis Scraper...');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const resumeChoice = await new Promise(resolve => {
    rl.question('Do you want to (1) Start a fresh scrape, or (2) Resume from the last scrape? (Enter 1 or 2): ', ans => {
      rl.close();
      resolve(ans.trim() === '2');
    });
  });

  let finalResults = [];
  let challanResults = [];
  const RAW_JSON_PATH = path.join(OUTPUT_DIR, 'beg_analysis_raw.json');
  const CHALLAN_JSON_PATH = path.join(OUTPUT_DIR, 'challan_analysis_raw.json');

  if (resumeChoice && fs.existsSync(RAW_JSON_PATH)) {
    try {
      finalResults = JSON.parse(fs.readFileSync(RAW_JSON_PATH, 'utf-8'));
      if (fs.existsSync(CHALLAN_JSON_PATH)) {
        challanResults = JSON.parse(fs.readFileSync(CHALLAN_JSON_PATH, 'utf-8'));
      }
      log(`Resuming session. Found ${finalResults.length} previously scraped centers.`);
    } catch (e) {
      log(`Failed to read existing JSON. Starting fresh.`);
    }
  } else {
    log(`Starting a fresh scrape.`);
  }

  const statePath = path.join(OUTPUT_DIR, 'state.json');
  const hasState = fs.existsSync(statePath);

  const browser = await launchBrowser({
    headless: false,
    args: ['--window-size=1200,800', '--disable-gpu', '--no-sandbox']
  });

  try {
    const contextOptions = { viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true };
    if (hasState) {
      contextOptions.storageState = statePath;
      log('Found existing login session. Will attempt to reuse.');
    }
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();

    let isLoggedIn = false;
    if (hasState) {
      try {
        await page.goto(TARGET_URL, { timeout: 15000, waitUntil: 'domcontentloaded' });
        if (page.url().toLowerCase().includes('district') && !page.url().toLowerCase().includes('login')) {
          log('Session is valid.');
          isLoggedIn = true;
        }
      } catch (e) { }
    }

    if (!isLoggedIn) {
      log('Navigating to login page...');
      await page.goto(LOGIN_URL, { timeout: NAV_TIMEOUT });
      log('========================================================');
      log('ACTION REQUIRED: Please log in manually in the browser.');
      log('PRESS [ENTER] IN THIS TERMINAL ONCE LOGGED IN.');
      log('========================================================');

      const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
      await new Promise(resolve => rl2.question('', resolve));
      rl2.close();

      await context.storageState({ path: statePath });
      log('Session saved.');
    }

    // Phase 1: Go to target URL and extract all PCs
    const phase1Nav = await safeNavigate(page, TARGET_URL);
    if (!phase1Nav) {
      log('Fatal Error: Could not load the main report page. Server might be down.');
      return;
    }
    await safeWait(page, 3000);
    await tryClickViewReport(page);

    const centers = await extractMainTable(page);

    if (centers.length === 0) {
      log('No centers found. Aborting.');
      return;
    }

    log(`Total Unique PCs found: ${centers.length}`);
    log(`Beginning deep scrape for ${centers.length} centers...`);

    const completedPCIds = finalResults.map(r => r['PC ID']);

    for (let i = 0; i < centers.length; i++) {
      const center = centers[i];

      if (completedPCIds.includes(center.pcId)) {
        const existingRecord = finalResults.find(r => r['PC ID'] === center.pcId);
        if (existingRecord && !existingRecord['Error']) {
          log(`[${i + 1}/${centers.length}] Skipping PC: ${center.pcId} (Already scraped successfully)`);
          continue;
        } else if (existingRecord && existingRecord['Error']) {
          finalResults.splice(finalResults.indexOf(existingRecord), 1);
          // Remove any partial challans for this PC
          challanResults = challanResults.filter(c => c['PC ID'] !== center.pcId);
        }
      }

      log(`[${i + 1}/${centers.length}] Processing PC: ${center.pcId} - ${center.purchaseQty}`);
      if (!center.transportLinkHref) {
        log(`    Skipping PC ${center.pcId} - No transport link found.`);
        finalResults.push({
          'PC ID': center.pcId,
          'Procurement Center Name': center.centerName,
          'कुल खरीदी की मात्रा': center.purchaseQty,
          'HDPE Bags Count': 0,
          'Jute Bags Count': 0,
          'Single Used Jute Bags Count': 0,
          'Total Bags Count': 0,
          'Total पैक्ड मात्रा (Qty)': 0,
          'Luster Loss Details': 'N/A',
          'Match with कुल खरीदी की मात्रा (Yes/No)': center.purchaseQty === 0 ? 'Yes' : 'No',
          'Difference': parseFloat((0 - center.purchaseQty).toFixed(3))
        });
        saveIncrementalResults(finalResults, challanResults);
        continue;
      }

      const centerResult = await processCenter(page, center);
      if (centerResult.error) {
        finalResults.push({ 'PC ID': center.pcId, 'Error': centerResult.error });
      } else {
        finalResults.push(centerResult.summary);
        challanResults.push(...centerResult.challans);
      }

      saveIncrementalResults(finalResults, challanResults);
    }

    log('All centers processed.');

    const erroredPCs = finalResults.filter(r => r['Error']);

    log('========================================================');
    log(`COMPLETED! Extracted data for ${finalResults.length - erroredPCs.length} successful records.`);
    if (erroredPCs.length > 0) {
      log(`WARNING: ${erroredPCs.length} centers failed to scrape completely:`);
      erroredPCs.forEach(r => log(`  - PC ID: ${r['PC ID']} (Reason: ${r['Error']})`));
      log(`Please re-run the scraper (Choose 'Resume') to attempt fetching the missed data.`);
    } else {
      log(`SUCCESS: All data was scraped completely with 0 errors!`);
    }
    log(`JSON: ${RAW_JSON_PATH}`);
    log(`Excel: ${path.join(OUTPUT_DIR, 'beg_analysis_report.xlsx')}`);
    log('========================================================');

  } catch (err) {
    log(`Fatal Error: ${err.message}`);
    console.error(err);
  } finally {
    await browser.close();
  }
}

scrape();
