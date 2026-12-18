# Design Spec: Main Dashboard UI/UX Optimization (5-Pillar Executive Architecture)

- **Date:** 2026-12-18
- **Target Module:** `src/modules/dashboard/SummaryDashboard.jsx` (plus modular dashboard presentation sub-components)
- **Constraint:** Zero loss of existing KPIs, data fields, charts, filters, backend/analytics formulas, deep-links, or print/PDF/PNG export functionality.

---

## 1. Intent & Why

Currently `SummaryDashboard.jsx` (2,293 lines) renders 8 heavy sections stacked above the workspace tabs (`Executive Command Hero`, dense 2-row `Operational Filter Bar`, `Portal Category Change Notice`, `Expandable Alert Strip`, `6 Multi-line KPI Cards`, `Gunny Summary Strip`, `2×7 Society vs Godown Benchmarking Cards`, `7-Stage Procurement Funnel`) plus 2 more permanent cards below the tabs (`Season Target & Pace` and `Live Folder Sync`). This forces 3–4 viewports of vertical scrolling on every visit, duplicates metrics (`Target/Pace`, `Transport %`, `Slot/Procurement` links), and scatters related workflows.

The goal of this redesign (**Approach 1 — Executive Command Header + 5-Pillar Workspace**) is to reorganize the existing information into a clean, modern, productivity-oriented **3-tier BI hierarchy** without deleting or altering a single metric, calculation, filter, report, or export.

---

## 2. Goals, Non-Goals, and Constraints

### Goals
1. **Clean Above-the-Fold Executive Hierarchy:** Keep only the compact Command Header, slim Global Filter Strip, critical Alerts strip (when active), 6 cleaned Executive KPI Cards, and the **5-Pillar Workspace Bar** above the fold.
2. **Logical 5-Pillar Grouping:** Organize all operational widgets, charts, tables, exceptions, and reference logs into 5 coherent pillars (`Overview & Funnel`, `Alerts & Exceptions`, `Operations`, `Analytics & Forecast`, `Historical & Reference`).
3. **Eliminate Visual Clutter & Duplication:** Consolidate repeated cards/links (`Season Target & Pace` inline toggle in header + full card in Overview; Status Filter pills placed directly inside `Center Matrix` context where they filter the rows; single clean `Sync (N)` popover/pill + dedicated sync card in Reference), normalize card borders/shadows (retire inconsistent neumorphic boxes in favor of crisp uniform `surface`/`section-card` styling), and create clean typography & whitespace.
4. **Component Modularization:** Extract dense inline JSX sections out of monolithic `SummaryDashboard.jsx` into clean, maintainable presentation components under `src/modules/dashboard/` while preserving shared state (`analytics`, `gunnyAnalytics`, `centerRegistry`, `settings`, `navHistory`).
5. **100% Export & Back-Button Continuity:** Preserve `.print:block pdf-show` coverage on printable tabs, preserve `ExportActions` refs (`avgSlotRef`, `chartsRef`, `matrixRef`, `yoyRef`), preserve `ProcurementFunnelCard` PNG/PDF exports, and support backward-compatible navigation state (`dashTab` / `savedState`) with Back button history (`onNavigateSubView`).

### Non-Goals & Anti-Goals
- **Do NOT** change any math or business logic inside `src/utils/dashboardAnalytics.js`, `src/utils/procurementFunnel.js`, `src/utils/gunnySheet.js`, `src/utils/productivityAnalytics.js`, `src/utils/unitUtils.js`, `src/hooks/useReportData.js`, `src/hooks/useHistoricalSnapshot.js`, or any backend/scraper script.
- **Do NOT** drop, hide permanently, or replace any existing metric, table column, badge, alert, chart series, filter, or button with placeholders.
- **Anti-Goal:** Creating extra clicks for top KPI drilldowns — clicking any KPI card or Funnel stage must jump straight to the exact pillar + sub-view (`Operations -> Center Matrix`, `Operations -> Transport %`, `Historical -> Registration`, etc.) with one click.

---

## 3. Selected Architecture & Layout Overview

### Layer A — Compact Executive Command Header (Sticky-Feel Top Zone)
Merges the previous dark Hero + duplicate Season Target strip metrics into one disciplined command header:
- **Left:** Badges (`KMS 2026-27`, `Paddy Common • MSP ₹.../Qtl`, `Live Auto-Sync Active • <timestamp>`), Hindi/English title (`बैतूल जिला धान उपार्जन कमांड सेंटर`), and **inline Season Target & Pace summary pill** (`Target: X MT • Day Y/Z • Current vs Required MT/day`) with an inline **`Edit Target / Dates`** toggle button that reveals the exact Season Start / Season End / Target (MT) inputs in place (no duplicate floating form needed at the bottom of every tab).
- **Right (`no-pdf`):** Quick utility buttons:
  - Alert pill (`<N> Alerts` toggle when `criticalAlerts.length > 0` or portal category change is detected)
  - Sync Status drawer pill (`Sync: <N> files` — expands `Live Folder Sync` grid + `Sync Latest Now` anywhere, plus also accessible in Pillar 5)
  - Module shortcuts (`Slot Reports`, `Transport Plan`, `WhatsApp Alerts`).

### Layer B — Slim Global Operational Filter Bar (`no-pdf`)
Contains only the **truly global filters** that apply across pillars, removing the 6 matrix-specific bottleneck status pills from the top bar:
- **Center Category Scope:** `All Types | Society | Godown`
- **Tehsil Filter:** `<select>` dropdown (`All Tehsils` + `availableTehsils`)
- **Quantity Unit Toggle:** `MT | Qtl`
- **Historical Date Picker:** `As On: <date>` + `Snapshot` badge (when `showAsOnPicker` is true)
- **Global Search:** `Filter center / PC ID...`
- **Active Status Chip (Conditional):** Whenever `statusFilter !== 'all'` (e.g., via KPI card click or `Operations → Center Matrix` status pills), show a removable active badge chip (`Status: <Label> ×`) directly in the Global Filter Bar so global filtering across tabs stays transparent while keeping the 6 status selector pills uncluttered inside `Operations → Center Matrix`.
- **Reset Filters:** Shown when any global/status filter is active (`hasActiveFilter`).

*(Global filtering behavior in `computeDashboardAnalytics` remains 100% unchanged: `statusFilter` continues filtering all dependent tab views identically to today.)*

### Layer C — Compact Critical Alert Strip (Conditional)
Shown immediately below the filter bar **only when alerts exist**:
- Primary critical alert in one clean expandable banner (`AlertBanner` + `+N Alerts` toggle).
- Advisory `Portal Category Change Detected` slim amber banner (clickable to `Review & Record Conversion →` in `transportmapping`, also summarized inside Pillar 2).

### Layer D — Executive Pulse: 6 High-Signal KPI Cards (3×2 Grid)
Uses existing `KPICard` with tightened spacing and clear primary/secondary typographic hierarchy while retaining **100% of existing values, subValues, subLabels, alert states, and click drilldowns**:
1. **कुल उपार्जन व आज की गति / Procured & Today's Pack** → clicks open `Operations → Center Matrix` (`active` filter toggle)
2. **परिवहन हेतु लंबित स्टॉक / Pending for Transportation** → clicks open `Operations → Center Matrix` (`r2t` filter toggle)
3. **समग्र परिवहन % / Overall Transport % vs R2T & Proc.** → clicks open `Operations → Transport % Breakdown`
4. **स्वीकृति पत्रक / AC Note vs Transport & Proc.** → clicks navigate to `'pendingac'`
5. **पैकिंग क्षमता व अवशेष स्टॉक / Packing & Unpacked Stock** → clicks open `Operations → Center Matrix` (`unpacked` filter toggle)
6. **देय स्लॉट रूपांतरण / Due-Slot Conversion (≤ आज)** → clicks open `Operations → Center Matrix` (`zero_proc` filter toggle)

---

## 4. Complete Element-by-Element Mapping into the 5 Workspace Pillars

All detailed modules sit under a clean **5-Pillar Tab Bar** (`dashPillar`):

| Pillar ID | Pillar Title & Badge | Contents (Every Existing Element Mapped) |
|---|---|---|
| **`overview`** *(Default Landing)* | **Overview & Funnel** | 1. **End-to-End District Procurement Funnel (`ProcurementFunnelCard`)** — 7 stages, All/Society/Godown/Split Compare, Grand Total %, PNG/PDF export.<br>2. **Society vs Godown Comparative Benchmarking Cards** — cleanly styled 2-column cards with collapsible full detail toggle (default compact view showing Procured, Due Conv %, R2T Pending, AC Note, Transport % with 1-click "Show all 7 metrics" or full visibility on print/export).<br>3. **Gunny / Bardana Summary Strip** (clickable to `'gunny'`).<br>4. **Full Season Target & Pace Bar (`ProgressBar` + Elapsed/Remaining days + Pace comparison)**. |
| **`exceptions`** | **Alerts & Exceptions** *(Badge: total triage items + portal discrepancy count)* | 1. **Bottleneck Triage & Exception Queues**: Queue 1 (`0 MT` despite due slots), Queue 2 (`R2T Lifting Backlog`), Queue 3 (`Unpacked / Bagging Delay`) — with all existing click-to-drilldown center rows.<br>2. **Portal Category Classification Advisories** (`portalDiscrepancies` details & action button).<br>3. **Zero/Stalled Momentum Quick Summary** (links to `Analytics & Forecast → Center Momentum`). |
| **`operations`** | **Operations (Matrix & Transport)** *(Sub-tabs: `Center Matrix (N)` \| `Transport % (X%)`)* | **Sub-tab `matrix`:** Houses the **6 Center Status Filter Pills** (`All Centers | Procuring | Bottlenecks | Pending for Transport | Unpacked | 0 MT`) + sortable **Actionable Center Performance & Bottleneck Matrix Table** + `ExportActions` (`matrixRef`).<br>**Sub-tab `transport`:** Preserves the exact 8-column `table-fixed` **Transport % Breakdown Table** (`PC ID / Center`, `Level / Tehsil`, `Procured`, `Total R2T`, `TC/HC Transported`, `Pending Transport`, `Transport % (vs R2T)`, `Transport % (vs Proc.)`) with `transportSort` sorting and the 2 summary header pills (`Overall vs R2T`, `Overall vs Proc`). |
| **`analytics`** | **Analytics & Forecast** *(Sub-tabs: `Charts & Slot Pace` \| `Logistics Forecast & Momentum`)* | **Sub-tab `charts`:** `Avg Qty per Slot & Ticket Size` (with `ExportActions avgSlotRef` + top 6 center tiles), `Daily Arrival Load` bar chart + `Center Variance` bar chart (`ExportActions chartsRef`), and `Slot Reconciliation Summary` (`Total Leakage Gap`, `Expired Pending Qty`, `Expired Slots`, `Data Mismatches`).<br>**Sub-tab `forecast`:** Preserves the exact 3 dashboard forecast tables: `3-Working-Day Pre-Arrival Forecast`, `Center Momentum & Stall Alerts`, and `Forecast vs. Actual Self-Training Calibration` (with Save Calibration Weights action). |
| **`history`** | **Historical & Reference** *(Sub-tabs: `2025-26 YoY Benchmark` \| `किसान पंजीयन` \| `Live Folder Sync`)* | **Sub-tab `yoy`:** Complete `2025-26 vs 2026-27` district summary KPIs (`districtYoy`), integrity badges (`yoyIntegrity`), and full YoY center ranking table (`ExportActions yoyRef`).<br>**Sub-tab `registration`:** Complete Tehsil-wise Farmer Registration (`FARMER_REGISTRATION_2026`) table & district summary.<br>**Sub-tab `sync`:** Complete `Live Folder Sync` (`allMeta.length` `SyncedSourceCard` cards) + `Sync Latest Now` trigger button. |

*(Every sub-section retains full `onClick` center drilldown into `CenterDrilldownDrawer`, which remains unchanged in functionality.)*

---

## 5. Navigation & State Management Contract (`resolveDashboardRoute`)

To preserve Back-button history (`App.jsx` `moduleStates` / `onNavigateSubView`), bookmarks in `savedState`, and all KPI/Funnel click targets seamlessly:
- Add a pure, unit-tested helper `src/utils/dashboardRouting.js` exporting:
  - `DASHBOARD_PILLARS`: ordered list of the 5 pillars (`overview`, `exceptions`, `operations`, `analytics`, `history`) + sub-tab metadata.
  - `resolveDashboardRoute(tabOrPillarId)`: normalizes both new pillar IDs and legacy tab IDs (`'triage'`, `'matrix'`, `'transport'`, `'charts'`, `'analytics'`, `'forecast'`, `'yoy'`, `'registration'`, `'sync'`) into `{ pillar, subTab }`:
    - `'overview'` -> `{ pillar: 'overview', subTab: 'overview' }`
    - `'triage'` / `'exceptions'` -> `{ pillar: 'exceptions', subTab: 'exceptions' }`
    - `'matrix'` -> `{ pillar: 'operations', subTab: 'matrix' }`
    - `'transport'` -> `{ pillar: 'operations', subTab: 'transport' }`
    - `'operations'` -> `{ pillar: 'operations', subTab: 'matrix' }`
    - `'charts'` / `'analytics'` -> `{ pillar: 'analytics', subTab: 'charts' }`
    - `'forecast'` -> `{ pillar: 'analytics', subTab: 'forecast' }`
    - `'yoy'` -> `{ pillar: 'history', subTab: 'yoy' }`
    - `'registration'` -> `{ pillar: 'history', subTab: 'registration' }`
    - `'sync'` -> `{ pillar: 'history', subTab: 'sync' }`
    - `'history'` -> `{ pillar: 'history', subTab: 'yoy' }`
- State snapshot shape `{ pillar, subTab, dashTab: subTab, statusFilter, selectedPcId }` keeps `App.jsx` Back/Forward history completely compatible without changing `App.jsx`.

---

## 6. Component Extraction Plan (Builder Boundaries)

Instead of editing a 2,293-line file inline without structure, split `SummaryDashboard.jsx` cleanly into focused presentation components inside `src/modules/dashboard/` (all receiving memoized props & callbacks from `SummaryDashboard.jsx`):
1. `src/utils/dashboardRouting.js` + `src/utils/dashboardRouting.test.js` (pure route resolution & badge/filter helpers)
2. `src/modules/dashboard/DashboardCommandHeader.jsx` (Command hero + inline target/dates editor + quick sync/alert/module buttons)
3. `src/modules/dashboard/DashboardFilterBar.jsx` (Slim global filter bar: category, tehsil, unit, As On date, search, reset)
4. `src/modules/dashboard/DashboardOverviewTab.jsx` (Pillar 1: Funnel + Category Benchmarking cards + Gunny strip + Full Season Target & Pace card)
5. `src/modules/dashboard/DashboardExceptionsTab.jsx` (Pillar 2: 3 Triage Queues + Portal Category Notice + Stalled Center summary link)
6. `src/modules/dashboard/DashboardOperationsTab.jsx` (Pillar 3: Matrix with inline Status Filter pills + Transport % Breakdown)
7. `src/modules/dashboard/DashboardAnalyticsTab.jsx` (Pillar 4: Charts & Slot Pace + 3-Day Forecast, Center Momentum & Calibration)
8. `src/modules/dashboard/DashboardHistoryTab.jsx` (Pillar 5: YoY Benchmark + Tehsil Registration + Live Folder Sync)
9. `src/modules/dashboard/SummaryDashboard.jsx` (Coordinates data hooks, `analytics`/`gunny`/`forecast` memos, routing state, KPI Executive Pulse, Alert Strip, 5-Pillar Tab Bar, Drawer, and `WelcomeScreen`)

**Print / PDF Visibility Rule (Settled Design Call):** Keep **Pillar 1 Overview (`ProcurementFunnelCard`, Category Benchmarking with all metrics visible on print/export, Gunny strip, Season Target)**, **Pillar 2 Exceptions (3 Triage queues)**, **Pillar 3 `Center Matrix` (`matrixRef`)**, and **Pillar 5 `YoY Benchmark` (`yoyRef`)** mounted inside `hidden print:block pdf-show` wrappers so `TopBar` "Print / Full Page PDF" captures the complete existing executive packet cleanly even from non-active tabs. Keep `Analytics & Forecast` (`Charts` + `Forecast` with `Recharts` `ResponsiveContainer`), `Transport % Breakdown`, `Farmer Registration`, and `Live Folder Sync` conditionally rendered when active (matching current `SummaryDashboard` behavior and avoiding `0×0` SVG sizing bugs in `Recharts` inside `display: none`).

---

## 7. Approaches Considered

| Approach | Summary | Trade-off | Verdict |
|---|---|---|---|
| **Approach 1 (Selected): Compact Command Header + Executive Pulse + 5-Pillar Workspace** | Consolidates 8 stacked top blocks & 2 bottom blocks into Command Header + Alert Strip + 6 KPIs + 5 logical Pillars (`Overview & Funnel`, `Exceptions`, `Operations`, `Analytics`, `Historical & Reference`), keeping Funnel cleanly as default tab `overview`. | Non-Overview views take 1 click via 5-Pillar bar or 1 direct click from any KPI card. | **Selected** |
| **Approach 2: Flat 7-Tab Refresh** | Keeps all current blocks above the 7 tabs and only tightens spacing/accordions. | Preserves Funnel above all tabs, but leaves 8–10 viewport blocks stacked permanently. | Rejected |

---

## 8. Verification Criteria

1. Unit tests (`dashboardRouting.test.js` + full `node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js`) all pass (`0` failures).
2. `npm run build` compiles with zero errors or missing imports.
3. Every single element from the audit checklist (6 KPIs, all filters + active status chip, Funnel + PNG/PDF + Split Compare + Grand Total, Category Benchmarking, Gunny strip, 3 Triage queues, Matrix + 6 status filters, 8-column Transport % Breakdown, Avg Qty/Slot + 2 Charts + Slot Recon, 3-Day Forecast + Momentum + Calibration, YoY table + 4 KPIs, Registration table, Target/Dates editor, Folder Sync + `Sync Latest Now`, `CenterDrilldownDrawer`) is present, interactive, and wired cleanly.
