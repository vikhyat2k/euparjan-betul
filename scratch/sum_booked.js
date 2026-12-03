
import fs from 'fs';

const rawData = JSON.parse(fs.readFileSync('slot_raw.json', 'utf8'));
const center = rawData.find(c => String(c.pc_id).replace(/\D/g, '') === '56404064');

if (center) {
    const totalQtl = center.slots.reduce((sum, s) => sum + (parseFloat(s.upaj_qtl) || 0), 0);
    console.log(`Center: ${center.center_name}`);
    console.log(`Total Booked Qtl: ${totalQtl}`);
    console.log(`Total Booked MT: ${totalQtl / 10}`);
} else {
    console.log("Center 56404064 not found.");
}
