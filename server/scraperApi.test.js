import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createScraperRouter } from './scraperApi.js';

function startTestServer(router) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const handled = await router(req, res);
      if (!handled) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('FALLTHROUGH');
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function closeServer(srv) {
  return new Promise((resolve) => srv.close(() => resolve()));
}

function createStubManager(overrides = {}) {
  const calls = {
    getStatus: 0,
    getLogs: [],
    start: [],
    stop: 0,
    resume: 0,
    updateScheduler: [],
  };

  let capabilities = {
    enabled: true,
    disabledReason: null,
    chromePathConfigured: true,
    chromePathExists: true,
    isTermux: false,
    platform: 'linux',
    nodeVersion: 'v20.0.0',
    renderSyncConfigured: true,
  };

  const manager = {
    getCapabilities: () => capabilities,
    setCapabilities: (next) => {
      capabilities = { ...capabilities, ...next };
    },
    getStatus: () => {
      calls.getStatus += 1;
      return {
        capabilities,
        state: 'idle',
        currentJob: null,
        trigger: null,
        startedAt: null,
        remainingQueue: [],
        pausedJob: null,
        failedJobs: [],
        notification: null,
        scheduler: {
          enabled: false,
          intervalMinutes: 60,
          cycleType: 'fast_cycle',
          autoPushRender: true,
        },
        session: { hasStateFile: true, stateUpdatedAt: '2026-12-24T06:00:00.000Z' },
        lastRun: null,
        lastPush: null,
        logCount: 2,
      };
    },
    getLogs: (afterSeq = 0) => {
      calls.getLogs.push(afterSeq);
      return {
        lines: [{ seq: 6, ts: '2026-12-24T07:00:00.000Z', stream: 'stdout', text: 'line 6' }],
        nextSeq: 6,
      };
    },
    start: (jobId, opts = {}) => {
      calls.start.push({ jobId, opts });
      if (jobId === 'unknown_job') {
        return { ok: false, statusCode: 400, error: `Unknown jobId: ${jobId}`, state: 'idle' };
      }
      if (jobId === 'busy_job') {
        return { ok: false, statusCode: 409, error: 'A scraper job is already running.', state: 'running' };
      }
      return { ok: true, state: 'running', jobId };
    },
    stop: async () => {
      calls.stop += 1;
      return { ok: true, state: 'idle' };
    },
    resume: () => {
      calls.resume += 1;
      return { ok: false, statusCode: 409, error: 'No paused queue or failed jobs to resume.', state: 'idle' };
    },
    updateScheduler: (patch) => {
      calls.updateScheduler.push(patch);
      return {
        ok: true,
        scheduler: {
          enabled: Boolean(patch.enabled),
          intervalMinutes: Number(patch.intervalMinutes || 60),
          cycleType: patch.cycleType || 'fast_cycle',
          autoPushRender: patch.autoPushRender ?? true,
        },
      };
    },
    ...overrides,
  };

  return { manager, calls };
}

function createStubAuthBridge(overrides = {}) {
  const calls = {
    getPublicState: [],
    startSession: 0,
    refreshCaptcha: 0,
    submitLogin: [],
    cancel: 0,
  };

  const authBridge = {
    getPublicState: ({ includeImage = false } = {}) => {
      calls.getPublicState.push({ includeImage });
      const base = {
        state: 'awaiting_input',
        expiresAt: '2026-12-24T07:30:00.000Z',
        lastError: null,
        authenticatedAt: null,
        fields: {
          hasDistrict: true,
          hasUsername: true,
          hasPassword: true,
          hasCaptcha: true,
          hasCaptchaImage: true,
          hasSubmit: true,
          hasRefresh: true,
        },
        districts: [{ value: '34', label: 'Betul' }],
        defaultDistrictValue: '34',
        pageUrl: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx',
      };
      if (includeImage) {
        base.captchaImageDataUrl = 'data:image/png;base64,ZmFrZS1wbmc=';
      }
      return base;
    },
    startSession: async () => {
      calls.startSession += 1;
      return {
        ok: true,
        state: 'awaiting_input',
        captchaImageDataUrl: 'data:image/png;base64,ZmFrZS1wbmc=',
      };
    },
    refreshCaptcha: async () => {
      calls.refreshCaptcha += 1;
      return {
        ok: true,
        state: 'awaiting_input',
        captchaImageDataUrl: 'data:image/png;base64,cmVmcmVzaGVk',
      };
    },
    submitLogin: async (payload) => {
      calls.submitLogin.push(payload);
      return {
        ok: true,
        authenticated: true,
        state: 'authenticated',
      };
    },
    cancel: async () => {
      calls.cancel += 1;
      return { ok: true, state: 'idle' };
    },
    ...overrides,
  };

  return { authBridge, calls };
}

test('fails closed with 503 when no secrets are configured', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-503-'));
  const { manager, calls: mgrCalls } = createStubManager();
  const { authBridge, calls: authCalls } = createStubAuthBridge();
  const router = createScraperRouter({ rootDir: tmpDir, env: {}, manager, authBridge });
  const srv = await startTestServer(router);
  const port = srv.address().port;

  try {
    const resGet = await fetch(`http://127.0.0.1:${port}/api/scraper/status`);
    assert.equal(resGet.status, 503);
    assert.equal(resGet.headers.get('cache-control'), 'no-cache');
    const getData = await resGet.json();
    assert.ok(getData.error);

    const resPost = await fetch(`http://127.0.0.1:${port}/api/scraper/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'recon' }),
    });
    assert.equal(resPost.status, 503);
    assert.equal(mgrCalls.getStatus, 0);
    assert.equal(mgrCalls.start.length, 0);
    assert.equal(authCalls.getPublicState.length, 0);
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('returns 401 when X-Admin-Pin is missing or wrong and accepts valid PIN or Bearer token', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-auth-'));
  const { manager } = createStubManager();
  const { authBridge } = createStubAuthBridge();
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: 'pin-1234', SYNC_SECRET: 'sync-secret-9999' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;

  try {
    const resMissing = await fetch(`http://127.0.0.1:${port}/api/scraper/status`);
    assert.equal(resMissing.status, 401);

    const resWrong = await fetch(`http://127.0.0.1:${port}/api/scraper/status`, {
      headers: { 'X-Admin-Pin': 'wrong-pin' },
    });
    assert.equal(resWrong.status, 401);

    const resPin = await fetch(`http://127.0.0.1:${port}/api/scraper/status`, {
      headers: { 'X-Admin-Pin': 'pin-1234' },
    });
    assert.equal(resPin.status, 200);

    const resBearer = await fetch(`http://127.0.0.1:${port}/api/scraper/status`, {
      headers: { Authorization: 'Bearer sync-secret-9999' },
    });
    assert.equal(resBearer.status, 200);
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('status omits captchaImageDataUrl while auth/state includes it, and /euparjan prefix works', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-state-'));
  const { manager } = createStubManager();
  const { authBridge } = createStubAuthBridge();
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: '2468' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;

  try {
    const resStatus = await fetch(`http://127.0.0.1:${port}/api/scraper/status`, {
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resStatus.status, 200);
    assert.equal(resStatus.headers.get('cache-control'), 'no-cache');
    const statusBody = await resStatus.json();
    assert.equal(statusBody.state, 'idle');
    assert.equal(statusBody.authBridge.state, 'awaiting_input');
    assert.equal('captchaImageDataUrl' in statusBody.authBridge, false);

    const resPrefixed = await fetch(`http://127.0.0.1:${port}/euparjan/api/scraper/status`, {
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resPrefixed.status, 200);
    const prefixedBody = await resPrefixed.json();
    assert.equal('captchaImageDataUrl' in prefixedBody.authBridge, false);

    const resAuthState = await fetch(`http://127.0.0.1:${port}/api/scraper/auth/state`, {
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resAuthState.status, 200);
    const authStateBody = await resAuthState.json();
    assert.equal(authStateBody.captchaImageDataUrl, 'data:image/png;base64,ZmFrZS1wbmc=');
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /start maps 400/409/200 and passes options; stop, resume, push-render, logs, scheduler work', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-jobs-'));
  const { manager, calls } = createStubManager();
  const { authBridge } = createStubAuthBridge();
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: '2468' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;
  const headers = { 'Content-Type': 'application/json', 'X-Admin-Pin': '2468' };

  try {
    const res400 = await fetch(`http://127.0.0.1:${port}/api/scraper/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jobId: 'unknown_job' }),
    });
    assert.equal(res400.status, 400);

    const res409 = await fetch(`http://127.0.0.1:${port}/api/scraper/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jobId: 'busy_job' }),
    });
    assert.equal(res409.status, 409);

    const res200 = await fetch(`http://127.0.0.1:${port}/api/scraper/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jobId: 'transport', mode: 'date_filter', forceSlot: true }),
    });
    assert.equal(res200.status, 200);
    assert.deepEqual(calls.start.at(-1), {
      jobId: 'transport',
      opts: { mode: 'date_filter', forceSlot: true, trigger: 'manual' },
    });

    const resLogs = await fetch(`http://127.0.0.1:${port}/api/scraper/logs?after=5`, {
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resLogs.status, 200);
    const logsData = await resLogs.json();
    assert.equal(logsData.nextSeq, 6);
    assert.equal(calls.getLogs.at(-1), 5);

    const resStop = await fetch(`http://127.0.0.1:${port}/api/scraper/stop`, {
      method: 'POST',
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resStop.status, 200);
    assert.equal(calls.stop, 1);

    const resResume = await fetch(`http://127.0.0.1:${port}/api/scraper/resume`, {
      method: 'POST',
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resResume.status, 409);
    assert.equal(calls.resume, 1);

    manager.setCapabilities({ renderSyncConfigured: false });
    const resPushUnconf = await fetch(`http://127.0.0.1:${port}/api/scraper/push-render`, {
      method: 'POST',
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resPushUnconf.status, 400);
    const pushUnconfBody = await resPushUnconf.json();
    assert.match(pushUnconfBody.error, /RENDER_URL|SYNC_SECRET|not configured/i);

    manager.setCapabilities({ renderSyncConfigured: true });
    const resPushOk = await fetch(`http://127.0.0.1:${port}/api/scraper/push-render`, {
      method: 'POST',
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resPushOk.status, 200);
    assert.deepEqual(calls.start.at(-1), {
      jobId: 'push_render',
      opts: { trigger: 'manual' },
    });

    const resSched = await fetch(`http://127.0.0.1:${port}/api/scraper/scheduler`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: true, intervalMinutes: 30, cycleType: 'full_cycle', autoPushRender: false }),
    });
    assert.equal(resSched.status, 200);
    const schedData = await resSched.json();
    assert.equal(schedData.scheduler.enabled, true);
    assert.equal(schedData.scheduler.intervalMinutes, 30);
    assert.equal(schedData.scheduler.cycleType, 'full_cycle');
    assert.equal(schedData.scheduler.autoPushRender, false);
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('non-matching paths return false and unknown /api/scraper/* subpaths return 404 JSON', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-route-'));
  const { manager } = createStubManager();
  const { authBridge } = createStubAuthBridge();
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: '2468' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;

  try {
    for (const p of ['/api/other', '/dashboard', '/api/scraper-status']) {
      const res = await fetch(`http://127.0.0.1:${port}${p}`);
      assert.equal(res.status, 404);
      assert.equal(await res.text(), 'FALLTHROUGH');
    }

    // Unknown subpath under /api/scraper/* still requires auth first
    const resUnauth = await fetch(`http://127.0.0.1:${port}/api/scraper/does-not-exist`);
    assert.equal(resUnauth.status, 401);

    // Authenticated unknown subpath returns 404 JSON, never SPA fallthrough
    const resUnknown = await fetch(`http://127.0.0.1:${port}/api/scraper/does-not-exist`, {
      headers: { 'X-Admin-Pin': '2468' },
    });
    assert.equal(resUnknown.status, 404);
    assert.match(resUnknown.headers.get('content-type') || '', /application\/json/);
    const body = await resUnknown.json();
    assert.ok(body.error);
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /api/scraper/auth/submit rejects >64 KB with 413, invalid JSON with 400, never logs body', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-submit-'));
  const { manager } = createStubManager();
  const { authBridge, calls } = createStubAuthBridge({
    submitLogin: async (payload) => {
      calls.submitLogin.push(payload);
      if (payload.captcha === 'BAD') {
        return {
          ok: false,
          authenticated: false,
          statusCode: 401,
          error: 'Invalid Captcha',
          state: 'awaiting_input',
          captchaImageDataUrl: 'data:image/png;base64,bmV3',
        };
      }
      return { ok: true, authenticated: true, state: 'authenticated' };
    },
  });
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: '2468' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;

  const secretPassword = 'SUPER_SECRET_PORTAL_PASSWORD_9911';
  const secretCaptcha = 'CAP_XYZ_77';
  const logged = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origErr = console.error;
  console.log = (...args) => logged.push(args.join(' '));
  console.warn = (...args) => logged.push(args.join(' '));
  console.error = (...args) => logged.push(args.join(' '));

  try {
    const resInvalidJson = await fetch(`http://127.0.0.1:${port}/api/scraper/auth/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '2468' },
      body: `{"password":"${secretPassword}","broken":`,
    });
    assert.equal(resInvalidJson.status, 400);

    const oversized = JSON.stringify({
      districtValue: '34',
      username: 'betul_user',
      password: secretPassword,
      captcha: secretCaptcha,
      padding: 'A'.repeat(70 * 1024),
    });
    const resTooBig = await fetch(`http://127.0.0.1:${port}/api/scraper/auth/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '2468' },
      body: oversized,
    });
    assert.equal(resTooBig.status, 413);

    const resFailAuth = await fetch(`http://127.0.0.1:${port}/api/scraper/auth/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '2468' },
      body: JSON.stringify({
        districtValue: '34',
        username: 'betul_user',
        password: secretPassword,
        captcha: 'BAD',
      }),
    });
    assert.equal(resFailAuth.status, 401);

    const resOk = await fetch(`http://127.0.0.1:${port}/api/scraper/auth/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '2468' },
      body: JSON.stringify({
        districtValue: '34',
        username: 'betul_user',
        password: secretPassword,
        captcha: secretCaptcha,
      }),
    });
    assert.equal(resOk.status, 200);
    const okData = await resOk.json();
    assert.equal(okData.authenticated, true);
    assert.deepEqual(calls.submitLogin.at(-1), {
      districtValue: '34',
      username: 'betul_user',
      password: secretPassword,
      captcha: secretCaptcha,
    });

    const combinedLogs = logged.join('\n');
    assert.equal(combinedLogs.includes(secretPassword), false);
    assert.equal(combinedLogs.includes(secretCaptcha), false);
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origErr;
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /auth/start, /auth/refresh, /auth/cancel forward statusCode on error and 200 on success', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-api-auth-ops-'));
  let failMode = false;
  const { manager } = createStubManager();
  const { authBridge, calls } = createStubAuthBridge({
    startSession: async () => {
      calls.startSession += 1;
      if (failMode) return { ok: false, statusCode: 409, error: 'Job running' };
      return { ok: true, state: 'awaiting_input' };
    },
    refreshCaptcha: async () => {
      calls.refreshCaptcha += 1;
      if (failMode) return { ok: false, statusCode: 502, error: 'Portal unreachable' };
      return { ok: true, state: 'awaiting_input' };
    },
    cancel: async () => {
      calls.cancel += 1;
      return { ok: true, state: 'idle' };
    },
  });
  const router = createScraperRouter({
    rootDir: tmpDir,
    env: { ADMIN_PIN: '2468' },
    manager,
    authBridge,
  });
  const srv = await startTestServer(router);
  const port = srv.address().port;
  const headers = { 'X-Admin-Pin': '2468' };

  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/euparjan/api/scraper/auth/start`, { method: 'POST', headers })).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/scraper/auth/refresh`, { method: 'POST', headers })).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/scraper/auth/cancel`, { method: 'POST', headers })).status, 200);

    failMode = true;
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/scraper/auth/start`, { method: 'POST', headers })).status, 409);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/scraper/auth/refresh`, { method: 'POST', headers })).status, 502);
    assert.equal(calls.startSession, 2);
    assert.equal(calls.refreshCaptcha, 2);
    assert.equal(calls.cancel, 1);
  } finally {
    await closeServer(srv);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
