
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap, 
  calculateSlotReconciliation 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

// 1. Load Real Data
const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');

const pndParsed = parseExcelSmart(pndBuf).data;
const wheatParsed = parseExcelSmart(wheatBuf).data;

console.log("--- FINAL SMART AUDIT START ---");

// Test 1: extractPendingFarmerIds
const pndIds = extractPendingFarmerIds(pndParsed);
console.log("PND Farmer IDs found:", pndIds.size);

// Test 2: buildWheatPurchaseMap
const wheatMap = buildWheatPurchaseMap(wheatParsed, 'Qtl');
console.log("Wheat Purchase Map entries:", wheatMap.size);

// Sample check for a known center: Akbai (56404043)
// From debug, it should be 3130
console.log("Akbai (56404043) Purchased:", wheatMap.get('56404043'));

// Test 3: calculateSlotReconciliation
const recon = calculateSlotReconciliation(rawData, pndParsed, wheatParsed, 'Qtl', new Date('2026-04-30'));
console.log("Reconciliation Result Summary:", recon);

console.log("--- FINAL SMART AUDIT END ---");
