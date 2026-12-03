
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

console.log("--- All Keys for Row 20 ---");
const row = data[20];
Object.keys(row).forEach(key => {
    console.log(`Key: "${key}" | Value: "${row[key]}"`);
});
