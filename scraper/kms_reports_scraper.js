/**
 * ============================================================
 * E-Uparjan KMS 2026-27 Additional Reports Scraper
 * ============================================================
 * Extracts key Paddy KMS 2026-27 reports in one session:
 *   1. Daily Purchase (आज तक खरीदी)
 *   2. Center-Type Wise Procurement — गोदाम स्तरीय (Godown)
 *   3. Center-Type Wise Procurement — समिति स्तरीय (Society)
 *   4. Deleted Slot Details
 *   5. Ready To Transport Quantity
 *   6. Pending Transport > 7 Days
 *   7. AC Note Pending > 2 Days
 *   8. Center-wise Bardana (Gunny Bag) Status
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

function parseAmount(raw) {
  const num = parseFloat(String(raw ?? '').replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : 0;
}

function parseDailyPurchasePaymentTotals(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { payableRs: 0, netPayableRs: 0, paidRs: 0 };
  }

  let payableIdx = -1;
  let netPayableIdx = -1;
  let paidIdx = -1;
  let headerRowIdx = -1;

  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const pIdx = r.findIndex((c) => /खरीदी गई मात्रा के विरुद्ध.*देय राशि/i.test(String(c || '')));
    const nIdx = r.findIndex((c) => /ऋण वसूली के पश्चात.*देय राशि/i.test(String(c || '')));
    const paidI = r.findIndex((c) => /भुगतान की गई राशि.*ऋण वसूली सहित/i.test(String(c || '')));
    if (pIdx !== -1 || paidI !== -1) {
      payableIdx = pIdx;
      netPayableIdx = nIdx;
      paidIdx = paidI;
      headerRowIdx = i;
      break;
    }
  }

  if (payableIdx === -1) payableIdx = 6;
  if (netPayableIdx === -1) netPayableIdx = 7;
  if (paidIdx === -1) paidIdx = 8;

  // Prefer the portal's "योग" / Total row if present
  for (let i = rows.length - 1; i > headerRowIdx; i--) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length <= Math.max(payableIdx, paidIdx)) continue;
    const label = String(r[1] || r[0] || '').trim();
    if (/^(योग|कुल|कुल योग|total|grand total)$/i.test(label)) {
      return {
        payableRs: parseAmount(r[payableIdx]),
        netPayableRs: parseAmount(r[netPayableIdx]),
        paidRs: parseAmount(r[paidIdx]),
      };
    }
  }

  // Fallback: sum individual procurement center rows
  let payableRs = 0;
  let netPayableRs = 0;
  let paidRs = 0;
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length <= Math.max(payableIdx, paidIdx)) continue;
    if (!/\b5\d{7}\b/.test(r.join(' '))) continue;
    payableRs += parseAmount(r[payableIdx]);
    netPayableRs += parseAmount(r[netPayableIdx]);
    paidRs += parseAmount(r[paidIdx]);
  }
  return { payableRs, netPayableRs, paidRs };
}

async function extractDailyPurchaseByCrop(page, url) {
  const crops = [{ value: '2', label: 'धान सादा' }];
  let primaryRows = [];
  let totalPayableRs = 0;
  let totalNetPayableRs = 0;
  let totalPaidRs = 0;
  const perCrop = {};

  for (const crop of crops) {
    const nav = await navigateWithRetry(page, url, { retries: 2, timeout: 60000, settleMs: 1200 });
    if (!nav.ok) continue;

    const radioToday = page.locator('#RadioButton3').first();
    if (await radioToday.count()) {
      const isChecked = await radioToday.isChecked().catch(() => false);
      if (!isChecked) {
        await radioToday.click();
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(400);
      }
    }

    const ddl = page.locator('#ddlDistrict').first();
    if (await ddl.count()) {
      await page.selectOption('#ddlDistrict', crop.value).catch(() => {});
      await page.waitForTimeout(300);
    }

    const btn = page.locator('#Button1').first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page
        .waitForFunction(
          () => Array.from(document.querySelectorAll('table tr')).some((tr) => /\d{8}/.test(tr.innerText || '')),
          { timeout: 15000 }
        )
        .catch(() => {});
      await page.waitForTimeout(2500);
    }

    // Pick the SSRS frame with the most leaf table rows
    let bestRows = [];
    for (const frame of page.frames()) {
      const rows = await frame
        .evaluate(() => {
          const trs = Array.from(document.querySelectorAll('table tr'));
          const out = [];
          for (const tr of trs) {
            if (tr.querySelector('table')) continue;
            const cells = Array.from(tr.querySelectorAll('th,td')).map((c) =>
              (c.innerText || '').replace(/\s+/g, ' ').trim()
            );
            if (cells.length >= 6 && cells.some((c) => c)) out.push(cells);
          }
          return out;
        })
        .catch(() => []);
      if (rows.length > bestRows.length) bestRows = rows;
    }

    const totals = parseDailyPurchasePaymentTotals(bestRows);
    perCrop[crop.value] = {
      label: crop.label,
      rowCount: bestRows.length,
      payableRs: totals.payableRs,
      payableCr: Number((totals.payableRs / 1e7).toFixed(2)),
      netPayableRs: totals.netPayableRs,
      netPayableCr: Number((totals.netPayableRs / 1e7).toFixed(2)),
      paidRs: totals.paidRs,
      paidCr: Number((totals.paidRs / 1e7).toFixed(2)),
    };
    totalPayableRs += totals.payableRs;
    totalNetPayableRs += totals.netPayableRs;
    totalPaidRs += totals.paidRs;
    if (crop.value === '2' || (primaryRows.length === 0 && bestRows.length > 0)) {
      primaryRows = bestRows;
    }
    log(
      `  [Daily Purchase - ${crop.label}] rows=${bestRows.length}, payable=₹${(totals.payableRs / 1e7).toFixed(2)} Cr, paid=₹${(totals.paidRs / 1e7).toFixed(2)} Cr`
    );
  }

  return {
    rows: primaryRows,
    paymentSummary: {
      payableRs: totalPayableRs,
      payableCr: Number((totalPayableRs / 1e7).toFixed(2)),
      netPayableRs: totalNetPayableRs,
      netPayableCr: Number((totalNetPayableRs / 1e7).toFixed(2)),
      paidRs: totalPaidRs,
      paidCr: Number((totalPaidRs / 1e7).toFixed(2)),
      unit: 'Crore',
      source: 'frm_rpt_District_DailyPurchase.aspx',
      payableColumn: 'खरीदी गई मात्रा के विरुद्ध किसानो को देय राशि',
      paidColumn: 'भुगतान की गई राशि (ऋण वसूली सहित)',
      asOf: new Date().toISOString(),
      perCrop,
    },
  };
}

async function runKmsReportsScraper() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const urls = loadUrls();

  const reportSpecs = [
    { id: 'daily_purchase', sheet: 'Daily Purchase', label: 'Daily Purchase (आज तक खरीदी)', url: urls.DAILY_PURCHASE_URL, dailyPurchase: true },
    { id: 'center_type_godown', sheet: 'Godown Level', label: 'Center-Type Procurement (गोदाम स्तरीय)', url: urls.CENTER_TYPE_PROC_URL, centerType: 'G' },
    { id: 'center_type_society', sheet: 'Society Level', label: 'Center-Type Procurement (समिति स्तरीय)', url: urls.CENTER_TYPE_PROC_URL, centerType: 'S' },
    { id: 'deleted_slots', sheet: 'Deleted Slots', label: 'Deleted Slot Details', url: urls.DELETED_SLOTS_URL },
    { id: 'ready_to_transport', sheet: 'Ready To Transport', label: 'Ready To Transport Qty', url: urls.READY_TO_TRANSPORT_URL },
    { id: 'pending_transport_7d', sheet: 'Pending Transport 7d', label: 'Pending Transport > 7 Days', url: urls.PENDING_TRANSPORT_7D_URL },
    { id: 'pending_ac_note_2d', sheet: 'Pending AC Note 2d', label: 'AC Note Pending > 2 Days', url: urls.PENDING_AC_NOTE_URL },
    { id: 'bardana_status', sheet: 'Bardana Status', label: 'Center-wise Bardana Status', url: urls.BARDANA_STATUS_URL },
  ];

  const headless = process.argv.includes('--headless');
  log('Launching browser for KMS 2026-27 Additional Reports...');
  const browser = await launchBrowser({ headless, args: headless ? [] : ['--start-maximized'] });

  const jsonOut = path.join(OUTPUT_DIR, 'kms_reports.json');
  const xlsxOut = path.join(OUTPUT_DIR, 'kms_reports_summary.xlsx');
  let prevBundle = null;
  if (fs.existsSync(jsonOut)) {
    try {
      prevBundle = JSON.parse(fs.readFileSync(jsonOut, 'utf8'));
    } catch {
      prevBundle = null;
    }
  }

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
      const nav = await navigateWithRetry(page, spec.url, { retries: 2, timeout: 60000, settleMs: 2000 });
      if (!nav.ok) {
        log(`  SKIPPED (${nav.errorReason}): ${spec.url}`);
        bundle.reports[spec.id] = { label: spec.label, url: spec.url, status: nav.errorReason, rows: [] };
        continue;
      }

      if (spec.dailyPurchase) {
        const dpRes = await extractDailyPurchaseByCrop(page, spec.url);
        const prevReport = prevBundle?.reports?.[spec.id];
        if (dpRes.rows.length === 0 && Array.isArray(prevReport?.rows) && prevReport.rows.length > 0) {
          log(`  WARNING: 0 rows extracted for ${spec.label}; retaining ${prevReport.rows.length} previous rows.`);
          bundle.reports[spec.id] = {
            ...prevReport,
            status: 'empty_retained_previous',
            staleRetained: true,
          };
          const ws = XLSX.utils.aoa_to_sheet(prevReport.rows);
          XLSX.utils.book_append_sheet(wb, ws, spec.sheet.slice(0, 31));
        } else {
          bundle.reports[spec.id] = {
            label: spec.label,
            url: spec.url,
            status: 'ok',
            rowCount: dpRes.rows.length,
            paymentSummary: dpRes.paymentSummary,
            rows: dpRes.rows,
          };
          const ws = XLSX.utils.aoa_to_sheet(dpRes.rows.length > 0 ? dpRes.rows : [['No rows extracted']]);
          XLSX.utils.book_append_sheet(wb, ws, spec.sheet.slice(0, 31));
        }
        continue;
      }

      if (spec.centerType) {
        const radioToday = page.locator('#RadioButton3').first();
        if (await radioToday.count()) {
          const isChecked = await radioToday.isChecked().catch(() => false);
          if (!isChecked) {
            await radioToday.click();
            await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(400);
          }
        }
        await page.selectOption('#ddlDistrict', spec.centerType).catch(() => {});
        await page.waitForTimeout(400);
        const btn = page.locator('#Button1').first();
        if (await btn.count()) {
          await btn.click();
          await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
          await page.waitForFunction(
            () => Array.from(document.querySelectorAll('table tr')).some((tr) => /\d{8}/.test(tr.innerText || '')),
            { timeout: 15000 }
          ).catch(() => {});
          await page.waitForTimeout(1500);
        }
      } else {
        await tryClickViewReport(page);
      }

      let rows = await extractReportRows(page, spec.label);
      if (spec.centerType && rows.length <= 5) {
        log(`  Retrying ${spec.label} (only ${rows.length} rows extracted)...`);
        await page.waitForTimeout(3000);
        rows = await extractReportRows(page, spec.label);
      }

      const prevReport = prevBundle?.reports?.[spec.id];
      if (rows.length === 0 && Array.isArray(prevReport?.rows) && prevReport.rows.length > 0) {
        log(`  WARNING: 0 rows extracted for ${spec.label}; retaining ${prevReport.rows.length} previous rows.`);
        rows = prevReport.rows;
        bundle.reports[spec.id] = {
          ...prevReport,
          status: 'empty_retained_previous',
          staleRetained: true,
        };
      } else {
        bundle.reports[spec.id] = { label: spec.label, url: spec.url, status: 'ok', rowCount: rows.length, rows };
      }

      const sheetData = rows.length > 0 ? rows : [['No rows extracted']];
      const ws = XLSX.utils.aoa_to_sheet(sheetData);
      XLSX.utils.book_append_sheet(wb, ws, spec.sheet.slice(0, 31));
    }

    const hasAnyFreshRows = Object.values(bundle.reports).some((r) => !r.staleRetained && (r.rows?.length || 0) > 0);
    if (!hasAnyFreshRows && prevBundle?.reports) {
      log('WARNING: All reports returned 0 fresh rows (session likely expired). Preserving existing kms_reports.json.');
      process.exitCode = 1;
    } else {
      fs.writeFileSync(jsonOut, JSON.stringify(bundle, null, 2));
      XLSX.writeFile(wb, xlsxOut);
    }

    log('');
    log('========================================================');
    log('  KMS 2026-27 ADDITIONAL REPORTS EXTRACTION COMPLETE');
    log(`  JSON : ${jsonOut}`);
    log(`  Excel: ${xlsxOut}`);
    log('========================================================');

    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
}

runKmsReportsScraper().catch((err) => {
  console.error('KMS reports scraper failed:', err);
  process.exit(err?.exitCode === 42 ? 42 : 1);
});
