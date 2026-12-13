/**
 * Pure filtering, aggregation, unit conversion, and safe CSV serialization
 * for the Society-Level Transportation & Transporter Information module.
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Unwraps society_transport_db.json stored in IndexedDB (wrapped in [db]) or direct object.
 */
export function extractTransportDb(rawData) {
  const root = Array.isArray(rawData) ? rawData[0] : rawData;
  if (!root || typeof root !== 'object') {
    return {
      metadata: null,
      societies: {},
      transporters: [],
      challans: [],
      dailySummary: [],
      extractionLogs: [],
    };
  }
  return {
    metadata: root.metadata || null,
    societies: root.societies && typeof root.societies === 'object' ? root.societies : {},
    transporters: Array.isArray(root.transporters) ? root.transporters : [],
    challans: Array.isArray(root.challans) ? root.challans : [],
    dailySummary: Array.isArray(root.dailySummary) ? root.dailySummary : [],
    extractionLogs: Array.isArray(root.extractionLogs) ? root.extractionLogs : [],
  };
}

export function formatQuantityValue(qtyQtl, unit = 'MT') {
  const val = Number(qtyQtl) || 0;
  return unit === 'MT' ? round2(val / 10) : round2(val);
}

/**
 * Resolves the primary godown label for a challan record.
 */
export function getChallanGodown(ch) {
  const received = String(ch?.receivedGodown || '').trim();
  if (received) return received;
  const dest = String(ch?.destination || '').trim();
  const issued = String(ch?.issuedGodown || '').trim();
  if (dest && !/^(MPWLC|CWC|SWC|MPSCSC)$/i.test(dest)) return dest;
  return issued || dest;
}

/**
 * Filters challan records by keyword search, society, transporter, godown, AC status, and ISO date range.
 */
export function filterChallans(challans = [], filters = {}) {
  const q = String(filters.search || '').trim().toLowerCase();
  const pcId = String(filters.pcId || '').trim();
  const transporter = String(filters.transporter || '').trim();
  const godown = String(filters.godown || '').trim();
  const acStatus = String(filters.acStatus || 'all').trim();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();

  return (challans || []).filter((ch) => {
    if (pcId && ch.pcId !== pcId) return false;
    if (transporter && ch.transporterName !== transporter) return false;
    if (godown && getChallanGodown(ch) !== godown) return false;

    const hasAc = Boolean(String(ch.acNoteNo || '').trim()) || (Number(ch.acceptedQtyQtl) || 0) > 0;
    if (acStatus === 'issued' && !hasAc) return false;
    if (acStatus === 'pending' && hasAc) return false;

    const iso = ch.transportDateIso || '';
    if (dateFrom && (!iso || iso < dateFrom)) return false;
    if (dateTo && (!iso || iso > dateTo)) return false;

    if (q) {
      const hay = [
        ch.pcId,
        ch.societyName,
        ch.transporterName,
        ch.challanNo,
        ch.issueNo,
        ch.vehicleNo,
        ch.driverName,
        ch.acNoteNo,
        ch.receivedGodown,
        ch.destination,
        ch.issuedGodown,
        ch.weighbridgeName,
        ch.transportDateRaw,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Aggregates filtered challans into KPIs and society/transporter/date/godown breakdowns.
 */
export function aggregateTransportViews(challans = [], societiesMap = {}) {
  let totalQtyQtl = 0;
  let totalAcQtl = 0;
  let totalRejectedQtl = 0;
  let pendingAcQtyQtl = 0;
  let pendingAcChallans = 0;
  let totalBags = 0;

  const vehicleSet = new Set();
  const transporterSet = new Set();
  const godownSet = new Set();
  const socAgg = new Map();
  const trAgg = new Map();
  const dateAgg = new Map();
  const gdnAgg = new Map();

  for (const ch of challans || []) {
    const qty = Number(ch.quantityQtl) || 0;
    const ac = Number(ch.acceptedQtyQtl) || 0;
    const rej = Number(ch.rejectedQtyQtl) || 0;
    const bags = Number(ch.bags) || 0;
    const hasAc = Boolean(String(ch.acNoteNo || '').trim()) || ac > 0;
    const gdn = getChallanGodown(ch) || 'अज्ञात / Unassigned';
    const trName = ch.transporterName || 'Unknown Transporter';

    totalQtyQtl += qty;
    totalAcQtl += ac;
    totalRejectedQtl += rej;
    totalBags += bags;
    if (!hasAc) {
      pendingAcQtyQtl += qty;
      pendingAcChallans += 1;
    }
    if (ch.vehicleNo) vehicleSet.add(ch.vehicleNo);
    if (trName) transporterSet.add(trName);
    if (gdn) godownSet.add(gdn);

    // Society bucket
    let sRow = socAgg.get(ch.pcId);
    if (!sRow) {
      const meta = societiesMap[ch.pcId] || {};
      sRow = {
        pcId: ch.pcId,
        societyName: ch.societyName || meta.name || ch.pcId,
        parentExpectedQtyQtl: Number(meta.parentExpectedQtyQtl) || 0,
        parentExpectedAcQtl: Number(meta.parentExpectedAcQtl) || 0,
        reconciled: meta.reconciled === true,
        status: meta.status || 'ok',
        challans: 0,
        qtyQtl: 0,
        acQtl: 0,
        pendingAcQtyQtl: 0,
        bags: 0,
        vehicles: new Set(),
        transporters: new Set(),
        godowns: new Set(),
      };
      socAgg.set(ch.pcId, sRow);
    }
    sRow.challans += 1;
    sRow.qtyQtl = round2(sRow.qtyQtl + qty);
    sRow.acQtl = round2(sRow.acQtl + ac);
    if (!hasAc) sRow.pendingAcQtyQtl = round2(sRow.pendingAcQtyQtl + qty);
    sRow.bags += bags;
    if (ch.vehicleNo) sRow.vehicles.add(ch.vehicleNo);
    sRow.transporters.add(trName);
    sRow.godowns.add(gdn);

    // Transporter bucket
    let tRow = trAgg.get(trName);
    if (!tRow) {
      tRow = {
        transporterName: trName,
        challans: 0,
        qtyQtl: 0,
        acQtl: 0,
        pendingAcQtyQtl: 0,
        bags: 0,
        vehicles: new Set(),
        societies: new Set(),
        godowns: new Set(),
      };
      trAgg.set(trName, tRow);
    }
    tRow.challans += 1;
    tRow.qtyQtl = round2(tRow.qtyQtl + qty);
    tRow.acQtl = round2(tRow.acQtl + ac);
    if (!hasAc) tRow.pendingAcQtyQtl = round2(tRow.pendingAcQtyQtl + qty);
    tRow.bags += bags;
    if (ch.vehicleNo) tRow.vehicles.add(ch.vehicleNo);
    tRow.societies.add(ch.pcId);
    tRow.godowns.add(gdn);

    // Date bucket
    const dKey = ch.transportDateIso || 'unknown';
    let dRow = dateAgg.get(dKey);
    if (!dRow) {
      dRow = {
        dateIso: dKey,
        dateDisplay: ch.transportDateRaw || dKey,
        challans: 0,
        qtyQtl: 0,
        acQtl: 0,
        pendingAcQtyQtl: 0,
        bags: 0,
        vehicles: new Set(),
        societies: new Set(),
      };
      dateAgg.set(dKey, dRow);
    }
    dRow.challans += 1;
    dRow.qtyQtl = round2(dRow.qtyQtl + qty);
    dRow.acQtl = round2(dRow.acQtl + ac);
    if (!hasAc) dRow.pendingAcQtyQtl = round2(dRow.pendingAcQtyQtl + qty);
    dRow.bags += bags;
    if (ch.vehicleNo) dRow.vehicles.add(ch.vehicleNo);
    dRow.societies.add(ch.pcId);

    // Godown bucket
    let gRow = gdnAgg.get(gdn);
    if (!gRow) {
      gRow = {
        godownName: gdn,
        challans: 0,
        qtyQtl: 0,
        acQtl: 0,
        pendingAcQtyQtl: 0,
        bags: 0,
      };
      gdnAgg.set(gdn, gRow);
    }
    gRow.challans += 1;
    gRow.qtyQtl = round2(gRow.qtyQtl + qty);
    gRow.acQtl = round2(gRow.acQtl + ac);
    if (!hasAc) gRow.pendingAcQtyQtl = round2(gRow.pendingAcQtyQtl + qty);
    gRow.bags += bags;
  }

  const totalRounded = round2(totalQtyQtl);
  const acRounded = round2(totalAcQtl);

  const bySociety = Array.from(socAgg.values())
    .map((s) => ({
      ...s,
      vehicleCount: s.vehicles.size,
      transporters: Array.from(s.transporters),
      godowns: Array.from(s.godowns),
      acPercent: s.qtyQtl > 0 ? round2((s.acQtl / s.qtyQtl) * 100) : 0,
    }))
    .sort((a, b) => b.qtyQtl - a.qtyQtl);

  const byTransporter = Array.from(trAgg.values())
    .map((t) => ({
      ...t,
      vehicleCount: t.vehicles.size,
      vehicles: Array.from(t.vehicles).sort(),
      societyCount: t.societies.size,
      godownCount: t.godowns.size,
      avgQtyPerChallanQtl: t.challans > 0 ? round2(t.qtyQtl / t.challans) : 0,
      acPercent: t.qtyQtl > 0 ? round2((t.acQtl / t.qtyQtl) * 100) : 0,
    }))
    .sort((a, b) => b.qtyQtl - a.qtyQtl);

  const byDate = Array.from(dateAgg.values())
    .map((d) => ({
      ...d,
      vehicleCount: d.vehicles.size,
      societyCount: d.societies.size,
    }))
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  const byGodown = Array.from(gdnAgg.values()).sort((a, b) => b.qtyQtl - a.qtyQtl);

  return {
    kpis: {
      totalChallans: (challans || []).length,
      totalQtyQtl: totalRounded,
      totalAcQtl: acRounded,
      totalRejectedQtl: round2(totalRejectedQtl),
      pendingAcQtyQtl: round2(pendingAcQtyQtl),
      pendingAcChallans,
      totalBags,
      acCoveragePct: totalRounded > 0 ? round2((acRounded / totalRounded) * 100) : 0,
      uniqueVehicles: vehicleSet.size,
      uniqueTransporters: transporterSet.size,
      uniqueGodowns: godownSet.size,
      activeSocieties: socAgg.size,
    },
    bySociety,
    byTransporter,
    byDate,
    byGodown,
  };
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a UTF-8 BOM CSV with formula-injection neutralization for filtered challans.
 */
export function buildTransportCsv(challans = [], unit = 'MT') {
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const headers = [
    'PC ID',
    'Society Name',
    'Transport Date (ISO)',
    'Transport Date (Portal)',
    'Transporter Name',
    'Vehicle No',
    'Driver Name',
    'Challan No',
    'Issue No',
    'Godown Type',
    'Issued Godown',
    'Received Godown',
    `Quantity (${unitLabel})`,
    'Bags',
    'AC Note No',
    `Accepted Qty (${unitLabel})`,
    `Rejected Qty (${unitLabel})`,
    'Weighbridge',
    'Portal Page',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const ch of challans || []) {
    const qty = formatQuantityValue(ch.quantityQtl, unit).toFixed(2);
    const ac = formatQuantityValue(ch.acceptedQtyQtl, unit).toFixed(2);
    const rej = formatQuantityValue(ch.rejectedQtyQtl, unit).toFixed(2);
    const row = [
      ch.pcId,
      ch.societyName,
      ch.transportDateIso || '',
      ch.transportDateRaw || '',
      ch.transporterName || '',
      ch.vehicleNo || '',
      ch.driverName || '',
      ch.challanNo || '',
      ch.issueNo || '',
      ch.godownType || '',
      ch.issuedGodown || '',
      getChallanGodown(ch),
      qty,
      ch.bags ?? 0,
      ch.acNoteNo || '',
      ac,
      rej,
      ch.weighbridgeName || '',
      ch.sourceRef?.pageNumber ?? '',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
