# Smart Print & Custom Report Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a full-screen, customizable **Smart Print & Custom Report Builder** directly inside the Main Dashboard (`SummaryDashboard.jsx` + `DashboardCommandHeader.jsx`) supporting 26 individually selectable items, 6 predefined + `localStorage` custom templates, drag-and-drop reordering, local filter overrides, live A4 preview, explicit-pixel Recharts SVGs, isolated browser Print (`window.print()`), and multi-page consolidated PDF export (`exportToPDF`).

**Architecture:** Pure registry & state helpers live in `src/utils/smartPrintRegistry.js`. `exportUtils.js` gains backward-compatible pagination/header/footer/margin options, and `index.css` gains `body.smart-print-active` portal print isolation. Three focused components under `src/modules/dashboard/smartPrint/` (`SmartPrintSectionRenderer`, `SmartPrintPreview`, `SmartPrintModal`) reuse the dashboard's existing analytics utilities (`computeDashboardAnalytics`, `computeGunnyAnalytics`, `buildProcurementFunnel`, `computePreArrivalForecast`, `computeCenterMomentum`, `computeForecastCalibration`, `calculateSlotReconciliation`) and `useHistoricalSnapshot` hook with zero duplicate formulas.

**Tech Stack:** React 19, Vite 8 (`rolldown`), Tailwind CSS v3.4, Recharts, jsPDF + html2canvas, Lucide React, Node test runner (`node:test`).

**Spec:** `docs/superpowers/specs/2026-12-18-smart-print-design.md`

## Global Constraints

- Zero duplicate business logic or new analytics calculations: reuse `computeDashboardAnalytics`, `computeGunnyAnalytics`, `buildProcurementFunnel`, `computePreArrivalForecast`, `computeCenterMomentum`, `computeForecastCalibration`, `calculateSlotReconciliation`, and `useHistoricalSnapshot` verbatim.
- Do NOT modify `src/modules/print/PrintStudio.jsx` or any formula file (`dashboardAnalytics.js`, `procurementFunnel.js`, `gunnySheet.js`, `productivityAnalytics.js`, `slotAnalyticalUtils.js`, `unitUtils.js`).
- Local filter overrides inside Smart Print must NEVER mutate the live dashboard state or browser/module history; include a `Reset to Dashboard Filters` action.
- Preserve exact existing `exportToPDF` behavior for all existing callers (every new option is optional and defaults to current behavior).
- Exception queues (`queue_zero_proc`, `queue_r2t`, `queue_unpacked`) print **all** matching centers (NOT capped at `.slice(0, 5)`).
- Toggle rules: `includeCharts: false` hides only `kind === 'chart'` (`chart_daily_load`, `chart_variance`); `includeTables: false` hides `kind === 'table'` completely while `kind === 'hybrid'` (`yoy_benchmark`, `registration_tehsil`) retains its 4 summary KPI cards and hides only its inner `<table>`.
- PDF footers use clean ASCII `footerLabel` + `Page X of Y` via `jsPDF.text(...)`; Hindi/Devanagari Org Name & Report Title render inside the HTML document header via `html2canvas` / native print. Browser print uses dynamic `@page` margin boxes (`counter(page)` / `counter(pages)`).
- Recharts inside Smart Print MUST use explicit pixel `width`/`height` + `isAnimationActive={false}` (never `ResponsiveContainer`).

## Review Focus

- `toggleCategorySelection` must add missing category items in canonical registry order without duplicating already-selected IDs, and remove only that category's items when deselected.
- `reorderSelectedItems(order, fromIndex, toIndex)` must return a new array immutably and safely no-op on out-of-bounds or equal indices.
- `filterVisiblePrintItems` must hide `chart` items when `includeCharts === false` and pure `table` items when `includeTables === false`, while keeping `hybrid` items (`yoy_benchmark`, `registration_tehsil`) visible so their summary KPI cards still print.
- `loadSavedTemplates` / `saveCustomTemplate` / `deleteCustomTemplate` must tolerate corrupt JSON, missing `localStorage`, or duplicate IDs without throwing.
- `exportToPDF` must preserve exact existing output when none of the new options are passed, and cleanly apply `marginMm`, `skipDefaultHeader`, `hideTimestamp`, `showFooter`, `showPageNumbers`, and `footerLabel` when provided.

---

### Task 1: Smart Print Registry, Templates, Reordering & Persistence Helpers

**Files:**
- Create: `src/utils/smartPrintRegistry.js`
- Create: `src/utils/smartPrintRegistry.test.js`

**Interfaces:**
- Produces in `src/utils/smartPrintRegistry.js`:
  - `SMART_PRINT_STORAGE_KEY = 'euparjan_smart_print_templates_v1'`
  - `MARGIN_PRESETS_MM = { narrow: 6, normal: 10, wide: 16 }`
  - `DEFAULT_PRINT_SETTINGS`: `{ orientation: 'landscape', paperSize: 'a4', margin: 'normal', density: 'compact', orgName: 'Office of the Collector (Food & Civil Supplies), District Betul', reportTitle: 'KMS 2026-27 Paddy Procurement Review Report', notes: '', funnelScope: 'all', includeHeader: true, includeCharts: true, includeTables: true, includeNotes: true, includeTimestamps: true, includePageNumbers: true }`
  - `SMART_PRINT_CATEGORIES`: 6 categories (`kpis`, `overview`, `exceptions`, `operations`, `analytics`, `reference`) with `{ id, label, description }`
  - `SMART_PRINT_ITEMS`: **26** items with `{ id, categoryId, label, kind: 'kpi'|'section'|'chart'|'table'|'hybrid', estWeight }` (exact IDs from spec Section 3)
  - `SMART_PRINT_TEMPLATES`: 6 presets (`executive_summary`, `kpi_report`, `operational_performance`, `district_comparative`, `complete_dashboard`, `custom`)
  - `getItemById(id)`, `getItemsByCategory(categoryId)`
  - `reorderSelectedItems(order, fromIndex, toIndex) -> string[]`
  - `toggleCategorySelection(selectedIds, order, categoryId, shouldSelect) -> { selectedIds: string[], order: string[] }`
  - `applyTemplate(templateOrId, currentSettings) -> { selectedIds: string[], order: string[], settings: object }`
  - `filterVisiblePrintItems(orderedSelectedIds, settings) -> object[]`
  - `groupPrintBlocks(visibleItems) -> Array<{ type: 'kpi_grid', items: object[] } | { type: 'item', item: object }>`
  - `estimateSmartPrintPages(orderedSelectedIds, settings, metrics) -> number`
  - `loadSavedTemplates(storage?)`, `saveCustomTemplate(list, template, storage?)`, `deleteCustomTemplate(list, id, storage?)`

- [ ] **Step 1: Write failing unit tests in `src/utils/smartPrintRegistry.test.js`**
  - Verify 26 unique items across 6 valid categories; all 6 predefined templates reference only valid item IDs (`complete_dashboard` includes all 26; `district_comparative` sets `funnelScope: 'split'`).
  - Verify `reorderSelectedItems` moves items immutably and no-ops safely on invalid/equal indices.
  - Verify `toggleCategorySelection` adds missing items in canonical order without duplicates and removes only the target category's IDs on deselect.
  - Verify `filterVisiblePrintItems` drops only `chart` items on `includeCharts: false`, drops only pure `table` items on `includeTables: false`, and retains `hybrid` items (`yoy_benchmark`, `registration_tehsil`).
  - Verify `groupPrintBlocks` coalesces consecutive `kpi` items into a single `kpi_grid` block while keeping sections/tables/charts separate.
  - Verify `estimateSmartPrintPages` returns `0` when empty, `>= 1` for non-empty, and scales sensibly between `compact`/`detailed` and `portrait`/`landscape`.
  - Verify `loadSavedTemplates`, `saveCustomTemplate`, and `deleteCustomTemplate` handle corrupt JSON and missing `storage` cleanly.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `node --test src/utils/smartPrintRegistry.test.js`
  - Expected: FAIL (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `src/utils/smartPrintRegistry.js`**

- [ ] **Step 4: Run tests to verify pass**
  - Run: `node --test src/utils/smartPrintRegistry.test.js`
  - Expected: PASS (all tests green).

- [ ] **Step 5: Commit**
  - `git add src/utils/smartPrintRegistry.js src/utils/smartPrintRegistry.test.js`
  - `git commit -m "feat(smart-print): add 26-item registry, templates, reorder, and persistence helpers"`

---

### Task 2: Additive `exportToPDF` Options & Portal Print Isolation CSS

**Files:**
- Modify: `src/utils/exportUtils.js:145-296`
- Modify: `src/index.css` (append `body.smart-print-active` print rules)

**Interfaces:**
- Produces additive optional fields in `exportToPDF(element, filename, title, options)`:
  - `marginMm` (default `8`)
  - `skipDefaultHeader` (default `false`)
  - `showFooter` (default `true`)
  - `showPageNumbers` (default `true`)
  - `hideTimestamp` (default `false`)
  - `footerLabel` (default `'Euparjan Betul KMS 2026-27'`)
  *(Also strips non-ASCII in `footerLabel` cleanly before passing to `pdf.text(...)` so jsPDF Helvetica never garbles Hindi glyphs.)*
- Produces CSS classes in `src/index.css`:
  - `body.smart-print-active > *:not(.smart-print-portal) { display: none !important; }`
  - `body.smart-print-active .smart-print-portal { display: block !important; position: static !important; inset: auto !important; overflow: visible !important; background: #fff !important; }`
  - `.smart-print-doc` high-contrast `#0f172a` / `#000000` ink, solid `#94a3b8` borders, `break-inside: avoid` on `.smart-print-avoid-break`, `thead { display: table-header-group; }`, `tr { break-inside: avoid; }`, hide `.smart-print-screen-only` in `@media print` and show `.smart-print-print-only` if needed.

- [ ] **Step 1: Add optional fields in `src/utils/exportUtils.js`** preserving exact default output when omitted.
- [ ] **Step 2: Add `body.smart-print-active` + `.smart-print-doc` rules to `src/index.css`**.
- [ ] **Step 3: Verify ESLint, `node --test src/utils/*.test.js`, and `npm run build`**.
- [ ] **Step 4: Commit**
  - `git add src/utils/exportUtils.js src/index.css`
  - `git commit -m "feat(export): add Smart Print PDF layout options and portal print isolation CSS"`

---

### Task 3: `SmartPrintSectionRenderer.jsx` (All 26 Printable Dashboard Elements + Explicit-Pixel Charts)

**Files:**
- Create: `src/modules/dashboard/smartPrint/SmartPrintSectionRenderer.jsx`

**Interfaces:**
- Consumes: `ProcurementFunnelCard` (or clean print-safe funnel view using `buildProcurementFunnel`), `ProgressBar`, `StatusBadge`, `BarChart`/`Bar`/`XAxis`/`YAxis`/`CartesianGrid`/`Tooltip`/`Legend` from `recharts` (explicit pixel `width={chartWidthPx}`, `height={chartHeightPx}`, `isAnimationActive={false}` — NO `ResponsiveContainer`).
- Produces:
  - `export function SmartPrintKpiGrid({ items, data, settings, formatUnitQty })`
  - `export function SmartPrintSectionRenderer({ item, data, settings, chartWidthPx, formatUnitQty, formatMT, mult, unitLabel, onNote })`

Data object passed to renderer (derived verbatim in `SmartPrintModal` using existing pure helpers):
- `{ analytics, gunnyAnalytics, preArrivalForecast, centerMomentum, forecastCalibration, slotReconMetrics, pace, seasonProgress, criticalAlerts, districtProcMT, targetMT, sortedCenters, transportRows, prevSnapshotDate, asOnDate, hasActiveFilter }`

Requirements:
- All 6 KPI cards packed in responsive A4 grid (2–3 cols portrait, 3–6 cols landscape depending on count/density).
- All 3 exception queues (`queue_zero_proc`, `queue_r2t`, `queue_unpacked`) render **ALL** matching centers (no `.slice(0, 5)`).
- Full expanded tables with zero `max-h-*` scroll clipping and `thead` repeating (`display: table-header-group`): `center_matrix` (13 cols incl. Gunny), `transport_breakdown` (exact 8 cols + 2 summary pills), `forecast_3d`, `center_momentum`, `forecast_calibration`, `yoy_benchmark` (4 KPIs + 7-col table, hides only table if `!settings.includeTables`, shows `District-wide` badge when sub-filters active), `registration_tehsil` (4 KPIs + Paddy-only 8-col table, hides only table if `!settings.includeTables`, shows `District-wide` badge when sub-filters active).
- Charts (`chart_daily_load`, `chart_variance`) render explicit pixel `BarChart` with `isAnimationActive={false}`.

- [ ] **Step 1: Create `src/modules/dashboard/smartPrint/SmartPrintSectionRenderer.jsx`**.
- [ ] **Step 2: Verify with `npx eslint` + `@babel/parser` / `rolldown` SSR check**.
- [ ] **Step 3: Commit**
  - `git add src/modules/dashboard/smartPrint/SmartPrintSectionRenderer.jsx`
  - `git commit -m "feat(smart-print): add SmartPrintSectionRenderer for all 26 dashboard elements"`

---

### Task 4: `SmartPrintPreview.jsx` & `SmartPrintModal.jsx` (Full Builder + Live A4 Preview + Dual Print/PDF Output)

**Files:**
- Create: `src/modules/dashboard/smartPrint/SmartPrintPreview.jsx`
- Create: `src/modules/dashboard/smartPrint/SmartPrintModal.jsx`

**Interfaces:**
- Consumes: `src/utils/smartPrintRegistry.js`, `SmartPrintKpiGrid` / `SmartPrintSectionRenderer`, `exportToPDF` from `src/utils/exportUtils.js`, `useHistoricalSnapshot` from `src/hooks/useHistoricalSnapshot.js`, and existing analytics functions (`computeDashboardAnalytics`, `computeGunnyAnalytics`, `computePreArrivalForecast`, `computeCenterMomentum`, `computeForecastCalibration`, `calculateSlotReconciliation`, `getSeasonProgress`, `calculatePace`, `parseNumber`, `formatMT`).
- Produces:
  - `export function SmartPrintPreview({ documentRef, settings, visibleItems, data, filtersSummary, asOnDate, isHistoricalView, todayYmd, generatedAtStr, estPages, formatUnitQty, formatMT, mult, unitLabel })`
  - `export function SmartPrintModal({ isOpen, onClose, initialFilters, sourceData, settings: appSettings, todayYmd, showAsOnPicker, availableTehsils, priorCalibration, allMeta })`

Key UX Details:
- Mount `#smart-print-document` print copy safely via `createPortal` on `document.body` (or inside `.smart-print-portal`) when clicking **Print Report**, injecting `<style id="smart-print-page-style">` with exact `@page { size: A4 ${settings.orientation}; margin: ${marginMm}mm; ... }` and removing `body.smart-print-active` + `<style>` in `afterprint` + unmount cleanup.
- **Download PDF** calls `exportToPDF(previewDocRef.current, safeFileName, '', { orientation: settings.orientation, marginMm, captureWidth: settings.orientation === 'portrait' ? 900 : 1280, skipDefaultHeader: true, showFooter: true, showPageNumbers: settings.includePageNumbers, hideTimestamp: !settings.includeTimestamps, footerLabel: 'Euparjan Betul KMS 2026-27' })`.
- Local filter overrides (`category`, `tehsil`, `status`, `unit`, `asOnDate`, `searchQuery`, `funnelScope`) initialized from `initialFilters` + `Reset to Dashboard Filters` button; never mutate live dashboard state!
- `As On Date` uses `useHistoricalSnapshot(localFilters.asOnDate)` — disables Print/PDF while snapshot is loading and displays `(Snapshot Procurement/KMS as of YYYY-MM-DD | Slots/AC/Gunny: Live)` banner when historical.
- Desktop split view (`Config 360px | Live Preview flex-1`); mobile tabs (`Configure` | `Preview`).
- Drag-and-drop reordering on selected items list (`draggable`, `onDragStart`, `onDragOver`, `onDrop`) + `↑` / `↓` / `×` buttons.
- Saved custom templates (`Save Current` prompt/inline input, `Load`, `Delete`) persisted in `localStorage` via `smartPrintRegistry.js`.
- `Esc` closes modal cleanly.

- [ ] **Step 1: Create `src/modules/dashboard/smartPrint/SmartPrintPreview.jsx`**.
- [ ] **Step 2: Create `src/modules/dashboard/smartPrint/SmartPrintModal.jsx`**.
- [ ] **Step 3: Verify with `npx eslint` + `@babel/parser` / `rolldown` check**.
- [ ] **Step 4: Commit**
  - `git add src/modules/dashboard/smartPrint/SmartPrintPreview.jsx src/modules/dashboard/smartPrint/SmartPrintModal.jsx`
  - `git commit -m "feat(smart-print): add live A4 preview and full SmartPrintModal report builder"`

---

### Task 5: Wire **"Smart Print"** Button into `DashboardCommandHeader` & `SummaryDashboard`

**Files:**
- Modify: `src/modules/dashboard/DashboardCommandHeader.jsx`
- Modify: `src/modules/dashboard/SummaryDashboard.jsx`

**Interfaces:**
- Add optional `onOpenSmartPrint` prop on `DashboardCommandHeader` rendering a clearly visible **"Smart Print"** button (`Printer` icon) in the right-side action cluster (`no-pdf`).
- In `SummaryDashboard.jsx`, add `const [showSmartPrint, setShowSmartPrint] = useState(false);`, pass `onOpenSmartPrint={() => setShowSmartPrint(true)}`, and conditionally render `{showSmartPrint && <SmartPrintModal ... />}` with already-loaded live datasets (`procData`, `pndData`, `slotData`, `wheatData`, `wheatFilename`, `acData`, `kmsReports`, `gunnySheetData`, `centerRegistry`, `prevSnapshotProcData`, `prevSnapshotDate`, `priorCalibration`, `allMeta`), current filters, and `settings`.

- [ ] **Step 1: Add "Smart Print" button to `DashboardCommandHeader.jsx`**.
- [ ] **Step 2: Wire `showSmartPrint` & `<SmartPrintModal />` into `SummaryDashboard.jsx`**.
- [ ] **Step 3: Run ESLint, full test suite, and `npm run build`**
  - Run: `npx eslint src/modules/dashboard/ src/utils/smartPrintRegistry.js src/utils/smartPrintRegistry.test.js src/utils/exportUtils.js`
  - Run: `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js`
  - Run: `npm run build`
  - Expected: All exit `0`, zero errors, zero test failures.
- [ ] **Step 4: Commit**
  - `git add src/modules/dashboard/DashboardCommandHeader.jsx src/modules/dashboard/SummaryDashboard.jsx`
  - `git commit -m "feat(dashboard): wire Smart Print button and SmartPrintModal into SummaryDashboard"`

---

### Task 6: Final Parity Check & Smoke Verification

- [ ] **Step 1:** Verify all 26 registry IDs render cleanly in `SmartPrintSectionRenderer` without missing cases, zero `ResponsiveContainer` usage inside `src/modules/dashboard/smartPrint/`, and zero `max-h-*` scroll-clipping inside print preview tables.
- [ ] **Step 2:** Run full test suite + production build, inspect `git status` & `git log`, and prepare branch finish options.
