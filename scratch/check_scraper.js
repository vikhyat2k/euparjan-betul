
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const center = rawData.find(c => c.center_name.includes('धरसौंदी'));

console.log("--- Scraper Data for Dharasaundi ---");
console.log(JSON.stringify(center, null, 2));
