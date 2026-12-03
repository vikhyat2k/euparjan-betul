/**
 * ============================================================
 * E-Uparjan Pre-Flight URL Health Check (KMS 2026-27)
 * ============================================================
 * Verifies all integrated & key KMS 2026-27 portal URLs in one
 * authenticated session and updates scraper/url_registry.json.
 *
 * Usage: node health_check.js
 * ============================================================
 */

const fs = require('fs');
const {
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

  const targets = [
    { key: 'DASHBOARD_URL', label: 'Main Dashboard', url: urls.DASHBOARD_URL },
    { key: 'MAIN_SLOT_URL', label: 'Date-wise Slot Booking', url: urls.MAIN_SLOT_URL },
    { key: 'VERIFY_URL', label: 'Slot Booking Verify', url: urls.VERIFY_URL },
    { key: 'DELETED_SLOTS_URL', label: 'Deleted Slot Details', url: urls.DELETED_SLOTS_URL },
    { key: 'DAILY_PURCHASE_URL', label: 'Daily Purchase (आज तक खरीदी)', url: urls.DAILY_PURCHASE_URL },
    { key: 'PND_URL', label: 'Purchase Not Done (PND)', url: urls.PND_URL },
    { key: 'PROC_URL', label: 'Paddy Recv/Trans/Accept', url: urls.PROC_URL },
    { key: 'READY_TO_TRANSPORT_URL', label: 'Ready To Transport Qty', url: urls.READY_TO_TRANSPORT_URL },
    { key: 'PENDING_TRANSPORT_7D_URL', label: 'Pending Transport > 7 Days', url: urls.PENDING_TRANSPORT_7D_URL },
    { key: 'PENDING_AC_NOTE_URL', label: 'AC Note Pending > 2 Days', url: urls.PENDING_AC_NOTE_URL },
    { key: 'BARDANA_STATUS_URL', label: 'Bardana (Gunny Bag) Status', url: urls.BARDANA_STATUS_URL },
  ];

  log('Launching browser for pre-flight URL health check...');
  const browser = await launchBrowser({ headless: false, args: ['--start-maximized'] });

  try {
    const { context, page } = await ensureAuthenticatedSession(browser, urls);
    const today = new Date().toISOString().slice(0, 10);
    const results = [];

    for (const target of targets) {
      log(`Checking [${target.label}] -> ${target.url}`);
      const res = await navigateWithRetry(page, target.url, { retries: 1, timeout: 30000, settleMs: 1000 });
      const statusStr = res.ok ? 'valid' : res.errorReason || 'error';
      results.push({ ...target, status: statusStr, ok: res.ok });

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

    log('');
    log('================ URL HEALTH CHECK SUMMARY ================');
    for (const r of results) {
      log(`  ${r.ok ? '[OK]  ' : '[FAIL]'} ${r.label.padEnd(30)} -> ${r.status}`);
    }
    log('==========================================================');
    log(`Updated ${REGISTRY_PATH}`);

    await context.close().catch(() => {});
  } finally {
    await browser.close().catch(() => {});
  }
}

runHealthCheck().catch((err) => {
  console.error('Health check failed:', err.message);
  process.exit(1);
});
