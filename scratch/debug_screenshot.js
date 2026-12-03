
import { buildWheatPurchaseMap } from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const wheatParsed = parseExcelSmart(wheatBuf).data;
const wheatMap = buildWheatPurchaseMap(wheatParsed, 'Qtl');

const testIds = ['56404064', '56404065', '56404066', '56404055'];

console.log("--- Debugging Specific IDs from Screenshot ---");
testIds.forEach(id => {
    console.log(`ID ${id}: Purchased = ${wheatMap.get(id)}`);
});

// Find where these IDs are in the parsed data
console.log("\nSearching for ID 56404064 in parsed rows...");
wheatParsed.forEach((row, i) => {
    const rowStr = JSON.stringify(row);
    if (rowStr.includes('56404064')) {
        console.log(`Found in Row ${i}:`, rowStr.substring(0, 500) + "...");
    }
});
