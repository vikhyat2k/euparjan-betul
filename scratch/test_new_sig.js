
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap, 
  calculateSlotReconciliation 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const wheatParsed = parseExcelSmart(wheatBuf).data;

const knownIds = rawData.map(c => c.pc_id);
const wheatMap = buildWheatPurchaseMap(wheatParsed, 'Qtl', knownIds);

console.log("Wheat Map Size:", wheatMap.size);
console.log("Akbai Purchased:", wheatMap.get('56404043'));
