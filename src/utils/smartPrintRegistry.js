/**
 * Pure registry constants, template presets, selection/reordering helpers,
 * page estimation, and localStorage persistence for Smart Print.
 */

export const SMART_PRINT_STORAGE_KEY = 'euparjan_smart_print_templates_v1';

export const MARGIN_PRESETS_MM = Object.freeze({
  narrow: 6,
  normal: 10,
  wide: 16,
});

export const DEFAULT_PRINT_SETTINGS = Object.freeze({
  orientation: 'landscape',
  paperSize: 'a4',
  margin: 'narrow',
  density: 'compact',
  orgName: 'District Manager, MPSCSC Betul',
  reportTitle: 'KMS 2026-27 Paddy Procurement Review Report',
  notes: '',
  funnelScope: 'split',
  includeHeader: true,
  includeCharts: true,
  includeTables: true,
  includeNotes: true,
  includeTimestamps: true,
  includePageNumbers: true,
});

export const SMART_PRINT_CATEGORIES = Object.freeze([
  {
    id: 'kpis',
    label: 'Executive KPIs',
    description: 'Headline district procurement, transport, AC note, packing, and slot metrics.',
  },
  {
    id: 'overview',
    label: 'Overview & Benchmarks',
    description: '7-stage procurement funnel, category split, gunny stock, and season target pace.',
  },
  {
    id: 'exceptions',
    label: 'Alerts & Exceptions',
    description: 'Critical bottleneck alerts, full action queues, and portal discrepancies.',
  },
  {
    id: 'operations',
    label: 'Operations Tables',
    description: 'Full 13-column center performance matrix and 8-column society transport ledger.',
  },
  {
    id: 'analytics',
    label: 'Charts & Slot Analytics',
    description: 'Slot utilization, daily load and variance charts, and slot reconciliation.',
  },
  {
    id: 'reference',
    label: 'Forecast & Reference',
    description: 'Pre-arrival forecasts, center momentum, calibration, YoY, and Tehsil registration.',
  },
]);

export const SMART_PRINT_ITEMS = Object.freeze([
  // Executive KPIs
  { id: 'kpi_procured', categoryId: 'kpis', label: 'Total Procured', kind: 'kpi', estWeight: 0.15 },
  { id: 'kpi_pending_r2t', categoryId: 'kpis', label: 'Pending for Transport (R2T)', kind: 'kpi', estWeight: 0.15 },
  { id: 'kpi_transport_pct', categoryId: 'kpis', label: 'Transported %', kind: 'kpi', estWeight: 0.15 },
  { id: 'kpi_ac_note', categoryId: 'kpis', label: 'AC Note & Acceptance', kind: 'kpi', estWeight: 0.15 },
  { id: 'kpi_packing', categoryId: 'kpis', label: 'Unpacked / Packing Status', kind: 'kpi', estWeight: 0.15 },
  { id: 'kpi_due_slot', categoryId: 'kpis', label: 'Payment Status (Paid vs Payable)', kind: 'kpi', estWeight: 0.15 },

  // Overview & Benchmarks
  { id: 'funnel', categoryId: 'overview', label: '7-Stage Procurement Funnel', kind: 'section', estWeight: 0.65 },
  { id: 'category_benchmark', categoryId: 'overview', label: 'Society vs Godown Benchmark', kind: 'section', estWeight: 0.55 },
  { id: 'gunny_summary', categoryId: 'overview', label: 'Gunny Bag Inventory Summary', kind: 'section', estWeight: 0.45 },
  { id: 'season_target', categoryId: 'overview', label: 'Season Target & Daily Pace', kind: 'section', estWeight: 0.35 },

  // Alerts & Exceptions
  { id: 'critical_alerts', categoryId: 'exceptions', label: 'Critical Alerts & Bottlenecks', kind: 'section', estWeight: 0.45 },
  { id: 'queue_zero_proc', categoryId: 'exceptions', label: 'Zero Procurement Centers Queue', kind: 'section', estWeight: 0.45 },
  { id: 'queue_r2t', categoryId: 'exceptions', label: 'R2T Backlog & Unpacked Stock Queue', kind: 'section', estWeight: 0.6 },
  { id: 'queue_unpacked', categoryId: 'exceptions', label: 'Unpacked Stock Queue', kind: 'section', estWeight: 0.45 },
  { id: 'portal_discrepancies', categoryId: 'exceptions', label: 'Portal vs AC Note Discrepancies', kind: 'section', estWeight: 0.45 },

  // Operations Tables
  { id: 'center_matrix', categoryId: 'operations', label: 'Center Performance Matrix (13-Col)', kind: 'table', estWeight: 1.2 },
  { id: 'transport_breakdown', categoryId: 'operations', label: 'Society Transportation Breakdown (8-Col)', kind: 'table', estWeight: 0.9 },

  // Charts & Slot Analytics
  { id: 'avg_slot', categoryId: 'analytics', label: 'Average Slot Utilization', kind: 'section', estWeight: 0.35 },
  { id: 'chart_daily_load', categoryId: 'analytics', label: 'Daily Procurement & Dispatch Load Chart', kind: 'chart', estWeight: 0.55 },
  { id: 'chart_variance', categoryId: 'analytics', label: 'Procurement vs Slot Variance Chart', kind: 'chart', estWeight: 0.55 },
  { id: 'slot_recon', categoryId: 'analytics', label: 'Slot Reconciliation Analytics', kind: 'section', estWeight: 0.55 },

  // Forecast & Reference
  { id: 'forecast_3d', categoryId: 'reference', label: '3-Day Pre-Arrival Forecast', kind: 'table', estWeight: 0.7 },
  { id: 'center_momentum', categoryId: 'reference', label: 'Center Momentum Index', kind: 'table', estWeight: 0.75 },
  { id: 'forecast_calibration', categoryId: 'reference', label: 'Forecast Calibration & Accuracy', kind: 'table', estWeight: 0.7 },
  { id: 'yoy_benchmark', categoryId: 'reference', label: 'Year-over-Year (YoY) Benchmark', kind: 'hybrid', estWeight: 0.85 },
  { id: 'registration_tehsil', categoryId: 'reference', label: 'Tehsil-wise Paddy Registration', kind: 'hybrid', estWeight: 0.85 },
]);

const ITEM_BY_ID = new Map(SMART_PRINT_ITEMS.map((item) => [item.id, item]));
const ALL_KPI_IDS = SMART_PRINT_ITEMS.filter((item) => item.categoryId === 'kpis').map((item) => item.id);

export const SMART_PRINT_TEMPLATES = Object.freeze([
  {
    id: 'executive_summary',
    name: 'Executive Summary',
    description: 'Headline KPIs, critical alerts, split 7-stage funnel (Society | Godown | Total), gunny, and season target.',
    itemIds: [...ALL_KPI_IDS, 'critical_alerts', 'funnel', 'gunny_summary', 'season_target'],
    settingsOverrides: { funnelScope: 'split' },
  },
  {
    id: 'kpi_report',
    name: 'KPI Report',
    description: 'Focused 1-2 page executive scorecard with all 6 KPIs, season target, and gunny summary.',
    itemIds: [...ALL_KPI_IDS, 'season_target', 'gunny_summary'],
    settingsOverrides: { funnelScope: 'split' },
  },
  {
    id: 'operational_performance',
    name: 'Operational Performance Report',
    description: 'KPIs, 13-col center performance matrix, and 8-col transport ledger (queues available in picker).',
    itemIds: [...ALL_KPI_IDS, 'center_matrix', 'transport_breakdown'],
    settingsOverrides: { funnelScope: 'split' },
  },
  {
    id: 'district_comparative',
    name: 'District-wise Comparative Report',
    description: 'Split 7-stage funnel (Society | Godown | Total), YoY benchmark, and Tehsil registration.',
    itemIds: ['funnel', 'yoy_benchmark', 'registration_tehsil'],
    settingsOverrides: { funnelScope: 'split' },
  },
  {
    id: 'complete_dashboard',
    name: 'Complete Dashboard Report',
    description: 'All 26 printable dashboard KPIs, sections, charts, and tables in executive order.',
    itemIds: SMART_PRINT_ITEMS.map((item) => item.id),
    settingsOverrides: { funnelScope: 'split' },
  },
  {
    id: 'custom',
    name: 'Custom Report',
    description: 'Empty/user-managed custom selection built from individual sections.',
    itemIds: [],
    settingsOverrides: {},
  },
]);

/**
 * Looks up a Smart Print registry item by ID.
 */
export function getItemById(id) {
  return ITEM_BY_ID.get(id) ?? null;
}

/**
 * Returns all Smart Print registry items belonging to a category in canonical order.
 */
export function getItemsByCategory(categoryId) {
  return SMART_PRINT_ITEMS.filter((item) => item.categoryId === categoryId);
}

function deduplicateValidIds(ids) {
  if (!Array.isArray(ids)) return [];
  const seen = new Set();
  const result = [];
  for (const id of ids) {
    if (typeof id === 'string' && ITEM_BY_ID.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Immutably moves an item in `order` from `fromIndex` to `toIndex`.
 */
export function reorderSelectedItems(order, fromIndex, toIndex) {
  if (!Array.isArray(order)) return [];
  const next = [...order];
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= next.length ||
    toIndex >= next.length ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Adds missing category items in canonical order or removes all items of a category.
 */
export function toggleCategorySelection(selectedIds, order, categoryId, shouldSelect) {
  const prevSelected = deduplicateValidIds(selectedIds);
  const prevOrder = deduplicateValidIds(order);
  const categoryItems = getItemsByCategory(categoryId);

  if (categoryItems.length === 0) {
    return { selectedIds: prevSelected, order: prevOrder };
  }

  const categoryIds = categoryItems.map((item) => item.id);
  const categorySet = new Set(categoryIds);

  if (!shouldSelect) {
    return {
      selectedIds: prevSelected.filter((id) => !categorySet.has(id)),
      order: prevOrder.filter((id) => !categorySet.has(id)),
    };
  }

  const nextSelected = [...prevSelected];
  const selectedSet = new Set(nextSelected);
  const nextOrder = [...prevOrder];
  const orderSet = new Set(nextOrder);

  for (const id of categoryIds) {
    if (!selectedSet.has(id)) {
      selectedSet.add(id);
      nextSelected.push(id);
    }
    if (!orderSet.has(id)) {
      orderSet.add(id);
      nextOrder.push(id);
    }
  }

  return { selectedIds: nextSelected, order: nextOrder };
}

/**
 * Resolves a predefined template ID or saved template object into selection, order, and merged settings.
 */
export function applyTemplate(templateOrId, currentSettings = DEFAULT_PRINT_SETTINGS) {
  const baseSettings = {
    ...DEFAULT_PRINT_SETTINGS,
    ...(currentSettings && typeof currentSettings === 'object' ? currentSettings : {}),
  };

  const template =
    typeof templateOrId === 'string'
      ? SMART_PRINT_TEMPLATES.find((t) => t.id === templateOrId) ?? null
      : templateOrId && typeof templateOrId === 'object'
        ? templateOrId
        : null;

  if (!template) {
    return { selectedIds: [], order: [], settings: baseSettings };
  }

  const rawOrder = template.order ?? template.selectedIds ?? template.itemIds ?? [];
  const rawSelected = template.selectedIds ?? template.order ?? template.itemIds ?? [];
  const order = deduplicateValidIds(rawOrder);
  const selectedIds = deduplicateValidIds(rawSelected);

  const settings = {
    ...baseSettings,
    ...(template.settings && typeof template.settings === 'object' ? template.settings : {}),
    ...(template.settingsOverrides && typeof template.settingsOverrides === 'object'
      ? template.settingsOverrides
      : {}),
  };

  return { selectedIds, order, settings };
}

/**
 * Filters ordered item IDs into visible registry item objects respecting chart/table visibility toggles.
 * Hybrid items (`yoy_benchmark`, `registration_tehsil`) stay visible when `includeTables` is false so their KPI cards still print.
 */
export function filterVisiblePrintItems(orderedSelectedIds, settings = DEFAULT_PRINT_SETTINGS) {
  const includeCharts = settings?.includeCharts !== false;
  const includeTables = settings?.includeTables !== false;
  const validIds = deduplicateValidIds(orderedSelectedIds);

  const visible = [];
  for (const id of validIds) {
    const item = ITEM_BY_ID.get(id);
    if (!item) continue;
    if (item.kind === 'chart' && !includeCharts) continue;
    if (item.kind === 'table' && !includeTables) continue;
    visible.push(item);
  }
  return visible;
}

/**
 * Coalesces consecutive `kpi` items into a single `kpi_grid` block while keeping other items separate.
 */
const PAIRABLE_GROUPS = [
  ['gunny_summary', 'season_target'],
  ['chart_daily_load', 'chart_variance'],
  ['avg_slot', 'slot_recon'],
];

function findPairKey(idA, idB) {
  if (!idA || !idB) return null;
  for (const [a, b] of PAIRABLE_GROUPS) {
    if ((idA === a && idB === b) || (idA === b && idB === a)) {
      return `${a}+${b}`;
    }
  }
  return null;
}

export function groupPrintBlocks(visibleItems) {
  if (!Array.isArray(visibleItems) || visibleItems.length === 0) return [];

  const blocks = [];
  let currentKpis = [];

  const flushKpis = () => {
    if (currentKpis.length > 0) {
      blocks.push({ type: 'kpi_grid', items: currentKpis });
      currentKpis = [];
    }
  };

  for (let i = 0; i < visibleItems.length; i++) {
    const item = visibleItems[i];
    if (!item || typeof item !== 'object') continue;
    if (item.kind === 'kpi') {
      currentKpis.push(item);
      continue;
    }
    flushKpis();
    const nextItem = visibleItems[i + 1];
    if (nextItem && nextItem.kind !== 'kpi' && findPairKey(item.id, nextItem.id)) {
      blocks.push({ type: 'pair_row', items: [item, nextItem] });
      i += 1;
      continue;
    }
    blocks.push({ type: 'item', item });
  }
  flushKpis();

  return blocks;
}

function getDynamicTableMultiplier(itemId, metrics) {
  if (!metrics || typeof metrics !== 'object') return 1;
  if (itemId === 'center_matrix' && Number(metrics.centerCount) > 20) {
    return Math.min(3.2, Number(metrics.centerCount) / 20);
  }
  if (itemId === 'transport_breakdown' && Number(metrics.transportCount) > 18) {
    return Math.min(2.6, Number(metrics.transportCount) / 18);
  }
  if ((itemId === 'queue_zero_proc' || itemId === 'queue_r2t' || itemId === 'queue_unpacked') && Number(metrics.queueCount) > 12) {
    return Math.min(2.2, Number(metrics.queueCount) / 12);
  }
  return 1;
}

/**
 * Estimates printable A4 page count from ordered selection, layout settings, and optional dataset metrics.
 */
export function estimateSmartPrintPages(orderedSelectedIds, settings = DEFAULT_PRINT_SETTINGS, metrics = {}) {
  const normalizedIds = Array.isArray(orderedSelectedIds)
    ? orderedSelectedIds.map((entry) => (typeof entry === 'string' ? entry : entry?.id))
    : [];

  const mergedSettings = { ...DEFAULT_PRINT_SETTINGS, ...(settings || {}) };
  const visibleItems = filterVisiblePrintItems(normalizedIds, mergedSettings);
  if (visibleItems.length === 0) return 0;

  const blocks = groupPrintBlocks(visibleItems);
  const isPortrait = mergedSettings.orientation === 'portrait';
  const isDetailed = mergedSettings.density === 'detailed';

  let totalWeight = 0;
  if (mergedSettings.includeHeader !== false) totalWeight += 0.2;
  if (mergedSettings.includeNotes !== false && String(mergedSettings.notes || '').trim()) {
    totalWeight += 0.12;
  }

  for (const block of blocks) {
    if (block.type === 'kpi_grid') {
      const cols = isPortrait ? 3 : 6;
      const rows = Math.ceil(block.items.length / cols);
      totalWeight += rows * (isPortrait ? 0.19 : 0.24);
    } else if (block.type === 'pair_row' && Array.isArray(block.items)) {
      const weights = block.items.map(
        (sub) => sub.estWeight * getDynamicTableMultiplier(sub.id, metrics)
      );
      totalWeight += isPortrait ? weights.reduce((a, b) => a + b, 0) : Math.max(...weights);
    } else {
      const { item } = block;
      totalWeight += item.estWeight * getDynamicTableMultiplier(item.id, metrics);
    }
  }

  const densityMultiplier = isDetailed ? 1.32 : 1.0;
  const marginMultiplier =
    mergedSettings.margin === 'wide' ? 1.08 : mergedSettings.margin === 'narrow' ? 0.94 : 1.0;
  const orientationCapacity = isPortrait ? 1.24 : 1.0;

  const effectivePages = (totalWeight * densityMultiplier * marginMultiplier) / orientationCapacity;
  return Math.max(1, Math.ceil(effectivePages));
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function normalizeSavedTemplate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;

  return {
    id: raw.id.trim(),
    name: raw.name.trim(),
    selectedIds: deduplicateValidIds(raw.selectedIds),
    order: deduplicateValidIds(raw.order ?? raw.selectedIds),
    settings: {
      ...DEFAULT_PRINT_SETTINGS,
      ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
    },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

/**
 * Safely loads saved custom Smart Print templates from storage.
 */
export function loadSavedTemplates(storage) {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage || typeof targetStorage.getItem !== 'function') return [];

  try {
    const raw = targetStorage.getItem(SMART_PRINT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeSavedTemplate).filter(Boolean);
  } catch {
    return [];
  }
}

function persistTemplates(list, storage) {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage || typeof targetStorage.setItem !== 'function') return;
  try {
    targetStorage.setItem(SMART_PRINT_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota or serialization errors
  }
}

/**
 * Saves or updates a custom Smart Print template in the list and persists to storage safely.
 */
export function saveCustomTemplate(list, template, storage) {
  const safeList = Array.isArray(list) ? list.map(normalizeSavedTemplate).filter(Boolean) : [];
  if (!template || typeof template !== 'object' || !String(template.name || '').trim()) {
    return safeList;
  }

  const generatedId =
    typeof template.id === 'string' && template.id.trim()
      ? template.id.trim()
      : `tpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const entry = normalizeSavedTemplate({
    ...template,
    id: generatedId,
    updatedAt: template.updatedAt || new Date().toISOString(),
  });

  if (!entry) return safeList;

  const next = [entry, ...safeList.filter((item) => item.id !== entry.id)];
  persistTemplates(next, storage);
  return next;
}

/**
 * Deletes a custom Smart Print template by ID and persists the updated list safely.
 */
export function deleteCustomTemplate(list, id, storage) {
  const safeList = Array.isArray(list) ? list.map(normalizeSavedTemplate).filter(Boolean) : [];
  const next = safeList.filter((item) => item.id !== id);
  persistTemplates(next, storage);
  return next;
}
