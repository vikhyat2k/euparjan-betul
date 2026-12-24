/**
 * Push local scraper/output/*.json files directly to your hosted Render.com Euparjan instance.
 * Automatically reads scraper/.render.env if RENDER_URL / SYNC_SECRET are not set in environment.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');

const OUTPUT_DIR = path.join(__dirname, 'output');
const ENV_FILE = path.join(__dirname, '.render.env');

function loadRenderEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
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

async function main() {
  loadRenderEnv();
  const RENDER_URL = (process.env.RENDER_URL || '').replace(/\/$/, '');
  const SYNC_SECRET = process.env.SYNC_SECRET || '';

  if (!RENDER_URL || !SYNC_SECRET) {
    console.log('[Render Sync] Skipped: RENDER_URL or SYNC_SECRET not configured in scraper/.render.env.');
    return;
  }

  if (!fs.existsSync(OUTPUT_DIR)) {
    console.error('[Render Sync] Error: scraper/output directory not found.');
    process.exit(1);
  }

  const files = {};
  for (const name of fs.readdirSync(OUTPUT_DIR)) {
    if (!name.endsWith('.json') || name === 'state.json') continue;
    files[name] = fs.readFileSync(path.join(OUTPUT_DIR, name), 'utf8');
  }

  // Also include historical daily snapshots (scraper/output/history/*.json) for Render As-On picker
  const historyDir = path.join(OUTPUT_DIR, 'history');
  if (fs.existsSync(historyDir) && fs.statSync(historyDir).isDirectory()) {
    for (const name of fs.readdirSync(historyDir)) {
      if (!name.endsWith('.json')) continue;
      files[`history/${name}`] = fs.readFileSync(path.join(historyDir, name), 'utf8');
    }
  }

  const names = Object.keys(files);
  if (names.length === 0) {
    console.log('[Render Sync] No JSON files found in scraper/output/.');
    return;
  }

  console.log(`[Render Sync] Pushing ${names.length} files to ${RENDER_URL}...`);
  const payload = JSON.stringify({ files, sourceHost: os.hostname() });
  const gzBody = zlib.gzipSync(Buffer.from(payload, 'utf8'));
  const res = await fetch(`${RENDER_URL}/api/sync-output`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      Authorization: `Bearer ${SYNC_SECRET}`,
    },
    body: gzBody,
    signal: AbortSignal.timeout(60000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[Render Sync] Failed (${res.status}):`, data);
    process.exit(1);
  }

  console.log(`[Render Sync] Uploaded ${data.written?.length || names.length} files at ${data.syncedAt}`);
}

main().catch((err) => {
  console.error('[Render Sync] Error:', err.message || err);
  process.exit(1);
});
