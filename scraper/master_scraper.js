/**
 * ============================================================
 * E-Uparjan MASTER Scraper — All-in-One Report Suite
 * ============================================================
 * Orchestrates all three scrapers in a single session:
 *   Phase 1 → slot_scraper.js    → slot_raw.json
 *   Phase 2 → recon_scraper.js   → pnd_live.json + procurement_live.json
 *
 * Each sub-scraper handles its own login wait and browser session.
 * Usage: node master_scraper.js
 * ============================================================
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const { cleanupOldOutputs, isNonInteractive } = require('./lib/portal_core');
const OUTPUT_DIR = path.join(__dirname, 'output');

function log(msg) {
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${now}] ${msg}`);
}

function runScript(scriptName) {
  return new Promise((resolve, reject) => {
    log(`\n>>> Launching ${scriptName}...`);
    log('========================================================');

    const child = spawn('node', [path.join(__dirname, scriptName)], {
      cwd: __dirname,
      stdio: 'inherit', // Show output in the same terminal window
    });

    child.on('close', (code) => {
      if (code === 0) {
        log(`>>> ${scriptName} completed successfully.`);
        resolve();
      } else {
        // Don't fail the whole run — log and continue
        log(`>>> WARNING: ${scriptName} exited with code ${code}. Continuing...`);
        resolve();
      }
    });

    child.on('error', (err) => {
      log(`>>> ERROR launching ${scriptName}: ${err.message}`);
      resolve(); // Still continue
    });
  });
}

async function runMasterSync() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  log('============================================================');
  log('  E-Uparjan MASTER SYNC — All-in-One Data Extraction');
  log('============================================================');
  log('');
  log('This will run FOUR scraper phases (reusing your login session):');
  log('  Phase 1: Slot Booking Data (slot_scraper.js)');
  log('  Phase 2: PND + Procurement Data (recon_scraper.js)');
  log('  Phase 3: KMS 2026-27 Additional Reports (kms_reports_scraper.js)');
  log('  Phase 4: Society Transportation & Transporter Data (society_transport_scraper.js)');
  log('');
  log('Each phase will open its own browser window.');
  log('NOTE: If you log in during Phase 1, Phase 2 will usually skip login automatically.');
  log('');

  // ── Phase 1: Slot Booking Scraper ────────────────────────
  log('============================================================');
  log('  PHASE 1 OF 3: SLOT BOOKING DATA');
  log('  A browser window will open. Please log in if prompted.');
  log('============================================================');
  await runScript('slot_scraper.js');

  log('');
  log('------------------------------------------------------------');
  log('  PHASE 1 FINISHED.');
  log('------------------------------------------------------------');
  log('');

  const slotFile = path.join(OUTPUT_DIR, 'slot_raw.json');
  if (fs.existsSync(slotFile)) {
    const data = JSON.parse(fs.readFileSync(slotFile, 'utf8'));
    log(`  Phase 1 Result: ${data.length} centers found in slot_raw.json`);
  } else {
    log('  WARNING: slot_raw.json was not created.');
  }

  await new Promise(r => setTimeout(r, 1500));

  // ── Phase 2: Reconciliation Scraper ──────────────────────
  log('');
  log('============================================================');
  log('  PHASE 2 OF 3: PND + PROCUREMENT DATA (Reusing Session)');
  log('============================================================');
  await runScript('recon_scraper.js');

  await new Promise(r => setTimeout(r, 1500));

  // ── Phase 3: KMS Additional Reports ──────────────────────
  log('');
  log('============================================================');
  log('  PHASE 3 OF 4: KMS 2026-27 ADDITIONAL REPORTS (Reusing Session)');
  log('============================================================');
  await runScript('kms_reports_scraper.js');

  await new Promise(r => setTimeout(r, 1500));

  // ── Phase 4: Society Transportation & Transporter Details ─
  log('');
  log('============================================================');
  log('  PHASE 4 OF 4: SOCIETY TRANSPORTATION & TRANSPORTER DETAILS');
  log('============================================================');
  await runScript('society_transport_scraper.js');

  // Verify outputs
  const pndFile = path.join(OUTPUT_DIR, 'pnd_live.json');
  const procFile = path.join(OUTPUT_DIR, 'procurement_live.json');

  log('');
  log('============================================================');
  log('  MASTER SYNC COMPLETE — OUTPUT SUMMARY');
  log('============================================================');

  if (fs.existsSync(slotFile)) {
    const d = JSON.parse(fs.readFileSync(slotFile, 'utf8'));
    let totalSlots = 0;
    d.forEach(center => {
      if (center.slots && Array.isArray(center.slots)) {
        totalSlots += center.slots.length;
      }
    });
    log(`  [OK] slot_raw.json          - ${d.length} centers (${totalSlots} records scraped)`);
  } else {
    log('  [MISSING] slot_raw.json');
  }

  if (fs.existsSync(pndFile)) {
    const d = JSON.parse(fs.readFileSync(pndFile, 'utf8'));
    log(`  [OK] pnd_live.json          - ${d.length} records`);
  } else {
    log('  [MISSING] pnd_live.json');
  }

  if (fs.existsSync(procFile)) {
    const d = JSON.parse(fs.readFileSync(procFile, 'utf8'));
    let totalCol2 = 0;
    d.forEach(row => {
      if (Array.isArray(row) && row.length > 2) {
        const val = parseFloat(row[2].replace(/,/g, ''));
        if (!isNaN(val)) {
          totalCol2 += val;
        }
      }
    });
    log(`  [OK] procurement_live.json  - ${d.length} records (Total Procurement: ${totalCol2.toFixed(2)})`);
  } else {
    log('  [MISSING] procurement_live.json');
  }

  log('');
  log('  All output files are ready in the "output" folder.');
  cleanupOldOutputs();
  log('  Dashboard will auto-sync the latest files automatically.');
  log('============================================================');
}

runMasterSync().catch(async (err) => {
  console.error('\n========================================================');
  console.error('FATAL ERROR OCCURRED IN MASTER SYNC:');
  console.error(err);
  console.error('========================================================\n');
  
  if (!isNonInteractive()) {
    console.log('Press [Enter] to exit and close this window...');
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await new Promise(resolve => rl.question('', resolve));
    rl.close();
  }
  process.exit(1);
});
