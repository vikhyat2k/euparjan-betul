
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

// 1. Load Real Data
const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');

const pndParsed = parseExcelSmart(pndBuf).data;
const wheatParsed = parseExcelSmart(wheatBuf).data;

const pendingFarmerIds = extractPendingFarmerIds(pndParsed);
const wheatMap = buildWheatPurchaseMap(wheatParsed, 'Qtl');

function auditCenter(pcId) {
    const center = rawData.find(c => String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '') === pcId);
    if (!center) return console.log(`Center ${pcId} not found in Scraper.`);

    console.log(`\n--- AUDIT FOR: ${center.center_name} (${pcId}) ---`);
    
    let totalBookedA = 0;
    let totalPendingB = 0;
    let pendingCount = 0;

    center.slots?.forEach(slot => {
        const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        const q = parseFloat(slot.upaj_qtl) || 0;
        totalBookedA += q;

        if (pendingFarmerIds.has(fId)) {
            totalPendingB += q;
            pendingCount++;
        }
    });

    const actualPurchasedC = wheatMap.get(pcId) || 0;
    const leakage = totalBookedA - (totalPendingB + actualPurchasedC);

    console.log(`A: Total Booked (from Scraper)   : ${totalBookedA.toFixed(3)} Qtl (${center.slots?.length || 0} slots)`);
    console.log(`B: Total Pending (from PND Excel): ${totalPendingB.toFixed(3)} Qtl (${pendingCount} slots matched)`);
    console.log(`C: Actual Purchased (Wheat Excel): ${actualPurchasedC.toFixed(3)} Qtl`);
    console.log(`-------------------------------------------------`);
    console.log(`Gap (A - B - C)                  : ${leakage.toFixed(3)} Qtl`);
}

// Audit Sample Centers
auditCenter('56404043'); // Akbai
auditCenter('56404044'); // Badagaon
auditCenter('56404083'); // Jai Bholenath (Zero purchase center)

// Global Total Verification
let globalA = 0, globalB = 0, globalC = 0;
rawData.forEach(center => {
    const pcId = String(center.pc_id).replace(/\D/g, '').replace(/^0+/, '');
    center.slots?.forEach(slot => {
        const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        const q = parseFloat(slot.upaj_qtl) || 0;
        globalA += q;
        if (pendingFarmerIds.has(fId)) globalB += q;
    });
    globalC += wheatMap.get(pcId) || 0;
});

console.log(`\n--- DISTRICT TOTALS ---`);
console.log(`Total Booked (A)   : ${globalA.toFixed(3)}`);
console.log(`Total Pending (B)  : ${globalB.toFixed(3)}`);
console.log(`Total Purchased (C): ${globalC.toFixed(3)}`);
console.log(`Total Leakage Gap  : ${(globalA - globalB - globalC).toFixed(3)}`);
