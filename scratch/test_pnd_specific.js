
import { extractPendingFarmerIds } from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const pndBuf = fs.readFileSync('rpt_slot_nt_purchase.xlsx');
const pndParsed = parseExcelSmart(pndBuf).data;
const pendingFarmerIds = extractPendingFarmerIds(pndParsed);

const center = rawData.find(c => String(c.pc_id).replace(/\D/g, '') === '56404064');
if (center) {
    let pendingQtl = 0;
    center.slots.forEach(slot => {
        const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        if (pendingFarmerIds.has(fId)) {
            pendingQtl += parseFloat(slot.upaj_qtl) || 0;
        }
    });
    console.log(`Center: ${center.center_name}`);
    console.log(`Total Pending Qtl: ${pendingQtl}`);
    console.log(`Total Pending MT: ${pendingQtl / 10}`);
}
