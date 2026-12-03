import { extractQuantity } from './src/utils/dataExtraction.js';

const row = {
  'Centre Code': '56431070',
  'Centre Name': 'प्राथमिक सहकारी समिति धनोरा',
  'Qty Purchased': '54.70',
  'Ready To Trans. qty': '10.5',
  'Despatched Quantity - Quantity': '5.0',
  'Despatched - Reject': '0'
};

const procured = extractQuantity(row, ['procured quantity', 'proc. quatity', 'कुल खरीदी', 'खरीदी', 'purchase']);
const ready = extractQuantity(row, ['ready to transport', 'ready to trans. qty', 'r2t quatity', 'तैयार मात्रा', 'ready qty']);
const transported = extractQuantity(row, ['total transported', 'despatched quantity', 'despatch quantity', 'tc/hc quantity', 'कुल परिवहन', 'परिवहन', 'transported']);

console.log({ procured, ready, transported });
