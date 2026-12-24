# Remote Scraper Control Panel & Manual CAPTCHA Auth Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Dual-Mode Remote Scraper Control Panel with a Manual CAPTCHA Image Auth Bridge and ARM64/Termux Chromium support so scraping can run independently on a Redmi K20 Pro (pushing gzipped updates to Render) while keeping 100% of existing interactive laptop workflows untouched.

**Architecture:** Extend `scraper/lib/portal_core.js` with `CHROME_PATH`/`HEADLESS` overrides and an opt-in `EUPARJAN_NON_INTERACTIVE=1` sentinel (exit code `42` on auth expiry) so existing laptop CLI/batch runs stay identical. Add three focused ESM modules under `server/` (`scraperManager.js`, `scraperAuthBridge.js`, `scraperApi.js`) wired into `server.js` behind the existing `authorizeAdminRequest()` helper, plus optional gzip support on `/api/sync-output`. Add a lazy-loaded React control panel under `src/modules/scraper/` and a Termux K20 Pro setup guide.

**Tech Stack:** Node.js `>=20` (`node:test`, `node:assert/strict`, `zlib`, `child_process`), Playwright `^1.44.0` (CommonJS under `scraper/`), React 19 + Tailwind CSS + Lucide icons (ESM under `src/`), Vite 8.

**Spec:** [2026-12-24-remote-scraper-control-design.md](../specs/2026-12-24-remote-scraper-control-design.md)

## Global Constraints

- Dual-Mode Guarantee: When `EUPARJAN_NON_INTERACTIVE` is unset, `1_CLICK_UPDATE.bat`, `1_CLICK_UPDATE.ps1`, `node daemon_sync.js`, `node master_scraper.js`, and direct CLI scraper runs must behave identically to today.
- No CAPTCHA solving, OCR, bypass, or automated credential replay; user views the live CAPTCHA image and submits credentials/CAPTCHA manually.
- Zero new npm dependencies; reuse Node built-ins (`http`, `fs`, `path`, `crypto`, `zlib`, `child_process`, `os`) and existing `playwright`, `lucide-react`, React, Tailwind.
- Every `/api/scraper/*` route (including read-only status/logs) must fail closed via `authorizeAdminRequest()` (`503` unconfigured, `401` invalid PIN/token).
- Never persist, return, or log portal passwords, CAPTCHA text, `ADMIN_PIN`, `SYNC_SECRET`, or `state.json` cookies. PIN lives in browser `sessionStorage` only (never `localStorage`).
- `scraper/output/state.json` stays blocked from HTTP static serving and excluded from Render sync.
- `scraper/.remote_state.json` lives outside `scraper/output/` and must be gitignored.
- Do not modify dashboard analytics, procurement calculations, Smart Print, or Center Registry business logic.
- Update `PROJECT_DOCS.md` after changes (automatically synced via `.git/hooks/post-commit` and committed cleanly).

## Review Focus

1. **Gzip bomb / malformed gzip body on `/api/sync-output`:** Sending a corrupt gzip payload or a tiny compressed body that inflates beyond `50 MiB` must fail cleanly with `400`/`413` and must not crash `server.js` or exhaust memory. (Pinned in Task 2 test.)
2. **Duplicate or invalid `CHROME_PATH` on non-Windows:** If `CHROME_PATH` is explicitly set to a missing file on Linux/Termux, `launchBrowser()` must fail immediately with a clear error naming `CHROME_PATH` instead of falling through to Windows paths, and non-Windows args must never duplicate `--no-sandbox`. (Pinned in Task 1 test.)
3. **Auth Bridge idle expiry & double-browser RAM contention:** Starting a scraper job while `authBridge` holds an open Chromium (or vice versa) must return `409 Conflict`, and an idle auth session must close cleanly after `AUTH_SESSION_TTL_MS` (5 min) or on `cancel()`. (Pinned in Task 3 & Task 4 tests.)
4. **Log redaction with secret-like fragments or submitted credentials:** If a child process prints `Authorization: Bearer <secret>`, the value of `ADMIN_PIN`/`SYNC_SECRET`, or a password passed via the Auth Bridge, the ring buffer must redact it before storing or returning via `/api/scraper/logs`. (Pinned in Task 3 test.)
5. **Dual-host Render sync when `sourceHost` is present:** `POST /api/sync-output` must accept both plain legacy JSON (no `sourceHost`, uncompressed) and gzipped payloads with `sourceHost`, returning `lastSourceHost` safely without breaking existing callers. (Pinned in Task 2 test.)

## File Structure

- **Modify:** `scraper/lib/portal_core.js` — export `AUTH_REQUIRED_EXIT_CODE`, `isNonInteractive`, `resolveLaunchOptions`; update `launchBrowser()` and `ensureAuthenticatedSession()`.
- **Modify:** `scraper/recon_scraper.js`, `scraper/slot_scraper.js`, `scraper/kms_reports_scraper.js`, `scraper/society_transport_scraper.js`, `scraper/master_scraper.js` — guard `readline`/PowerShell behind `isNonInteractive()` / `process.platform === 'win32'` and preserve exit code `42`.
- **Test:** `scraper/lib/portal_core.test.js` (CommonJS `node:test`).
- **Modify:** `server/centerRegistryApi.js` — export `authorizeAdminRequest`.
- **Modify:** `server.js` — gzip decompression (`50 MiB` cap) + `sourceHost` on `/api/sync-output`; mount `scraperApi` routes; add graceful `SIGINT`/`SIGTERM` shutdown.
- **Modify:** `scraper/push_to_render.js` — add `Content-Encoding: gzip` upload + `sourceHost` (`os.hostname()`) + 60s timeout.
- **Modify:** `.gitignore` — add `scraper/.remote_state.json`.
- **Create:** `server/scraperManager.js` — job runner, allowlist, state machine, scheduler, log ring buffer + redaction, `scraper/.remote_state.json` persistence, capability detection.
- **Create:** `server/scraperAuthBridge.js` — live Playwright login page manager, CAPTCHA PNG capture, refresh, submit, `state.json` write, 5-min idle TTL.
- **Create:** `server/scraperApi.js` — fail-closed HTTP router for `/api/scraper/*` and `/euparjan/api/scraper/*`.
- **Test:** `server/scraperManager.test.js`, `server/scraperAuthBridge.test.js`, `server/scraperApi.test.js`.
- **Create:** `src/modules/scraper/scraperApiClient.js`, `src/modules/scraper/CaptchaLoginModal.jsx`, `src/modules/scraper/RemoteScraperPanel.jsx`.
- **Modify:** `src/components/layout/Sidebar.jsx`, `src/App.jsx` — add `Remote Scraper` nav item and lazy-loaded module.
- **Create:** `docs/TERMUX_K20_PRO_SETUP.md` — Redmi K20 Pro Termux setup, wake-lock, MIUI battery, `proot-distro` fallback, security note.

---

### Task 1: Browser Launch Overrides & Non-Interactive `AUTH_REQUIRED` Guard

**Files:**
- Modify: `scraper/lib/portal_core.js`
- Modify: `scraper/recon_scraper.js` (lines 111–185, 355–369)
- Modify: `scraper/slot_scraper.js` (lines 407–425, 1715–1732)
- Modify: `scraper/kms_reports_scraper.js` (lines 345–351)
- Modify: `scraper/society_transport_scraper.js` (lines 2820–2828)
- Modify: `scraper/master_scraper.js` (lines 170–183)
- Test: `scraper/lib/portal_core.test.js`

**Interfaces:**
- Produces (CommonJS exports from `scraper/lib/portal_core.js`):
  - `AUTH_REQUIRED_EXIT_CODE = 42`
  - `isNonInteractive(env = process.env) -> boolean` (`['1', 'true'].includes(String(env.EUPARJAN_NON_INTERACTIVE || '').toLowerCase())`)
  - `resolveLaunchOptions(options = {}, env = process.env, platform = process.platform, existsFn = fs.existsSync) -> object`
  - `createAuthRequiredError(reason) -> Error` (`err.code = 'AUTH_REQUIRED'`, `err.exitCode = 42`)
  - `ensureAuthenticatedSession(browser, urls)` — throws `createAuthRequiredError(reason)` after logging `[AUTH_REQUIRED] <reason>` when `isNonInteractive()` is true and session is missing/expired; unchanged interactive behavior when unset.

- [ ] **Step 1: Write failing unit tests in `scraper/lib/portal_core.test.js`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AUTH_REQUIRED_EXIT_CODE,
  isNonInteractive,
  resolveLaunchOptions,
  createAuthRequiredError,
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scraper/lib/portal_core.test.js`
Expected: FAIL (`isNonInteractive is not a function`).

- [ ] **Step 3: Implement helpers and update `launchBrowser()` + `ensureAuthenticatedSession()` in `scraper/lib/portal_core.js`**

- Add `AUTH_REQUIRED_EXIT_CODE = 42`, `isNonInteractive`, `createAuthRequiredError`, and `resolveLaunchOptions`.
- In `resolveLaunchOptions`: parse `env.HEADLESS` (`'true'`/`'1'` → `true`, `'false'`/`'0'` → `false`, overriding `options.headless`); validate `env.CHROME_PATH` with `existsFn` if set and `options.executablePath` unset; on `platform !== 'win32'` when `headless === true` or `executablePath` is set, drop `--start-maximized` if `headless === true` and append `['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']` without duplicates.
- Update `launchBrowser(options)` to call `resolveLaunchOptions(options)` first and throw immediately if `executablePath` was explicitly configured via `CHROME_PATH` (do not fall through to Windows paths).
- In `ensureAuthenticatedSession()`: before calling `page.goto(urls.LOGIN_URL)` / `promptEnter()`, if `isNonInteractive()` is true, close `context`, log `[AUTH_REQUIRED] <reason>`, and throw `createAuthRequiredError(reason)`.

- [ ] **Step 4: Guard `readline`, PowerShell `AppActivate`, and exit code `42` in all 5 scraper entrypoints**

- `scraper/recon_scraper.js`: import `isNonInteractive`, `createAuthRequiredError`, `AUTH_REQUIRED_EXIT_CODE`; guard PowerShell `execSync` behind `process.platform === 'win32'`; replace inline login `readline` block with `AUTH_REQUIRED` throw when `isNonInteractive()`; in top-level `.catch()`, skip `Press [Enter]` when `isNonInteractive()` and exit with `err?.exitCode === AUTH_REQUIRED_EXIT_CODE ? AUTH_REQUIRED_EXIT_CODE : 1`.
- `scraper/slot_scraper.js`: import `isNonInteractive`, `AUTH_REQUIRED_EXIT_CODE`; guard PowerShell `execSync` behind `process.platform === 'win32'`; in top-level `.catch()`, skip `Press [Enter]` when `isNonInteractive()` and exit with `err?.exitCode === AUTH_REQUIRED_EXIT_CODE ? AUTH_REQUIRED_EXIT_CODE : 1`.
- `scraper/kms_reports_scraper.js:348-351`: preserve `err?.exitCode === 42 ? 42 : 1` in `.catch()` instead of unconditionally calling `process.exit(1)`.
- `scraper/society_transport_scraper.js:2823-2826`: preserve `err?.exitCode === 42 ? 42 : 1` in `.catch()` instead of unconditionally calling `process.exit(1)`.
- `scraper/master_scraper.js:170-183`: skip `Press [Enter]` prompt when `isNonInteractive()` (use `portal_core.isNonInteractive`).

- [ ] **Step 5: Run tests and syntax-check modified scrapers**

Run: `node --test scraper/lib/portal_core.test.js; node --check scraper/recon_scraper.js; node --check scraper/slot_scraper.js; node --check scraper/kms_reports_scraper.js; node --check scraper/society_transport_scraper.js; node --check scraper/master_scraper.js`
Expected: All tests PASS and all `node --check` exit `0`.

- [ ] **Step 6: Commit Task 1**

```bash
git add scraper/lib/portal_core.js scraper/lib/portal_core.test.js scraper/recon_scraper.js scraper/slot_scraper.js scraper/kms_reports_scraper.js scraper/society_transport_scraper.js scraper/master_scraper.js
git commit -m "feat(scraper): add CHROME_PATH/HEADLESS overrides and non-interactive AUTH_REQUIRED guard"
```

---

### Task 2: Auth Helper Export, Gzipped `/api/sync-output`, and `.gitignore`

**Files:**
- Modify: `server/centerRegistryApi.js` (export `authorizeAdminRequest`)
- Modify: `server.js` (extract reusable `handleRemoteSync` with gzip + `50 MiB` cap + `sourceHost`)
- Modify: `scraper/push_to_render.js` (gzip body + `sourceHost` + 60s timeout)
- Modify: `.gitignore` (add `scraper/.remote_state.json`)
- Test: `server/syncOutput.test.js`

**Interfaces:**
- Produces:
  - `export function authorizeAdminRequest(req, secrets) -> { ok: boolean, statusCode?: number, error?: string }` from `server/centerRegistryApi.js`
  - `export function handleRemoteSync(req, res, { outputDir, syncSecret })` (or testable helper `decodeSyncBody(rawBuf, contentEncoding, maxUncompressedBytes) -> Promise<Buffer>`) from `server/syncUtils.js` — keep `server.js` clean and directly testable without starting the whole HTTP server on import.
  - Note: **Create** `server/syncUtils.js` holding `decodeSyncBody` and `processSyncPayload` so `server.js` stays concise and `server/syncOutput.test.js` tests the real logic directly.

- [ ] **Step 1: Write failing unit tests in `server/syncOutput.test.js`**

Test cases:
- Plain JSON `{ files: { 'a.json': { x: 1 } } }` succeeds and writes `a.json`.
- Gzipped JSON (`zlib.gzipSync`) with `content-encoding: gzip` and `sourceHost: 'k20-pro'` succeeds and writes file + returns `sourceHost: 'k20-pro'`.
- Corrupt gzip payload throws with `statusCode: 400`.
- Gzip payload whose decompressed size exceeds `maxUncompressedBytes` (test with small limit e.g. `1024` bytes and a 4 KB repetitive buffer) rejects with `statusCode: 413`.
- Skips `state.json` and path traversal (`../secret.json`).
- Merges `center_category_history.json` via `mergeRegistryPayloads()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/syncOutput.test.js`
Expected: FAIL (`Cannot find module './syncUtils.js'`).

- [ ] **Step 3: Implement `server/syncUtils.js`, export `authorizeAdminRequest`, update `server.js`, `scraper/push_to_render.js`, and `.gitignore`**

- `server/centerRegistryApi.js`: add `export` to `function authorizeAdminRequest(req, secrets)`.
- `server/syncUtils.js`:
  - `MAX_COMPRESSED_SYNC_BYTES = 15 * 1024 * 1024`
  - `MAX_UNCOMPRESSED_SYNC_BYTES = 50 * 1024 * 1024`
  - `decodeSyncBody(rawBuf, contentEncoding, maxUncompressedBytes = MAX_UNCOMPRESSED_SYNC_BYTES)`: if `contentEncoding` includes `'gzip'`, decompress via `zlib.gunzip` with `{ maxOutputLength: maxUncompressedBytes }`; map `ERR_BUFFER_TOO_LARGE` / `Z_BUF_ERROR` (`maxOutputLength`) to `statusCode = 413`, other gunzip errors to `statusCode = 400`.
  - `applySyncFiles(body, outputDir)`: same allowlist (`topLevel` or `history/*`, never `state.json`, no `..`), merges `center_category_history.json` via `mergeRegistryPayloads`, returns `{ written, sourceHost }` (sanitizing `sourceHost` to max 80 printable chars).
- `server.js`: update `handleRemoteSync` to read raw buffer up to `MAX_COMPRESSED_SYNC_BYTES`, call `decodeSyncBody` + `applySyncFiles`, store last `sourceHost` in memory (and expose `lastSyncSourceHost` on `/api/scraper-status`), returning `{ ok: true, written, syncedAt, sourceHost }`.
- `scraper/push_to_render.js`: add `sourceHost: os.hostname()`, gzip request body via `zlib.gzipSync` with `Content-Encoding: gzip`, add `signal: AbortSignal.timeout(60000)`.
- `.gitignore`: add `scraper/.remote_state.json`.

- [ ] **Step 4: Run tests**

Run: `node --test server/syncOutput.test.js server/centerRegistryApi.test.js; node --check server.js; node --check scraper/push_to_render.js`
Expected: PASS and syntax checks exit `0`.

- [ ] **Step 5: Commit Task 2**

```bash
git add server/centerRegistryApi.js server/syncUtils.js server/syncOutput.test.js server.js scraper/push_to_render.js .gitignore
git commit -m "feat(sync): export authorizeAdminRequest and add gzip support for /api/sync-output"
```

---

### Task 3: Remote Scraper Job Manager (`server/scraperManager.js`)

**Files:**
- Create: `server/scraperManager.js`
- Test: `server/scraperManager.test.js`

**Interfaces:**
- Consumes:
  - `loadSecretConfig` from `./centerRegistryApi.js` (to compute `renderSyncConfigured` and secret values for log redaction)
  - Optional `isAuthBridgeBusy: () => boolean` callback injected by `server.js` (for mutual exclusion `409`)
  - Optional `spawnFn` injection (defaults to `child_process.spawn`) for deterministic unit testing
- Produces: `createScraperManager({ rootDir, scraperDir, statePath, env, spawnFn, isAuthBridgeBusy, nowFn })` returning:
  - `getCapabilities() -> { enabled, disabledReason, chromePathConfigured, chromePathExists, isTermux, platform, nodeVersion, renderSyncConfigured }`
  - `getStatus() -> { capabilities, state, currentJob, trigger, startedAt, remainingQueue, pausedJob, failedJobs, notification, scheduler, session, lastRun, lastPush, logCount }`
  - `getLogs(afterSeq = 0) -> { lines: [{ seq, ts, stream, text }], nextSeq }`
  - `start(jobId, opts = {}) -> { ok, statusCode?, error?, state }` (validates allowlist `slot | recon | kms_reports | transport | full_cycle | fast_cycle | push_render`, `mode` in `auto | date_filter | cumulative`, `forceSlot` boolean, `trigger` `'manual' | 'scheduled'`)
  - `stop() -> Promise<{ ok, state }>`
  - `resume() -> { ok, statusCode?, error?, state }`
  - `updateScheduler(patch) -> { ok, scheduler }`
  - `onAuthenticated() -> void` (clears `auth_required` notification without auto-starting unless user clicks Resume)
  - `isBusy() -> boolean` (`state === 'running' || state === 'stopping'`)
  - `redactText(text) -> string`
  - `registerExtraSecret(secret) -> void` / `clearExtraSecrets() -> void` (lets `server/scraperAuthBridge.js` register transient passwords for log scrubbing during submission)
  - `shutdown() -> Promise<void>` (clears scheduler timer, stops active child gracefully)

- [ ] **Step 1: Write failing unit tests in `server/scraperManager.test.js`**

Use a fake `spawnFn` returning an `EventEmitter` with `stdout`/`stderr` streams and `kill()`. Test:
1. Unknown `jobId` returns `{ ok: false, statusCode: 400 }`; invalid `mode` is ignored or rejected cleanly with `400`.
2. Mutual exclusion: starting while `running` returns `409`; starting while `isAuthBridgeBusy() === true` returns `409`.
3. `RENDER=true` (without `REMOTE_SCRAPER_ENABLED=1`) sets `capabilities.enabled === false` and `start()` returns `503`.
4. Exit code `42` on `recon` inside `full_cycle` halts queue immediately in `paused_auth_required` with `pausedJob: 'recon'`, `remainingQueue: ['recon', 'kms_reports', 'slot', 'transport']`, and `notification.type === 'auth_required'`. Calling `resume()` re-spawns `recon` first and then continues the queue.
5. Non-auth exit code `1` on `recon` inside `full_cycle` logs warning, records `'recon'` in `failedJobs`, continues to `kms_reports` / `slot` / `transport`, triggers `autoPushRender` (`push_to_render.js`), and ends in `completed_with_warnings`. Calling `resume()` retries `failedJobs`.
6. Scheduled `full_cycle` passes `--scheduled` to `society_transport_scraper.js` and omits `--force` on `slot_scraper.js`; manual `full_cycle` with `{ forceSlot: true }` omits `--scheduled` and passes `--force`.
7. `stop()` kills active child and clears `remainingQueue`.
8. Log ring buffer keeps at most 500 lines and `redactText()` masks `ADMIN_PIN`, `SYNC_SECRET`, `Bearer <token>`, and registered extra secrets.
9. Scheduler defaults to `{ enabled: false, intervalMinutes: 60, cycleType: 'fast_cycle', autoPushRender: true }`, persists to `scraper/.remote_state.json`, and `tickScheduler()` does nothing while `enabled: false`, `running`, or `paused_auth_required`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/scraperManager.test.js`
Expected: FAIL (`Cannot find module './scraperManager.js'`).

- [ ] **Step 3: Implement `server/scraperManager.js`**

- Allowlisted job map (`JOB_SCRIPTS`, `CYCLE_QUEUES`, `VALID_TRANSPORT_MODES`).
- Spawn via `spawnFn(process.execPath, [scriptPath, ...args], { cwd: scraperDir, shell: false, env: childEnv })` with `EUPARJAN_NON_INTERACTIVE: '1'` and `HEADLESS: env.HEADLESS || 'true'`.
- Line-buffer `stdout`/`stderr`, truncate lines to 1000 chars, redact secrets (`Bearer ...`, `ADMIN_PIN`, `SYNC_SECRET`, transient extra secrets), detect `[AUTH_REQUIRED]` sentinel in output as fallback even if exit code differs.
- Persist scheduler + last run/push metadata atomically (write tmp + rename) to `statePath` (`scraper/.remote_state.json`).
- Handle Windows `taskkill /PID <pid> /T /F` vs POSIX `SIGTERM` + 5s `SIGKILL` grace on `stop()`.
- Run 60s `setInterval(...).unref()` for scheduler checks (stopped cleanly on `shutdown()`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/scraperManager.test.js`
Expected: All tests PASS.

- [ ] **Step 5: Commit Task 3**

```bash
git add server/scraperManager.js server/scraperManager.test.js
git commit -m "feat(server): add Remote Scraper Job Manager with auth pause, scheduler, and log redaction"
```

---

### Task 4: Manual CAPTCHA Image Auth Bridge (`server/scraperAuthBridge.js`)

**Files:**
- Create: `server/scraperAuthBridge.js`
- Test: `server/scraperAuthBridge.test.js`

**Interfaces:**
- Consumes:
  - `loadUrls`, `launchBrowser`, `inspectPortalPage`, `STATE_PATH` from `scraper/lib/portal_core.js` via `createRequire(import.meta.url)`
  - Optional `isJobBusy: () => boolean`, `onAuthenticated: () => void`, `onSecretTransient: { register, clear }` callbacks from `server.js`
  - Optional `browserLauncher` / `ttlMs` / `urlsOverride` injection for unit testing without launching real Chrome
- Produces: `createScraperAuthBridge({ isJobBusy, onAuthenticated, onSecretTransient, ttlMs = 5 * 60 * 1000, browserLauncher, urlsOverride, statePath, env })` returning:
  - `isBusy() -> boolean` (true when browser/context is open)
  - `getPublicState({ includeImage = false } = {}) -> { state, expiresAt, lastError, authenticatedAt, fields, districts, defaultDistrictValue, pageUrl, captchaImageDataUrl? }`
  - `startSession() -> Promise<{ ok, statusCode?, error?, ... }>` (`409` if `isJobBusy()`)
  - `refreshCaptcha() -> Promise<{ ok, statusCode?, error?, ... }>`
  - `submitLogin({ districtValue, username, password, captcha }) -> Promise<{ ok, authenticated, statusCode?, error?, state }>` (never logs `password` or `captcha`; registers them briefly with `onSecretTransient` and clears in `finally`)
  - `cancel() -> Promise<{ ok: true, state: 'idle' }>`
  - `shutdown() -> Promise<void>`

- [ ] **Step 1: Write failing unit tests in `server/scraperAuthBridge.test.js`**

Test using a mock Playwright `browser`/`context`/`page` passed via `browserLauncher`:
1. `startSession()` returns `409` when `isJobBusy()` returns `true`.
2. `startSession()` opens `LOGIN_URL`, detects district `<select>` options (pre-selecting Betul), password/captcha fields, captures PNG base64 `data:image/png;base64,...`, and `getPublicState({ includeImage: false })` omits `captchaImageDataUrl` while `includeImage: true` includes it.
3. Idle TTL expires and closes `browser` + resets state to `idle` (test with `ttlMs: 50`).
4. `submitLogin()` with invalid login (still on `DistrictLogin.aspx`) keeps `state: 'awaiting_input'`, surfaces portal error text in `lastError`, refreshes CAPTCHA image, and does **not** retain `password` or `captcha` anywhere in returned state.
5. `submitLogin()` succeeding (landing on `DistrictWelcomeReg.aspx`) writes `storageState({ path: statePath })`, closes browser, sets `state: 'authenticated'`, and invokes `onAuthenticated()`.
6. `cancel()` closes browser immediately and resets `state: 'idle'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/scraperAuthBridge.test.js`
Expected: FAIL (`Cannot find module './scraperAuthBridge.js'`).

- [ ] **Step 3: Implement `server/scraperAuthBridge.js`**

- Dynamic ASP.NET WebForms login form discovery:
  - District `<select>`: match `id`/`name` `/dist/i` or `<select>` containing Betul/बैतूल option.
  - Password input: `input[type="password"]`.
  - CAPTCHA input: `input[type="text"]` matching `/cap|code|verif/i` (fallback: last visible text input).
  - Username input: `input[type="text"]` matching `/user|login|id|name/i` excluding captcha input.
  - CAPTCHA image: `img` matching `/captcha|cap|verif|code|handler/i` (fallback: largest visible non-logo `img` inside form), captured via `locator.screenshot({ type: 'png' })`.
  - Submit button: `input[type="submit"], button[type="submit"]` matching `/login|sign\s*in|submit/i` (fallback: first submit button).
  - Refresh control: `[id*="refresh" i], [id*="reload" i], a[title*="refresh" i], img[src*="refresh" i]` (fallback: `page.reload()`).
- Always close browser & clear timers inside `try/finally` on error, cancel, timeout, or success.
- Never log `password`, `captcha`, or full request bodies.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/scraperAuthBridge.test.js`
Expected: All tests PASS.

- [ ] **Step 5: Commit Task 4**

```bash
git add server/scraperAuthBridge.js server/scraperAuthBridge.test.js
git commit -m "feat(server): add Manual CAPTCHA Image Auth Bridge"
```

---

### Task 5: Authenticated `/api/scraper/*` Router & `server.js` Wiring

**Files:**
- Create: `server/scraperApi.js`
- Modify: `server.js` (instantiate `scraperManager` + `scraperAuthBridge` + `createScraperRouter`, mount before static fallback, add `SIGINT`/`SIGTERM` shutdown)
- Test: `server/scraperApi.test.js`

**Interfaces:**
- Consumes:
  - `loadSecretConfig`, `authorizeAdminRequest` from `./centerRegistryApi.js`
  - `scraperManager` (Task 3) and `scraperAuthBridge` (Task 4)
- Produces:
  - `createScraperRouter({ rootDir, env, manager, authBridge }) -> async (req, res) => boolean`
  - Dual-prefix routes (`/api/scraper/...` and `/euparjan/api/scraper/...`):
    - `GET /status` (omits `captchaImageDataUrl`)
    - `GET /logs?after=<seq>`
    - `POST /start` (`{ jobId, mode?, forceSlot? }`)
    - `POST /stop`
    - `POST /resume`
    - `POST /push-render`
    - `POST /scheduler` (`{ enabled?, intervalMinutes?, cycleType?, autoPushRender? }`)
    - `GET /auth/state` (includes `captchaImageDataUrl`)
    - `POST /auth/start`
    - `POST /auth/refresh`
    - `POST /auth/submit` (`{ districtValue, username, password, captcha }`)
    - `POST /auth/cancel`

- [ ] **Step 1: Write failing unit tests in `server/scraperApi.test.js`**

Test with real `http.createServer` (matching `server/centerRegistryApi.test.js` style):
1. Returns `503` on `GET /api/scraper/status` and `POST /api/scraper/start` when no secrets configured.
2. Returns `401` when `X-Admin-Pin` is missing/wrong.
3. Accepts valid `X-Admin-Pin` and valid `Authorization: Bearer <SYNC_SECRET>`.
4. `GET /api/scraper/status` omits `captchaImageDataUrl`; `GET /api/scraper/auth/state` includes it.
5. `POST /api/scraper/start` returns `400` on unknown `jobId` and `409` when busy.
6. Works on `/euparjan/api/scraper/status` prefix too.
7. Non-matching paths return `false` so `server.js` falls through cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/scraperApi.test.js`
Expected: FAIL (`Cannot find module './scraperApi.js'`).

- [ ] **Step 3: Implement `server/scraperApi.js` and wire into `server.js`**

- In `server/scraperApi.js`: check prefix match first, call `loadSecretConfig` + `authorizeAdminRequest` on every matched route before reading body/executing, enforce `64 KB` max JSON body limit, never log `req` body on `/auth/submit`.
- In `server.js`: instantiate `scraperManager` (with `statePath: path.join(ROOT_DIR, 'scraper', '.remote_state.json')`) and `scraperAuthBridge` wired mutually exclusively via `isAuthBridgeBusy` / `isJobBusy` and `onAuthenticated` + `onSecretTransient`. Add `handleGracefulShutdown` on `SIGINT` and `SIGTERM` calling `authBridge.shutdown()` and `scraperManager.shutdown()` before closing the HTTP server.

- [ ] **Step 4: Run tests**

Run: `node --test server/scraperApi.test.js server/scraperManager.test.js server/scraperAuthBridge.test.js server/syncOutput.test.js server/centerRegistryApi.test.js; node --check server.js`
Expected: All PASS, exit `0`.

- [ ] **Step 5: Commit Task 5**

```bash
git add server/scraperApi.js server/scraperApi.test.js server.js
git commit -m "feat(server): expose authenticated /api/scraper control and auth-bridge routes"
```

---

### Task 6: Frontend Remote Scraper Control Panel & Navigation

**Files:**
- Create: `src/modules/scraper/scraperApiClient.js`
- Create: `src/modules/scraper/CaptchaLoginModal.jsx`
- Create: `src/modules/scraper/RemoteScraperPanel.jsx`
- Modify: `src/components/layout/Sidebar.jsx` (add `scraper` item with `Cpu` icon, Hindi: `रिमोट स्क्रैपर`, English: `Remote Scraper`)
- Modify: `src/App.jsx` (add `MODULE_META.scraper` + lazy import `RemoteScraperPanel`)

**Interfaces:**
- Consumes: `/api/scraper/*` REST contract from Task 5 using `X-Admin-Pin` header read from `sessionStorage.getItem('euparjan_scraper_pin')` (cleared on Lock or `401`).
- Base path helper: reuse the app's base URL convention (relative `./api/scraper/...` or matching `src/utils/scraperSync.js` base handling so both `/` and `/euparjan/` work).

- [ ] **Step 1: Check `src/utils/scraperSync.js` base URL pattern briefly**

Read `src/utils/scraperSync.js` lines 1–30 before creating `scraperApiClient.js` so URL resolution matches the repo exactly.

- [ ] **Step 2: Create `src/modules/scraper/scraperApiClient.js`**

Export `getStoredPin()`, `setStoredPin(pin)`, `clearStoredPin()`, and typed fetch wrappers for `fetchScraperControlStatus`, `fetchScraperLogs`, `startScraperJob`, `stopScraperJob`, `resumeScraperJob`, `triggerPushRender`, `saveSchedulerConfig`, `fetchAuthState`, `startAuthSession`, `refreshAuthCaptcha`, `submitAuthLogin`, `cancelAuthSession`.

- [ ] **Step 3: Create `src/modules/scraper/CaptchaLoginModal.jsx`**

- Renders District `<select>` (pre-selected to `defaultDistrictValue`), Username input (only if `fields.hasUsername`), Password input (`type="password"`, cleared immediately on submit/cancel/close), live CAPTCHA `<img>` (`captchaImageDataUrl`), Refresh CAPTCHA button, CAPTCHA text input (`autoComplete="off"`, `autoCorrect="off"`, `autoCapitalize="none"`), idle countdown timer to `expiresAt`, inline portal error banner (`lastError`), Cancel, and Submit Login.
- Never stores password or CAPTCHA outside transient component state; always calls `onClose()` / clears fields on unmount.

- [ ] **Step 4: Create `src/modules/scraper/RemoteScraperPanel.jsx`**

- Admin PIN unlock card (no unauthenticated API polling on mount — avoids `401` noise on public Render visitors!).
- Clear `503` unconfigured message and `capabilities.enabled === false` card (explaining scraping runs on your K20 Pro / local laptop host, not Render).
- Status banner (`Idle`, `Running`, `Paused — Login Required`, `Stopping`, `Completed w/ Warnings`, `Error`, `Completed`), session file status, last Render push + `sourceHost` + **Push to Render** button, **Open Login & CAPTCHA** button, **Lock** button.
- Prominent `auth_required` banner with **Open Login & CAPTCHA** and (when paused) **Resume Queue**.
- Task cards: **Run Full Cycle** (with **Force Slot Scrape** checkbox), **Run Fast Cycle**, plus individual cards for *Slot Booking*, *PND & Procurement*, *KMS Reports*, *Society Transport* (with `mode` selector), and contextual **Stop** / **Resume** / **Retry Failed**.
- Scheduler card (toggle ON/OFF, interval `30/60/90/120/240` min, `Fast`/`Full` cycle, `Auto-push to Render`, **Save Schedule**).
- Dark terminal-style Live Log Viewer polling `/api/scraper/logs?after=<seq>` every `2s` while `running`/`stopping` and `10s` while idle, paused automatically when `document.visibilityState !== 'visible'`, with **Copy Logs** and **Auto-scroll** toggle.
- Consistent soft-neumorphic Tailwind classes and Hindi/English typography matching `TopBar.jsx` / `SummaryDashboard.jsx`.

- [ ] **Step 5: Wire navigation in `src/components/layout/Sidebar.jsx` and `src/App.jsx`**

- Import `Cpu` in `Sidebar.jsx` and add `{ id: 'scraper', labelHindi: 'रिमोट स्क्रैपर', labelEnglish: 'Remote Scraper', icon: Cpu }`.
- Lazy-import `RemoteScraperPanel` in `App.jsx`, add `MODULE_META.scraper`, render `{resolvedModule === 'scraper' && <RemoteScraperPanel />}`.

- [ ] **Step 6: Verify build and lint**

Run: `npm run build; npx eslint src/modules/scraper src/components/layout/Sidebar.jsx src/App.jsx`
Expected: `vite build` succeeds cleanly; ESLint reports **0 new errors** in the newly added/changed code (pre-existing errors outside touched lines left alone).

- [ ] **Step 7: Commit Task 6**

```bash
git add src/modules/scraper src/components/layout/Sidebar.jsx src/App.jsx
git commit -m "feat(ui): add Remote Scraper Control Panel and manual CAPTCHA login modal"
```

---

### Task 7: Termux K20 Pro Setup Guide, Live Smoke Check & Docs Sync

**Files:**
- Create: `docs/TERMUX_K20_PRO_SETUP.md`
- Verify: `PROJECT_DOCS.md` (updated automatically by `.git/hooks/post-commit`)

- [ ] **Step 1: Write `docs/TERMUX_K20_PRO_SETUP.md`**

Include exact copy-pasteable steps for:
1. Installing Termux from F-Droid (avoid Play Store build).
2. `pkg update && pkg upgrade && pkg install nodejs-lts git chromium`.
3. Cloning repo, `npm ci`, `cd scraper && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci`.
4. Running `npm run build` (from repo root).
5. Creating `scraper/.admin.env` (`ADMIN_PIN=...`) and `scraper/.render.env` (`RENDER_URL=...`, `SYNC_SECRET=...`).
6. Running `termux-wake-lock`, setting `CHROME_PATH` (`command -v chromium-browser || command -v chromium`), `HEADLESS=true`, and starting `node server.js`.
7. Accessing `http://127.0.0.1:10000` (on phone) or `http://<phone-ip>:10000` (same Wi-Fi).
8. MIUI / HyperOS battery tips (disable Battery Saver for Termux, enable Autostart, lock app in Recents, keep plugged in).
9. `proot-distro` Ubuntu fallback if native Termux Chromium hits sandbox incompatibility.
10. Security note (keep port `10000` LAN-only or behind Tailscale/Cloudflare Tunnel; use Render for public HTTPS viewing).
11. Note on keeping laptop dual-mode workflows (`1_CLICK_UPDATE.bat`, `node daemon_sync.js`) intact whenever preferred.

- [ ] **Step 2: Run full test suite & build**

Run: `node --test scraper/lib/portal_core.test.js server/syncOutput.test.js server/centerRegistryApi.test.js server/scraperManager.test.js server/scraperAuthBridge.test.js server/scraperApi.test.js; npm run build`
Expected: All tests PASS and production build succeeds.

- [ ] **Step 3: Live local browser smoke check**

Start `node server.js` locally, verify:
- Unauthenticated `GET http://127.0.0.1:10000/api/scraper/status` returns `401`.
- Authenticated request with local `ADMIN_PIN` returns `200` with `capabilities.enabled: true`.
- Open `http://127.0.0.1:10000` in browser, navigate to **Remote Scraper**, unlock with PIN, confirm status banner, task cards, scheduler card, and log viewer render cleanly with zero console errors; test **Push to Render** / **Open Login & CAPTCHA** cancel cleanly (if portal reachable).
- Confirm existing Dashboard & Transport tabs render unchanged.
- Stop the local test server cleanly.

- [ ] **Step 4: Commit Task 7 and verify `git status` & `PROJECT_DOCS.md`**

```bash
git add docs/TERMUX_K20_PRO_SETUP.md
git commit -m "docs: add Redmi K20 Pro Termux setup guide for remote scraper"
git status
```
Check that no secrets (`state.json`, `.admin.env`, `.render.env`, `.remote_state.json`) are staged/tracked, and commit `PROJECT_DOCS.md` if updated by the `post-commit` hook.

---

## Self-Review Check

- **Spec coverage:** §5.1 → Task 1; §5.2 → Task 4; §5.3 → Task 3; §5.4 + gzip sync → Tasks 2 & 5; §5.5 → Task 6; §5.6 → Task 7; Dual-Mode laptop preservation → verified in Task 1 tests & Task 7 docs; Security & redaction → Tasks 2, 3, 4, 5, 6.
- **Review Focus coverage:** All 5 items pinned to explicit unit tests in Tasks 1, 2, 3, and 4.
- **Type consistency:** `authorizeAdminRequest`, `decodeSyncBody`, `applySyncFiles`, `createScraperManager`, `createScraperAuthBridge`, `createScraperRouter`, `AUTH_REQUIRED_EXIT_CODE`, `isNonInteractive`, `resolveLaunchOptions`, `createAuthRequiredError` match across every task's `Interfaces` block.
- **Proportion:** Concise task steps with signatures, exact values, and test assertions — no duplicated implementation bodies.
