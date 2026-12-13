# Transport Mapping Godown-Wise Deposited Quantity (`स्वीकृत मात्रा`) — Short Design

**Date:** 2026-12-13  
**Project:** Euparjan KMS 2026-27 (Betul District)  
**Scope:** Focused enhancement to [societyTransportAnalytics.js](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/utils/societyTransportAnalytics.js), [TransportMapping.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/TransportMapping.jsx), and unit tests.

---

## 1. Intent & Why

Display live **`स्वीकृत मात्रा` (`acceptedQtyQtl`)** from **अनाज परिवहन एवं परिवहनकर्ता की जानकारी** (`society_transport_db.json`) inside **परिवहन मेपिंग** ([TransportMapping.jsx](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/modules/transport/TransportMapping.jsx)) so operators immediately see how much paddy is deposited in each physical godown—both consolidated by warehouse and per mapped society route.

## 2. Approach Chosen

- **Canonical Godown Reconciliation + Dual Visibility (Chosen):**
  1. Add canonical matching (`resolveCanonicalGodownKey`) bridging English portal godown names (`OM SHATISH WAREHOUSE`, `PURVI WAREHOUSE`, `11 gupta logistics warehousing`, `BALAJI AGRO SERVICES WAREHOUSE`) with Hindi mapping plan names in [centerMapping.js](file:///f:/AI%20Projects/Anti%20Gravity/Euparjan/src/constants/centerMapping.js).
  2. Aggregate challan-level `acceptedQtyQtl`, `quantityQtl`, pending AC, bags, and society splits in `buildGodownDepositMetrics`.
  3. Show a **Godown-Wise Deposited Stock (`स्वीकृत मात्रा`) Summary Table** directly inside `TransportMapping.jsx` (and searchable via the existing search bar) AND add **`TC/HC Sent (MT)`** + **`स्वीकृत मात्रा / Deposited (MT)`** columns to every `Society → Godown` route row plus CSV export.
  4. Align `TransportMapping.jsx` to the portal's Soft-UI theme (`.section-card border-l-4 border-l-navy-600`, `<KPICard />`, `.data-table`).

## 3. Verification Plan

1. Unit tests (`node --test`) verifying `resolveCanonicalGodownKey` (Hindi/English equivalence) and `buildGodownDepositMetrics` (shared godown aggregation across multiple societies, pending AC accuracy, and zero double-counting).
2. `npx eslint` on edited files + `npm run build` (`0` errors).
3. Headless Chromium verification on `server.js` confirming `स्वीकृत मात्रा` totals per godown (`OM SHATISH: 783.19 MT`, `11 gupta logistics: 685.32 MT`, `PURVI: 529.13 MT`, `BALAJI AGRO: 135.00 MT`, Total `2,132.64 MT`) with `0` console/page errors.
