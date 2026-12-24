const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  AUTH_REQUIRED_EXIT_CODE,
  STATE_PATH,
  isNonInteractive,
  resolveLaunchOptions,
  createAuthRequiredError,
  ensureAuthenticatedSession,
} = require('./portal_core');

test('isNonInteractive respects EUPARJAN_NON_INTERACTIVE', () => {
  assert.equal(isNonInteractive({}), false);
  assert.equal(isNonInteractive({ EUPARJAN_NON_INTERACTIVE: '0' }), false);
  assert.equal(isNonInteractive({ EUPARJAN_NON_INTERACTIVE: '1' }), true);
  assert.equal(isNonInteractive({ EUPARJAN_NON_INTERACTIVE: 'true' }), true);
});

test('resolveLaunchOptions lets HEADLESS env override options.headless and deduplicates Linux flags', () => {
  const opts = resolveLaunchOptions(
    { headless: false, args: ['--start-maximized', '--no-sandbox'] },
    { HEADLESS: 'true', CHROME_PATH: '/usr/bin/chromium-browser' },
    'linux',
    (p) => p === '/usr/bin/chromium-browser'
  );
  assert.equal(opts.headless, true);
  assert.equal(opts.executablePath, '/usr/bin/chromium-browser');
  assert.equal(opts.args.includes('--start-maximized'), false);
  assert.equal(opts.args.filter((a) => a === '--no-sandbox').length, 1);
  assert.equal(opts.args.includes('--disable-setuid-sandbox'), true);
  assert.equal(opts.args.includes('--disable-dev-shm-usage'), true);
  assert.equal(opts.args.includes('--disable-gpu'), true);
});

test('resolveLaunchOptions throws naming CHROME_PATH when explicitly configured path is missing', () => {
  assert.throws(
    () => resolveLaunchOptions({}, { CHROME_PATH: '/missing/chromium' }, 'linux', () => false),
    /CHROME_PATH.*\/missing\/chromium/
  );
});

test('resolveLaunchOptions leaves Windows interactive defaults untouched when env vars unset', () => {
  const opts = resolveLaunchOptions({ headless: false }, {}, 'win32', () => false);
  assert.equal(opts.headless, false);
  assert.equal(opts.executablePath, undefined);
  assert.deepEqual(opts.args, ['--start-maximized']);
});

test('createAuthRequiredError sets code AUTH_REQUIRED and exitCode 42', () => {
  const err = createAuthRequiredError('session_expired');
  assert.equal(err.code, 'AUTH_REQUIRED');
  assert.equal(err.exitCode, AUTH_REQUIRED_EXIT_CODE);
  assert.equal(AUTH_REQUIRED_EXIT_CODE, 42);
});

test('ensureAuthenticatedSession throws AUTH_REQUIRED when non-interactive and state.json is missing', async () => {
  const origEnv = process.env.EUPARJAN_NON_INTERACTIVE;
  const origExistsSync = fs.existsSync;
  let newContextCalled = false;

  process.env.EUPARJAN_NON_INTERACTIVE = '1';
  fs.existsSync = (p) => (p === STATE_PATH ? false : origExistsSync(p));

  const fakeBrowser = {
    async newContext() {
      newContextCalled = true;
      throw new Error('should not open context');
    },
  };

  try {
    await assert.rejects(
      () => ensureAuthenticatedSession(fakeBrowser, { DASHBOARD_URL: 'https://example.test/dash', LOGIN_URL: 'https://example.test/login' }),
      (err) => err.code === 'AUTH_REQUIRED' && err.exitCode === 42
    );
    assert.equal(newContextCalled, false);
  } finally {
    fs.existsSync = origExistsSync;
    if (origEnv === undefined) delete process.env.EUPARJAN_NON_INTERACTIVE;
    else process.env.EUPARJAN_NON_INTERACTIVE = origEnv;
  }
});

test('ensureAuthenticatedSession closes context and throws AUTH_REQUIRED when non-interactive and session redirects to login', async () => {
  const origEnv = process.env.EUPARJAN_NON_INTERACTIVE;
  const origExistsSync = fs.existsSync;
  let closed = false;
  const visitedUrls = [];

  process.env.EUPARJAN_NON_INTERACTIVE = 'true';
  fs.existsSync = (p) => (p === STATE_PATH ? true : origExistsSync(p));

  const fakePage = {
    async goto(url) {
      visitedUrls.push(url);
    },
    url() {
      return 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx';
    },
    async title() {
      return 'Login';
    },
    async evaluate() {
      return '';
    },
    async waitForTimeout() {},
  };

  const fakeContext = {
    async newPage() {
      return fakePage;
    },
    async close() {
      closed = true;
    },
  };

  const fakeBrowser = {
    async newContext() {
      return fakeContext;
    },
  };

  try {
    await assert.rejects(
      () =>
        ensureAuthenticatedSession(fakeBrowser, {
          DASHBOARD_URL: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/DistrictWelcomeReg.aspx',
          LOGIN_URL: 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx',
        }),
      (err) => err.code === 'AUTH_REQUIRED' && err.exitCode === 42 && /redirected_to_login/.test(err.message)
    );
    assert.equal(closed, true);
    assert.deepEqual(visitedUrls, ['https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/DistrictWelcomeReg.aspx']);
  } finally {
    fs.existsSync = origExistsSync;
    if (origEnv === undefined) delete process.env.EUPARJAN_NON_INTERACTIVE;
    else process.env.EUPARJAN_NON_INTERACTIVE = origEnv;
  }
});
