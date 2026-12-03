const getCenterDetails = (row) => {
  const keys = Object.keys(row);
  const codeKey = keys.find(k => k.toLowerCase().includes('centre code'));
  
  const nameKey = keys.find(k => {
    const lk = k.toLowerCase().replace(/\s+/g, '');
    return lk.includes('centrename') || lk.includes('centername') || lk.includes('समितिकानाम') || 
           lk.includes('केंद्रकानाम') || lk.includes('उपार्जनकेंद्रनाम') || lk.includes('उपार्जनकेंद्र') ||
           lk.includes('pcname') || lk.includes('societynam') || 
           (lk.includes('district') && !lk.includes('districtname'));
  });

  const fallbackNameKey = !nameKey ? keys.find(k => k.toLowerCase().replace(/\s+/g, '').includes('districtname')) : null;
  const finalNameKey = nameKey || fallbackNameKey;
  
  const code = codeKey ? String(row[codeKey]).trim() : '';
  let name = finalNameKey ? String(row[finalNameKey]).trim() : '';

  if (!name && finalNameKey) {
    const match = finalNameKey.match(/district\s*-\s*(.+)/i);
    if (match) {
      name = match[1].trim();
    } else {
      name = finalNameKey.split('-').pop().trim();
    }
  }

  return { code, name };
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
          
          if (isNaN(num) || num === 0) {
             const allNumbers = normalizedKey.match(/[\d.,]+/g);
             if (allNumbers && allNumbers.length > 0) {
                const lastNumStr = allNumbers[allNumbers.length - 1];
                num = parseFloat(lastNumStr.replace(/[^\d.-]/g, ''));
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

const processRows = (rawArray) => {
  if (!rawArray) return [];
  return rawArray.map(r => {
    const { code, name } = getCenterDetails(r);
    const procured = extractQuantity(r, ['procured', 'purchase', 'कुल खरीदी', 'खरीदी', 'कुल उपार्जन मात्रा /procured qty', 'proc. quatity', 'proc.']);
    const ready = extractQuantity(r, ['ready', 'r2t', 'ready for transport']);
    const transported = extractQuantity(r, ['tc/hc', 'transported', 'despatched', 'dispatched', 'dispatched qty/ कुल परिवाहन मात्रा', 'कुल परिवाहन मात्रा']);
    return { name, procured, ready, transported };
  });
};

const societyData = [
  {
    "उपार्जन स्थल का प्रकार :- समिति स्तरीय - District Name - बैतूल": "",
    "उपार्जन स्थल का प्रकार :- समिति स्तरीय - District - आदिम जाति सेवा सहकारी समिति मर्या० झल्लार,झल्लार,[56431092]-आदिम जाति सेवा सहकारी समिति मर्या० झल्लार-झल्लार-(2331042) केंद्र क्र.1  ,मनरेगा प्लेटफार्म पेटोल पम्प के सामने झल्लार, 56431092": "प्रगति आजीविका स्व सहायता समूह पाढ़र,पाढ़र,[56431127]-प्रगति आजीविका स्व सहायता समूह पाढ़र-पाढ़र-(1031029) केंद्र क्र.1  ,ग्राम पंचायत परिसर केसिया, 56431127",
    "Date :- Total Till Now - Proc. Quatity - $428.00": "$1994.50",
    "Date :- Total Till Now - R2T Quatity - $363.00": "$1939.50",
    "Date :- Total Till Now - TC/HC Quantity - $0.00": "$1657.50"
  }
];

console.log(processRows(societyData));
