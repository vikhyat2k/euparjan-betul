const exclude = ['count', 'no.', 'date', 'sr.', 'serial', 'id', 'मोबाइल', 'farmers', 'किसान', 'truck', 'ट्रक', 'bags', 'bag', 'bale', 'बोरिया', 'बोरी', 'accept'];

const key = "Despatched Quantity - No.of Bags - (9)";
const lowerKey = String(key).toLowerCase();
const normalizedKey = lowerKey.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const compactKey = normalizedKey.replace(/\s+/g, '');

const isExcluded = exclude.some(ex => normalizedKey.includes(ex) || compactKey.includes(ex.replace(/\s+/g, '')));
console.log("Is excluded?", isExcluded);
