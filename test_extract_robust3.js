const extractQuantity = (row, keywords) => {
  for (const [key, val] of Object.entries(row)) {
    const lowerKey = String(key).toLowerCase();
    const normalizedKey = lowerKey.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const compactKey = lowerKey.replace(/\s+/g, '');
    
    for (const kw of keywords) {
      const lowerKw = kw.toLowerCase();
      const normalizedKw = lowerKw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      const compactKw = lowerKw.replace(/\s+/g, '');

      if (
        normalizedKey === normalizedKw || 
        normalizedKey.includes(normalizedKw) || 
        compactKey.includes(compactKw)
      ) {
          console.log('MATCHED KEYWORD:', kw, 'IN KEY:', key);
          let num = parseFloat(String(val || 0).replace(/[^\d.-]/g, ''));
          console.log('initial num:', num);
          if (isNaN(num) || num === 0) {
             const allNumbers = normalizedKey.match(/[\d.,]+/g);
             console.log('allNumbers:', allNumbers);
             if (allNumbers && allNumbers.length > 0) {
                const lastNumStr = allNumbers[allNumbers.length - 1];
                num = parseFloat(lastNumStr.replace(/[^\d.-]/g, ''));
                console.log('extracted num from key:', num);
             }
          }
      }
    }
  }
};

const row = {
  'Date :- Total Till Now - Proc. Quatity - $428.00': '',
  'Date :- Total Till Now - R2T Quatity - $363.00': '',
  'Date :- Total Till Now - TC/HC Quantity - $0.00': ''
};

extractQuantity(row, ['proc. quatity']);
extractQuantity(row, ['r2t']);
extractQuantity(row, ['tc/hc']);
