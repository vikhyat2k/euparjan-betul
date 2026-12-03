const fs = require('fs');
const path = 'f:/AI Projects/Anti Gravity/Euparjan/scraper/output/procurement_live.json';
const data = JSON.parse(fs.readFileSync(path, 'utf8'));

const mapping = {};
data.forEach(row => {
    const pcId = row[0];
    const details = row[1];
    const parts = details.split(',');
    const warehouse = parts[parts.length - 1].trim();
    mapping[pcId] = warehouse;
});

console.log(JSON.stringify(mapping, null, 2));
