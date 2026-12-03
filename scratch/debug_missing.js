
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

console.log("--- Row 38 & 39 Details ---");
[38, 39].forEach(i => {
    console.log(`\nRow ${i}:`);
    console.log(JSON.stringify(data[i], null, 2));
});
