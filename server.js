/* global process, Buffer */
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createCenterRegistryRouter, mergeRegistryPayloads } from './server/centerRegistryApi.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUTPUT_DIR = path.join(ROOT_DIR, 'scraper', 'output');
const REGISTRY_PATH = path.join(ROOT_DIR, 'scraper', 'url_registry.json');
const PORT = parseInt(process.env.PORT || '10000', 10);
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const MAX_SYNC_BODY_BYTES = 15 * 1024 * 1024;
const handleCenterRegistry = createCenterRegistryRouter({ rootDir: ROOT_DIR, outputDir: OUTPUT_DIR });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req) {
  if (!SYNC_SECRET) return false;
  const auth = String(req.headers.authorization || '');
  const expected = `Bearer ${SYNC_SECRET}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseScrapedAtIso() {
  const metaPath = path.join(OUTPUT_DIR, 'scraper_metadata.json');
  if (!fs.existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const raw = String(meta?.scraped_at || '').trim();
    const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?$/i);
    if (m) {
      let hour = parseInt(m[4], 10);
      const ampm = (m[7] || '').toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const isoStr = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${String(hour).padStart(2, '0')}:${m[5]}:${(m[6] || '00').padStart(2, '0')}+05:30`;
      const d = new Date(isoStr);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

function handleScraperStatus(res) {
  const scrapedAtIso = parseScrapedAtIso();
  const files = [];
  if (fs.existsSync(OUTPUT_DIR)) {
    for (const name of fs.readdirSync(OUTPUT_DIR)) {
      if (name.endsWith('.json') && name !== 'state.json') {
        const stat = fs.statSync(path.join(OUTPUT_DIR, name));
        files.push({
          name,
          sizeBytes: stat.size,
          mtimeMs: Math.round(stat.mtimeMs),
          updatedAt: scrapedAtIso || stat.mtime.toISOString(),
        });
      }
    }
  }

  let registrySummary = null;
  if (fs.existsSync(REGISTRY_PATH)) {
    try {
      registrySummary = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')).summary || null;
    } catch {
      registrySummary = null;
    }
  }

  sendJson(res, 200, { files, registrySummary });
}

function handleRemoteSync(req, res) {
  if (!SYNC_SECRET) {
    sendJson(res, 503, { error: 'Remote sync is disabled (SYNC_SECRET not configured).' });
    return;
  }
  if (!isAuthorized(req)) {
    sendJson(res, 401, { error: 'Unauthorized' });
    return;
  }

  let size = 0;
  const chunks = [];
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_SYNC_BODY_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Payload too large' }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const files = body?.files;
      if (!files || typeof files !== 'object') {
        sendJson(res, 400, { error: 'Expected { files: { "<name>.json": <data> } }' });
        return;
      }

      if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
      const written = [];
      for (const [name, content] of Object.entries(files)) {
        const isTopLevel = /^[a-zA-Z0-9_.-]+\.json$/.test(name) && !name.includes('..');
        const isHistoryFile = /^history\/[a-zA-Z0-9_.-]+\.json$/.test(name) && !name.includes('..');
        if ((!isTopLevel && !isHistoryFile) || name === 'state.json') continue;
        const relPath = isHistoryFile ? path.join('history', path.basename(name)) : path.basename(name);
        const safePath = path.join(OUTPUT_DIR, relPath);
        if (!safePath.startsWith(OUTPUT_DIR)) continue;
        if (isHistoryFile) {
          const historyDir = path.join(OUTPUT_DIR, 'history');
          if (!fs.existsSync(historyDir)) fs.mkdirSync(historyDir, { recursive: true });
        }
        const baseName = path.basename(name);
        let serialized;
        if (!isHistoryFile && baseName === 'center_category_history.json') {
          const incomingObj = typeof content === 'string' ? JSON.parse(content) : content;
          const existingObj = fs.existsSync(safePath)
            ? JSON.parse(fs.readFileSync(safePath, 'utf8'))
            : null;
          serialized = JSON.stringify(mergeRegistryPayloads(existingObj, incomingObj), null, 2);
        } else {
          serialized = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
        }
        fs.writeFileSync(safePath, serialized, 'utf8');
        written.push(name);
      }

      sendJson(res, 200, { ok: true, written, syncedAt: new Date().toISOString() });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
  });
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cacheControl });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    if (await handleCenterRegistry(req, res)) return;
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || 'Internal center registry error' });
    }
    return;
  }

  const rawPath = (req.url || '/').split('?')[0];

  if (req.method === 'POST' && (rawPath === '/api/sync-output' || rawPath === '/euparjan/api/sync-output')) {
    handleRemoteSync(req, res);
    return;
  }

  if (rawPath === '/api/scraper-status' || rawPath === '/euparjan/api/scraper-status') {
    handleScraperStatus(res);
    return;
  }

  if (req.method === 'GET' && (rawPath === '/api/probe-portal' || rawPath === '/euparjan/api/probe-portal')) {
    const targetUrl = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx';
    const started = Date.now();
    try {
      const probeRes = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      sendJson(res, 200, {
        reachable: true,
        status: probeRes.status,
        elapsedMs: Date.now() - started,
        location: probeRes.headers.get('location') || null,
        url: targetUrl,
      });
    } catch (err) {
      sendJson(res, 200, {
        reachable: false,
        elapsedMs: Date.now() - started,
        error: err?.cause?.code || err?.name || err?.message || 'Unknown error',
        message: err?.message || '',
        url: targetUrl,
      });
    }
    return;
  }

  const outputMatch = rawPath.match(/^\/(?:euparjan\/)?scraper\/output\/((?:history\/)?[a-zA-Z0-9_.-]+\.json)$/);
  if (outputMatch && !outputMatch[1].includes('..')) {
    const isHistory = outputMatch[1].startsWith('history/');
    const safeName = path.basename(outputMatch[1]);
    if (!isHistory && safeName === 'state.json') {
      sendJson(res, 403, { error: 'Forbidden' });
      return;
    }
    const target = isHistory ? path.join(OUTPUT_DIR, 'history', safeName) : path.join(OUTPUT_DIR, safeName);
    if (!target.startsWith(OUTPUT_DIR) || !fs.existsSync(target)) {
      sendJson(res, 404, { error: 'File not found', file: outputMatch[1] });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    fs.createReadStream(target).pipe(res);
    return;
  }

  // Strip optional /euparjan prefix when resolving static dist assets
  const cleanRel = rawPath.replace(/^\/euparjan(?=\/|$)/, '') || '/';
  const safeRel = path.normalize(cleanRel).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(DIST_DIR, safeRel === '/' ? 'index.html' : safeRel);

  if (candidate.startsWith(DIST_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveFile(res, candidate);
    return;
  }

  // SPA fallback
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) {
    serveFile(res, indexHtml);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Build not found. Run npm run build first.');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Euparjan server listening on http://0.0.0.0:${PORT}`);
});
