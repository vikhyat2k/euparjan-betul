
import { 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const pndParsed = parseExcelSmart(pndBuf).data;
const pendingFarmerIds = extractPendingFarmerIds(pndParsed);

console.log("Unique PND Farmer IDs found:", pendingFarmerIds.size);
