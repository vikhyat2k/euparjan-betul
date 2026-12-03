const fs = require('fs');
const path = require('path');

const slotData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const procData = JSON.parse(fs.readFileSync('procurement_live.json', 'utf8'));
const pndData = JSON.parse(fs.readFileSync('pnd_live.json', 'utf8'));

// Filter procurement data to start from first data row
const firstProcIdx = procData.findIndex(r => r[0] === 1);
const cleanProc = firstProcIdx !== -1 ? procData.slice(firstProcIdx) : procData;

// Filter PND data
const cleanPnd = pndData.slice(7);

const script = `
(async () => {
  const slotData = ${JSON.stringify(slotData)};
  const procData = ${JSON.stringify(cleanProc)};
  const pndData = ${JSON.stringify(cleanPnd)};
  
  if (window.euparjanIngest) {
    await window.euparjanIngest('slot_report', slotData, { filename: 'slot_raw.json' });
    await window.euparjanIngest('procurement_to_date', procData, { filename: 'procurement_live.json' });
    await window.euparjanIngest('slot_pnd', pndData, { filename: 'pnd_live.json' });
    console.log('Ingestion complete');
    window.location.reload();
  } else {
    console.error('window.euparjanIngest not found. Are you in DEV mode?');
  }
})();
`;

fs.writeFileSync('scratch/ingest_script.js', script);
console.log('Script generated at scratch/ingest_script.js');
