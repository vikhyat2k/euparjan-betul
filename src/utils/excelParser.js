import * as XLSX from 'xlsx';

/**
 * Smart header-row detector for MP portal Excel files.
 * Portal exports typically have 1–3 title / merged-cell rows at the top
 * before the actual column header row. We scan the first 10 rows and
 * pick the one that looks most like a header (most non-empty text cells).
 */
export function detectHeaderRowIndex(rawRows) {
  const SCAN_LIMIT = 15;
  let bestRowIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < Math.min(SCAN_LIMIT, rawRows.length); i++) {
    const row = rawRows[i];
    let score = 0;
    let textCells = 0;
    let numCells = 0;

    for (const cell of row) {
      const v = String(cell ?? '').trim();
      if (!v || v.startsWith('__EMPTY')) continue;
      
      const isNum = !isNaN(parseFloat(v.replace(/[^\d.-]/g, '')));
      if (isNum && v.length < 15) {
        numCells++;
        continue;
      }

      // Heuristic: Header cells are usually concise. Center names are long.
      if (v.length > 60) {
        score -= 20; // Heavy penalty for very long cells in a header candidate
        continue; 
      }

      textCells++;
      const lk = v.toLowerCase();
      // Strong portal keywords including specific quantity abbreviations and common typos (quatity)
      const isPortalKeyword = /centre|code|name|qty|purchase|transport|dispatch|accept|id|समिति|केंद्र|खरीदी|परिवहन|स्वीकृति|दिनांक|truck|संख्या|नम्बर|क्र\.|Sr\.|Serial|S\.No\.|No\.|No\.of|count|quantity|quatity|farmers|किसान|उपार्जन|परिवाहन|proc|r2t|tc\/hc|ready|accepted|लंबित|शेष|कुल/.test(lk);
      
      if (isPortalKeyword) score += 10;
      else score += 2;
    }

    // Heuristic: A header row should have more text than numbers, or many strong keywords.
    // Penalize rows with many numbers (likely data)
    const finalScore = score - (numCells * 2);
    
    if (finalScore > bestScore && textCells >= 2) {
      bestScore = finalScore;
      bestRowIdx = i;
    }
  }
  return bestRowIdx;
}

/**
 * Reads an ArrayBuffer (from an Excel file) and smartly extracts
 * headers and data rows.
 */
export function parseExcelSmart(buffer) {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true, raw: false });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];

  // Step 1: read as raw array-of-arrays (no header interpretation)
  const rawRows = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: '',
    raw: false,
    blankrows: false,
  });

  if (rawRows.length === 0) return { data: [], headers: [] };

  // Step 2: find the real header row
  let headerRowIdx = detectHeaderRowIndex(rawRows);
  
  // Refined check: The MP portal often has multi-row headers ending with a row of column indices.
  // These indices can be like (1), (2) or just plain numbers 1, 2, 3... or formulas (12)=(10-17).
  const isNumericIndex = (v) => {
    const s = String(v).trim();
    return /^\(\d{1,2}\)$/.test(s) || /^\d{1,2}$/.test(s) || /^\(\d{1,2}\)=/.test(s);
  };

  // Scan from the detected header row up to 4 rows downwards to find the index row
  const scanLimit = Math.min(rawRows.length, headerRowIdx + 4);
  for (let i = headerRowIdx; i < scanLimit; i++) {
    const row = rawRows[i];
    // CRITICAL: An index row should NOT have any very long text cells (like a center name).
    // If we see a long string, this is likely a data row, so we stop searching for indices.
    const hasLongText = row.some(cell => String(cell ?? '').trim().length > 50);
    if (hasLongText && i > headerRowIdx) break; 

    const numIndices = row.filter(isNumericIndex).length;
    // If a row consists of at least 4 column indices AND no long text, it's definitively the index row.
    if (numIndices >= 4) {
      headerRowIdx = i;
      break;
    }
  }

  // Step 3: extract usable column positions and names
  // We combine all rows from 0 to headerRowIdx to form the complete column name.
  // We forward-fill empty cells to handle Excel merged cells effectively.
  const maxCols = Math.max(...rawRows.slice(0, headerRowIdx + 1).map(r => r.length));
  
  // Forward fill each row
  const filledHeaders = [];
  for (let r = 0; r <= headerRowIdx; r++) {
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
  const colMap = [];
  for (let c = 0; c < maxCols; c++) {
    const parts = new Set();
    for (let r = 0; r <= headerRowIdx; r++) {
      const val = filledHeaders[r][c];
      // Skip helper indices like (1), (2) unless it's the only thing there
      if (val && !/^\(\d+\)$/.test(val)) {
        parts.add(val);
      }
    }
    let name = Array.from(parts).join(' - ');
    
    // If the name is completely empty but there's an index, use the index
    if (!name && /^\(\d+\)$/.test(filledHeaders[headerRowIdx][c])) {
      name = filledHeaders[headerRowIdx][c];
    }
    
    if (name) {
      colMap.push({ idx: c, name });
    }
  }

  // Deduplicate names if still repeating
  const seen = {};
  const finalColMap = colMap.map(col => {
    let uniqueName = col.name;
    let counter = 1;
    while (seen[uniqueName]) {
      uniqueName = `${col.name} (${++counter})`;
    }
    seen[uniqueName] = true;
    return { ...col, name: uniqueName };
  });

  const headers = finalColMap.map((c) => c.name);

  // Step 4: parse data rows (everything after the header row)
  const data = [];
  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    // Skip completely blank rows
    if (!row.some((c) => String(c ?? '').trim())) continue;
    const obj = {};
    for (const { idx, name } of finalColMap) {
      obj[name] = String(row[idx] ?? '').trim();
    }
    data.push(obj);
  }

  return { data, headers };
}
