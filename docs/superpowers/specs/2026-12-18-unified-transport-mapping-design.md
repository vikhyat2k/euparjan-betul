# Design Spec: Unified Transport, Mapping & Fleet Hub

- **Date:** 2026-12-18
- **Target Files:**
  - `src/modules/transport/SocietyTransportReport.jsx`
  - `src/modules/transport/TransportMapping.jsx`
  - `src/components/layout/Sidebar.jsx`
  - `src/App.jsx`
- **Constraint:** Zero loss of any KPI, table, chart, filter, modal, export, conversion audit trail, or deep-link route (`transportmapping` / `societytransport`).

---

## 1. Architecture (Approach 1 — Unified 2-Mode Hub)

1. **Single Sidebar Entry (`Sidebar.jsx`):**
   - Replace the separate `transportmapping` and `societytransport` sidebar items with **one** unified item:
     - `id: 'societytransport'`
     - `labelHindi: 'परिवहन, मेपिंग एवं परिवहनकर्ता'`
     - `labelEnglish: 'Transport & Mapping'`
     - `icon: Truck`
2. **Top-Level 2-Mode Switcher in `SocietyTransportReport.jsx`:**
   - Add `workspaceMode` (`'transport' | 'mapping'`, initialized from `savedState?.workspaceMode || 'transport'`, tracked in `buildViewSnapshot`, `onSyncState`, and `onNavigateSubView` for full Back-button support).
   - Render a prominent 2-mode pill switcher at the top of `SocietyTransportReport.jsx` (`no-print`):
     - **परिवहन व फ्लीट / Transport & Fleet** (`workspaceMode === 'transport'`): Renders 100% of `SocietyTransportReport`'s existing KPIs, challan/date/society/transporter/AC filters, 8 view tabs (`Date-wise`, `Challans`, `Society-Day`, `Societies`, `Truck Master`, `Multi-Challan Audit`, `Transporters`, `Extraction Logs`), Excel/PDF/PNG exports, and drilldowns unchanged.
     - **परिवहन मेपिंग व गोदाम / Mapping, Godowns & Conversions** (`workspaceMode === 'mapping'`): Renders `<TransportMapping embedded />` with 100% of its KPIs, Godown Deposit Summary table (`Accepted`, `Pending AC`, `Surveyors`), 3 tabs (`Society → Godown`, `Godown-Level Centers`, `Conversion History`), search/unit/As-On-Date controls, `Record Conversion` modal, `Void Transition` modal, and `Push Registry to Render` auth flow unchanged.
3. **Backward-Compatible Deep-Link Alias (`App.jsx`):**
   - Keep `transportmapping` supported inside `navigateToModule`: calling `navigateToModule('transportmapping')` (from `DashboardCommandHeader` "Transport Plan", `DashboardExceptionsTab` "Review & Record Conversion →", `SummaryDashboard` "Review & Record Conversion →", or `ProcurementFunnelCard` Stage 5) records the previous snapshot in `navHistory`, sets `societytransport` state `workspaceMode: 'mapping'`, and navigates to `societytransport` cleanly.
   - Calling `navigateToModule('societytransport')` (e.g., `ProcurementFunnelCard` Stage 6) sets `workspaceMode: 'transport'` when coming from another module.
   - `App.jsx` no longer needs a separate `{resolvedModule === 'transportmapping'}` lazy route branch, while `procurementFunnel.js` & `procurementFunnel.test.js` continue to pass unchanged.

---

## 2. Verification Plan

1. Unit tests (`node --test src/utils/*.test.js scraper/tests/*.test.js server/*.test.js`) — all existing tests pass (`113/113`).
2. ESLint on modified files (`Sidebar.jsx`, `App.jsx`, `SocietyTransportReport.jsx`, `TransportMapping.jsx`) — `0` errors.
3. Production build (`npm run build`) — clean bundle with zero broken imports.
