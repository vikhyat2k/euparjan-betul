/**
 * Shared logic for Slot Reconciliation Analysis
 * (A-B-C Model: Booked - Pending - Purchased)
 */

import { parseDate, workingDaysElapsed } from './dateUtils.js';

function normalizeFarmerId(id) {
  return String(id || '').replace(/\D/g, '').replace(/^0+/, '');
}

function normalizePcCode(pcId, centerName = '') {
  const fromName = String(centerName || '').match(/\b(5\d{7})\b/);
  if (fromName) return fromName[1];
  return String(pcId || '').replace(/\D/g, '').replace(/^0+/, '');
}

/**
 * Normalizes and extracts Farmer IDs from "Purchase Not Done" rows.
 */
export function extractPendingFarmerIds(pndData) {
  if (!pndData) return new Set();
  
  let rows = [];
  if (Array.isArray(pndData)) {
    rows = pndData;
  } else if (pndData.rows && Array.isArray(pndData.rows)) {
    rows = pndData.rows;
  } else if (pndData.data && Array.isArray(pndData.data)) {
    rows = pndData.data;
  } else if (typeof pndData === 'object') {
    rows = Object.values(pndData).find(v => Array.isArray(v)) || [];
  }

  const ids = new Set();
  
  rows.forEach(row => {
    if (!row) return;

    if (typeof row === 'object' && !Array.isArray(row)) {
      const keys = Object.keys(row);
      for (const k of keys) {
        const lowerK = k.toLowerCase();
        if (lowerK.includes('farmer') || lowerK.includes('किसान') || lowerK.includes('id') || lowerK.includes('code') || lowerK.includes('कोड')) {
          const valStr = String(row[k] || '').replace(/\D/g, '').replace(/^0+/, '');
          // Farmer IDs are typically 12 digits. We accept 11-15 to be safe, 
          // but specifically exclude 10-digit mobile numbers and 8-digit center codes.
          if (valStr.length >= 11 && valStr.length <= 15) {
             ids.add(valStr);
          }
        }
      }
    }

    const cells = Array.isArray(row) ? row : Object.values(row);
    for (const val of cells) {
      const valStr = String(val || '').trim();
      if (!valStr || valStr.length < 11) continue; 
      
      // Strict regex for 11-15 digits to avoid picking up mobile numbers (10) or PC IDs (8)
      const matches = valStr.match(/(?:^|[^\d])(\d{11,15})(?:[^\d]|$)/);
      if (matches) {
         const cleanId = matches[1].replace(/^0+/, '');
         if (cleanId) ids.add(cleanId);
      }
    }
  });
  return ids;
}

/**
 * Builds a Map of PC ID -> Total Purchased Quantity from Wheat Purchase Excel.
 */
export function buildWheatPurchaseMap(wheatData, wheatUnit = 'Qtl') {
  // Handle wrapped data
  let rows = [];
  if (Array.isArray(wheatData)) {
    rows = wheatData;
  } else if (wheatData?.rows && Array.isArray(wheatData.rows)) {
    rows = wheatData.rows;
  } else if (wheatData?.data && Array.isArray(wheatData.data)) {
    rows = wheatData.data;
  }
  if (rows.length === 0) {
    return { centerMap: new Map(), farmerIds: new Set() };
  }

  const centerMap = new Map();
  const farmerIds = new Set();

  let totalQtyIdx = -1;
  let centerNameIdx = -1;
  let pcIdIdx = -1;

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r];
    if (Array.isArray(row)) {
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim();
        const lowerVal = val.toLowerCase();
        
        // Skip anything that specifies yesterday's or today's partial figures
        if (lowerVal.includes('कल तक') || lowerVal.includes('आज की') || lowerVal.includes('yesterday') || lowerVal.includes('today')) {
          continue;
        }

        if (
          lowerVal.includes('कुल खरीदी की मात्रा') || 
          lowerVal.includes('कुल उपार्जित मात्रा') || 
          lowerVal.includes('कुल खरीदी') || 
          lowerVal.includes('उपार्जित मात्रा') || 
          lowerVal.includes('खरीदी मात्रा') || 
          lowerVal.includes('कुल उपार्जन') || 
          lowerVal.includes('उपार्जन') || 
          lowerVal.includes('total quantity') || 
          lowerVal.includes('total qty') || 
          lowerVal.includes('total procured') || 
          lowerVal.includes('total purchased') || 
          lowerVal.includes('procured qty') || 
          lowerVal.includes('purchased qty') || 
          lowerVal.includes('quantity') || 
          lowerVal.includes('qty') || 
          lowerVal.includes('total') || 
          lowerVal.includes('purchased') || 
          lowerVal.includes('procured') || 
          lowerVal.includes('procurement')
        ) {
          totalQtyIdx = c;
        }
        if (
          val.includes('उपार्जन केंद्र') || 
          val.includes('Centre Name') || 
          val.includes('Society') || 
          val.includes('केंद्र')
        ) {
          centerNameIdx = c;
        }
        if (
          val.includes('PC ID') || 
          val.includes('Code') || 
          val.includes('ID') || 
          val.includes('कोड')
        ) {
          pcIdIdx = c;
        }
      }
    }
  }

  rows.forEach(row => {
    if (!row) return;

    // Skip summary/total rows by exact/anchored cell match (avoids dropping names like योगेश)
    const cellsForSummary = Array.isArray(row) ? row : Object.values(row);
    const hasSummaryCell = cellsForSummary.some((c) => {
      const t = String(c || '').trim().toLowerCase();
      return t === 'योग' || t === 'कुल' || t === 'कुल योग' || t === 'total' || t === 'grand total' || /^(कुल\s*योग|योग|total|grand\s*total)\s*[:-]/.test(t);
    });
    if (hasSummaryCell) {
      return;
    }

    let pcId = null;
    let qty = 0;

    if (Array.isArray(row)) {
      if (pcIdIdx !== -1 && row[pcIdIdx]) {
        const pcMatch = String(row[pcIdIdx]).match(/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/);
        if (pcMatch) pcId = pcMatch[1];
      }

      if (!pcId && centerNameIdx !== -1 && row[centerNameIdx]) {
        const pcMatch = String(row[centerNameIdx]).match(/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/);
        if (pcMatch) pcId = pcMatch[1];
      }

      if (!pcId) {
        for (const cell of row) {
          const valStr = String(cell || '').trim();
          const pcMatch = valStr.match(/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/);
          if (pcMatch) {
            pcId = pcMatch[1];
            break;
          }
        }
      }

      if (!pcId && row[0] && /^5\d{7}$/.test(String(row[0]).trim())) {
        pcId = String(row[0]).trim();
      }

      // Try indices (1), (2) etc.
      if (!pcId) {
        const firstDigitCell = row.find(c => /^5\d{7}$/.test(String(c).trim()));
        if (firstDigitCell) pcId = String(firstDigitCell).trim();
      }

      if (row.length > 2) {
        // Index 2 = Total Purchased Qty (Qtl) — confirmed by user: sum = 219,675.08
        const valStr = String(row[2]).trim();
        const parsed2 = parseFloat(valStr.replace(/[^\d.-]/g, ''));
        const hasParentheses = valStr.includes('(');
        const hasLetters = /[a-zA-Z\u0904-\u097F]/.test(valStr);

        if (!isNaN(parsed2) && parsed2 > 0 && parsed2 <= 100000 && !hasParentheses && !hasLetters) {
          qty = parsed2;
        }
      }

      // Fallback to header-detected column if row[2] yielded nothing
      if (qty === 0 && totalQtyIdx !== -1 && row[totalQtyIdx] !== undefined) {
        qty = parseFloat(String(row[totalQtyIdx]).replace(/[^\d.-]/g, '')) || 0;
      }

      row.forEach(cell => {
        const fMatch = String(cell || '').match(/(?:^|[^\d])(\d{12})(?:[^\d]|$)/);
        if (fMatch) {
           const cleanId = fMatch[1].replace(/\D/g, '').replace(/^0+/, '');
           if (cleanId && cleanId.length === 12) farmerIds.add(cleanId);
        }
      });
    } else if (typeof row === 'object') {
      const keys = Object.keys(row);
      keys.forEach(k => {
        const lowerK = k.toLowerCase();
        if (lowerK.includes('code') || lowerK.includes('id') || lowerK.includes('केंद्र') || lowerK.includes('कोड')) {
          const pcMatch = String(row[k]).match(/(5\d{7})/);
          if (pcMatch) pcId = pcMatch[1];
        }
      });

      const explicitQty =
        row.total_quantity_qtl ??
        row.total_quantity ??
        row.quantity ??
        row.purchased ??
        row.wheat_qty;
      if (explicitQty !== undefined && explicitQty !== null && explicitQty !== '') {
        qty = parseFloat(String(explicitQty).replace(/[^\d.-]/g, '')) || 0;
      } else {
        keys.forEach(k => {
          const lowerK = k.toLowerCase();
          if (
            lowerK.includes('today') ||
            lowerK.includes('yesterday') ||
            lowerK.includes('packed') ||
            lowerK.includes('pending')
          ) {
            return;
          }
          if (lowerK.includes('qty') || lowerK.includes('quantity') || lowerK.includes('मात्रा') || lowerK.includes('उपज')) {
            const val = parseFloat(String(row[k]).replace(/[^\d.-]/g, ''));
            if (!isNaN(val) && qty === 0) qty = val;
          }
        });
      }

      if (!pcId && row.pc_id) pcId = String(row.pc_id).replace(/^0+/, '');
      if (!pcId && row.centre_code) pcId = String(row.centre_code).replace(/^0+/, '');
    }

    if (pcId && qty > 0) {
      const finalQty = wheatUnit === 'MT' ? qty * 10 : qty;
      const existing = centerMap.get(pcId) || 0;
      centerMap.set(pcId, parseFloat((existing + finalQty).toFixed(3)));
    }
  });

  return { centerMap, farmerIds };
}

/**
 * Main reconciliation engine.
 */
export function calculateSlotReconciliation(rawData, pndData, wheatData, wheatUnit = 'Qtl', reportDate = new Date()) {
  if (!rawData || !pndData || !wheatData) return null;

  const pendingFarmerIds = extractPendingFarmerIds(pndData);
  const { centerMap: wheatPurchaseMap } = buildWheatPurchaseMap(wheatData, wheatUnit);

  let globalTotalBookedA = 0;
  let globalTotalPendingB = 0;
  let globalTotalPurchasedC = 0;
  let globalTotalExpiredPendingQtl = 0;
  let globalTotalExpiredSlots = 0;

  rawData.forEach(center => {
    const pcId = normalizePcCode(center.pc_id, center.center_name);

    let centerBookedA = 0;
    let centerPendingB = 0;

    center.slots?.forEach(slot => {
      // Aggressive normalization: Digits only, no leading zeros
      const fId = normalizeFarmerId(slot.farmer_id);
      const q = parseFloat(slot.upaj_qtl) || 0;
      centerBookedA += q;

      if (fId && pendingFarmerIds.has(fId)) {
        centerPendingB += q;
        const bookingDate = parseDate(slot.booking_date);
        if (bookingDate) {
          const days = workingDaysElapsed(bookingDate, reportDate);
          if (days > 7) {
            globalTotalExpiredPendingQtl += q;
            globalTotalExpiredSlots++;
          }
        }
      }
    });

    const centerPurchasedC = wheatPurchaseMap.get(pcId) || 0;
    globalTotalBookedA += centerBookedA;
    globalTotalPendingB += centerPendingB;
    globalTotalPurchasedC += centerPurchasedC;
  });

  const globalTotalGapQtl = globalTotalBookedA - (globalTotalPendingB + globalTotalPurchasedC);

  const allFile1FarmerIds = new Set();
  if (Array.isArray(rawData)) {
    rawData.forEach(item => {
      if (!item) return;
      if (Array.isArray(item.slots)) {
        item.slots.forEach(slot => {
          const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
          if (fId) allFile1FarmerIds.add(fId);
        });
      }
      if (item.farmer_id) {
        const fId = String(item.farmer_id).replace(/\D/g, '').replace(/^0+/, '');
        if (fId) allFile1FarmerIds.add(fId);
      }
    });
  }

  const mismatchDetails = [];
  pendingFarmerIds.forEach(id => {
    const normId = String(id).replace(/\D/g, '').replace(/^0+/, '');
    if (!allFile1FarmerIds.has(normId)) {
      mismatchDetails.push({
        id: normId,
        reason: 'Missing from Scraper JSON (File 1)'
      });
    }
  });

  return {
    leakageGapQtl: parseFloat(globalTotalGapQtl.toFixed(3)),
    expiredPendingQtl: parseFloat(globalTotalExpiredPendingQtl.toFixed(3)),
    expiredSlots: globalTotalExpiredSlots,
    globalExpiredQty: parseFloat(globalTotalExpiredPendingQtl.toFixed(3)),
    globalExpiredFarmers: globalTotalExpiredSlots,
    totalPendingQtl: parseFloat(globalTotalPendingB.toFixed(3)),
    totalPurchasedQtl: parseFloat(globalTotalPurchasedC.toFixed(3)),
    mismatches: mismatchDetails.length,
    mismatchDetails
  };
}
