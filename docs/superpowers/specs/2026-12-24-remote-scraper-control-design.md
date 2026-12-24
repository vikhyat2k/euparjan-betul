# Remote Scraper Control Panel & Manual CAPTCHA Auth Bridge (Design)

- **Date:** 2026-12-24
- **Status:** Draft (pending builder check and user approval)
- **Size:** Project (backend job manager + Playwright auth bridge + frontend control UI + ARM64 Chromium support + Termux setup doc)

## 1. Intent and Why

Today, Euparjan Betul's dashboard is hosted on Render (`https://euparjan-betul.onrender.com`), while every scraping script (`slot_scraper.js`, `recon_scraper.js`, `kms_reports_scraper.js`, `society_transport_scraper.js`, `master_scraper.js`, `daemon_sync.js`) must be started manually from a laptop terminal because `ensureAuthenticatedSession()` waits on local `stdin` and expects a visible Chrome window for manual login/CAPTCHA.

A live probe from Render (`GET https://euparjan-betul.onrender.com/api/probe-portal`) returned `reachable: false` (`TimeoutError` after `10001 ms`), confirming MP e-Uparjan (`mpeuparjan.mp.gov.in`) cannot be scraped directly from Render's free-tier cloud IP.

The user wants to run scraping **without keeping their laptop switched on**, specifically on their **Redmi K20 Pro** (Android Termux, Snapdragon 855, 6–8 GB RAM, genuine Indian IP) — while still keeping Render as the public HTTPS dashboard viewer fed automatically via `/api/sync-output`. From any phone or PC browser, the user must be able to:
1. Complete e-Uparjan login & CAPTCHA manually (viewing the live server-fetched CAPTCHA image).
2. Start, stop, resume, schedule, and monitor scraping tasks remotely.
3. Get paused cleanly and notified when the portal session expires or requires CAPTCHA again, then resume after re-authenticating.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Move scraping execution, scheduling, log capture, and Render output pushing into the Node.js server (`server.js`) so the laptop is **no longer required** — while **keeping 100% of existing laptop workflows intact as a first-class option whenever desired**.
- Enable **Android Termux (ARM64) Chromium** execution via environment overrides (`CHROME_PATH`, `HEADLESS`) in `scraper/lib/portal_core.js` without breaking Windows/laptop runs.
- Provide a **Manual CAPTCHA Image Auth Bridge** (`server/scraperAuthBridge.js`) that keeps a live Playwright login page in memory, returns the district dropdown options and live CAPTCHA image (base64 data URL) to the authenticated Admin UI, submits user-entered credentials/CAPTCHA, verifies the landing URL, and writes `scraper/output/state.json`.
- Provide a **Remote Scraper Job Manager** (`server/scraperManager.js`) supporting Start, Stop, Resume (continuing remaining queued phases after auth pause), optional scheduled cycle timer, rolling log buffer, last-run summaries, single-job mutual exclusion, auth-expired pause (`paused_auth_required`), and automatic Render sync using the existing `/api/sync-output` contract (with optional gzip compression).
- Provide a **Remote Scraper Control Panel** UI (`src/modules/scraper/RemoteScraperPanel.jsx`) accessible from the app navigation with Admin PIN unlock, task cards, live status/logs, `auth_required` banner, and a manual CAPTCHA Login modal.
- Provide a step-by-step Termux setup guide (`docs/TERMUX_K20_PRO_SETUP.md`) covering F-Droid Termux, Chromium install, `termux-wake-lock`, MIUI battery optimization, `.admin.env` / `.render.env`, and `proot-distro` Ubuntu fallback.
- Preserve all existing dashboard modules, procurement calculations, data files, laptop batch/CLI scripts, and Render viewer behavior.

### Dual-Mode Execution Guarantee (User Requirement)
- **Laptop Interactive Mode (100% preserved default):** When `EUPARJAN_NON_INTERACTIVE` is unset, `1_CLICK_UPDATE.bat`, `1_CLICK_UPDATE.ps1`, `node daemon_sync.js`, `node master_scraper.js`, and direct CLI runs of `slot_scraper.js`, `recon_scraper.js`, `kms_reports_scraper.js`, and `society_transport_scraper.js` continue to behave identically to today (visible Chrome window, manual login with `[ENTER]`, Windows Chrome fallbacks, PowerShell window focus).
- **Remote / Headless Mode (opt-in via `server.js`):** Only activates when jobs are launched through `server/scraperManager.js`, which explicitly injects `EUPARJAN_NON_INTERACTIVE=1` and `HEADLESS=true` into child processes. Users can also optionally run this same control panel on their laptop (`http://localhost:10000`).
- **Coexistence with Render Sync:** Either the laptop or the K20 Pro can push fresh outputs to Render via `/api/sync-output` (`center_category_history.json` already merges safely via `mergeRegistryPayloads()`). Include an optional `sourceHost` metadata field (e.g., hostname) on sync requests so it is clear which machine last pushed. Avoid running both laptop and K20 Pro scrapes simultaneously against Render.

### Non-Goals
- Running Playwright/Chromium directly inside Render's `plan: free` instance (blocked by both IP timeout and 512 MB RAM / ephemeral filesystem).
- Removing, deprecating, or breaking `daemon_sync.js`, `master_scraper.js`, `1_CLICK_UPDATE.bat`, or any interactive laptop CLI workflow.
- Adding a database, WebSocket server, Redis queue, or third-party push notification service (FCM/Telegram/WhatsApp bot) in this iteration.
- Auto-deploying code updates or running `git push` from the server control panel. (Render receives data via HTTP `POST /api/sync-output` only.)
- Adding multi-user accounts or RBAC beyond the existing `ADMIN_PIN` / `SYNC_SECRET` mechanism.

### Anti-Goals (Failure even if it technically works)
- **Any CAPTCHA solving, OCR, bypass, or automated credential replay.** The user must manually view the live CAPTCHA image and manually type credentials and CAPTCHA every time auth is required.
- **Storing or logging secrets.** Portal passwords, CAPTCHA text, `ADMIN_PIN`, `SYNC_SECRET`, and `output/state.json` cookies must never be written to disk (other than Playwright's existing `state.json`), persisted in browser `localStorage`, or emitted in API logs/responses.
- **Hanging child processes waiting on `stdin`.** Under remote server execution, no scraper may ever block forever on `readline` prompts.
- **Exposing scraper control or CAPTCHA endpoints unauthenticated.** Every `/api/scraper/*` route that reads logs/state or triggers actions must fail closed (`503` if secrets unconfigured, `401` if invalid PIN/token).

## 3. Constraints

- **Existing Auth Reuse:** `server/centerRegistryApi.js` already implements `loadSecretConfig()`, `timingSafeCompare()`, and `authorizeAdminRequest()` accepting `X-Admin-Pin` or `Authorization: Bearer <token>` against `ADMIN_PIN` (`scraper/.admin.env`) or `SYNC_SECRET` (`scraper/.render.env`). Export and reuse `authorizeAdminRequest()` directly rather than duplicating auth logic.
- **Existing Render Sync Contract:** `server.js` already accepts `POST /api/sync-output` (with `Authorization: Bearer <SYNC_SECRET>`, currently 15 MiB max payload, merging `center_category_history.json`, skipping `state.json`, including `history/*.json`). Currently `push_to_render.js` sends 23 files (~8.58 MiB raw / ~9.09 MiB JSON-escaped wire size, growing ~0.33 MiB/day due to `history/*.json`). Render's free disk resets on sleep/restart, so full history sync must remain supported.
  - **Our call (confirm on approval):** Keep `/api/sync-output` 100% backwards-compatible for plain JSON and add optional `Content-Encoding: gzip` support (`zlib.gunzip` with a `50 MiB` decompressed safety cap + `15 MiB` compressed body limit) in `server.js` and `push_to_render.js` so unattended syncing shrinks ~85–90% and won't hit `413 Payload too large` in ~2–3 weeks.
- **Existing Runtime & Dependencies:** Root app uses ESM (`"type": "module"`, Node `>=20.0.0`) with zero backend frameworks (raw `http.createServer`). `scraper/` uses CommonJS (`"type": "commonjs"`) with `playwright: ^1.44.0` and `xlsx: ^0.18.5`. Do not add unnecessary npm dependencies.
- **Existing Render Read-Only Behavior:** On Render (`RENDER=true` or when `REMOTE_SCRAPER_ENABLED=0` / Chromium absent), the control panel must degrade cleanly to showing a clear status badge (e.g., `"Scraper runs on your local/K20 Pro host — not on Render"`) instead of crashing or returning opaque 500s.
- **Security:** `scraper/output/state.json` must remain blocked from HTTP download in `server.js` and excluded from Render sync payloads.
- **Codebase Findings — Interactive Prompts to Guard:**
  - `scraper/lib/portal_core.js` (`ensureAuthenticatedSession`) uses `promptEnter()`.
  - `scraper/recon_scraper.js` (lines 166–171, 364–367) uses `readline` directly instead of `ensureAuthenticatedSession()`, and calls `powershell` `AppActivate` (lines 124–126, Windows-only).
  - `scraper/slot_scraper.js` (lines 418–423 PowerShell `AppActivate`, lines 1727–1730 `readline` on fatal error).
  - `scraper/master_scraper.js` (lines 178–181 `readline` on fatal error).
  - `scraper/kms_reports_scraper.js` and `scraper/society_transport_scraper.js` already call `ensureAuthenticatedSession()` and `launchBrowser()`.
- **Platform:** Redmi K20 Pro runs Android (ARM64) with Termux (`pkg install nodejs-lts git chromium`). `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` avoids downloading x86_64/unsupported Chromium binaries. `CHROME_PATH` points to system Chromium (`/data/data/com.termux/files/usr/bin/chromium-browser` or distro path).

## 4. Approaches Considered

| Approach | Description | Trade-offs | Outcome |
|---|---|---|---|
| **1. Remote Scraper Control Panel + Manual CAPTCHA Image Auth Bridge + `CHROME_PATH` ARM64 support** | Add `scraperManager.js`, `scraperAuthBridge.js`, `/api/scraper/*` routes in `server.js`, a UI control panel + CAPTCHA login modal, non-interactive scraper exit code `42` on auth expiry, and `CHROME_PATH`/`HEADLESS` overrides in `portal_core.js`. Runs on K20 Pro (Termux) or any Indian VPS/laptop and pushes outputs to Render via `/api/sync-output`. | Clean phone-browser UX; zero extra cloud cost; uses genuine Indian IP; handles Termux headless execution cleanly. Requires keeping the K20 Pro awake/plugged in during scrape cycles (handled by `termux-wake-lock` + battery settings). | **Selected by user** |
| **2. Termux CLI-only (`node daemon_sync.js`) + X11/VNC desktop** | Run existing interactive scripts inside Termux with `termux-x11` or VNC to interact with a visible Chrome window. | Heavy RAM/battery overhead, clunky touch UX, no remote browser Start/Stop/Monitor panel. | Rejected |
| **3. Cloud VPS (Indian IP) / AWS Free Tier** | Provision an Indian-region VM to run Playwright remotely. | Costs money or credit card after free tier; AWS free tier lacks zero-card option (user previously ruled out credit-card options). | Rejected |

**Why Approach 1 fits best:** It keeps costs at ₹0, avoids credit cards, solves Render's geo-block/timeout by running on the user's K20 Pro Indian IP, gives full remote Start/Stop/Resume/Monitor/Auth control from any browser, and stays reusable if the user later moves scraping to an Indian VPS or laptop.

## 5. Architecture & Detailed Design

### 5.1 Browser Launch & Non-Interactive Session Guard (`scraper/lib/portal_core.js` + scrapers)

1. **`CHROME_PATH` & `HEADLESS` env support in `launchBrowser(options = {})`:**
   - Resolve `headless`: if `process.env.HEADLESS` is explicitly `'true'`/`'1'` or `'false'`/`'0'`, it takes **priority** over `options.headless` (because `slot_scraper.js` and `recon_scraper.js` currently hardcode `headless: false`). Otherwise use `options.headless ?? false`.
   - Resolve `executablePath`: if `options.executablePath` is set, use it; else if `process.env.CHROME_PATH` is set (and exists on disk), use it.
   - Build `args`: start from `options.args || ['--start-maximized']`. When running headless or using `CHROME_PATH` on non-Windows (`process.platform !== 'win32'`), strip `--start-maximized` if headless and ensure `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage`, and `--disable-gpu` are present (avoiding duplicates).
   - Keep existing Windows fallbacks (system Chrome channel + `%LOCALAPPDATA%\ms-playwright` cache) untouched when `CHROME_PATH` is unset.
   - **Call:** On Linux/Termux, if `CHROME_PATH` is configured and missing on disk, throw a clear error naming `CHROME_PATH` rather than falling through to Windows paths.

2. **Non-interactive auth sentinel (`AUTH_REQUIRED_EXIT_CODE = 42`):**
   - Export `AUTH_REQUIRED_EXIT_CODE = 42` and `isNonInteractive()` (`['1', 'true'].includes(String(process.env.EUPARJAN_NON_INTERACTIVE || '').toLowerCase())`) from `portal_core.js`.
   - In `ensureAuthenticatedSession()`:
     - When `state.json` is missing or check returns `redirected_to_login` (non-transient):
       - If `isNonInteractive()`, close the browser context cleanly, print `[AUTH_REQUIRED] <reason>` to stdout/stderr, and throw an error with `err.code = 'AUTH_REQUIRED'` and `err.exitCode = 42`.
       - Scrapers catching top-level errors exit with `42` when `err.code === 'AUTH_REQUIRED'` (never hanging on `readline`).
   - Guard all direct `readline` prompts, top-level exit codes, and Windows-only PowerShell calls:
     - `recon_scraper.js`: when `isNonInteractive()`, replace the inline manual login `readline` block with `[AUTH_REQUIRED]` exit `42`, skip the fatal `Press [Enter] to exit` prompt (preserving exit code `42` when `err.code === 'AUTH_REQUIRED'`, else `1`), and guard `execSync('powershell ...')` behind `process.platform === 'win32'`.
     - `slot_scraper.js`: when `isNonInteractive()`, skip the fatal `Press [Enter] to exit` prompt (preserving exit code `42` if `err.code === 'AUTH_REQUIRED'`, else `1`), and guard `execSync('powershell ...')` behind `process.platform === 'win32'`.
     - `kms_reports_scraper.js` (lines 348–351): preserve `err.exitCode === 42` (`AUTH_REQUIRED`) instead of unconditionally calling `process.exit(1)` in the top-level `.catch()`.
     - `society_transport_scraper.js` (lines 2823–2826): preserve `err.exitCode === 42` (`AUTH_REQUIRED`) instead of unconditionally calling `process.exit(1)` in the top-level `.catch()`.
     - `master_scraper.js`: skip fatal `Press [Enter] to exit` prompt when `isNonInteractive()`.
   - When `EUPARJAN_NON_INTERACTIVE` is unset, all scripts keep their exact existing interactive laptop behavior.

### 5.2 Manual CAPTCHA Image Auth Bridge (`server/scraperAuthBridge.js`, ESM)

Responsibilities: hold **at most one** live Playwright browser/context/page targeting `DistrictLogin.aspx` in memory so the user can authenticate remotely from any browser.

- **Lifecycle & Timeout:**
  - Idle timeout: **5 minutes** (`AUTH_SESSION_TTL_MS = 5 * 60 * 1000`). On timeout, `cancel()`, server shutdown, or successful login, always close `context` and `browser` and wipe in-memory state.
  - Because `server/` is ESM and `scraper/` is CommonJS, import `launchBrowser` and `loadUrls` via `createRequire(import.meta.url)` from `scraper/lib/portal_core.js`.
  - Runs with `headless: true` (unless `AUTH_BRIDGE_HEADLESS=false` for desktop debugging).
  - **Call:** Refuse to start an auth bridge session while a scraper job is actively spawning/running (`409 Conflict`), OR automatically pause only when no child browser is alive, preventing two Chromium instances from competing for RAM on K20 Pro.

- **State & Returned Data (no secrets ever returned or logged):**
  - States: `idle | opening | awaiting_input | submitting | authenticated | error`.
  - `startSession()`: opens `urls.LOGIN_URL` (`domcontentloaded` + brief settle), inspects the DOM to detect form selectors dynamically (with known ASP.NET WebForms patterns + fallback heuristics for MP e-Uparjan):
    - District `<select>`: locates the district dropdown (`select` whose `id`/`name` matches `/dist/i` or first `<select>` with >10 options including Betul/बैतूल). Extracts `{ value, label }[]` and pre-selects Betul if matched.
    - Username / User ID input (if present on the form): `input[type="text"]` matching `/user|login|id|name/i` excluding captcha inputs.
    - Password input: `input[type="password"]`.
    - CAPTCHA input: `input[type="text"]` matching `/cap|code|verif/i` (or positioned nearest the captcha image).
    - CAPTCHA image: locates `img` matching `/captcha|cap|verif|code|handler/i` (falling back to the largest non-logo `img` inside the login form). Captures a crisp PNG buffer via `captchaLocator.screenshot({ type: 'png' })` and returns it as `data:image/png;base64,...`.
    - Submit button: `input[type="submit"], button[type="submit"]` matching `/login|sign\s*in|submit/i` or first submit input inside the form.
    - Note: Because MP e-Uparjan's exact login field IDs can change between KMS seasons, also capture a fallback `fieldMeta` object describing detected fields (`hasDistrict`, `hasUsername`, `hasPassword`, `hasCaptcha`) and any visible server error message on the page (`span` / `div` matching `/invalid|wrong|incorrect|error|captcha|expired/i` after submission).
  - `refreshCaptcha()`: clicks the portal's refresh-captcha icon/button if found (`[id*="refresh" i], [id*="reload" i], a[title*="refresh" i], img[src*="refresh" i]`), waits for the CAPTCHA `<img>` `src` or reload to settle, otherwise reloads `urls.LOGIN_URL`, and returns the fresh CAPTCHA data URL + updated district list.
  - `submitLogin({ districtValue, username, password, captcha })`:
    - Validates required visible fields are non-empty; **never logs `password` or `captcha`**.
    - Selects district (waiting briefly for ASP.NET `__doPostBack` if `onchange` triggers postback, and re-reading page handles safely).
    - Fills username (if present), password, and CAPTCHA, clicks submit, waits for navigation or network settle (up to 25s).
    - Checks landing URL with `inspectPortalPage(page)` / `/District|Reports|Dashboard|frm_District/i` excluding `DistrictLogin.aspx`.
    - **On success:** saves `context.storageState({ path: STATE_PATH })`, verifies `STATE_PATH` exists and is non-empty, closes browser cleanly, sets state to `authenticated` (recording `authenticatedAt`), and notifies `scraperManager` (so the user can click Resume or auto-resume if opted in).
    - **On failure (wrong CAPTCHA / password / still on login):** extracts visible portal error text, re-captures the new CAPTCHA image, keeps state `awaiting_input` with `lastError` populated so the user can retry immediately without restarting the browser.
  - `getStatus()`: returns `{ state, expiresAt, lastError, authenticatedAt, fields, districts, defaultDistrictValue, captchaImageDataUrl, pageUrl }`. (Image included only on `/auth/status` or dedicated `/auth/captcha` — never persisted to disk.)
  - `checkExistingSession()`: lightweight check returning `{ hasStateFile: boolean, stateUpdatedAt: string | null }` (does **not** expose cookies or launch Chromium).
  - `cancel()`: closes browser/context immediately and resets state to `idle`.

### 5.3 Remote Scraper Job Manager (`server/scraperManager.js`, ESM)

Single-instance coordinator owned by `server.js`, persisting non-sensitive job metadata (last run status, schedule settings, queued tasks on pause) to `scraper/output/remote_job_state.json` — wait: check `cleanupOldOutputs()`!

> **Important Integration Call:** `portal_core.js` `cleanupOldOutputs()` deletes any file in `scraper/output/` not in its allowlist. Therefore:
> 1. Either store `remote_job_state.json` outside `scraper/output/` (e.g. `scraper/.remote_state.json`, gitignored and never synced to Render), **OR** add it to the allowlist.
> 2. **Our call:** Store at `scraper/.remote_state.json` (gitignored, sibling of `.admin.env` / `.render.env`) so it can never be wiped by `cleanupOldOutputs()`, never accidentally served under `/scraper/output/*.json`, and never pushed to Render.

- **Supported Job IDs (strict allowlist — never accept arbitrary shell commands or script paths):**
  - `slot`: `slot_scraper.js` (label: *Slot Booking*, supports optional `forceSlot: boolean` → `--force`; smart `< 50` delta skip when false)
  - `recon`: `recon_scraper.js` (label: *PND & Procurement*, fast)
  - `kms_reports`: `kms_reports_scraper.js` (label: *KMS Additional Reports*, fast)
  - `transport`: `society_transport_scraper.js` (label: *Society Transport*, supports optional `mode`: `auto | date_filter | cumulative`; scheduled runs also pass `--scheduled`)
  - `full_cycle`: sequential queue `['recon', 'kms_reports', 'slot', 'transport']` (runs each script individually as its own child process so pausing/resuming at the exact failed phase works reliably without invoking interactive `master_scraper.js`)
  - `fast_cycle`: sequential queue `['recon', 'kms_reports']`
  - `push_render`: runs `push_to_render.js` (data sync only, no browser/auth needed)

- **Scheduled vs. Manual Flag Gating (Our call — confirm on approval):**
  - **Timer-triggered (scheduled) runs:** pass `--scheduled` to `society_transport_scraper.js` (respecting `transport_sync_config.json` `08:00–10:00` and `22:00–24:00` IST windows + 6h cooldown) and omit `--force` on `slot_scraper.js` (keeping its smart `< 50` delta skip to save K20 Pro battery and portal load).
  - **Manual runs (UI clicks):** run `society_transport_scraper.js` immediately (no `--scheduled`) and expose a **Force Slot Scrape** checkbox (`forceSlot`, passing `--force`) on both the *Slot Booking* and *Run Full Cycle* controls.

- **State Machine:**
  - `idle`: no job running, no paused queue.
  - `running`: child process active (`currentJob`, `remainingQueue`, `trigger: 'manual' | 'scheduled'`, `pid`, `startedAt`, `phaseWarnings`).
  - `stopping`: SIGTERM (or taskkill `/T /F` on Windows) sent; awaiting child exit (5s grace before SIGKILL).
  - `paused_auth_required`: child exited with code `42` (or stdout/stderr matched `[AUTH_REQUIRED]`). **Immediately halts the queue**, stores `pausedJob` + `remainingQueue` (with `pausedJob` at the front so **Resume** retries that exact job then continues the rest of the queue), sets `notification = { type: 'auth_required', message, at }`.
  - `completed_with_warnings` / `error`:
    - **Our call (confirm on approval):** Inside multi-phase cycles (`full_cycle` / `fast_cycle`), on a **non-auth** phase failure (matching `daemon_sync.js` / `master_scraper.js` resilience against flaky SSRS pages), log a warning, keep previous JSON outputs for that phase, record the phase in `failedJobs` (enabling a one-click **Retry Failed** action), continue to the remaining phases, and **still run `autoPushRender`** for whatever succeeded. Set final state to `completed_with_warnings` (or `error` if a single standalone job failed or every phase in the cycle failed).
  - `completed`: all queued phases succeeded; if `autoPushRender` is enabled (and `renderSyncConfigured`), automatically runs `push_to_render.js` as a final step and updates `lastPushAt` / `lastPushStatus`.

- **Process Execution & Log Hygiene:**
  - Spawns `process.execPath` with `[path.join(scraperDir, scriptFile), ...safeArgs]` (`shell: false`, `cwd: scraperDir`).
  - Passes child env: `{ ...process.env, EUPARJAN_NON_INTERACTIVE: '1', HEADLESS: process.env.HEADLESS || 'true' }` (preserving `CHROME_PATH` if set).
  - Captures `stdout` and `stderr` line by line into an in-memory rolling ring buffer (max **500 lines**, trimmed at 1,000 chars/line) with timestamp & stream tag (`stdout`/`stderr`/`system`).
  - **Secret redaction:** regex-scrub any accidental `Bearer ...`, `ADMIN_PIN`, `SYNC_SECRET`, or password values before pushing to the ring buffer.
  - On `server.js` `SIGINT` / `SIGTERM`, cleanly stop any running child process and close any active auth bridge browser.

- **Built-in Scheduler (optional, off by default until user enables):**
  - Persists `{ enabled: boolean, intervalMinutes: number (default 60, min 15, max 720), cycleType: 'fast_cycle' | 'full_cycle', autoPushRender: boolean (default true) }` in `scraper/.remote_state.json`.
  - **Call:** Default scheduler `enabled: false` on first install so nothing unexpectedly wakes Chromium on Termux until the user toggles it on.
  - Timer checks every 60s; when due and manager state is `idle` (never overlaps a running job or interrupts `paused_auth_required`), starts the configured cycle. When paused for auth, sets `nextRunAt` to null/waiting until resumed or manually triggered.

- **Capability Detection (`getCapabilities()`):**
  - Detects whether scraping is enabled on this host:
    - Disabled if `process.env.REMOTE_SCRAPER_ENABLED === '0'` or `'false'`, OR if `process.env.RENDER === 'true'` and `REMOTE_SCRAPER_ENABLED !== '1'`.
    - Reports `chromePathConfigured`, `chromePathExists`, `isTermux` (`Boolean(process.env.TERMUX_VERSION || process.env.PREFIX?.includes('com.termux'))`), `platform`, `nodeVersion`, and `renderSyncConfigured`.
  - On Render free tier, `/api/scraper/status` still responds `200` (when authorized) with `enabled: false` and a clear `disabledReason` so the UI explains how to connect/use the K20 Pro host.

### 5.4 HTTP API Surface (`server.js` + `server/scraperApi.js`, ESM)

All routes support both `/api/scraper/...` and `/euparjan/api/scraper/...` (matching existing `server.js` convention).

**Every `/api/scraper/*` route requires `authorizeAdminRequest()` from `server/centerRegistryApi.js`** (fail closed: `503` if neither `ADMIN_PIN` nor `SYNC_SECRET` is configured, `401` if invalid), **except** none — even read-only status/logs require auth because logs and session state are admin operational surfaces. (The public dashboard continues using existing `/api/scraper-status`.)

| Method & Path | Purpose | Notes |
|---|---|---|
| `GET /api/scraper/status` | Full control panel snapshot | Returns `capabilities`, `jobState`, `scheduler`, `session` (`hasStateFile`, `stateUpdatedAt`), `authBridge` (without repeating huge base64 image unless requested? **Call:** omit `captchaImageDataUrl` from `/status`, serve via `/auth/state` or `/auth/captcha` so frequent polling stays tiny!), `lastResults`, `logCount`. |
| `GET /api/scraper/logs?after=<seq>` | Incremental log lines | Returns `{ lines: [{ seq, ts, stream, text }], nextSeq }` for lightweight polling every 2s while running. |
| `POST /api/scraper/start` | Start a job or cycle | Body: `{ jobId, mode?, forceSlot? }`. Returns `409` if already running or auth bridge active; `400` on unknown `jobId`; `503` if disabled on host. |
| `POST /api/scraper/stop` | Stop active job | Sends SIGTERM (graceful tree kill), clears remaining queue. |
| `POST /api/scraper/resume` | Resume paused queue or retry failed phases | Retries `pausedJob` + `remainingQueue` (or `failedJobs` from last `completed_with_warnings`/`error` run). Returns `409` if nothing resumable or job already running. |
| `POST /api/scraper/push-render` | Push outputs to Render now | Runs `push_to_render.js` through the job manager (or returns `400` if `RENDER_URL`/`SYNC_SECRET` missing). |
| `POST /api/scraper/scheduler` | Update schedule config | Body: `{ enabled?, intervalMinutes?, cycleType?, autoPushRender? }`. Persists to `scraper/.remote_state.json`. |
| `GET /api/scraper/auth/state` | Current Auth Bridge state | Includes `captchaImageDataUrl`, `districts`, `defaultDistrictValue`, `fields`, `lastError`, `expiresAt`. |
| `POST /api/scraper/auth/start` | Open login page in headless Chromium | Returns `409` if a scraper job is running. |
| `POST /api/scraper/auth/refresh` | Refresh CAPTCHA image | Returns updated auth bridge state + new base64 image. |
| `POST /api/scraper/auth/submit` | Submit manual credentials + CAPTCHA | Body: `{ districtValue, username, password, captcha }`. Never logs body. Clears `paused_auth_required` notification on success and returns `{ ok, authenticated, state }`. |
| `POST /api/scraper/auth/cancel` | Close auth bridge browser | Releases Chromium RAM immediately. |

### 5.5 Frontend Control Panel (`src/modules/scraper/RemoteScraperPanel.jsx`)

- **Navigation entry:** Add a new sidebar item in `src/components/layout/Sidebar.jsx` (`id: 'scraper'`, Hindi: `रिमोट स्क्रैपर`, English: `Remote Scraper`, icon: `Cpu` or `RefreshCw`) and lazy-load it in `src/App.jsx` (`MODULE_META.scraper`).
  - **Call:** Show a small amber dot badge on the sidebar item if the last known scraper status is `paused_auth_required` (checked lazily once unlocked / never spamming unauthenticated 401s on public Render visitors!).
- **Admin PIN Gate:**
  - Prompt for Admin PIN (`sessionStorage` only — **never** `localStorage` — with a **Lock** button to clear it).
  - Before unlock, show a clean unlock card explaining that scraping controls require the server's Admin PIN.
  - Handle `401` (wrong PIN → clear and show error), `503` (secret not configured), and `enabled: false` (e.g., opened on Render → show clear message explaining scraping runs on K20 Pro / local host).
- **UI Layout (consistent with existing dashboard soft-neumorphic theme & Hindi/English typography):**
  1. **Status Banner:** Current state badge (`Idle`, `Running`, `Paused — Login Required`, `Stopping`, `Error`, `Completed`), active job name, elapsed time, session file status, Render sync status (`Last pushed` + **Push to Render** button).
  2. **`auth_required` Alert Banner (when paused for login):** Prominent amber/red banner with one-click **Open Login & CAPTCHA** button and (once authenticated) **Resume Queue** button.
  3. **Task Cards:**
     - One-click **Run Full Cycle** (`recon → kms_reports → slot → transport`), **Run Fast Cycle** (`recon → kms_reports`).
     - Individual job cards: *Slot Booking* (with **Force Slot Scrape** toggle), *PND & Procurement*, *KMS Reports*, *Society Transport* (with mode selector: `auto` / `date_filter` / `cumulative`).
     - Contextual **Stop** / **Resume** / **Retry Failed** / **Start** controls.
  4. **Scheduler Card:** Toggle Auto-Sync (`OFF` by default), interval selector (30m / 60m / 90m / 120m / 240m), cycle type (`Fast` vs `Full`), `Auto-push to Render` toggle, and **Save Schedule** button.
  5. **Manual CAPTCHA Login Modal:**
     - Shows detected **District** `<select>` (pre-selected to Betul when present).
     - **Username** input (shown only if `fields.hasUsername` is true).
     - **Password** input (`type="password"`, cleared from React state immediately on submit/close).
     - Large, crisp **CAPTCHA Image** preview with **Refresh CAPTCHA** button and text input (`autoComplete="off"`, `autoCorrect="off"`, `autoCapitalize="none"`).
     - Countdown timer to the 5-minute idle expiry, **Cancel**, and **Submit Login** button.
     - Displays portal error text inline if login fails, with the refreshed CAPTCHA already loaded.
     - On success, closes modal and offers immediate **Resume Paused Tasks** if a queue is waiting.
  6. **Live Log Viewer:** Dark terminal-style scrollable panel polling `/api/scraper/logs?after=<seq>` every `2s` while running (or `10s` while idle, paused when tab hidden via `document.visibilityState`), with Copy Logs & Auto-scroll toggle.
- **Keep existing modules untouched:** Do not modify dashboard analytics, reports, Smart Print, or Center Registry behavior.

### 5.6 Android Redmi K20 Pro Termux Setup Guide (`docs/TERMUX_K20_PRO_SETUP.md`)

Document exact, copy-pasteable steps covering:
1. Installing **Termux** from F-Droid (not the outdated Play Store build).
2. `pkg update && pkg upgrade && pkg install nodejs-lts git chromium`.
3. Cloning the repo, `npm ci`, `cd scraper && npm ci` with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.
4. Building frontend (`npm run build`).
5. Configuring `scraper/.admin.env` (`ADMIN_PIN=...`) and `scraper/.render.env` (`RENDER_URL=...`, `SYNC_SECRET=...`).
6. Running `termux-wake-lock`, setting `CHROME_PATH` (verifying path with `command -v chromium-browser || command -v chromium`), `HEADLESS=true`, and starting `node server.js`.
7. Accessing the control panel from the phone browser (`http://127.0.0.1:10000`) or another device on the same Wi-Fi (`http://<phone-ip>:10000`).
8. **MIUI / HyperOS battery tips** for Redmi K20 Pro: disable Battery Saver restrictions for Termux, enable Autostart, lock Termux in Recents, keep plugged in during long cycles.
9. **Fallback (`proot-distro` Ubuntu):** if native Termux Chromium encounters sandbox/Playwright incompatibility, steps to install Ubuntu ARM64 via `proot-distro` and run Chromium from there.
10. **Security note:** do not expose port `10000` directly to the public internet without HTTPS/Tailscale/Cloudflare Tunnel; use Render for public viewing.

## 6. Security & Secret Handling

- **No hardcoded secrets** anywhere in code, docs, or tests.
- **Fail-closed auth:** all `/api/scraper/*` routes use `authorizeAdminRequest()` (`401` invalid / `503` unconfigured).
- **No cookie/session leakage:** `state.json` remains blocked by `server.js` static handler and omitted from `/api/sync-output` and `push_to_render.js`.
- **No password/CAPTCHA retention:** auth bridge inputs exist only transiently during Playwright `fill()`, never stored in disk files, React `sessionStorage`/`localStorage`, or logs.
- **Command injection prevention:** `scraperManager` maps allowlisted `jobId` keys to static filenames and passes `shell: false` to `spawn()`; transport `mode` is validated against `Set(['auto', 'date_filter', 'cumulative'])`.
- **Single-browser RAM guard:** Auth bridge and scraper jobs are mutually exclusive (`409 Conflict`) to stay safe within K20 Pro RAM.
- **Log redaction:** scrubber masks `ADMIN_PIN`, `SYNC_SECRET`, `Bearer <token>`, and submitted password/CAPTCHA strings from log lines before buffering.
- **Note on `src/modules/scraper/RemoteScraperPanel.jsx` PIN handling:** PIN stays in `sessionStorage` only (cleared on tab close or Lock click), matching the existing transient admin session pattern.

## 7. Left to the Builder

- Exact CSS/Tailwind class choices matching `SummaryDashboard.jsx` / `TopBar.jsx` aesthetics.
- Exact selector heuristics for MP e-Uparjan `DistrictLogin.aspx` (verify against live `DistrictLogin.aspx` HTML if accessible from the build machine, otherwise keep robust fallback selectors + clear error reporting).
- Whether to split `src/modules/scraper/` into `RemoteScraperPanel.jsx`, `CaptchaLoginModal.jsx`, and `scraperApiClient.js` for readability.
- Exact interval dropdown options and polling backoff details (as long as hidden-tab pausing is respected).
- Exact wording of Hindi/English labels beyond the required titles.
- Auto-push retry/timeout duration for `push_to_render.js` (recommend 60s timeout).
- Adding `scraper/.remote_state.json` to `.gitignore`.

## 8. Verification Plan

1. **Unit tests (Node `node:test` or existing test runner):**
   - `server/scraperManager.test.js`: job allowlist enforcement, mutual exclusion (`409`), exit code `42` → `paused_auth_required` keeping `pausedJob` at head of `remainingQueue`, `resume` picks up exact paused job, non-auth failure inside `full_cycle` continues remaining phases + records `failedJobs` + triggers `autoPushRender` (`completed_with_warnings`), scheduled runs pass `--scheduled` to `transport` and omit `--force` on `slot`, manual runs omit `--scheduled` and pass `--force` when `forceSlot: true`, `stop` clears queue, secret redaction in logs, scheduler respects `enabled: false` and never interrupts `running` / `paused_auth_required`, capability detection disables on `RENDER=true`.
   - `server/scraperApi.test.js`: unauthenticated `/api/scraper/*` requests return `401` (or `503` when secrets unset), valid `X-Admin-Pin` and `Authorization: Bearer` succeed, unknown `jobId` returns `400`, `/api/scraper/status` omits `captchaImageDataUrl`, and `/api/sync-output` accepts both plain JSON and `Content-Encoding: gzip` (rejecting oversized decompressed payloads with `413`).
   - `scraper/lib/portal_core.test.js`: `launchBrowser` option builder honors `HEADLESS=true` over `{ headless: false }`, honors `CHROME_PATH`, appends Linux/ARM64 flags on non-Windows without duplicates, `ensureAuthenticatedSession` raises `AUTH_REQUIRED` (code `42`) instead of calling `readline` when `EUPARJAN_NON_INTERACTIVE=1`, and preserves interactive behavior when unset.
2. **Build & Lint:**
   - `npm run build` succeeds cleanly.
   - `npm run lint` reports zero new errors/warnings in touched files.
3. **Live local verification:**
   - Start `node server.js` locally with `scraper/.admin.env`.
   - Open `Remote Scraper` module in browser, unlock with Admin PIN, verify status/capabilities render, test `auth/start` live CAPTCHA preview (if portal reachable) and `auth/cancel` cleanup, test `start`/`stop`/log streaming with a fast non-destructive job (`push_render` or mocked test), and verify existing Dashboard/Transport/Smart Print tabs remain unaffected.
   - Confirm `git status` shows no secrets (`state.json`, `.admin.env`, `.render.env`, `.remote_state.json`) tracked.
4. **Documentation:**
   - Update `PROJECT_DOCS.md` after implementation (automatically synced on commit via `post-commit` hook).
