import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { createScraperAuthBridge } from './scraperAuthBridge.js';

const require = createRequire(import.meta.url);
const { resolveLaunchOptions } = require('../scraper/lib/portal_core.js');

const FAKE_PNG_1 = Buffer.from('fake-png-captcha-1', 'utf8');
const FAKE_PNG_2 = Buffer.from('fake-png-captcha-2', 'utf8');
const FAKE_PNG_3 = Buffer.from('fake-png-captcha-3', 'utf8');

function withTempDir(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-auth-'));
  const statePath = path.join(tmpDir, 'nested', 'output', 'state.json');
  return Promise.resolve()
    .then(() => fn({ tmpDir, statePath }))
    .finally(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
}

function createMockPlaywright({
  loginUrl = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx',
  welcomeUrl = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/DistrictWelcomeReg.aspx',
  loginBehavior = 'fail', // 'fail' | 'succeed' | 'throw'
  portalErrorText = 'Invalid Captcha Code. Please try again.',
  hasRefreshControl = true,
  storageStateContent = JSON.stringify({ cookies: [{ name: 'ASP.NET_SessionId', value: 'SECRET_COOKIE_VAL' }] }),
  emptyStorageState = false,
} = {}) {
  const calls = {
    launches: [],
    browserClosed: 0,
    contextClosed: 0,
    gotoUrls: [],
    reloads: 0,
    selectedDistricts: [],
    filled: {},
    clicked: [],
    storageStatePaths: [],
  };

  let currentUrl = loginUrl;
  let captchaIndex = 0;
  const captchaBuffers = [FAKE_PNG_1, FAKE_PNG_2, FAKE_PNG_3];
  let showError = false;
  let currentDistrictValue = '';

  const formDescriptor = {
    hasDistrict: true,
    hasUsername: true,
    hasPassword: true,
    hasCaptcha: true,
    hasCaptchaImage: true,
    hasSubmit: true,
    hasRefresh: hasRefreshControl,
    districtSelector: '[id="ctl00_ddlDistrict"]',
    usernameSelector: '[id="ctl00_txtUser"]',
    passwordSelector: '[id="ctl00_txtPass"]',
    captchaSelector: '[id="ctl00_txtCaptcha"]',
    captchaImageSelector: '[id="ctl00_imgCaptcha"]',
    submitSelector: '[id="ctl00_btnLogin"]',
    refreshSelector: hasRefreshControl ? '[id="ctl00_lnkRefresh"]' : null,
    districts: [
      { value: '10', label: 'Bhopal' },
      { value: '35', label: 'बैतूल (Betul)' },
      { value: '22', label: 'Indore' },
    ],
    defaultDistrictValue: '35',
  };

  const makeLocator = (selector) => ({
    first() {
      return this;
    },
    async selectOption(value) {
      calls.selectedDistricts.push({ selector, value });
      currentDistrictValue = value;
      return [value];
    },
    async inputValue() {
      if (selector === formDescriptor.districtSelector) return currentDistrictValue;
      return calls.filled[selector] || '';
    },
    async fill(value) {
      calls.filled[selector] = value;
    },
    async click() {
      calls.clicked.push(selector);
      if (selector === formDescriptor.refreshSelector) {
        captchaIndex = Math.min(captchaIndex + 1, captchaBuffers.length - 1);
      }
      if (selector === formDescriptor.submitSelector) {
        if (loginBehavior === 'throw') {
          throw new Error('Navigation crashed during submit');
        }
        if (loginBehavior === 'succeed') {
          currentUrl = welcomeUrl;
          showError = false;
        } else {
          currentUrl = loginUrl;
          showError = true;
          captchaIndex = Math.min(captchaIndex + 1, captchaBuffers.length - 1);
        }
      }
    },
    async screenshot({ type }) {
      assert.equal(type, 'png');
      return captchaBuffers[captchaIndex];
    },
    async isVisible() {
      return true;
    },
    async count() {
      return 1;
    },
  });

  const page = {
    url: () => currentUrl,
    title: async () => (currentUrl === welcomeUrl ? 'District Welcome' : 'District Login'),
    isClosed: () => false,
    async goto(url) {
      calls.gotoUrls.push(url);
      currentUrl = url;
    },
    async reload() {
      calls.reloads += 1;
      captchaIndex = Math.min(captchaIndex + 1, captchaBuffers.length - 1);
    },
    async waitForLoadState() {},
    async waitForTimeout() {},
    locator: (selector) => makeLocator(selector),
    async evaluate(fn, arg) {
      // Distinguish our discovery call vs error extraction call via arg.kind
      if (arg && arg.kind === 'extractError') {
        return showError ? portalErrorText : '';
      }
      if (arg && arg.kind === 'discoverForm') {
        return formDescriptor;
      }
      return fn(arg);
    },
  };

  const context = {
    async newPage() {
      return page;
    },
    async storageState({ path: outPath }) {
      calls.storageStatePaths.push(outPath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, emptyStorageState ? '' : storageStateContent, 'utf8');
    },
    async close() {
      calls.contextClosed += 1;
    },
  };

  const browser = {
    async newContext() {
      return context;
    },
    async close() {
      calls.browserClosed += 1;
    },
  };

  const browserLauncher = async (opts) => {
    calls.launches.push(opts);
    return browser;
  };

  const inspectPageFn = async (p) => {
    const u = p.url();
    const isLoginRedirect = /DistrictLogin\.aspx/i.test(u);
    return {
      url: u,
      title: await p.title(),
      isLoginRedirect,
      isOffPortal: false,
      isNotFound: false,
      isServerError: false,
      ok: !isLoginRedirect,
      errorReason: isLoginRedirect ? 'redirected_to_login' : null,
    };
  };

  return { calls, browserLauncher, inspectPageFn, loginUrl, welcomeUrl };
}

test('startSession returns 409 when isJobBusy() is true', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    const bridge = createScraperAuthBridge({
      isJobBusy: () => true,
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const res = await bridge.startSession();
      assert.equal(res.ok, false);
      assert.equal(res.statusCode, 409);
      assert.equal(bridge.isBusy(), false);
      assert.equal(mock.calls.launches.length, 0);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('startSession discovers Betul district, captures PNG data URL, and respects includeImage flag', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    const bridge = createScraperAuthBridge({
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      env: {},
    });
    try {
      assert.equal(bridge.isBusy(), false);
      const started = await bridge.startSession();
      assert.equal(started.ok, true);
      assert.equal(started.state, 'awaiting_input');
      assert.equal(bridge.isBusy(), true);
      assert.deepEqual(mock.calls.launches, [{ headless: true }]);
      assert.deepEqual(mock.calls.gotoUrls, [mock.loginUrl]);
      assert.equal(started.defaultDistrictValue, '35');
      assert.equal(started.districts.length, 3);
      assert.equal(started.fields.hasDistrict, true);
      assert.equal(started.fields.hasUsername, true);
      assert.equal(started.fields.hasPassword, true);
      assert.equal(started.fields.hasCaptcha, true);
      assert.equal(started.pageUrl, mock.loginUrl);
      assert.ok(started.expiresAt);

      const expectedDataUrl = `data:image/png;base64,${FAKE_PNG_1.toString('base64')}`;
      assert.equal(started.captchaImageDataUrl, expectedDataUrl);

      const withoutImg = bridge.getPublicState({ includeImage: false });
      assert.equal('captchaImageDataUrl' in withoutImg, false);

      const withImg = bridge.getPublicState({ includeImage: true });
      assert.equal(withImg.captchaImageDataUrl, expectedDataUrl);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('idle TTL expires, closes browser, and resets state to idle', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    const bridge = createScraperAuthBridge({
      ttlMs: 50,
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const started = await bridge.startSession();
      assert.equal(started.ok, true);
      assert.equal(bridge.isBusy(), true);

      await new Promise((resolve) => setTimeout(resolve, 120));

      assert.equal(bridge.isBusy(), false);
      assert.equal(bridge.getPublicState().state, 'idle');
      assert.equal(bridge.getPublicState().expiresAt, null);
      assert.equal('captchaImageDataUrl' in bridge.getPublicState({ includeImage: false }), false);
      assert.equal(mock.calls.browserClosed, 1);
      assert.equal(mock.calls.contextClosed, 1);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('submitLogin with invalid login keeps awaiting_input, surfaces error, refreshes CAPTCHA, scrubs secrets, and manages onSecretTransient', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright({
      loginBehavior: 'fail',
      portalErrorText: 'Invalid Captcha Code. Wrong Pass!99 ABC123',
    });
    const secretEvents = [];
    const bridge = createScraperAuthBridge({
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      onSecretTransient: {
        register: (s) => secretEvents.push({ op: 'register', value: s }),
        clear: () => secretEvents.push({ op: 'clear' }),
      },
    });
    try {
      await bridge.startSession();

      const res = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'Wrong Pass!99',
        captcha: 'ABC123',
      });

      assert.equal(res.ok, false);
      assert.equal(res.authenticated, false);
      assert.equal(res.state, 'awaiting_input');
      assert.ok(res.lastError.includes('Invalid Captcha Code'));
      assert.equal(res.lastError.includes('Wrong Pass!99'), false);
      assert.equal(res.lastError.includes('ABC123'), false);

      const refreshedDataUrl = `data:image/png;base64,${FAKE_PNG_2.toString('base64')}`;
      assert.equal(bridge.getPublicState({ includeImage: true }).captchaImageDataUrl, refreshedDataUrl);

      const serialized = JSON.stringify(bridge.getPublicState({ includeImage: true }));
      assert.equal(serialized.includes('Wrong Pass!99'), false);
      assert.equal(serialized.includes('ABC123'), false);

      const resSerialized = JSON.stringify(res);
      assert.equal(resSerialized.includes('Wrong Pass!99'), false);
      assert.equal(resSerialized.includes('ABC123'), false);

      assert.deepEqual(secretEvents, [
        { op: 'register', value: 'Wrong Pass!99' },
        { op: 'register', value: 'ABC123' },
        { op: 'clear' },
      ]);
      assert.equal(bridge.isBusy(), true);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('submitLogin succeeding writes state.json, closes browser, sets authenticated, and calls onAuthenticated', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright({ loginBehavior: 'succeed' });
    let authCallbackCount = 0;
    let clearedCount = 0;
    const bridge = createScraperAuthBridge({
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      onAuthenticated: () => { authCallbackCount += 1; },
      onSecretTransient: {
        register: () => {},
        clear: () => { clearedCount += 1; },
      },
    });
    try {
      await bridge.startSession();
      const res = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'RealPassword#1',
        captcha: 'XYZ9',
      });

      assert.equal(res.ok, true);
      assert.equal(res.authenticated, true);
      assert.equal(res.state, 'authenticated');
      assert.equal(bridge.isBusy(), false);
      assert.equal(authCallbackCount, 1);
      assert.equal(clearedCount, 1);
      assert.equal(mock.calls.browserClosed, 1);
      assert.equal(mock.calls.contextClosed, 1);
      assert.equal(fs.existsSync(statePath), true);
      assert.ok(fs.statSync(statePath).size > 0);
      assert.equal(JSON.stringify(res).includes('SECRET_COOKIE_VAL'), false);
      assert.equal(JSON.stringify(res).includes('RealPassword#1'), false);
      assert.equal(JSON.stringify(res).includes('XYZ9'), false);
      assert.ok(bridge.getPublicState().authenticatedAt);
      assert.equal(bridge.getPublicState().expiresAt, null);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('cancel closes browser immediately and resets state to idle', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    const bridge = createScraperAuthBridge({
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      await bridge.startSession();
      assert.equal(bridge.isBusy(), true);

      const res = await bridge.cancel();
      assert.deepEqual(res, { ok: true, state: 'idle' });
      assert.equal(bridge.isBusy(), false);
      assert.equal(bridge.getPublicState().state, 'idle');
      assert.equal(bridge.getPublicState().expiresAt, null);
      assert.equal(mock.calls.browserClosed, 1);
      assert.equal(mock.calls.contextClosed, 1);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('refreshCaptcha uses refresh control when present and falls back to reload when absent', async () => {
  await withTempDir(async ({ statePath }) => {
    const mockWithBtn = createMockPlaywright({ hasRefreshControl: true });
    const bridge1 = createScraperAuthBridge({
      browserLauncher: mockWithBtn.browserLauncher,
      inspectPageFn: mockWithBtn.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mockWithBtn.loginUrl },
    });
    try {
      await bridge1.startSession();
      const refreshed = await bridge1.refreshCaptcha();
      assert.equal(refreshed.ok, true);
      assert.equal(refreshed.captchaImageDataUrl, `data:image/png;base64,${FAKE_PNG_2.toString('base64')}`);
      assert.equal(mockWithBtn.calls.clicked.includes('[id="ctl00_lnkRefresh"]'), true);
      assert.equal(mockWithBtn.calls.reloads, 0);
    } finally {
      await bridge1.shutdown();
    }

    const mockNoBtn = createMockPlaywright({ hasRefreshControl: false });
    const bridge2 = createScraperAuthBridge({
      browserLauncher: mockNoBtn.browserLauncher,
      inspectPageFn: mockNoBtn.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mockNoBtn.loginUrl },
    });
    try {
      await bridge2.startSession();
      const refreshed = await bridge2.refreshCaptcha();
      assert.equal(refreshed.ok, true);
      assert.equal(refreshed.captchaImageDataUrl, `data:image/png;base64,${FAKE_PNG_2.toString('base64')}`);
      assert.equal(mockNoBtn.calls.reloads, 1);
    } finally {
      await bridge2.shutdown();
    }
  });
});

test('submitLogin clears transient secrets even on error and respects AUTH_BRIDGE_HEADLESS=false', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright({ loginBehavior: 'throw' });
    let cleared = 0;
    const bridge = createScraperAuthBridge({
      browserLauncher: mock.browserLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      env: { AUTH_BRIDGE_HEADLESS: 'false' },
      onSecretTransient: {
        register: () => {},
        clear: () => { cleared += 1; },
      },
    });
    try {
      await bridge.startSession();
      assert.deepEqual(mock.calls.launches, [{ headless: false }]);

      const bad = await bridge.submitLogin({ districtValue: '35', username: 'u', password: '', captcha: '1234' });
      assert.equal(bad.ok, false);
      assert.equal(bad.statusCode, 400);

      const res = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'SecretValue!',
        captcha: '1234',
      });
      assert.equal(res.ok, false);
      assert.equal(res.authenticated, false);
      assert.equal(cleared, 1);
      assert.equal(JSON.stringify(res).includes('SecretValue!'), false);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('submitLogin fails safely if saved state.json is empty without leaving target/tmp files or keeping browser open', async () => {
  await withTempDir(async ({ statePath }) => {
    let screenshotCalls = 0;
    const mock = createMockPlaywright({ loginBehavior: 'succeed', emptyStorageState: true });
    const wrappedLauncher = async (opts, launchEnv) => {
      const b = await mock.browserLauncher(opts, launchEnv);
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          const origLocator = p.locator.bind(p);
          p.locator = (sel) => {
            const loc = origLocator(sel);
            const origShot = loc.screenshot.bind(loc);
            loc.screenshot = async (o) => {
              screenshotCalls += 1;
              return origShot(o);
            };
            return loc;
          };
          return p;
        };
        return c;
      };
      return b;
    };

    let authCalled = false;
    const bridge = createScraperAuthBridge({
      browserLauncher: wrappedLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      onAuthenticated: () => { authCalled = true; },
    });
    try {
      await bridge.startSession();
      const shotsBeforeSubmit = screenshotCalls;
      const res = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'RealPassword#1',
        captcha: 'XYZ9',
      });
      assert.equal(res.ok, false);
      assert.equal(res.authenticated, false);
      assert.equal(res.statusCode, 502);
      assert.equal(authCalled, false);
      assert.equal(bridge.getPublicState().state, 'error');
      assert.equal(bridge.isBusy(), false);
      assert.equal(mock.calls.browserClosed, 1);
      assert.equal(mock.calls.contextClosed, 1);
      assert.equal(screenshotCalls, shotsBeforeSubmit);
      assert.equal(fs.existsSync(statePath), false);
      const outDir = path.dirname(statePath);
      const leftover = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
      assert.deepEqual(leftover, []);
      assert.ok(res.lastError.includes('empty'));
    } finally {
      await bridge.shutdown();
    }
  });
});

test('cancel() while discoverLoginForm is pending leaves state idle with no resurrected fields or TTL timer', async () => {
  await withTempDir(async ({ statePath }) => {
    let releaseDiscover;
    const discoverGate = new Promise((resolve) => { releaseDiscover = resolve; });
    let discoverEntered;
    const enteredPromise = new Promise((resolve) => { discoverEntered = resolve; });

    const mock = createMockPlaywright();
    const gatedLauncher = async (opts, launchEnv) => {
      const b = await mock.browserLauncher(opts, launchEnv);
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          const origEval = p.evaluate.bind(p);
          p.evaluate = async (fn, arg) => {
            if (arg && arg.kind === 'discoverForm') {
              discoverEntered();
              await discoverGate;
            }
            return origEval(fn, arg);
          };
          return p;
        };
        return c;
      };
      return b;
    };

    const bridge = createScraperAuthBridge({
      browserLauncher: gatedLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const startPromise = bridge.startSession();
      await enteredPromise;

      const cancelRes = await bridge.cancel();
      assert.deepEqual(cancelRes, { ok: true, state: 'idle' });

      releaseDiscover();
      const startRes = await startPromise;
      assert.equal(startRes.ok, false);
      assert.equal(startRes.statusCode, 409);

      const pub = bridge.getPublicState({ includeImage: true });
      assert.equal(pub.state, 'idle');
      assert.equal(pub.expiresAt, null);
      assert.equal(pub.lastError, null);
      assert.equal(pub.pageUrl, null);
      assert.equal(pub.captchaImageDataUrl, null);
      assert.deepEqual(pub.districts, []);
      assert.equal(pub.fields.hasDistrict, false);
      assert.equal(bridge.isBusy(), false);
      assert.equal(mock.calls.browserClosed, 1);
      assert.equal(mock.calls.contextClosed, 1);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('AUTH_BRIDGE_HEADLESS overrides env.HEADLESS via launcherEnv snapshot without mutating process.env', async () => {
  await withTempDir(async ({ statePath }) => {
    const captured = [];
    const mock = createMockPlaywright();
    const capturingLauncher = async (opts, launchEnv) => {
      captured.push({ opts, launchEnv });
      return mock.browserLauncher(opts, launchEnv);
    };

    const bridgeFalse = createScraperAuthBridge({
      browserLauncher: capturingLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      env: { AUTH_BRIDGE_HEADLESS: 'false', HEADLESS: 'true' },
    });
    try {
      await bridgeFalse.startSession();
      assert.deepEqual(captured[0].opts, { headless: false });
      assert.equal(captured[0].launchEnv.HEADLESS, 'false');
      assert.equal(resolveLaunchOptions(captured[0].opts, captured[0].launchEnv).headless, false);
    } finally {
      await bridgeFalse.shutdown();
    }

    const bridgeDefault = createScraperAuthBridge({
      browserLauncher: capturingLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      env: { HEADLESS: 'false' },
    });
    try {
      await bridgeDefault.startSession();
      assert.deepEqual(captured[1].opts, { headless: true });
      assert.equal(captured[1].launchEnv.HEADLESS, 'true');
      assert.equal(resolveLaunchOptions(captured[1].opts, captured[1].launchEnv).headless, true);
    } finally {
      await bridgeDefault.shutdown();
    }
  });
});

test('cancel() during failing startSession() keeps state idle instead of clobbering with error', async () => {
  await withTempDir(async ({ statePath }) => {
    let rejectGoto;
    let gotoEntered;
    const enteredPromise = new Promise((resolve) => { gotoEntered = resolve; });

    const mock = createMockPlaywright();
    const gatedLauncher = async (opts, launchEnv) => {
      const b = await mock.browserLauncher(opts, launchEnv);
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          p.goto = () => new Promise((_, reject) => {
            rejectGoto = reject;
            gotoEntered();
          });
          return p;
        };
        return c;
      };
      return b;
    };

    const bridge = createScraperAuthBridge({
      browserLauncher: gatedLauncher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const startPromise = bridge.startSession();
      await enteredPromise;
      await bridge.cancel();
      rejectGoto(new Error('Navigation aborted after cancel'));
      const res = await startPromise;
      assert.equal(res.ok, false);
      assert.equal(res.statusCode, 409);
      assert.equal(bridge.getPublicState().state, 'idle');
      assert.equal(bridge.getPublicState().lastError, null);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('startSession clicks #btnLinkDMMPSCSC when redirected to MainPage.aspx and fails cleanly if login form is missing', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    let dmClicked = 0;
    const launcher = async () => {
      const b = await mock.browserLauncher();
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          p.waitForURL = async () => true;
          const origLocator = p.locator.bind(p);
          p.locator = (sel) => {
            if (sel === '#btnLinkDMMPSCSC') {
              return {
                first: () => ({
                  isVisible: async () => dmClicked === 0,
                  click: async () => {
                    dmClicked += 1;
                  },
                }),
              };
            }
            return origLocator(sel);
          };
          return p;
        };
        return c;
      };
      return b;
    };

    const bridge = createScraperAuthBridge({
      browserLauncher: launcher,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const res = await bridge.startSession();
      assert.equal(res.ok, true);
      assert.equal(dmClicked, 1);
      assert.equal(res.state, 'awaiting_input');
      assert.equal(res.fields.hasDistrict, true);
      assert.equal(res.fields.hasCaptchaImage, true);
    } finally {
      await bridge.shutdown();
    }
  });

  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright();
    const launcherNoForm = async () => {
      const b = await mock.browserLauncher();
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          const origEval = p.evaluate.bind(p);
          p.evaluate = async (fn, arg) => {
            if (arg?.kind === 'discoverForm') {
              return {
                hasDistrict: false,
                hasUsername: false,
                hasPassword: true,
                hasCaptcha: false,
                hasCaptchaImage: false,
                hasSubmit: false,
                hasRefresh: false,
                districts: [],
                defaultDistrictValue: null,
              };
            }
            return origEval(fn, arg);
          };
          return p;
        };
        return c;
      };
      return b;
    };

    const bridge = createScraperAuthBridge({
      browserLauncher: launcherNoForm,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
    });
    try {
      const res = await bridge.startSession();
      assert.equal(res.ok, false);
      assert.equal(res.state, 'error');
      assert.match(res.error, /District Manager login form/i);
    } finally {
      await bridge.shutdown();
    }
  });
});

test('generateOtp captures dialog message and submitLogin requires, fills, and scrubs OTP', async () => {
  await withTempDir(async ({ statePath }) => {
    const mock = createMockPlaywright({ loginBehavior: 'succeed' });
    let otpClicked = 0;
    let filledOtp = '';
    const registered = [];
    let cleared = 0;

    const launcherWithOtp = async () => {
      const b = await mock.browserLauncher();
      const origNewContext = b.newContext.bind(b);
      b.newContext = async () => {
        const c = await origNewContext();
        const origNewPage = c.newPage.bind(c);
        c.newPage = async () => {
          const p = await origNewPage();
          const listeners = {};
          p.once = (evt, fn) => {
            listeners[evt] = fn;
          };
          p.off = (evt) => {
            delete listeners[evt];
          };
          p.waitForNavigation = async () => null;
          p.waitForSelector = async () => true;
          const origEval = p.evaluate.bind(p);
          p.evaluate = async (fn, arg) => {
            if (arg?.kind === 'discoverForm') {
              const base = await origEval(fn, arg);
              return {
                ...base,
                hasOtp: true,
                hasGenerateOtp: true,
                otpSelector: '[id="txtotp"]',
                generateOtpSelector: '[id="lbGenerateOTP"]',
              };
            }
            return origEval(fn, arg);
          };
          const origLocator = p.locator.bind(p);
          p.locator = (sel) => {
            if (sel === '[id="lbGenerateOTP"]') {
              return {
                first: () => ({
                  click: async () => {
                    otpClicked += 1;
                    if (listeners.dialog) {
                      await listeners.dialog({
                        message: () => 'OTP sent to registered mobile ******1234',
                        accept: async () => {},
                      });
                    }
                  },
                }),
              };
            }
            if (sel === '[id="txtotp"]') {
              return {
                first: () => ({
                  fill: async (val) => {
                    filledOtp = val;
                  },
                }),
              };
            }
            return origLocator(sel);
          };
          return p;
        };
        return c;
      };
      return b;
    };

    const bridge = createScraperAuthBridge({
      browserLauncher: launcherWithOtp,
      inspectPageFn: mock.inspectPageFn,
      statePath,
      urlsOverride: { LOGIN_URL: mock.loginUrl },
      onSecretTransient: {
        register: (s) => registered.push(s),
        clear: () => { cleared += 1; },
      },
    });
    try {
      const st = await bridge.startSession();
      assert.equal(st.ok, true);
      assert.equal(st.fields.hasOtp, true);
      assert.equal(st.fields.hasGenerateOtp, true);

      const otpRes = await bridge.generateOtp({ districtValue: '35' });
      assert.equal(otpRes.ok, true);
      assert.equal(otpClicked, 1);
      assert.match(otpRes.message, /OTP sent to registered mobile/);

      const missingOtp = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'RealPassword#1',
        captcha: 'XYZ9',
      });
      assert.equal(missingOtp.ok, false);
      assert.equal(missingOtp.statusCode, 400);
      assert.match(missingOtp.error, /OTP is required/i);

      const okRes = await bridge.submitLogin({
        districtValue: '35',
        username: 'betul_admin',
        password: 'RealPassword#1',
        otp: '654321',
        captcha: 'XYZ9',
      });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.authenticated, true);
      assert.equal(filledOtp, '654321');
      assert.equal(registered.includes('654321'), true);
      assert.equal(cleared, 1);
      assert.equal(JSON.stringify(okRes).includes('654321'), false);
    } finally {
      await bridge.shutdown();
    }
  });
});
