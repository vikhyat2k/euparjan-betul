
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

const idCounts = {};
data.forEach(row => {
    const rowStr = JSON.stringify(row);
    const matches = rowStr.match(/(\d{8})/);
    if (matches) {
        const id = matches[0];
        idCounts[id] = (idCounts[id] || 0) + 1;
    }
});

Object.entries(idCounts).forEach(([id, count]) => {
    if (count > 1) console.log(`ID ${id} appears ${count} times`);
});
