import { CENTER_CATEGORIES, getCenterCategory } from '../constants/centerMapping.js';
import {
  resolveCenterCategoryAtDate,
  detectPortalCategoryDiscrepancies,
  normalizeCategoryDateYmd,
} from './centerCategoryRegistry.js';
import { STAFF_DIRECTORY } from '../constants/staffDirectory.js';
import {
  HISTORICAL_2025_26_META,
  HISTORICAL_2025_26_CENTERS,
  HISTORICAL_BY_PC2026,
} from '../constants/historical2025_26.js';
import { FARMER_REGISTRATION_2026 } from '../constants/farmerRegistration2026.js';
import { parseNumber } from './unitUtils.js';
import { getCenterDetails, extractQuantity } from './dataExtraction.js';

const SLOT_DATE_CACHE = new Map();

/**
 * Parse DD/MM/YYYY or D/M/YYYY date strings into a local-midnight Date.
 */
export function parseSlotDateStr(str) {
  const key = String(str || '').trim();
  if (!key) return null;
  if (SLOT_DATE_CACHE.has(key)) {
    const ts = SLOT_DATE_CACHE.get(key);
    return ts === null ? null : new Date(ts);
  }
  const parts = key.split('/');
  if (parts.length !== 3) {
    SLOT_DATE_CACHE.set(key, null);
    return null;
  }
  const [d, m, y] = parts.map((n) => parseInt(n, 10));
  if (!d || !m || !y) {
    SLOT_DATE_CACHE.set(key, null);
    return null;
  }
  const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
  SLOT_DATE_CACHE.set(key, dt.getTime());
  return dt;
}

/**
 * Extract unique center-level operational metrics from kms_reports.json -> ready_to_transport.
 */
export function parseReadyToTransportRows(kmsReports) {
  const map = new Map();
  const rows = kmsReports?.reports?.ready_to_transport?.rows;
  if (!Array.isArray(rows)) return map;

  rows.forEach((r) => {
    if (!Array.isArray(r) || r.length < 8) return;
    const match = String(r[0] || '').trim().match(/(\d{8})$/);
    if (!match) return;
    const pcId = match[1];
    if (map.has(pcId)) return;

    map.set(pcId, {
      procuMT: parseNumber(r[1]) || 0,
      packMT: parseNumber(r[2]) || 0,
      bags: parseInt(String(r[3] || '0').replace(/,/g, ''), 10) || 0,
      farmers: parseInt(String(r[4] || '0').replace(/,/g, ''), 10) || 0,
      todayPackMT: parseNumber(r[5]) || 0,
      unpackedMT: parseNumber(r[6]) || 0,
      r2tMT: parseNumber(r[7]) || 0,
    });
  });

  return map;
}

/**
 * Extract Acceptance Note (AC Qty), TC/HC Qty & Farmers from Center-Type Wise Procurement reports.
 * Deduplicates intra-table SSRS repeats cleanly, while merging genuine mid-season G+S splits under one pcId.
 */
export function parseCenterTypeProcRows(kmsReports) {
  const map = new Map();
  const sources = [
    { portalCenterType: 'godown', rows: kmsReports?.reports?.center_type_godown?.rows },
    { portalCenterType: 'society', rows: kmsReports?.reports?.center_type_society?.rows },
  ];
  for (const { portalCenterType, rows } of sources) {
    if (!Array.isArray(rows)) continue;
    const seenInSource = new Set();
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 9) continue;
      // Rowspan on District column means center name can be at index 1 or 2; find it dynamically
      const nameIdx = r.findIndex((c) => /(\d{8})$/.test(String(c || '').trim()));
      if (nameIdx === -1 || r.length <= nameIdx + 6) continue;
      const match = String(r[nameIdx]).trim().match(/(\d{8})$/);
      const pcId = match[1];
      if (seenInSource.has(pcId)) continue;
      seenInSource.add(pcId);

      const bucket = {
        farmers: parseInt(String(r[nameIdx + 1] || '0').replace(/,/g, ''), 10) || 0,
        procQtl: parseNumber(r[nameIdx + 2]) || 0,
        r2tQtl: parseNumber(r[nameIdx + 3]) || 0,
        tcHcQtl: parseNumber(r[nameIdx + 4]) || 0,
        acQtl: parseNumber(r[nameIdx + 5]) || 0,
        rejectedQtl: parseNumber(r[nameIdx + 6]) || 0,
      };

      const existing = map.get(pcId);
      if (!existing) {
        map.set(pcId, {
          portalCenterType,
          portalCategoriesPresent: [portalCenterType],
          isPortalSplit: false,
          byPortalType: { [portalCenterType]: bucket },
          ...bucket,
        });
      } else {
        const categoriesPresent = existing.portalCategoriesPresent.includes(portalCenterType)
          ? existing.portalCategoriesPresent
          : [...existing.portalCategoriesPresent, portalCenterType];
        map.set(pcId, {
          portalCenterType: categoriesPresent.length > 1 ? 'split' : portalCenterType,
          portalCategoriesPresent: categoriesPresent,
          isPortalSplit: categoriesPresent.length > 1,
          byPortalType: {
            ...existing.byPortalType,
            [portalCenterType]: bucket,
          },
          farmers: existing.farmers + bucket.farmers,
          procQtl: Math.round((existing.procQtl + bucket.procQtl) * 100) / 100,
          r2tQtl: Math.round((existing.r2tQtl + bucket.r2tQtl) * 100) / 100,
          tcHcQtl: Math.round((existing.tcHcQtl + bucket.tcHcQtl) * 100) / 100,
          acQtl: Math.round((existing.acQtl + bucket.acQtl) * 100) / 100,
          rejectedQtl: Math.round((existing.rejectedQtl + bucket.rejectedQtl) * 100) / 100,
        });
      }
    }
  }
  return map;
}

function buildStaffLookup() {
  const map = new Map();
  STAFF_DIRECTORY.forEach((s) => map.set(String(s.pc_id).trim(), s));
  return map;
}

function formatDateKey(dateObj) {
  const d = String(dateObj.getDate()).padStart(2, '0');
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

/**
 * Short readable label for center charts & tables.
 */
export function shortCenterLabel(fullName, pcId) {
  const s = String(fullName || pcId || '').trim();
  const centerNoMatch = s.match(/केंद्र\s*क्र\.?\s*\d+/);
  const base = s.split('(')[0]
    .replace(/आदिम जाति सेवा सहकारी समिति मर्या०/g, 'आ.जा.स.')
    .replace(/प्राथमिक कृषि सेवा सहकारी समिति मर्या०/g, 'प्रा.कृ.स.')
    .replace(/प्राथमिक सहकारी समिति/g, 'प्रा.स.')
    .replace(/सतपुरा विपणन सेवा सहकारी समिति मर्या/g, 'सतपुरा विपणन')
    .replace(/पापुलर विपणन सहकारी समिति मर्या०/g, 'पापुलर विपणन')
    .replace(/सेवा सहकारी समिति मर्या०/g, 'स.स.म.')
    .replace(/सेवा सहकारी समिति/g, 'स.स.')
    .replace(/\s+/g, ' ')
    .trim();
  const withNo = centerNoMatch ? `${base} (${centerNoMatch[0]})` : base;
  return withNo.length > 34 ? `${withNo.slice(0, 33).trim()}…` : withNo;
}

/**
 * Parse ISO or D/M/YYYY, HH:MM:SS (IST) timestamp into epoch ms, or NaN if invalid.
 */
function parseTimestampMs(raw) {
  if (!raw) return NaN;
  const s = String(raw).trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?$/i);
  if (m) {
    const day = m[1].padStart(2, '0');
    const month = m[2].padStart(2, '0');
    const year = m[3];
    let hour = parseInt(m[4], 10);
    const min = m[5];
    const sec = (m[6] || '00').padStart(2, '0');
    const ampm = (m[7] || '').toLowerCase();
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    return Date.parse(`${year}-${month}-${day}T${String(hour).padStart(2, '0')}:${min}:${sec}+05:30`);
  }
  return Date.parse(s);
}

/**
 * Returns true when procurement_live.json timestamp is at least as fresh as kms_reports.json.
 * Returns false when procTimestamp is missing/invalid (preserving kms_reports precedence for callers without metadata).
 */
export function isProcNewerThanKms(procTimestamp, kmsReports) {
  const procTs = parseTimestampMs(procTimestamp);
  if (Number.isNaN(procTs)) return false;
  const kmsTs = parseTimestampMs(kmsReports?.scrapedAt);
  if (Number.isNaN(kmsTs)) return true;
  return procTs >= kmsTs;
}

/**
 * Returns true when kms_reports.json was scraped on targetYmd (IST).
 * If scrapedAt is absent (e.g. minimal test fixture), returns true to preserve existing behavior.
 */
export function isKmsFromDate(kmsReports, targetYmd) {
  const raw = kmsReports?.scrapedAt;
  if (!raw || !targetYmd) return true;
  const ts = parseTimestampMs(raw);
  if (Number.isNaN(ts)) return false;
  try {
    const kmsYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts));
    return kmsYmd === String(targetYmd).slice(0, 10);
  } catch {
    return false;
  }
}

/**
 * Computes full district + center operational analytics strictly from verified data sources.
 */
export function computeDashboardAnalytics({
  procData,
  procUploadedAt = null,
  slotData,
  kmsReports,
  acData,
  filters = {},
  referenceDate = new Date(),
  unit = 'MT',
  centerRegistry = null,
}) {
  const refDay = new Date(referenceDate);
  refDay.setHours(0, 0, 0, 0);
  const asOnYmd = normalizeCategoryDateYmd(refDay);

  const staffLookup = buildStaffLookup();
  const r2tLookup = parseReadyToTransportRows(kmsReports);

  // Build procurement lookup from procData (Qtl -> MT)
  const procLookup = new Map();
  if (Array.isArray(procData)) {
    procData.forEach((row) => {
      if (!row) return;
      const code = Array.isArray(row)
        ? String(row[0] || '').trim()
        : String(row.center_code || row.pc_id || '').trim();
      if (!code) return;
      const totalQtl = Array.isArray(row)
        ? parseNumber(row[2] || row[18] || 0) || 0
        : parseNumber(row.total_quantity_qtl || row.total_quantity || 0) || 0;
      const packedQtl = Array.isArray(row)
        ? parseNumber(row[3] || 0) || 0
        : parseNumber(row.packed_qtl || 0) || 0;
      const transportedQtl = Array.isArray(row)
        ? parseNumber(row[6] || row[8] || 0) || 0
        : parseNumber(row.transported_qtl || 0) || 0;
      const acQtl = Array.isArray(row)
        ? parseNumber(row[9] || 0) || 0
        : parseNumber(row.ac_qtl || 0) || 0;
      const farmers = Array.isArray(row)
        ? parseInt(String(row[7] || '0').replace(/,/g, ''), 10) || 0
        : parseInt(row.total_farmers || 0, 10) || 0;

      const cur = procLookup.get(code) || { procuredQtl: 0, packedQtl: 0, transportedQtl: 0, acQtl: 0, farmers: 0 };
      cur.procuredQtl += totalQtl;
      cur.packedQtl += packedQtl;
      cur.transportedQtl += transportedQtl;
      cur.acQtl += acQtl;
      cur.farmers += farmers;
      procLookup.set(code, cur);
    });
  }

  // Build slot lookup
  const slotLookup = new Map();
  if (Array.isArray(slotData)) {
    slotData.forEach((c) => {
      if (!c) return;
      const pcId = String(c.pc_id || '').trim();
      if (!pcId) return;
      const slots = Array.isArray(c.slots) ? c.slots : [];
      slotLookup.set(pcId, { centerName: c.center_name, slots });
    });
  }

  // Build Acceptance Note (स्वीकृति पत्रक) lookup from manual upload OR fresher live source
  const centerTypeLookup = parseCenterTypeProcRows(kmsReports);
  const preferLiveProc = procLookup.size > 0 && isProcNewerThanKms(procUploadedAt, kmsReports);
  const kmsIsSameDay = isKmsFromDate(kmsReports, asOnYmd);
  const acLookup = new Map();
  if (Array.isArray(acData) && acData.length > 0) {
    acData.forEach((row) => {
      if (!row) return;
      const { code } = getCenterDetails(row);
      if (!code) return;
      const acQtl = extractQuantity(row, ['accept qty', 'ac quantity', 'accepted quantity', 'स्वीकृत', 'स्वीकृति']);
      acLookup.set(code, (acLookup.get(code) || 0) + (acQtl / 10));
    });
  } else if (preferLiveProc) {
    procLookup.forEach((val, code) => {
      acLookup.set(code, val.acQtl / 10);
    });
  } else if (centerTypeLookup.size > 0) {
    centerTypeLookup.forEach((val, code) => {
      acLookup.set(code, val.acQtl / 10);
    });
  } else if (procLookup.size > 0) {
    procLookup.forEach((val, code) => {
      acLookup.set(code, val.acQtl / 10);
    });
  }

  // Gather union of all known center codes (omit unpopulated PROV-* placeholders)
  const staticCodes = Object.keys(CENTER_CATEGORIES).filter((id) => !id.startsWith('PROV-'));
  const allCodes = new Set([
    ...staticCodes,
    ...Object.keys(centerRegistry?.centres || {}),
    ...procLookup.keys(),
    ...slotLookup.keys(),
    ...r2tLookup.keys(),
    ...centerTypeLookup.keys(),
  ]);

  const centers = [];
  allCodes.forEach((pcId) => {
    const mapped = CENTER_CATEGORIES[pcId];
    const staff = staffLookup.get(pcId) || null;
    const slotInfo = slotLookup.get(pcId);
    const procInfo = procLookup.get(pcId);
    const r2tInfo = r2tLookup.get(pcId);
    const centerTypeInfo = centerTypeLookup.get(pcId);

    const catProfile = resolveCenterCategoryAtDate(pcId, asOnYmd, centerRegistry, CENTER_CATEGORIES);
    const isUnknownInRegistry = !mapped && !centerRegistry?.centres?.[pcId];
    const fallbackPortalCategory =
      isUnknownInRegistry && centerTypeInfo?.portalCategoriesPresent?.length === 1
        ? centerTypeInfo.portalCategoriesPresent[0]
        : null;

    const name = (catProfile.name !== pcId ? catProfile.name : '') || mapped?.name || slotInfo?.centerName || staff?.center_name || pcId;
    const category = fallbackPortalCategory || catProfile.category || getCenterCategory(pcId);
    const tehsil = staff?.tehsil || (pcId.startsWith('PROV') ? 'Ghoradongri' : 'Betul');

    // Authoritative quantities (in MT internally) — prefer procurement_live when fresher than kms_reports
    const useFreshProc = preferLiveProc && Boolean(procInfo);
    const procuredMT = procInfo ? procInfo.procuredQtl / 10 : (r2tInfo?.procuMT || 0);
    const packedMT = useFreshProc
      ? procInfo.packedQtl / 10
      : (r2tInfo ? r2tInfo.packMT : (procInfo ? procInfo.packedQtl / 10 : 0));
    const bags = r2tInfo ? r2tInfo.bags : Math.round(packedMT * 25);
    const farmersBilled = centerTypeInfo ? centerTypeInfo.farmers : (r2tInfo ? r2tInfo.farmers : (procInfo?.farmers || 0));
    const todayPackMT = kmsIsSameDay && r2tInfo ? r2tInfo.todayPackMT : 0;
    const unpackedMT = useFreshProc
      ? Math.max(0, procuredMT - packedMT)
      : (r2tInfo ? r2tInfo.unpackedMT : Math.max(0, procuredMT - packedMT));
    const tcHcMT = useFreshProc
      ? procInfo.transportedQtl / 10
      : (centerTypeInfo
        ? centerTypeInfo.tcHcQtl / 10
        : (procInfo ? procInfo.transportedQtl / 10 : 0));
    const totalR2tMT = useFreshProc
      ? procInfo.packedQtl / 10
      : (centerTypeInfo ? centerTypeInfo.r2tQtl / 10 : packedMT);
    const r2tMT = useFreshProc
      ? Math.max(0, totalR2tMT - tcHcMT)
      : (centerTypeInfo
        ? Math.max(0, totalR2tMT - tcHcMT)
        : (r2tInfo ? r2tInfo.r2tMT : Math.max(0, packedMT - tcHcMT)));
    const liftedMT = useFreshProc
      ? tcHcMT
      : (centerTypeInfo ? tcHcMT : Math.max(0, packedMT - r2tMT));
    const centerTypeProcMT = useFreshProc
      ? procuredMT
      : (centerTypeInfo ? centerTypeInfo.procQtl / 10 : procuredMT);
    const acceptedMT = acLookup.get(pcId) || 0;

    // Slot breakdown: Due (<= refDay) vs Upcoming (> refDay)
    const slots = slotInfo?.slots || [];
    const bookedFarmerIds = new Set();
    let bookedQtl = 0;
    let dueSlots = 0;
    let dueBookedQtl = 0;
    let todaySlots = 0;
    let todayBookedQtl = 0;
    let upcomingSlots = 0;
    let upcomingBookedQtl = 0;
    const slotsByDate = new Map();

    slots.forEach((s) => {
      if (s.farmer_id) bookedFarmerIds.add(String(s.farmer_id));
      const qtl = parseNumber(s.upaj_qtl) || 0;
      bookedQtl += qtl;
      const dt = parseSlotDateStr(s.booking_date);
      const dateStr = s.booking_date || 'Unknown';
      const entry = slotsByDate.get(dateStr) || {
        date: dateStr,
        ts: dt ? dt.getTime() : 0,
        slots: 0,
        qtyMT: 0,
        bucket: 'due',
      };
      entry.slots += 1;
      entry.qtyMT += qtl / 10;

      if (dt) {
        if (dt.getTime() < refDay.getTime()) {
          dueSlots += 1;
          dueBookedQtl += qtl;
          entry.bucket = 'past';
        } else if (dt.getTime() === refDay.getTime()) {
          dueSlots += 1;
          dueBookedQtl += qtl;
          todaySlots += 1;
          todayBookedQtl += qtl;
          entry.bucket = 'today';
        } else {
          upcomingSlots += 1;
          upcomingBookedQtl += qtl;
          entry.bucket = 'upcoming';
        }
      } else {
        dueSlots += 1;
        dueBookedQtl += qtl;
      }

      slotsByDate.set(dateStr, entry);
    });

    const bookedMT = bookedQtl / 10;
    const dueBookedMT = dueBookedQtl / 10;
    const todayBookedMT = todayBookedQtl / 10;
    const upcomingBookedMT = upcomingBookedQtl / 10;

    const dueConversionPct = dueBookedMT > 0 ? (procuredMT / dueBookedMT) * 100 : null;
    const overallConversionPct = bookedMT > 0 ? (procuredMT / bookedMT) * 100 : null;
    const packingPct = procuredMT > 0 ? (packedMT / procuredMT) * 100 : null;
    const avgQtyPerSlotMT = slots.length > 0 ? bookedMT / slots.length : null;
    const avgQtyPerFarmerMT = farmersBilled > 0 ? procuredMT / farmersBilled : null;
    const bookedFarmers = bookedFarmerIds.size || slots.length;
    const farmerConversionPct = dueSlots > 0 ? (farmersBilled / dueSlots) * 100 : null;

    // Bottleneck flags derived strictly from verifiable facts
    const flags = [];
    if (procuredMT <= 0 && dueBookedMT > 0) {
      flags.push({ id: 'zero_proc', label: '0 MT Procured (Slots Due)', level: 'critical' });
    }
    if (r2tMT >= 50) {
      flags.push({ id: 'r2t_high', label: `High Pending Transport (${r2tMT.toFixed(1)} MT)`, level: r2tMT >= 100 ? 'critical' : 'warning' });
    } else if (r2tMT > 0) {
      flags.push({ id: 'r2t_open', label: `Pending Transport (${r2tMT.toFixed(1)} MT)`, level: 'info' });
    }
    if (unpackedMT >= 10) {
      flags.push({ id: 'unpacked_high', label: `Unpacked Stock (${unpackedMT.toFixed(1)} MT)`, level: 'warning' });
    } else if (unpackedMT > 0) {
      flags.push({ id: 'unpacked_low', label: `Unpacked (${unpackedMT.toFixed(1)} MT)`, level: 'anomaly' });
    }
    if (procuredMT > 0 && dueConversionPct !== null && dueConversionPct < 25) {
      flags.push({ id: 'low_conv', label: `Low Slot Conv. (${dueConversionPct.toFixed(0)}%)`, level: 'warning' });
    }

    let healthStatus = 'ok';
    if (flags.some((f) => f.level === 'critical')) healthStatus = 'critical';
    else if (flags.some((f) => f.level === 'warning')) healthStatus = 'warning';
    else if (procuredMT === 0 && bookedMT === 0) healthStatus = 'idle';

    const hist = HISTORICAL_BY_PC2026[pcId] || null;
    const prevYearMT = hist ? hist.procuredMT2025 : null;
    const prevYearFarmers = hist ? hist.farmers2025 : null;
    const yoyDiffMT = prevYearMT !== null ? procuredMT - prevYearMT : null;
    const yoyPct = prevYearMT > 0 ? ((procuredMT - prevYearMT) / prevYearMT) * 100 : null;
    const progressVsPrevPct = prevYearMT > 0 ? (procuredMT / prevYearMT) * 100 : null;

    centers.push({
      pcId,
      pcId2025: hist?.pcId2025 || null,
      society2025: hist?.society2025 || null,
      location2025: hist?.location2025 || null,
      matchStatus: hist?.matchStatus || 'unmatched',
      matchNote: hist?.matchNote || null,
      name,
      shortName: shortCenterLabel(name, pcId),
      category,
      initialCategory: catProfile.initialCategory,
      isConvertedAtDate: catProfile.isConvertedAtDate,
      activeTransition: catProfile.activeTransition,
      conversionHistory: catProfile.history,
      tehsil,
      godown: catProfile.godown || mapped?.godown || staff?.location || null,
      mappedGodowns:
        (catProfile.mappedGodowns && catProfile.mappedGodowns.length > 0
          ? catProfile.mappedGodowns
          : mapped?.mappedGodowns) || [],
      isPortalSplit: Boolean(centerTypeInfo?.isPortalSplit),
      portalCategoriesPresent: centerTypeInfo?.portalCategoriesPresent || [],
      byPortalType: centerTypeInfo?.byPortalType || null,
      staff,
      procuredMT,
      packedMT,
      todayPackMT,
      unpackedMT,
      r2tMT,
      liftedMT,
      tcHcMT,
      totalR2tMT,
      centerTypeProcMT,
      acceptedMT,
      bags,
      farmersBilled,
      bookedFarmers,
      farmerConversionPct,
      totalSlots: slots.length,
      bookedMT,
      dueSlots,
      dueBookedMT,
      todaySlots,
      todayBookedMT,
      upcomingSlots,
      upcomingBookedMT,
      dueConversionPct,
      overallConversionPct,
      packingPct,
      avgQtyPerSlotMT,
      avgQtyPerFarmerMT,
      prevYearMT,
      prevYearFarmers,
      yoyDiffMT,
      yoyPct,
      progressVsPrevPct,
      flags,
      healthStatus,
      hasBottleneck: flags.some((f) => f.level === 'critical' || f.level === 'warning'),
      slotsByDate: Array.from(slotsByDate.values()).sort((a, b) => a.ts - b.ts),
      slots,
    });
  });

  // Compute district-wide YoY ranks and contribution shares across all centers
  const totalDistCurrMT = centers.reduce((s, c) => s + c.procuredMT, 0);
  const totalDistCurrFarmers = centers.reduce((s, c) => s + c.farmersBilled, 0);
  const totalDistPrevMT = HISTORICAL_2025_26_META.totalProcuredMT;
  const totalDistPrevFarmers = HISTORICAL_2025_26_META.totalFarmers;
  const districtYoy = {
    prevYearMT: totalDistPrevMT,
    prevYearFarmers: totalDistPrevFarmers,
    procuredMT: totalDistCurrMT,
    farmersBilled: totalDistCurrFarmers,
    yoyDiffMT: totalDistCurrMT - totalDistPrevMT,
    yoyPct: totalDistPrevMT > 0 ? ((totalDistCurrMT - totalDistPrevMT) / totalDistPrevMT) * 100 : 0,
    progressVsPrevPct: totalDistPrevMT > 0 ? (totalDistCurrMT / totalDistPrevMT) * 100 : 0,
  };
  const rank2026List = [...centers].sort((a, b) => b.procuredMT - a.procuredMT);
  const rank2025List = [...centers]
    .filter((c) => c.prevYearMT !== null)
    .sort((a, b) => b.prevYearMT - a.prevYearMT);
  const rank2026Map = new Map(rank2026List.map((c, idx) => [c.pcId, idx + 1]));
  const rank2025Map = new Map(rank2025List.map((c, idx) => [c.pcId, idx + 1]));

  centers.forEach((c) => {
    c.rank2026 = rank2026Map.get(c.pcId) || null;
    c.rank2025 = rank2025Map.get(c.pcId) || null;
    c.sharePct2026 = totalDistCurrMT > 0 ? (c.procuredMT / totalDistCurrMT) * 100 : 0;
    c.sharePct2025 = totalDistPrevMT > 0 && c.prevYearMT !== null ? (c.prevYearMT / totalDistPrevMT) * 100 : 0;
  });

  const presentPcIds = new Set(centers.map((c) => c.pcId));
  const yoyIntegrity = {
    historicalCount: HISTORICAL_2025_26_CENTERS.length,
    matchedCount: centers.filter((c) => c.pcId2025 !== null).length,
    unmatchedHistorical: HISTORICAL_2025_26_CENTERS.filter((h) => !presentPcIds.has(h.pcId2026)),
    unmatchedCurrent: centers.filter((c) => c.pcId2025 === null).map((c) => c.pcId),
    flaggedMappings: centers
      .filter((c) => c.matchStatus && c.matchStatus !== 'exact')
      .map((c) => ({ pcId: c.pcId, pcId2025: c.pcId2025, matchStatus: c.matchStatus, matchNote: c.matchNote })),
  };

  // Collect distinct filter options before filtering
  const availableTehsils = [...new Set(centers.map((c) => c.tehsil).filter(Boolean))].sort();

  // Apply filters
  const tehsilF = filters.tehsil || 'all';
  const categoryF = filters.category || 'all';
  const statusF = filters.status || 'all';
  const searchF = String(filters.search || '').trim().toLowerCase();

  const filteredCenters = centers.filter((c) => {
    if (tehsilF !== 'all' && c.tehsil !== tehsilF) return false;
    if (categoryF !== 'all' && c.category !== categoryF) return false;
    if (statusF === 'active' && c.procuredMT <= 0) return false;
    if (statusF === 'zero_proc' && !(c.procuredMT <= 0)) return false;
    if (statusF === 'r2t' && c.r2tMT <= 0) return false;
    if (statusF === 'unpacked' && c.unpackedMT <= 0) return false;
    if (statusF === 'bottleneck' && !c.hasBottleneck) return false;
    if (searchF) {
      const hay = `${c.pcId} ${c.name} ${c.tehsil} ${c.godown || ''} ${c.staff?.manager || ''} ${c.staff?.operator || ''}`.toLowerCase();
      if (!hay.includes(searchF)) return false;
    }
    return true;
  });

  const scopeCenters = centers.filter((c) => {
    if (tehsilF !== 'all' && c.tehsil !== tehsilF) return false;
    return true;
  });

  // Aggregate district/tehsil executive KPIs (unaffected by status/search/category pills)
  const mult = unit === 'MT' ? 1 : 10;
  const toUnit = (mt) => Math.round(mt * mult * 100) / 100;

  const summary = scopeCenters.reduce(
    (acc, c) => {
      acc.totalCenters += 1;
      if (c.procuredMT > 0) acc.activeProcuringCenters += 1;
      if (c.totalSlots > 0) acc.centersWithSlots += 1;
      if (c.procuredMT <= 0 && c.dueBookedMT > 0) acc.zeroProcWithDueSlots += 1;
      acc.procuredMT += c.procuredMT;
      acc.packedMT += c.packedMT;
      acc.todayPackMT += c.todayPackMT;
      acc.unpackedMT += c.unpackedMT;
      acc.r2tMT += c.r2tMT;
      acc.liftedMT += c.liftedMT;
      acc.tcHcMT += c.tcHcMT || 0;
      acc.totalR2tMT += c.totalR2tMT || 0;
      acc.procuredForAcMT += c.centerTypeProcMT || 0;
      acc.acceptedMT += c.acceptedMT || 0;
      acc.bags += c.bags;
      acc.farmersBilled += c.farmersBilled;
      acc.bookedFarmers += c.bookedFarmers;
      acc.totalSlots += c.totalSlots;
      acc.bookedMT += c.bookedMT;
      acc.dueSlots += c.dueSlots;
      acc.dueBookedMT += c.dueBookedMT;
      acc.todaySlots += c.todaySlots;
      acc.todayBookedMT += c.todayBookedMT;
      acc.upcomingSlots += c.upcomingSlots;
      acc.upcomingBookedMT += c.upcomingBookedMT;
      acc.prevYearMT += c.prevYearMT || 0;
      acc.prevYearFarmers += c.prevYearFarmers || 0;
      return acc;
    },
    {
      totalCenters: 0,
      activeProcuringCenters: 0,
      centersWithSlots: 0,
      zeroProcWithDueSlots: 0,
      procuredMT: 0,
      packedMT: 0,
      todayPackMT: 0,
      unpackedMT: 0,
      r2tMT: 0,
      liftedMT: 0,
      tcHcMT: 0,
      totalR2tMT: 0,
      procuredForAcMT: 0,
      acceptedMT: 0,
      bags: 0,
      farmersBilled: 0,
      bookedFarmers: 0,
      totalSlots: 0,
      bookedMT: 0,
      dueSlots: 0,
      dueBookedMT: 0,
      todaySlots: 0,
      todayBookedMT: 0,
      upcomingSlots: 0,
      upcomingBookedMT: 0,
      prevYearMT: 0,
      prevYearFarmers: 0,
    }
  );

  summary.dueConversionPct = summary.dueBookedMT > 0 ? (summary.procuredMT / summary.dueBookedMT) * 100 : 0;
  summary.overallConversionPct = summary.bookedMT > 0 ? (summary.procuredMT / summary.bookedMT) * 100 : 0;
  summary.packingPct = summary.procuredMT > 0 ? (summary.packedMT / summary.procuredMT) * 100 : 0;
  summary.r2tSharePct = summary.packedMT > 0 ? (summary.r2tMT / summary.packedMT) * 100 : 0;
  summary.hasCenterTypeData = centerTypeLookup.size > 0 || summary.tcHcMT > 0;
  summary.acVsTransportPct = summary.tcHcMT > 0 ? (summary.acceptedMT * 100) / summary.tcHcMT : 0;
  summary.acVsProcuredPct = summary.procuredForAcMT > 0 ? (summary.acceptedMT * 100) / summary.procuredForAcMT : 0;
  summary.overallTransportVsR2tPct = summary.totalR2tMT > 0 ? (summary.tcHcMT * 100) / summary.totalR2tMT : 0;
  summary.overallTransportVsProcPct = summary.procuredForAcMT > 0 ? (summary.tcHcMT * 100) / summary.procuredForAcMT : 0;
  summary.avgQtyPerSlotMT = summary.totalSlots > 0 ? summary.bookedMT / summary.totalSlots : 0;
  summary.avgQtyPerFarmerMT = summary.farmersBilled > 0 ? summary.procuredMT / summary.farmersBilled : 0;
  summary.farmerConversionPct = summary.dueSlots > 0 ? (summary.farmersBilled / summary.dueSlots) * 100 : 0;
  summary.yoyDiffMT = summary.procuredMT - summary.prevYearMT;
  summary.yoyPct = summary.prevYearMT > 0 ? (summary.yoyDiffMT / summary.prevYearMT) * 100 : 0;
  summary.progressVsPrevPct = summary.prevYearMT > 0 ? (summary.procuredMT / summary.prevYearMT) * 100 : 0;

  // Daily arrival trend across filtered centers (Due vs Today vs Upcoming)
  const dateAgg = new Map();
  filteredCenters.forEach((c) => {
    c.slotsByDate.forEach((d) => {
      const existing = dateAgg.get(d.date) || {
        date: d.date,
        label: d.ts ? formatDateKey(new Date(d.ts)) : d.date,
        ts: d.ts,
        pastQty: 0,
        todayQty: 0,
        upcomingQty: 0,
        totalQty: 0,
        slots: 0,
      };
      const val = d.qtyMT * mult;
      if (d.bucket === 'past') existing.pastQty += val;
      else if (d.bucket === 'today') existing.todayQty += val;
      else if (d.bucket === 'upcoming') existing.upcomingQty += val;
      else existing.pastQty += val;
      existing.totalQty += val;
      existing.slots += d.slots;
      dateAgg.set(d.date, existing);
    });
  });

  const dailyDemandTrend = Array.from(dateAgg.values())
    .sort((a, b) => a.ts - b.ts)
    .map((d) => ({
      ...d,
      pastQty: Math.round(d.pastQty * 10) / 10,
      todayQty: Math.round(d.todayQty * 10) / 10,
      upcomingQty: Math.round(d.upcomingQty * 10) / 10,
      totalQty: Math.round(d.totalQty * 10) / 10,
    }));

  // Variance comparison chart (top 10 centers by Booked Due + Procured)
  const centerVarianceChart = [...filteredCenters]
    .filter((c) => c.dueBookedMT > 0 || c.procuredMT > 0)
    .sort((a, b) => (b.procuredMT + b.dueBookedMT) - (a.procuredMT + a.dueBookedMT))
    .slice(0, 10)
    .map((c) => ({
      pcId: c.pcId,
      name: `${c.pcId.slice(-4)} · ${c.shortName.slice(0, 12)}`,
      dueBooked: toUnit(c.dueBookedMT),
      procured: toUnit(c.procuredMT),
      r2t: toUnit(c.r2tMT),
      unpacked: toUnit(c.unpackedMT),
    }));

  // Category breakdown (Society vs Godown — District/Tehsil scope)
  const categoryBreakdown = ['society', 'godown'].map((cat) => {
    const items = scopeCenters.filter((c) => c.category === cat);
    const procured = items.reduce((s, c) => s + c.procuredMT, 0);
    const packed = items.reduce((s, c) => s + c.packedMT, 0);
    const unpacked = items.reduce((s, c) => s + c.unpackedMT, 0);
    const r2t = items.reduce((s, c) => s + c.r2tMT, 0);
    const dueBooked = items.reduce((s, c) => s + c.dueBookedMT, 0);
    const booked = items.reduce((s, c) => s + c.bookedMT, 0);
    const accepted = items.reduce((s, c) => s + c.acceptedMT, 0);
    const tcHc = items.reduce((s, c) => s + (c.tcHcMT || 0), 0);
    const totalR2t = items.reduce((s, c) => s + (c.totalR2tMT || 0), 0);
    const procForTransport = items.reduce((s, c) => s + (c.centerTypeProcMT || 0), 0);
    const totalSlots = items.reduce((s, c) => s + c.totalSlots, 0);
    const farmersBilled = items.reduce((s, c) => s + c.farmersBilled, 0);
    const transportVsR2tPct = totalR2t > 0 ? (tcHc * 100) / totalR2t : 0;
    const transportVsProcPct = procForTransport > 0 ? (tcHc * 100) / procForTransport : 0;
    return {
      category: cat,
      labelHindi: cat === 'society' ? 'समिति स्तर (Society)' : 'गोदाम स्तर (Godown)',
      centers: items.length,
      active: items.filter((c) => c.procuredMT > 0).length,
      farmersBilled,
      procuredMT: procured,
      packedMT: packed,
      unpackedMT: unpacked,
      r2tMT: r2t,
      acceptedMT: accepted,
      hasAcData: acLookup.size > 0,
      hasCenterTypeData: centerTypeLookup.size > 0,
      tcHcMT: tcHc,
      totalR2tMT: totalR2t,
      procuredForTransportMT: procForTransport,
      transportVsR2tPct,
      transportVsProcPct,
      dueBookedMT: dueBooked,
      bookedMT: booked,
      totalSlots,
      avgQtyPerSlotMT: totalSlots > 0 ? booked / totalSlots : 0,
      convPct: dueBooked > 0 ? (procured / dueBooked) * 100 : 0,
    };
  });

  const topAvgSlotCenters = [...filteredCenters]
    .filter((c) => c.totalSlots > 0 && c.avgQtyPerSlotMT !== null)
    .sort((a, b) => b.avgQtyPerSlotMT - a.avgQtyPerSlotMT)
    .slice(0, 6);

  // Actionable Exception Queues
  const exceptions = {
    zeroProcCenters: filteredCenters
      .filter((c) => c.procuredMT <= 0 && c.dueBookedMT > 0)
      .sort((a, b) => b.dueBookedMT - a.dueBookedMT),
    r2tBacklogCenters: filteredCenters
      .filter((c) => c.r2tMT > 0)
      .sort((a, b) => b.r2tMT - a.r2tMT),
    unpackedCenters: filteredCenters
      .filter((c) => c.unpackedMT > 0)
      .sort((a, b) => b.unpackedMT - a.unpackedMT),
  };

  // Tehsil-wise Farmer Registration cross-referenced with active procurement
  const tehsilRows = FARMER_REGISTRATION_2026.tehsils.map((t) => {
    const matchingCenters = centers.filter(
      (c) => String(c.tehsil || '').toLowerCase() === t.tehsilEn.toLowerCase()
    );
    const activeCenters = matchingCenters.filter((c) => c.procuredMT > 0).length;
    const farmersBilled = matchingCenters.reduce((s, c) => s + (c.farmersBilled || 0), 0);
    const bookedFarmers = matchingCenters.reduce((s, c) => s + (c.bookedFarmers || 0), 0);
    const procuredMT = matchingCenters.reduce((s, c) => s + (c.procuredMT || 0), 0);
    const bookedMT = matchingCenters.reduce((s, c) => s + (c.bookedMT || 0), 0);
    const salePct = t.paddyReg > 0 ? (farmersBilled / t.paddyReg) * 100 : 0;
    const avgAreaHa = t.totalReg > 0 ? t.areaHa / t.totalReg : 0;
    return {
      ...t,
      centersCount: matchingCenters.length,
      activeCenters,
      farmersBilled,
      bookedFarmers,
      procuredMT,
      bookedMT,
      salePct,
      avgAreaHa,
    };
  });

  const activeRegFilter =
    tehsilF && tehsilF !== 'all'
      ? tehsilRows.find((r) => r.tehsilEn.toLowerCase() === String(tehsilF).toLowerCase())
      : null;

  const totalBilledAll = centers.reduce((s, c) => s + (c.farmersBilled || 0), 0);
  const totalBookedFarmersAll = centers.reduce((s, c) => s + (c.bookedFarmers || 0), 0);
  const totalProcuredAll = centers.reduce((s, c) => s + (c.procuredMT || 0), 0);

  const registration = {
    season: FARMER_REGISTRATION_2026.season,
    totals: {
      ...FARMER_REGISTRATION_2026.totals,
      farmersBilled: totalBilledAll,
      bookedFarmers: totalBookedFarmersAll,
      procuredMT: totalProcuredAll,
      salePct:
        FARMER_REGISTRATION_2026.totals.paddyReg > 0
          ? (totalBilledAll / FARMER_REGISTRATION_2026.totals.paddyReg) * 100
          : 0,
    },
    filtered: activeRegFilter
      ? {
          paddyReg: activeRegFilter.paddyReg,
          totalReg: activeRegFilter.totalReg,
          areaHa: activeRegFilter.areaHa,
          farmersBilled: activeRegFilter.farmersBilled,
          salePct: activeRegFilter.salePct,
        }
      : {
          paddyReg: FARMER_REGISTRATION_2026.totals.paddyReg,
          totalReg: FARMER_REGISTRATION_2026.totals.totalReg,
          areaHa: FARMER_REGISTRATION_2026.totals.areaHa,
          farmersBilled: totalBilledAll,
          salePct:
            FARMER_REGISTRATION_2026.totals.paddyReg > 0
              ? (totalBilledAll / FARMER_REGISTRATION_2026.totals.paddyReg) * 100
              : 0,
        },
    tehsils: tehsilRows,
  };

  const portalDiscrepancies = detectPortalCategoryDiscrepancies(
    kmsReports,
    centerRegistry,
    asOnYmd,
    CENTER_CATEGORIES
  );

  return {
    centers: filteredCenters,
    allCentersCount: centers.length,
    asOnYmd,
    portalDiscrepancies,
    availableTehsils,
    summary,
    registration,
    districtYoy,
    yoyIntegrity,
    historicalMeta: HISTORICAL_2025_26_META,
    dailyDemandTrend,
    centerVarianceChart,
    categoryBreakdown,
    topAvgSlotCenters,
    exceptions,
  };
}
