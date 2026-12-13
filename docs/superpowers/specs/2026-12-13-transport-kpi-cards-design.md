# Short Design: Clickable KPI Tiles & Compact View-Switcher Cards (`SocietyTransportReport`)

**Date:** 2026-12-13  
**Component:** [SocietyTransportReport.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/SocietyTransportReport.jsx)

## Design Summary
1. **Clickable Top 5 KPI Tiles (`KPICard` `onClick` + smooth scroll to `viewsRef`):**
   - `कुल परिवहन (TC/HC)` -> `समिति स्तरीय / Societies` tab
   - `कुल ट्रक चालान` -> `चालान विवरण / Challans` (`acStatusFilter: 'all'`)
   - `अद्वितीय ट्रक व ट्रिप` -> `दिनांकवार / Date-wise` tab (showing `Truck Trips` & `Unique Trucks`)
   - `स्वीकृति पत्रक (AC Note)` -> `चालान विवरण / Challans` (`acStatusFilter: 'issued'`)
   - `लंबित स्वीकृति पत्रक` -> `चालान विवरण / Challans` (`acStatusFilter: 'pending'`)
   - Extend `drillToChallans` with `acStatusFilter` so `Back to ...` restores prior filters cleanly.
2. **8 Compact View-Switcher KPI Cards:**
   - Replace the single-row grey tab strip with a responsive `grid-cols-2 sm:grid-cols-4 xl:grid-cols-8` grid of compact KPI cards for `Challans`, `Societies`, `Transporters`, `Date-wise`, `Society-Day Consolidated`, `Truck Master`, `Multi-Challan Audit`, and `Extraction Logs`, preserving `switchTab` navigation and clear active-card styling.
