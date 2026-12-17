import { isWorkingDay } from './dateUtils.js';
import { normalizeVehicleNo, getChallanGodown } from './societyTransportAnalytics.js';
import { SPECIAL_SURVEYORS } from '../constants/staffDirectory.js';
import { normalizeCategoryDateYmd } from './centerCategoryRegistry.js';

function addDaysLocal(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function getWorkingWindowEnd(refDate, workingDaysAhead = 3) {
  const start = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  let count = 0;
  let cursor = new Date(start);
  while (count < workingDaysAhead) {
    if (isWorkingDay(cursor)) {
      count += 1;
      if (count >= workingDaysAhead) break;
    }
    cursor = addDaysLocal(cursor, 1);
  }
  return { startTs: start.getTime(), endTs: cursor.getTime() };
}

function findSurveyorForGodown(godownName) {
  const n = String(godownName || '').replace(/[\u200c\u200d]/g, '');
  const lower = n.toLowerCase();
  if (n.includes('पूर्वी') || lower.includes('purvi')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-1') || null;
  if (n.includes('ओम सतीश') || lower.includes('shatish') || lower.includes('satish')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-2') || null;
  }
  if (n.includes('गुप्ता') || lower.includes('gupta')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-3') || null;
  if (n.includes('बालाजी') || n.includes('रातामाटी') || lower.includes('balaji')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-4') || null;
  }
  return null;
}

/**
 * 1. Pre-Arrival Logistics Forecast (Next N Working Days + Current Backlog + Gunny Readiness)
 */
export function computePreArrivalForecast({
  centers = [],
  gunnyRows = [],
  referenceDate = new Date(),
  workingDaysAhead = 3,
} = {}) {
  const { startTs, endTs } = getWorkingWindowEnd(referenceDate, workingDaysAhead);
  const gunnyMap = new Map();
  (gunnyRows || []).forEach((g) => {
    if (g?.pcId) gunnyMap.set(String(g.pcId).trim(), g);
  });

  const rows = (centers || [])
    .map((c) => {
      let nextSlots = 0;
      let nextBookedMT = 0;
      for (const d of c.slotsByDate || []) {
        if (d.ts >= startTs && d.ts <= endTs) {
          nextSlots += Number(d.slots) || 0;
          nextBookedMT += Number(d.qtyMT) || 0;
        }
      }
      const r2tMT = Number(c.r2tMT) || 0;
      const unpackedMT = Number(c.unpackedMT) || 0;
      const totalLoadMT = nextBookedMT + r2tMT + unpackedMT;
      const gunny = gunnyMap.get(c.pcId) || null;
      const requiredBalesNext = Math.ceil((nextBookedMT * 25) / 500);
      const balanceBales = gunny ? Math.round(Number(gunny.balanceBales) || 0) : null;
      const gunnyGapBales = balanceBales !== null ? Math.max(0, requiredBalesNext - balanceBales) : 0;

      return {
        pcId: c.pcId,
        shortName: c.shortName || c.name || c.pcId,
        tehsil: c.tehsil || '—',
        category: c.category || 'society',
        nextSlots,
        nextBookedMT,
        r2tMT,
        unpackedMT,
        totalLoadMT,
        requiredBalesNext,
        balanceBales,
        gunnyDaysLeft: gunny?.daysRemaining ?? null,
        gunnyGapBales,
        gunnyStatus: gunny?.level || (gunnyGapBales > 0 ? 'warning' : 'ok'),
      };
    })
    .filter((r) => r.totalLoadMT > 0 || r.nextSlots > 0)
    .sort((a, b) => b.totalLoadMT - a.totalLoadMT);

  const totals = rows.reduce(
    (acc, r) => {
      acc.nextSlots += r.nextSlots;
      acc.nextBookedMT += r.nextBookedMT;
      acc.r2tMT += r.r2tMT;
      acc.unpackedMT += r.unpackedMT;
      acc.totalLoadMT += r.totalLoadMT;
      acc.requiredBalesNext += r.requiredBalesNext;
      if (r.gunnyGapBales > 0 || r.gunnyStatus === 'critical') acc.gunnyAlertCenters += 1;
      return acc;
    },
    { nextSlots: 0, nextBookedMT: 0, r2tMT: 0, unpackedMT: 0, totalLoadMT: 0, requiredBalesNext: 0, gunnyAlertCenters: 0 }
  );

  return { rows, totals, windowStartTs: startTs, windowEndTs: endTs };
}

/**
 * 2. Center Momentum & Stall Alerts (Today vs Previous Archived Snapshot)
 */
export function computeCenterMomentum({ currentCenters = [], previousProcData = [] } = {}) {
  const prevMap = new Map();
  (previousProcData || []).forEach((r) => {
    if (!r) return;
    const code = Array.isArray(r) ? String(r[0] || '').trim() : String(r.center_code || r.pc_id || '').trim();
    if (!code) return;
    const qtl = Array.isArray(r)
      ? (parseFloat(String(r[2] || '0').replace(/,/g, '')) || 0)
      : (Number(r.total_quantity_qtl) || 0);
    prevMap.set(code, qtl / 10);
  });

  const hasPreviousSnapshot = prevMap.size > 0;
  const rows = (currentCenters || []).map((c) => {
    const prevMT = prevMap.has(c.pcId) ? prevMap.get(c.pcId) : null;
    const deltaMT = prevMT !== null ? c.procuredMT - prevMT : null;
    const deltaPct = prevMT && prevMT > 0 ? (deltaMT / prevMT) * 100 : null;
    const isStalled = hasPreviousSnapshot && deltaMT !== null && deltaMT <= 0.01 && (c.dueSlots > 0 || c.dueBookedMT > 0);
    return {
      pcId: c.pcId,
      shortName: c.shortName || c.name || c.pcId,
      tehsil: c.tehsil || '—',
      category: c.category || 'society',
      procuredMT: c.procuredMT || 0,
      prevMT,
      deltaMT,
      deltaPct,
      dueSlots: c.dueSlots || 0,
      dueBookedMT: c.dueBookedMT || 0,
      isStalled,
    };
  });

  rows.sort((a, b) => {
    if (a.isStalled !== b.isStalled) return a.isStalled ? -1 : 1;
    return (b.deltaMT ?? -1) - (a.deltaMT ?? -1);
  });

  const stalledCount = rows.filter((r) => r.isStalled).length;
  const totals = rows.reduce(
    (acc, r) => {
      acc.procuredMT += r.procuredMT;
      acc.prevMT += r.prevMT || 0;
      acc.deltaMT += r.deltaMT || 0;
      return acc;
    },
    { procuredMT: 0, prevMT: 0, deltaMT: 0 }
  );

  return { hasPreviousSnapshot, rows, stalledCount, totals };
}

/**
 * 3. Godown & Surveyor AC-Note Turnaround SLA (Pending AC aging buckets)
 */
export function computeGodownAcSla({ challans = [], referenceDate = new Date() } = {}) {
  const refDay = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const byGodown = new Map();

  for (const ch of challans || []) {
    const qty = Number(ch?.quantityQtl) || 0;
    const ac = Number(ch?.acceptedQtyQtl) || 0;
    const hasAc = Boolean(String(ch?.acNoteNo || '').trim()) || ac > 0;
    if (hasAc || qty <= 0) continue;

    const recGodown = getChallanGodown(ch);
    const godownName = recGodown || (ch?.issuedGodown ? `${ch.issuedGodown} (In-Transit / Unreceived)` : 'Unassigned Godown');
    let ageDays = 0;
    if (ch?.transportDateIso) {
      const m = String(ch.transportDateIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) {
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        ageDays = Math.max(0, Math.round((refDay.getTime() - dt.getTime()) / 86400000));
      }
    }

    const row = byGodown.get(godownName) || {
      godownName,
      surveyor: findSurveyorForGodown(godownName),
      pendingChallans: 0,
      pendingQtl: 0,
      within24hChallans: 0,
      within24hQtl: 0,
      within48hChallans: 0,
      within48hQtl: 0,
      over48hChallans: 0,
      over48hQtl: 0,
      maxAgeDays: 0,
    };

    row.pendingChallans += 1;
    row.pendingQtl += qty;
    row.maxAgeDays = Math.max(row.maxAgeDays, ageDays);
    if (ageDays <= 1) {
      row.within24hChallans += 1;
      row.within24hQtl += qty;
    } else if (ageDays === 2) {
      row.within48hChallans += 1;
      row.within48hQtl += qty;
    } else {
      row.over48hChallans += 1;
      row.over48hQtl += qty;
    }
    byGodown.set(godownName, row);
  }

  const rows = Array.from(byGodown.values()).sort(
    (a, b) => b.over48hQtl - a.over48hQtl || b.pendingQtl - a.pendingQtl
  );
  const totals = rows.reduce(
    (acc, r) => {
      acc.pendingChallans += r.pendingChallans;
      acc.pendingQtl += r.pendingQtl;
      acc.over48hChallans += r.over48hChallans;
      acc.over48hQtl += r.over48hQtl;
      return acc;
    },
    { pendingChallans: 0, pendingQtl: 0, over48hChallans: 0, over48hQtl: 0 }
  );

  return { rows, totals };
}

/**
 * 4. Fleet Utilization & Idle Truck Watchlist
 */
export function computeFleetUtilization({
  challans = [],
  truckMaster = [],
  referenceDate = new Date(),
  activeWindowDays = 5,
} = {}) {
  const refYmd = normalizeCategoryDateYmd(referenceDate);
  const refDay = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const cutoffMs = addDaysLocal(refDay, -activeWindowDays).getTime();

  const recentByVeh = new Map();
  const todayVehSet = new Set();

  for (const ch of challans || []) {
    const veh = normalizeVehicleNo(ch?.vehicleNo);
    if (!veh) continue;
    const dIso = String(ch?.transportDateIso || '').trim();
    if (!dIso) continue;
    if (dIso === refYmd) todayVehSet.add(veh);

    const m = dIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const ts = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : 0;
    if (ts >= cutoffMs) {
      const cur = recentByVeh.get(veh) || { lastDateIso: dIso, lastTs: ts, lastSociety: ch.pcId, lastGodown: getChallanGodown(ch) || ch.issuedGodown || '' };
      if (ts >= cur.lastTs) {
        cur.lastDateIso = dIso;
        cur.lastTs = ts;
        cur.lastSociety = ch.pcId || cur.lastSociety;
        cur.lastGodown = getChallanGodown(ch) || ch.issuedGodown || cur.lastGodown;
      }
      recentByVeh.set(veh, cur);
    }
  }

  const idleTrucks = [];
  const lowLoadTrucks = [];
  (truckMaster || []).forEach((t) => {
    const veh = normalizeVehicleNo(t.vehicleNo);
    const recent = recentByVeh.get(veh);
    const isIdleToday = Boolean(recent && !todayVehSet.has(veh));
    if (isIdleToday) {
      idleTrucks.push({ ...t, ...recent });
    }
    if ((Number(t.avgTripQtyQtl) || 0) > 0 && (Number(t.avgTripQtyQtl) || 0) < 240) {
      lowLoadTrucks.push(t);
    }
  });

  idleTrucks.sort((a, b) => b.lastTs - a.lastTs);

  return {
    referenceYmd: refYmd,
    activeTodayCount: todayVehSet.size,
    idleCount: idleTrucks.length,
    lowLoadCount: lowLoadTrucks.length,
    idleTrucks,
    idleSet: new Set(idleTrucks.map((t) => t.vehicleNo)),
  };
}
