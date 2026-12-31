/* global process, Buffer */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CENTER_CATEGORIES } from '../src/constants/centerMapping.js';
import {
  VALID_CENTER_CATEGORIES,
  createBaselineRegistry,
  normalizeRegistry,
  getCategoryAtImmediatePriorDate,
} from '../src/utils/centerCategoryRegistry.js';

const MAX_BODY_BYTES = 1024 * 1024;
const REGISTRY_FILENAME = 'center_category_history.json';

function parseEnvFile(filePath) {
  const out = {};
  if (!filePath || !fs.existsSync(filePath)) return out;
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key) out[key] = val;
    }
  } catch {
    // Ignore malformed env file read errors safely
  }
  return out;
}

export function loadSecretConfig({ rootDir = process.cwd(), env = process.env } = {}) {
  const adminEnv = parseEnvFile(path.join(rootDir, 'scraper', '.admin.env'));
  const renderEnv = parseEnvFile(path.join(rootDir, 'scraper', '.render.env'));

  const adminPin = String(env.ADMIN_PIN || adminEnv.ADMIN_PIN || '').trim();
  const syncSecret = String(env.SYNC_SECRET || renderEnv.SYNC_SECRET || '').trim();
  const renderUrl = String(env.RENDER_URL || renderEnv.RENDER_URL || '').trim().replace(/\/$/, '');

  const authModes = [];
  if (adminPin) authModes.push('ADMIN_PIN');
  if (syncSecret) authModes.push('SYNC_SECRET');

  return {
    adminPin,
    syncSecret,
    renderUrl,
    authConfigured: authModes.length > 0,
    authModes,
    renderSyncConfigured: Boolean(renderUrl && syncSecret),
  };
}

function timingSafeCompare(aStr, bStr) {
  const a = Buffer.from(String(aStr || ''), 'utf8');
  const b = Buffer.from(String(bStr || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function authorizeAdminRequest(req, secrets) {
  if (!secrets.authConfigured) {
    return {
      ok: false,
      statusCode: 503,
      error: 'Authorization secret not configured on server (set ADMIN_PIN in scraper/.admin.env or SYNC_SECRET).',
    };
  }
  const headerPin = String(req.headers['x-admin-pin'] || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  const candidates = [secrets.adminPin, secrets.syncSecret].filter(Boolean);
  let matched = false;
  for (const secret of candidates) {
    if (headerPin && timingSafeCompare(headerPin, secret)) matched = true;
    if (bearerToken && timingSafeCompare(bearerToken, secret)) matched = true;
  }

  if (!matched) {
    return { ok: false, statusCode: 401, error: 'Unauthorized: invalid Admin PIN or security token.' };
  }
  return { ok: true };
}

function isLocalLoopbackRequest(req, env = process.env) {
  if (env.RENDER) return false;
  if (req.headers?.['x-forwarded-for']) return false;
  const addr = String(req.socket?.remoteAddress || req.connection?.remoteAddress || '').trim();
  const isLoopbackAddr = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  if (!isLoopbackAddr) return false;
  const rawHost = String(req.headers?.host || '').trim().toLowerCase();
  const hostName = rawHost.startsWith('[')
    ? rawHost.slice(1, rawHost.indexOf(']'))
    : rawHost.split(':')[0];
  return hostName === 'localhost' || hostName === '127.0.0.1' || hostName === '::1';
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('Request payload too large');
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        const err = new Error('Invalid JSON payload');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function readRegistryFromDisk(registryPath, fallbackCategories = CENTER_CATEGORIES) {
  if (!fs.existsSync(registryPath)) {
    return createBaselineRegistry(fallbackCategories);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    return normalizeRegistry(raw, fallbackCategories);
  } catch {
    return createBaselineRegistry(fallbackCategories);
  }
}

function writeRegistryAtomic(registryPath, registry) {
  const dir = path.dirname(registryPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(registryPath)}.tmp.${process.pid}.${Date.now()}`);
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(registry, null, 2), 'utf8');
    fs.renameSync(tmpPath, registryPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

function compareTransitions(a, b) {
  const d = String(a.effectiveDate || '').localeCompare(String(b.effectiveDate || ''));
  if (d !== 0) return d;
  const r = String(a.recordedAt || '').localeCompare(String(b.recordedAt || ''));
  if (r !== 0) return r;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

/**
 * Conflict-safe union merge for center_category_history.json during Render/remote sync.
 */
export function mergeRegistryPayloads(existingRaw, incomingRaw, fallbackCategories = CENTER_CATEGORIES) {
  const existing = normalizeRegistry(existingRaw, fallbackCategories);
  const incoming = normalizeRegistry(incomingRaw, fallbackCategories);

  const centres = { ...existing.centres };
  for (const [pcId, c] of Object.entries(incoming.centres || {})) {
    if (!centres[pcId]) {
      centres[pcId] = c;
    } else {
      centres[pcId] = {
        ...centres[pcId],
        name: c.name || centres[pcId].name,
        initialGodown: c.initialGodown || centres[pcId].initialGodown,
        initialMappedGodowns:
          c.initialMappedGodowns?.length > 0 ? c.initialMappedGodowns : centres[pcId].initialMappedGodowns,
      };
    }
  }

  const byId = new Map();
  for (const t of existing.transitions || []) {
    byId.set(t.id, t);
  }
  for (const t of incoming.transitions || []) {
    const prev = byId.get(t.id);
    if (!prev) {
      byId.set(t.id, t);
      continue;
    }
    // Preserve voided status/voidInfo if either copy voided this record
    if (prev.status === 'voided' && t.status !== 'voided') {
      byId.set(t.id, prev);
    } else if (t.status === 'voided' && prev.status !== 'voided') {
      byId.set(t.id, t);
    } else {
      const prevTs = String(prev.voidInfo?.voidedAt || prev.recordedAt || '');
      const nextTs = String(t.voidInfo?.voidedAt || t.recordedAt || '');
      byId.set(t.id, nextTs >= prevTs ? t : prev);
    }
  }

  const transitions = Array.from(byId.values()).sort(compareTransitions);
  const updatedAt = [existing.updatedAt, incoming.updatedAt].filter(Boolean).sort().pop() || new Date().toISOString();

  return {
    schemaVersion: Math.max(existing.schemaVersion || 1, incoming.schemaVersion || 1),
    season: incoming.season || existing.season || 'KMS 2026-27',
    updatedAt,
    centres,
    transitions,
  };
}

function sanitizeMappedGodowns(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((g) => g && (g.name || g.godownId))
    .map((g) => ({
      godownId: String(g.godownId || '').trim(),
      name: String(g.name || '').trim(),
      distanceKm: Number.isFinite(Number(g.distanceKm)) ? Number(g.distanceKm) : 0,
      weighbridge: String(g.weighbridge || '').trim(),
    }))
    .filter((g) => g.name || g.godownId);
}

/**
 * Creates a request handler for Center Category Registry endpoints (used by server.js & vite.config.js).
 */
export function createCenterRegistryRouter({
  rootDir = process.cwd(),
  outputDir = path.join(rootDir, 'scraper', 'output'),
  env = process.env,
  fallbackCategories = CENTER_CATEGORIES,
} = {}) {
  const registryPath = path.join(outputDir, REGISTRY_FILENAME);

  return async function handleCenterRegistryRequest(req, res) {
    const rawPath = (req.url || '/').split('?')[0];
    const normalizedPath = rawPath.replace(/^\/euparjan(?=\/|$)/, '') || '/';

    if (req.method === 'GET' && normalizedPath === `/scraper/output/${REGISTRY_FILENAME}`) {
      const registry = readRegistryFromDisk(registryPath, fallbackCategories);
      sendJson(res, 200, registry);
      return true;
    }

    if (req.method === 'GET' && normalizedPath === '/api/center-registry') {
      const secrets = loadSecretConfig({ rootDir, env });
      const registry = readRegistryFromDisk(registryPath, fallbackCategories);
      sendJson(res, 200, {
        ok: true,
        authConfigured: secrets.authConfigured,
        authModes: secrets.authModes,
        renderSyncConfigured: secrets.renderSyncConfigured,
        registry,
      });
      return true;
    }

    if (req.method === 'POST' && normalizedPath === '/api/center-transitions') {
      const secrets = loadSecretConfig({ rootDir, env });
      if (!isLocalLoopbackRequest(req, env)) {
        const auth = authorizeAdminRequest(req, secrets);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return true;
        }
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return true;
      }

      const pcId = String(body?.pcId || '').trim();
      const newCategory = String(body?.newCategory || '').trim().toLowerCase();
      const effectiveDate = String(body?.effectiveDate || '').trim();
      const reason = String(body?.reason || '').trim();
      const reasonCode = String(body?.reasonCode || 'OTHER').trim().toUpperCase();
      const relatedGodown = String(body?.relatedGodown || '').trim();
      const remarks = String(body?.remarks || '').trim();
      const authorizedBy = String(body?.authorizedBy || '').trim();
      const authorizationRef = String(body?.authorizationRef || '').trim();
      const portalObservedType = String(body?.portalObservedType || '').trim().toLowerCase() || null;

      if (!pcId || !/^[A-Za-z0-9_-]{3,24}$/.test(pcId)) {
        sendJson(res, 400, { error: 'Valid Centre ID (pcId) is required.' });
        return true;
      }
      if (!VALID_CENTER_CATEGORIES.includes(newCategory)) {
        sendJson(res, 400, { error: `Invalid target category "${newCategory}". Allowed: ${VALID_CENTER_CATEGORIES.join(', ')}` });
        return true;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        sendJson(res, 400, { error: 'Valid effectiveDate in YYYY-MM-DD format is required.' });
        return true;
      }
      if (reason.length < 3) {
        sendJson(res, 400, { error: 'Conversion reason (at least 3 characters) is required.' });
        return true;
      }
      if (authorizedBy.length < 2 || authorizationRef.length < 1) {
        sendJson(res, 400, { error: 'Both authorizedBy and authorizationRef are required for audit trail.' });
        return true;
      }

      const registry = readRegistryFromDisk(registryPath, fallbackCategories);
      const prior = getCategoryAtImmediatePriorDate(pcId, effectiveDate, registry, fallbackCategories);

      if (prior.category === newCategory) {
        sendJson(res, 400, {
          error: `Centre ${pcId} is already classified as "${newCategory}" on ${effectiveDate}.`,
        });
        return true;
      }

      const resolvedName = String(body?.centerName || prior.name || pcId).trim();
      if (!registry.centres[pcId]) {
        const fb = fallbackCategories[pcId] || {};
        registry.centres[pcId] = {
          pcId,
          name: resolvedName,
          initialCategory: prior.initialCategory || prior.category || 'society',
          initialGodown: String(fb.godown || prior.godown || '').trim(),
          initialMappedGodowns: Array.isArray(fb.mappedGodowns) ? fb.mappedGodowns : (prior.mappedGodowns || []),
        };
      }

      const nowIso = new Date().toISOString();
      const transition = {
        id: `tr_${effectiveDate.replace(/-/g, '')}_${pcId}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        pcId,
        centerName: resolvedName,
        previousCategory: prior.category,
        newCategory,
        effectiveDate,
        reasonCode,
        reason,
        relatedGodown,
        mappedGodowns: sanitizeMappedGodowns(body?.mappedGodowns),
        remarks,
        authorizedBy,
        authorizationRef,
        portalObservedType,
        recordedAt: nowIso,
        source: String(body?.source || 'admin_ui').trim(),
        status: 'active',
        voidInfo: null,
      };

      registry.transitions.push(transition);
      registry.transitions.sort(compareTransitions);
      registry.updatedAt = nowIso;

      writeRegistryAtomic(registryPath, registry);
      sendJson(res, 200, { ok: true, transition, registry });
      return true;
    }

    const voidMatch = normalizedPath.match(/^\/api\/center-transitions\/([^/]+)\/void$/);
    if (req.method === 'POST' && voidMatch) {
      const secrets = loadSecretConfig({ rootDir, env });
      const auth = authorizeAdminRequest(req, secrets);
      if (!auth.ok) {
        sendJson(res, auth.statusCode, { error: auth.error });
        return true;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return true;
      }

      const id = decodeURIComponent(voidMatch[1] || '').trim();
      const voidedBy = String(body?.voidedBy || body?.voidBy || '').trim();
      const voidReason = String(body?.voidReason || '').trim();
      if (voidedBy.length < 2 || voidReason.length < 3) {
        sendJson(res, 400, { error: 'voidedBy and voidReason (>= 3 chars) are required.' });
        return true;
      }

      const registry = readRegistryFromDisk(registryPath, fallbackCategories);
      const target = registry.transitions.find((t) => t.id === id);
      if (!target) {
        sendJson(res, 404, { error: `Transition ${id} not found.` });
        return true;
      }
      if (target.status === 'voided') {
        sendJson(res, 400, { error: `Transition ${id} is already voided.` });
        return true;
      }

      const nowIso = new Date().toISOString();
      target.status = 'voided';
      target.voidInfo = {
        voidedAt: nowIso,
        voidedBy,
        voidReason,
      };
      registry.updatedAt = nowIso;

      writeRegistryAtomic(registryPath, registry);
      sendJson(res, 200, { ok: true, transition: target, registry });
      return true;
    }

    if (req.method === 'POST' && normalizedPath === '/api/center-registry/push-render') {
      const secrets = loadSecretConfig({ rootDir, env });
      const auth = authorizeAdminRequest(req, secrets);
      if (!auth.ok) {
        sendJson(res, auth.statusCode, { error: auth.error });
        return true;
      }
      if (!secrets.renderSyncConfigured) {
        sendJson(res, 400, { error: 'RENDER_URL or SYNC_SECRET missing in environment / scraper/.render.env.' });
        return true;
      }

      const registry = readRegistryFromDisk(registryPath, fallbackCategories);
      try {
        const remoteRes = await fetch(`${secrets.renderUrl}/api/sync-output`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${secrets.syncSecret}`,
          },
          body: JSON.stringify({
            files: {
              [REGISTRY_FILENAME]: JSON.stringify(registry, null, 2),
            },
          }),
        });
        const remoteBody = await remoteRes.json().catch(() => ({}));
        if (!remoteRes.ok) {
          sendJson(res, 502, { error: remoteBody?.error || `Render sync failed (${remoteRes.status}).` });
          return true;
        }
        sendJson(res, 200, { ok: true, syncedAt: remoteBody?.syncedAt || new Date().toISOString(), written: remoteBody?.written || [REGISTRY_FILENAME] });
      } catch (err) {
        sendJson(res, 502, { error: `Render sync unreachable: ${err.message}` });
      }
      return true;
    }

    return false;
  };
}
