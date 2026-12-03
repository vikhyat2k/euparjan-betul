
import { 
  calculateSlotReconciliation, 
  buildWheatPurchaseMap 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');

const pndData = parseExcelSmart(pndBuf).data;
const wheatData = parseExcelSmart(wheatBuf).data;

const recon = calculateSlotReconciliation(rawData, pndData, wheatData, 'Qtl');

console.log("--- ENGINE TRUTH ---");
console.log(JSON.stringify(recon, null, 2));

const totalBooked = rawData.reduce((s, c) => s + (c.slots?.reduce((ss, sl) => ss + (sl.upaj_qtl || 0), 0) || 0), 0);
console.log("Total Booked (Qtl):", totalBooked);

const wheatMap = buildWheatPurchaseMap(wheatData, 'Qtl', rawData.map(c => c.pc_id));
const totalPurchased = Array.from(wheatMap.values()).reduce((a, b) => a + b, 0);
console.log("Total Purchased (Qtl):", totalPurchased);
