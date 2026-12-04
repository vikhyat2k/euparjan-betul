/**
 * ============================================================
 * E-Uparjan Full URL Scanner & Health Check (KMS 2026-27)
 * ============================================================
 * Scans ALL District/Reports URLs in scraper/url_registry.json
 * (or key URLs by default) in one authenticated session, records
 * live status + whether ReportViewer/table rows are present, and
 * writes scraper/url_registry.json + scraper/output/url_scan_report.json.
 *
 * Usage:
 *   node health_check.js           (scans all District/Reports URLs in registry)
 *   node health_check.js --fast    (scans only core integrated URLs)
 * ============================================================
 */

const fs = require('fs');
const path = require('path');
const {
  OUTPUT_DIR,
  REGISTRY_PATH,
  log,
  loadRegistry,
  loadUrls,
  navigateWithRetry,
  ensureAuthenticatedSession,
  launchBrowser,
} = require('./lib/portal_core');

async function runHealthCheck() {
  const urls = loadUrls();
  const registry = loadRegistry();
  const fastMode = process.argv.includes('--fast');

  const coreTargets = [
    { key: 'DASHBOARD_URL', label: 'Main Dashboard', url: urls.DASHBOARD_URL },
    { key: 'MAIN_SLOT_URL', label: 'Date-wise Slot Booking', url: urls.MAIN_SLOT_URL },
    { key: 'VERIFY_URL', label: 'Slot Booking Verify', url: urls.VERIFY_URL },
    { key: 'DELETED_SLOTS_URL', label: 'Deleted Slot Details', url: urls.DELETED_SLOTS_URL },
    { key: 'DAILY_PURCHASE_URL', label: 'Daily Purchase (आज तक खरीदी)', url: urls.DAILY_PURCHASE_URL },
    { key: 'CENTER_TYPE_PROC_URL', label: 'Center-Type Wise Procurement', url: urls.CENTER_TYPE_PROC_URL },
    { key: 'PND_URL', label: 'Purchase Not Done (PND)', url: urls.PND_URL },
    { key: 'PROC_URL', label: 'Paddy Recv/Trans/Accept', url: urls.PROC_URL },
    { key: 'READY_TO_TRANSPORT_URL', label: 'Ready To Transport Qty', url: urls.READY_TO_TRANSPORT_URL },
    { key: 'PENDING_TRANSPORT_7D_URL', label: 'Pending Transport > 7 Days', url: urls.PENDING_TRANSPORT_7D_URL },
    { key: 'PENDING_AC_NOTE_URL', label: 'AC Note Pending > 2 Days', url: urls.PENDING_AC_NOTE_URL },
    { key: 'BARDANA_STATUS_URL', label: 'Bardana (Gunny Bag) Status', url: urls.BARDANA_STATUS_URL },
  ];

  const targetMap = new Map(coreTargets.map((t) => [t.url, t]));
  if (!fastMode && Array.isArray(registry.urls)) {
    for (const entry of registry.urls) {
      if (!entry?.url || targetMap.has(entry.url)) continue;
      if (entry.category === 'auth' || entry.url.includes('DistrictLogin.aspx') || entry.url.includes('Change_Password.aspx')) continue;
      if (entry.url.includes('/PPMS2026/')) {
        targetMap.set(entry.url, {
          key: entry.category || 'registry',
          label: entry.purpose || entry.title || entry.url.split('/').pop(),
          url: entry.url,
        });
      }
    }
  }

  const targets = Array.from(targetMap.values());
  log(`Launching browser to scan ${targets.length} portal URLs (${fastMode ? 'fast' : 'full'} mode)...`);
  const browser = await launchBrowser({ headless: false, args: ['--start-maximized'] });

  try {
    const { context, page } = await ensureAuthenticatedSession(browser, urls);
    const today = new Date().toISOString().slice(0, 10);
    const results = [];

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      log(`[${i + 1}/${targets.length}] Scanning: ${target.label} -> ${target.url}`);
      const res = await navigateWithRetry(page, target.url, { retries: 1, timeout: 20000, settleMs: 900 });
      let statusStr = res.ok ? 'valid' : res.errorReason || 'error';
      let hasData = false;
      let tableRows = 0;

      if (res.ok) {
        const probe = await page.evaluate(() => {
          const rows = document.querySelectorAll('table tr').length;
          const inputs = document.querySelectorAll('select, input[type="submit"], input[type="image"], button').length;
          return { rows, inputs };
        }).catch(() => ({ rows: 0, inputs: 0 }));
        tableRows = probe.rows;
        hasData = probe.rows > 3 || probe.inputs > 0;
      }

      results.push({ ...target, status: statusStr, ok: res.ok, tableRows, hasData });

      if (Array.isArray(registry.urls)) {
        const entry = registry.urls.find((u) => u.url === target.url);
        if (entry) {
          entry.status = statusStr;
          entry.lastVerified = today;
        }
      }
    }

    if (registry.summary) {
      registry.summary.lastVerified = today;
    }
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2));

    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const scanReportPath = path.join(OUTPUT_DIR, 'url_scan_report.json');
    fs.writeFileSync(
      scanReportPath,
      JSON.stringify(
        {
          scannedAt: new Date().toISOString(),
          totalScanned: results.length,
          validCount: results.filter((r) => r.ok).length,
          results,
        },
        null,
        2
      )
    );

    log('');
    log('================ URL SCAN SUMMARY ================');
    log(`  Total Scanned: ${results.length} | Working (valid): ${results.filter((r) => r.ok).length}`);
    for (const r of results.filter((x) => x.ok)) {
      log(`  [OK]   ${r.label.slice(0, 42).padEnd(42)} (rows:${r.tableRows})`);
    }
    log('==================================================');
    log(`Saved scan report: ${scanReportPath}`);

    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
}

runHealthCheck().catch((err) => {
  console.error('Health check failed:', err.message);
  process.exit(1);
});
