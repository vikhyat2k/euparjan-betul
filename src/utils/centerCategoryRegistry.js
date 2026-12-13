import { CENTER_CATEGORIES } from '../constants/centerMapping.js';

export const VALID_CENTER_CATEGORIES = ['society', 'godown', 'mandi'];

const MONTH_MAP = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function toLocalYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Normalizes a Date, ISO string/timestamp, DD/MM/YYYY, or DD-MMM-YYYY string to YYYY-MM-DD.
 */
export function normalizeCategoryDateYmd(dateInput, fallbackYmd = null) {
  const defaultYmd =
    fallbackYmd && /^\d{4}-\d{2}-\d{2}$/.test(String(fallbackYmd))
      ? String(fallbackYmd)
      : toLocalYmd(new Date());

  if (dateInput === null || dateInput === undefined || dateInput === '') {
    return defaultYmd;
  }

  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? defaultYmd : toLocalYmd(dateInput);
  }

  const raw = String(dateInput).trim();
  if (!raw) return defaultYmd;

  // Match leading YYYY-MM-DD (including ISO timestamps like 2026-12-16T23:45:00+05:30)
  const isoLead = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (isoLead) {
    return `${isoLead[1]}-${isoLead[2]}-${isoLead[3]}`;
  }

  // Match DD/MM/YYYY or D-M-YYYY
  const dmy = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${month}-${day}`;
  }

  // Match D-MMM-YYYY (e.g., 3-Dec-2026)
  const mmm = raw.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,4})[-\s/](\d{2,4})$/);
  if (mmm) {
    const day = mmm[1].padStart(2, '0');
    const month = MONTH_MAP[mmm[2].toLowerCase()];
    const year = mmm[3].length === 2 ? `20${mmm[3]}` : mmm[3];
    if (month) return `${year}-${month}-${day}`;
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return toLocalYmd(parsed);
  }

  return defaultYmd;
}

/**
 * Builds an untouched baseline registry from static center defaults with zero transitions.
 */
export function createBaselineRegistry(fallbackCategories = CENTER_CATEGORIES) {
  const centres = {};
  for (const [pcId, info] of Object.entries(fallbackCategories || {})) {
    const cleanId = String(pcId || '').trim();
    if (!cleanId) continue;
    centres[cleanId] = {
      pcId: cleanId,
      name: String(info?.name || cleanId).trim(),
      initialCategory: VALID_CENTER_CATEGORIES.includes(info?.category) ? info.category : 'society',
      initialGodown: info?.godown ? String(info.godown).trim() : '',
      initialMappedGodowns: Array.isArray(info?.mappedGodowns) ? info.mappedGodowns : [],
    };
  }
  return {
    schemaVersion: 1,
    season: 'KMS 2026-27',
    updatedAt: null,
    centres,
    transitions: [],
  };
}

/**
 * Normalizes any loaded or cached registry object (including IndexedDB single-element wrapper).
 */
export function normalizeRegistry(rawInput, fallbackCategories = CENTER_CATEGORIES) {
  const baseline = createBaselineRegistry(fallbackCategories);
  const raw = Array.isArray(rawInput) ? rawInput[0] : rawInput;
  if (!raw || typeof raw !== 'object') return baseline;

  const centres = { ...baseline.centres };
  if (raw.centres && typeof raw.centres === 'object') {
    for (const [key, val] of Object.entries(raw.centres)) {
      const pcId = String(val?.pcId || key || '').trim();
      if (!pcId) continue;
      const fb = centres[pcId] || {};
      centres[pcId] = {
        pcId,
        name: String(val?.name || fb.name || pcId).trim(),
        initialCategory: VALID_CENTER_CATEGORIES.includes(val?.initialCategory)
          ? val.initialCategory
          : (fb.initialCategory || 'society'),
        initialGodown: String(val?.initialGodown ?? fb.initialGodown ?? '').trim(),
        initialMappedGodowns: Array.isArray(val?.initialMappedGodowns)
          ? val.initialMappedGodowns
          : (fb.initialMappedGodowns || []),
      };
    }
  }

  const transitions = Array.isArray(raw.transitions)
    ? raw.transitions
        .filter((t) => t && t.id && t.pcId && VALID_CENTER_CATEGORIES.includes(t.newCategory))
        .map((t) => ({
          ...t,
          pcId: String(t.pcId).trim(),
          effectiveDate: normalizeCategoryDateYmd(t.effectiveDate),
          status: t.status === 'voided' ? 'voided' : 'active',
        }))
    : [];

  return {
    schemaVersion: Number(raw.schemaVersion) || 1,
    season: String(raw.season || baseline.season),
    updatedAt: raw.updatedAt || null,
    centres,
    transitions,
  };
}

function compareTransitionsAsc(a, b) {
  const dateCmp = String(a.effectiveDate || '').localeCompare(String(b.effectiveDate || ''));
  if (dateCmp !== 0) return dateCmp;
  const recCmp = String(a.recordedAt || '').localeCompare(String(b.recordedAt || ''));
  if (recCmp !== 0) return recCmp;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

/**
 * Resolves the effective operational category and warehouse routes of a center on dateInput.
 */
export function resolveCenterCategoryAtDate(
  pcId,
  dateInput = null,
  registry = null,
  fallbackCategories = CENTER_CATEGORIES
) {
  const cleanId = String(pcId || '').trim();
  const targetYmd = normalizeCategoryDateYmd(dateInput);
  const norm = registry && registry.centres && Array.isArray(registry.transitions)
    ? registry
    : normalizeRegistry(registry, fallbackCategories);

  const fb = fallbackCategories?.[cleanId] || {};
  const centreMeta = norm.centres?.[cleanId] || {
    pcId: cleanId,
    name: String(fb.name || cleanId).trim(),
    initialCategory: VALID_CENTER_CATEGORIES.includes(fb.category) ? fb.category : 'society',
    initialGodown: String(fb.godown || '').trim(),
    initialMappedGodowns: Array.isArray(fb.mappedGodowns) ? fb.mappedGodowns : [],
  };

  const allForCenter = (norm.transitions || [])
    .filter((t) => t && String(t.pcId).trim() === cleanId)
    .sort(compareTransitionsAsc);

  const activeUpToDate = allForCenter.filter(
    (t) => t.status !== 'voided' && String(t.effectiveDate || '') <= targetYmd
  );

  if (activeUpToDate.length === 0) {
    return {
      pcId: cleanId,
      name: centreMeta.name || cleanId,
      category: centreMeta.initialCategory || 'society',
      godown: centreMeta.initialGodown || '',
      mappedGodowns: centreMeta.initialMappedGodowns || [],
      initialCategory: centreMeta.initialCategory || 'society',
      isConvertedAtDate: false,
      activeTransition: null,
      history: allForCenter,
    };
  }

  const latest = activeUpToDate[activeUpToDate.length - 1];
  const resolvedGodown =
    latest.newCategory === 'godown'
      ? (latest.relatedGodown || centreMeta.initialGodown || '')
      : (latest.relatedGodown || '');

  const resolvedMapped =
    latest.newCategory === 'society'
      ? (Array.isArray(latest.mappedGodowns) && latest.mappedGodowns.length > 0
          ? latest.mappedGodowns
          : (centreMeta.initialMappedGodowns || []))
      : (Array.isArray(latest.mappedGodowns) ? latest.mappedGodowns : []);

  return {
    pcId: cleanId,
    name: latest.centerName || centreMeta.name || cleanId,
    category: latest.newCategory,
    godown: resolvedGodown,
    mappedGodowns: resolvedMapped,
    initialCategory: centreMeta.initialCategory || 'society',
    isConvertedAtDate: latest.newCategory !== (centreMeta.initialCategory || 'society'),
    activeTransition: latest,
    history: allForCenter,
  };
}

/**
 * Resolves the active center category state immediately before inserting a transition on effectiveDateYmd.
 */
export function getCategoryAtImmediatePriorDate(
  pcId,
  effectiveDateYmd,
  registry = null,
  fallbackCategories = CENTER_CATEGORIES
) {
  return resolveCenterCategoryAtDate(pcId, effectiveDateYmd, registry, fallbackCategories);
}

/**
 * Compares live eUparjan CenterTypeWise report buckets (G vs S) against the authorized registry
 * without ever mutating registry data.
 */
export function detectPortalCategoryDiscrepancies(
  kmsReports,
  registry = null,
  asOnYmd = null,
  fallbackCategories = CENTER_CATEGORIES
) {
  const targetYmd = normalizeCategoryDateYmd(asOnYmd);
  const norm = normalizeRegistry(registry, fallbackCategories);
  const byCenter = new Map();

  const parseNum = (val) => parseFloat(String(val ?? '0').replace(/,/g, '').trim()) || 0;
  const sources = [
    { type: 'godown', rows: kmsReports?.reports?.center_type_godown?.rows },
    { type: 'society', rows: kmsReports?.reports?.center_type_society?.rows },
  ];

  for (const { type, rows } of sources) {
    if (!Array.isArray(rows)) continue;
    const seenSourceIds = new Set();
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 7) continue;
      const nameIdx = r.findIndex((c) => /(\d{8})$/.test(String(c || '').trim()));
      if (nameIdx === -1 || r.length <= nameIdx + 5) continue;
      const match = String(r[nameIdx]).trim().match(/(\d{8})$/);
      const pcId = match[1];
      if (seenSourceIds.has(pcId)) continue;
      seenSourceIds.add(pcId);

      const cur = byCenter.get(pcId) || {
        pcId,
        rawName: String(r[nameIdx]).replace(/(\d{8})$/, '').replace(/[-,\s]+$/, '').trim(),
        portalTypes: [],
        byPortalType: {},
      };
      if (!cur.portalTypes.includes(type)) cur.portalTypes.push(type);
      cur.byPortalType[type] = {
        farmers: parseInt(String(r[nameIdx + 1] || '0').replace(/,/g, ''), 10) || 0,
        procQtl: parseNum(r[nameIdx + 2]),
        r2tQtl: parseNum(r[nameIdx + 3]),
        tcHcQtl: parseNum(r[nameIdx + 4]),
        acQtl: parseNum(r[nameIdx + 5]),
        rejectedQtl: parseNum(r[nameIdx + 6]),
      };
      byCenter.set(pcId, cur);
    }
  }

  const discrepancies = [];
  for (const [pcId, item] of byCenter.entries()) {
    const resolved = resolveCenterCategoryAtDate(pcId, targetYmd, norm, fallbackCategories);
    const hasRecordedTransition = resolved.history.some((t) => t.status !== 'voided');

    if (item.portalTypes.length > 1) {
      if (!hasRecordedTransition) {
        discrepancies.push({
          type: 'SPLIT_ON_PORTAL',
          pcId,
          centerName: resolved.name !== pcId ? resolved.name : (item.rawName || pcId),
          registryCategory: resolved.category,
          portalTypes: item.portalTypes,
          portalCategory: item.portalTypes.find((pt) => pt !== resolved.category) || item.portalTypes[0],
          suggestedNewCategory: resolved.category === 'godown' ? 'society' : 'godown',
          byPortalType: item.byPortalType,
        });
      }
      continue;
    }

    const singlePortalType = item.portalTypes[0];
    if (singlePortalType && singlePortalType !== resolved.category) {
      discrepancies.push({
        type: 'MOVED_ON_PORTAL',
        pcId,
        centerName: resolved.name !== pcId ? resolved.name : (item.rawName || pcId),
        registryCategory: resolved.category,
        portalTypes: item.portalTypes,
        portalCategory: singlePortalType,
        suggestedNewCategory: singlePortalType,
        byPortalType: item.byPortalType,
      });
    }
  }

  return discrepancies;
}
