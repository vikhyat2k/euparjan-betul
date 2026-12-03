const fs = require('fs');
const path = require('path');

const data = JSON.parse(fs.readFileSync('f:/AI Projects/Anti Gravity/Euparjan/scraper/output/procurement_live.json', 'utf8'));

console.log('Total number of rows:', data.length);

let total = 0;
for (const row of data) {
  const val = parseFloat(row[2]) || 0;
  total += val;
}
console.log('Total of index 2:', total);
