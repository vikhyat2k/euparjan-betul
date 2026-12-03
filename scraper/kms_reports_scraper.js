/**
 * ============================================================
 * E-Uparjan KMS 2026-27 Additional Reports Scraper
 * ============================================================
 * Extracts 5 high-value Paddy KMS 2026-27 reports in one session:
 *   1. Deleted Slot Details
 *   2. Ready To Transport Quantity
 *   3. Pending Transport > 7 Days
 *   4. AC Note Pending > 2 Days
 *   5. Center-wise Bardana (Gunny Bag) Status
 *
 * Outputs:
 *   scraper/output/kms_reports.json
 *   scraper/output/kms_reports_summary.xlsx
 * ============================================================
 */

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const {
  OUTPUT_DIR,
  log,
  loadUrls,
  navigateWithRetry,
  ensureAuthenticatedSession,
  tryClickViewReport,
  extractReportRows,
  launchBrowser,
} = require('./lib/portal_core');

async function runKmsReportsScraper() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const urls = loadUrls();

  const reportSpecs = [
    { id: 'deleted_slots', sheet: 'Deleted Slots', label: 'Deleted Slot Details', url: urls.DELETED_SLOTS_URL },
    { id: 'ready_to_transport', sheet: 'Ready To Transport', label: 'Ready To Transport Qty', url: urls.READY_TO_TRANSPORT_URL },
    { id: 'pending_transport_7d', sheet: 'Pending Transport 7d', label: 'Pending Transport > 7 Days', url: urls.PENDING_TRANSPORT_7D_URL },
    { id: 'pending_ac_note_2d', sheet: 'Pending AC Note 2d', label: 'AC Note Pending > 2 Days', url: urls.PENDING_AC_NOTE_URL },
    { id: 'bardana_status', sheet: 'Bardana Status', label: 'Center-wise Bardana Status', url: urls.BARDANA_STATUS_URL },
  ];

  log('Launching browser for KMS 2026-27 Additional Reports...');
  const browser = await launchBrowser({ headless: false, args: ['--start-maximized'] });

  try {
    const { context, page } = await ensureAuthenticatedSession(browser, urls);
    const bundle = {
      scrapedAt: new Date().toISOString(),
      season: 'KMS 2026-27',
      reports: {},
    };
    const wb = XLSX.utils.book_new();

    for (const spec of reportSpecs) {
      log(`\n--- [${spec.label}] ---`);
      const nav = await navigateWithRetry(page, spec.url, { retries: 2, timeout: 60000, settleMs: 2500 });
      if (!nav.ok) {
        log(`  SKIPPED (${nav.errorReason}): ${spec.url}`);
        bundle.reports[spec.id] = { label: spec.label, url: spec.url, status: nav.errorReason, rows: [] };
        continue;
      }

      await tryClickViewReport(page);
      const rows = await extractReportRows(page, spec.label);
      bundle.reports[spec.id] = { label: spec.label, url: spec.url, status: 'ok', rowCount: rows.length, rows };

      const sheetData = rows.length > 0 ? rows : [['No rows extracted']];
      const ws = XLSX.utils.aoa_to_sheet(sheetData);
      XLSX.utils.book_append_sheet(wb, ws, spec.sheet.slice(0, 31));
    }

    const jsonOut = path.join(OUTPUT_DIR, 'kms_reports.json');
    const xlsxOut = path.join(OUTPUT_DIR, 'kms_reports_summary.xlsx');
    fs.writeFileSync(jsonOut, JSON.stringify(bundle, null, 2));
    XLSX.writeFile(wb, xlsxOut);

    log('');
    log('========================================================');
    log('  KMS 2026-27 ADDITIONAL REPORTS COMPLETE');
    log(`  JSON : ${jsonOut}`);
    log(`  Excel: ${xlsxOut}`);
    log('========================================================');

    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
}

runKmsReportsScraper().catch((err) => {
  console.error('KMS reports scraper failed:', err.message);
  process.exit(1);
});
