/**
 * Pure SSRS grid resolver, parser, reconciler, and normalized JSON DB builder
 * for Society-Level Transportation & Transporter Information (KMS 2026-27).
 */

const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', sept: '09', oct: '10', nov: '11', dec: '12',
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const parseNum = (val) => {
  const num = parseFloat(String(val ?? '').replace(/,/g, '').trim());
  return Number.isFinite(num) ? round2(num) : 0;
};
const parseIntSafe = (val) => {
  const num = parseInt(String(val ?? '').replace(/,/g, '').trim(), 10);
  return Number.isFinite(num) ? num : 0;
};

/**
 * Normalizes transporter names into a deterministic lookup key.
 */
function normalizeTransporterKey(name) {
  return String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase() || 'UNKNOWN_TRANSPORTER';
}

/**
 * Parses portal transport dates (e.g. "3-Dec-2026", "12/12/2026", "2026-12-03") into ISO YYYY-MM-DD.
 */
function normalizeTransportDate(rawVal) {
  const raw = String(rawVal || '').trim();
  if (!raw) return { raw: '', iso: null };

  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return { raw, iso: raw };

  const mmmMatch = raw.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,4})[-/\s](\d{2,4})$/);
  if (mmmMatch) {
    const day = mmmMatch[1].padStart(2, '0');
    const month = MONTH_MAP[mmmMatch[2].toLowerCase()];
    const year = mmmMatch[3].length === 2 ? `20${mmmMatch[3]}` : mmmMatch[3];
    if (month) return { raw, iso: `${year}-${month}-${day}` };
  }

  const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    return { raw, iso: `${dmyMatch[3]}-${month}-${day}` };
  }

  return { raw, iso: null };
}

/**
 * Expands rowSpan/colSpan HTML cell descriptors into an aligned 2D string grid.
 */
function resolveGridFromDescriptors(rowDescriptors) {
  const grid = [];
  for (let r = 0; r < (rowDescriptors || []).length; r++) {
    if (!grid[r]) grid[r] = [];
    let c = 0;
    for (const cell of rowDescriptors[r] || []) {
      while (grid[r][c] !== undefined) c++;
      const rs = Math.max(1, parseInt(cell.rowSpan, 10) || 1);
      const cs = Math.max(1, parseInt(cell.colSpan, 10) || 1);
      const txt = String(cell.text ?? '').replace(/\s+/g, ' ').trim();
      for (let dr = 0; dr < rs; dr++) {
        if (!grid[r + dr]) grid[r + dr] = [];
        for (let dc = 0; dc < cs; dc++) {
          grid[r + dr][c + dc] = txt;
        }
      }
      c += cs;
    }
  }
  return grid;
}

function isSummaryOrHeaderRow(row) {
  if (!Array.isArray(row) || row.length < 10) return true;
  const col1 = String(row[1] || '').trim();
  const col2 = String(row[2] || '').trim();
  if (/^(योग|कुल|total|grand total)$/i.test(col1) || /^(योग|कुल|total|grand total)$/i.test(col2)) {
    return true;
  }
  if (/जहा परिवहन किया गया|परिवहनकर्ता का नाम|Godown Type|ट्रक चालान क्रमाँक/.test(row.join(' '))) {
    return true;
  }
  return false;
}

/**
 * Extracts validated challan records from a resolved 22-column SSRS grid.
 */
function parseChallanRowsFromGrid(grid, ctx) {
  const results = [];
  const seenLocal = new Set();

  (grid || []).forEach((row, rowIndex) => {
    if (isSummaryOrHeaderRow(row)) return;
    const issueNo = String(row[5] || '').trim();
    const challanNo = String(row[6] || '').trim();
    const hasChallanId = /^I\d{10,}/i.test(issueNo) || /^\d{8,}$/.test(challanNo);
    if (!hasChallanId) return;

    const recordKey = `${ctx.pcId}|${challanNo || issueNo}`;
    if (seenLocal.has(recordKey)) return;
    seenLocal.add(recordKey);

    const transporterName = String(row[2] || '').trim();
    const dateInfo = normalizeTransportDate(row[3]);

    results.push({
      recordKey,
      pcId: String(ctx.pcId),
      societyName: String(ctx.societyName || '').trim(),
      districtScope: String(row[1] || '').trim(),
      transporterKey: normalizeTransporterKey(transporterName),
      transporterName,
      transportDateRaw: dateInfo.raw,
      transportDateIso: dateInfo.iso,
      godownType: String(row[4] || '').trim(),
      issueNo,
      challanNo,
      driverName: String(row[7] || '').trim(),
      vehicleNo: String(row[8] || '').trim().toUpperCase(),
      issuedGodown: String(row[9] || '').trim(),
      commodity: String(row[10] || '').trim(),
      destination: String(row[11] || '').trim(),
      quantityQtl: parseNum(row[12]),
      bags: parseIntSafe(row[13]),
      acNoteNo: String(row[14] || '').trim(),
      acceptedQtyQtl: parseNum(row[15]),
      rejectedQtyQtl: parseNum(row[16]),
      receivedGodown: String(row[17] || '').trim(),
      weighbridgeName: String(row[18] || '').trim(),
      loadedWeight: parseNum(row[19]),
      emptyWeight: parseNum(row[20]),
      whrQty: parseNum(row[21]),
      firstSeenAt: ctx.extractedAt,
      lastSeenAt: ctx.extractedAt,
      lastRunId: ctx.runId,
      sourceRef: {
        url: ctx.sourceUrl,
        drillthroughAction: ctx.drillthroughAction,
        pageNumber: ctx.pageNumber,
        rowIndex,
      },
      rawRow: row,
    });
  });

  return results;
}

/**
 * Verifies extracted challans match parent summary TC/HC & AC quantities within 0.05 Qtl rounding tolerance.
 */
function reconcileSocietyTotals(challans, expected = {}) {
  let qty = 0;
  let bags = 0;
  let ac = 0;
  for (const ch of challans || []) {
    qty += Number(ch.quantityQtl) || 0;
    bags += Number(ch.bags) || 0;
    ac += Number(ch.acceptedQtyQtl) || 0;
  }
  const extractedQtyQtl = round2(qty);
  const extractedAcQtl = round2(ac);
  const expectedTcHcQtl = round2(expected.expectedTcHcQtl || 0);
  const qtyDiffQtl = round2(extractedQtyQtl - expectedTcHcQtl);
  const hasExpectedAc = expected.expectedAcQtl !== undefined && expected.expectedAcQtl !== null;
  const expectedAcQtl = round2(expected.expectedAcQtl || 0);
  const acDiffQtl = hasExpectedAc ? round2(extractedAcQtl - expectedAcQtl) : 0;
  return {
    challanCount: (challans || []).length,
    extractedQtyQtl,
    extractedBags: bags,
    extractedAcQtl,
    qtyDiffQtl,
    acDiffQtl,
    reconciled: Math.abs(qtyDiffQtl) <= 0.05 && (!hasExpectedAc || Math.abs(acDiffQtl) <= 0.05),
  };
}

function buildTransporterAggregates(challans) {
  const map = new Map();
  for (const ch of challans) {
    const key = ch.transporterKey || normalizeTransporterKey(ch.transporterName);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        name: ch.transporterName || key,
        challanCount: 0,
        totalQtyQtl: 0,
        totalAcQtl: 0,
        totalBags: 0,
        vehicles: new Set(),
        societies: new Set(),
        godowns: new Set(),
        firstDateIso: null,
        lastDateIso: null,
      };
      map.set(key, entry);
    }
    entry.challanCount += 1;
    entry.totalQtyQtl = round2(entry.totalQtyQtl + (ch.quantityQtl || 0));
    entry.totalAcQtl = round2(entry.totalAcQtl + (ch.acceptedQtyQtl || 0));
    entry.totalBags += ch.bags || 0;
    if (ch.vehicleNo) entry.vehicles.add(ch.vehicleNo);
    if (ch.pcId) entry.societies.add(ch.pcId);
    const gdn = ch.receivedGodown || ch.destination || ch.issuedGodown;
    if (gdn) entry.godowns.add(gdn);
    if (ch.transportDateIso) {
      if (!entry.firstDateIso || ch.transportDateIso < entry.firstDateIso) entry.firstDateIso = ch.transportDateIso;
      if (!entry.lastDateIso || ch.transportDateIso > entry.lastDateIso) entry.lastDateIso = ch.transportDateIso;
    }
  }
  return Array.from(map.values())
    .map((e) => ({
      ...e,
      vehicles: Array.from(e.vehicles).sort(),
      societies: Array.from(e.societies).sort(),
      godowns: Array.from(e.godowns).sort(),
    }))
    .sort((a, b) => b.totalQtyQtl - a.totalQtyQtl);
}

function buildDailySummary(challans) {
  const map = new Map();
  for (const ch of challans) {
    const iso = ch.transportDateIso || 'unknown';
    let entry = map.get(iso);
    if (!entry) {
      entry = {
        dateIso: iso,
        dateDisplay: ch.transportDateRaw || iso,
        challans: 0,
        qtyQtl: 0,
        acQtl: 0,
        bags: 0,
        societies: new Set(),
        vehicles: new Set(),
      };
      map.set(iso, entry);
    }
    entry.challans += 1;
    entry.qtyQtl = round2(entry.qtyQtl + (ch.quantityQtl || 0));
    entry.acQtl = round2(entry.acQtl + (ch.acceptedQtyQtl || 0));
    entry.bags += ch.bags || 0;
    if (ch.pcId) entry.societies.add(ch.pcId);
    if (ch.vehicleNo) entry.vehicles.add(ch.vehicleNo);
  }
  return Array.from(map.values())
    .map((e) => ({
      dateIso: e.dateIso,
      dateDisplay: e.dateDisplay,
      challans: e.challans,
      qtyQtl: e.qtyQtl,
      acQtl: e.acQtl,
      bags: e.bags,
      societyCount: e.societies.size,
      vehicleCount: e.vehicles.size,
    }))
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

/**
 * Merges a scrape run into the persistent society_transport_db.json store.
 * Preserves firstSeenAt on updated challans and retains prior challans if a society fails mid-run.
 */
function mergeSocietyTransportDatabase(existingDb, runInput) {
  const prev = existingDb && typeof existingDb === 'object' ? existingDb : {};
  const prevChallansByKey = new Map((prev.challans || []).map((c) => [c.recordKey, c]));
  const prevChallansByPc = new Map();
  for (const c of prev.challans || []) {
    if (!prevChallansByPc.has(c.pcId)) prevChallansByPc.set(c.pcId, []);
    prevChallansByPc.get(c.pcId).push(c);
  }

  const societies = { ...(prev.societies || {}) };
  const nextChallanMap = new Map();
  const touchedPcIds = new Set();

  let succeeded = 0;
  let failed = 0;
  const perSocietyLogs = [];

  for (const res of runInput.perSocietyResults || []) {
    const pcId = String(res.pcId);
    touchedPcIds.add(pcId);

    if (res.status === 'ok' || res.status === 'skipped_zero_qty') {
      succeeded += 1;
      for (const ch of res.challans || []) {
        const prior = prevChallansByKey.get(ch.recordKey);
        const mergedChallan = prior
          ? { ...ch, firstSeenAt: prior.firstSeenAt || ch.firstSeenAt }
          : ch;
        nextChallanMap.set(mergedChallan.recordKey, mergedChallan);
      }

      const socChallans = res.challans || [];
      const rec = reconcileSocietyTotals(socChallans, {
        expectedTcHcQtl: res.expectedTcHcQtl,
        expectedAcQtl: res.expectedAcQtl,
      });
      societies[pcId] = {
        pcId,
        name: res.societyName || societies[pcId]?.name || pcId,
        parentExpectedQtyQtl: round2(res.expectedTcHcQtl || 0),
        parentExpectedAcQtl: round2(res.expectedAcQtl || 0),
        extractedQtyQtl: rec.extractedQtyQtl,
        extractedAcQtl: rec.extractedAcQtl,
        extractedBags: rec.extractedBags,
        challanCount: rec.challanCount,
        pagesScraped: res.pagesScraped || 0,
        reconciled: rec.reconciled,
        qtyDiffQtl: rec.qtyDiffQtl,
        status: res.status,
        error: null,
        lastExtractedAt: runInput.finishedAt,
        lastRunId: runInput.runId,
      };
    } else {
      failed += 1;
      const retained = prevChallansByPc.get(pcId) || [];
      for (const ch of retained) {
        nextChallanMap.set(ch.recordKey, ch);
      }
      const prevSoc = societies[pcId] || {};
      societies[pcId] = {
        ...prevSoc,
        pcId,
        name: res.societyName || prevSoc.name || pcId,
        parentExpectedQtyQtl: round2(res.expectedTcHcQtl ?? prevSoc.parentExpectedQtyQtl ?? 0),
        parentExpectedAcQtl: round2(res.expectedAcQtl ?? prevSoc.parentExpectedAcQtl ?? 0),
        reconciled: false,
        status: retained.length > 0 ? 'stale_retained' : 'failed',
        error: res.error || 'extraction_failed',
        lastAttemptAt: runInput.finishedAt,
        lastRunId: runInput.runId,
      };
    }

    perSocietyLogs.push({
      pcId,
      societyName: res.societyName || pcId,
      status: societies[pcId].status,
      pagesScraped: res.pagesScraped || 0,
      challanCount: societies[pcId].challanCount || 0,
      expectedQtyQtl: round2(res.expectedTcHcQtl || 0),
      extractedQtyQtl: societies[pcId].extractedQtyQtl || 0,
      reconciled: Boolean(societies[pcId].reconciled),
      error: res.error || null,
    });
  }

  // Retain challans from any society not present in the current run's parent table snapshot
  for (const [pcId, list] of prevChallansByPc.entries()) {
    if (!touchedPcIds.has(pcId)) {
      for (const ch of list) nextChallanMap.set(ch.recordKey, ch);
    }
  }

  const challans = Array.from(nextChallanMap.values()).sort((a, b) => {
    const da = a.transportDateIso || '';
    const db = b.transportDateIso || '';
    if (da !== db) return db.localeCompare(da);
    return String(b.challanNo || b.issueNo).localeCompare(String(a.challanNo || a.issueNo));
  });

  const transporters = buildTransporterAggregates(challans);
  const dailySummary = buildDailySummary(challans);

  const attempted = (runInput.perSocietyResults || []).length;
  const runStatus = attempted === 0 ? 'failed' : failed === 0 ? 'ok' : succeeded > 0 ? 'partial' : 'failed';
  const prevLogs = Array.isArray(prev.extractionLogs) ? prev.extractionLogs : [];
  const nextLogs = [
    ...prevLogs,
    {
      runId: runInput.runId,
      startedAt: runInput.startedAt,
      finishedAt: runInput.finishedAt,
      status: runStatus,
      sourceUrl: runInput.sourceUrl,
      societiesAttempted: attempted,
      societiesSucceeded: succeeded,
      societiesFailed: failed,
      totalChallans: challans.length,
      perSocietyResults: perSocietyLogs,
    },
  ].slice(-30);

  const vehicles = new Set(challans.map((c) => c.vehicleNo).filter(Boolean));
  const godowns = new Set(challans.map((c) => c.receivedGodown || c.destination || c.issuedGodown).filter(Boolean));
  const societyValues = Object.values(societies);

  return {
    metadata: {
      schemaVersion: '1.0.0',
      season: 'KMS 2026-27',
      district: 'बैतूल (Betul)',
      sourceUrl: runInput.sourceUrl,
      centerType: 'समिति स्तरीय',
      reportType: 'आज तक',
      lastRunId: runInput.runId,
      lastExtractedAt: runInput.finishedAt,
      status: runStatus,
      reconciledAll:
        runStatus === 'ok' &&
        societyValues.length > 0 &&
        societyValues.every((s) => s.reconciled === true && (s.status === 'ok' || s.status === 'skipped_zero_qty')),
      counts: {
        societies: societyValues.length,
        transporters: transporters.length,
        challans: challans.length,
        dates: dailySummary.length,
        vehicles: vehicles.size,
        godowns: godowns.size,
      },
    },
    societies,
    transporters,
    challans,
    dailySummary,
    extractionLogs: nextLogs,
  };
}

module.exports = {
  normalizeTransportDate,
  normalizeTransporterKey,
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  reconcileSocietyTotals,
  mergeSocietyTransportDatabase,
};
