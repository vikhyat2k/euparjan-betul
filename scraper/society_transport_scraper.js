/**
 * ============================================================
 * E-Uparjan Society-Level Transportation & Transporter Scraper
 * ============================================================
 * Source: frm_rpt_CenterTypeWise_procurD.aspx
 * Selection:
 *   - उपार्जन स्थल का प्रकार: समिति स्तरीय (ddlDistrict = 'S')
 *   - रिपोर्ट का प्रकार: आज तक (#RadioButton3)
 *
 * Visits every society's TC/HC Quantity drill-through link individually,
 * traverses all paginated pages ("अनाज परिवहन एवं परिवहनकर्ता की जानकारी"),
 * resolves merged rowspan/colspan cells across 22 columns, reconciles totals,
 * and saves deduplicated DB JSON + Excel workbook.
 *
 * Outputs:
 *   scraper/output/society_transport_db.json
 *   scraper/output/society_transport_report.xlsx
 * ============================================================
 */

const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const {
  OUTPUT_DIR,
  log,
  loadUrls,
  navigateWithRetry,
  ensureAuthenticatedSession,
  inspectPortalPage,
  waitForReportReady,
  advanceReportPage,
  launchBrowser,
} = require('./lib/portal_core');
const {
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  mergeSocietyTransportDatabase,
} = require('./lib/society_transport_db');

const DB_JSON_PATH = path.join(OUTPUT_DIR, 'society_transport_db.json');
const REPORT_XLSX_PATH = path.join(OUTPUT_DIR, 'society_transport_report.xlsx');
const MAX_DETAIL_PAGES = 50;

/**
 * Loads the parent CenterTypeWise report filtered to "समिति स्तरीय" + "आज तक".
 */
async function loadParentSocietyReport(page, reportUrl, targetParentPage = 1) {
  const nav = await navigateWithRetry(page, reportUrl, { retries: 2, timeout: 60000, settleMs: 1500 });
  if (!nav.ok) {
    throw new Error(`Navigation failed (${nav.errorReason})`);
  }

  const radioToday = page.locator('#RadioButton3').first();
  if (await radioToday.count()) {
    const isChecked = await radioToday.isChecked().catch(() => false);
    if (!isChecked) {
      await radioToday.click();
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(400);
      const radioState = await inspectPortalPage(page);
      if (!radioState.ok) {
        throw new Error(`Session/portal interrupted on period selection (${radioState.errorReason})`);
      }
    }
  }

  await page.selectOption('#ddlDistrict', 'S');
  await page.waitForTimeout(400);

  const btn = page.locator('#Button1').first();
  if (await btn.count()) {
    await btn.click();
    await waitForReportReady(page, 25000);
    const submitState = await inspectPortalPage(page);
    if (!submitState.ok) {
      throw new Error(`Session/portal interrupted submitting parent report (${submitState.errorReason})`);
    }
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('iframe')).length > 0 ||
        Array.from(document.querySelectorAll('table tr')).some((tr) => /\d{8}/.test(tr.innerText || '')),
      { timeout: 20000 }
    ).catch(() => {});
    await page.waitForTimeout(1500);
  }

  for (let p = 1; p < targetParentPage; p++) {
    const adv = await advanceReportPage(page, null, { timeoutMs: 25000 });
    if (!adv.moved) {
      throw new Error(`Failed to navigate to parent report page ${targetParentPage} (stopped at page ${p}: ${adv.reason})`);
    }
  }
}

/**
 * Finds the SSRS report frame containing society rows & drillthrough links.
 */
async function findReportAreaFrame(page, predicateFn) {
  for (const fr of page.frames()) {
    const matched = await fr.evaluate(predicateFn).catch(() => false);
    if (matched) return fr;
  }
  return null;
}

/**
 * Discovers all society rows across all pages of the parent CenterTypeWise table.
 */
async function discoverAllSocieties(page, reportUrl) {
  await loadParentSocietyReport(page, reportUrl, 1);

  const byPcId = new Map();
  const MAX_PARENT_PAGES = 10;
  for (let parentPage = 1; parentPage <= MAX_PARENT_PAGES; parentPage++) {
    const reportFrame = await findReportAreaFrame(page, () =>
      Boolean(document.querySelector('a[onclick*="103iT0R0R0x"]')) ||
      /\d{8}/.test(document.body?.innerText || '')
    );
    if (!reportFrame) {
      throw new Error(`Parent SSRS society report frame not found on page ${parentPage}`);
    }

    const extracted = await reportFrame.evaluate(() => {
      const trs = Array.from(document.querySelectorAll('table tr'));
      const found = [];
      for (const tr of trs) {
        if (tr.querySelector('table')) continue;
        const text = (tr.innerText || '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const cells = Array.from(tr.querySelectorAll('th,td')).map((c) => (c.innerText || '').replace(/\s+/g, ' ').trim());
        if (cells.slice(0, 3).some((c) => /^(Total|Grand Total|योग|कुल)$/i.test(c))) continue;
        const codeMatch = text.match(/(\d{8})(?:\s|$|,|])/);
        if (!codeMatch) continue;
        const tcAnchor = tr.querySelector('a[onclick*="103iT0R0R0x"]');
        const acAnchor = tr.querySelector('a[onclick*="107iT0R0R0x"]');
        const onclick = tcAnchor ? (tcAnchor.getAttribute('onclick') || '') : '';
        const actionMatch = onclick.match(/ActionHandler\(\s*'Drillthrough'\s*,\s*'([^']+)'\s*\)/i);
        const socIdx = cells.findIndex((c) => c.includes(codeMatch[1]));
        const socCell = socIdx >= 0 ? cells[socIdx] : text;
        const fallbackTcCell = socIdx >= 0 && cells[socIdx + 4] ? cells[socIdx + 4] : '0';

        found.push({
          pcId: codeMatch[1],
          societyName: socCell,
          expectedTcHcText: tcAnchor ? (tcAnchor.innerText || '').trim() : fallbackTcCell,
          expectedAcText: acAnchor ? (acAnchor.innerText || '').trim() : '0',
          drillthroughAction: actionMatch ? actionMatch[1] : null,
        });
      }
      return found;
    });

    for (const item of extracted) {
      if (!byPcId.has(item.pcId)) {
        const parseNum = (s) => parseFloat(String(s || '0').replace(/,/g, '')) || 0;
        const expectedTcHcQtl = parseNum(item.expectedTcHcText);
        byPcId.set(item.pcId, {
          pcId: item.pcId,
          societyName: item.societyName,
          expectedTcHcQtl,
          expectedAcQtl: parseNum(item.expectedAcText),
          drillthroughAction: item.drillthroughAction,
          missingDrillthroughLink: expectedTcHcQtl > 0 && !item.drillthroughAction,
          parentPage,
        });
      }
    }

    const adv = await advanceReportPage(page, reportFrame, { timeoutMs: 20000 });
    if (!adv.moved) {
      if (adv.reason !== 'last_page' && adv.reason !== 'button_disabled') {
        throw new Error(`Parent society pagination failed at page ${parentPage} (${adv.reason})`);
      }
      if (adv.currentPage !== null && adv.totalPages !== null && adv.currentPage < adv.totalPages) {
        throw new Error(`Parent society pagination stopped prematurely at page ${adv.currentPage}/${adv.totalPages}`);
      }
      break;
    }
    if (parentPage === MAX_PARENT_PAGES) {
      throw new Error(`Parent society report exceeded maximum supported pages (${MAX_PARENT_PAGES})`);
    }
  }

  const list = Array.from(byPcId.values());
  if (list.length === 0) {
    throw new Error('Zero society centers discovered on frm_rpt_CenterTypeWise_procurD.aspx');
  }
  return list;
}

/**
 * Extracts raw <table> cell descriptors (preserving rowSpan/colSpan) from the active drill-through page.
 */
async function extractTransportTableDescriptors(page) {
  let dataFrame = null;
  for (let attempt = 0; attempt < 25; attempt++) {
    dataFrame = await findReportAreaFrame(page, () => {
      const txt = document.body?.innerText || '';
      return txt.includes('ट्रक चालान क्रमाँक') || txt.includes('अनाज परिवहन एवं परिवहनकर्ता की जानकारी');
    });
    if (dataFrame) break;
    await page.waitForTimeout(500);
  }
  if (!dataFrame) {
    return { frame: null, descriptors: [] };
  }

  const descriptors = await dataFrame.evaluate(() => {
    const tables = Array.from(document.querySelectorAll('table')).filter((t) => {
      const ownTrs = Array.from(t.children).flatMap((c) =>
        c.tagName === 'TBODY' || c.tagName === 'THEAD'
          ? Array.from(c.children)
          : c.tagName === 'TR'
            ? [c]
            : []
      );
      return ownTrs.length > 2 && ownTrs.some((tr) => /जहा परिवहन किया गया/.test(tr.innerText || ''));
    });

    const targetTable = tables[tables.length - 1];
    if (!targetTable) return [];

    const trs = Array.from(
      targetTable.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr')
    );
    return trs.map((tr) =>
      Array.from(tr.children)
        .filter((el) => el.tagName === 'TD' || el.tagName === 'TH')
        .map((cell) => ({
          text: (cell.innerText || '').replace(/\s+/g, ' ').trim(),
          rowSpan: parseInt(cell.getAttribute('rowspan') || '1', 10) || 1,
          colSpan: parseInt(cell.getAttribute('colspan') || '1', 10) || 1,
        }))
    );
  });

  return { frame: dataFrame, descriptors };
}

/**
 * Extracts every page of a single society's "अनाज परिवहन एवं परिवहनकर्ता की जानकारी" report.
 */
async function scrapeSocietyTransportDetails(page, urls, soc, runId) {
  const challanMap = new Map();
  let pagesScraped = 0;

  await loadParentSocietyReport(page, urls.CENTER_TYPE_PROC_URL, soc.parentPage);

  let clicked = false;
  for (const fr of page.frames()) {
    clicked = await fr.evaluate((action) => {
      const a = document.querySelector(`a[onclick*="${action}"]`);
      if (!a) return false;
      a.click();
      return true;
    }, soc.drillthroughAction).catch(() => false);
    if (clicked) break;
  }

  if (!clicked) {
    throw new Error(`Drillthrough link ${soc.drillthroughAction} not found for ${soc.pcId}`);
  }

  await waitForReportReady(page, 25000);
  const pageState = await inspectPortalPage(page);
  if (!pageState.ok) {
    throw new Error(`Portal interrupted after drillthrough (${pageState.errorReason})`);
  }

  for (let p = 1; p <= MAX_DETAIL_PAGES; p++) {
    const extractedAt = new Date().toISOString();
    const { frame, descriptors } = await extractTransportTableDescriptors(page);
    if (!frame || descriptors.length === 0) {
      throw new Error(`Detail table not rendered on page ${p} for ${soc.pcId}`);
    }

    const grid = resolveGridFromDescriptors(descriptors);
    const parsed = parseChallanRowsFromGrid(grid, {
      pcId: soc.pcId,
      societyName: soc.societyName,
      pageNumber: p,
      drillthroughAction: soc.drillthroughAction,
      sourceUrl: urls.CENTER_TYPE_PROC_URL,
      runId,
      extractedAt,
    });

    for (const ch of parsed) {
      if (!challanMap.has(ch.recordKey)) {
        challanMap.set(ch.recordKey, ch);
      }
    }
    pagesScraped = p;

    const adv = await advanceReportPage(page, frame, { timeoutMs: 25000 });
    if (!adv.moved) {
      if (adv.currentPage !== null && adv.totalPages !== null && adv.currentPage < adv.totalPages) {
        throw new Error(`Pagination stopped prematurely at page ${adv.currentPage}/${adv.totalPages} (${adv.reason})`);
      }
      if (adv.reason === 'last_page' || adv.reason === 'button_disabled') {
        break;
      }
      throw new Error(`Pagination stopped unexpectedly at page ${p} (${adv.reason})`);
    }
    if (p === MAX_DETAIL_PAGES) {
      throw new Error(`Detail pagination exceeded max limit (${MAX_DETAIL_PAGES}) for ${soc.pcId}`);
    }
  }

  return {
    pagesScraped,
    challans: Array.from(challanMap.values()),
  };
}

/**
 * Generates the multi-sheet Excel backup workbook from the normalized DB.
 */
function writeExcelWorkbook(db, filePath) {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['Metric', 'Value'],
    ['Season', db.metadata.season],
    ['District', db.metadata.district],
    ['Source URL', db.metadata.sourceUrl],
    ['Selection', `${db.metadata.centerType} / ${db.metadata.reportType}`],
    ['Last Extracted At', db.metadata.lastExtractedAt],
    ['Run Status', db.metadata.status],
    ['Reconciled All', db.metadata.reconciledAll ? 'YES' : 'NO'],
    ['Total Societies Tracked', db.metadata.counts.societies],
    ['Total Transporters', db.metadata.counts.transporters],
    ['Total Challans', db.metadata.counts.challans],
    ['Unique Vehicles', db.metadata.counts.vehicles],
    ['Unique Godowns', db.metadata.counts.godowns],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Summary');

  const socRows = Object.values(db.societies || {}).map((s) => ({
    'PC ID': s.pcId,
    Society: s.name,
    'Portal TC/HC (Qtl)': s.parentExpectedQtyQtl,
    'Extracted TC/HC (Qtl)': s.extractedQtyQtl,
    'Diff (Qtl)': s.qtyDiffQtl,
    'Extracted AC (Qtl)': s.extractedAcQtl,
    Bags: s.extractedBags,
    Challans: s.challanCount,
    'Pages Scraped': s.pagesScraped,
    Reconciled: s.reconciled ? 'YES' : 'NO',
    Status: s.status,
    Error: s.error || '',
    'Last Extracted': s.lastExtractedAt || s.lastAttemptAt || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(socRows.length ? socRows : [{}]), 'Society_Wise');

  const trRows = (db.transporters || []).map((t) => ({
    Transporter: t.name,
    Challans: t.challanCount,
    'Total Qty (Qtl)': t.totalQtyQtl,
    'Total AC Qty (Qtl)': t.totalAcQtl,
    'Total Bags': t.totalBags,
    'Vehicles Count': (t.vehicles || []).length,
    'Vehicles List': (t.vehicles || []).join(', '),
    'Societies Count': (t.societies || []).length,
    'Godowns Served': (t.godowns || []).join(', '),
    'First Date': t.firstDateIso || '',
    'Last Date': t.lastDateIso || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trRows.length ? trRows : [{}]), 'Transporter_Wise');

  const tmRows = Object.values(db.truckMaster || {})
    .sort((a, b) => (b.maxTripQtyQtl || 0) - (a.maxTripQtyQtl || 0) || (b.totalQtyQtl || 0) - (a.totalQtyQtl || 0))
    .map((t) => ({
      'Vehicle No': t.vehicleNo,
      'Capacity Class': t.capacityClass,
      'Max Challan Wt (Qtl)': t.maxChallanQtyQtl,
      'Max Challan Bags': t.maxChallanBags,
      'Max Trip Wt (Qtl)': t.maxTripQtyQtl,
      'Max Trip Bags': t.maxTripBags,
      'Avg Trip Wt (Qtl)': t.avgTripQtyQtl,
      Trips: t.tripCount,
      Challans: t.challanCount,
      'Days Active': t.daysActive,
      'Total Lifted (Qtl)': t.totalQtyQtl,
      'Total AC (Qtl)': t.totalAcQtl,
      'Total Bags': t.totalBags,
      Transporter: t.transporterName || '',
      Societies: (t.societies || []).join(', '),
      Godowns: (t.godowns || []).join(', '),
      'First Seen': t.firstSeenAt,
      'Last Seen': t.lastSeenAt,
      New: t.isNewInLastRun ? 'NEW' : '',
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tmRows.length ? tmRows : [{}]), 'Truck_Master');

  const dateRows = (db.dailySummary || []).map((d) => ({
    'Date (ISO)': d.dateIso,
    'Portal Date': d.dateDisplay,
    Challans: d.challans,
    'Dispatched Qty (Qtl)': d.qtyQtl,
    'AC Accepted (Qtl)': d.acQtl,
    Bags: d.bags,
    'Active Societies': d.societyCount,
    'Unique Vehicles': d.vehicleCount,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dateRows.length ? dateRows : [{}]), 'Date_Wise');

  const chRows = (db.challans || []).map((c) => ({
    'PC ID': c.pcId,
    Society: c.societyName,
    'परिवहन दिनांक (ISO)': c.transportDateIso || '',
    'परिवहन दिनांक': c.transportDateRaw,
    'परिवहनकर्ता का नाम': c.transporterName,
    'ट्रक चालान क्रमाँक': c.challanNo,
    'जारी क्रमाँक': c.issueNo,
    'गाडी क्रमाँक': c.vehicleNo,
    'ड्रईवर का नाम': c.driverName,
    'Godown Type': c.godownType,
    'जारी गोदाम': c.issuedGodown,
    'गोदाम (प्राप्त)': c.receivedGodown,
    वस्तु: c.commodity,
    'मात्रा (Qtl)': c.quantityQtl,
    बोरी: c.bags,
    'स्वीकृति पत्र नं.': c.acNoteNo,
    'स्वीकृत मात्रा (Qtl)': c.acceptedQtyQtl,
    'अस्वीकृत मात्रा (Qtl)': c.rejectedQtyQtl,
    'वेब्रिज': c.weighbridgeName,
    'भरी गाडी वज़न': c.loadedWeight,
    'ख़ाली गाडी वज़न': c.emptyWeight,
    'WHR मात्रा': c.whrQty,
    Page: c.sourceRef?.pageNumber || '',
    'First Seen': c.firstSeenAt,
    'Last Seen': c.lastSeenAt,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chRows.length ? chRows : [{}]), 'All_Challans');

  const latestLog = (db.extractionLogs || [])[db.extractionLogs.length - 1];
  const logRows = (latestLog?.perSocietyResults || []).map((r) => ({
    RunId: latestLog.runId,
    FinishedAt: latestLog.finishedAt,
    PC_ID: r.pcId,
    Society: r.societyName,
    Status: r.status,
    Pages: r.pagesScraped,
    Challans: r.challanCount,
    ExpectedQtyQtl: r.expectedQtyQtl,
    ExtractedQtyQtl: r.extractedQtyQtl,
    Reconciled: r.reconciled ? 'YES' : 'NO',
    Error: r.error || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows.length ? logRows : [{}]), 'Extraction_Logs');

  XLSX.writeFile(wb, filePath);
}

async function runSocietyTransportScraper() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const urls = loadUrls();
  const headless = process.argv.includes('--headless');
  const runId = `tr_${Date.now()}`;
  const startedAt = new Date().toISOString();

  let existingDb = null;
  if (fs.existsSync(DB_JSON_PATH)) {
    try {
      existingDb = JSON.parse(fs.readFileSync(DB_JSON_PATH, 'utf8'));
    } catch (err) {
      log(`Warning: Could not parse existing ${DB_JSON_PATH} (${err.message}); starting fresh DB.`);
    }
  }

  log('Launching browser for Society-Level Transportation & Transporter Scraper...');
  const browser = await launchBrowser({ headless, args: headless ? [] : ['--start-maximized'] });

  try {
    const { context, page } = await ensureAuthenticatedSession(browser, urls);

    log('Discovering all समिति स्तरीय societies on frm_rpt_CenterTypeWise_procurD.aspx...');
    const societies = await discoverAllSocieties(page, urls.CENTER_TYPE_PROC_URL);
    log(`Discovered ${societies.length} society center(s).`);

    const perSocietyResults = [];
    for (let i = 0; i < societies.length; i++) {
      const soc = societies[i];
      log(`\n[${i + 1}/${societies.length}] ${soc.pcId} (Expected TC/HC: ${soc.expectedTcHcQtl} Qtl)`);

      if (soc.missingDrillthroughLink) {
        log(`  -> FAILED for ${soc.pcId}: Non-zero TC/HC (${soc.expectedTcHcQtl} Qtl) without drillthrough link.`);
        perSocietyResults.push({
          pcId: soc.pcId,
          societyName: soc.societyName,
          expectedTcHcQtl: soc.expectedTcHcQtl,
          expectedAcQtl: soc.expectedAcQtl,
          pagesScraped: 0,
          status: 'failed',
          error: 'missing_drillthrough_link_for_nonzero_qty',
          challans: [],
        });
        continue;
      }

      if (soc.expectedTcHcQtl <= 0 || !soc.drillthroughAction) {
        log(`  -> Skipped (0 TC/HC Quantity / no drill-through link).`);
        perSocietyResults.push({
          pcId: soc.pcId,
          societyName: soc.societyName,
          expectedTcHcQtl: soc.expectedTcHcQtl,
          expectedAcQtl: soc.expectedAcQtl,
          pagesScraped: 0,
          status: 'skipped_zero_qty',
          challans: [],
        });
        continue;
      }

      let lastErr = null;
      let successPayload = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          successPayload = await scrapeSocietyTransportDetails(page, urls, soc, runId);
          break;
        } catch (err) {
          lastErr = err;
          log(`  Attempt ${attempt}/2 failed for ${soc.pcId}: ${err.message}`);
          if (attempt < 2) {
            await page.waitForTimeout(1500);
          }
        }
      }

      if (successPayload) {
        const qtySum = successPayload.challans.reduce((acc, c) => acc + c.quantityQtl, 0);
        log(
          `  -> Extracted ${successPayload.challans.length} challan(s) across ${successPayload.pagesScraped} page(s) ` +
          `(Sum: ${qtySum.toFixed(2)} Qtl vs Parent: ${soc.expectedTcHcQtl.toFixed(2)} Qtl)`
        );
        perSocietyResults.push({
          pcId: soc.pcId,
          societyName: soc.societyName,
          expectedTcHcQtl: soc.expectedTcHcQtl,
          expectedAcQtl: soc.expectedAcQtl,
          pagesScraped: successPayload.pagesScraped,
          status: 'ok',
          challans: successPayload.challans,
        });
      } else {
        log(`  -> FAILED for ${soc.pcId}: ${lastErr?.message || 'unknown error'} (prior records retained if cached).`);
        perSocietyResults.push({
          pcId: soc.pcId,
          societyName: soc.societyName,
          expectedTcHcQtl: soc.expectedTcHcQtl,
          expectedAcQtl: soc.expectedAcQtl,
          pagesScraped: 0,
          status: 'failed',
          error: lastErr?.message || 'extraction_failed',
          challans: [],
        });
      }
    }

    const finishedAt = new Date().toISOString();
    const nextDb = mergeSocietyTransportDatabase(existingDb, {
      runId,
      startedAt,
      finishedAt,
      sourceUrl: urls.CENTER_TYPE_PROC_URL,
      perSocietyResults,
    });

    const tmpPath = `${DB_JSON_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextDb, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_JSON_PATH);
    writeExcelWorkbook(nextDb, REPORT_XLSX_PATH);

    log('');
    log('========================================================');
    log('  SOCIETY TRANSPORTATION EXTRACTION COMPLETE');
    log(`  Status       : ${nextDb.metadata.status} (Reconciled: ${nextDb.metadata.reconciledAll})`);
    log(`  Societies    : ${nextDb.metadata.counts.societies}`);
    log(`  Challans     : ${nextDb.metadata.counts.challans}`);
    log(`  Transporters : ${nextDb.metadata.counts.transporters}`);
    log(`  Vehicles     : ${nextDb.metadata.counts.vehicles}`);
    log(`  JSON DB      : ${DB_JSON_PATH}`);
    log(`  Excel Export : ${REPORT_XLSX_PATH}`);
    log('========================================================');

    await context.close().catch(() => {});
    if (nextDb.metadata.status === 'failed') {
      process.exitCode = 1;
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

if (require.main === module) {
  runSocietyTransportScraper().catch((err) => {
    console.error('Society transport scraper failed:', err);
    process.exit(1);
  });
}

module.exports = { runSocietyTransportScraper, writeExcelWorkbook };
