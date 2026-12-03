
import XLSX from 'xlsx';
import fs from 'fs';

const workbook = XLSX.readFile('rpt_slot_nt_purchase.xlsx');
const sheetName = workbook.SheetNames[0];
const worksheet = workbook.Sheets[sheetName];
const raw = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

console.log("Raw PND Rows:", raw.length);
