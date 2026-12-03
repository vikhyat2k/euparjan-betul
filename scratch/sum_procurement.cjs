const fs = require('fs');
const data = JSON.parse(fs.readFileSync('f:/AI Projects/Anti Gravity/Euparjan/scraper/output/procurement_live.json', 'utf8'));

const freq = {};
for (const row of data) {
  freq[row[0]] = (freq[row[0]] || 0) + 1;
}

for (const id in freq) {
  if (freq[id] > 1) {
    console.log(`Duplicate PC ID in procurement_live.json: ${id} -> count: ${freq[id]}`);
  }
}

console.log('Total unique centers:', Object.keys(freq).length);
console.log('Total rows:', data.length);
