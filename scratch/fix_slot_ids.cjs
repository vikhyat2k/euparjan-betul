const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'scraper', 'output', 'slot_raw.json');

if (!fs.existsSync(filePath)) {
    console.error('File not found:', filePath);
    process.exit(1);
}

const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

const fixedData = [];
const seenPcIds = new Set();

data.forEach(center => {
    let pcId = center.pc_id;
    let name = center.center_name || '';

    // If pcId is not the standard 56431xxx, try to find it in the name
    if (!pcId.startsWith('56431')) {
        const match = name.match(/56431\d{3}/);
        if (match) {
            pcId = match[0];
        }
    }

    if (seenPcIds.has(pcId)) {
        // If we already have this center, maybe merge? 
        // For now, let's just skip duplicates if they exist
        return;
    }
    seenPcIds.add(pcId);

    // Update internal slots and deduplicate
    const fixedSlots = [];
    const slotSet = new Set();

    (center.slots || []).forEach(slot => {
        const date = slot.booking_date;
        const fId = slot.farmer_id;
        const key = `${pcId}|${fId}|${date}`;
        
        if (!slotSet.has(key)) {
            slotSet.add(key);
            fixedSlots.push({
                ...slot,
                pc_id: pcId
            });
        }
    });

    fixedData.push({
        ...center,
        pc_id: pcId,
        slots: fixedSlots
    });
});

fs.writeFileSync(filePath, JSON.stringify(fixedData, null, 2));

const totalExpected = fixedData.reduce((s, c) => s + (c.expected_count || 0), 0);
const totalScraped = fixedData.reduce((s, c) => s + c.slots.length, 0);

console.log('========================================================');
console.log('  Slot Data Cleanup Results');
console.log('========================================================');
console.log(`Original Centers: ${data.length}`);
console.log(`Fixed/Merged Centers: ${fixedData.length}`);
console.log(`Total Expected Count: ${totalExpected}`);
console.log(`Total Scraped Slots: ${totalScraped}`);
console.log('========================================================');

if (totalExpected === 11792) {
    console.log('SUCCESS: Expected count matches 11792!');
} else {
    console.log(`WARNING: Expected count is ${totalExpected}, target was 11792.`);
}
