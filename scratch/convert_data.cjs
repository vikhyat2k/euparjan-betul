const xlsx = require('xlsx');
const fs = require('fs');

function extractData(filename, skipRows = 0) {
    const wb = xlsx.readFile(filename);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });
    // Find first row that looks like data or headers
    let startIdx = 0;
    for (let i = 0; i < rows.length; i++) {
        if (rows[i].length > 3) {
            startIdx = i;
            break;
        }
    }
    return rows.slice(startIdx);
}

const procRows = extractData('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
console.log('Procurement Header:', procRows[0]);
console.log('Procurement Data Sample:', procRows[1]);

const pndRows = extractData('rpt_slot_nt_purchase.xlsx');
console.log('PND Header:', pndRows[0]);
console.log('PND Data Sample:', pndRows[1]);

fs.writeFileSync('procurement_live.json', JSON.stringify(procRows, null, 2));
fs.writeFileSync('pnd_live.json', JSON.stringify(pndRows, null, 2));
