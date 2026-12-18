function clampPct(val) {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, val));
}

/**
 * Builds the 7-stage End-to-End Procurement Funnel from reconciled dashboardAnalytics.
 * Stages:
 *   1. Total Registered Farmers (Paddy Reg)
 *   2. Total Slot Booked (Slots & MT) -> 'slot'
 *   3. Total Farmers Sold -> 'procurement'
 *   4. Procured (MT) -> 'procurement'
 *   5. Packed / R2T (MT) -> 'transportmapping'
 *   6. Lifted / TC-HC (MT) -> 'societytransport'
 *   7. AC Accepted (MT) -> 'pendingac'
 */
export function buildProcurementFunnel(analytics = {}, scope = 'all') {
  const safeScope = scope === 'society' || scope === 'godown' ? scope : 'all';
  const regSource = analytics?.registration?.filtered || analytics?.registration?.totals || {};
  const paddyReg = Number(regSource.paddyReg || 0);
  const totalReg = Number(regSource.totalReg || 0);
  const areaHa = Number(regSource.areaHa || 0);

  const summary = analytics?.summary || {};
  const catItem =
    safeScope === 'all'
      ? null
      : (analytics?.categoryBreakdown || []).find((c) => c.category === safeScope) || null;

  const src = safeScope === 'all' ? summary : catItem || {};

  const centersCount =
    safeScope === 'all'
      ? Number(analytics?.allCentersCount ?? analytics?.centers?.length ?? 0)
      : Number(catItem?.centers || 0);

  const totalSlots = Number(src.totalSlots || 0);
  const bookedMT = Number(src.bookedMT || 0);
  const farmersBilled = Number(src.farmersBilled || 0);
  const procuredMT = Number(src.procuredMT || 0);
  const packedR2tMT = Number(src.totalR2tMT || src.packedMT || 0);
  const unpackedMT = Number(src.unpackedMT || Math.max(0, procuredMT - packedR2tMT));
  const tcHcMT = Number(src.tcHcMT || 0);
  const pendingLiftMT = Number(src.r2tMT ?? Math.max(0, packedR2tMT - tcHcMT));
  const acceptedMT = Number(src.acceptedMT || 0);
  const pendingAcMT = Math.max(0, tcHcMT - acceptedMT);

  const mtBarBase = Math.max(bookedMT, procuredMT, packedR2tMT, tcHcMT, 1);

  const stages = [
    {
      id: 'registered',
      step: 1,
      track: 'farmer',
      kind: 'count',
      labelHi: 'कुल पंजीकृत किसान',
      labelEn: 'Total Registered Farmers',
      value: paddyReg,
      unitLabel: 'किसान',
      subLabel: `${totalReg.toLocaleString('en-IN')} Total Reg • ${areaHa.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Ha`,
      isDistrictPool: safeScope !== 'all',
      barPct: paddyReg > 0 ? 100 : 0,
      stepPct: null,
      stepPctLabel: null,
      overallPct: 100,
      gapMT: null,
      gapCount: null,
      gapLabel: null,
      targetModule: 'dashboard',
      targetTab: 'registration',
      tone: 'slate',
    },
    {
      id: 'booked',
      step: 2,
      track: 'farmer',
      kind: 'count_and_mt',
      labelHi: 'कुल स्लॉट बुक',
      labelEn: 'Total Slot Booked',
      value: totalSlots,
      qtyMT: bookedMT,
      unitLabel: 'स्लॉट',
      barPct: paddyReg > 0 ? clampPct((totalSlots / paddyReg) * 100) : totalSlots > 0 ? 100 : 0,
      stepPct: paddyReg > 0 ? (totalSlots / paddyReg) * 100 : 0,
      stepPctLabel: 'of Reg Farmers',
      overallPct: paddyReg > 0 ? (totalSlots / paddyReg) * 100 : 0,
      gapMT: null,
      gapCount: safeScope === 'all' ? Math.max(0, paddyReg - totalSlots) : null,
      gapLabel: safeScope === 'all' && paddyReg > totalSlots ? 'Unbooked Reg' : null,
      targetModule: 'slot',
      tone: 'blue',
    },
    {
      id: 'sold_farmers',
      step: 3,
      track: 'farmer',
      kind: 'count',
      labelHi: 'कुल विक्रय किसान',
      labelEn: 'Total Farmers Sold',
      value: farmersBilled,
      unitLabel: 'किसान',
      barPct: paddyReg > 0 ? clampPct((farmersBilled / paddyReg) * 100) : farmersBilled > 0 ? 100 : 0,
      stepPct: totalSlots > 0 ? (farmersBilled / totalSlots) * 100 : 0,
      stepPctLabel: 'of Booked Slots',
      overallPct: paddyReg > 0 ? (farmersBilled / paddyReg) * 100 : 0,
      gapMT: null,
      gapCount: Math.max(0, totalSlots - farmersBilled),
      gapLabel: totalSlots > farmersBilled ? 'Unbilled Slots' : null,
      targetModule: 'procurement',
      tone: 'indigo',
    },
    {
      id: 'procured',
      step: 4,
      track: 'mt',
      kind: 'mt',
      labelHi: 'कुल उपार्जन',
      labelEn: 'Procured',
      value: procuredMT,
      qtyMT: procuredMT,
      unitLabel: 'MT',
      barPct: bookedMT > 0 || procuredMT > 0 ? clampPct((procuredMT / mtBarBase) * 100) : 0,
      stepPct: bookedMT > 0 ? (procuredMT / bookedMT) * 100 : 0,
      stepPctLabel: 'of Booked MT',
      overallPct: bookedMT > 0 ? (procuredMT / bookedMT) * 100 : 0,
      gapMT: Math.max(0, bookedMT - procuredMT),
      gapCount: null,
      gapLabel: 'Booked Remaining',
      targetModule: 'procurement',
      tone: 'emerald',
    },
    {
      id: 'packed_r2t',
      step: 5,
      track: 'mt',
      kind: 'mt',
      labelHi: 'पैकिंग / R2T',
      labelEn: 'Packed / Ready to Transport',
      value: packedR2tMT,
      qtyMT: packedR2tMT,
      unitLabel: 'MT',
      barPct: packedR2tMT > 0 ? clampPct((packedR2tMT / mtBarBase) * 100) : 0,
      stepPct: procuredMT > 0 ? (packedR2tMT / procuredMT) * 100 : 0,
      stepPctLabel: 'of Procured',
      overallPct: bookedMT > 0 ? (packedR2tMT / bookedMT) * 100 : 0,
      gapMT: unpackedMT,
      gapCount: null,
      gapLabel: 'Unpacked Stock',
      targetModule: 'transportmapping',
      tone: 'teal',
    },
    {
      id: 'lifted',
      step: 6,
      track: 'mt',
      kind: 'mt',
      labelHi: 'कुल परिवहन (TC/HC)',
      labelEn: 'Lifted / Transported',
      value: tcHcMT,
      qtyMT: tcHcMT,
      unitLabel: 'MT',
      barPct: tcHcMT > 0 ? clampPct((tcHcMT / mtBarBase) * 100) : 0,
      stepPct: packedR2tMT > 0 ? (tcHcMT / packedR2tMT) * 100 : 0,
      stepPctLabel: 'of R2T',
      overallPct: procuredMT > 0 ? (tcHcMT / procuredMT) * 100 : 0,
      gapMT: pendingLiftMT,
      gapCount: null,
      gapLabel: 'Pending Lift',
      targetModule: 'societytransport',
      tone: 'cyan',
    },
    {
      id: 'ac_accepted',
      step: 7,
      track: 'mt',
      kind: 'mt',
      labelHi: 'स्वीकृत पत्रक (AC)',
      labelEn: 'AC Accepted',
      value: acceptedMT,
      qtyMT: acceptedMT,
      unitLabel: 'MT',
      barPct: acceptedMT > 0 ? clampPct((acceptedMT / mtBarBase) * 100) : 0,
      stepPct: tcHcMT > 0 ? (acceptedMT / tcHcMT) * 100 : 0,
      stepPctLabel: 'of Lifted',
      overallPct: procuredMT > 0 ? (acceptedMT / procuredMT) * 100 : 0,
      gapMT: pendingAcMT,
      gapCount: null,
      gapLabel: 'Pending AC',
      targetModule: 'pendingac',
      tone: 'violet',
    },
  ];

  return {
    scope: safeScope,
    centersCount,
    stages,
    summaryMetrics: {
      paddyReg,
      totalSlots,
      bookedMT,
      farmersBilled,
      procuredMT,
      packedR2tMT,
      tcHcMT,
      acceptedMT,
    },
  };
}
