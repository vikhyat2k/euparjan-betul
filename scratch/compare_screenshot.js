
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

const testIds = ['56404046', '56404068', '56404045'];

console.log("--- Excel Values for Screenshot IDs ---");
data.forEach(row => {
    const rowStr = JSON.stringify(row);
    testIds.forEach(id => {
        if (rowStr.includes(id)) {
            console.log(`\nID ${id} found in Row:`);
            console.log(rowStr);
        }
    });
});
