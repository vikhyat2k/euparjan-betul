
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap, 
  calculateSlotReconciliation 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const parsed = parseExcelSmart(wheatBuf);

console.log("Parsed Data Rows:", parsed.data.length);
if (parsed.data.length > 0) {
    console.log("Sample Key-Values from Row 0:");
    const row0 = parsed.data[0];
    Object.entries(row0).forEach(([k, v]) => {
        if (String(v).includes('56404043')) console.log(`MATCH FOUND: Key="${k}" Val="${v}"`);
    });
}

const knownIds = rawData.map(c => c.pc_id);
const wheatMap = buildWheatPurchaseMap(parsed.data, 'Qtl', knownIds);

console.log("Wheat Map Size:", wheatMap.size);
