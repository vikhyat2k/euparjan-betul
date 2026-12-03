const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, '..', 'scraper', 'output', 'found_frame.html');
if (!fs.existsSync(filePath)) {
  console.error('File not found:', filePath);
  process.exit(1);
}

const html = fs.readFileSync(filePath, 'utf8');

// Extract all tr elements
const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
let match;
let trCount = 0;
let rowDataList = [];

while ((match = trRegex.exec(html)) !== null) {
  const trContent = match[1];
  
  // Extract td cell contents
  const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  let tdMatch;
  let cells = [];
  while ((tdMatch = tdRegex.exec(trContent)) !== null) {
    cells.push(tdMatch[1].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
  }

  if (cells.length >= 2) {
    trCount++;
    rowDataList.push({ trContent, cells });
  }
}

console.log(`Parsed ${trCount} rows.`);

let processedCount = 0;
let matchedCount = 0;

rowDataList.forEach((row, index) => {
  const { trContent, cells } = row;
  const rowText = cells.join(' ');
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

  processedCount++;

  // Count links using regex
  const linksCount = (trContent.match(/<a\b/gi) || []).length;
  
  // Extract all exactly 8-digit numbers in the row text that do not start with '0'
  const matches = [...rowText.matchAll(/(?:^|[^\d])([1-9]\d{7})(?:[^\d]|$)/g)].map(m => m[1]);

  let pcId = '';

  if (matches.length > 0 && linksCount > 0) {
    const preferred = matches.find(m => m.startsWith('5')) || matches[0];
    pcId = preferred;
    matchedCount++;
    console.log(`Matched Row ${index}: PC ID: ${pcId} | Links count: ${linksCount} | Text: "${rowText.substring(0, 80)}"`);
  } else {
    console.log(`MISSED Row ${index}: Matches count: ${matches.length} (matches: ${JSON.stringify(matches)}) | Links count: ${linksCount} | Text: "${rowText.substring(0, 80)}"`);
    console.log(`  Row Cells: ${JSON.stringify(cells)}`);
  }
});

console.log(`Summary: processed=${processedCount}, matched=${matchedCount}`);
