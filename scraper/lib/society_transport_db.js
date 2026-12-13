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

function getCanonicalGodown(ch) {
  return String(ch?.receivedGodown || ch?.issuedGodown || ch?.destination || '').trim();
}

function parseIssueTimeSeconds(issueNo) {
  const s = String(issueNo || '').trim();
  if (s.length < 9) return null;
  const tail = s.slice(-9);
  if (!/^\d{9}$/.test(tail)) return null;
  const hh = parseInt(tail.slice(0, 2), 10);
  const mm = parseInt(tail.slice(2, 4), 10);
  const ss = parseInt(tail.slice(4, 6), 10);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return hh * 3600 + mm * 60 + ss;
}

function classifyTruckCapacity(peakQtyQtl) {
  const mt = (Number(peakQtyQtl) || 0) / 10;
  if (mt >= 30) return '30+ MT (Heavy)';
  if (mt >= 27) return '27–29.9 MT (Standard+)';
  if (mt >= 26) return '26–26.9 MT (Medium)';
  return '<26 MT (Light / 24 MT)';
}

function buildTruckMaster(prevMaster = {}, challans = [], runId = '', finishedAt = '') {
  const byVehDate = new Map();
  for (const ch of challans) {
    const veh = String(ch.vehicleNo || '').trim().toUpperCase();
    if (!veh) continue;
    if (!byVehDate.has(veh)) byVehDate.set(veh, new Map());
    const dateMap = byVehDate.get(veh);
    const dKey = ch.transportDateIso || 'unknown';
    if (!dateMap.has(dKey)) dateMap.set(dKey, []);
    dateMap.get(dKey).push(ch);
  }

  const nextMaster = {};
  const newTruckVehicles = [];

  for (const [vehicleNo, dateMap] of byVehDate.entries()) {
    const prior = prevMaster && typeof prevMaster === 'object' ? prevMaster[vehicleNo] : null;
    const isNew = !prior;
    if (isNew) newTruckVehicles.push(vehicleNo);

    const tripLoads = [];
    let maxChallanQtyQtl = Number(prior?.maxChallanQtyQtl) || 0;
    let maxChallanBags = Number(prior?.maxChallanBags) || 0;
    let maxTripQtyQtl = Number(prior?.maxTripQtyQtl) || 0;
    let maxTripBags = Number(prior?.maxTripBags) || 0;
    let totalQtyQtl = 0;
    let totalAcQtl = 0;
    let totalBags = 0;
    let challanCount = 0;
    const transporters = new Set();
    const societies = new Set();
    const godowns = new Set();
    let firstSeenAt = prior?.firstSeenAt || '';
    let lastSeenAt = prior?.lastSeenAt || '';

    for (const dayList of dateMap.values()) {
      const sorted = [...dayList].sort((a, b) => {
        const ta = parseIssueTimeSeconds(a.issueNo);
        const tb = parseIssueTimeSeconds(b.issueNo);
        if (ta !== null && tb !== null && ta !== tb) return ta - tb;
        return String(a.challanNo || a.issueNo || '').localeCompare(String(b.challanNo || b.issueNo || ''));
      });

      let curTrip = null;
      for (const ch of sorted) {
        challanCount += 1;
        const qty = Number(ch.quantityQtl) || 0;
        const ac = Number(ch.acceptedQtyQtl) || 0;
        const bags = Number(ch.bags) || 0;
        const gdn = getCanonicalGodown(ch);
        const gdnKey = gdn.toLowerCase();
        const t = parseIssueTimeSeconds(ch.issueNo);

        totalQtyQtl = round2(totalQtyQtl + qty);
        totalAcQtl = round2(totalAcQtl + ac);
        totalBags += bags;
        if (qty > maxChallanQtyQtl) maxChallanQtyQtl = qty;
        if (bags > maxChallanBags) maxChallanBags = bags;
        if (ch.transporterName) transporters.add(ch.transporterName);
        if (ch.pcId) societies.add(ch.pcId);
        if (gdn) godowns.add(gdn);
        if (ch.firstSeenAt && (!firstSeenAt || ch.firstSeenAt < firstSeenAt)) firstSeenAt = ch.firstSeenAt;
        if (ch.lastSeenAt && (!lastSeenAt || ch.lastSeenAt > lastSeenAt)) lastSeenAt = ch.lastSeenAt;

        const canMerge =
          curTrip &&
          curTrip.pcId === ch.pcId &&
          curTrip.gdnKey === gdnKey &&
          (curTrip.endSec === null || t === null || Math.abs(t - curTrip.endSec) <= 7200) &&
          curTrip.qty + qty <= 350 &&
          curTrip.bags + bags <= 875;

        if (canMerge) {
          curTrip.qty = round2(curTrip.qty + qty);
          curTrip.bags += bags;
          if (t !== null) curTrip.endSec = t;
        } else {
          curTrip = { pcId: ch.pcId, gdnKey, endSec: t, qty, bags };
          tripLoads.push(curTrip);
        }
      }
    }

    for (const tr of tripLoads) {
      if (tr.qty > maxTripQtyQtl) maxTripQtyQtl = tr.qty;
      if (tr.bags > maxTripBags) maxTripBags = tr.bags;
    }

    const peakQtyQtl = Math.max(maxTripQtyQtl, maxChallanQtyQtl);
    const firstSeenRunId = prior?.firstSeenRunId || runId;
    const isNewInLastRun = isNew || (Boolean(runId) && firstSeenRunId === runId);

    nextMaster[vehicleNo] = {
      vehicleNo,
      transporterKey: normalizeTransporterKey([...transporters][0] || prior?.transporterName || ''),
      transporterName: [...transporters][0] || prior?.transporterName || '',
      transporters: Array.from(transporters),
      maxChallanQtyQtl: round2(maxChallanQtyQtl),
      maxChallanBags,
      maxTripQtyQtl: round2(maxTripQtyQtl),
      maxTripBags,
      avgTripQtyQtl: tripLoads.length > 0 ? round2(totalQtyQtl / tripLoads.length) : 0,
      capacityClass: classifyTruckCapacity(peakQtyQtl),
      challanCount,
      tripCount: tripLoads.length,
      daysActive: dateMap.size,
      totalQtyQtl,
      totalAcQtl,
      totalBags,
      societies: Array.from(societies).sort(),
      godowns: Array.from(godowns).sort(),
      firstSeenAt: firstSeenAt || finishedAt,
      firstSeenRunId,
      lastSeenAt: lastSeenAt || finishedAt,
      lastRunId: runId || prior?.lastRunId || '',
      isNewInLastRun,
    };
  }

  // Retain previously recorded trucks even if absent from a partial slice
  for (const [veh, prevEntry] of Object.entries(prevMaster || {})) {
    if (!nextMaster[veh]) {
      nextMaster[veh] = { ...prevEntry, isNewInLastRun: false };
    }
  }

  newTruckVehicles.sort();
  return { truckMaster: nextMaster, newTruckVehicles };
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
    const gdn = getCanonicalGodown(ch);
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
  const { truckMaster, newTruckVehicles } = buildTruckMaster(
    prev.truckMaster || {},
    challans,
    runInput.runId,
    runInput.finishedAt
  );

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
      newTrucksCount: newTruckVehicles.length,
      newTruckVehicles,
      perSocietyResults: perSocietyLogs,
    },
  ].slice(-30);

  const vehicles = new Set(Object.keys(truckMaster));
  const godowns = new Set(challans.map((c) => getCanonicalGodown(c)).filter(Boolean));
  const societyValues = Object.values(societies);

  return {
    metadata: {
      schemaVersion: '1.1.0',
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
      newTrucksInLastRun: newTruckVehicles.length,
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
    truckMaster,
    challans,
    dailySummary,
    extractionLogs: nextLogs,
  };
}

module.exports = {
  normalizeTransportDate,
  normalizeTransporterKey,
  getCanonicalGodown,
  resolveGridFromDescriptors,
  parseChallanRowsFromGrid,
  reconcileSocietyTotals,
  buildTruckMaster,
  mergeSocietyTransportDatabase,
};
