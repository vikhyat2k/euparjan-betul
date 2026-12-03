const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'scraper', 'output', 'found_frame.html');
if (!fs.existsSync(filePath)) {
  console.error('File not found:', filePath);
  process.exit(1);
}

const html = fs.readFileSync(filePath, 'utf8');

// A simple regex to extract <tr> elements from table
const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
let match;
let trCount = 0;
let rowDataList = [];

while ((match = trRegex.exec(html)) !== null) {
  const trContent = match[1];
  // Strip tags to get clean text for the row
  let rowText = trContent.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  
  // Extract td cell contents
  const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  let tdMatch;
  let cells = [];
  while ((tdMatch = tdRegex.exec(trContent)) !== null) {
    cells.push(tdMatch[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
  }

  if (cells.length >= 2) {
    trCount++;
    rowDataList.push({ rowText, cells });
  }
}

console.log(`Parsed ${trCount} rows with cells.`);

// Now let's test our PC ID matching on each row
let foundCount = 0;
let missedRows = [];

rowDataList.forEach((row, index) => {
  const { rowText, cells } = row;
  
  // Skip headers/totals
  const isExcluded = rowText.toLowerCase().includes('total') || 
                     rowText.toLowerCase().includes('page') || 
                     rowText.toLowerCase().includes('कुल') || 
                     rowText.includes('पृष्ठ') || 
                     rowText.includes('ReportViewer') ||
                     rowText.includes('PC ID') ||
                     rowText.includes('Center Name') ||
                     rowText.includes('Centre Name') ||
                     rowText.length > 500;
                     
  if (isExcluded) return;

  // Search using our current regex
  const matches = [...rowText.matchAll(/(?:^|[^\d])([1-9]\d{7})(?:[^\d]|$)/g)].map(m => m[1]);
  
  if (matches.length > 0) {
    const preferred = matches.find(m => m.startsWith('5')) || matches[0];
    console.log(`Row ${index}: Matches found: ${JSON.stringify(matches)} | Preferred: ${preferred} | Text: ${rowText.substring(0, 80)}`);
    foundCount++;
  } else {
    missedRows.push({ index, rowText });
  }
});

console.log(`Total rows processed: ${rowDataList.length}`);
console.log(`Successfully matched PC ID: ${foundCount}`);
console.log(`Missed rows count: ${missedRows.length}`);
if (missedRows.length > 0) {
  console.log('\n--- FIRST 10 MISSED ROWS ---');
  missedRows.slice(0, 10).forEach(r => {
    console.log(`Missed Row ${r.index}: "${r.rowText}"`);
  });
}
fs.writeFileSync(path.join(__dirname, '..', 'scraper', 'output', 'missed_rows_log.txt'), JSON.stringify(missedRows, null, 2));
