
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const buf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data, headers } = parseExcelSmart(buf);

console.log("--- parseExcelSmart Debug ---");
console.log("Headers found:", headers.length);
console.log("Sample Headers:", headers.slice(0, 10));
console.log("Data Rows found:", data.length);
if (data.length > 0) {
    console.log("Sample Row 1:", JSON.stringify(data[0], null, 2));
}
