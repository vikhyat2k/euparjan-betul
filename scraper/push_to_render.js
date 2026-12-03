/**
 * Push local scraper/output/*.json files directly to your hosted Render.com Euparjan instance.
 *
 * Usage:
 *   set RENDER_URL=https://euparjan-betul.onrender.com
 *   set SYNC_SECRET=<your-render-sync-secret>
 *   node scraper/push_to_render.js
 */
const fs = require('fs');
const path = require('path');

const RENDER_URL = (process.env.RENDER_URL || '').replace(/\/$/, '');
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const OUTPUT_DIR = path.join(__dirname, 'output');

async function main() {
  if (!RENDER_URL || !SYNC_SECRET) {
    console.error('Error: Set RENDER_URL and SYNC_SECRET environment variables first.');
    process.exit(1);
  }

  if (!fs.existsSync(OUTPUT_DIR)) {
    console.error('Error: scraper/output directory not found.');
    process.exit(1);
  }

  const files = {};
  for (const name of fs.readdirSync(OUTPUT_DIR)) {
    if (!name.endsWith('.json') || name === 'state.json') continue;
    files[name] = fs.readFileSync(path.join(OUTPUT_DIR, name), 'utf8');
  }

  const names = Object.keys(files);
  if (names.length === 0) {
    console.log('No JSON files found in scraper/output/.');
    return;
  }

  console.log(`Pushing ${names.length} files to ${RENDER_URL}...`);
  const res = await fetch(`${RENDER_URL}/api/sync-output`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SYNC_SECRET}`,
    },
    body: JSON.stringify({ files }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Failed (${res.status}):`, data);
    process.exit(1);
  }

  console.log('Sync succeeded:', data);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
