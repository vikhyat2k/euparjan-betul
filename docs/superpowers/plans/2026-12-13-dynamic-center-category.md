# Dynamic Procurement Centre Category Conversion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable authorized, auditable, reversible mid-season and cross-season conversions of procurement centres between `society`, `godown`, and `mandi` across the entire Euparjan app, using transaction-date category attribution and clean portal split detection without duplicating centres or altering historical records.

**Architecture:** Option 1 — a pure temporal category resolver (`src/utils/centerCategoryRegistry.js`) operating on `scraper/output/center_category_history.json` (`centres` baselines + append-only `transitions[]`), served and validated through a shared Node HTTP module (`server/centerRegistryApi.js` mounted by both `server.js` and `vite.config.js`), mirrored in browser IndexedDB (`scraperSync.js`) + `useCenterRegistry()`, and conflict-safely merged across local/Render sync (`POST /api/sync-output`).

**Tech Stack:** Node.js (native `http`, `fs`, `crypto`, `node:test`), React 19, Vite 8 middleware, Tailwind CSS, IndexedDB, XLSX, Playwright/Chrome.

**Spec:** [`docs/superpowers/specs/2026-12-13-dynamic-center-category-design.md`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/docs/superpowers/specs/2026-12-13-dynamic-center-category-design.md)

## Global Constraints

- Zero existing centres (`5` Society, `15` Godown) may be auto-converted on startup, migration, or portal scrape; when `center_category_history.json` has `transitions: []` or is absent, all KPIs and centre counts match baseline `ea092ab`.
- Historical procurement, challan, stock, bag, and slot records stay untouched under their original `pcId`; never create duplicate centre entries or drop portal split quantities.
- All category mutations (`POST /api/center-transitions` and `/void`) must be authorized via timing-safe comparison against `ADMIN_PIN` (`scraper/.admin.env` / env) or `SYNC_SECRET` (`scraper/.render.env` / env), failing closed (`401`/`503`) if missing or invalid, and requiring `authorizedBy`, `authorizationRef`, `effectiveDate` (`YYYY-MM-DD`), and `reason` (`>= 3` chars).
- Audit entries are never deleted; errors are marked `status: 'voided'` with `voidInfo: { voidedAt, voidedBy, voidReason }`.
- Never log or expose secret values (`ADMIN_PIN`, `SYNC_SECRET`), and keep `scraper/.admin.env` gitignored alongside `scraper/.render.env`.

## Review Focus

1. **Same-day repeated conversion & void ordering:** Recording two transitions on the same `effectiveDate` must sort deterministically by `(effectiveDate ASC, recordedAt ASC, id ASC)`, and voiding the latest transition must restore the preceding state cleanly without deleting history -> *pinned in Task 1 & Task 2 tests*.
2. **SSRS intra-table duplicate rows vs. genuine `G + S` portal split:** Repeating rows inside `center_type_godown` or `center_type_society` (common in SSRS extracts) must deduplicate once per `(source, pcId)` without doubling totals, while a `pcId` appearing in both `center_type_godown` AND `center_type_society` merges into one record summing transactional quantities + retaining `byPortalType` -> *pinned in Task 4 tests*.
3. **Date format & boundary inclusivity:** Conversion `effectiveDate` is inclusive at `00:00` (`effectiveDate <= txYmd`); dates from challans (`DD-MMM-YYYY` or `YYYY-MM-DD`), slots (`DD/MM/YYYY`), and missing/empty inputs must normalize reliably without UTC timezone off-by-one shifts -> *pinned in Task 1 tests*.
4. **Render `/api/sync-output` overwriting newer remote conversions:** Pushing local `scraper/output/*.json` via `push_to_render.js` must union-merge `center_category_history.json` (`centres` union + `transitions[]` union by `id`, preferring `voidInfo`/newer status) rather than blindly overwriting -> *pinned in Task 2 tests*.
5. **Vite dev server middleware parity (`npm run dev`):** Running local dev via Vite must expose `/api/center-registry`, `/api/center-transitions`, and `/api/center-transitions/:id/void` identically to `server.js` using shared `server/centerRegistryApi.js` -> *pinned in Task 2*.

---

## File Structure Map

| File | Action | Responsibility |
|---|---|---|
| `src/utils/centerCategoryRegistry.js` | Create | Date normalization, baseline seeding, `resolveCenterCategoryAtDate`, timeline builder, portal discrepancy detector (`MOVED_ON_PORTAL` / `SPLIT_ON_PORTAL`). |
| `src/utils/centerCategoryRegistry.test.js` | Create | Unit tests for date normalization, repeated conversions, voiding, inclusive boundaries, and portal discrepancies. |
| `server/centerRegistryApi.js` | Create | Shared Node HTTP handler (`GET /api/center-registry`, `POST /api/center-transitions`, `POST /api/center-transitions/:id/void`, `POST /api/center-registry/push-render`), env fallback loader (`ADMIN_PIN`/`SYNC_SECRET`), atomic writes, and union-merge helper `mergeRegistryPayloads`. |
| `server/centerRegistryApi.test.js` | Create | Integration tests for auth fail-closed (`503`/`401`), conversion validation (`400`), atomic persistence, voiding, and sync union merge. |
| `server.js` | Modify | Mount `handleCenterRegistryRequest` and use `mergeRegistryPayloads` in `POST /api/sync-output` for `center_category_history.json`. |
| `vite.config.js` | Modify | Mount `handleCenterRegistryRequest` inside `scraperBridgePlugin`. |
| `.gitignore` | Modify | Add `scraper/.admin.env`. |
| `src/constants/reportSchemas.js` | Modify | Add `REPORT_TYPES.CENTER_CATEGORY_REGISTRY` and `REPORT_SCHEMAS` entry with `internalOnly: true`. |
| `src/modules/upload/DataUploadManager.jsx` | Modify | Skip `schema.internalOnly` schemas from upload cards. |
| `src/utils/scraperSync.js` | Modify | Add `center_category_history.json` to `SYNC_TARGETS`. |
| `src/hooks/useCenterRegistry.js` | Create | Shared hook managing `/api/center-registry` + IndexedDB sync + `euparjan:center-registry-updated` event + `submitConversion` / `voidTransition` / `pushToRender`. |
| `src/utils/dashboardAnalytics.js` | Modify | Fix `parseCenterTypeProcRows` SSRS deduplication & `G+S` merge; accept `{ centerRegistry, asOnDate }` in `computeDashboardAnalytics`. |
| `src/utils/societyTransportAnalytics.js` | Modify | Accept `registry` in `filterChallans` (`centerCategory`) and `aggregateTransportViews` (stamp `centerCategoryAtTx` per challan using `transportDateIso`). |
| `src/utils/gunnySheet.js` | Modify | Accept `centerRegistry` / `asOnDate` in `computeGunnyAnalytics`. |
| `src/utils/analyticsCategoryIntegration.test.js` | Create | Unit tests for `parseCenterTypeProcRows`, `computeDashboardAnalytics` as-on resolution, and `aggregateTransportViews` / `filterChallans` transaction-date attribution. |
| `src/modules/transport/CenterConversionModal.jsx` | Create | Authorized modal for converting category (`PIN/Secret`, `Officer`, `Order Ref`, `Effective Date`, `Reason`, `Godown/Routes`) + Confirm same-date guard + Void sub-modal. |
| `src/modules/transport/TransportMapping.jsx` | Modify | Use `useCenterRegistry()`, add `As-On Date` picker, `Portal Discrepancy Banner`, `Convert Category ⇄` row button, and `Conversion History` tab with CSV export, Void action & Render Push button. |
| `src/modules/dashboard/SummaryDashboard.jsx` | Modify | Pass `centerRegistry` & editable `asOnDate` to `computeDashboardAnalytics` & `computeGunnyAnalytics`; show Portal Discrepancy banner / converted badge. |
| `src/modules/dashboard/CenterDrilldownDrawer.jsx` | Modify | Display conversion timeline, active/historical category badge, and `G+S` portal split breakdown when present. |
| `src/modules/reports/MappingReport.jsx` | Modify | Replace static `CENTER_CATEGORIES` category counting with `useCenterRegistry()` + merged `parseCenterTypeProcRows`. |
| `src/modules/acceptance/PendingAcNoteReport.jsx` | Modify | Replace duplicate `ctMap` & `portalCenterType` precedence with shared `parseCenterTypeProcRows` + `useCenterRegistry()`. |
| `src/modules/procurement/ProcurementOverview.jsx` | Modify | Classify centres dynamically via `useCenterRegistry()`. |
| `src/modules/slot/SlotReports.jsx` | Modify | Evaluate per-slot metrics by `s.booking_date` and centre/cumulative rows by `reportDate` via `useCenterRegistry()`. |
| `src/modules/transport/Messenger.jsx` | Modify | Route & zero-mask live metrics via `useCenterRegistry()`, and evaluate daily comparison snapshots by selected date `ymd`. |
| `src/modules/gunnybag/GunnyBagAlerts.jsx` | Modify | Pass `centerRegistry` into `computeGunnyAnalytics`. |
| `src/components/ui/CommandPalette.jsx` | Modify | Reflect dynamic active categories and merged centres via `useCenterRegistry()`. |
| `src/modules/transport/SocietyTransportReport.jsx` | Modify | Pass `registry` into `filterChallans`/`aggregateTransportViews` and expose category filter + historical-category pill per challan/society. |

---

### Task 1: Pure Temporal Category Engine & Discrepancy Detector

**Files:**
- Create: `src/utils/centerCategoryRegistry.js`
- Test: `src/utils/centerCategoryRegistry.test.js`

**Interfaces:**
- Consumes: `CENTER_CATEGORIES` from `src/constants/centerMapping.js` (optional `fallbackCategories` parameter, default imported `CENTER_CATEGORIES`)
- Produces:
  - `VALID_CENTER_CATEGORIES` (`['society', 'godown', 'mandi']`)
  - `normalizeCategoryDateYmd(dateInput, fallbackYmd?) -> string` (`'YYYY-MM-DD'`)
  - `createBaselineRegistry(fallbackCategories?) -> Registry`
  - `normalizeRegistry(rawRegistry, fallbackCategories?) -> Registry`
  - `resolveCenterCategoryAtDate(pcId, dateInput, registry, fallbackCategories?) -> { pcId, name, category, godown, mappedGodowns, initialCategory, isConvertedAtDate, activeTransition, history }`
  - `getCategoryAtImmediatePriorDate(pcId, effectiveDateYmd, registry, fallbackCategories?) -> { category, godown, mappedGodowns }`
  - `detectPortalCategoryDiscrepancies(kmsReports, registry, asOnYmd?, fallbackCategories?) -> Array<Discrepancy>`

- [ ] **Step 1: Write failing unit tests for date normalization, multi-step conversion timeline, same-day ordering, voiding, and portal split discrepancies**

```javascript
// src/utils/centerCategoryRegistry.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCategoryDateYmd,
  createBaselineRegistry,
  resolveCenterCategoryAtDate,
  detectPortalCategoryDiscrepancies,
} from './centerCategoryRegistry.js';
import { CENTER_CATEGORIES } from '../constants/centerMapping.js';

test('normalizeCategoryDateYmd handles ISO, DD/MM/YYYY, DD-MMM-YYYY, Date without timezone shift', () => {
  assert.equal(normalizeCategoryDateYmd('2026-12-16'), '2026-12-16');
  assert.equal(normalizeCategoryDateYmd('2026-12-16T23:45:00+05:30'), '2026-12-16');
  assert.equal(normalizeCategoryDateYmd('05/12/2026'), '2026-12-05');
  assert.equal(normalizeCategoryDateYmd('3-Dec-2026'), '2026-12-03');
  assert.equal(normalizeCategoryDateYmd(new Date(2026, 11, 13, 0, 5, 0)), '2026-12-13');
});

test('createBaselineRegistry preserves initial categories with zero transitions', () => {
  const reg = createBaselineRegistry(CENTER_CATEGORIES);
  assert.equal(reg.transitions.length, 0);
  const res = resolveCenterCategoryAtDate('59431075', '2026-12-13', reg, CENTER_CATEGORIES);
  assert.equal(res.category, 'godown');
  assert.equal(res.isConvertedAtDate, false);
});

test('resolveCenterCategoryAtDate supports repeated G->S->G conversions and inclusive effectiveDate boundaries', () => {
  const reg = {
    schemaVersion: 1,
    centres: {
      '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown', initialGodown: 'समिति गोदाम शाहपुर', initialMappedGodowns: [] },
    },
    transitions: [
      { id: 't1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T09:00:00Z', status: 'active', mappedGodowns: [{ godownId: 'g1', name: 'Gupta Warehouse' }] },
      { id: 't2', pcId: '59431075', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-24', relatedGodown: 'समिति गोदाम शाहपुर (नया)', recordedAt: '2026-12-24T10:00:00Z', status: 'active' },
    ],
  };
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-15', reg).category, 'godown');
  const dec16 = resolveCenterCategoryAtDate('59431075', '2026-12-16', reg);
  assert.equal(dec16.category, 'society');
  assert.equal(dec16.mappedGodowns[0].name, 'Gupta Warehouse');
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-23', reg).category, 'society');
  const dec24 = resolveCenterCategoryAtDate('59431075', '2026-12-24', reg);
  assert.equal(dec24.category, 'godown');
  assert.equal(dec24.godown, 'समिति गोदाम शाहपुर (नया)');
});

test('resolveCenterCategoryAtDate sorts same-day transitions deterministically and respects voided status', () => {
  const reg = {
    schemaVersion: 1,
    centres: { '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown' } },
    transitions: [
      { id: 't2', pcId: '59431075', previousCategory: 'society', newCategory: 'godown', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T14:00:00Z', status: 'voided' },
      { id: 't1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T09:00:00Z', status: 'active' },
    ],
  };
  assert.equal(resolveCenterCategoryAtDate('59431075', '2026-12-16', reg).category, 'society');
});

test('detectPortalCategoryDiscrepancies flags moved and split centres without mutating registry', () => {
  const kmsReports = {
    reports: {
      center_type_godown: { rows: [['', 'Betul', 'Shahpur 59431075', '10', '500', '500', '0', '0', '0'], ['', 'Betul', 'Chicholi 59431056', '20', '1000', '900', '900', '900', '0']] },
      center_type_society: { rows: [['', 'Betul', 'Chicholi 59431056', '15', '800', '800', '800', '800', '0']] },
    },
  };
  const reg = createBaselineRegistry(CENTER_CATEGORIES);
  const alerts = detectPortalCategoryDiscrepancies(kmsReports, reg, '2026-12-13', CENTER_CATEGORIES);
  assert.ok(alerts.some((a) => a.pcId === '59431056' && a.type === 'SPLIT_ON_PORTAL'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/utils/centerCategoryRegistry.test.js`
Expected: FAIL with `Cannot find module '.../src/utils/centerCategoryRegistry.js'`

- [ ] **Step 3: Implement `src/utils/centerCategoryRegistry.js`**

Write clean, zero-mutation pure functions:
- `normalizeCategoryDateYmd(dateInput, fallbackYmd)` using explicit regex matchers (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MMM-YYYY`, and local `getFullYear/getMonth/getDate` for `Date` instances so IST midnight never shifts by UTC offset). For ISO timestamp strings like `'2026-12-16T23:45:00+05:30'`, extract the leading calendar date `YYYY-MM-DD` directly when present before falling back to local Date formatting.
- `createBaselineRegistry` & `normalizeRegistry` preserving baseline `centres` + `transitions`.
- `resolveCenterCategoryAtDate` sorting active transitions (`t.status !== 'voided'`) by `effectiveDate`, `recordedAt`, `id`, selecting the latest entry with `effectiveDate <= targetYmd`.
- `detectPortalCategoryDiscrepancies` comparing `center_type_godown` & `center_type_society` extracted unique PC IDs against active category: emitting `SPLIT_ON_PORTAL` if present in both tables (unless covered by an active transition for that centre) and `MOVED_ON_PORTAL` if present in only one table whose type mismatches active registry category.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/utils/centerCategoryRegistry.test.js`
Expected: PASS (`5` tests passed, `0` failed)

- [ ] **Step 5: Commit Task 1**

```powershell
git add src/utils/centerCategoryRegistry.js src/utils/centerCategoryRegistry.test.js
git commit -m "feat(registry): add temporal center category resolver and portal discrepancy detector"
```

---

### Task 2: Server Registry API, Shared Vite Middleware & Merge-Safe Sync

**Files:**
- Create: `server/centerRegistryApi.js`
- Create: `server/centerRegistryApi.test.js`
- Modify: `server.js`
- Modify: `vite.config.js`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: `src/utils/centerCategoryRegistry.js` (`createBaselineRegistry`, `normalizeRegistry`, `resolveCenterCategoryAtDate`, `VALID_CENTER_CATEGORIES`), `src/constants/centerMapping.js` (`CENTER_CATEGORIES`)
- Produces:
  - `loadSecretConfig({ rootDir, env }) -> { adminPin, syncSecret, authConfigured }`
  - `mergeRegistryPayloads(existingRaw, incomingRaw, fallbackCategories?) -> Registry`
  - `createCenterRegistryRouter({ rootDir, outputDir, env }) -> async (req, res) => Promise<boolean>` (returns `true` if handled, `false` otherwise)

- [ ] **Step 1: Write failing integration tests for API auth fail-closed, validation, atomic save, voiding, and union merge**

```javascript
// server/centerRegistryApi.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createCenterRegistryRouter, mergeRegistryPayloads } from './centerRegistryApi.js';

function startTestServer(router) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const handled = await router(req, res);
      if (!handled) { res.writeHead(404); res.end(); }
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

test('centerRegistryApi fails closed without auth or when unconfigured, saves & voids with valid PIN', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eup-reg-'));
  try {
    const routerUnconf = createCenterRegistryRouter({ rootDir: tmpDir, outputDir: tmpDir, env: {} });
    const srv1 = await startTestServer(routerUnconf);
    const port1 = srv1.address().port;
    const res503 = await fetch(`http://127.0.0.1:${port1}/api/center-transitions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pcId: '59431075', newCategory: 'society', effectiveDate: '2026-12-16', reason: 'Full', authorizedBy: 'DM', authorizationRef: 'ORD-1' }),
    });
    assert.equal(res503.status, 503);
    srv1.close();

    const routerAuth = createCenterRegistryRouter({ rootDir: tmpDir, outputDir: tmpDir, env: { ADMIN_PIN: '998877' } });
    const srv2 = await startTestServer(routerAuth);
    const port2 = srv2.address().port;

    const res401 = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': 'wrong' },
      body: JSON.stringify({ pcId: '59431075', newCategory: 'society', effectiveDate: '2026-12-16', reason: 'Full', authorizedBy: 'DM', authorizationRef: 'ORD-1' }),
    });
    assert.equal(res401.status, 401);

    const resNoop = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({ pcId: '59431075', newCategory: 'godown', effectiveDate: '2026-12-16', reason: 'Same type', authorizedBy: 'DM', authorizationRef: 'ORD-1' }),
    });
    assert.equal(resNoop.status, 400);

    const resOk = await fetch(`http://127.0.0.1:${port2}/api/center-transitions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({ pcId: '59431075', newCategory: 'society', effectiveDate: '2026-12-16', reason: 'Capacity full', authorizedBy: 'DM Betul', authorizationRef: 'ORD-2026-10' }),
    });
    assert.equal(resOk.status, 200);
    const saved = await resOk.json();
    assert.equal(saved.registry.transitions.length, 1);
    assert.equal(saved.registry.transitions[0].previousCategory, 'godown');
    assert.equal(saved.registry.transitions[0].newCategory, 'society');

    const trId = saved.registry.transitions[0].id;
    const resVoid = await fetch(`http://127.0.0.1:${port2}/api/center-transitions/${trId}/void`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': '998877' },
      body: JSON.stringify({ voidBy: 'DM Betul', voidReason: 'Entered test date' }),
    });
    assert.equal(resVoid.status, 200);
    const voided = await resVoid.json();
    assert.equal(voided.registry.transitions[0].status, 'voided');
    assert.equal(voided.registry.transitions[0].voidInfo.voidReason, 'Entered test date');
    srv2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeRegistryPayloads performs conflict-safe union of centres and transitions preserving voidInfo', () => {
  const existing = { schemaVersion: 1, centres: { '59431075': { pcId: '59431075', initialCategory: 'godown' } }, transitions: [{ id: 'tr1', status: 'active' }, { id: 'tr_remote', pcId: '59431056', status: 'active' }] };
  const incoming = { schemaVersion: 1, centres: { '59431075': { pcId: '59431075', initialCategory: 'godown' } }, transitions: [{ id: 'tr1', status: 'voided', voidInfo: { voidedAt: '2026-12-17', voidedBy: 'DM', voidReason: 'Fix' } }, { id: 'tr_local', pcId: '59431059', status: 'active' }] };
  const merged = mergeRegistryPayloads(existing, incoming);
  assert.equal(merged.transitions.length, 3);
  assert.equal(merged.transitions.find((t) => t.id === 'tr1').status, 'voided');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/centerRegistryApi.test.js`
Expected: FAIL with `Cannot find module '.../server/centerRegistryApi.js'`

- [ ] **Step 3: Implement `server/centerRegistryApi.js`, wire into `server.js` and `vite.config.js`, and add `scraper/.admin.env` to `.gitignore`**

1. In `server/centerRegistryApi.js`:
   - Parse optional `scraper/.admin.env` (`ADMIN_PIN`) and `scraper/.render.env` (`SYNC_SECRET`) without overwriting `process.env` or logging secrets.
   - Timing-safe auth validator supporting `X-Admin-Pin` and `Authorization: Bearer` against configured `ADMIN_PIN` or `SYNC_SECRET` (`503` if neither configured, `401` on mismatch).
   - Routes (supporting optional `/euparjan` prefix):
     - `GET /api/center-registry`: reads `center_category_history.json` or returns fresh `createBaselineRegistry()`, alongside `{ authConfigured, authModes, renderSyncConfigured }`.
     - `POST /api/center-transitions`: validates body, anchors `centres[pcId]` baseline on first transition if absent, computes authoritative `previousCategory` using `resolveCenterCategoryAtDate` up to the insertion point (or previous active transition on `<= effectiveDate`? Spec: compute state immediately preceding the new entry -> if another active transition already has `effectiveDate <= target` and we append after it, take that prior state; check `previousCategory !== newCategory`), writes atomically via `.tmp` + `fs.renameSync`, returns `{ ok: true, transition, registry }`.
     - `POST /api/center-transitions/:id/void`: validates auth + `voidReason` + `voidedBy`/`voidBy` (`accepts both voidBy or voidedBy cleanly`), sets `status: 'voided'` + `voidInfo`, writes atomically.
     - `POST /api/center-registry/push-render`: if local `RENDER_URL` and `SYNC_SECRET` are configured, validates admin PIN and pushes `center_category_history.json` to `${RENDER_URL}/api/sync-output`.
   - Export `mergeRegistryPayloads(existingRaw, incomingRaw, fallbackCategories)`.
2. In `server.js`:
   - Mount `handleCenterRegistry(req, res)` right at top of request listener before static fallback.
   - In `handleRemoteSync`, when `name === 'center_category_history.json'`, read existing disk file (if present) and save `mergeRegistryPayloads(existingJson, incomingJson)` instead of blind overwrite.
3. In `vite.config.js`:
   - Mount `handleCenterRegistry(req, res)` in `scraperBridgePlugin` middleware before `next()` so Vite `npm run dev` & `vite preview` behave identically to `server.js`.
4. In `.gitignore`:
   - Add `scraper/.admin.env`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/centerRegistryApi.test.js`
Expected: PASS (`2` tests passed, `0` failed)

- [ ] **Step 5: Commit Task 2**

```powershell
git add server/centerRegistryApi.js server/centerRegistryApi.test.js server.js vite.config.js .gitignore
git commit -m "feat(api): add shared center registry endpoints, admin auth, and safe Render sync merge"
```

---

### Task 3: Schema Registration, Sync Pipeline & Shared `useCenterRegistry` Hook

**Files:**
- Modify: `src/constants/reportSchemas.js`
- Modify: `src/modules/upload/DataUploadManager.jsx`
- Modify: `src/utils/scraperSync.js`
- Create: `src/hooks/useCenterRegistry.js`

**Interfaces:**
- Consumes: `/api/center-registry`, `/api/center-transitions`, `/api/center-transitions/:id/void`, `/api/center-registry/push-render`, `centerCategoryRegistry.js`, `dataIngestion.js`
- Produces:
  - `REPORT_TYPES.CENTER_CATEGORY_REGISTRY` (`'center_category_history'`)
  - `useCenterRegistry() -> { registry, authConfigured, renderSyncConfigured, loading, error, reload, resolveCategory(pcId, dateInput), getProfile(pcId, dateInput), submitConversion(payload, secret), voidTransition(id, payload, secret), pushRegistryToRender(secret) }`

- [ ] **Step 1: Add `CENTER_CATEGORY_REGISTRY` to `reportSchemas.js`, hide `internalOnly` cards in `DataUploadManager.jsx`, and include in `SYNC_TARGETS` inside `scraperSync.js`**

- In `src/constants/reportSchemas.js`: add `CENTER_CATEGORY_REGISTRY: 'center_category_history'` and schema entry `{ id: REPORT_TYPES.CENTER_CATEGORY_REGISTRY, internalOnly: true, cardLabel: 'reg', nameHindi: 'केंद्र श्रेणी इतिहास', nameEnglish: 'Center Category Registry', format: 'json', module: [3] }`.
- In `src/modules/upload/DataUploadManager.jsx`: filter `REPORT_SCHEMAS.filter((s) => !s.internalOnly)` where upload schema cards are rendered.
- In `src/utils/scraperSync.js`: append `{ id: REPORT_TYPES.CENTER_CATEGORY_REGISTRY, file: 'center_category_history.json' }` to `SYNC_TARGETS`. Also update IndexedDB when empty object payload arrives or non-array registry arrives (already handled by `Array.isArray(data) ? data : [data]`), and dispatch `window.dispatchEvent(new CustomEvent('euparjan:center-registry-updated'))` when synced.

- [ ] **Step 2: Implement `src/hooks/useCenterRegistry.js`**

- Fetches `${BASE_PREFIX}/api/center-registry?t=${Date.now()}`, falls back to IndexedDB `getReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY)` (`extractFirstRecord`), and falls back cleanly to `createBaselineRegistry(CENTER_CATEGORIES)`.
- Exposes `submitConversion`, `voidTransition`, `pushRegistryToRender` which POST with `{ 'X-Admin-Pin': adminSecret, 'Content-Type': 'application/json' }`, update IndexedDB cache immediately via `ingestReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY, [data.registry], ...)`, and dispatch `euparjan:center-registry-updated` so all 9 screens re-render seamlessly.
- Note: also unwrap `[registry]` array shape returned by IndexedDB cleanly via `normalizeRegistry`.

- [ ] **Step 3: Verify ESLint & existing tests stay green**

Run: `npx eslint src/constants/reportSchemas.js src/modules/upload/DataUploadManager.jsx src/utils/scraperSync.js src/hooks/useCenterRegistry.js`
Expected: Exits with code `0` and zero warnings/errors.

- [ ] **Step 4: Commit Task 3**

```powershell
git add src/constants/reportSchemas.js src/modules/upload/DataUploadManager.jsx src/utils/scraperSync.js src/hooks/useCenterRegistry.js
git commit -m "feat(hooks): wire center category registry into IndexedDB sync and useCenterRegistry hook"
```

---

### Task 4: Portal Split Merge & Transaction-Date Analytics Engine

**Files:**
- Modify: `src/utils/dashboardAnalytics.js`
- Modify: `src/utils/societyTransportAnalytics.js`
- Modify: `src/utils/gunnySheet.js`
- Create: `src/utils/analyticsCategoryIntegration.test.js`

**Interfaces:**
- Consumes: `resolveCenterCategoryAtDate`, `detectPortalCategoryDiscrepancies` from `src/utils/centerCategoryRegistry.js`
- Produces:
  - `parseCenterTypeProcRows(kmsReports) -> Map<pcId, { portalCenterType, portalCategoriesPresent, isPortalSplit, byPortalType, farmers, procQtl, r2tQtl, tcHcQtl, acQtl, rejectedQtl }>`
  - `computeDashboardAnalytics({ ..., centerRegistry = null, referenceDate = new Date() })` (now includes `portalDiscrepancies` and per-centre `categoryProfile`, `portalCategoriesPresent`, `byPortalType`)
  - `filterChallans(challans, filters, centerRegistry = null)` (`filters.centerCategory`: `'all' | 'society' | 'godown' | 'mandi'`)
  - `aggregateTransportViews(challans, societiesMap, rulesInput, persistedMaster, centerRegistry = null)`
  - `computeGunnyAnalytics({ sheetData, procQtlByCenter, elapsedDays, centerRegistry = null, asOnDate = null })`

- [ ] **Step 1: Write failing integration tests for SSRS deduplication, `G+S` split merging, as-on dashboard analytics, and challan transaction-date attribution**

```javascript
// src/utils/analyticsCategoryIntegration.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCenterTypeProcRows, computeDashboardAnalytics } from './dashboardAnalytics.js';
import { filterChallans, aggregateTransportViews } from './societyTransportAnalytics.js';
import { computeGunnyAnalytics } from './gunnySheet.js';

const SPLIT_KMS = {
  reports: {
    center_type_godown: {
      rows: [
        ['', 'Betul', 'Shahpur 59431075', '10', '200.00', '200.00', '200.00', '200.00', '0'],
        ['', 'Betul', 'Shahpur 59431075', '10', '200.00', '200.00', '200.00', '200.00', '0'], // SSRS repeat inside same table
      ],
    },
    center_type_society: {
      rows: [
        ['', 'Betul', 'Shahpur 59431075', '5', '100.00', '100.00', '80.00', '80.00', '0'], // genuine second-period split
      ],
    },
  },
};

const TEST_REGISTRY = {
  schemaVersion: 1,
  centres: { '59431075': { pcId: '59431075', name: 'Shahpur', initialCategory: 'godown' } },
  transitions: [
    { id: 't1', pcId: '59431075', previousCategory: 'godown', newCategory: 'society', effectiveDate: '2026-12-16', recordedAt: '2026-12-16T08:00:00Z', status: 'active' },
  ],
};

test('parseCenterTypeProcRows deduplicates intra-table SSRS repeats and merges genuine G+S split without duplicates', () => {
  const map = parseCenterTypeProcRows(SPLIT_KMS);
  assert.equal(map.size, 1);
  const shahpur = map.get('59431075');
  assert.equal(shahpur.procQtl, 300);
  assert.equal(shahpur.tcHcQtl, 280);
  assert.equal(shahpur.farmers, 15);
  assert.equal(shahpur.isPortalSplit, true);
  assert.deepEqual(shahpur.portalCategoriesPresent, ['godown', 'society']);
  assert.equal(shahpur.byPortalType.godown.procQtl, 200);
  assert.equal(shahpur.byPortalType.society.procQtl, 100);
});

test('computeDashboardAnalytics respects referenceDate against centerRegistry without duplicating 59431075', () => {
  const dec13 = computeDashboardAnalytics({ kmsReports: SPLIT_KMS, centerRegistry: TEST_REGISTRY, referenceDate: new Date(2026, 11, 13) });
  assert.equal(dec13.centers.filter((c) => c.pcId === '59431075').length, 1);
  assert.equal(dec13.centers.find((c) => c.pcId === '59431075').category, 'godown');

  const dec16 = computeDashboardAnalytics({ kmsReports: SPLIT_KMS, centerRegistry: TEST_REGISTRY, referenceDate: new Date(2026, 11, 16) });
  assert.equal(dec16.centers.filter((c) => c.pcId === '59431075').length, 1);
  assert.equal(dec16.centers.find((c) => c.pcId === '59431075').category, 'society');
});

test('filterChallans and aggregateTransportViews use transportDateIso category at transaction date', () => {
  const challans = [
    { pcId: '59431075', challanNo: 'C1', transportDateIso: '2026-12-14', quantityQtl: 200, acceptedQtyQtl: 200, bags: 500, receivedGodown: 'G1', vehicleNo: 'MP48H1111' },
    { pcId: '59431075', challanNo: 'C2', transportDateIso: '2026-12-16', quantityQtl: 150, acceptedQtyQtl: 0, bags: 375, receivedGodown: '', vehicleNo: 'MP48H2222' },
  ];
  const socOnly = filterChallans(challans, { centerCategory: 'society' }, TEST_REGISTRY);
  assert.equal(socOnly.length, 1);
  assert.equal(socOnly[0].challanNo, 'C2');

  const gdnOnly = filterChallans(challans, { centerCategory: 'godown' }, TEST_REGISTRY);
  assert.equal(gdnOnly.length, 1);
  assert.equal(gdnOnly[0].challanNo, 'C1');

  const agg = aggregateTransportViews(challans, {}, {}, {}, TEST_REGISTRY);
  assert.equal(agg.categoryBreakdown.godown.challanCount, 1);
  assert.equal(agg.categoryBreakdown.society.challanCount, 1);
});

test('computeGunnyAnalytics uses dynamic registry category for effective asOnDate', () => {
  const res = computeGunnyAnalytics({
    sheetData: { rows: [{ pcId: '59431075', receivedBags: 1000, sheetProcQtl: 100 }] },
    centerRegistry: TEST_REGISTRY,
    asOnDate: '2026-12-16',
  });
  assert.equal(res.rows[0].category, 'society');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/utils/analyticsCategoryIntegration.test.js`
Expected: FAIL (`shahpur.procQtl` equals `200` instead of `300`, `socOnly.length` equals `2` instead of `1`, `dec16` returns `'godown'`, etc.).

- [ ] **Step 3: Update `dashboardAnalytics.js`, `societyTransportAnalytics.js`, and `gunnySheet.js`**

- In `src/utils/dashboardAnalytics.js`:
  - Rewrite `parseCenterTypeProcRows` with `seenInSource` Set (`'godown'`, `'society'`) so duplicate SSRS rows inside one report are ignored once, while genuine presence in both reports merges into a single record keeping `byPortalType`, `portalCategoriesPresent`, summed quantities/farmers, and `isPortalSplit: portalCategoriesPresent.length > 1`.
  - Update `computeDashboardAnalytics({ ..., centerRegistry = null, referenceDate = new Date() })` to resolve each centre's `profile = resolveCenterCategoryAtDate(pcId, referenceDate, centerRegistry, CENTER_CATEGORIES)` for `category`, `godown`, `mappedGodowns`, `isConvertedAtDate`, `activeTransition`, `conversionHistory`, plus `portalDiscrepancies = detectPortalCategoryDiscrepancies(kmsReports, centerRegistry, normalizeCategoryDateYmd(referenceDate))`. Also discover any unknown 8-digit portal PC IDs from `centerTypeLookup` cleanly (`...centerTypeLookup.keys()` in `allCodes`).
- In `src/utils/societyTransportAnalytics.js`:
  - Accept optional `centerRegistry` in `filterChallans` and `aggregateTransportViews`.
  - Compute `centerCategoryAtTx = resolveCenterCategoryAtDate(ch.pcId, ch.transportDateIso, centerRegistry).category` on each challan/aggregate (`categoryBreakdown: { society, godown, mandi }` with `challanCount`, `qtyQtl`, `acQtl`, `bags`).
- In `src/utils/gunnySheet.js`:
  - Accept optional `centerRegistry` & `asOnDate` in `computeGunnyAnalytics` and classify via `resolveCenterCategoryAtDate(row.pcId, asOnDate, centerRegistry, CENTER_CATEGORIES)`.

- [ ] **Step 4: Run all utility unit tests (`node --test`)**

Run: `node --test src/utils/centerCategoryRegistry.test.js src/utils/analyticsCategoryIntegration.test.js src/utils/societyTransportAnalytics.test.js scraper/tests/society_transport_db.test.js`
Expected: PASS across all test suites (`0` failed).

- [ ] **Step 5: Commit Task 4**

```powershell
git add src/utils/dashboardAnalytics.js src/utils/societyTransportAnalytics.js src/utils/gunnySheet.js src/utils/analyticsCategoryIntegration.test.js
git commit -m "feat(analytics): support portal split merge and transaction-date category attribution"
```

---

### Task 5: Wire Dynamic Category & Transaction-Date Resolution Across Portal Screens

**Files:**
- Modify: `src/modules/dashboard/SummaryDashboard.jsx`
- Modify: `src/modules/dashboard/CenterDrilldownDrawer.jsx`
- Modify: `src/modules/reports/MappingReport.jsx`
- Modify: `src/modules/acceptance/PendingAcNoteReport.jsx`
- Modify: `src/modules/procurement/ProcurementOverview.jsx`
- Modify: `src/modules/slot/SlotReports.jsx`
- Modify: `src/modules/transport/Messenger.jsx`
- Modify: `src/modules/gunnybag/GunnyBagAlerts.jsx`
- Modify: `src/components/ui/CommandPalette.jsx`
- Modify: `src/modules/transport/SocietyTransportReport.jsx`

**Interfaces:**
- Consumes: `useCenterRegistry` (`src/hooks/useCenterRegistry.js`), `resolveCenterCategoryAtDate` (`src/utils/centerCategoryRegistry.js`), `parseCenterTypeProcRows` (`src/utils/dashboardAnalytics.js`)

- [ ] **Step 1: Update `SummaryDashboard.jsx` & `CenterDrilldownDrawer.jsx`**

- In `SummaryDashboard.jsx`: use `useCenterRegistry()`, add interactive **"As-On Date"** selector (`asOnDate`, defaulting to `normalizeCategoryDateYmd(new Date())`) passed as `referenceDate` into `computeDashboardAnalytics({ ..., centerRegistry: registry, referenceDate })` and `computeGunnyAnalytics({ ..., centerRegistry: registry, asOnDate })`. Pass `center.conversionHistory` & `portalCategoriesPresent` cleanly into `CenterDrilldownDrawer`, plus show a compact advisory link in alerts when `analytics.portalDiscrepancies.length > 0` navigating to `'transportmapping'`.
- In `CenterDrilldownDrawer.jsx`: display centre's current category badge (converted vs initial), conversion history timeline list (if any), and portal `G+S` split breakdown badge when `center.portalCategoriesPresent?.length > 1`.

- [ ] **Step 2: Update `MappingReport.jsx`, `PendingAcNoteReport.jsx`, `ProcurementOverview.jsx`, `GunnyBagAlerts.jsx`, `CommandPalette.jsx`**

- `MappingReport.jsx`: remove static `Object.values(CENTER_CATEGORIES).filter(...)` counts; compute `socCount`, `godownCount`, `mandiCount` using `resolveCenterCategoryAtDate` across union of known PC IDs (`centerRegistry` + `kmsReports`) for active `asOnDate`, and use merged `parseCenterTypeProcRows` fallback loop dynamically via `resolveCategory(code, asOnDate)`.
- `PendingAcNoteReport.jsx`: import `parseCenterTypeProcRows` instead of duplicating `ctMap` parsing; classify each centre once via `resolveCategory(pcId, asOnDate)` (falling back to `ct?.portalCenterType` only if unknown unmapped code), add `asOnDate` filter chip (`Today` default), and display `Portal G+S Split` pill when `ct?.isPortalSplit`.
- `ProcurementOverview.jsx`: replace static `getCenterCategory(centerCode)` with `resolveCategory(centerCode)` from `useCenterRegistry()`.
- `GunnyBagAlerts.jsx`: pass `centerRegistry: registry` into `computeGunnyAnalytics`.
- `CommandPalette.jsx`: use `useCenterRegistry()` so search results list baseline + newly registered centres with live active category badges and active godown name.

- [ ] **Step 3: Update transaction-date screens (`SlotReports.jsx`, `Messenger.jsx`, `SocietyTransportReport.jsx`)**

- `SlotReports.jsx`: resolve each individual slot's category using `resolveCategory(normPcId || centre.pc_id, s.booking_date)` for `buckets` & `dateMap` (`godownSlots`, `godownQtl`, `societySlots`, `societyQtl`, `dueSlots`, `bookedQtl`, `pendingWithin7Qtl`, `expiredOver7Qtl`), while attributing scalar `wheatPurchaseMap` & `centreSummary` display row tag using `resolveCategory(normPcId || centre.pc_id, reportDate)` (zero duplicate centre rows).
- `Messenger.jsx`: use `useCenterRegistry()` so live transport/Smart-Upload classification evaluates today's active category and historical comparison date (`selectedCompareDate` / `ymd`) evaluates category via `resolveCategory(pcId, ymd)`.
- `SocietyTransportReport.jsx`: pass `registry` into `filterChallans` and `aggregateTransportViews`, add optional **Centre Type (`All | Society | Godown`)** filter pill reflecting transaction-date attribution, and display compact historical-category indicator on challan rows when `ch.centerCategoryAtTx` differs from baseline.

- [ ] **Step 4: Run ESLint across all updated modules**

Run: `npx eslint src/modules src/components src/utils src/hooks`
Expected: Exits with code `0` and zero errors.

- [ ] **Step 5: Commit Task 5**

```powershell
git add src/modules src/components/ui/CommandPalette.jsx
git commit -m "feat(modules): use temporal center registry and portal split merge across dashboards and reports"
```

---

### Task 6: Admin Conversion Workflow, Discrepancy Banner & Audit History Tab (`TransportMapping`)

**Files:**
- Create: `src/modules/transport/CenterConversionModal.jsx`
- Modify: `src/modules/transport/TransportMapping.jsx`

**Interfaces:**
- Consumes: `useCenterRegistry`, `detectPortalCategoryDiscrepancies`, `resolveCenterCategoryAtDate`, `normalizeCategoryDateYmd`, `STAFF_DIRECTORY`
- Produces:
  - `<CenterConversionModal isOpen center currentProfile prefillNewCategory prefillGodown portalObservedType onClose onSubmit={...} />`
  - `<TransportMapping />` featuring tabs (`समिति स्तरीय`, `गोदाम स्तरीय`, `श्रेणी परिवर्तन इतिहास / Conversion History`), **As-On Date** viewer, **Portal Category Discrepancy Banner** (`frm_rpt_CenterTypeWise_procurD.aspx`), per-row **Convert Category ⇄** action, **Conversion Audit Log Table** with CSV export, Authorized **Void** dialog, and **Sync Registry -> Render** action button (when `renderSyncConfigured`).

- [ ] **Step 1: Create `src/modules/transport/CenterConversionModal.jsx`**

Implement clean Soft-UI modal with:
- Read-only banner showing Centre `pcId`, `name`, active category & godown on `effectiveDate` (updating dynamically if user changes `effectiveDate` to verify prior state at that date!).
- Warning banner if another non-voided conversion already exists on the exact chosen `effectiveDate` requiring explicit confirmation checkbox.
- Target `newCategory` toggle (`society` vs `godown` vs `mandi`) prohibiting same-category selection.
- Fields:
  - `effectiveDate` (`<input type="date">`, required `YYYY-MM-DD`)
  - `reasonCode` dropdown (`GODOWN_FULL`, `GODOWN_AVAILABLE`, `ADMIN_ORDER`, `OTHER`) + editable `reason` textarea (required `>= 3` chars)
  - `relatedGodown` text/datalist input (required/pre-filled when converting to `godown`, optional warehouse ref when converting from `godown -> society`) and optional `mappedGodowns` note
  - `authorizedBy` text input (required), `authorizationRef` Order/Letter No. (required), `remarks` optional
  - `adminPin` password input (`ADMIN_PIN` or `SYNC_SECRET`; inline hint if `!authConfigured`)
- Submit calls `submitConversion`, shows inline error if `401`/`400`/`503`, closes and refreshes UI cleanly on `200`.

- [ ] **Step 2: Update `src/modules/transport/TransportMapping.jsx`**

- Replace static `Object.entries(CENTER_CATEGORIES)` loop with dynamic resolution over `Object.keys(registry.centres)` ∪ `Object.keys(CENTER_CATEGORIES)` ∪ discovered `kmsReports` centre IDs evaluated via `resolveCenterCategoryAtDate(pcId, asOnDate, registry, CENTER_CATEGORIES)` (guaranteeing `5` Society / `15` Godown initially with zero auto-conversions).
- Add compact **As-On Date** control in the header/filter strip (`asOnDate` defaulting to today).
- Compute `portalDiscrepancies = detectPortalCategoryDiscrepancies(kmsReports, registry, asOnDate)` and display an advisory Soft-UI amber/blue **Portal Category Change Detected (`frm_rpt_CenterTypeWise_procurD.aspx`)** banner with a `"Verify & Record Conversion →"` button opening `CenterConversionModal` pre-filled with portal values.
- Add **"Convert ⇄"** button on each centre card/row in both Society & Godown tabs.
- Add 3rd tab **`श्रेणी परिवर्तन इतिहास / Conversion History`** rendering all recorded `transitions` (active + voided cleanly badged) with columns: `क्र.`, `Centre ID & Name`, `Previous -> New`, `Effective Date`, `Related Godown`, `Reason`, `Authorized By & Order Ref`, `Recorded At`, `Status`, `Action (Void)`, plus CSV Export & `"Push Registry to Render"` button when `renderSyncConfigured`.

- [ ] **Step 3: Run ESLint & Vite production build**

Run: `npx eslint src/modules/transport/CenterConversionModal.jsx src/modules/transport/TransportMapping.jsx; npm run build`
Expected: ESLint exits `0` and Vite builds `dist/` cleanly with zero errors.

- [ ] **Step 4: Commit Task 6**

```powershell
git add src/modules/transport/CenterConversionModal.jsx src/modules/transport/TransportMapping.jsx
git commit -m "feat(ui): add authorized center conversion modal, audit history tab, and portal discrepancy banner"
```

---

### Task 7: Full Verification (Tests, Lint, Build & Headless Chromium Smoke Test)

- [ ] **Step 1: Run complete Node unit & API test suite**

Run: `node --test src/utils/centerCategoryRegistry.test.js src/utils/analyticsCategoryIntegration.test.js server/centerRegistryApi.test.js src/utils/societyTransportAnalytics.test.js scraper/tests/society_transport_db.test.js`
Expected: All suites PASS (`0` failed, `0` skipped).

- [ ] **Step 2: Run full project ESLint & production Vite build**

Run: `npm run lint; npm run build`
Expected: Both exit `0` with no errors.

- [ ] **Step 3: Run headless Chromium end-to-end verification against temporary `server.js` (`PORT=14526`)**

Write and run an inline Playwright check verifying:
1. Initial baseline in **परिवहन मेपिंग (`Transport Mapping`)** stays untouched: **`समिति स्तरीय केंद्र` = `5`**, **`गोदाम स्तरीय केंद्र` = `15`**, **`Conversion History` = `0`**.
2. Clicking **Convert ⇄** on a centre opens `CenterConversionModal` cleanly, enforces mandatory fields / PIN validation, and **cancelling** makes zero server writes.
3. Verify `/api/center-registry` responds `200 JSON`, `/api/center-transitions` rejects missing/bad PIN with `401`, and test in an isolated temp/mock verify OR verify **Dashboard**, **Level Reports**, **Pending AC Note**, **Society Transport**, and **Slot Reports** load cleanly with **`0` console errors and `0` page errors**.
4. Confirm git working tree has zero unintended modifications to `scraper/output/center_category_history.json` (no test mutations left behind).

- [ ] **Step 4: Commit any test/polish fixes if needed & report results cleanly**

---

## Plan Self-Review

1. **Spec coverage check:**
   - Temporal engine & `center_category_history.json` schema (Spec §§4.1, 5.1) -> Tasks 1 & 2.
   - Fail-closed Node Admin API + shared Vite middleware + Render sync conflict merge + `.gitignore` (Spec §§4.2–4.3) -> Tasks 2 & 3.
   - Portal SSRS deduplication & `G+S` split merge + non-destructive `frm_rpt_CenterTypeWise_procurD.aspx` discrepancy banner (Spec §5.2) -> Tasks 1, 4, 5, 6.
   - All 9 consumer screens + `SocietyTransportReport` tx-date & `SlotReports` slot-date classification (Spec §6.2) -> Tasks 4 & 5.
   - Authorized Admin Modal + Audit Trail + Void + As-On Date switcher (Spec §6.2) -> Task 6.
   - Verification criteria (Spec §8) -> Task 7.
2. **Type & signature consistency check:**
   - `resolveCenterCategoryAtDate(pcId, dateInput, registry, fallbackCategories)` matches across Tasks 1, 2, 4, 5, 6.
   - `REPORT_TYPES.CENTER_CATEGORY_REGISTRY` = `'center_category_history'` matches across `reportSchemas.js`, `scraperSync.js`, `useCenterRegistry.js`, and `server/centerRegistryApi.js`.
   - API routes (`/api/center-registry`, `/api/center-transitions`, `/api/center-transitions/:id/void`, `/api/center-registry/push-render`) match across Tasks 2, 3, and 6.
3. **Proportion check:** Concise, bite-sized steps cleanly scoped without writing full file implementations verbatim inside the plan.
