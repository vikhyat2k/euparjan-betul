export const extractQuantity = (row, keywords) => {
  const exclude = ['count', 'no.', 'date', 'sr.', 'serial', 'id', 'मोबाइल', 'farmers', 'किसान', 'truck', 'ट्रक'];
  const candidates = [];

  for (const [key, val] of Object.entries(row)) {
    const lowerKey = String(key).toLowerCase();
    
    // Normalize key by replacing multiple spaces/newlines with a single space
    const normalizedKey = lowerKey.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const compactKey = normalizedKey.replace(/\s+/g, '');

    if (exclude.some(ex => normalizedKey.includes(ex) || compactKey.includes(ex.replace(/\s+/g, '')))) continue;

    for (const kw of keywords) {
      const lowerKw = kw.toLowerCase();
      const normalizedKw = lowerKw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      const compactKw = normalizedKw.replace(/\s+/g, '');

      if (normalizedKey === normalizedKw || normalizedKey.includes(normalizedKw) || compactKey.includes(compactKw)) {
        const num = parseFloat(String(val || 0).replace(/[^\d.-]/g, ''));
        if (!isNaN(num)) {
          let score = 0;
          if (compactKey === compactKw) score += 10;
          if (normalizedKey.includes('quantity') || normalizedKey.includes('qty') || normalizedKey.includes('मात्रा')) score += 5;
          candidates.push({ val: num, score, key });
        }
        break;
      }
    }
  }

  if (candidates.length === 0) return 0;
  // Heuristic: Highest score first, then highest value as tie-breaker (Weight > Count)
  candidates.sort((a, b) => b.score - a.score || b.val - a.val);
  console.log("CANDIDATES:", candidates);
  return candidates[0].val;
};

const row = {
  'Despatched Quantity - No.of Trucks Despached - (8)': '13',
  'Despatched Quantity - No.of Bags - (9)': '10884',
  'Despatched Quantity - Quantity - (10)': '5442'
};

const transported = extractQuantity(row, ['total transported', 'despatched quantity', 'despatch quantity', 'tc/hc quantity', 'कुल परिवहन', 'परिवहन', 'transported']);
console.log({ transported });
