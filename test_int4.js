const row = {
    'उपार्जन स्थल का प्रकार :- समिति स्तरीय - District Name - बैतूल': '',
    'उपार्जन स्थल का प्रकार :- समिति स्तरीय - District - आदिम जाति...': 'प्रगति...',
    'Date :- Total Till Now - Proc. Quatity - $428.00': '$1994.50',
    'Date :- Total Till Now - R2T Quatity - $363.00': '$1939.50',
    'Date :- Total Till Now - TC/HC Quantity - $0.00': '$1657.50'
};

const extractQuantity = (row, keywords) => {
  let candidates = [];
  for (const [key, val] of Object.entries(row)) {
    const lowerKey = String(key).toLowerCase();
    const normalizedKey = lowerKey.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const compactKey = lowerKey.replace(/\s+/g, '');
    const strippedKey = normalizedKey.replace(/[^\w\s\u0900-\u097F]/g, '');
    const compactStrippedKey = strippedKey.replace(/\s+/g, '');

    for (const kw of keywords) {
      const lowerKw = kw.toLowerCase();
      const normalizedKw = lowerKw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      const compactKw = lowerKw.replace(/\s+/g, '');

      if (
        normalizedKey === normalizedKw || 
        normalizedKey.includes(normalizedKw) || 
        compactKey.includes(compactKw) ||
        strippedKey.includes(normalizedKw) ||
        compactStrippedKey.includes(compactKw)
      ) {
          let num = parseFloat(String(val || 0).replace(/[^\d.-]/g, ''));
          console.log('Matched kw:', kw, 'key:', key, 'val:', val, 'initial num:', num);
          if (isNaN(num) || num === 0) {
             const allNumbers = normalizedKey.match(/[\d.,]+/g);
             if (allNumbers && allNumbers.length > 0) {
                const lastNumStr = allNumbers[allNumbers.length - 1];
                num = parseFloat(lastNumStr.replace(/[^\d.-]/g, ''));
                console.log('Fallback num:', num);
             }
          }

          if (!isNaN(num)) {
            let score = 0;
            if (compactKey === compactKw || compactStrippedKey === compactKw) score += 20; 
            if (normalizedKey.includes('quantity') || normalizedKey.includes('qty') || normalizedKey.includes('मात्रा')) score += 5;
            
            candidates.push({ val: num, score });
          }
        break;
      }
    }
  }

  if (candidates.length === 0) return 0;
  candidates.sort((a, b) => b.score - a.score || b.val - a.val);
  return candidates[0].val;
};

console.log(extractQuantity(row, ['procured', 'purchase', 'कुल खरीदी', 'खरीदी', 'कुल उपार्जन मात्रा /procured qty', 'proc. quatity', 'proc.']));
