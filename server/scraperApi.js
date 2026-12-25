/* global process */
import { Buffer } from 'node:buffer';
import { loadSecretConfig, authorizeAdminRequest } from './centerRegistryApi.js';

const MAX_BODY_BYTES = 64 * 1024;
const PREFIXES = ['/api/scraper/', '/euparjan/api/scraper/'];

function extractSubPath(rawUrl) {
  let urlObj;
  try {
    urlObj = new URL(rawUrl || '/', 'http://localhost');
  } catch {
    return null;
  }
  if (urlObj.origin !== 'http://localhost') return null;

  const { pathname } = urlObj;
  for (const prefix of PREFIXES) {
    if (pathname.startsWith(prefix)) {
      const subPath = pathname.slice(prefix.length - 1);
      return { subPath, searchParams: urlObj.searchParams };
    }
  }
  return null;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];

    const fail = (statusCode, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        if (typeof req.pause === 'function') req.pause();
        fail(413, 'Request payload too large');
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        if (!text) {
          settled = true;
          resolve({});
          return;
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          fail(400, 'Invalid JSON payload');
          return;
        }
        settled = true;
        resolve(parsed);
      } catch {
        fail(400, 'Invalid JSON payload');
      }
    });

    req.on('error', () => {
      fail(400, 'Failed to read request body');
    });
  });
}

async function parseBodyOrSendError(req, res) {
  try {
    return await readJsonBody(req);
  } catch (err) {
    const statusCode = err?.statusCode || 400;
    const extraHeaders = statusCode === 413 ? { Connection: 'close' } : {};
    sendJson(res, statusCode, { error: err?.message || 'Invalid JSON payload' }, extraHeaders);
    return null;
  }
}

function sendResult(res, result, fallbackErrorStatus = 400) {
  const statusCode = result?.ok === false ? (result.statusCode || fallbackErrorStatus) : 200;
  sendJson(res, statusCode, result);
}

/**
 * Creates an authenticated request handler for /api/scraper/* and /euparjan/api/scraper/*.
 */
export function createScraperRouter({
  rootDir = process.cwd(),
  env = process.env,
  manager,
  authBridge,
} = {}) {
  return async function handleScraperRequest(req, res) {
    const matched = extractSubPath(req.url);
    if (!matched) return false;

    const secrets = loadSecretConfig({ rootDir, env });
    const auth = authorizeAdminRequest(req, secrets);
    if (!auth.ok) {
      sendJson(res, auth.statusCode, { error: auth.error });
      return true;
    }

    const { subPath, searchParams } = matched;
    const method = req.method || 'GET';

    if (method === 'GET' && subPath === '/status') {
      sendJson(res, 200, {
        ...manager.getStatus(),
        authBridge: authBridge.getPublicState({ includeImage: false }),
      });
      return true;
    }

    if (method === 'GET' && subPath === '/logs') {
      const afterRaw = searchParams.get('after');
      const afterSeq = afterRaw === null || afterRaw === '' ? 0 : Number(afterRaw);
      sendJson(res, 200, manager.getLogs(Number.isFinite(afterSeq) ? afterSeq : 0));
      return true;
    }

    if (method === 'POST' && subPath === '/start') {
      const body = await parseBodyOrSendError(req, res);
      if (!body) return true;
      const result = manager.start(body.jobId, {
        mode: body.mode,
        forceSlot: Boolean(body.forceSlot),
        trigger: 'manual',
      });
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/stop') {
      const result = await manager.stop();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/skip') {
      const result = manager.skipCurrent();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/session/check') {
      const result = await manager.checkSession();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/resume') {
      const result = manager.resume();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/push-render') {
      if (!manager.getCapabilities().renderSyncConfigured) {
        sendJson(res, 400, {
          ok: false,
          error: 'RENDER_URL or SYNC_SECRET missing in environment / scraper/.render.env.',
        });
        return true;
      }
      const result = manager.start('push_render', { trigger: 'manual' });
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/scheduler') {
      const body = await parseBodyOrSendError(req, res);
      if (!body) return true;
      const patch = {};
      if (body.enabled !== undefined) patch.enabled = body.enabled;
      if (body.intervalMinutes !== undefined) patch.intervalMinutes = body.intervalMinutes;
      if (body.cycleType !== undefined) patch.cycleType = body.cycleType;
      if (body.autoPushRender !== undefined) patch.autoPushRender = body.autoPushRender;
      if (body.quietHoursEnabled !== undefined) patch.quietHoursEnabled = body.quietHoursEnabled;
      if (body.quietStart !== undefined) patch.quietStart = body.quietStart;
      if (body.quietEnd !== undefined) patch.quietEnd = body.quietEnd;
      const result = manager.updateScheduler(patch);
      sendResult(res, result);
      return true;
    }

    if (method === 'GET' && subPath === '/auth/state') {
      sendJson(res, 200, authBridge.getPublicState({ includeImage: true }));
      return true;
    }

    if (method === 'POST' && subPath === '/auth/start') {
      const result = await authBridge.startSession();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/auth/refresh') {
      const result = await authBridge.refreshCaptcha();
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/auth/generate-otp') {
      const body = await parseBodyOrSendError(req, res);
      if (!body) return true;
      const result = await authBridge.generateOtp({
        districtValue: body.districtValue,
      });
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/auth/submit') {
      const body = await parseBodyOrSendError(req, res);
      if (!body) return true;
      const submitPayload = {
        districtValue: body.districtValue,
        username: body.username,
        password: body.password,
        captcha: body.captcha,
      };
      if (body.otp !== undefined) submitPayload.otp = body.otp;
      const result = await authBridge.submitLogin(submitPayload);
      sendResult(res, result);
      return true;
    }

    if (method === 'POST' && subPath === '/auth/cancel') {
      const result = await authBridge.cancel();
      sendResult(res, result);
      return true;
    }

    sendJson(res, 404, { error: 'Scraper API route not found.' });
    return true;
  };
}
