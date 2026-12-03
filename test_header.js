import * as XLSX from 'xlsx';

export function parseExcelSmartTest(rawRows) {
  if (rawRows.length === 0) return [];

  // Find where data starts
  let lastHeaderRowIdx = 0;
  for (let i = 0; i < Math.min(10, rawRows.length); i++) {
    const row = rawRows[i];
    // A row with many (1), (2), (3) is definitely the end of the header
    const numIndices = row.filter(c => /^\(\d+\)$/.test(String(c).trim())).length;
    if (numIndices > 3) {
      lastHeaderRowIdx = i;
      break;
    }
  }

  // If we didn't find a numeric index row, use the old heuristic
  if (lastHeaderRowIdx === 0) {
    let bestScore = -1;
    for (let i = 0; i < Math.min(10, rawRows.length); i++) {
      const row = rawRows[i];
      let score = 0;
      for (const cell of row) {
        const v = String(cell ?? '').trim();
        if (!v || v.startsWith('__EMPTY')) continue;
        const isPortalKeyword = /centre|code|name|qty|purchase|transport|dispatch|accept|id|समिति|केंद्र|खरीदी|परिवहन|स्वीकृति|दिनांक|truck|संख्या|नम्बर|count|quantity/.test(v.toLowerCase());
        if (isPortalKeyword) score += 5; 
        else if (isNaN(v) || /[^\d.,\-/]/.test(v)) score += 2;
        else score += 0.1;
      }
      if (score > bestScore) {
        bestScore = score;
        lastHeaderRowIdx = i;
      }
    }
  }

  // We have the header block: rows 0 to lastHeaderRowIdx
  // Forward fill each row to handle merged cells
  const maxCols = Math.max(...rawRows.slice(0, lastHeaderRowIdx + 1).map(r => r.length));
  const filledHeaders = [];
  
  for (let r = 0; r <= lastHeaderRowIdx; r++) {
    const row = rawRows[r];
    const filledRow = [];
    let lastVal = '';
    for (let c = 0; c < maxCols; c++) {
      const val = String(row[c] ?? '').trim();
      if (val && !val.startsWith('__EMPTY')) {
        lastVal = val;
      }
      filledRow.push(lastVal);
    }
    filledHeaders.push(filledRow);
  }

  // Combine downwards to make final names
  const finalColMap = [];
  for (let c = 0; c < maxCols; c++) {
    const parts = new Set();
    for (let r = 0; r <= lastHeaderRowIdx; r++) {
      const val = filledHeaders[r][c];
      if (val && !/^\(\d+\)$/.test(val)) {
        parts.add(val);
      }
    }
    const name = Array.from(parts).join(' - ');
    if (name) {
      finalColMap.push({ idx: c, name });
    }
  }

  return { lastHeaderRowIdx, finalColMap };
}

const mockRawRows = [
  ['Centre Code', 'Centre Name', 'Qty Purchased', 'Ready To Trans. qty', 'Despatched Quantity', '', '', '', 'Despatched - Reject', 'Accept Qty', '', '', ''],
  ['', '', '', '', 'No.of Trucks Despached', 'No.of Bags', 'Quantity', 'No.of Farmers', '', 'Quantity', 'Accept Qty', 'No.of Farmers', 'No.of Trucks'],
  ['(1)', '(2)', '(3)', '(6)', '(8)', '(9)', '(10)', '(11)', '(12)=(10-17)', '(13)', '(14)', '(15)', '(16)']
];

console.log(JSON.stringify(parseExcelSmartTest(mockRawRows), null, 2));
