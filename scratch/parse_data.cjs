const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

function parseExcel(filePath) {
    const buf = fs.readFileSync(filePath);
    const workbook = XLSX.read(buf, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet);
}

const data = {
    slot_report: JSON.parse(fs.readFileSync('slot_raw.json', 'utf8')),
    slot_pnd: parseExcel('rpt_slot_nt_purchase.xlsx'),
    slot_wheat: parseExcel('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx'),
    pnd_live: JSON.parse(fs.readFileSync('pnd_live.json', 'utf8')),
    procurement_live: JSON.parse(fs.readFileSync('procurement_live.json', 'utf8'))
};

// Use fs.writeFileSync to ensure UTF-8 encoding
fs.writeFileSync('scratch/parsed_data.json', JSON.stringify(data), 'utf8');
console.log('Success: Saved to scratch/parsed_data.json');
