
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

data.forEach(row => {
    const rowStr = JSON.stringify(row);
    if (rowStr.includes('56404046')) {
        console.log(JSON.stringify(row, null, 2));
    }
});
