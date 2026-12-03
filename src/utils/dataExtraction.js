/**
 * Standardized data extraction utilities for E-Uparjan portal reports.
 * Centralizes heuristic logic for mapping centers and reading quantity metrics.
 */

/**
 * Aggressive Center Name Cleaner
 * Strips duplicate IDs, bracketed codes, and trailing numbers.
 */
export const cleanCenterName = (name) => {
  if (!name) return '';
  let clean = name.trim();
  
  // 1. Remove all bracketed and parenthesized numeric codes: [56431082] or (1031014)
  clean = clean.replace(/\[\d+\]/g, '').replace(/\(\d+\)/g, '');
  
  // 2. Strip trailing numeric IDs (exactly 8 digits, starting with 5) after a comma, dash or space
  clean = clean.replace(/[,/\s-]+5\d{7}$/, '');
  
  // 3. Handle repetitive patterns (e.g. "Name, Name, Location")
  // Split by common delimiters and take unique parts
  const parts = clean.split(/[,/\-]+/).map(p => p.trim()).filter(p => p.length > 2);
  const uniqueParts = [];
  const seen = new Set();
  
  parts.forEach(p => {
    const normalized = p.toLowerCase().replace(/\s+/g, '');
    if (!seen.has(normalized)) {
      uniqueParts.push(p);
      seen.add(normalized);
    }
  });
  
  if (uniqueParts.length > 0) {
    clean = uniqueParts.join(', ');
  }

  // 4. Remove common redundant suffixes
  clean = clean.replace(/केंद्र\s*क्र\.?\s*\d+/g, '').replace(/center\s*no\.?\s*\d+/i, '');
  
  // 5. Final cleanup of residual punctuation and extra spaces
  clean = clean.replace(/^[,.\s-]+/, '').replace(/[,.\s-]+$/, '').replace(/\s\s+/g, ' ').trim();
  
  // Limit length to avoid breaking UI (but keep it descriptive)
  if (clean.length > 80) {
    clean = clean.substring(0, 77) + '...';
  }

  return clean;
};

/**
 * Standardized center detail extraction (Code and Name).
 */
export const getCenterDetails = (row) => {
  const keys = Object.keys(row);
  const codeKey = keys.find(k => {
    const lk = k.toLowerCase();
    return lk.includes('centre code') || lk.includes('pc code') || lk.includes('पीसी कोड') || lk.includes('center code');
  });
  
  const nameKey = keys.find(k => {
    const lk = k.toLowerCase().replace(/\s+/g, '');
    // Prefer columns that explicitly state they are center names, or the detailed District column (not just District Name)
    return lk.includes('centrename') || lk.includes('centername') || lk.includes('समितिकानाम') || 
           lk.includes('केंद्रकानाम') || lk.includes('उपार्जनकेंद्रनाम') || lk.includes('उपार्जनकेंद्र') ||
           lk.includes('pcname') || lk.includes('societynam') || 
           (lk.includes('district') && !lk.includes('districtname'));
  });

  // Fallback if only "District Name" exists
  const fallbackNameKey = !nameKey ? keys.find(k => k.toLowerCase().replace(/\s+/g, '').includes('districtname')) : null;
  const finalNameKey = nameKey || fallbackNameKey;
  
  const code = codeKey ? String(row[codeKey]).trim() : '';
  let name = finalNameKey ? String(row[finalNameKey]).trim() : '';

  // CRITICAL FIX: If the value is empty, the name might be embedded in the key itself (vertical layout flattening)
  if (!name && finalNameKey) {
    const match = finalNameKey.match(/district\s*-\s*(.+)/i);
    if (match) {
      name = match[1].trim();
    } else {
      name = finalNameKey.split('-').pop().trim();
    }
  }

  let finalCode = code ? String(code).trim().replace(/\D/g, '') : '';
  let finalName = name;

  if (!finalCode && name) {
    // Try to extract code from name (exactly 8 digits, starting with 5)
    const matches = [...name.matchAll(/(?:^|[^\d])(5\d{7})(?:[^\d]|$)/g)].map(m => m[1]);
    if (matches.length > 0) {
      finalCode = matches[0];
    } else {
      const bracketMatch = name.match(/\[(\d+)\]/);
      if (bracketMatch) finalCode = bracketMatch[1];
    }
  }

  // Keep name as is, even if it matches district name, since user confirmed headers are sometimes 'District'
  // finalName cleanup done by cleanCenterName at the end if needed.
  
  return { code: finalCode, name: finalName };
};

/**
 * Smart heuristic scanner for numeric values in Excel rows.
 * Prioritizes quantity-based keys and distinguishes between weights and counts.
 */
export const extractQuantity = (row, keywords) => {
  const exclude = ['count', 'no.', 'sr.', 'serial', 'id', 'मोबाइल', 'farmers', 'किसान', 'truck', 'ट्रक', 'bag', 'bags', 'bale', 'बोरिया', 'बोरी', 'limit', 'लक्ष्य'];
  const candidates = [];

  for (const [key, val] of Object.entries(row)) {
    const lowerKey = String(key).toLowerCase();
    
    // Normalize key
    const normalizedKey = lowerKey.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const compactKey = normalizedKey.replace(/\s+/g, '');

    const strippedKey = normalizedKey.split('-').pop().trim();
    const compactStrippedKey = strippedKey.replace(/\s+/g, '');

    if (exclude.some(ex => normalizedKey.includes(ex) || compactKey.includes(ex.replace(/\s+/g, '')))) continue;

    for (const kw of keywords) {
      const lowerKw = kw.toLowerCase();
      const normalizedKw = lowerKw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      const compactKw = normalizedKw.replace(/\s+/g, '');

      if (
        normalizedKey === normalizedKw || 
        normalizedKey.includes(normalizedKw) || 
        compactKey.includes(compactKw) ||
        strippedKey.includes(normalizedKw) ||
        compactStrippedKey.includes(compactKw)
      ) {
          // Check if the value is explicitly provided in the cell
          const rawVal = String(val || '').trim();
          let num = parseFloat(rawVal.replace(/[^\d.-]/g, ''));
          
          // CRITICAL: If the cell is explicitly "0" or "0.00", treat it as 0 and STOP.
          // Don't look into the key (Vertical Layout fix) if we have a real zero.
          if (rawVal === '0' || rawVal === '0.0' || rawVal === '0.00' || rawVal === '0.000') {
            num = 0;
          } else if (isNaN(num) || rawVal === '') {
             // Only if the cell is truly empty or non-numeric, try the Vertical Layout key-extraction fix.
             // We only extract if the key is reasonably short to avoid picking numbers from long descriptions.
             if (normalizedKey.length < 100) {
                const allNumbers = normalizedKey.match(/[\d.,]{2,15}/g); 
                if (allNumbers && allNumbers.length > 0) {
                    const lastNumStr = allNumbers[allNumbers.length - 1];
                    num = parseFloat(lastNumStr.replace(/[^\d.-]/g, ''));
                }
             }
          }

          if (!isNaN(num)) {
            let score = 0;
            if (compactKey === compactKw || compactStrippedKey === compactKw) score += 50; 
            if (normalizedKey.includes('quantity') || normalizedKey.includes('qty') || normalizedKey.includes('मात्रा')) score += 10;
            
            candidates.push({ val: num, score });
          }
        break;
      }
    }
  }

  if (candidates.length === 0) return 0;
  // Highest score first, then highest value
  candidates.sort((a, b) => b.score - a.score || b.val - a.val);
  return candidates[0].val;
};

/**
 * Robustly find a row in a dataset that matches a specific center ID or Name.
 * Prioritizes numeric ID match to avoid fuzzy name collisions.
 */
export const findCenterInDataset = (pcId, centerName, dataset) => {
  if (!dataset || dataset.length === 0) return null;
  
  const cleanPcId = String(pcId || '').replace(/\D/g, '');

  // Pass 1: Check by direct ID match
  const byId = dataset.find(r => {
    const rowDetails = getCenterDetails(r);
    return cleanPcId && rowDetails.code && String(rowDetails.code).replace(/\D/g, '') === cleanPcId;
  });
  if (byId) return byId;

  // Pass 2: Global Search for PC ID in any column
  const byGlobalId = dataset.find(r => {
    const allDataString = Object.values(r).join(' | ').toLowerCase();
    return cleanPcId && allDataString.includes(cleanPcId);
  });
  if (byGlobalId) return byGlobalId;

  // Pass 3: Fuzzy Name Match (Strict)
  if (centerName && centerName.length > 5) {
    const cleanTarget = cleanCenterName(centerName).toLowerCase().replace(/\s/g, '');
    return dataset.find(r => {
      const rowDetails = getCenterDetails(r);
      const cleanRowName = cleanCenterName(rowDetails.name).toLowerCase().replace(/\s/g, '');
      return cleanRowName && (cleanRowName.includes(cleanTarget) || cleanTarget.includes(cleanRowName));
    });
  }

  return null;
};
