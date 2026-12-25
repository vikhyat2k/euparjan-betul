# Remote Scraper Admin Panel Improvements (All 11) — Short Design

- **Date:** 2026-12-25
- **Size:** Focused enhancement across existing remote scraper modules (0 new npm deps)

## Intent & Scope
After running the Remote Scraper Control Panel live on the Redmi K20 Pro, add all 11 approved productivity, visibility, battery-saving, and mobile usability upgrades while preserving 100% of existing dual-mode laptop workflows and security boundaries.

## Scope (11 Targeted Upgrades)
1. **Live Progress Bar & Phase Counter:** Parse `[x/y]` / `Center x/y` / `Page x of y` lines from stdout into `progress: { current, total, label, percent, updatedAt }` on `getStatus()`.
2. **Single IST Timestamps:** Inject `TZ: env.TZ || 'Asia/Kolkata'` into child scraper envs and strip leading duplicate `[HH:MM:SS]` prefixes after checking raw line for `[AUTH_REQUIRED]`.
3. **Skip Current Phase:** `skipCurrent()` + authenticated `POST /api/scraper/skip` + **Skip Phase** button (multi-phase queue only; skips without adding to `failedJobs`).
4. **Log Filter Pills & Search:** Client-side `All` / `Errors` / `Warnings` pills + search input + `shown / total` count.
5. **Next-Run Countdown + Check Session:** Expose `nextRunAt` on `getStatus()` (honoring quiet hours); add lightweight zero-Chromium `checkSession()` (`POST /api/scraper/session/check`) using cookies from `state.json` (never returning or logging cookies).
6. **Mobile Top Bar & Touch Spacing:** Hide irrelevant `Search`, `PNG`, and `PDF Export` buttons on small screens for `moduleName === 'scraper'`; tighten mobile padding/touch targets.
7. **One-Tap Start Script (`scripts/start-k20.sh`):** Acquires `termux-wake-lock`, sets `TZ=Asia/Kolkata`, `CHROME_PATH=/usr/bin/chromium`, `HEADLESS=true`, enters Debian, and runs `node server.js`.
8. **Scheduler Quiet Hours (IST):** Persisted `quietHoursEnabled`, `quietStart` (`'23:30'`), `quietEnd` (`'06:30'`) supporting overnight wraparound, respected by `tickScheduler()` and `nextRunAt`.
9. **Data Freshness Card:** Core 5 JSON output files (`slot_raw.json`, `pnd_live.json`, `procurement_live.json`, `kms_reports.json`, `society_transport_db.json`) with size, last updated time, age, and stale highlight (>24h). Never exposes `state.json`.
10. **Browser Alert on Auth Required:** Updates `document.title` with `⚠ Login Required` when paused for login, plus optional `Notification` API alert toggle.
11. **Storage Usage Badge + Download Logs (`.txt`):** Reports total `scraper/output/` size and `history/*.json` footprint in `getStatus().outputHealth`, plus client-side `.txt` log download button.

## Security & Constraints
- Zero new npm dependencies; no changes to procurement calculations, Smart Print, or laptop CLI scripts.
- `POST /skip` and `POST /session/check` inherit fail-closed `authorizeAdminRequest()`.
- `checkSession()` never logs or returns cookie values; `outputHealth` never reads or lists `state.json`.
