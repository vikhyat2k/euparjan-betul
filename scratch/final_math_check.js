
import { parseExcelSmart } from '../src/utils/excelParser.js';
import { extractPendingFarmerIds, buildWheatPurchaseMap } from '../src/utils/slotAnalyticalUtils.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');

const pndData = parseExcelSmart(pndBuf).data;
const wheatData = parseExcelSmart(wheatBuf).data;

const pendingIds = extractPendingFarmerIds(pndData);
const wheatMap = buildWheatPurchaseMap(wheatData, 'Qtl', rawData.map(c => c.pc_id));

let totalA = 0, totalB = 0, totalC = 0;

rawData.forEach(c => {
    const pcId = String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '');
    c.slots?.forEach(s => {
        const q = parseFloat(s.upaj_qtl) || 0;
        const fId = String(s.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        totalA += q;
        if (pendingIds.has(fId)) totalB += q;
    });
    totalC += (wheatMap.get(pcId) || 0);
});

console.log("Booked (A):", totalA);
console.log("Pending (B):", totalB);
console.log("Purchased (C):", totalC);
console.log("Gap (A - B - C):", totalA - (totalB + totalC));
console.log("Leakage (MT):", (totalA - (totalB + totalC)) / 10);
