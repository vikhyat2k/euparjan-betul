
import { buildWheatPurchaseMap } from '../src/utils/slotAnalyticalUtils.js';
import { parseExcelSmart } from '../src/utils/excelParser.js';
import fs from 'fs';

// 1. Load Real Data
const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const wheatBuf = fs.readFileSync('rtp_State_dailyPurchaseSocietyWise_FC_TillNow(3).xlsx');
const wheatParsed = parseExcelSmart(wheatBuf).data;

const wheatMap = buildWheatPurchaseMap(wheatParsed, 'Qtl');

const scraperCenterIds = new Set(rawData.map(c => String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '')));
const wheatCenterIds = new Set(wheatMap.keys());

console.log("--- Missing Center Analysis ---");
console.log(`Centers in Scraper: ${scraperCenterIds.size}`);
console.log(`Centers in Wheat Purchase: ${wheatCenterIds.size}`);

const missingInWheat = [...scraperCenterIds].filter(id => !wheatCenterIds.has(id));
const missingInScraper = [...wheatCenterIds].filter(id => !scraperCenterIds.has(id));

console.log("Missing in Wheat Purchase (Scraper IDs not found in Excel):", missingInWheat);
console.log("Missing in Scraper (Excel IDs not found in Scraper):", missingInScraper);

// Log the names of missing centers from scraper
missingInWheat.forEach(id => {
    const center = rawData.find(c => String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '') === id);
    console.log(`Missing Center Details: ID=${id}, Name=${center?.center_name}`);
});

// Check if any center in Wheat Excel failed to parse due to formatting
console.log("\nRaw Excel Rows that might have failed:");
wheatParsed.forEach((row, i) => {
    const rowStr = JSON.stringify(row);
    // If a row has an 8-digit number but is not in our map
    const matches = rowStr.match(/(\d{8})/);
    if (matches) {
        const id = matches[0].replace(/^0+/, '');
        if (!wheatMap.has(id)) {
            console.log(`Row ${i} has ID ${id} but NOT in map. Row data:`, rowStr.substring(0, 100) + "...");
        }
    }
});
