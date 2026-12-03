
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap, 
  calculateSlotReconciliation 
} from '../src/utils/slotAnalyticalUtils.js';

// SCENARIO: Integrated Audit
const mockRawData = [
  {
    pc_id: "056404043", // Leading zero in Scraper JSON
    center_name: "Center A",
    slots: [
      { farmer_id: "00123456789012", upaj_qtl: "100.00", booking_date: "25/04/2026" }, // 14 digits with zeros
      { farmer_id: "123456789013", upaj_qtl: "50.00", booking_date: "26/04/2026" },
    ]
  }
];

const mockPndData = [
  { "Farmer ID": "123456789012", "Quantity": 100 } // Normal 12 digits
];

const mockWheatData = [
  { "Center Code": "56404043", "Purchased Qty": 50 } // No leading zero in Excel
];

console.log("--- FINAL VERIFICATION START ---");

const pndIds = extractPendingFarmerIds(mockPndData);
console.log("PND Farmer IDs (Normalized):", Array.from(pndIds));

const wheatMap = buildWheatPurchaseMap(mockWheatData, 'Qtl');
console.log("Wheat Purchase Map Keys:", Array.from(wheatMap.keys()));

const recon = calculateSlotReconciliation(mockRawData, mockPndData, mockWheatData, 'Qtl', new Date('2026-04-30'));
console.log("Reconciliation Result:", recon);

// Verification Logic
const isFarmerExtracted = pndIds.has("123456789012");
const isCenterMatched = recon.leakageGapQtl === 0; // (100 + 50) - (100 + 50) = 0

console.log("Farmer ID Normalization Pass:", isFarmerExtracted);
console.log("Center Code Normalization Pass:", isCenterMatched);

if (isFarmerExtracted && isCenterMatched) {
  console.log("SUCCESS: All bugs resolved.");
} else {
  console.log("FAILURE: Issues still remain.");
}

console.log("--- FINAL VERIFICATION END ---");
