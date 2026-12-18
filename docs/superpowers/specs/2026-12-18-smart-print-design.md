# Design Spec: Smart Print & Custom Report Builder (Main Dashboard)

- **Date:** 2026-12-18
- **Target Area:** Main Dashboard (`SummaryDashboard.jsx` + `DashboardCommandHeader.jsx` + new `src/modules/dashboard/smartPrint/` components + `src/utils/smartPrintRegistry.js` + minimal additive options in `src/utils/exportUtils.js` and `src/index.css`)
- **Constraint:** Zero duplicate calculations, zero backend/schema changes, zero modifications to existing analytics formulas, zero regression to existing `TopBar` or `ProcurementFunnelCard` print/PDF flows.

---

## 1. Intent & Why

Users currently have to navigate across multiple dashboard tabs and export/print each table separately (`TopBar` dumps fixed `.pdf-show` blocks; `PrintStudio.jsx` only formats a single spreadsheet table). Senior management and district review meetings need **one consolidated, customized, official-quality multi-page A4 report** combining any selection of KPIs, charts, funnel stages, alerts, tables, and historical comparisons in the user's chosen order.

---

## 2. Goals, Non-Goals, and Constraints

### Goals
1. **Prominent Entry Point:** Add a clearly visible **"Smart Print"** button in `DashboardCommandHeader.jsx` (and quick access if needed from `SummaryDashboard`), launching a dedicated full-screen **Builder + Live Preview** overlay directly over the dashboard.
2. **Complete 25-Item Registry:** Catalog every printable dashboard element across 6 logical categories with individual selection, `Select All`, `Deselect All`, `Select Category`, and live selected count badge.
3. **6 Predefined Templates + Saved Custom Templates (`localStorage`):** `Executive Summary`, `KPI Report`, `Operational Performance Report`, `District-wise Comparative Report`, `Complete Dashboard Report`, and `Custom Report`, plus Save / Load / Rename / Delete reusable configurations persisted in `localStorage`.
4. **Filter Overrides Linked to Live Dashboard (Strictly Local):** Inherit active dashboard filters (`categoryFilter`, `tehsilFilter`, `statusFilter`, `unit`, `asOnDate`, `searchQuery`) when Smart Print opens. Overrides stay **strictly local** to Smart Print (with a `Reset to Dashboard Filters` button) and never mutate the live dashboard. Views recompute purely through the **existing** `computeDashboardAnalytics`, `computeGunnyAnalytics`, `buildProcurementFunnel`, `computePreArrivalForecast`, `computeCenterMomentum`, `computeForecastCalibration`, and `calculateSlotReconciliation` (`slotAnalyticalUtils.js`) functions (zero duplicate business logic; blocks that are always district-wide such as `yoy_benchmark` and `registration_tehsil` display a clear `District-wide` badge when sub-filters are active).
   - **Historical `As On Date`:** Uses the existing `useHistoricalSnapshot(localFilters.asOnDate)` hook to fetch archived snapshots on demand (briefly disabling **Print / Download PDF** while loading). When viewing a historical date, the report header stamps `Snapshot Procurement/KMS as of YYYY-MM-DD (Slots/AC/Gunny: Live)`. `season_target` / `pace` / `critical_alerts` match `SummaryDashboard.jsx` formulas verbatim.
5. **Custom Report Builder & Drag-and-Drop Reordering:** Reorder selected sections (and selected KPIs) via native HTML5 drag-and-drop **plus** keyboard/mobile-friendly `↑ / ↓` and `Remove` buttons; choose **A4** (default) **Portrait or Landscape**, **Margins** (`Narrow: 6mm`, `Normal: 10mm`, `Wide: 16mm`), **Density** (`Compact` / `Detailed`), custom **Organization Name** & **Report Title**, **Explanatory Notes**, and visibility toggles (`Include Header`, `Include Charts`, `Include Tables`, `Include Notes`, `Include Timestamps`, `Include Page Numbers`).
6. **Intelligent Multi-Page A4 Layout & High-Contrast Rendering:** Pack selected KPIs efficiently on a single grid row (2–3 columns in Portrait, 3–6 columns in Landscape depending on count & density); prevent splitting cards/rows (`break-inside: avoid`); repeat `thead` on multi-page tables; use explicit pixel-sized `Recharts` BarCharts inside Smart Print preview (eliminating `0×0` SVG bugs); enforce dark crisp ink (`#0f172a`/`#000000`) and solid borders so printouts never look faded.
7. **Dual Output (Browser Print + Consolidated PDF):**
   - **Browser Print (`window.print()`):** Activates scoped `body.smart-print-active` + dynamic `<style id="smart-print-page-style">` specifying `@page { size: A4 <orientation>; margin: <marginMm>mm; @bottom-left { content: "<footerLabel>"; font-size: 9px; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; } }` (when `includePageNumbers` is enabled) so **only** the Smart Print report prints cleanly with native repeating `thead` and crisp page numbering in Chrome/Edge.
   - **Download Consolidated PDF (`exportToPDF`):** Captures the assembled report container via enhanced additive options (`marginMm`, `skipDefaultHeader: true`, `showFooter`, `showPageNumbers`, `hideTimestamp`, `footerLabel`, `captureWidth` tuned to Portrait vs Landscape A4). The rich Hindi/Devanagari Org Name & Report Title render inside the HTML header via `html2canvas`, while PDF page footers use clean ASCII `footerLabel` + `Page X of Y` via `jsPDF.text(...)` (no embedded font bloat).

### Non-Goals & Anti-Goals
- Do **NOT** modify `PrintStudio.jsx` (existing Excel/raw-table column formatter stays intact).
- Do **NOT** invent new metrics, separate math formulas, or duplicate data fetches; Smart Print reuses the dashboard's already-loaded source datasets (`procData`, `pndData`, `slotData`, `wheatData`, `wheatFilename`, `acData`, `effectiveKmsReports`, `gunnySheetData`, `centerRegistry`, `prevSnapshotProcData`, `settings`, `allMeta`) and existing utility functions.
- Do **NOT** trigger `window.print()` on the raw dashboard DOM; printing MUST render strictly from the assembled `#smart-print-document`.

---

## 3. Complete 26-Item Printable Registry (`src/utils/smartPrintRegistry.js`)

| Category ID | Category Label | Item IDs (26 total) | Canonical `kind` |
|---|---|---|---|
| `kpis` | **Executive KPIs** | `kpi_procured`, `kpi_pending_r2t`, `kpi_transport_pct`, `kpi_ac_note`, `kpi_packing`, `kpi_due_slot` | `kpi` (packed into shared grid) |
| `overview` | **Overview & Benchmarks** | `funnel` (7-stage MT/Qtl funnel, respects `All / Society / Godown / Split Compare`), `category_benchmark` (Society vs Godown full 5-metric cards), `gunny_summary`, `season_target` | `section` |
| `exceptions` | **Alerts & Exceptions** | `critical_alerts`, `queue_zero_proc`, `queue_r2t`, `queue_unpacked`, `portal_discrepancies` | `section` *(Note: queues print **all** matching centers in Smart Print, not capped at top 5)* |
| `operations` | **Operations Tables** | `center_matrix` (13-col full matrix), `transport_breakdown` (exact 8-col `table-fixed` table) | `table` |
| `analytics` | **Charts & Slot Analytics** | `avg_slot` (`section`), `chart_daily_load` (`chart` — Recharts), `chart_variance` (`chart` — Recharts), `slot_recon` (`section`) | `section` / `chart` |
| `reference` | **Forecast & Reference** | `forecast_3d` (`table`), `center_momentum` (`table`), `forecast_calibration` (`table`), `yoy_benchmark` (`hybrid`: 4 KPIs + 7-col table), `registration_tehsil` (`hybrid`: 4 KPIs + Paddy-only 8-col table) | `table` / `hybrid` |

*Toggle rules (`filterVisiblePrintItems` & renderer): `includeCharts: false` hides only `kind === 'chart'` (`chart_daily_load`, `chart_variance`). `includeTables: false` hides `kind === 'table'` completely, while `kind === 'hybrid'` (`yoy_benchmark`, `registration_tehsil`) retains its 4 summary KPI cards and suppresses only its inner `<table>`.*

### Predefined Templates (`SMART_PRINT_TEMPLATES`)
1. **`executive_summary`** (*Executive Summary*): all 6 KPIs + `critical_alerts` + `funnel` + `category_benchmark` + `gunny_summary` + `season_target`.
2. **`kpi_report`** (*KPI Report*): all 6 KPIs + `season_target` + `gunny_summary`.
3. **`operational_performance`** (*Operational Performance Report*): all 6 KPIs + `queue_zero_proc` + `queue_r2t` + `queue_unpacked` + `center_matrix` + `transport_breakdown`.
4. **`district_comparative`** (*District-wise Comparative Report*): `category_benchmark` + `funnel` (defaults Funnel mode to `split`) + `yoy_benchmark` + `registration_tehsil`.
5. **`complete_dashboard`** (*Complete Dashboard Report*): all 26 items in logical executive order.
6. **`custom`** (*Custom Report*): empty/user-managed custom selection (starts with whatever the user last tweaked, or cleared via `Deselect All`).

### Saved Templates Schema (`localStorage` key: `euparjan_smart_print_templates_v1`)
```json
{
  "id": "tpl_173456...",
  "name": "Collector Weekly Review",
  "selectedIds": ["kpi_procured", "funnel", "center_matrix"],
  "order": ["kpi_procured", "funnel", "center_matrix"],
  "settings": {
    "orientation": "landscape",
    "paperSize": "a4",
    "margin": "normal",
    "density": "compact",
    "orgName": "Office of the Collector (Food & Civil Supplies), District Betul",
    "reportTitle": "KMS 2026-27 Paddy Procurement Review Report",
    "notes": "",
    "funnelScope": "all",
    "includeHeader": true,
    "includeCharts": true,
    "includeTables": true,
    "includeNotes": true,
    "includeTimestamps": true,
    "includePageNumbers": true
  },
  "updatedAt": "2026-12-18T16:45:00.000Z"
}
```

---

## 4. Key Component Architecture

1. **`src/utils/smartPrintRegistry.js` (+ `.test.js`):**
   - Pure constants & helpers (no React): `SMART_PRINT_CATEGORIES`, `SMART_PRINT_ITEMS` (26 items), `SMART_PRINT_TEMPLATES` (6 presets), `MARGIN_PRESETS_MM` (`narrow: 6`, `normal: 10`, `wide: 16`), `DEFAULT_PRINT_SETTINGS`.
   - `reorderSelectedItems(order, fromIndex, toIndex)` (immutable reorder helper).
   - `toggleCategorySelection(selectedIds, order, categoryId, shouldSelect)` (adds missing items in canonical order or removes category items cleanly).
   - `applyTemplate(template, allItems)` (returns `{ selectedIds, order, settings }`).
   - `filterVisiblePrintItems(orderedSelectedIds, settings)` (automatically suppresses `chart` items when `includeCharts === false` and `table` items when `includeTables === false`).
   - `estimateSmartPrintPages(items, settings)` (heuristic page count estimator shown live in the Preview toolbar: e.g. `Est. 3 page(s) • A4 Landscape`).
   - `loadSavedTemplates()` / `saveCustomTemplate(list, template)` / `deleteCustomTemplate(list, id)` (safe `JSON.parse` / `localStorage` guards).

2. **`src/modules/dashboard/smartPrint/SmartPrintSectionRenderer.jsx`:**
   - Pure presentation renderer taking `{ itemId, data, settings, chartWidthPx, formatUnitQty, formatMT, mult, unitLabel }` and rendering crisp, print-optimized, high-contrast HTML/SVG blocks for each of the 26 registry IDs:
     - Grouped KPI strip (`renderKpiGrid(kpiIds, data, settings, formatUnitQty)`) so selected KPIs always pack cleanly on shared horizontal rows rather than wasting 1 row per KPI!
     - **Tables** (`center_matrix`, `transport_breakdown`, `forecast_3d`, `center_momentum`, `forecast_calibration`, `yoy_benchmark`, `registration_tehsil`): full expanded height (NO `max-h-[420px]` scroll clipping!), `print:table-header-group` `thead`, compact/detailed padding toggle via `settings.density`, crisp `#0f172a` text & `#94a3b8` borders.
     - **Charts** (`chart_daily_load`, `chart_variance`): explicit pixel `width={chartWidthPx}` & `height={settings.density === 'compact' ? 210 : 270}` `BarChart` (`isAnimationActive={false}` so `html2canvas` & browser Print capture full bars instantaneously with zero mid-animation blank bars!).

3. **`src/modules/dashboard/smartPrint/SmartPrintPreview.jsx`:**
   - Renders the official live A4 paper preview (`#smart-print-document`, styled to match real A4 width ratio for `portrait` vs `landscape`, with visual margin frame, soft dashed page-break estimate lines on screen only).
   - **Official Report Header** (when `includeHeader`): Organization Name, Report Title, District (`Betul`), Reporting Period (`As On: <date>` / `KMS 2026-27`), Applied Filters summary (`Type`, `Tehsil`, `Status`, `Unit`), and Generation Date & Time (when `includeTimestamps`).
   - **Explanatory Notes Box** (when `includeNotes && settings.notes.trim()`).
   - **Body:** Consecutive selected `kpi` items automatically coalesce into a packed grid block (`SmartPrintSectionRenderer` KPI grid); each selected `section`/`chart`/`table` renders inside `.smart-print-block .pdf-block` (`break-inside: avoid` for cards/charts/short sections; tables allow breaking between `tr` with repeated `thead`).
   - **Official Footer** (on screen preview footer + native print footer + PDF page footer): Report ID (`Euparjan Betul • KMS 2026-27`), optional timestamp, and `Page X of Y` (when `includePageNumbers`).

4. **`src/modules/dashboard/smartPrint/SmartPrintModal.jsx`:**
   - Dedicated full-screen overlay (`fixed inset-0 z-50`), responsive desktop split-pane (`Config 360px | Live Preview flex-1`) and mobile toggle tabs (`Configure` | `Preview`).
   - **Left Config Panel:**
     - Templates selector (6 predefined + Saved Custom templates with `Save Current`, `Load`, `Delete`)
     - Report Filters (initialized from live dashboard filters, overridable locally inside Smart Print without mutating dashboard state unless user changes them; includes `Category`, `Tehsil`, `Status`, `Unit`, `As On Date`, and `Funnel View: All / Society / Godown / Split`)
     - Item Selection Tree (6 collapsible categories, `Select All`, `Deselect All`, `Select Category`, individual checkboxes, total `N / 26 selected` counter)
     - Selected Order List (drag-and-drop via native `draggable` + `onDragStart/onDragOver/onDrop` PLUS accessible `↑` / `↓` / `×` controls)
     - Layout & Formatting Controls (`Portrait / Landscape`, `A4` badge, `Margins`, `Compact / Detailed`, `Org Name`, `Report Title`, `Explanatory Notes`, visibility toggles for `Header`, `Charts`, `Tables`, `Notes`, `Timestamps`, `Page Numbers`)
   - **Top Action Bar:** `Back to Dashboard` / `Close (Esc)`, selected count + estimated pages badge, **`Print Report`** button (`window.print()` via `body.smart-print-active`), and **`Download PDF`** button (`exportToPDF` with `marginMm`, `skipDefaultHeader: true`, `showFooter`, `showPageNumbers`, `hideTimestamp`, `footerLabel`, `orientation`, `captureWidth`).

5. **Minimal Additive Updates to Existing Files:**
   - **`src/utils/exportUtils.js`:** Add optional backward-compatible fields to `exportToPDF` `options`: `marginMm` (default `8`), `skipDefaultHeader` (default `false`), `hideTimestamp` (default `false`), `showPageNumbers` (default `true`), `showFooter` (default `true`), `footerLabel` (default `'Euparjan Betul KMS 2026-27'`). Zero change to existing callers!
   - **`src/index.css`:** Add `body.smart-print-active` rules under `@media print` so **only** `#smart-print-document` prints (`#root` children hidden via `.smart-print-portal` mounted directly on `document.body` using `ReactDOM.createPortal`!), removing scrollbars, forcing `break-inside: avoid` on `.smart-print-card` / `.smart-print-chart`, `display: table-header-group` on `thead`, and crisp `#000000` / `#0f172a` ink.
   - **`src/modules/dashboard/DashboardCommandHeader.jsx`:** Add a crisp **"Smart Print"** button (`Printer` icon, prominent accent style) calling `onOpenSmartPrint?.()`.
   - **`src/modules/dashboard/SummaryDashboard.jsx`:** Hold `showSmartPrint` state and pass raw already-loaded source data + current filters/settings/callbacks into `<SmartPrintModal />` **only when open** (zero overhead when closed!). Inside `SmartPrintModal`, local filter overrides compute derived `analytics`, `gunnyAnalytics`, `preArrivalForecast`, `centerMomentum`, `forecastCalibration`, and `slotReconMetrics` using the **exact existing pure utility functions** (so if filters match the dashboard, numbers match bit-for-bit; if overridden in Smart Print, all selected KPIs/charts/tables update cohesively!).

---

## 5. Verification Strategy

1. Unit tests (`src/utils/smartPrintRegistry.test.js`): registry completeness (26 unique IDs, all categories valid), template resolution (all 6 presets reference valid IDs), reorder immutability, category bulk toggle, `includeCharts`/`includeTables` filtering, page estimator bounds, and `localStorage` save/load/delete resilience against corrupt JSON.
2. Static & Build checks: `npx eslint`, full `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js`, `npm run build`.
3. Interactive spot-checks: verify `SmartPrintModal` mounts/renders via SSR/bundle smoke check across templates (`Executive Summary`, `Complete Dashboard`, `District-wise Comparative`, empty `Custom`), confirming zero `ResponsiveContainer` usage inside Smart Print charts (explicit pixel widths), zero scroll-container clipping (`max-h-*` stripped), and `createPortal` isolation for `window.print()`.
