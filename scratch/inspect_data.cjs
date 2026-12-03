const xlsx = require('xlsx');
const fs = require('fs');

function extractData(filename) {
    const wb = xlsx.readFile(filename);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
    return rows;
}

const procRows = extractData('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
console.log('Procurement Rows 0-15:');
procRows.slice(0, 15).forEach((r, i) => console.log(i, r));

const pndRows = extractData('rpt_slot_nt_purchase.xlsx');
console.log('PND Rows 0-10:');
pndRows.slice(0, 10).forEach((r, i) => console.log(i, r));
