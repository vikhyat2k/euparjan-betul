
import XLSX from 'xlsx';
import fs from 'fs';

function inspectExcel(filename) {
    console.log(`\n--- Inspecting ${filename} ---`);
    const workbook = XLSX.readFile(filename);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    // Read raw rows without header logic to see the structure
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    
    console.log("Top 10 rows:");
    data.slice(0, 10).forEach((row, i) => {
        console.log(`Row ${i}:`, JSON.stringify(row));
    });
}

inspectExcel('rpt_slot_nt_purchase.xlsx');
inspectExcel('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
