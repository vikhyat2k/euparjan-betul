# Dynamic Procurement Centre Category Conversion — Design Specification

**Date:** 2026-12-13  
**Project:** Euparjan KMS 2026-27 (Betul District)  
**Status:** Ready for User Approval (Builder Check Completed)  

---

## 1. Intent & Why

Procurement centres in Betul District do not always stay permanently in one category throughout a procurement season or across consecutive KMS seasons:

1. **Godown Level -> Society Level:** When a godown-level procurement centre fills up and reaches storage capacity, procurement for that centre shifts to society-level operations (`center_type_society` on the portal).
2. **Society Level -> Godown Level:** Once accumulated stock at a society-level centre is lifted and a nearby godown becomes available, the centre converts to godown-level procurement (`center_type_godown` on the portal).
3. **Repeated Conversions:** A single centre (`pcId`) may switch back and forth between Society Level and Godown Level multiple times over different procurement periods.

Operational changes are reflected on the eUparjan MP portal report [`frm_rpt_CenterTypeWise_procurD.aspx`](https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx) under **उपार्जन स्थल का प्रकार चुनें** (`गोदाम स्तरीय` vs `समिति स्तरीय`).

Currently, all centre categories are hardcoded statically in [`src/constants/centerMapping.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/constants/centerMapping.js) (`CENTER_CATEGORIES` / `getCenterCategory`) and imported across 9 frontend modules/utilities without any timeline history, admin conversion workflow, or portal split handling. This design replaces static lookup with a temporal, auditable category registry backed by versioned JSON persistence + Node APIs + Render push sync (**Option 1**).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Replace hardcoded category checks with a configurable, temporal category resolution engine (`resolveCenterCategoryAtDate(pcId, txDate, registry)`).
- Record an immutable, centre-wise historical audit trail for every conversion (`pcId`, `centerName`, `previousCategory`, `newCategory`, `effectiveDate`, `reason`, `relatedGodown` / `mappedGodowns`, `remarks`, `authorizedBy`, `authorizationRef`, `recordedAt`, `status`).
- Preserve all historical procurement, challan, stock, bag, and slot records under their original centre identity (`pcId`) without creating duplicate centres or mutating historical rows.
- Support transaction-date category attribution wherever dates exist (`transportDateIso`, slot `booking_date`, daily comparison snapshot dates) and `"As-On Date"` classification for cumulative reports.
- Detect discrepancies and mid-season portal splits on `frm_rpt_CenterTypeWise_procurD.aspx` non-destructively (merges split quantities cleanly under one `pcId` and surfaces an advisory banner for admin review).
- Enforce authorized administrative control (Admin PIN/Secret + mandatory Officer Name, Order/Ref No., Effective Date, and Reason) for all conversions and void actions.

### Non-Goals & Anti-Goals
- **Zero auto-conversion of existing centres:** Running migrations, loading the app, or scraping the portal must NEVER automatically convert an existing centre or mutate historical data.
- **No external SQL database:** Uses the existing Node HTTP server (`server.js`), versioned JSON files in `scraper/output/`, IndexedDB (`euparjan_db`), and `push_to_render.js` sync pipeline (Option 1).
- **No hard deletion of audit entries:** Mistaken entries are marked `voided` via an authorized void action with void reason and officer attribution, preserving the full trail.

---

## 3. Approaches Considered

1. **Option 1 — Versioned JSON Registry + Shared Node API + IndexedDB & Render Sync (Chosen):** Store centre baselines and conversion transitions in `scraper/output/center_category_history.json` served and validated via shared Node endpoints (`server.js` and Vite dev/preview middleware), mirrored in browser `IndexedDB`, and pushed to Render via `push_to_render.js` with union merge protection. *Trade-off:* Zero external DB setup and works identically offline/localhost/Render; direct web edits on Render still depend on push/pull sync across full container redeploys.
2. **Option 2 — External PostgreSQL / Managed DB:** Hosted multi-user relational DB surviving Render restarts without pushing from laptop. *Trade-off:* Requires provisioning and configuring an external database service first.
3. **Option 3 — Browser-Only `IndexedDB` + Manual JSON Export/Import:** Purely client-side storage. *Trade-off:* Category conversions stay isolated to one browser unless manually exported and imported across devices.

---

## 4. Storage & Sync Architecture (Option 1)

### 4.1 Canonical Store (`scraper/output/center_category_history.json`)
Stored alongside other portal JSON datasets in `scraper/output/`:

```json
{
  "schemaVersion": 1,
  "season": "KMS 2026-27",
  "updatedAt": "2026-12-13T14:30:00.000Z",
  "centres": {
    "59431075": {
      "pcId": "59431075",
      "name": "आदिम जाति सेवा सहकारी समिति मर्या० शाहपुर",
      "initialCategory": "godown",
      "initialGodown": "समिति गोदाम शाहपुर",
      "initialMappedGodowns": []
    }
  },
  "transitions": [
    {
      "id": "tr_20261216_59431075_1765860000000",
      "pcId": "59431075",
      "centerName": "आदिम जाति सेवा सहकारी समिति मर्या० शाहपुर",
      "previousCategory": "godown",
      "newCategory": "society",
      "effectiveDate": "2026-12-16",
      "reasonCode": "GODOWN_FULL",
      "reason": "Godown reached storage capacity; operations shifted to society level.",
      "relatedGodown": "समिति गोदाम शाहपुर",
      "mappedGodowns": [
        { "godownId": "233100401001", "name": "गुप्ता लाजिस्टिक्स सिलपटी शाहपुर", "distanceKm": 18, "weighbridge": "" }
      ],
      "remarks": "Order verified with DM & FSO office",
      "authorizedBy": "District Manager / FSO",
      "authorizationRef": "DM-BTL/KMS26/2026-104",
      "portalObservedType": "society",
      "recordedAt": "2026-12-16T09:15:00.000Z",
      "source": "admin_ui",
      "status": "active",
      "voidInfo": null
    }
  ]
}
```

**Baseline Initialization Rule:**
- When `center_category_history.json` is absent or contains no `centres` entry for a given `pcId`, the resolver falls back cleanly in memory to `CENTER_CATEGORIES[pcId]` (`src/constants/centerMapping.js`) — guaranteeing zero changes to existing classifications on day 1 and requiring zero pre-migration scripts.
- When the first transition for a `pcId` is persisted, its pre-conversion baseline (`initialCategory`, `initialGodown`, `initialMappedGodowns`, `name`) is anchored into `centres[pcId]` so future changes to defaults can never alter historical pre-conversion attribution.

### 4.2 Server API, Shared Dev Middleware & Security (`server/centerRegistryApi.js`, `server.js`, `vite.config.js`)
Extract a shared Node HTTP handler module (**`server/centerRegistryApi.js`**) mounted identically by BOTH [`server.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/server.js) (production/standalone HTTP) and [`vite.config.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/vite.config.js) (`scraperBridgePlugin` for `npm run dev` & `vite preview` on port `5180`) so all routes behave identically in dev and production with `/api/...` and `/euparjan/api/...` prefixes:

1. `GET /api/center-registry` (and `/scraper/output/center_category_history.json`)
   - Returns the normalized JSON registry from `scraper/output/center_category_history.json` (or synthesized baseline with `transitions: []` when the file does not exist yet), plus `{ authConfigured: boolean, authModes: ['ADMIN_PIN', 'SYNC_SECRET'] }` metadata on `/api/center-registry`.
   - Sets `Cache-Control: no-cache` so freshly committed conversions reflect immediately on reload.
2. `POST /api/center-transitions`
   - **Authorization (Fail-Closed):** Reads `process.env.ADMIN_PIN` / `process.env.SYNC_SECRET`, falling back to `scraper/.admin.env` (`ADMIN_PIN`) and `scraper/.render.env` (`SYNC_SECRET`) when env vars are unset (never overwriting existing `process.env`, and never printing secret values). Validates `Authorization: Bearer <token>` or `X-Admin-Pin: <pin>` using `crypto.timingSafeEqual`. Accepts either configured `ADMIN_PIN` (if set) or configured `SYNC_SECRET`. If neither exists anywhere, returns `503` instructing how to set `ADMIN_PIN` or `SYNC_SECRET`.
   - **Validation:**
     - `pcId`: non-empty valid centre ID (existing mapped centre or discovered `8`-digit portal code).
     - `newCategory`: strictly `'society' | 'godown' | 'mandi'`.
     - `effectiveDate`: strict `YYYY-MM-DD`.
     - `reason`: non-empty trimmed string (`>= 3` chars).
     - `authorizedBy` and `authorizationRef`: non-empty trimmed strings.
     - Computes `previousCategory` authoritatively on the server from existing active transitions at `effectiveDate` (immediately prior state), rejecting true no-op conversions (`previousCategory === newCategory`) with `400 Bad Request`.
     - Multiple transitions on the same `effectiveDate` are ordered deterministically by `(effectiveDate ASC, recordedAt ASC, id ASC)`, with an interactive confirmation prompt in the UI if another transition already exists on that date.
     - Writes `center_category_history.json` atomically (`write temp + renameSync`).
3. `POST /api/center-transitions/:id/void`
   - Requires the same Admin PIN/Secret authorization + `{ voidReason, voidedBy }`.
   - Marks `status: 'voided'` and populates `voidInfo: { voidedAt, voidedBy, voidReason }`; never removes the row from `transitions[]`.

### 4.3 Client Sync & Safe Render Propagation
- Add `REPORT_TYPES.CENTER_CATEGORY_REGISTRY = 'center_category_history'` in [`src/constants/reportSchemas.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/constants/reportSchemas.js) (marked `internalOnly: true` and filtered out in [`DataUploadManager.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/upload/DataUploadManager.jsx) so it does not render as a manual Excel upload card).
- Extend `SYNC_TARGETS` in [`src/utils/scraperSync.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/scraperSync.js) to sync `center_category_history.json` into IndexedDB (`euparjan_db`) so offline / Render reads always have the registry cached, and update IndexedDB immediately on local admin save via `useCenterRegistry()` (`euparjan:center-registry-updated`).
- [`scraper/push_to_render.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/scraper/push_to_render.js) automatically pushes `center_category_history.json` alongside other `.json` files in `scraper/output/`.
- **Conflict-Safe Merge on `POST /api/sync-output` (`server.js`):** When `server.js` receives `center_category_history.json` via `/api/sync-output`, instead of blindly overwriting existing server transitions (in case an admin recorded an entry directly on Render), merge `centres` (union) and `transitions[]` (union by `id`, keeping whichever record has `voidInfo` / newer update) atomically before writing disk! Also add an optional `"Sync Registry -> Render"` action button in the local Admin panel (backed by `POST /api/center-registry/push-render` reading `scraper/.render.env`).
- Add `scraper/.admin.env` to [`.gitignore`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/.gitignore) alongside `scraper/.render.env`.

---

## 5. Pure Category Resolution Engine & Portal Split Logic

New pure ES module: **`src/utils/centerCategoryRegistry.js`** (shared cleanly across all React modules and Node `node --test` unit tests).

### 5.1 Core Resolution Rules (`resolveCenterCategoryAtDate`)
- **Date Normalization (`normalizeCategoryDateYmd`):**
  - Accepts `Date`, ISO strings (`2026-12-13`, `2026-12-13T10:20:00Z`), `DD/MM/YYYY` (slot booking format), and `DD-MMM-YYYY` (SSRS challan format) -> outputs local/IST calendar `YYYY-MM-DD`.
  - When `dateInput` is null/empty/unparseable, defaults to current calendar date (`todayYmd`).
- **Resolution Algorithm:**
  1. Look up baseline centre metadata (`registry.centres[pcId]` first, fallback to `CENTER_CATEGORIES[pcId]`, fallback to `{ category: 'society', name: pcId }`).
  2. Filter `registry.transitions` for `t.pcId === pcId && t.status !== 'voided'`.
  3. Find all matching entries with `t.effectiveDate <= targetYmd`, sorted ascending by `(effectiveDate, recordedAt, id)`.
  4. If `matches.length > 0`, active state at `targetYmd` comes from `latest = matches[matches.length - 1]`:
     - `category`: `latest.newCategory`
     - `godown`: if `latest.newCategory === 'godown'`, use `latest.relatedGodown || baseline.godown`; if `'society'`, store `relatedGodown` as advisory/previous warehouse while society routes come from `latest.mappedGodowns` (if provided) or baseline `mappedGodowns`.
     - `isConvertedAtDate`: `latest.newCategory !== baseline.initialCategory`
     - `activeTransition`: `latest`
  5. Otherwise return baseline `{ category: baseline.initialCategory, godown: baseline.initialGodown, mappedGodowns: baseline.initialMappedGodowns, isConvertedAtDate: false, activeTransition: null }`.
- **Same-Date Boundary Rule:** Conversion `effectiveDate` is **inclusive** starting `00:00` of `effectiveDate` (`effectiveDate <= txDateYmd`). Any transaction before `effectiveDate` resolves to the prior category; transactions on or after `effectiveDate` resolve to the new category until any subsequent conversion's `effectiveDate`.

### 5.2 Portal Split Merge & Discrepancy Detection (`dashboardAnalytics.js` + `centerCategoryRegistry.js`)
Look closely at how `frm_rpt_CenterTypeWise_procurD.aspx` (`center_type_godown` & `center_type_society` in `kms_reports.json`) behaves when a centre converts mid-season:

1. **Deduplicate Within Source, Merge Across `G` & `S` (`parseCenterTypeProcRows`):**
   - Currently `if (map.has(pcId)) continue;` discards a `pcId`'s second entry if it appears in both `center_type_godown` and `center_type_society` (and SSRS pages inside `kms_reports.json` can repeat the same row multiple times within one table).
   - **New behavior:**
     - Maintain `seenInSource` per source (`'godown'`, `'society'`) so duplicate SSRS page rows inside *one* report table are deduplicated once.
     - If a `pcId` legitimately appears in **both** `center_type_godown` and `center_type_society`: merge into a **single** centre record summing period quantities (`procQtl`, `r2tQtl`, `tcHcQtl`, `acQtl`, `rejectedQtl`) and summing `farmers` across the two period buckets (note `dashboardAnalytics.js` continues preferring cumulative `ready_to_transport.farmers` when present), while retaining `byPortalType: { godown: {...}, society: {...} }` and `portalCategoriesPresent: ['godown', 'society']`. **Zero duplicate centre entries.**
2. **Non-Destructive Portal Discrepancy Detection (`detectPortalCategoryDiscrepancies`):**
   - Given latest `kmsReports` (`center_type_godown` + `center_type_society`) and current `registry` (evaluated as of today):
     - If portal lists `pcId` in only ONE type (`portalType`) and `portalType !== activeRegistryCategory`: emit discrepancy `{ type: 'MOVED_ON_PORTAL', pcId, centerName, registryCategory, portalCategory: portalType, suggestedNewCategory: portalType }`.
     - If portal lists `pcId` in BOTH (`portalCategoriesPresent = ['godown', 'society']`) and `pcId` has zero active conversions recorded in `registry.transitions` covering those buckets: emit `{ type: 'SPLIT_ON_PORTAL', pcId, centerName, registryCategory, portalTypes: ['godown', 'society'], byPortalType }`.
   - **Strict Rule:** These alerts are advisory only — they provide a 1-click **"Review & Record Conversion →"** button that opens the authorized Admin Conversion Modal pre-filled with observed portal details, requiring Officer PIN, Effective Date, Order Ref, and Reason before saving.

---

## 6. Module-by-Module Integration Plan

### 6.1 Global Context / Hook (`src/hooks/useCenterRegistry.js`)
- Fetches `GET /api/center-registry` cleanly with fallback to IndexedDB cache (`getReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY)`) and `CENTER_CATEGORIES` baseline.
- Provides `{ registry, authConfigured, loading, error, reload, resolveCategory(pcId, dateInput), getProfile(pcId, dateInput), submitConversion(payload, adminSecret), voidTransition(id, payload, adminSecret) }`.
- Re-fetches on custom window events `euparjan:center-registry-updated` and `euparjan:data-updated`.

### 6.2 Per-Module Usage (All 9 Call Sites + Scraper Note)

| Module / Utility | Date Basis Used for Category Lookup | Specific Behavior Updates |
|---|---|---|
| [`societyTransportAnalytics.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/societyTransportAnalytics.js) & [`SocietyTransportReport.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/SocietyTransportReport.jsx) | **Challan Transaction Date (`transportDateIso`)** | `aggregateTransportViews` and `filterChallans` accept `registry`; every challan carries `centerCategoryAtTx = resolveCenterCategoryAtDate(ch.pcId, ch.transportDateIso, registry)` so date-wise analytics, `Societies` breakdown, and optional category filters match the category active on each dispatch date. Historical challans stay attached to their `pcId` permanently. |
| [`SlotReports.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/slot/SlotReports.jsx) | **Slot `booking_date`** (per slot) & **`reportDate`** (centre row & cumulative purchase) | Per-slot metrics (`totalSlots`, `bookedQtl`, `dueSlots`, `upcomingSlots`, `pendingWithin7Qtl`, `expiredOver7Qtl`, `dateMap`) evaluate `resolveCenterCategoryAtDate(normPcId, s.booking_date, registry)` so slot history stays under its booking-date category even if a centre converts later. Cumulative `wheatPurchaseMap` scalar and `centreSummary` row tag use `reportDate`'s effective category (zero duplicate centre rows). |
| [`dashboardAnalytics.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/dashboardAnalytics.js) & [`SummaryDashboard.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/dashboard/SummaryDashboard.jsx) | **As-On Date** (default today `YYYY-MM-DD`) + **Slot `booking_date`** | `computeDashboardAnalytics` accepts `{ centerRegistry, asOnDate }`. Adds a clean **As-On Date** toggle in filter bar + portal discrepancy indicator + split-portal breakdown badge in [`CenterDrilldownDrawer.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/dashboard/CenterDrilldownDrawer.jsx) along with the centre's conversion timeline. |
| [`TransportMapping.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/TransportMapping.jsx) | **As-On Date** + **Audit Timeline** | Houses the Admin Control UI: **Portal Discrepancy Banner**, **"Convert Category ⇄"** action button on centre cards, authorized Admin Modal (`PIN`, `Officer Name`, `Order Ref`, `Effective Date`, `Reason`, `Godown/Routes`), and **श्रेणी परिवर्तन इतिहास (`Category Conversion History`)** tab with CSV/audit view & authorized Void option. |
| [`MappingReport.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/reports/MappingReport.jsx) | **As-On Date** (default today) | Replaces static `Object.values(CENTER_CATEGORIES).filter(...)` counts with live `resolveCenterCategoryAtDate` counts & split-merged totals. |
| [`PendingAcNoteReport.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/acceptance/PendingAcNoteReport.jsx) | **As-On Date** (default today) | Replaces local duplicate `ctMap` builder and `ct?.portalCenterType` precedence with shared `parseCenterTypeProcRows` (deduplicated within table, merged across `G + S`) + `resolveCenterCategoryAtDate(pcId, asOnDate, registry)`, keeping `ct?.portalCenterType` only as fallback for unmapped unknown `pcId`s and showing a `G+S Split` indicator pill when split on portal. |
| [`ProcurementOverview.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/procurement/ProcurementOverview.jsx) | **As-On Date** (default today) | Evaluates `category` dynamically via `useCenterRegistry()`. |
| [`Messenger.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/Messenger.jsx) & [`dailySnapshots.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/dailySnapshots.js) | **Selected Snapshot Date (`ymd`)** | Daily comparison view evaluates each centre's category as of the selected calendar date `ymd`; live transport alerts use today's effective category. |
| [`gunnySheet.js`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/gunnySheet.js), [`GunnyBagAlerts.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/gunnybag/GunnyBagAlerts.jsx) & [`CommandPalette.jsx`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/components/ui/CommandPalette.jsx) | **Current Effective Date** | Displays dynamic category labels and includes newly registered centres seamlessly. |

### 6.3 Scraper Resilience (`scraper/society_transport_scraper.js`)
- Currently `society_transport_scraper.js` scrapes `frm_rpt_CenterTypeWise_procurD.aspx` with `#ddlDistrict = 'S'`.
- Whenever a Godown-level centre converts to Society level on the eUparjan portal, `#ddlDistrict = 'S'` automatically discovers it on the next scrape and merges its challans into `society_transport_db.json`.
- Conversely, if a Society-level centre later converts to Godown level on the portal (`'G'`), `mergeSocietyTransportDatabase` **already preserves** all historically extracted challans even if `#ddlDistrict = 'S'` stops returning them. (Optional future enhancement: also scan `'G'` for previously tracked societies, leaving source schema untouched.)

---

## 7. Left to the Builder (Implementation Discretion)
- Exact CSS spacing/icon details of the **"Category Conversion History"** tab, **"Portal Discrepancy"** alert banner, and **"Convert Category ⇄"** modal, following existing Soft-UI `.section-card`, `.KPICard`, and `.data-table` styling in [`src/index.css`](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/index.css).
- Exact reason presets offered in the conversion dropdown (e.g., *Godown storage reached capacity (`GODOWN_FULL`)*, *Stock lifted & nearby godown available (`GODOWN_AVAILABLE`)*, *Collector / District Supply Order (`ADMIN_ORDER`)*, *Other (`OTHER`)*).
- Rate/size limits and error messages for the Node API routes in `server.js` consistent with existing `/api/sync-output`.

---

## 8. Verification Criteria
1. **Zero unintended mutation:** With `center_category_history.json` absent or having `transitions: []`, all KPIs, centre counts (`5` Society / `15` Godown), and reports produce identical outputs to current production baseline (`ea092ab`).
2. **Repeated temporal conversion unit tests (`node --test`):**
   - Given transitions on `59431075` (`godown -> society` on `2026-12-16`, `society -> godown` on `2026-12-24`):
     - `txDate = 2026-12-13` -> `'godown'`
     - `txDate = 2026-12-16` -> `'society'`
     - `txDate = 2026-12-20` -> `'society'`
     - `txDate = 2026-12-24` -> `'godown'`
   - Voiding a transition (`status: 'voided'`) cleanly restores prior timeline behavior while keeping the voided entry in audit history.
3. **Portal split & duplicate prevention tests:** `parseCenterTypeProcRows` with a `pcId` appearing in both `center_type_godown` and `center_type_society` produces **1** unified centre record summing both buckets and preserves per-bucket breakdown; duplicate SSRS page rows inside a single table are NOT double-counted.
4. **Server API auth & persistence integration test:** `POST /api/center-transitions` fails closed (`401`/`503`) without valid Admin PIN/Secret, persists transition atomically with valid auth, rejects same-category no-ops (`400`), and voids cleanly.
5. **UI + Headless Chromium verification:** Open **Transport Mapping**, confirm Society (`5`) / Godown (`15`) unchanged by default, verify **Category Conversion History** tab renders empty state cleanly without console/page errors, test conversion modal validation UX, and verify ESLint + `npm run build` pass cleanly.
