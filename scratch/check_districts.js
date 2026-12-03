
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const { data } = parseExcelSmart(wheatBuf);

const districts = new Set();
data.forEach(row => {
    Object.values(row).forEach(val => {
        const s = String(val);
        if (s.includes('जिला')) districts.add(s);
    });
});

console.log("Districts found in file:", Array.from(districts));
