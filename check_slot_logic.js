const fs = require('fs');

function crossCheckLogic() {
  const filePath = 'slot_raw.json';
  if (!fs.existsSync(filePath)) {
    console.error(`Error: ${filePath} not found in the current directory.`);
    return;
  }

  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  const uniqueFarmers = new Set();
  let totalAll = 0;
  let duplicateCount = 0;

  data.forEach(centre => {
    centre.slots?.forEach(slot => {
      if (slot.farmer_id) {
        const fid = String(slot.farmer_id).trim();
        // Match the same clean ID filtering used in the app
        if (fid && fid !== 'undefined' && fid !== 'null') {
          if (!uniqueFarmers.has(fid)) {
            uniqueFarmers.add(fid);
            totalAll += parseFloat(slot.upaj_qtl) || 0;
          } else {
            duplicateCount++;
          }
        }
      }
    });
  });

  console.log('================================================');
  console.log('            CROSS-CHECK LOGIC RESULTS          ');
  console.log('================================================');
  console.log(`Unique Farmer IDs (Total Bookings): ${uniqueFarmers.size}`);
  console.log(`Sum of all upaj_qtl (Total Qty)  : ${totalAll.toFixed(2)} Qtl`);
  console.log(`Duplicate bookings excluded       : ${duplicateCount}`);
  console.log('================================================');
}

crossCheckLogic();
