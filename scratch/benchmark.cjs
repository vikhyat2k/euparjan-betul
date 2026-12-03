const fs = require('fs');

const pndData = JSON.parse(fs.readFileSync('f:/AI Projects/Anti Gravity/Euparjan/scraper/output/pnd_live.json', 'utf8'));
const slotData = JSON.parse(fs.readFileSync('f:/AI Projects/Anti Gravity/Euparjan/scraper/output/slot_raw.json', 'utf8'));
const wheatData = JSON.parse(fs.readFileSync('f:/AI Projects/Anti Gravity/Euparjan/scraper/output/procurement_live.json', 'utf8'));

console.log('Total PND rows:', pndData.length);
console.log('Total Slot centers:', slotData.length);
console.log('Total Wheat rows:', wheatData.length);

const start = Date.now();
let totalSlots = 0;
slotData.forEach(center => {
  if (center.slots) totalSlots += center.slots.length;
});
console.log('Total slots across all centers:', totalSlots);
console.log('Time to read and count:', Date.now() - start);
