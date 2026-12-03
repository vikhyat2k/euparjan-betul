const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'scraper', 'output', 'slot_raw.json');

if (!fs.existsSync(filePath)) {
    console.error('File not found:', filePath);
    process.exit(1);
}

const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

const pcTotals = {}; 
const uniqueFarmerIds = new Set();
let grandTotal = 0;

data.forEach(center => {
    const pcId = center.pc_id;
    if (!pcTotals[pcId]) {
        pcTotals[pcId] = { _all: 0 };
    }

    center.slots.forEach(slot => {
        const date = slot.booking_date;
        const qty = parseFloat(slot.upaj_qtl) || 0;
        
        if (slot.farmer_id) {
            uniqueFarmerIds.add(slot.farmer_id);
        }

        if (!pcTotals[pcId][date]) {
            pcTotals[pcId][date] = 0;
        }

        pcTotals[pcId][date] += qty;
        pcTotals[pcId]._all += qty;
        grandTotal += qty;
    });
});

console.log('========================================================');
console.log('  Slot Upaj Calculation Summary');
console.log('========================================================');

for (const [pcId, stats] of Object.entries(pcTotals)) {
    console.log(`PC ID: ${pcId}`);
    // Sort dates
    const dates = Object.keys(stats).filter(d => d !== '_all').sort();
    dates.forEach(date => {
        console.log(`  - ${date}: ${stats[date].toFixed(3)} Qtl`);
    });
    console.log(`  * TOTAL: ${stats._all.toFixed(3)} Qtl`);
    console.log('--------------------------------------------------------');
}

console.log(`\nGRAND TOTAL (All Centers, All Dates): ${grandTotal.toFixed(3)} Qtl`);
console.log(`Unique PC IDs (Centers): ${Object.keys(pcTotals).length}`);
console.log(`Unique Farmer IDs: ${uniqueFarmerIds.size}`);
console.log('========================================================');
