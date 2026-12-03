
import { 
  buildWheatPurchaseMap 
} from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const parsed = parseExcelSmart(wheatBuf);

const knownIds = rawData.map(c => c.pc_id);
const wheatMap = buildWheatPurchaseMap(parsed.data, 'Qtl', knownIds);

console.log("Akbai (56404043) Value:", wheatMap.get('56404043'));
console.log("Utila (56404046) Value:", wheatMap.get('56404046'));
console.log("Baderabujurg (56404068) Value:", wheatMap.get('56404068'));
