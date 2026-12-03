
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

console.log("PC_ID | Booked | Pending | Purchased | Gap");
console.log("-----------------------------------------");

rawData.forEach(c => {
    const pcId = String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '');
    let booked = 0;
    let pending = 0;
    
    c.slots?.forEach(s => {
        const q = parseFloat(s.upaj_qtl) || 0;
        const fId = String(s.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        booked += q;
        if (pendingIds.has(fId)) pending += q;
    });
    
    const purchased = wheatMap.get(pcId) || 0;
    const gap = booked - (pending + purchased);
    
    if (Math.abs(gap) > 0.01) {
        console.log(`${pcId.padEnd(8)} | ${booked.toFixed(1).padStart(7)} | ${pending.toFixed(1).padStart(7)} | ${purchased.toFixed(1).padStart(9)} | ${gap.toFixed(1).padStart(7)}`);
    }
});
