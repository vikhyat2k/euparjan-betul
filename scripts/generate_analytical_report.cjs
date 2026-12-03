const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');

// Configuration Defaults
const THRESHOLDS = {
    HIGH: 1000,
    MEDIUM: 500
};

// Paths
const INPUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '../scraper/output');
const OUTPUT_DIR = path.resolve(__dirname, '../scraper/output');

const FILE_1_JSON = path.join(INPUT_DIR, 'slot_raw.json');
// File 2 and 3: we will attempt to find matching files or use explicit names
const FILE_2_EXCEL = path.join(INPUT_DIR, 'rpt_slot_nt_purchase.xlsx'); // Update name as needed
const FILE_3_EXCEL = path.join(INPUT_DIR, 'wheat_purchase.xlsx'); // Update name as needed

const OUTPUT_EXCEL = path.join(OUTPUT_DIR, 'Final_Analytical_Report.xlsx');

function log(msg) {
    console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

function workingDaysElapsed(fromDate, toDate) {
    let days = 0;
    let current = new Date(fromDate);
    current.setHours(0, 0, 0, 0);

    const end = new Date(toDate);
    end.setHours(0, 0, 0, 0);

    // If booking date is in the future relative to 'toDate' (shouldn't happen but just in case)
    if (current > end) return 0;

    // Inclusive of booking date if booking date is not Sunday
    if (current.getDay() !== 0) {
        days = 1;
    }

    current.setDate(current.getDate() + 1);

    while (current <= end) {
        if (current.getDay() !== 0) { // 0 is Sunday
            days++;
        }
        current.setDate(current.getDate() + 1);
    }
    return days;
}

function parsePortalDate(str) {
    if (!str || !str.trim()) return null;
    const match = str.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;
    const [, d, m, y] = match;
    return new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
}

function extractDigits(val) {
    return String(val || '').replace(/\D/g, '').replace(/^0+/, '');
}

async function run() {
    log('========================================================');
    log('  Starting Center-wise Comparison Analytical Report');
    log('========================================================');

    // 1. Check if files exist
    if (!fs.existsSync(FILE_1_JSON)) {
        log(`FATAL ERROR: Could not find File 1: ${FILE_1_JSON}`);
        log(`Please provide the correct directory as an argument or name it 'slot_raw.json'.`);
        process.exit(1);
    }
    if (!fs.existsSync(FILE_2_EXCEL)) {
        log(`FATAL ERROR: Could not find File 2 (Purchase Not Done): ${FILE_2_EXCEL}`);
        log(`Please place it in the directory and name it 'rpt_slot_nt_purchase.xlsx'.`);
        process.exit(1);
    }
    if (!fs.existsSync(FILE_3_EXCEL)) {
        log(`FATAL ERROR: Could not find File 3 (Wheat Purchase Data): ${FILE_3_EXCEL}`);
        log(`Please place it in the directory and name it 'wheat_purchase.xlsx'.`);
        process.exit(1);
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 2. Load File 1: JSON
    log('Loading File 1: slot_raw.json...');
    const rawData = JSON.parse(fs.readFileSync(FILE_1_JSON, 'utf8'));
    log(`  Loaded ${rawData.length} centers from JSON.`);

    // 3. Load File 2: Purchase Not Done
    log('Loading File 2: Purchase Not Done Excel...');
    const wb2 = xlsx.readFile(FILE_2_EXCEL);
    const ws2 = wb2.Sheets[wb2.SheetNames[0]];
    const data2 = xlsx.utils.sheet_to_json(ws2, { defval: "" });

    const pendingFarmerIds = new Set();
    data2.forEach(row => {
        for (const [key, val] of Object.entries(row)) {
            const lowerKey = key.toLowerCase();
            if (lowerKey.includes('farmer') || lowerKey.includes('किसान') || lowerKey.includes('id') || lowerKey.includes('कोड') || lowerKey.includes('code')) {
                const idStr = extractDigits(val);
                if (idStr.length === 12) {
                    pendingFarmerIds.add(idStr);
                    break;
                } else if (idStr.length >= 4) {
                    pendingFarmerIds.add(idStr);
                }
            }
        }
    });
    log(`  Found ${pendingFarmerIds.size} unique pending farmers in File 2.`);

    // 4. Load File 3: Wheat Purchase
    log('Loading File 3: Wheat Purchase Data...');
    const wb3 = xlsx.readFile(FILE_3_EXCEL);
    const ws3 = wb3.Sheets[wb3.SheetNames[0]];
    const data3 = xlsx.utils.sheet_to_json(ws3, { defval: "" });

    const purchaseMap = new Map(); // PC_ID -> Qty
    data3.forEach(row => {
        let pcId = '';
        let qty = 0;
        
        // Find Centre Code column
        for (const [key, val] of Object.entries(row)) {
            const lowerKey = key.toLowerCase();
            if (lowerKey.includes('code') || lowerKey.includes('pc') || lowerKey.includes('centre code') || lowerKey.includes('केंद्र')) {
                const idMatch = extractDigits(val);
                if (idMatch && idMatch.length === 8 && idMatch.startsWith('5')) {
                    pcId = idMatch;
                }
            }
            if (lowerKey.includes('qty') || lowerKey.includes('purchase') || lowerKey.includes('quantity') || lowerKey.includes('मात्रा') || lowerKey.includes('खरीदी')) {
                const floatVal = parseFloat(String(val).replace(/,/g, ''));
                if (!isNaN(floatVal)) {
                    qty = floatVal;
                }
            }
        }

        if (pcId) {
            purchaseMap.set(pcId, (purchaseMap.get(pcId) || 0) + qty);
        }
    });
    log(`  Found purchase data for ${purchaseMap.size} centers in File 3.`);

    // 5. Process Data and Build Reports
    log('Processing Data and computing cross-references...');
    
    const centerReport = [];
    const rawMismatch = [];
    const expiredFarmersList = [];

    let totalCenters = rawData.length;
    let globalExpiredFarmers = 0;
    let globalExpiredQty = 0;

    rawData.forEach(center => {
        const pcId = extractDigits(center.pc_id);
        const centerName = center.center_name;

        let totalEffectiveExpiredQty = 0;
        let numExpiredFarmers = 0;
        let numTotalPendingFarmers = 0;

        center.slots.forEach(slot => {
            const fId = extractDigits(slot.farmer_id);
            const slotQty = parseFloat(slot.upaj_qtl) || 0;

            if (pendingFarmerIds.has(fId)) {
                numTotalPendingFarmers++;
                
                // Calculate Expiry
                const d = parsePortalDate(slot.booking_date);
                const wdays = d ? workingDaysElapsed(d, today) : 999;
                
                if (wdays > 7) {
                    numExpiredFarmers++;
                    totalEffectiveExpiredQty += slotQty;

                    expiredFarmersList.push({
                        "Centre Code": pcId,
                        "Centre Name": centerName,
                        "Farmer ID": slot.farmer_id,
                        "Booking Date": slot.booking_date,
                        "Working Days Elapsed": wdays,
                        "Expired Quantity": slotQty
                    });
                }
            }
        });

        const actualPurchased = purchaseMap.get(pcId) || 0;
        const balanceQty = totalEffectiveExpiredQty - actualPurchased;

        let remarks = 'Low';
        if (balanceQty > THRESHOLDS.HIGH) remarks = 'High backlog';
        else if (balanceQty > THRESHOLDS.MEDIUM) remarks = 'Medium';

        centerReport.push({
            "Centre Code": center.pc_id,
            "Centre Name": centerName,
            "Total Effective Expired Slot Quantity (quintals)": parseFloat(totalEffectiveExpiredQty.toFixed(3)),
            "Actual Quantity Purchased": parseFloat(actualPurchased.toFixed(3)),
            "Balance Quantity": parseFloat(balanceQty.toFixed(3)),
            "Number of Expired Farmers": numExpiredFarmers,
            "Number of Total Pending Farmers": numTotalPendingFarmers,
            "Remarks": remarks
        });

        globalExpiredFarmers += numExpiredFarmers;
        globalExpiredQty += totalEffectiveExpiredQty;
    });

    // Determine Mismatches: Farmers in File 2 but NOT in File 1
    log('Calculating discrepancies...');
    const allFile1FarmerIds = new Set();
    rawData.forEach(c => c.slots.forEach(s => {
        allFile1FarmerIds.add(extractDigits(s.farmer_id));
    }));

    pendingFarmerIds.forEach(id => {
        if (!allFile1FarmerIds.has(id)) {
            rawMismatch.push({
                "Farmer ID (In Purchase Not Done Excel)": id,
                "Status": "Missing from Scraper JSON (File 1)",
                "Possible Reason": "Center might not have been fully scraped or slot was not found"
            });
        }
    });

    // 6. Generate Summary Sheet
    log('Generating Final Outputs...');
    
    // Sort for top 10s
    const sortedByBalance = [...centerReport].sort((a, b) => b["Balance Quantity"] - a["Balance Quantity"]);
    const top10Highest = sortedByBalance.slice(0, 10);
    
    // Lowest balance could be negative if they purchased more than expired slots?
    const sortedByLowest = [...centerReport].sort((a, b) => a["Balance Quantity"] - b["Balance Quantity"]);
    const top10Lowest = sortedByLowest.slice(0, 10);

    const summaryData = [
        {"Metric": "Total Centers", "Value": totalCenters},
        {"Metric": "Total Expired Farmers (System-wide)", "Value": globalExpiredFarmers},
        {"Metric": "Total Effective Expired Quantity", "Value": parseFloat(globalExpiredQty.toFixed(3))},
        {"Metric": "", "Value": ""},
        {"Metric": "--- TOP 10 CENTERS (HIGHEST BALANCE BACKLOG) ---", "Value": ""},
    ];

    top10Highest.forEach((c, idx) => {
        summaryData.push({"Metric": `${idx+1}. ${c["Centre Name"]} (${c["Centre Code"]})`, "Value": c["Balance Quantity"]});
    });

    summaryData.push({"Metric": "", "Value": ""});
    summaryData.push({"Metric": "--- TOP 10 CENTERS (LOWEST BALANCE BACKLOG) ---", "Value": ""});
    
    top10Lowest.forEach((c, idx) => {
        summaryData.push({"Metric": `${idx+1}. ${c["Centre Name"]} (${c["Centre Code"]})`, "Value": c["Balance Quantity"]});
    });

    // 7. Write Excel File
    const outWb = xlsx.utils.book_new();

    const wsCenter = xlsx.utils.json_to_sheet(centerReport);
    xlsx.utils.book_append_sheet(outWb, wsCenter, "Center Wise Report");

    const wsSummary = xlsx.utils.json_to_sheet(summaryData);
    xlsx.utils.book_append_sheet(outWb, wsSummary, "Summary");

    const wsMismatch = xlsx.utils.json_to_sheet(rawMismatch.length > 0 ? rawMismatch : [{"Status": "No Mismatches Found!"}]);
    xlsx.utils.book_append_sheet(outWb, wsMismatch, "Raw Mismatch Data");

    const wsExpired = xlsx.utils.json_to_sheet(expiredFarmersList.length > 0 ? expiredFarmersList : [{"Status": "No Expired Farmers!"}]);
    xlsx.utils.book_append_sheet(outWb, wsExpired, "Expired Farmer List");

    xlsx.writeFile(outWb, OUTPUT_EXCEL);

    log(`========================================================`);
    log(`  SUCCESS: Report generated!`);
    log(`  File saved at: ${OUTPUT_EXCEL}`);
    log(`========================================================`);
}

run().catch(err => {
    log('FATAL ERROR: ' + err.message);
    console.error(err);
    process.exit(1);
});
