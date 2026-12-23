/**
 * Dynamic Mapping of PC IDs to Center Categories — KMS 2026-27 (Betul)
 * Categories: 'godown', 'society', 'mandi'
 */

export const CENTER_CATEGORIES = {
  // --- GODOWN LEVEL CENTERS (गोदाम स्तरीय) ---
  "59431057": { name: "आदिम जाति सेवा सहकारी समिति मर्या० घोडाडोंगरी", category: "godown", godown: "मंगलम वेयरहाउस घोडाडोंगरी" },
  "59431058": { name: "सेवा सहकारी समिति मर्या० रानीपुर", category: "godown", godown: "गायत्री वेयरहाउस, रानीपुर" },
  "59431062": { name: "आदिम जाति सेवा सहकारी समिति मर्या० पाढर", category: "godown", godown: "श्री दादाजी वेयरहाउस पाढर" },
  "59431063": { name: "सतपुरा विपणन सेवा सहकारी समिति मर्या घोडाडोंगरी", category: "godown", godown: "बालाजी वेयरहाउस सुखाढाना" },
  "59431065": { name: "पापुलर विपणन सहकारी समिति मर्या० बैतूल", category: "godown", godown: "शिवसरोजनी वेयरहाउस बैतूल बाजार" },
  "59431066": { name: "पापुलर विपणन सहकारी समिति मर्या० बैतूल", category: "godown", godown: "पटेल वेयरहाउस, आठवा मील जामठी" },
  "59431067": { name: "आदिम जाति सेवा सहकारी समिति मर्या० खण्डारा", category: "godown", godown: "एमपी डब्ल्यूएलसी गोदाम परिसर बैतूल" },
  "59431068": { name: "आदिम जाति सेवा सहकारी समिति मर्या० खण्डारा", category: "godown", godown: "जी आर वेयरहाउस बाजपुर" },
  "59431069": { name: "प्राथमिक कृषि सेवा सहकारी समिति मर्या० मुलताई", category: "godown", godown: "म प्र वेयरहाउसिंग एण्ड लाजिस्टिक्स गोदाम, मुलताई" },
  "59431070": { name: "आदिम जाति सेवा सहकारी समिति मर्या० भीमपुर", category: "godown", godown: "बालाजी वेयरहाउस यूनिट टू भीमपुर" },
  "59431071": { name: "प्राथमिक सहकारी समिति सोहागपुर", category: "godown", godown: "श्रीराम वेयरहाउस सोहागपुर" },
  "59431072": { name: "प्राथमिक सहकारी समिति जामठी", category: "godown", godown: "विनायकम वेयरहाउस आठवामील जामठी" },
  "59431074": { name: "आदिम जाति सेवा सहकारी समिति मर्या० भौरा", category: "godown", godown: "किलेदार वेयरहाउस कुण्डी" },
  "59431075": { name: "आदिम जाति सेवा सहकारी समिति मर्या० शाहपुर", category: "godown", godown: "समिति गोदाम शाहपुर" },
  "59431077": { name: "जय भीम स्व सहायता समूह, रानीपुर (तिरुपति वेयरहाउस जुवाडी)", category: "godown", godown: "तिरुपति वेयरहाउस जुवाडी" },

  // --- SOCIETY LEVEL CENTERS (समिति स्तरीय — KMS 2026-27 मेपिंग प्लान प्रथम चक्र) ---
  "59431056": {
    name: "सतपुरा विपणन सेवा सहकारी समिति मर्या घोडाडोंगरी (केंद्र क्र.1, शेखर चौक डेहरी आमढाना)",
    category: "society",
    mappedGodowns: [
      { godownId: "2331004010030", name: "ओम सतीश वेयरहाउस सिलपटी शाहपुर", distanceKm: 30, weighbridge: "ओम सतीश धर्मकांटा" },
      { godownId: "2331001004", name: "स्वनिर्मित गोदाम बैतूल", distanceKm: 67, weighbridge: "स्वनिर्मित धर्मकांटा" },
      { godownId: "23310010240", name: "विनायकम वे०हा० साकादेही", distanceKm: 56, weighbridge: "पटेल धर्मकांटा" },
    ],
  },
  "59431059": {
    name: "आदिम जाति सेवा सहकारी समिति मर्या० सारणी (केंद्र क्र.1, समिति परिसर सारनी)",
    category: "society",
    mappedGodowns: [
      { godownId: "2331004010032", name: "बालाजी एग्रो वे०हा० रातामाटी घोडाडोंगरी", distanceKm: 26, weighbridge: "बालाजी धर्मकांटा" },
      { godownId: "2331004010024", name: "श्री दादाजी साई वेयरहाउस पाढर 17", distanceKm: 45, weighbridge: "दादाजी धर्मकांटा" },
      { godownId: "233100103065", name: "मयंक वे०हा० आठनेर रोड बडोरा बैतूल", distanceKm: 54, weighbridge: "मयंक धर्मकांटा" },
    ],
  },
  "59431060": {
    name: "सेवा सहकारी समिति चोपना (केंद्र क्र.1, फुटबाल ग्राउण्ड चोपना)",
    category: "society",
    mappedGodowns: [
      { godownId: "233100401006", name: "पूर्वी वे०हा० शाहपुर", distanceKm: 24, weighbridge: "आरुषि धर्मकांटा" },
      { godownId: "233100401001", name: "गुप्ता लाजिस्टिक्स सिलपटी शाहपुर", distanceKm: 14, weighbridge: "गुप्ता धर्मकांटा" },
      { godownId: "2331004010024", name: "श्री दादाजी साई वेयरहाउस पाढर 17", distanceKm: 38, weighbridge: "दादाजी धर्मकांटा" },
    ],
  },
  "59431061": {
    name: "सेवा सहकारी समिति चोपना (केंद्र क्र.3, परिसर साई वे०हा० पूंजी)",
    category: "society",
    godown: "सांई वेयरहाउस पूंजी",
    mappedGodowns: [
      { godownId: "233100401001", name: "गुप्ता लाजिस्टिक्स सिलपटी शाहपुर", distanceKm: 13, weighbridge: "गुप्ता धर्मकांटा" },
      { godownId: "2331004010030", name: "ओम सतीश वेयरहाउस सिलपटी शाहपुर", distanceKm: 13, weighbridge: "ओम सतीश धर्मकांटा" },
      { godownId: "2331004010024", name: "श्री दादाजी साई वेयरहाउस पाढर 17", distanceKm: 48, weighbridge: "दादाजी धर्मकांटा" },
    ],
  },
  "59431076": {
    name: "सेवा सहकारी समिति चोपना (केंद्र क्र.3, ग्राम पंचायत परिसर नूतनडंगा)",
    category: "society",
    mappedGodowns: [
      { godownId: "233100401001", name: "गुप्ता लाजिस्टिक्स सिलपटी शाहपुर", distanceKm: 33, weighbridge: "गुप्ता धर्मकांटा" },
      { godownId: "2331004010030", name: "ओम सतीश वेयरहाउस सिलपटी शाहपुर", distanceKm: 33, weighbridge: "ओम सतीश धर्मकांटा" },
      { godownId: "2331004010024", name: "श्री दादाजी साई वेयरहाउस पाढर 17", distanceKm: 48, weighbridge: "दादाजी धर्मकांटा" },
    ],
  },
};

/**
 * Utility to get category by PC ID
 */
export const getCenterCategory = (pcId) => {
  const cleanId = String(pcId || "").trim();
  const found = CENTER_CATEGORIES[cleanId];
  if (found) return found.category;

  return "society";
};
