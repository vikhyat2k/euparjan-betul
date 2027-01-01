/**
 * Pure filtering, aggregation, unit conversion, and safe CSV serialization
 * for the Society-Level Transportation & Transporter Information module.
 */

import { resolveCenterCategoryAtDate } from './centerCategoryRegistry.js';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const DEFAULT_TRIP_RULES = {
  smallLoadQtl: 200, // 20 MT
  benchmarkQtl: 240, // 24 MT
  benchmarkBags: 600,
  maxTripQtl: 350, // 35 MT
  maxTripBags: 875,
  maxGapMinutes: 120,
  requireBothSmall: false, // false => allows mixed splits e.g. 22.44 MT + 4.00 MT <= 35 MT
  useTruckMasterCap: true,
};

/**
 * Normalizes a truck registration string (removes whitespace, uppercases) for matching.
 */
export function normalizeVehicleNo(vehicleNo) {
  return String(vehicleNo || '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/**
 * Extracts generation seconds-since-midnight from MP E-Uparjan issueNo (tail HHMMSSmmm).
 */
export function parseIssueTimeSeconds(issueNo) {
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

function clusterDayChallans(dayChallans = [], rulesInput = {}, truckMaster = {}) {
  const rules = { ...DEFAULT_TRIP_RULES, ...rulesInput };
  const maxGapMinutes = Number(rules.maxGapMinutes) || 120;
  const maxGapSeconds = maxGapMinutes * 60;
  const benchmarkQtl = Number(rules.benchmarkQtl) || 240;
  const maxTripQtl = Number(rules.maxTripQtl) || 350;
  const maxTripBags = Number(rules.maxTripBags) || 875;
  const smallLoadQtl = Number(rules.smallLoadQtl) || 200;

  const normalizedMaster = {};
  if (truckMaster && typeof truckMaster === 'object') {
    for (const [k, v] of Object.entries(truckMaster)) {
      const nk = normalizeVehicleNo(k);
      if (nk) normalizedMaster[nk] = v;
    }
  }

  const byVehicle = new Map();
  const untaggedBySoc = new Map();
  const clusters = [];

  for (const ch of dayChallans) {
    const veh = normalizeVehicleNo(ch.vehicleNo);
    if (!veh) {
      const pc = String(ch.pcId || '');
      if (!untaggedBySoc.has(pc)) untaggedBySoc.set(pc, []);
      untaggedBySoc.get(pc).push(ch);
      continue;
    }
    if (!byVehicle.has(veh)) byVehicle.set(veh, []);
    byVehicle.get(veh).push(ch);
  }

  // Fallback clustering for missing-vehicle challans on the same society & godown
  for (const list of untaggedBySoc.values()) {
    const sorted = [...list].sort((a, b) => {
      const na = parseInt(a.challanNo || '0', 10);
      const nb = parseInt(b.challanNo || '0', 10);
      if (na && nb && na !== nb) return na - nb;
      const ta = parseIssueTimeSeconds(a.issueNo);
      const tb = parseIssueTimeSeconds(b.issueNo);
      if (ta !== null && tb !== null && ta !== tb) return ta - tb;
      return String(a.challanNo || a.issueNo || '').localeCompare(String(b.challanNo || b.issueNo || ''));
    });

    let cur = null;
    for (const ch of sorted) {
      const qty = Number(ch.quantityQtl) || 0;
      const bags = Number(ch.bags) || 0;
      const gdnRaw = getClusterGodown(ch);
      const gdnKey = gdnRaw.toLowerCase();
      const timeSec = parseIssueTimeSeconds(ch.issueNo);
      const numCurLast = cur ? parseInt(cur.challans[cur.challans.length - 1].challanNo || '0', 10) : 0;
      const numNext = parseInt(ch.challanNo || '0', 10);
      const isConsecutive = Boolean(numCurLast && numNext && numNext - numCurLast === 1);

      const canMergeUntagged = Boolean(
        cur &&
          isConsecutive &&
          cur.gdnKey === gdnKey &&
          (cur.endSec === null || timeSec === null || Math.abs(timeSec - cur.endSec) <= maxGapSeconds) &&
          cur.totalQtyQtl + qty <= maxTripQtl &&
          cur.totalBags + bags <= maxTripBags
      );

      if (canMergeUntagged) {
        cur.challans.push(ch);
        cur.totalQtyQtl = round2(cur.totalQtyQtl + qty);
        cur.totalBags += bags;
        if (timeSec !== null) {
          cur.startSec = cur.startSec === null ? timeSec : Math.min(cur.startSec, timeSec);
          cur.endSec = cur.endSec === null ? timeSec : Math.max(cur.endSec, timeSec);
        }
      } else {
        cur = {
          vehicleNo: '',
          pcId: ch.pcId,
          societyName: ch.societyName,
          dateIso: ch.transportDateIso || 'unknown',
          dateDisplay: ch.transportDateRaw || ch.transportDateIso || 'unknown',
          godown: gdnRaw,
          gdnKey,
          challans: [ch],
          totalQtyQtl: round2(qty),
          totalBags: bags,
          startSec: timeSec,
          endSec: timeSec,
        };
        clusters.push(cur);
      }
    }
  }

  for (const [vehicleNo, list] of byVehicle.entries()) {
    const sorted = [...list].sort((a, b) => {
      const ta = parseIssueTimeSeconds(a.issueNo);
      const tb = parseIssueTimeSeconds(b.issueNo);
      if (ta !== null && tb !== null && ta !== tb) return ta - tb;
      return String(a.challanNo || a.issueNo || '').localeCompare(String(b.challanNo || b.issueNo || ''));
    });

    const tm = rules.useTruckMasterCap !== false ? normalizedMaster[vehicleNo] : null;
    const truckPeak = Math.max(Number(tm?.maxChallanQtyQtl) || 0, Number(tm?.maxTripQtyQtl) || 0);
    const effectiveMaxQtl =
      truckPeak > 0 ? Math.min(maxTripQtl, Math.max(benchmarkQtl, round2(truckPeak * 1.1))) : maxTripQtl;
    const effectiveMaxBags =
      truckPeak > 0 ? Math.min(maxTripBags, Math.round((effectiveMaxQtl / 10) * 25)) : maxTripBags;

    let cur = null;
    for (const ch of sorted) {
      const qty = Number(ch.quantityQtl) || 0;
      const bags = Number(ch.bags) || 0;
      const gdnRaw = getClusterGodown(ch);
      const gdn = gdnRaw.toLowerCase();
      const timeSec = parseIssueTimeSeconds(ch.issueNo);

      const canMergeWithCurrent = (() => {
        if (!cur) return false;
        if (cur.pcId !== ch.pcId || cur.gdnKey !== gdn) return false;
        if (cur.endSec !== null && timeSec !== null && Math.abs(timeSec - cur.endSec) > maxGapSeconds) {
          return false;
        }
        if (cur.totalQtyQtl + qty > effectiveMaxQtl || cur.totalBags + bags > effectiveMaxBags) {
          return false;
        }
        if (rules.requireBothSmall) {
          const prevAllSmall = cur.challans.every((item) => (Number(item.quantityQtl) || 0) < smallLoadQtl);
          if (!prevAllSmall || qty >= smallLoadQtl) return false;
        }
        return true;
      })();

      if (canMergeWithCurrent) {
        cur.challans.push(ch);
        cur.totalQtyQtl = round2(cur.totalQtyQtl + qty);
        cur.totalBags += bags;
        if (timeSec !== null) {
          cur.startSec = cur.startSec === null ? timeSec : Math.min(cur.startSec, timeSec);
          cur.endSec = cur.endSec === null ? timeSec : Math.max(cur.endSec, timeSec);
        }
      } else {
        cur = {
          vehicleNo,
          pcId: ch.pcId,
          societyName: ch.societyName,
          dateIso: ch.transportDateIso || 'unknown',
          dateDisplay: ch.transportDateRaw || ch.transportDateIso || 'unknown',
          godown: gdnRaw,
          gdnKey: gdn,
          challans: [ch],
          totalQtyQtl: round2(qty),
          totalBags: bags,
          startSec: timeSec,
          endSec: timeSec,
        };
        clusters.push(cur);
      }
    }
  }

  return clusters;
}

/**
 * Estimates distinct physical truck trips for a single day's challan list.
 */
export function estimateTruckTripsForDay(dayChallans = [], rulesInput = {}, truckMaster = {}) {
  return clusterDayChallans(dayChallans, rulesInput, truckMaster).length;
}

/**
 * Non-destructively identifies Confirmed same-vehicle multi-challan clusters AND
 * Suspected unmatched consecutive (<20 MT) pairs for audit review without auto-merging them.
 */
export function detectMultiChallanAudit(challans = [], rulesInput = {}, truckMaster = {}) {
  const rules = { ...DEFAULT_TRIP_RULES, ...rulesInput };
  const smallLoadQtl = Number(rules.smallLoadQtl) || 200;
  const benchmarkQtl = Number(rules.benchmarkQtl) || 240;
  const benchmarkBags = Number(rules.benchmarkBags) || 600;
  const maxTripQtl = Number(rules.maxTripQtl) || 350;

  const byDate = new Map();
  for (const ch of challans || []) {
    const key = ch.transportDateIso || 'unknown';
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(ch);
  }

  const confirmedClusters = [];
  const confirmedChallanKeys = new Set();
  const maxGapMinutes = Number(rules.maxGapMinutes) || 120;

  for (const dayList of byDate.values()) {
    const dayClusters = clusterDayChallans(dayList, rules, truckMaster);
    for (const cl of dayClusters) {
      if (!cl.vehicleNo || cl.challans.length < 2) continue;
      const challanNums = cl.challans
        .map((c) => parseInt(c.challanNo || '0', 10))
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);
      let isConsecutive = challanNums.length === cl.challans.length;
      for (let i = 0; i < challanNums.length - 1; i++) {
        if (challanNums[i + 1] - challanNums[i] !== 1) isConsecutive = false;
      }

      const timeSpanMin =
        cl.startSec !== null && cl.endSec !== null ? round2(Math.abs(cl.endSec - cl.startSec) / 60) : null;

      cl.challans.forEach((c) => {
        if (c.recordKey || c.challanNo) confirmedChallanKeys.add(c.recordKey || c.challanNo);
      });

      confirmedClusters.push({
        clusterId: `${cl.dateIso}|${cl.vehicleNo}|${cl.challans.map((c) => c.challanNo).join('+')}`,
        vehicleNo: cl.vehicleNo,
        pcId: cl.pcId,
        societyName: cl.societyName,
        dateIso: cl.dateIso,
        dateDisplay: cl.dateDisplay,
        godown: cl.godown,
        challanCount: cl.challans.length,
        challanNos: cl.challans.map((c) => c.challanNo || c.issueNo),
        totalQtyQtl: cl.totalQtyQtl,
        totalBags: cl.totalBags,
        meetsBenchmark: cl.totalQtyQtl >= benchmarkQtl || cl.totalBags >= benchmarkBags,
        hasMixedLargeAndSmall: cl.challans.some((c) => (Number(c.quantityQtl) || 0) >= smallLoadQtl),
        isConsecutive,
        timeSpanMin,
        challans: cl.challans,
      });
    }
  }

  confirmedClusters.sort((a, b) => b.dateIso.localeCompare(a.dateIso) || b.totalQtyQtl - a.totalQtyQtl);

  // Flag consecutive pairs on same (pcId, date) without matching vehicle where both < smallLoadQtl
  const suspectedPairs = [];
  const resolvedCrossVehiclePairs = [];
  const bySocDate = new Map();
  for (const ch of challans || []) {
    const key = `${ch.pcId}|${ch.transportDateIso || 'unknown'}`;
    if (!bySocDate.has(key)) bySocDate.set(key, []);
    bySocDate.get(key).push(ch);
  }

  for (const list of bySocDate.values()) {
    const sorted = [...list].sort((a, b) => parseInt(a.challanNo || '0', 10) - parseInt(b.challanNo || '0', 10));
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const numA = parseInt(a.challanNo || '0', 10);
      const numB = parseInt(b.challanNo || '0', 10);
      if (!numA || !numB || numB - numA !== 1) continue;

      const vehA = normalizeVehicleNo(a.vehicleNo);
      const vehB = normalizeVehicleNo(b.vehicleNo);
      if (vehA && vehB && vehA === vehB) continue; // Already handled by confirmed matching logic

      const qtyA = Number(a.quantityQtl) || 0;
      const qtyB = Number(b.quantityQtl) || 0;
      if (qtyA >= smallLoadQtl || qtyB >= smallLoadQtl) continue;

      const combinedQtyQtl = round2(qtyA + qtyB);
      if (combinedQtyQtl > maxTripQtl) continue;

      const combinedBags = (Number(a.bags) || 0) + (Number(b.bags) || 0);
      const ta = parseIssueTimeSeconds(a.issueNo);
      const tb = parseIssueTimeSeconds(b.issueNo);
      const timeGapMin = ta !== null && tb !== null ? round2(Math.abs(tb - ta) / 60) : null;
      const bothPairedElsewhere =
        confirmedChallanKeys.has(a.recordKey || a.challanNo) &&
        confirmedChallanKeys.has(b.recordKey || b.challanNo);
      const outOfTimeWindow = timeGapMin !== null && timeGapMin > maxGapMinutes;

      const reason = !vehA || !vehB
        ? 'Missing Vehicle Registration — Manual Verification Required'
        : bothPairedElsewhere
          ? `Different Vehicles (${vehA} vs ${vehB}) — Each already belongs to separate confirmed truck loads`
          : outOfTimeWindow
            ? `Different Vehicles (${vehA} vs ${vehB}) — Outside ${maxGapMinutes}m dispatch window (${timeGapMin}m)`
            : `Different Vehicles (${vehA} vs ${vehB}) — Consecutive <${(smallLoadQtl / 10).toFixed(0)} MT Challans`;

      const pairObj = {
        pairId: `${a.pcId}|${a.challanNo}+${b.challanNo}`,
        pcId: a.pcId,
        societyName: a.societyName || b.societyName,
        dateIso: a.transportDateIso || 'unknown',
        dateDisplay: a.transportDateRaw || a.transportDateIso || 'unknown',
        challanA: a,
        challanB: b,
        combinedQtyQtl,
        combinedBags,
        meetsBenchmark: combinedQtyQtl >= benchmarkQtl || combinedBags >= benchmarkBags,
        timeGapMin,
        sameGodown: getChallanGodown(a).toLowerCase() === getChallanGodown(b).toLowerCase(),
        bothPairedElsewhere,
        reason,
      };

      if ((vehA && vehB && bothPairedElsewhere) || (vehA && vehB && outOfTimeWindow)) {
        resolvedCrossVehiclePairs.push(pairObj);
      } else {
        suspectedPairs.push(pairObj);
      }
    }
  }

  suspectedPairs.sort((a, b) => b.dateIso.localeCompare(a.dateIso) || b.combinedQtyQtl - a.combinedQtyQtl);
  resolvedCrossVehiclePairs.sort((a, b) => b.dateIso.localeCompare(a.dateIso) || b.combinedQtyQtl - a.combinedQtyQtl);

  return {
    rules,
    confirmedClusters,
    suspectedPairs,
    resolvedCrossVehiclePairs,
    summary: {
      confirmedClusterCount: confirmedClusters.length,
      confirmedChallansMerged: confirmedClusters.reduce((s, c) => s + c.challanCount, 0),
      challansSavedByMerge: confirmedClusters.reduce((s, c) => s + (c.challanCount - 1), 0),
      suspectedPairCount: suspectedPairs.length,
      resolvedCrossVehicleCount: resolvedCrossVehiclePairs.length,
    },
  };
}

/**
 * Unwraps society_transport_db.json stored in IndexedDB (wrapped in [db]) or direct object.
 */
export function extractTransportDb(rawData) {
  const root = unwrapIndexedDbObject(rawData);
  if (!root) {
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
    truckMaster: root.truckMaster && typeof root.truckMaster === 'object' ? root.truckMaster : {},
    challans: Array.isArray(root.challans) ? root.challans : [],
    dailySummary: Array.isArray(root.dailySummary) ? root.dailySummary : [],
    extractionLogs: Array.isArray(root.extractionLogs) ? root.extractionLogs : [],
  };
}

function unwrapIndexedDbObject(rawData) {
  const root = Array.isArray(rawData) ? rawData[0] : rawData;
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    return null;
  }
  return root;
}

/**
 * Unwraps transport_scrape_state.json stored in IndexedDB ([state]) or direct object.
 */
export function extractTransportScrapeState(rawData) {
  return unwrapIndexedDbObject(rawData);
}

/**
 * Unwraps transport_sync_config.json stored in IndexedDB ([config]) or direct object.
 */
export function extractTransportSyncConfig(rawData) {
  return unwrapIndexedDbObject(rawData);
}

export function formatQuantityValue(qtyQtl, unit = 'MT') {
  const val = Number(qtyQtl) || 0;
  return unit === 'MT' ? round2(val / 10) : round2(val);
}

/**
 * Resolves the receiving godown label from the portal's "गोदाम" column (right side of अस्वीकृत मात्रा).
 * Returns '' when paddy has not yet been received at a godown (never falls back to issuedGodown/destination).
 */
export function getChallanGodown(ch) {
  return String(ch?.receivedGodown || '').trim();
}

function getClusterGodown(ch) {
  return String(ch?.receivedGodown || ch?.issuedGodown || ch?.destination || '').trim();
}

const CANONICAL_GODOWN_RULES = [
  { key: 'om_shatish', label: 'ओम सतीश वेयरहाउस (OM SHATISH WAREHOUSE)', patterns: ['om shatish', 'omsatish', 'om satish', 'ओम सतीश'] },
  { key: 'purvi', label: 'पूर्वी वेयरहाउस (PURVI WAREHOUSE)', patterns: ['purvi', 'पूर्वी'] },
  { key: 'gupta', label: 'गुप्ता लाजिस्टिक्स (11 Gupta Logistics)', patterns: ['gupta', 'गुप्ता', 'गुप्‍ता'] },
  { key: 'balaji_agro', label: 'बालाजी एग्रो (BALAJI AGRO SERVICES)', patterns: ['balaji agro', 'ratamati', 'ratamanti', 'बालाजी एग्रो', 'रातामाटी'] },
  { key: 'swanirmit', label: 'स्वनिर्मित गोदाम बैतूल', patterns: ['swanirmit', 'स्वनिर्मित', 'swc own', 'own godown'] },
  { key: 'vinayakam', label: 'विनायकम वे०हा० साकादेही', patterns: ['vinayakam', 'विनायकम'] },
  { key: 'dadaji', label: 'श्री दादाजी साई वेयरहाउस पाढर', patterns: ['dadaji', 'dada ji', 'दादाजी', 'paadhr', 'padhar'] },
  { key: 'sai_punji', label: 'सांई वेयरहाउस पूंजी', patterns: ['saiwarehouse', 'sai warehouse', '233100401007', 'सांई वेयरहाउस', 'साई वेयरहाउस', 'पूंजी', 'punji'] },
  { key: 'mayank', label: 'मयंक वे०हा० बडोरा बैतूल', patterns: ['mayank', 'मयंक'] },
];

/**
 * Normalizes Hindi mapping godown names and English portal warehouse labels into a shared key.
 */
export function resolveCanonicalGodownKey(name) {
  const clean = String(name || '')
    .replace(/[\u200c\u200d]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!clean) return 'unassigned';
  for (const rule of CANONICAL_GODOWN_RULES) {
    if (rule.patterns.some((p) => clean.includes(p.replace(/[\u200c\u200d]/g, '')))) {
      return rule.key;
    }
  }
  return clean;
}

/**
 * Builds a Map<pcId, latestAcNoteInfo> from society transport challans, picking
 * the single most recent challan with a generated AC note (sorted by
 * transportDateIso desc, then acNoteNo desc). Uses receivedGodown (falling back
 * to issuedGodown only if receivedGodown is blank on that AC note).
 */
export function buildLastAcNoteGodownMap(challans = []) {
  const map = new Map();
  if (!Array.isArray(challans) || challans.length === 0) return map;

  for (const ch of challans) {
    if (!ch) continue;
    const acNoteNo = String(ch.acNoteNo || '').trim();
    if (!acNoteNo) continue;
    const pcId = String(ch.pcId || '').trim();
    if (!pcId) continue;

    const receivedGodown = String(ch.receivedGodown || '').trim();
    const issuedGodown = String(ch.issuedGodown || '').trim();
    const godownName = receivedGodown || issuedGodown;
    if (!godownName) continue;

    const transportDateIso = String(ch.transportDateIso || '').trim();
    const prev = map.get(pcId);
    const shouldReplace =
      !prev ||
      transportDateIso.localeCompare(prev.transportDateIso) > 0 ||
      (transportDateIso === prev.transportDateIso && acNoteNo.localeCompare(prev.acNoteNo) > 0);

    if (shouldReplace) {
      map.set(pcId, {
        pcId,
        godownKey: resolveCanonicalGodownKey(godownName),
        godownName,
        receivedGodown,
        issuedGodown,
        acNoteNo,
        transportDateIso,
      });
    }
  }

  return map;
}

/**
 * Resolves a society's single active mapped godown strictly from its last
 * generated AC note. Falls back to mappedGodowns[0] only when the society has
 * zero AC notes in society_transport_db.json.
 */
export function resolveActiveMappedGodowns(mappedGodowns = [], lastAcEntry = null) {
  const list = Array.isArray(mappedGodowns) ? mappedGodowns : [];
  if (!lastAcEntry || !lastAcEntry.godownName) {
    return {
      activeGodowns: list.length > 0 ? [list[0]] : [],
      priorGodowns: list.length > 1 ? list.slice(1) : [],
      matchedFromAcNote: false,
      lastAcEntry: null,
    };
  }

  const targetKey = lastAcEntry.godownKey || resolveCanonicalGodownKey(lastAcEntry.godownName);
  const matchIdx = list.findIndex((mg) => resolveCanonicalGodownKey(mg?.name) === targetKey);

  if (matchIdx !== -1) {
    const matched = {
      ...list[matchIdx],
      originalPriority: matchIdx + 1,
      fromAcNote: true,
      acNoteNo: lastAcEntry.acNoteNo,
      acDateIso: lastAcEntry.transportDateIso,
      portalGodownName: lastAcEntry.godownName,
    };
    const prior = list
      .filter((_, idx) => idx !== matchIdx)
      .map((g, idx) => ({
        ...g,
        originalPriority: idx >= matchIdx ? idx + 2 : idx + 1,
      }));
    return {
      activeGodowns: [matched],
      priorGodowns: prior,
      matchedFromAcNote: true,
      lastAcEntry,
    };
  }

  // Last AC note godown is outside the static cycle-1 plan — still show it as active.
  const ruleMatch = CANONICAL_GODOWN_RULES.find((r) => r.key === targetKey);
  const activeEntry = {
    godownId: '',
    name: ruleMatch ? ruleMatch.label : lastAcEntry.godownName,
    distanceKm: null,
    weighbridge: '',
    originalPriority: null,
    fromAcNote: true,
    acNoteNo: lastAcEntry.acNoteNo,
    acDateIso: lastAcEntry.transportDateIso,
    portalGodownName: lastAcEntry.godownName,
  };
  return {
    activeGodowns: [activeEntry],
    priorGodowns: list.map((g, idx) => ({ ...g, originalPriority: idx + 1 })),
    matchedFromAcNote: true,
    lastAcEntry,
  };
}

/**
 * Returns the display godown name for a society based on its last AC note.
 */
export function resolveActiveSocietyGodownLabel(mappedGodowns = [], lastAcEntry = null, fallbackLabel = '—') {
  const { activeGodowns } = resolveActiveMappedGodowns(mappedGodowns, lastAcEntry);
  if (activeGodowns.length > 0 && activeGodowns[0]?.name) {
    return activeGodowns[0].name;
  }
  return fallbackLabel || '—';
}

/**
 * Aggregates live TC/HC dispatched and स्वीकृत मात्रा (acceptedQtyQtl) per canonical godown and per (society, godown) route.
 */
export function buildGodownDepositMetrics(challans = []) {
  const byGodownMap = new Map();
  const bySocietyGodown = new Map();
  let totalTcHcQtl = 0;
  let totalAcceptedQtl = 0;
  let totalPendingAcQtl = 0;
  let totalRejectedQtl = 0;
  let totalBags = 0;
  let unreceivedChallans = 0;
  let unreceivedQtl = 0;
  let unreceivedBags = 0;

  for (const ch of challans || []) {
    const rawGodown = getChallanGodown(ch);
    const qty = Number(ch?.quantityQtl) || 0;
    const ac = Number(ch?.acceptedQtyQtl) || 0;
    const rej = Number(ch?.rejectedQtyQtl) || 0;
    const bags = Number(ch?.bags) || 0;
    const hasAc = Boolean(String(ch?.acNoteNo || '').trim()) || ac > 0;

    totalTcHcQtl += qty;
    totalAcceptedQtl += ac;
    totalRejectedQtl += rej;
    totalBags += bags;
    if (!hasAc) totalPendingAcQtl += qty;

    if (!rawGodown) {
      unreceivedChallans += 1;
      unreceivedQtl = round2(unreceivedQtl + qty);
      unreceivedBags += bags;
      continue;
    }

    const godownKey = resolveCanonicalGodownKey(rawGodown);
    const ruleMatch = CANONICAL_GODOWN_RULES.find((r) => r.key === godownKey);
    const pcId = String(ch?.pcId || '').trim();

    let gRow = byGodownMap.get(godownKey);
    if (!gRow) {
      gRow = {
        godownKey,
        godownName: ruleMatch?.label || rawGodown || 'अज्ञात / Unassigned',
        portalGodownNames: new Set(),
        societiesSet: new Set(),
        societyStats: new Map(),
        challans: 0,
        tcHcQtl: 0,
        acceptedQtl: 0,
        pendingAcQtl: 0,
        rejectedQtl: 0,
        bags: 0,
      };
      byGodownMap.set(godownKey, gRow);
    }
    if (rawGodown) gRow.portalGodownNames.add(rawGodown);
    gRow.challans += 1;
    gRow.tcHcQtl = round2(gRow.tcHcQtl + qty);
    gRow.acceptedQtl = round2(gRow.acceptedQtl + ac);
    if (!hasAc) gRow.pendingAcQtl = round2(gRow.pendingAcQtl + qty);
    gRow.rejectedQtl = round2(gRow.rejectedQtl + rej);
    gRow.bags += bags;
    if (pcId) {
      gRow.societiesSet.add(pcId);
      let ss = gRow.societyStats.get(pcId);
      if (!ss) {
        ss = { pcId, societyName: ch?.societyName || pcId, challans: 0, tcHcQtl: 0, acceptedQtl: 0, pendingAcQtl: 0, bags: 0 };
        gRow.societyStats.set(pcId, ss);
      }
      ss.challans += 1;
      ss.tcHcQtl = round2(ss.tcHcQtl + qty);
      ss.acceptedQtl = round2(ss.acceptedQtl + ac);
      if (!hasAc) ss.pendingAcQtl = round2(ss.pendingAcQtl + qty);
      ss.bags += bags;
    }

    if (pcId) {
      const sgKey = `${pcId}|${godownKey}`;
      let sg = bySocietyGodown.get(sgKey);
      if (!sg) {
        sg = { pcId, godownKey, challans: 0, tcHcQtl: 0, acceptedQtl: 0, pendingAcQtl: 0, rejectedQtl: 0, bags: 0 };
        bySocietyGodown.set(sgKey, sg);
      }
      sg.challans += 1;
      sg.tcHcQtl = round2(sg.tcHcQtl + qty);
      sg.acceptedQtl = round2(sg.acceptedQtl + ac);
      if (!hasAc) sg.pendingAcQtl = round2(sg.pendingAcQtl + qty);
      sg.rejectedQtl = round2(sg.rejectedQtl + rej);
      sg.bags += bags;
    }
  }

  const byGodown = Array.from(byGodownMap.values())
    .map((g) => ({
      godownKey: g.godownKey,
      godownName: g.godownName,
      portalGodownNames: Array.from(g.portalGodownNames),
      societies: Array.from(g.societiesSet).sort(),
      societyBreakdown: Array.from(g.societyStats.values()).sort((a, b) => b.acceptedQtl - a.acceptedQtl || b.tcHcQtl - a.tcHcQtl),
      challans: g.challans,
      tcHcQtl: g.tcHcQtl,
      acceptedQtl: g.acceptedQtl,
      pendingAcQtl: g.pendingAcQtl,
      rejectedQtl: g.rejectedQtl,
      bags: g.bags,
      acPercent: g.tcHcQtl > 0 ? round2((g.acceptedQtl / g.tcHcQtl) * 100) : 0,
    }))
    .sort((a, b) => b.acceptedQtl - a.acceptedQtl || b.tcHcQtl - a.tcHcQtl);

  const normalizedGodownMap = new Map(byGodown.map((g) => [g.godownKey, g]));

  return {
    totalTcHcQtl: round2(totalTcHcQtl),
    totalAcceptedQtl: round2(totalAcceptedQtl),
    totalPendingAcQtl: round2(totalPendingAcQtl),
    totalRejectedQtl: round2(totalRejectedQtl),
    totalBags,
    unreceivedChallans,
    unreceivedQtl: round2(unreceivedQtl),
    unreceivedBags,
    byGodown,
    byGodownMap: normalizedGodownMap,
    bySocietyGodown,
  };
}

/**
 * Filters challan records by keyword search, society, transporter, godown, AC status, center category, and ISO date range.
 */
export function filterChallans(challans = [], filters = {}, centerRegistry = null) {
  const q = String(filters.search || '').trim().toLowerCase();
  const pcId = String(filters.pcId || '').trim();
  const transporter = String(filters.transporter || '').trim();
  const godown = String(filters.godown || '').trim();
  const acStatus = String(filters.acStatus || 'all').trim();
  const centerCategory = String(filters.centerCategory || 'all').trim().toLowerCase();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();

  return (challans || []).filter((ch) => {
    if (pcId && ch.pcId !== pcId) return false;
    if (transporter && ch.transporterName !== transporter) return false;
    if (godown && getChallanGodown(ch) !== godown) return false;

    if (centerCategory && centerCategory !== 'all') {
      const txCat = resolveCenterCategoryAtDate(ch.pcId, ch.transportDateIso, centerRegistry).category;
      if (txCat !== centerCategory) return false;
    }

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

function classifyTruckCapacity(peakQtyQtl) {
  const mt = (Number(peakQtyQtl) || 0) / 10;
  if (mt >= 30) return '30+ MT (Heavy)';
  if (mt >= 27) return '27–29.9 MT (Standard+)';
  if (mt >= 26) return '26–26.9 MT (Medium)';
  return '<26 MT (Light / 24 MT)';
}

export function buildTruckMasterView(challans = [], persistedMaster = {}, rulesInput = {}) {
  const byVehDate = new Map();
  for (const ch of challans || []) {
    const veh = normalizeVehicleNo(ch.vehicleNo);
    if (!veh) continue;
    if (!byVehDate.has(veh)) byVehDate.set(veh, new Map());
    const dKey = ch.transportDateIso || 'unknown';
    const dm = byVehDate.get(veh);
    if (!dm.has(dKey)) dm.set(dKey, []);
    dm.get(dKey).push(ch);
  }

  const normalizedMaster = {};
  if (persistedMaster && typeof persistedMaster === 'object') {
    for (const [k, v] of Object.entries(persistedMaster)) {
      const nk = normalizeVehicleNo(k);
      if (nk) normalizedMaster[nk] = v;
    }
  }

  const rows = [];
  for (const [vehicleNo, dm] of byVehDate.entries()) {
    const stored = normalizedMaster[vehicleNo] || {};
    let maxChallanQtyQtl = Number(stored.maxChallanQtyQtl) || 0;
    let maxChallanBags = Number(stored.maxChallanBags) || 0;
    let maxTripQtyQtl = Number(stored.maxTripQtyQtl) || 0;
    let maxTripBags = Number(stored.maxTripBags) || 0;
    let totalQtyQtl = 0;
    let totalAcQtl = 0;
    let totalBags = 0;
    let challanCount = 0;
    let tripCount = 0;
    const societies = new Set();
    const godowns = new Set();
    const challanNumbers = new Set();
    const dates = new Set();
    const dateDisplayByIso = new Map();

    for (const [dKey, dayList] of dm.entries()) {
      if (dKey && dKey !== 'unknown') {
        dates.add(dKey);
      }
      const clusters = clusterDayChallans(dayList, rulesInput, persistedMaster);
      tripCount += clusters.length;
      for (const cl of clusters) {
        if (cl.totalQtyQtl > maxTripQtyQtl) maxTripQtyQtl = cl.totalQtyQtl;
        if (cl.totalBags > maxTripBags) maxTripBags = cl.totalBags;
      }
      for (const ch of dayList) {
        challanCount += 1;
        const chNo = String(ch.challanNo || ch.issueNo || '').trim();
        if (chNo) challanNumbers.add(chNo);
        if (dKey && dKey !== 'unknown' && ch.transportDateRaw && !dateDisplayByIso.has(dKey)) {
          dateDisplayByIso.set(dKey, ch.transportDateRaw);
        }
        const qty = Number(ch.quantityQtl) || 0;
        const ac = Number(ch.acceptedQtyQtl) || 0;
        const bags = Number(ch.bags) || 0;
        totalQtyQtl = round2(totalQtyQtl + qty);
        totalAcQtl = round2(totalAcQtl + ac);
        totalBags += bags;
        if (qty > maxChallanQtyQtl) maxChallanQtyQtl = qty;
        if (bags > maxChallanBags) maxChallanBags = bags;
        if (ch.pcId) societies.add(ch.pcId);
        const gdn = getChallanGodown(ch);
        if (gdn) godowns.add(gdn);
      }
    }

    const sortedDates = Array.from(dates).sort();
    const peakQtyQtl = Math.max(maxTripQtyQtl, maxChallanQtyQtl);
    rows.push({
      vehicleNo,
      capacityClass: stored.capacityClass || classifyTruckCapacity(peakQtyQtl),
      maxChallanQtyQtl: round2(maxChallanQtyQtl),
      maxChallanBags,
      maxTripQtyQtl: round2(maxTripQtyQtl),
      maxTripBags,
      avgTripQtyQtl: tripCount > 0 ? round2(totalQtyQtl / tripCount) : 0,
      tripCount,
      challanCount,
      daysActive: dm.size,
      dates: sortedDates,
      dateDisplayList: sortedDates.map((d) => dateDisplayByIso.get(d) || d),
      challanNumbers: Array.from(challanNumbers).sort(),
      totalQtyQtl,
      totalAcQtl,
      totalBags,
      societies: Array.from(societies).sort(),
      godowns: Array.from(godowns).sort(),
      firstSeenAt: stored.firstSeenAt || '',
      lastSeenAt: stored.lastSeenAt || '',
      isNewInLastRun: Boolean(stored.isNewInLastRun),
    });
  }

  return rows.sort((a, b) => b.maxTripQtyQtl - a.maxTripQtyQtl || b.totalQtyQtl - a.totalQtyQtl);
}

function summarizeClusterMetrics(clusters = [], vehicleSet = new Set()) {
  const tripsByVeh = new Map();
  let untaggedClusterCount = 0;
  for (const cl of clusters) {
    if (!cl.vehicleNo) {
      untaggedClusterCount += 1;
    } else {
      tripsByVeh.set(cl.vehicleNo, (tripsByVeh.get(cl.vehicleNo) || 0) + 1);
    }
  }
  const repeatTripVehicleList = Array.from(tripsByVeh.entries())
    .filter(([, trips]) => trips >= 2)
    .map(([vehicleNo, trips]) => ({ vehicleNo, trips }))
    .sort((a, b) => b.trips - a.trips || a.vehicleNo.localeCompare(b.vehicleNo));

  const truckTrips = clusters.length;
  const uniqueTrucks = vehicleSet.size + untaggedClusterCount;
  return {
    truckTrips,
    uniqueTrucks,
    repeatTripTrucks: repeatTripVehicleList.length,
    repeatTripVehicleList,
    multiTripExtraCount: Math.max(0, truckTrips - uniqueTrucks),
  };
}

/**
 * Aggregates filtered challans into KPIs and society/transporter/truck/date/godown breakdowns.
 */
export function aggregateTransportViews(
  challans = [],
  societiesMap = {},
  rulesInput = {},
  persistedMaster = {},
  centerRegistry = null
) {
  let totalQtyQtl = 0;
  let totalAcQtl = 0;
  let totalRejectedQtl = 0;
  let pendingAcQtyQtl = 0;
  let pendingAcChallans = 0;
  let totalBags = 0;

  const emptyCatBucket = () => ({
    challanCount: 0,
    qtyQtl: 0,
    acQtl: 0,
    bags: 0,
    societies: new Set(),
  });
  const catBuckets = {
    society: emptyCatBucket(),
    godown: emptyCatBucket(),
    mandi: emptyCatBucket(),
  };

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
    const recGdn = getChallanGodown(ch);
    const gdn = recGdn || 'अनागमित / Pending Receipt';
    const trName = ch.transporterName || 'Unknown Transporter';
    const normVeh = normalizeVehicleNo(ch.vehicleNo);
    const txCat = resolveCenterCategoryAtDate(ch.pcId, ch.transportDateIso, centerRegistry).category;
    const cb = catBuckets[txCat] || catBuckets.society;
    cb.challanCount += 1;
    cb.qtyQtl = round2(cb.qtyQtl + qty);
    cb.acQtl = round2(cb.acQtl + ac);
    cb.bags += bags;
    if (ch.pcId) cb.societies.add(ch.pcId);

    totalQtyQtl += qty;
    totalAcQtl += ac;
    totalRejectedQtl += rej;
    totalBags += bags;
    if (!hasAc) {
      pendingAcQtyQtl += qty;
      pendingAcChallans += 1;
    }
    if (normVeh) vehicleSet.add(normVeh);
    if (trName) transporterSet.add(trName);
    if (recGdn) godownSet.add(recGdn);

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
        categoriesAtTx: new Set(),
      };
      socAgg.set(ch.pcId, sRow);
    }
    sRow.challans += 1;
    sRow.qtyQtl = round2(sRow.qtyQtl + qty);
    sRow.acQtl = round2(sRow.acQtl + ac);
    if (!hasAc) sRow.pendingAcQtyQtl = round2(sRow.pendingAcQtyQtl + qty);
    sRow.bags += bags;
    if (normVeh) sRow.vehicles.add(normVeh);
    sRow.transporters.add(trName);
    if (recGdn) sRow.godowns.add(recGdn);
    sRow.categoriesAtTx.add(txCat);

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
    if (normVeh) tRow.vehicles.add(normVeh);
    tRow.societies.add(ch.pcId);
    if (recGdn) tRow.godowns.add(recGdn);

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
        items: [],
      };
      dateAgg.set(dKey, dRow);
    }
    dRow.challans += 1;
    dRow.qtyQtl = round2(dRow.qtyQtl + qty);
    dRow.acQtl = round2(dRow.acQtl + ac);
    if (!hasAc) dRow.pendingAcQtyQtl = round2(dRow.pendingAcQtyQtl + qty);
    dRow.bags += bags;
    if (normVeh) dRow.vehicles.add(normVeh);
    dRow.societies.add(ch.pcId);
    dRow.items.push(ch);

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
      categoriesAtTx: Array.from(s.categoriesAtTx),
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
    .map((d) => {
      const clusters = clusterDayChallans(d.items, rulesInput, persistedMaster);
      const clusterMetrics = summarizeClusterMetrics(clusters, d.vehicles);
      const { items: _items, ...rest } = d;
      return {
        ...rest,
        ...clusterMetrics,
        vehicleCount: clusterMetrics.uniqueTrucks,
        societyCount: d.societies.size,
      };
    })
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  const totalTruckTrips = byDate.reduce((sum, d) => sum + d.truckTrips, 0);
  const multiChallanAudit = detectMultiChallanAudit(challans, rulesInput, persistedMaster);
  const byTruck = buildTruckMasterView(challans, persistedMaster, rulesInput);

  const byGodown = Array.from(gdnAgg.values()).sort((a, b) => b.qtyQtl - a.qtyQtl);

  const categoryBreakdown = Object.fromEntries(
    Object.entries(catBuckets).map(([k, v]) => [
      k,
      {
        challanCount: v.challanCount,
        qtyQtl: v.qtyQtl,
        acQtl: v.acQtl,
        bags: v.bags,
        societyCount: v.societies.size,
      },
    ])
  );

  return {
    kpis: {
      totalChallans: (challans || []).length,
      totalTruckTrips,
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
    byTruck,
    byDate,
    byGodown,
    categoryBreakdown,
    multiChallanAudit,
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

function summarizeSocietyDayRows(rows = []) {
  let challans = 0;
  let truckTrips = 0;
  let uniqueTrucks = 0;
  let repeatTripTrucks = 0;
  let multiTripExtraCount = 0;
  let qtyQtl = 0;
  let bags = 0;
  let acQtl = 0;
  let pendingAcQtyQtl = 0;
  let activeRowCount = 0;
  let zeroDispatchCount = 0;
  const godownSet = new Set();

  for (const r of rows) {
    challans += Number(r.challans) || 0;
    truckTrips += Number(r.truckTrips) || 0;
    uniqueTrucks += Number(r.uniqueTrucks) || 0;
    repeatTripTrucks += Number(r.repeatTripTrucks) || 0;
    multiTripExtraCount += Number(r.multiTripExtraCount) || 0;
    qtyQtl += Number(r.qtyQtl) || 0;
    bags += Number(r.bags) || 0;
    acQtl += Number(r.acQtl) || 0;
    pendingAcQtyQtl += Number(r.pendingAcQtyQtl) || 0;
    if (r.isZeroDispatch) zeroDispatchCount += 1;
    else activeRowCount += 1;
    for (const g of r.godowns || []) {
      if (g) godownSet.add(g);
    }
  }

  const roundedQty = round2(qtyQtl);
  const roundedAc = round2(acQtl);
  return {
    rowCount: rows.length,
    activeRowCount,
    zeroDispatchCount,
    challans,
    truckTrips,
    uniqueTrucks,
    repeatTripTrucks,
    multiTripExtraCount,
    qtyQtl: roundedQty,
    bags,
    acQtl: roundedAc,
    pendingAcQtyQtl: round2(pendingAcQtyQtl),
    acPercent: roundedQty > 0 ? round2((roundedAc / roundedQty) * 100) : 0,
    godowns: Array.from(godownSet).sort(),
  };
}

function compareDateIsoDesc(a, b) {
  if (a === b) return 0;
  if (!a || a === 'unknown') return 1;
  if (!b || b === 'unknown') return -1;
  return b.localeCompare(a);
}

/**
 * Builds consolidated society-by-day summary rows, grouped subtotals ('society_first' or 'date_first'),
 * optional 0-dispatch active society-day padding, and grand totals.
 */
export function buildSocietyDaySummary({
  challans = [],
  societies = {},
  dailySummary = [],
  centerRegistry = null,
  filters = {},
  tripRules = {},
  persistedMaster = {},
  groupingMode = 'society_first',
  includeZeroDispatch = false,
} = {}) {
  const mode = groupingMode === 'date_first' ? 'date_first' : 'society_first';
  const filtered = filterChallans(challans, filters, centerRegistry);

  const dateDisplayMap = new Map();
  const candidateDates = [];
  const seenCandidateDates = new Set();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();

  for (const d of dailySummary || []) {
    const dateIso = String(d?.dateIso || d?.iso || d?.date || '').trim();
    if (!dateIso || dateIso === 'unknown') continue;
    const dateDisplay = String(d?.dateDisplay || dateIso).trim();
    if (!dateDisplayMap.has(dateIso)) dateDisplayMap.set(dateIso, dateDisplay);
    if (dateFrom && dateIso < dateFrom) continue;
    if (dateTo && dateIso > dateTo) continue;
    if (!seenCandidateDates.has(dateIso)) {
      seenCandidateDates.add(dateIso);
      candidateDates.push({ dateIso, dateDisplay });
    }
  }

  const buckets = new Map();
  const overallVehicles = new Set();

  for (const ch of filtered) {
    const pcId = String(ch.pcId || '').trim();
    const dateIso = String(ch.transportDateIso || '').trim() || 'unknown';
    const key = `${pcId}|${dateIso}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      const meta = (societies && societies[pcId]) || {};
      bucket = {
        key,
        pcId,
        societyName: ch.societyName || meta.name || pcId,
        dateIso,
        dateDisplay: ch.transportDateRaw || dateDisplayMap.get(dateIso) || dateIso,
        items: [],
        vehicles: new Set(),
        godowns: new Set(),
        transporters: new Set(),
        qtyQtl: 0,
        acQtl: 0,
        pendingAcQtyQtl: 0,
        bags: 0,
      };
      buckets.set(key, bucket);
    }

    const qty = Number(ch.quantityQtl) || 0;
    const ac = Number(ch.acceptedQtyQtl) || 0;
    const bags = Number(ch.bags) || 0;
    const hasAc = Boolean(String(ch.acNoteNo || '').trim()) || ac > 0;
    const normVeh = normalizeVehicleNo(ch.vehicleNo);
    const gdn = getChallanGodown(ch);

    bucket.items.push(ch);
    bucket.qtyQtl += qty;
    bucket.acQtl += ac;
    if (!hasAc) bucket.pendingAcQtyQtl += qty;
    bucket.bags += bags;
    if (normVeh) {
      bucket.vehicles.add(normVeh);
      overallVehicles.add(normVeh);
    }
    if (gdn) bucket.godowns.add(gdn);
    if (ch.transporterName) bucket.transporters.add(ch.transporterName);
  }

  const rowMap = new Map();
  for (const bucket of buckets.values()) {
    const clusters = clusterDayChallans(bucket.items, tripRules, persistedMaster);
    const clusterMetrics = summarizeClusterMetrics(clusters, bucket.vehicles);
    const qtyQtl = round2(bucket.qtyQtl);
    const acQtl = round2(bucket.acQtl);
    rowMap.set(bucket.key, {
      key: bucket.key,
      pcId: bucket.pcId,
      societyName: bucket.societyName,
      dateIso: bucket.dateIso,
      dateDisplay: bucket.dateDisplay,
      centerCategory: resolveCenterCategoryAtDate(bucket.pcId, bucket.dateIso, centerRegistry).category,
      challans: bucket.items.length,
      ...clusterMetrics,
      qtyQtl,
      bags: bucket.bags,
      acQtl,
      pendingAcQtyQtl: round2(bucket.pendingAcQtyQtl),
      acPercent: qtyQtl > 0 ? round2((acQtl / qtyQtl) * 100) : 0,
      godowns: Array.from(bucket.godowns).sort(),
      transporters: Array.from(bucket.transporters).sort(),
      isZeroDispatch: false,
    });
  }

  const hasExclusiveFilter = Boolean(
    String(filters.transporter || '').trim() ||
    String(filters.godown || '').trim() ||
    String(filters.acStatus || 'all').trim() === 'issued'
  );
  const zeroDispatchSuppressed = Boolean(includeZeroDispatch && hasExclusiveFilter);

  if (includeZeroDispatch && !zeroDispatchSuppressed && candidateDates.length > 0 && societies) {
    const filterPcId = String(filters.pcId || '').trim();
    const searchQ = String(filters.search || '').trim().toLowerCase();
    const centerCategory = String(filters.centerCategory || 'all').trim().toLowerCase();

    for (const [rawKey, meta] of Object.entries(societies)) {
      const pcId = String(meta?.pcId || rawKey || '').trim();
      if (!pcId) continue;
      if (filterPcId && pcId !== filterPcId) continue;
      const societyName = String(meta?.name || pcId).trim();
      if (searchQ && !`${pcId} ${societyName}`.toLowerCase().includes(searchQ)) continue;

      for (const { dateIso, dateDisplay } of candidateDates) {
        const key = `${pcId}|${dateIso}`;
        if (rowMap.has(key)) continue;
        const resolvedCat = resolveCenterCategoryAtDate(pcId, dateIso, centerRegistry).category;
        if (centerCategory && centerCategory !== 'all' && resolvedCat !== centerCategory) continue;

        rowMap.set(key, {
          key,
          pcId,
          societyName,
          dateIso,
          dateDisplay,
          centerCategory: resolvedCat,
          challans: 0,
          truckTrips: 0,
          uniqueTrucks: 0,
          repeatTripTrucks: 0,
          repeatTripVehicleList: [],
          multiTripExtraCount: 0,
          qtyQtl: 0,
          bags: 0,
          acQtl: 0,
          pendingAcQtyQtl: 0,
          acPercent: 0,
          godowns: [],
          transporters: [],
          isZeroDispatch: true,
        });
      }
    }
  }

  const rows = Array.from(rowMap.values()).sort((a, b) =>
    mode === 'date_first'
      ? compareDateIsoDesc(a.dateIso, b.dateIso) || a.pcId.localeCompare(b.pcId)
      : a.pcId.localeCompare(b.pcId) || compareDateIsoDesc(a.dateIso, b.dateIso)
  );

  const groupedBuckets = new Map();
  for (const row of rows) {
    const groupKey = mode === 'date_first' ? row.dateIso : row.pcId;
    if (!groupedBuckets.has(groupKey)) groupedBuckets.set(groupKey, []);
    groupedBuckets.get(groupKey).push(row);
  }

  const groups = Array.from(groupedBuckets.entries()).map(([groupKey, groupRows]) => {
    const first = groupRows[0];
    const summary = summarizeSocietyDayRows(groupRows);
    if (mode === 'date_first') {
      return {
        groupKey,
        groupingMode: mode,
        dateIso: first.dateIso,
        dateDisplay: first.dateDisplay,
        label: `${first.dateDisplay} (${first.dateIso})`,
        ...summary,
        rows: groupRows,
      };
    }
    return {
      groupKey,
      groupingMode: mode,
      pcId: first.pcId,
      societyName: first.societyName,
      label: `${first.societyName} (${first.pcId})`,
      ...summary,
      rows: groupRows,
    };
  });

  const societySet = new Set(rows.map((r) => r.pcId).filter(Boolean));
  const activeSocietySet = new Set(rows.filter((r) => !r.isZeroDispatch).map((r) => r.pcId).filter(Boolean));
  const dateSet = new Set(rows.map((r) => r.dateIso).filter(Boolean));
  const grandTotal = {
    ...summarizeSocietyDayRows(rows),
    distinctVehicles: overallVehicles.size,
    societyCount: societySet.size,
    activeSocietyCount: activeSocietySet.size,
    dateCount: dateSet.size,
  };

  return {
    rows,
    groups,
    grandTotal,
    zeroDispatchSuppressed,
  };
}
