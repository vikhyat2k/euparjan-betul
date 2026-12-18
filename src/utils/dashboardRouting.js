/**
 * Ordered 5-pillar workspace definitions for the Executive Dashboard.
 */
export const DASHBOARD_PILLARS = [
  { id: 'overview', label: 'Overview & Funnel', shortLabel: 'Overview' },
  { id: 'exceptions', label: 'Alerts & Exceptions', shortLabel: 'Exceptions' },
  { id: 'operations', label: 'Operations', shortLabel: 'Operations' },
  { id: 'analytics', label: 'Analytics & Forecast', shortLabel: 'Analytics' },
  { id: 'history', label: 'Historical & Reference', shortLabel: 'History' },
];

/**
 * Center operational status filter options shared across the global filter bar and matrix controls.
 */
export const STATUS_FILTER_OPTIONS = [
  { id: 'all', label: 'All Centers' },
  { id: 'active', label: 'Procuring' },
  { id: 'bottleneck', label: 'Bottlenecks' },
  { id: 'r2t', label: 'Pending for Transport' },
  { id: 'unpacked', label: 'Unpacked' },
  { id: 'zero_proc', label: '0 MT' },
];

const DEFAULT_ROUTE = Object.freeze({ pillar: 'overview', subTab: 'overview' });

const ROUTE_MAP = {
  overview: { pillar: 'overview', subTab: 'overview' },
  exceptions: { pillar: 'exceptions', subTab: 'exceptions' },
  triage: { pillar: 'exceptions', subTab: 'exceptions' },
  operations: { pillar: 'operations', subTab: 'matrix' },
  matrix: { pillar: 'operations', subTab: 'matrix' },
  transport: { pillar: 'operations', subTab: 'transport' },
  analytics: { pillar: 'analytics', subTab: 'charts' },
  charts: { pillar: 'analytics', subTab: 'charts' },
  forecast: { pillar: 'analytics', subTab: 'forecast' },
  history: { pillar: 'history', subTab: 'yoy' },
  yoy: { pillar: 'history', subTab: 'yoy' },
  registration: { pillar: 'history', subTab: 'registration' },
  sync: { pillar: 'history', subTab: 'sync' },
};

const STATUS_LABEL_BY_ID = new Map(
  STATUS_FILTER_OPTIONS.filter((opt) => opt.id !== 'all').map((opt) => [opt.id, opt.label])
);

function arrayLength(value) {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * Resolves a 5-pillar ID, sub-tab ID, or legacy `dashTab` ID into a normalized `{ pillar, subTab }` pair.
 * Unknown, empty, or nullish identifiers safely fall back to `{ pillar: 'overview', subTab: 'overview' }`.
 *
 * @param {string | null | undefined} tabOrPillarId
 * @returns {{ pillar: string, subTab: string }}
 */
export function resolveDashboardRoute(tabOrPillarId) {
  if (typeof tabOrPillarId !== 'string') {
    return { ...DEFAULT_ROUTE };
  }
  const key = tabOrPillarId.trim().toLowerCase();
  const matched = ROUTE_MAP[key];
  return matched ? { ...matched } : { ...DEFAULT_ROUTE };
}

/**
 * Builds a backward-compatible navigation snapshot containing both the 5-pillar route fields
 * (`pillar`, `subTab`) and legacy `dashTab` alongside `statusFilter` and `selectedPcId`.
 *
 * @param {object | null | undefined} currentState
 * @param {object | null | undefined} overrides
 * @returns {{ pillar: string, subTab: string, dashTab: string, statusFilter: string, selectedPcId: string | null }}
 */
export function buildDashboardRouteSnapshot(currentState = {}, overrides = {}) {
  const base = currentState && typeof currentState === 'object' ? currentState : {};
  const patch = overrides && typeof overrides === 'object' ? overrides : {};

  const hasRouteOverride =
    patch.subTab !== undefined || patch.dashTab !== undefined || patch.pillar !== undefined;
  const rawRouteTarget = hasRouteOverride
    ? (patch.subTab ?? patch.dashTab ?? patch.pillar)
    : (base.subTab ?? base.dashTab ?? base.pillar);

  const resolved = resolveDashboardRoute(rawRouteTarget);
  const statusFilter =
    patch.statusFilter !== undefined ? patch.statusFilter || 'all' : base.statusFilter || 'all';
  const selectedPcId =
    patch.selectedPcId !== undefined ? (patch.selectedPcId ?? null) : (base.selectedPcId ?? null);

  return {
    pillar: resolved.pillar,
    subTab: resolved.subTab,
    dashTab: resolved.subTab,
    statusFilter,
    selectedPcId,
  };
}

/**
 * Returns the human-readable label for an active center status filter, or `null` for `'all'` / unknown values.
 *
 * @param {string | null | undefined} statusId
 * @returns {string | null}
 */
export function getStatusFilterLabel(statusId) {
  if (typeof statusId !== 'string') return null;
  const key = statusId.trim().toLowerCase();
  return STATUS_LABEL_BY_ID.get(key) ?? null;
}

/**
 * Counts total active exception items across all 3 triage queues plus portal category discrepancies.
 *
 * @param {object | null | undefined} exceptions
 * @param {Array | null | undefined} portalDiscrepancies
 * @returns {number}
 */
export function countExceptionItems(exceptions, portalDiscrepancies) {
  const ex = exceptions && typeof exceptions === 'object' ? exceptions : {};
  return (
    arrayLength(ex.zeroProcCenters) +
    arrayLength(ex.r2tBacklogCenters) +
    arrayLength(ex.unpackedCenters) +
    arrayLength(portalDiscrepancies)
  );
}
