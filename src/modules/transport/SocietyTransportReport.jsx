import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Truck,
  Search,
  Download,
  FileSpreadsheet,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Calendar,
  Warehouse,
  Filter,
  RotateCcw,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowUpDown,
  ArrowLeft,
  FileCheck,
  Layers,
  Activity,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import * as XLSX from 'xlsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { fetchScraperStatus } from '../../utils/scraperSync.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { TransportMapping } from './TransportMapping.jsx';
import { KPICard } from '../../components/ui/KPICard.jsx';
import {
  DEFAULT_TRIP_RULES,
  extractTransportDb,
  extractTransportScrapeState,
  extractTransportSyncConfig,
  filterChallans,
  aggregateTransportViews,
  buildSocietyDaySummary,
  buildTruckMasterView,
  formatQuantityValue,
  getChallanGodown,
  buildTransportCsv,
} from '../../utils/societyTransportAnalytics.js';
import { computeGodownAcSla, computeFleetUtilization } from '../../utils/productivityAnalytics.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const PORTAL_SOURCE_URL =
  'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx';
const PAGE_SIZE = 25;
const TAB_LABELS = {
  challans: 'Challans',
  societies: 'Societies',
  transporters: 'Transporters',
  dates: 'Date-wise',
  society_day: 'Society-Day Consolidated',
  trucks: 'Truck Master',
  audit: 'Multi-Challan Audit',
  logs: 'Extraction Logs',
};

const TASK_STATUS_STYLES = {
  COMPLETE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PARTIAL: 'bg-amber-50 text-amber-800 border-amber-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  STALE_REVERIFY: 'bg-sky-50 text-sky-700 border-sky-200',
  PENDING: 'bg-slate-100 text-slate-700 border-slate-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
  skipped_zero_qty: 'bg-slate-100 text-slate-600 border-slate-200',
  skipped_up_to_date: 'bg-slate-100 text-slate-600 border-slate-200',
};

function TaskStatusBadge({ status }) {
  const label = String(status || 'UNKNOWN');
  const cls = TASK_STATUS_STYLES[label] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function formatScheduleWindowsLabel(syncConfig) {
  const windows = syncConfig?.schedule?.windows;
  const tz = syncConfig?.schedule?.timezone === 'Asia/Kolkata' ? 'IST' : syncConfig?.schedule?.timezone || 'IST';
  if (Array.isArray(windows) && windows.length > 0) {
    const spans = windows.map((w) => `${w.start || '00:00'}–${w.end || '24:00'}`).join(' & ');
    return `${spans} ${tz}`;
  }
  return '08:00–10:00 & 22:00–24:00 IST';
}

function resolveModeLabel(mode, mode1Supported) {
  if (mode === 'mode1_date_filter' || (mode !== 'mode2_cumulative' && mode1Supported === true)) {
    return { label: 'Mode 1 (Date-Filtered)', isFallback: false };
  }
  if (mode === 'mode2_cumulative' || mode1Supported === false) {
    return { label: 'Mode 2 Fallback (Cumulative)', isFallback: true };
  }
  return { label: 'Auto (Pending Probe)', isFallback: false };
}

function buildCompletenessDashboardData(scrapeState, db, syncConfig) {
  const datesObj = scrapeState?.dates && typeof scrapeState.dates === 'object' ? scrapeState.dates : {};
  const sortedDates = Object.keys(datesObj).sort().reverse();
  const taskMatrixRows = [];
  const challans = Array.isArray(db?.challans) ? db.challans : [];
  const pendingAcByDatePc = new Map();
  const pendingAcByPc = new Map();

  for (const ch of challans) {
    const isPending = !String(ch?.acNoteNo || '').trim() && (Number(ch?.acceptedQtyQtl) || 0) <= 0;
    if (!isPending) continue;
    const pcKey = String(ch?.pcId || '').trim();
    const dateKey = String(ch?.transportDateIso || '').trim();
    if (pcKey) {
      pendingAcByPc.set(pcKey, (pendingAcByPc.get(pcKey) || 0) + 1);
      if (dateKey) {
        const compositeKey = `${dateKey}|${pcKey}`;
        pendingAcByDatePc.set(compositeKey, (pendingAcByDatePc.get(compositeKey) || 0) + 1);
      }
    }
  }

  for (const dateIso of sortedDates) {
    const dateEntry = datesObj[dateIso] || {};
    const socMap = dateEntry.societies && typeof dateEntry.societies === 'object' ? dateEntry.societies : {};
    const socKeys = Object.keys(socMap).sort();

    if (socKeys.length === 0) {
      taskMatrixRows.push({
        key: `${dateIso}|ALL`,
        dateIso,
        dateStatus: dateEntry.status || 'PENDING',
        pcId: 'ALL',
        societyName: 'All Societies (Date Rollup)',
        taskStatus: dateEntry.status || 'PENDING',
        sourceMode: dateEntry.sourceMode || '',
        pagesCompleted: 0,
        totalPages: 0,
        retryCount: 0,
        expectedQtyQtl: 0,
        extractedQtyQtl: 0,
        expectedAcQtl: 0,
        extractedAcQtl: 0,
        reconciled: dateEntry.status === 'COMPLETE',
        hasPendingAc: Boolean(dateEntry.hasPendingAc),
        pendingAcChallans: Number(dateEntry.pendingAcChallans) || 0,
        lastVerifiedAt: dateEntry.lastVerifiedAt || null,
        lastError: '',
      });
      continue;
    }

    for (const pcId of socKeys) {
      const s = socMap[pcId] || {};
      const resolvedPcId = String(s.pcId || pcId || '').trim();
      const socPendingAcCount = pendingAcByDatePc.get(`${dateIso}|${resolvedPcId}`) || 0;
      taskMatrixRows.push({
        key: `${dateIso}|${pcId}`,
        dateIso,
        dateStatus: dateEntry.status || 'PENDING',
        pcId: s.pcId || pcId,
        societyName: s.societyName || shortSocietyLabel(pcId, db?.societies?.[pcId]?.name),
        taskStatus: s.status || dateEntry.status || 'PENDING',
        sourceMode: s.sourceMode || dateEntry.sourceMode || '',
        pagesCompleted: Number(s.pagesCompleted) || 0,
        totalPages: Number(s.totalPages) || 0,
        retryCount: Number(s.retryCount) || 0,
        expectedQtyQtl: Number(s.expectedQtyQtl) || 0,
        extractedQtyQtl: Number(s.extractedQtyQtl) || 0,
        expectedAcQtl: Number(s.expectedAcQtl) || 0,
        extractedAcQtl: Number(s.extractedAcQtl) || 0,
        reconciled: Boolean(s.reconciled),
        hasPendingAc: socPendingAcCount > 0,
        pendingAcChallans: socPendingAcCount,
        lastVerifiedAt: s.lastVerifiedAt || dateEntry.lastVerifiedAt || null,
        lastError: s.lastError || '',
      });
    }
  }

  if (taskMatrixRows.length === 0 && scrapeState?.cumulativeSocieties) {
    const cumMode = scrapeState.portalCapabilities?.mode1Supported ? 'mode1_date_filter' : 'mode2_cumulative';
    for (const pcId of Object.keys(scrapeState.cumulativeSocieties).sort()) {
      const s = scrapeState.cumulativeSocieties[pcId] || {};
      const cumPendingAcCount = pendingAcByPc.get(String(pcId || '').trim()) || 0;
      taskMatrixRows.push({
        key: `CUMULATIVE|${pcId}`,
        dateIso: 'CUMULATIVE',
        dateStatus: s.status || 'PENDING',
        pcId,
        societyName: s.societyName || shortSocietyLabel(pcId, db?.societies?.[pcId]?.name),
        taskStatus: s.status || 'PENDING',
        sourceMode: cumMode,
        pagesCompleted: Number(s.pagesCompleted) || 0,
        totalPages: Number(s.totalPages) || 0,
        retryCount: Number(s.retryCount) || 0,
        expectedQtyQtl: Number(s.expectedQtyQtl) || 0,
        extractedQtyQtl: Number(s.extractedQtyQtl) || 0,
        expectedAcQtl: Number(s.expectedAcQtl) || 0,
        extractedAcQtl: Number(s.extractedAcQtl) || 0,
        reconciled: Boolean(s.reconciled),
        hasPendingAc: cumPendingAcCount > 0,
        pendingAcChallans: cumPendingAcCount,
        lastVerifiedAt: s.lastVerifiedAt || null,
        lastError: s.lastError || '',
      });
    }
  }

  const completeDates = sortedDates.filter((d) => datesObj[d]?.status === 'COMPLETE').length;
  const pendingIncompleteTasks = taskMatrixRows.filter((r) =>
    ['PENDING', 'PARTIAL', 'STALE_REVERIFY', 'IN_PROGRESS'].includes(r.taskStatus)
  ).length;
  const failedTasks = taskMatrixRows.filter((r) => r.taskStatus === 'FAILED').length;
  const pendingAcDates = sortedDates.filter((d) => Boolean(datesObj[d]?.hasPendingAc));
  const pendingAcQueueChallans = pendingAcDates.reduce(
    (acc, d) => acc + (Number(datesObj[d]?.pendingAcChallans) || 0),
    0
  );

  const logsByRunId = new Map();
  for (const log of db?.extractionLogs || []) {
    if (log?.runId) logsByRunId.set(log.runId, log);
  }

  const runHistory = Array.isArray(scrapeState?.runHistory) ? [...scrapeState.runHistory].reverse() : [];
  const seenRunIds = new Set();
  const runAuditRows = [];

  for (const h of runHistory) {
    if (!h) continue;
    const log = h.runId ? logsByRunId.get(h.runId) : null;
    if (h.runId) seenRunIds.add(h.runId);
    const audit = h.audit || log?.audit || {};
    runAuditRows.push({
      runId: h.runId || '—',
      startedAt: h.startedAt || log?.startedAt || null,
      finishedAt: h.finishedAt || log?.finishedAt || null,
      slotKey: h.slotKey || 'manual',
      mode: h.mode || null,
      fallbackReason: h.fallbackReason || null,
      status: h.status || log?.status || 'ok',
      societiesOk: h.societiesScraped ?? log?.societiesSucceeded ?? 0,
      societiesFailed: h.societiesFailed ?? log?.societiesFailed ?? 0,
      societiesSkipped: h.societiesSkipped ?? 0,
      queuedDates: Array.isArray(h.queuedDates) ? h.queuedDates : [],
      audit: {
        extracted: Number(audit.extracted) || 0,
        updated: Number(audit.updated) || 0,
        duplicate: Number(audit.duplicate) || 0,
        archived: Number(audit.archived) || 0,
        missed: Number(audit.missed) || 0,
      },
    });
  }

  for (const log of [...(db?.extractionLogs || [])].reverse()) {
    if (!log || (log.runId && seenRunIds.has(log.runId))) continue;
    const audit = log.audit || {};
    runAuditRows.push({
      runId: log.runId || '—',
      startedAt: log.startedAt || null,
      finishedAt: log.finishedAt || null,
      slotKey: 'legacy_db_log',
      mode: null,
      fallbackReason: null,
      status: log.status || 'ok',
      societiesOk: log.societiesSucceeded ?? 0,
      societiesFailed: log.societiesFailed ?? 0,
      societiesSkipped: 0,
      queuedDates: [],
      audit: {
        extracted: Number(audit.extracted) || 0,
        updated: Number(audit.updated) || 0,
        duplicate: Number(audit.duplicate) || 0,
        archived: Number(audit.archived) || 0,
        missed: Number(audit.missed) || 0,
      },
    });
  }

  const latestHistory = runHistory[0] || null;
  const modeInfo = resolveModeLabel(
    scrapeState?.activeCheckpoint?.mode || latestHistory?.mode || null,
    scrapeState?.portalCapabilities?.mode1Supported ?? null
  );
  const trailingDays = syncConfig?.reverification?.trailingDays ?? 3;
  const reverifyPendingAc = syncConfig?.reverification?.reverifyPendingAcDates !== false;

  return {
    hasScrapeState: Boolean(scrapeState && (sortedDates.length > 0 || runHistory.length > 0 || Object.keys(scrapeState.cumulativeSocieties || {}).length > 0)),
    scheduleBanner: {
      windowsText: formatScheduleWindowsLabel(syncConfig),
      catchUpEnabled: syncConfig?.schedule?.catchUpMissedWindowOnStart !== false,
      reverifyRuleText: `Trailing ${trailingDays}d${reverifyPendingAc ? ' + All Pending-AC Dates' : ''}`,
      modeLabel: modeInfo.label,
      isFallbackMode: modeInfo.isFallback,
      fallbackReason: scrapeState?.portalCapabilities?.fallbackReason || latestHistory?.fallbackReason || null,
      lastScheduledRunAt: scrapeState?.lastScheduledRunAt || null,
      lastFullReverifyAt: scrapeState?.lastFullReverifyAt || null,
    },
    kpis: {
      totalDates: sortedDates.length,
      completeDates,
      pendingIncompleteTasks,
      failedTasks,
      pendingAcQueueDates: pendingAcDates.length,
      pendingAcQueueChallans,
    },
    runAuditRows,
    taskMatrixRows,
  };
}

function shortSocietyLabel(pcId, fallbackName) {
  const mapped = CENTER_CATEGORIES[pcId]?.name;
  if (mapped) return mapped;
  return String(fallbackName || pcId || '').split(',')[0].trim();
}

function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function SocietyTransportReport({
  savedState = null,
  onNavigateSubView,
  onSyncState,
  onRequestBack,
} = {}) {
  const { data: syncedRaw } = useReportData(REPORT_TYPES.SOCIETY_TRANSPORT);
  const { data: syncedScrapeState } = useReportData(REPORT_TYPES.TRANSPORT_SCRAPE_STATE);
  const { data: syncedSyncConfig } = useReportData(REPORT_TYPES.TRANSPORT_SYNC_CONFIG);
  const { registry: centerRegistry, getProfile } = useCenterRegistry();
  const [fallbackRaw, setFallbackRaw] = useState(null);
  const [fallbackScrapeState, setFallbackScrapeState] = useState(null);
  const [fallbackSyncConfig, setFallbackSyncConfig] = useState(null);
  const [unit, setUnit] = useState(() => savedState?.unit || 'MT');
  const [workspaceMode, setWorkspaceMode] = useState(() =>
    savedState?.workspaceMode === 'mapping' ? 'mapping' : 'transport'
  );
  const [activeTab, setActiveTab] = useState(() => savedState?.activeTab || 'challans');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [secondaryMenuOpen, setSecondaryMenuOpen] = useState(false);
  const [societyDayGrouping, setSocietyDayGrouping] = useState(() => savedState?.societyDayGrouping || 'society_first');
  const [includeZeroDispatch, setIncludeZeroDispatch] = useState(() => Boolean(savedState?.includeZeroDispatch));
  const [taskMatrixFilter, setTaskMatrixFilter] = useState(() => savedState?.taskMatrixFilter || 'all');
  const [search, setSearch] = useState(() => savedState?.search || '');
  const [pcIdFilter, setPcIdFilter] = useState(() => savedState?.pcIdFilter || '');
  const [transporterFilter, setTransporterFilter] = useState(() => savedState?.transporterFilter || '');
  const [godownFilter, setGodownFilter] = useState(() => savedState?.godownFilter || '');
  const [acStatusFilter, setAcStatusFilter] = useState(() => savedState?.acStatusFilter || 'all');
  const [centerCategoryFilter, setCenterCategoryFilter] = useState(() => savedState?.centerCategoryFilter || 'all');
  const [dateFrom, setDateFrom] = useState(() => savedState?.dateFrom || '');
  const [dateTo, setDateTo] = useState(() => savedState?.dateTo || '');
  const [dateFilterMode, setDateFilterMode] = useState(() =>
    savedState?.dateFrom && savedState.dateFrom === savedState.dateTo ? 'single' : 'range'
  );
  const [sortField, setSortField] = useState(() => savedState?.sortField || 'transportDateIso');
  const [sortDir, setSortDir] = useState(() => savedState?.sortDir || 'desc');
  const [page, setPage] = useState(() => savedState?.page || 1);
  const [selectedChallan, setSelectedChallan] = useState(null);
  const [showRawInModal, setShowRawInModal] = useState(false);
  const [tripRules, setTripRules] = useState(DEFAULT_TRIP_RULES);
  const [truckClassFilter, setTruckClassFilter] = useState('ALL');
  const [showAllMasterTrucks, setShowAllMasterTrucks] = useState(() =>
    savedState?.showAllMasterTrucks !== undefined ? Boolean(savedState.showAllMasterTrucks) : true
  );
  const [drillSourceTab, setDrillSourceTab] = useState(() => savedState?.drillSourceTab || null);
  const [drillBackStack, setDrillBackStack] = useState([]);
  const reportRef = useRef(null);
  const viewsRef = useRef(null);

  const switchWorkspaceMode = (nextMode) => {
    const resolved = nextMode === 'mapping' ? 'mapping' : 'transport';
    if (resolved === workspaceMode) return;
    const prevSnap = buildViewSnapshot();
    const nextSnap = buildViewSnapshot({ workspaceMode: resolved });
    setDrillBackStack((prev) => [...prev.slice(-19), prevSnap]);
    onNavigateSubView?.(prevSnap, nextSnap);
    setWorkspaceMode(resolved);
  };

  const scrollToViews = () => {
    setTimeout(() => {
      viewsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const buildViewSnapshot = (overrides = {}) => ({
    workspaceMode,
    unit,
    activeTab,
    search,
    pcIdFilter,
    transporterFilter,
    godownFilter,
    acStatusFilter,
    centerCategoryFilter,
    dateFrom,
    dateTo,
    showAllMasterTrucks,
    sortField,
    sortDir,
    page,
    drillSourceTab,
    societyDayGrouping,
    includeZeroDispatch,
    taskMatrixFilter,
    ...overrides,
  });

  useEffect(() => {
    onSyncState?.(buildViewSnapshot());
  });

  useEffect(() => {
    if (syncedRaw && syncedScrapeState && syncedSyncConfig) return;
    let active = true;

    async function loadMissingFallbacks() {
      const status = await fetchScraperStatus();
      const files = Array.isArray(status?.files) ? status.files : [];
      const hasInventory = files.length > 0;
      const available = new Set(files.map((f) => f.name));

      const targets = [
        {
          needed: !syncedRaw && (!hasInventory || available.has('society_transport_db.json')),
          file: 'society_transport_db.json',
          setter: setFallbackRaw,
        },
        {
          needed: !syncedScrapeState && available.has('transport_scrape_state.json'),
          file: 'transport_scrape_state.json',
          setter: setFallbackScrapeState,
        },
        {
          needed: !syncedSyncConfig && available.has('transport_sync_config.json'),
          file: 'transport_sync_config.json',
          setter: setFallbackSyncConfig,
        },
      ].filter((t) => t.needed);

      await Promise.all(
        targets.map(async ({ file, setter }) => {
          try {
            const res = await fetch(`${BASE_PREFIX}/scraper/output/${file}?t=${Date.now()}`);
            if (!res.ok) return;
            const json = await res.json();
            if (active && json) setter(json);
          } catch {
            // Ignore optional fallback fetch errors
          }
        })
      );
    }

    loadMissingFallbacks();
    return () => {
      active = false;
    };
  }, [syncedRaw, syncedScrapeState, syncedSyncConfig]);

  const db = useMemo(() => extractTransportDb(syncedRaw || fallbackRaw), [syncedRaw, fallbackRaw]);
  const scrapeState = useMemo(
    () => extractTransportScrapeState(syncedScrapeState || fallbackScrapeState),
    [syncedScrapeState, fallbackScrapeState]
  );
  const syncConfig = useMemo(
    () => extractTransportSyncConfig(syncedSyncConfig || fallbackSyncConfig),
    [syncedSyncConfig, fallbackSyncConfig]
  );

  const filterOptions = useMemo(() => {
    const societies = new Map();
    const transporters = new Set();
    const godowns = new Set();

    Object.entries(db.societies || {}).forEach(([pcId, meta]) => {
      societies.set(pcId, shortSocietyLabel(pcId, meta?.name));
    });
    for (const ch of db.challans) {
      if (ch.pcId && !societies.has(ch.pcId)) {
        societies.set(ch.pcId, shortSocietyLabel(ch.pcId, ch.societyName));
      }
      if (ch.transporterName) transporters.add(ch.transporterName);
      const gdn = getChallanGodown(ch);
      if (gdn) godowns.add(gdn);
    }

    return {
      societies: Array.from(societies.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      transporters: Array.from(transporters).sort(),
      godowns: Array.from(godowns).sort(),
    };
  }, [db]);

  const filteredChallans = useMemo(() => {
    const base = filterChallans(
      db.challans,
      {
        search,
        pcId: pcIdFilter,
        transporter: transporterFilter,
        godown: godownFilter,
        acStatus: acStatusFilter,
        centerCategory: centerCategoryFilter,
        dateFrom,
        dateTo,
      },
      centerRegistry
    );
    return [...base].sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'quantityQtl' || sortField === 'acceptedQtyQtl' || sortField === 'bags') {
        return ((Number(a[sortField]) || 0) - (Number(b[sortField]) || 0)) * dir;
      }
      const va = String(a[sortField] || '');
      const vb = String(b[sortField] || '');
      return va.localeCompare(vb) * dir;
    });
  }, [db.challans, search, pcIdFilter, transporterFilter, godownFilter, acStatusFilter, centerCategoryFilter, dateFrom, dateTo, sortField, sortDir, centerRegistry]);

  const agg = useMemo(
    () => aggregateTransportViews(filteredChallans, db.societies, tripRules, db.truckMaster, centerRegistry),
    [filteredChallans, db.societies, tripRules, db.truckMaster, centerRegistry]
  );

  const societyDayData = useMemo(
    () =>
      buildSocietyDaySummary({
        challans: db.challans,
        societies: db.societies,
        dailySummary: db.dailySummary,
        centerRegistry,
        filters: {
          search,
          pcId: pcIdFilter,
          transporter: transporterFilter,
          godown: godownFilter,
          acStatus: acStatusFilter,
          centerCategory: centerCategoryFilter,
          dateFrom,
          dateTo,
        },
        tripRules,
        persistedMaster: db.truckMaster,
        groupingMode: societyDayGrouping,
        includeZeroDispatch,
      }),
    [
      db.challans,
      db.societies,
      db.dailySummary,
      db.truckMaster,
      centerRegistry,
      search,
      pcIdFilter,
      transporterFilter,
      godownFilter,
      acStatusFilter,
      centerCategoryFilter,
      dateFrom,
      dateTo,
      tripRules,
      societyDayGrouping,
      includeZeroDispatch,
    ]
  );

  const completenessData = useMemo(
    () => buildCompletenessDashboardData(scrapeState, db, syncConfig),
    [scrapeState, db, syncConfig]
  );

  const filteredTaskMatrixRows = useMemo(() => {
    if (taskMatrixFilter === 'complete') {
      return completenessData.taskMatrixRows.filter((r) => r.taskStatus === 'COMPLETE');
    }
    if (taskMatrixFilter === 'incomplete') {
      return completenessData.taskMatrixRows.filter((r) => r.taskStatus !== 'COMPLETE');
    }
    return completenessData.taskMatrixRows;
  }, [completenessData.taskMatrixRows, taskMatrixFilter]);

  const allMasterTrucks = useMemo(
    () => buildTruckMasterView(db.challans, db.truckMaster, tripRules),
    [db.challans, db.truckMaster, tripRules]
  );

  const godownAcSla = useMemo(
    () => computeGodownAcSla({ challans: filteredChallans }),
    [filteredChallans]
  );

  const fleetUtilization = useMemo(
    () => computeFleetUtilization({ challans: db.challans, truckMaster: allMasterTrucks, activeWindowDays: 5 }),
    [db.challans, allMasterTrucks]
  );

  const displayedMasterTrucks = showAllMasterTrucks ? allMasterTrucks : agg.byTruck;

  const totalPages = Math.max(1, Math.ceil(filteredChallans.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedChallans = useMemo(
    () => filteredChallans.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredChallans, safePage]
  );

  const hasActiveFilters = Boolean(
    search || pcIdFilter || transporterFilter || godownFilter || acStatusFilter !== 'all' || centerCategoryFilter !== 'all' || dateFrom || dateTo
  );
  const activeFilterChips = [
    search && { key: 'search', label: `Search: ${search}` },
    pcIdFilter && { key: 'society', label: `Society: ${filterOptions.societies.find(([id]) => id === pcIdFilter)?.[1] || pcIdFilter}` },
    transporterFilter && { key: 'transporter', label: `Transporter: ${transporterFilter}` },
    godownFilter && { key: 'godown', label: `Godown: ${godownFilter}` },
    acStatusFilter !== 'all' && { key: 'ac', label: `AC: ${acStatusFilter === 'issued' ? 'Issued' : 'Pending'}` },
    centerCategoryFilter !== 'all' && { key: 'center', label: `Center: ${centerCategoryFilter === 'society' ? 'Society' : 'Godown'}` },
    (dateFrom || dateTo) && { key: 'date', label: `Date: ${dateFrom || '…'}${dateTo && dateTo !== dateFrom ? ` – ${dateTo}` : ''}` },
  ].filter(Boolean);
  const showChallanFilters = !['trucks', 'audit', 'logs'].includes(activeTab);

  const removeFilter = (key) => {
    if (key === 'search') setSearch('');
    if (key === 'society') setPcIdFilter('');
    if (key === 'transporter') setTransporterFilter('');
    if (key === 'godown') setGodownFilter('');
    if (key === 'ac') setAcStatusFilter('all');
    if (key === 'center') setCenterCategoryFilter('all');
    if (key === 'date') { setDateFrom(''); setDateTo(''); }
    setPage(1);
  };

  const clearFilters = () => {
    setSearch('');
    setPcIdFilter('');
    setTransporterFilter('');
    setGodownFilter('');
    setAcStatusFilter('all');
    setCenterCategoryFilter('all');
    setDateFrom('');
    setDateTo('');
    setDrillSourceTab(null);
    setDrillBackStack([]);
    setPage(1);
  };

  const switchTab = (nextTab) => {
    if (nextTab === activeTab) return;
    const prevSnap = buildViewSnapshot();
    const nextSnap = buildViewSnapshot({ activeTab: nextTab, drillSourceTab: activeTab });
    if (onNavigateSubView) {
      onNavigateSubView(prevSnap, nextSnap);
    } else {
      setDrillBackStack((prev) => [...prev.slice(-19), prevSnap]);
    }
    setDrillSourceTab(activeTab);
    setActiveTab(nextTab);
  };

  const drillToChallans = (patch = {}) => {
    const prevSnap = buildViewSnapshot();
    const nextSnap = buildViewSnapshot({
      ...patch,
      activeTab: 'challans',
      page: 1,
      drillSourceTab: activeTab,
    });
    if (onNavigateSubView) {
      onNavigateSubView(prevSnap, nextSnap);
    } else {
      setDrillBackStack((prev) => [...prev.slice(-19), prevSnap]);
    }
    if (patch.search !== undefined) setSearch(patch.search);
    if (patch.pcIdFilter !== undefined) setPcIdFilter(patch.pcIdFilter);
    if (patch.acStatusFilter !== undefined) setAcStatusFilter(patch.acStatusFilter);
    if (patch.dateFrom !== undefined) setDateFrom(patch.dateFrom);
    if (patch.dateTo !== undefined) setDateTo(patch.dateTo);
    setDrillSourceTab(activeTab);
    setActiveTab('challans');
    setPage(1);
  };

  const drillToTruckMasterForDate = (dateIso) => {
    if (!dateIso || dateIso === 'unknown') return;
    const prevSnap = buildViewSnapshot();
    const datePatch = { activeTab: 'trucks', dateFrom: dateIso, dateTo: dateIso, showAllMasterTrucks: false, drillSourceTab: 'dates' };
    if (onNavigateSubView) {
      onNavigateSubView(prevSnap, buildViewSnapshot(datePatch));
    } else {
      setDrillBackStack((prev) => [...prev.slice(-19), prevSnap]);
    }
    setDateFrom(dateIso);
    setDateTo(dateIso);
    setShowAllMasterTrucks(false);
    setDrillSourceTab('dates');
    setActiveTab('trucks');
    setSecondaryMenuOpen(true);
  };

  const handleDrillBack = () => {
    if (onRequestBack) {
      onRequestBack();
      return;
    }
    setDrillBackStack((prev) => {
      if (prev.length === 0) return prev;
      const snap = prev[prev.length - 1];
      setSearch(snap.search || '');
      setPcIdFilter(snap.pcIdFilter || '');
      setTransporterFilter(snap.transporterFilter || '');
      setGodownFilter(snap.godownFilter || '');
      setAcStatusFilter(snap.acStatusFilter || 'all');
      setCenterCategoryFilter(snap.centerCategoryFilter || 'all');
      setDateFrom(snap.dateFrom || '');
      setDateTo(snap.dateTo || '');
      if (snap.showAllMasterTrucks !== undefined) setShowAllMasterTrucks(Boolean(snap.showAllMasterTrucks));
      if (snap.drillSourceTab !== undefined) setDrillSourceTab(snap.drillSourceTab || null);
      if (snap.workspaceMode) setWorkspaceMode(snap.workspaceMode);
      setActiveTab(snap.activeTab || 'challans');
      setPage(snap.page || 1);
      if (snap.societyDayGrouping) setSocietyDayGrouping(snap.societyDayGrouping);
      if (snap.includeZeroDispatch !== undefined) setIncludeZeroDispatch(Boolean(snap.includeZeroDispatch));
      if (snap.taskMatrixFilter) setTaskMatrixFilter(snap.taskMatrixFilter);
      return prev.slice(0, -1);
    });
  };

  const toggleSort = (field) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleExportCsv = () => {
    const csv = buildTransportCsv(filteredChallans, unit);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `society_transport_challans_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const u = unit;

    const chSheet = filteredChallans.map((c, idx) => ({
      'S.No.': idx + 1,
      'PC ID': c.pcId,
      Society: shortSocietyLabel(c.pcId, c.societyName),
      'Date (ISO)': c.transportDateIso || '',
      'Portal Date': c.transportDateRaw || '',
      Transporter: c.transporterName || '',
      'Vehicle No': c.vehicleNo || '',
      Driver: c.driverName || '',
      'Challan No': c.challanNo || '',
      'Issue No': c.issueNo || '',
      'Godown Type': c.godownType || '',
      Godown: getChallanGodown(c),
      [`Qty (${u})`]: formatQuantityValue(c.quantityQtl, u),
      Bags: c.bags ?? 0,
      'AC Note No': c.acNoteNo || '',
      [`Accepted (${u})`]: formatQuantityValue(c.acceptedQtyQtl, u),
      [`Rejected (${u})`]: formatQuantityValue(c.rejectedQtyQtl, u),
      Weighbridge: c.weighbridgeName || '',
      'Source Page': c.sourceRef?.pageNumber ?? '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chSheet.length ? chSheet : [{}]), 'Filtered_Challans');

    const socSheet = agg.bySociety.map((s, idx) => ({
      'S.No.': idx + 1,
      'PC ID': s.pcId,
      Society: shortSocietyLabel(s.pcId, s.societyName),
      Challans: s.challans,
      [`Portal TC/HC (${u})`]: formatQuantityValue(s.parentExpectedQtyQtl, u),
      [`Extracted TC/HC (${u})`]: formatQuantityValue(s.qtyQtl, u),
      [`Accepted (${u})`]: formatQuantityValue(s.acQtl, u),
      [`Pending AC (${u})`]: formatQuantityValue(s.pendingAcQtyQtl, u),
      'AC %': s.acPercent,
      Vehicles: s.vehicleCount,
      Reconciled: s.reconciled ? 'YES' : 'NO',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(socSheet.length ? socSheet : [{}]), 'Society_Summary');

    const trSheet = agg.byTransporter.map((t) => ({
      Transporter: t.transporterName,
      Challans: t.challans,
      [`Total (${u})`]: formatQuantityValue(t.qtyQtl, u),
      [`Accepted (${u})`]: formatQuantityValue(t.acQtl, u),
      [`Pending AC (${u})`]: formatQuantityValue(t.pendingAcQtyQtl, u),
      'AC %': t.acPercent,
      Vehicles: t.vehicleCount,
      Societies: t.societyCount,
      'Vehicle List': t.vehicles.join(', '),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trSheet.length ? trSheet : [{}]), 'Transporters');

    const dtSheet = agg.byDate.map((d, idx) => ({
      'S.No.': idx + 1,
      'Date (ISO)': d.dateIso,
      'Portal Date': d.dateDisplay,
      'Truck Trips': d.truckTrips,
      'Unique Trucks': d.uniqueTrucks ?? d.vehicleCount,
      'Repeat-Trip Trucks': d.repeatTripTrucks || 0,
      [`Dispatched (${u})`]: formatQuantityValue(d.qtyQtl, u),
      Bags: d.bags,
      [`Accepted (${u})`]: formatQuantityValue(d.acQtl, u),
      [`Pending AC (${u})`]: formatQuantityValue(d.pendingAcQtyQtl, u),
      Societies: d.societyCount,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dtSheet.length ? dtSheet : [{}]), 'Date_Wise');

    const sdwSheet = (societyDayData.rows || []).map((r, idx) => ({
      'S.No.': idx + 1,
      'Date (ISO)': r.dateIso,
      'Portal Date': r.dateDisplay,
      'PC ID': r.pcId,
      Society: shortSocietyLabel(r.pcId, r.societyName),
      'Center Type': r.centerCategory || '',
      'Truck Trips': r.truckTrips,
      'Unique Trucks': r.uniqueTrucks,
      'Repeat-Trip Trucks': r.repeatTripTrucks || 0,
      Challans: r.challans,
      [`Dispatched (${u})`]: formatQuantityValue(r.qtyQtl, u),
      Bags: r.bags,
      [`AC Accepted (${u})`]: formatQuantityValue(r.acQtl, u),
      [`Pending AC (${u})`]: formatQuantityValue(r.pendingAcQtyQtl, u),
      'AC %': r.acPercent,
      Godowns: (r.godowns || []).join(', '),
      'Zero Dispatch': r.isZeroDispatch ? 'YES' : 'NO',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sdwSheet.length ? sdwSheet : [{}]), 'Society_Day_Wise');

    const tmSheet = (displayedMasterTrucks || []).map((t, idx) => ({
      'S.No.': idx + 1,
      'Vehicle No': t.vehicleNo,
      'Capacity Class': t.capacityClass,
      'Challan Numbers': (t.challanNumbers || []).join(', '),
      'Transportation Dates': (t.dateDisplayList || t.dates || []).join(', '),
      [`Max Challan Wt (${u})`]: formatQuantityValue(t.maxChallanQtyQtl, u),
      'Max Challan Bags': t.maxChallanBags,
      [`Max Trip Wt (${u})`]: formatQuantityValue(t.maxTripQtyQtl, u),
      'Max Trip Bags': t.maxTripBags,
      [`Avg Trip (${u})`]: formatQuantityValue(t.avgTripQtyQtl, u),
      Trips: t.tripCount,
      Challans: t.challanCount,
      'Days Active': t.daysActive,
      [`Total Lifted (${u})`]: formatQuantityValue(t.totalQtyQtl, u),
      'Total Lifted (Qtl)': t.totalQtyQtl,
      Bags: t.totalBags,
      Societies: (t.societies || []).join(', '),
      Godowns: (t.godowns || []).join(', '),
      New: t.isNewInLastRun ? 'NEW' : '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tmSheet.length ? tmSheet : [{}]), 'Truck_Master');

    const compSheet = (completenessData.taskMatrixRows || []).map((r) => ({
      'Date (ISO)': r.dateIso,
      'Date Status': r.dateStatus,
      'PC ID': r.pcId,
      Society: r.societyName,
      Status: r.taskStatus,
      'Source Mode': r.sourceMode,
      'Pages Done': r.pagesCompleted,
      'Total Pages': r.totalPages,
      Retries: r.retryCount,
      [`Expected Qty (${u})`]: formatQuantityValue(r.expectedQtyQtl, u),
      [`Extracted Qty (${u})`]: formatQuantityValue(r.extractedQtyQtl, u),
      [`Expected AC (${u})`]: formatQuantityValue(r.expectedAcQtl, u),
      [`Extracted AC (${u})`]: formatQuantityValue(r.extractedAcQtl, u),
      Reconciled: r.reconciled ? 'YES' : 'NO',
      'Pending AC Date': r.hasPendingAc ? 'YES' : 'NO',
      'Last Verified': r.lastVerifiedAt || '',
      Error: r.lastError || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(compSheet.length ? compSheet : [{}]), 'Completeness_Status');

    XLSX.writeFile(wb, `society_transport_analytics_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (!db.metadata && db.challans.length === 0) {
    return (
      <div className="module-page fade-in">
        <EmptyState
          titleHindi="सोसायटी परिवहन डेटा उपलब्ध नहीं"
          titleEnglish="No Society Transportation Data Synced Yet"
          messageHindi="कृपया 'Sync Scraper' दबाएं या Live Sync / society_transport_scraper.js चलाएं।"
          messageEnglish="Run 'npm run transport' inside scraper/ or wait for auto-sync from scraper/output/society_transport_db.json."
        />
      </div>
    );
  }

  const chartDateData = agg.byDate.map((d) => ({
    date: d.dateDisplay || d.dateIso,
    dispatched: formatQuantityValue(d.qtyQtl, unit),
    accepted: formatQuantityValue(d.acQtl, unit),
    truckTrips: d.truckTrips,
    uniqueTrucks: d.uniqueTrucks ?? d.vehicleCount,
  }));

  const chartTransporterData = agg.byTransporter.slice(0, 10).map((t) => ({
    name: t.transporterName.length > 26 ? `${t.transporterName.slice(0, 24)}..` : t.transporterName,
    dispatched: formatQuantityValue(t.qtyQtl, unit),
    accepted: formatQuantityValue(t.acQtl, unit),
  }));

  const latestRun = (db.extractionLogs || [])[db.extractionLogs.length - 1] || null;
  const uLabel = unit;
  const drillBackTab = drillSourceTab || drillBackStack[drillBackStack.length - 1]?.activeTab || null;

  return (
    <div ref={reportRef} className="module-page fade-in space-y-5">
      {/* Unified Transport & Mapping Workspace Switcher */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 gap-1" role="tablist" aria-label="Transport workspace modes">
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'transport'}
            onClick={() => switchWorkspaceMode('transport')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-all ${
              workspaceMode === 'transport'
                ? 'bg-navy-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-white/80 hover:text-navy-900'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span className="font-family-devanagari">परिवहन व फ्लीट / Transport &amp; Fleet</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'mapping'}
            onClick={() => switchWorkspaceMode('mapping')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-all ${
              workspaceMode === 'mapping'
                ? 'bg-navy-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-white/80 hover:text-navy-900'
            }`}
          >
            <Warehouse className="w-3.5 h-3.5" />
            <span className="font-family-devanagari">परिवहन मेपिंग व गोदाम / Mapping, Godowns &amp; Conversions</span>
          </button>
        </div>
        {workspaceMode === 'mapping' && onRequestBack && (
          <button
            type="button"
            onClick={onRequestBack}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-navy-800 hover:bg-blue-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
        )}
      </div>

      {workspaceMode === 'mapping' ? (
        <TransportMapping embedded />
      ) : (
        <>
      {/* Executive Header (Soft-UI Portal Theme) */}
      <div className="section-card border-l-4 border-l-navy-600 !p-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-9 h-9 rounded-xl bg-navy-50 text-navy-700 border border-navy-100 flex items-center justify-center flex-shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <h1 className="text-base font-bold text-navy-900 tracking-tight font-family-devanagari leading-tight">
                अनाज परिवहन एवं परिवहनकर्ता
              </h1>
              <span className="text-xs font-semibold text-slate-600">Society Level</span>
              {db.metadata?.reconciledAll ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 100% Reconciled
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5" /> {db.metadata?.status || 'Partial'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5 flex-wrap text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-navy-600" />
                Last Sync: {formatDateTime(db.metadata?.lastExtractedAt)}
              </span>
              <span>• Selection: समिति स्तरीय + आज तक</span>
              <a
                href={db.metadata?.sourceUrl || PORTAL_SOURCE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 font-medium underline underline-offset-2"
              >
                Source Portal <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap print:hidden shrink-0">
            <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200">
              {['MT', 'Qtl'].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all ${
                    unit === u ? 'bg-white shadow text-navy-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((open) => !open)}
                aria-expanded={exportMenuOpen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold shadow-xs transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Export <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <button type="button" onClick={() => { handleExportCsv(); setExportMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Download className="w-4 h-4" /> CSV
                  </button>
                  <button type="button" onClick={() => { handleExportExcel(); setExportMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
                    <FileSpreadsheet className="w-4 h-4" /> Excel ({filteredChallans.length})
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <div className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Print &amp; image</div>
                  <ExportActions targetRef={reportRef} filename="society_transportation_report" title="Society Transportation Report" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip (Portal KPICard Theme) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <KPICard
          compact
          accent="navy"
          titleHindi="कुल परिवहन (TC/HC)"
          titleEnglish="Total Lifted Quantity"
          value={`${formatQuantityValue(agg.kpis.totalQtyQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={Truck}
          trendValue={`AC: ${agg.kpis.acCoveragePct}%`}
          onClick={() => {
            drillToChallans({ acStatusFilter: 'all' });
            scrollToViews();
          }}
        />
        <KPICard
          compact
          accent="blue"
          titleHindi="कुल ट्रक चालान"
          titleEnglish="Truck Challans"
          value={agg.kpis.totalChallans.toLocaleString('en-IN')}
          icon={Warehouse}
          onClick={() => {
            drillToChallans({ acStatusFilter: 'all' });
            scrollToViews();
          }}
        />
        <KPICard
          compact
          accent="amber"
          titleHindi="अद्वितीय ट्रक व ट्रिप"
          titleEnglish="Unique Trucks & Trips"
          value={`${agg.kpis.uniqueVehicles} Trucks`}
          icon={Truck}
          trendValue={`${agg.kpis.totalTruckTrips} Trips`}
          onClick={() => {
            setShowAllMasterTrucks(false);
            setSecondaryMenuOpen(true);
            switchTab('trucks');
            scrollToViews();
          }}
        />
        <KPICard
          compact
          accent="emerald"
          titleHindi="स्वीकृति पत्रक (AC Note)"
          titleEnglish="AC Note Verified"
          value={`${agg.kpis.acCoveragePct}%`}
          icon={FileCheck}
          trend={agg.kpis.acCoveragePct >= 90 ? 'up' : 'neutral'}
          onClick={() => {
            drillToChallans({ acStatusFilter: 'issued' });
            scrollToViews();
          }}
        />
        <KPICard
          compact
          accent="indigo"
          titleHindi="लंबित स्वीकृति पत्रक"
          titleEnglish="Pending AC Note"
          value={`${formatQuantityValue(agg.kpis.pendingAcQtyQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={AlertTriangle}
          trendValue={`${(100 - (Number(agg.kpis.acCoveragePct) || 0)).toFixed(1)}% pending`}
          alert={agg.kpis.pendingAcChallans > 0 ? 'warning' : 'ok'}
          onClick={() => {
            drillToChallans({ acStatusFilter: 'pending' });
            scrollToViews();
          }}
        />
      </div>

      {/* Collapsible Filters */}
      {showChallanFilters && <div className="section-card !p-3 space-y-2 print:hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-navy-900 flex-wrap">
            <Filter className="w-4 h-4 text-navy-600" />
            <button type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} className="inline-flex items-center gap-1 hover:text-blue-700">
              Filters ({activeFilterChips.length} active) <ChevronDown className={`w-3.5 h-3.5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
            </button>
            {hasActiveFilters && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] border border-amber-200">
                Showing {filteredChallans.length} of {db.challans.length} challans
              </span>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>

        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {activeFilterChips.map((chip) => (
              <button key={chip.key} type="button" onClick={() => removeFilter(chip.key)} className="inline-flex items-center gap-1 rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800 hover:bg-blue-100" aria-label={`Remove ${chip.label} filter`}>
                {chip.label}<X className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}

        {filtersOpen && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5 pt-1">
          <div className="relative xl:col-span-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Challan No, Vehicle, Society, Godown, AC Note..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-navy-600 outline-none"
            />
          </div>

          <select
            value={pcIdFilter}
            onChange={(e) => { setPcIdFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
          >
            <option value="">All Societies ({filterOptions.societies.length})</option>
            {filterOptions.societies.map(([id, label]) => (
              <option key={id} value={id}>{id} — {label}</option>
            ))}
          </select>

          <select
            value={transporterFilter}
            onChange={(e) => { setTransporterFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
          >
            <option value="">All Transporters ({filterOptions.transporters.length})</option>
            {filterOptions.transporters.map((tr) => (
              <option key={tr} value={tr}>{tr}</option>
            ))}
          </select>

          <select
            value={godownFilter}
            onChange={(e) => { setGodownFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
          >
            <option value="">All Godowns ({filterOptions.godowns.length})</option>
            {filterOptions.godowns.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          <select
            value={acStatusFilter}
            onChange={(e) => { setAcStatusFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
          >
            <option value="all">AC Status: All</option>
            <option value="issued">AC Note Issued</option>
            <option value="pending">Pending AC Note</option>
          </select>

          <select
            value={centerCategoryFilter}
            onChange={(e) => { setCenterCategoryFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
            title="Filter by center category applicable on each challan's transaction date"
          >
            <option value="all">Center Type: All</option>
            <option value="society">Society Level (on Tx Date)</option>
            <option value="godown">Godown Level (on Tx Date)</option>
          </select>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const nextMode = dateFilterMode === 'single' ? 'range' : 'single';
                setDateFilterMode(nextMode);
                if (nextMode === 'single' && dateFrom) setDateTo(dateFrom);
              }}
              title="Toggle Single Date or Date Range"
              className="px-2 py-2 text-[10px] font-bold rounded-lg border border-slate-200 bg-slate-100 hover:bg-slate-200 text-navy-900 whitespace-nowrap"
            >
              {dateFilterMode === 'single' ? '1-Day' : 'Range'}
            </button>
            {dateFilterMode === 'single' ? (
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                title="Single Date"
                className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
              />
            ) : (
              <>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  title="From Date"
                  className="w-1/2 px-2 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  title="To Date"
                  className="w-1/2 px-2 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white outline-none"
                />
              </>
            )}
          </div>
        </div>}
      </div>}

      {/* Primary Views + Fleet, Audit & Logs Menu */}
      <div ref={viewsRef} className="flex flex-col md:flex-row md:items-center justify-between gap-2 print:hidden">
        {drillBackTab && (
          <button type="button" onClick={handleDrillBack} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-navy-800 hover:bg-blue-50">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to {TAB_LABELS[drillBackTab] || 'Previous View'}
          </button>
        )}
        <div role="tablist" aria-label="Transportation report views" className="inline-flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1">
          {[
            { id: 'dates', label: 'Date-wise', count: agg.byDate.length },
            { id: 'challans', label: 'Challans', count: filteredChallans.length },
            { id: 'society_day', label: 'Society-Day', count: societyDayData.rows.length },
            { id: 'societies', label: 'Societies', count: agg.bySociety.length },
          ].map((view) => (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={activeTab === view.id}
              onClick={() => switchTab(view.id)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold transition-all ${activeTab === view.id ? 'bg-white text-navy-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/70 hover:text-navy-800'}`}
            >
              {view.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${activeTab === view.id ? 'bg-navy-50 text-navy-800' : 'bg-slate-200/80 text-slate-600'}`}>
                {view.count.toLocaleString('en-IN')}
              </span>
            </button>
          ))}
        </div>
        <div className="relative shrink-0">
          <button type="button" onClick={() => setSecondaryMenuOpen((open) => !open)} aria-expanded={secondaryMenuOpen} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm hover:border-slate-300 hover:text-navy-900">
            Fleet, Audit &amp; Logs <ChevronDown className={`h-3.5 w-3.5 transition-transform ${secondaryMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {secondaryMenuOpen && (
            <div className="absolute right-0 top-full z-30 mt-2 min-w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {[
                { id: 'trucks', label: 'Truck Master', count: displayedMasterTrucks.length },
                { id: 'audit', label: 'Multi-Challan Audit', count: agg.multiChallanAudit.confirmedClusters.length },
                { id: 'transporters', label: 'Transporters', count: agg.byTransporter.length },
                { id: 'logs', label: 'Extraction Logs', count: db.extractionLogs.length },
              ].map((view) => (
                <button key={view.id} type="button" onClick={() => { switchTab(view.id); setSecondaryMenuOpen(false); }} className={`flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-left text-xs font-semibold ${activeTab === view.id ? 'bg-blue-50 text-navy-900' : 'text-slate-700 hover:bg-slate-50'}`}>
                  <span>{view.label}</span><span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-500">{view.count.toLocaleString('en-IN')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {/* TAB 1: CHALLANS LEDGER */}
      {activeTab === 'challans' && (
        <div className="section-card !p-0 overflow-hidden">
          {drillBackTab && (
            <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2 text-xs print:hidden">
              <span className="text-navy-900 font-medium">
                Filtered drill-down from <strong>{TAB_LABELS[drillBackTab] || 'Previous View'}</strong>
              </span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="data-table text-xs text-left border-collapse">
              <thead className="font-family-devanagari">
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="!px-3 !py-2.5">Society (PC)</th>
                  <th className="!px-2.5 !py-2.5 cursor-pointer" onClick={() => toggleSort('transportDateIso')}>
                    <span className="inline-flex items-center gap-1">परिवहन दिनांक <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5 cursor-pointer" onClick={() => toggleSort('challanNo')}>
                    <span className="inline-flex items-center gap-1">ट्रक चालान क्रमाँक <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5">गाड़ी क्रमाँक</th>
                  <th className="!px-3 !py-2.5">गोदाम (Godown)</th>
                  <th className="!px-2.5 !py-2.5 text-right cursor-pointer" onClick={() => toggleSort('quantityQtl')}>
                    <span className="inline-flex items-center justify-end gap-1">TC/HC ({uLabel}) <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5 text-right">बोरी</th>
                  <th className="!px-3 !py-2.5 cursor-pointer" onClick={() => toggleSort('acceptedQtyQtl')}>
                    <span className="inline-flex items-center gap-1">AC Note / स्वीकृत ({uLabel}) <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5 text-center print:hidden">Trace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedChallans.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                      No matching challan records for selected filters.
                    </td>
                  </tr>
                ) : (
                  pagedChallans.map((ch, idx) => {
                    const hasAc = Boolean(ch.acNoteNo) || ch.acceptedQtyQtl > 0;
                    const serialNo = (safePage - 1) * PAGE_SIZE + idx + 1;
                    const txProfile = getProfile(ch.pcId, ch.transportDateIso);
                    return (
                      <tr
                        key={ch.recordKey}
                        onClick={() => { setSelectedChallan(ch); setShowRawInModal(false); }}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-slate-500 tabular-nums">{serialNo}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-navy-900">{ch.pcId}</span>
                            {txProfile.isConvertedAtDate && (
                              <span
                                className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold uppercase"
                                title={`Category on ${ch.transportDateIso}: ${txProfile.category} (Converted from ${txProfile.initialCategory})`}
                              >
                                {txProfile.category}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 font-family-devanagari max-w-[180px] truncate">
                            {shortSocietyLabel(ch.pcId, ch.societyName)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">{ch.transportDateRaw || '—'}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{ch.transportDateIso || ''}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">{ch.challanNo || '—'}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-semibold text-navy-800">{ch.vehicleNo || '—'}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-800">
                            {getChallanGodown(ch) || <span className="text-amber-700 font-semibold">— (Pending Receipt)</span>}
                          </div>
                          <div className="text-[10px] text-slate-400">{ch.godownType || ''}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-navy-900">
                          {formatQuantityValue(ch.quantityQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                          {(ch.bags ?? 0).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {hasAc ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200 tabular-nums">
                                {formatQuantityValue(ch.acceptedQtyQtl, unit).toFixed(2)} {uLabel}
                              </span>
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5">{ch.acNoteNo}</div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold border border-amber-200 text-[11px]">
                              Pending AC
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center print:hidden">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setSelectedChallan(ch); setShowRawInModal(false); }}
                            className="p-1.5 rounded-lg hover:bg-navy-100 text-navy-700"
                            title="Inspect portal record & source reference"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs print:hidden">
              <div className="text-slate-600">
                Page <strong>{safePage}</strong> of <strong>{totalPages}</strong> ({filteredChallans.length} records)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SOCIETY SUMMARY */}
      {activeTab === 'societies' && (
        <div className="section-card !p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table text-xs text-left border-collapse">
              <thead className="font-family-devanagari">
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="!px-3 !py-2.5">PC ID &amp; Society</th>
                  <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Portal TC/HC ({uLabel})</th>
                  <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Extracted ({uLabel})</th>
                  <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Accepted ({uLabel})</th>
                  <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Pending AC ({uLabel})</th>
                  <th className="!px-2.5 !py-2.5 text-right">AC %</th>
                  <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Challans / Trucks</th>
                  <th className="!px-3 !py-2.5">Godown(s) / गोदाम</th>
                  <th className="!px-2.5 !py-2.5 text-center">Recon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agg.bySociety.map((s, idx) => (
                  <tr
                    key={s.pcId}
                    onClick={() => drillToChallans({ pcIdFilter: s.pcId })}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-3 py-3 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-navy-900">{s.pcId}</span>
                        {s.categoriesAtTx?.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold uppercase">
                            Mixed Periods
                          </span>
                        )}
                      </div>
                      <div className="font-family-devanagari text-slate-700 font-medium">{shortSocietyLabel(s.pcId, s.societyName)}</div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                      {formatQuantityValue(s.parentExpectedQtyQtl, unit).toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-bold text-navy-900">
                      {formatQuantityValue(s.qtyQtl, unit).toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-semibold text-emerald-700">
                      {formatQuantityValue(s.acQtl, unit).toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-semibold text-amber-700">
                      {formatQuantityValue(s.pendingAcQtyQtl, unit).toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-bold">{s.acPercent}%</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {s.challans} / {s.vehicleCount}
                    </td>
                    <td className="px-3 py-3 text-[11px] text-slate-600">
                      <div className="text-slate-700 font-medium">{s.godowns.join(', ')}</div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      {hasActiveFilters ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[11px]">
                          Filtered
                        </span>
                      ) : s.status === 'stale_retained' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold text-[11px]">
                          <AlertTriangle className="w-3 h-3" /> Stale
                        </span>
                      ) : s.reconciled && s.status === 'ok' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[11px]">
                          <CheckCircle2 className="w-3 h-3" /> Exact
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold text-[11px]">
                          <AlertTriangle className="w-3 h-3" /> Check
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {godownAcSla.rows.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50/40 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-navy-900 font-family-devanagari">
                    गोदाम व सर्वेयर अनुसार लंबित स्वीकृति पत्रक SLA / Godown &amp; Surveyor Pending AC Aging ({uLabel})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Pending AC challans bucketed by dispatch age: 0–24h (≤1d), 24–48h (2d), &gt;48h (&gt;2d)
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                    Pending: {godownAcSla.totals.pendingChallans} ({formatQuantityValue(godownAcSla.totals.pendingQtl, unit).toFixed(2)} {uLabel})
                  </span>
                  {godownAcSla.totals.over48hChallans > 0 && (
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                      &gt;48h Critical: {godownAcSla.totals.over48hChallans} ({formatQuantityValue(godownAcSla.totals.over48hQtl, unit).toFixed(2)} {uLabel})
                    </span>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="data-table w-full text-xs text-left border-collapse">
                  <thead>
                    <tr>
                      <th className="px-3 py-2">Destination Godown</th>
                      <th className="px-3 py-2">Mapped Surveyor</th>
                      <th className="px-3 py-2 text-right">Pending Challans</th>
                      <th className="px-3 py-2 text-right">0–24h ({uLabel})</th>
                      <th className="px-3 py-2 text-right">24–48h ({uLabel})</th>
                      <th className="px-3 py-2 text-right">&gt;48h Critical ({uLabel})</th>
                      <th className="px-3 py-2 text-right">Total Pending ({uLabel})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {godownAcSla.rows.map((g) => (
                      <tr key={g.godownName} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold text-navy-900">{g.godownName}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {g.surveyor ? `${g.surveyor.name} (${g.surveyor.mobile})` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{g.pendingChallans}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatQuantityValue(g.within24hQtl, unit).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono text-amber-700">{formatQuantityValue(g.within48hQtl, unit).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-rose-700">{formatQuantityValue(g.over48hQtl, unit).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-navy-900">{formatQuantityValue(g.pendingQtl, unit).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TRANSPORTER ANALYTICS */}
      {activeTab === 'transporters' && (
        <div className="space-y-4">
          {chartTransporterData.length > 0 && (
            <div className="section-card !p-4">
              <h3 className="text-sm font-bold text-navy-900 mb-3 font-family-devanagari">
                परिवहनकर्ता अनुसार कुल परिवहन व स्वीकृति मात्रा ({uLabel})
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartTransporterData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="dispatched" name={`TC/HC Dispatched (${uLabel})`} fill="#1e3a5f" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="accepted" name={`AC Accepted (${uLabel})`} fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            {agg.byTransporter.map((t) => (
              <div key={t.transporterName} className="section-card !p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-navy-950">{t.transporterName}</h4>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {t.societyCount} Societies • {t.godownCount} Godowns • {t.vehicleCount} Trucks • {t.challans} Challans
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs tabular-nums">
                    <div>
                      <span className="text-slate-400 block">Dispatched</span>
                      <strong className="text-navy-900 text-sm">{formatQuantityValue(t.qtyQtl, unit).toFixed(2)} {uLabel}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Accepted ({t.acPercent}%)</span>
                      <strong className="text-emerald-700 text-sm">{formatQuantityValue(t.acQtl, unit).toFixed(2)} {uLabel}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Pending AC</span>
                      <strong className="text-amber-700 text-sm">{formatQuantityValue(t.pendingAcQtyQtl, unit).toFixed(2)} {uLabel}</strong>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {t.vehicles.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => drillToChallans({ search: v })}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-blue-50 text-slate-700 hover:text-navy-900 font-mono text-[11px] font-semibold transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: DATE-WISE HISTORY */}
      {activeTab === 'dates' && (
        <div className="space-y-4">
          {chartDateData.length > 0 && (
            <div className="section-card !p-4">
              <h3 className="text-sm font-bold text-navy-900 mb-3 font-family-devanagari flex items-center gap-2">
                <Calendar className="w-4 h-4 text-navy-600" />
                दिनांकवार अनाज परिवहन एवं AC सत्यापन प्रवृत्ति ({uLabel}) — Truck Trips
              </h3>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartDateData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={50} />
                    <YAxis yAxisId="qty" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="trips" orientation="right" tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Bar yAxisId="qty" dataKey="dispatched" name={`Dispatched (${uLabel})`} fill="#1e3a5f" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar yAxisId="qty" dataKey="accepted" name={`AC Accepted (${uLabel})`} fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Line yAxisId="trips" type="monotone" dataKey="truckTrips" name="Truck Trips" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3.5 }} isAnimationActive={false} />
                    <Line yAxisId="trips" type="monotone" dataKey="uniqueTrucks" name="Unique Trucks" stroke="#6366f1" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3 }} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="section-card !p-0 overflow-hidden w-full max-w-[960px]">
            <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 text-[11px] text-slate-600">
              <strong>Truck Trips</strong> merges same-vehicle split challans while separating 2nd trips (&gt;{tripRules.maxGapMinutes}m gap, godown/society change, or Truck Master load cap);{' '}
              <strong>Unique Trucks</strong> counts distinct normalized vehicles (+ repeat-trip badge).
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs text-left border-collapse">
                <thead className="font-family-devanagari">
                  <tr>
                    <th className="!px-2.5 !py-2 w-10 text-center">क्र.</th>
                    <th className="!px-3 !py-2 !whitespace-nowrap">दिनांक (Date)</th>
                    <th className="!px-2.5 !py-2 !whitespace-normal leading-tight text-right w-24">
                      <div>ट्रक ट्रिप</div>
                      <div className="text-[10px] font-medium opacity-80">Truck Trips</div>
                    </th>
                    <th className="!px-2.5 !py-2 !whitespace-normal leading-tight text-right w-28">
                      <div>अद्वितीय ट्रक</div>
                      <div className="text-[10px] font-medium opacity-80">Unique Trucks</div>
                    </th>
                    <th className="!px-2.5 !py-2 !whitespace-normal leading-tight text-right w-24">
                      <div>Dispatched</div>
                      <div className="text-[10px] font-medium opacity-80">({uLabel})</div>
                    </th>
                    <th className="!px-2.5 !py-2 text-right w-20">Bags</th>
                    <th className="!px-2.5 !py-2 !whitespace-normal leading-tight text-right w-24">
                      <div>AC Accepted</div>
                      <div className="text-[10px] font-medium opacity-80">({uLabel})</div>
                    </th>
                    <th className="!px-2.5 !py-2 !whitespace-normal leading-tight text-right w-24">
                      <div>Pending AC</div>
                      <div className="text-[10px] font-medium opacity-80">({uLabel})</div>
                    </th>
                    <th className="!px-2.5 !py-2 text-right w-20">Societies</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {agg.byDate.map((d, idx) => {
                    const uniqueVal = d.uniqueTrucks ?? d.vehicleCount;
                    const repeatList = d.repeatTripVehicleList || [];
                    const repeatTooltip =
                      repeatList.length > 0
                        ? `Repeat trips: ${repeatList.map((r) => `${r.vehicleNo} (${r.trips}×)`).join(', ')}`
                        : 'Single trip per truck';
                    return (
                      <tr
                        key={d.dateIso}
                        onClick={() => {
                          if (d.dateIso !== 'unknown') {
                            drillToChallans({ dateFrom: d.dateIso, dateTo: d.dateIso });
                          }
                        }}
                        className="hover:bg-blue-50/40 cursor-pointer"
                      >
                        <td className="!px-2.5 !py-2 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="!px-3 !py-2 font-semibold text-navy-900 whitespace-nowrap">
                          {d.dateDisplay} <span className="text-[10px] font-mono text-slate-400">({d.dateIso})</span>
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-bold text-navy-900">{d.truckTrips}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums whitespace-nowrap" title={repeatTooltip}>
                          <button type="button" onClick={(e) => { e.stopPropagation(); drillToTruckMasterForDate(d.dateIso); }} className="font-semibold text-blue-700 underline decoration-blue-200 underline-offset-2 hover:text-navy-900" title={`View ${uniqueVal} trucks for ${d.dateDisplay}`}>
                            {uniqueVal}
                          </button>
                          {d.repeatTripTrucks > 0 && (
                            <>
                              {' '}
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                +{d.repeatTripTrucks} repeat
                              </span>
                            </>
                          )}
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-bold text-navy-900">
                          <button type="button" onClick={(e) => { e.stopPropagation(); if (d.dateIso !== 'unknown') drillToChallans({ dateFrom: d.dateIso, dateTo: d.dateIso }); }} className="font-bold text-navy-900 underline decoration-slate-300 underline-offset-2 hover:text-blue-700" title={`View challans for ${d.dateDisplay}`}>
                            {formatQuantityValue(d.qtyQtl, unit).toFixed(2)}
                          </button>
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums text-slate-700">{d.bags.toLocaleString('en-IN')}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-emerald-700">
                          {formatQuantityValue(d.acQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-amber-700">
                          {formatQuantityValue(d.pendingAcQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums">{d.societyCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4.1: CONSOLIDATED SOCIETY-DAY REPORT */}
      {activeTab === 'society_day' && (
        <div className="space-y-4">
          <div className="section-card !p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari flex items-center gap-2">
                  <Layers className="w-4 h-4 text-navy-600" />
                  समिति-दिनांक समेकित परिवहन रिपोर्ट (Consolidated Society-Wise Day-Wise Report)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {societyDayData.groups.length} group(s) • {societyDayData.rows.length} society-day row(s) •{' '}
                  {societyDayData.grandTotal.activeSocietyCount} active societies • {societyDayData.grandTotal.dateCount} date(s) •{' '}
                  {societyDayData.grandTotal.distinctVehicles} distinct vehicle(s)
                </p>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200">
                  {[
                    { id: 'society_first', label: 'Society-wise Daily' },
                    { id: 'date_first', label: 'Date-wise by Society' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setSocietyDayGrouping(mode.id)}
                      className={`px-3 py-1 text-[11px] font-bold rounded-lg transition-all ${
                        societyDayGrouping === mode.id
                          ? 'bg-white shadow text-navy-800'
                          : 'text-gray-500 hover:text-gray-800'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeZeroDispatch}
                    onChange={(e) => setIncludeZeroDispatch(e.target.checked)}
                    className="rounded border-slate-300 text-navy-700 focus:ring-navy-500"
                  />
                  <span>Include 0-Dispatch Active Society-Days</span>
                </label>
              </div>
            </div>

            {societyDayData.zeroDispatchSuppressed && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 text-amber-600" />
                <span>
                  0-dispatch society-day rows are temporarily suppressed while an exclusive Transporter, Godown, or AC Note Issued filter is active.
                </span>
              </div>
            )}
          </div>

          <div className="section-card !p-0 overflow-hidden">
            {societyDayData.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No society-day records match the current filters.
              </div>
            ) : (
              <div className="overflow-auto max-h-[70vh]">
                <table className="data-table w-full text-xs text-left border-collapse">
                  <thead className="font-family-devanagari">
                    <tr>
                      <th className="!px-2.5 !py-2 w-10 text-center">क्र.</th>
                      <th className="!px-3 !py-2 !whitespace-nowrap">दिनांक (Date)</th>
                      <th className="!px-3 !py-2">PC ID &amp; समिति / Society</th>
                      <th className="!px-2.5 !py-2 text-right">ट्रक ट्रिप</th>
                      <th className="!px-2.5 !py-2 text-right">अद्वितीय ट्रक</th>
                      <th className="!px-2.5 !py-2 text-right">चालान</th>
                      <th className="!px-2.5 !py-2 text-right">Dispatched ({uLabel})</th>
                      <th className="!px-2.5 !py-2 text-right">Bags</th>
                      <th className="!px-2.5 !py-2 text-right">AC Accepted</th>
                      <th className="!px-2.5 !py-2 text-right">Pending AC</th>
                      <th className="!px-2.5 !py-2 text-right">AC %</th>
                      <th className="!px-3 !py-2">गोदाम / Godown(s)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      let runningIdx = 0;
                      return societyDayData.groups.map((group) => (
                        <React.Fragment key={group.groupKey}>
                          {group.rows.map((row) => {
                            runningIdx += 1;
                            const repeatList = row.repeatTripVehicleList || [];
                            const repeatTooltip =
                              repeatList.length > 0
                                ? `Repeat trips: ${repeatList.map((r) => `${r.vehicleNo} (${r.trips}×)`).join(', ')}`
                                : 'Single trip per truck';
                            const clickable = !row.isZeroDispatch;
                            return (
                              <tr
                                key={row.key}
                                onClick={() => {
                                  if (!clickable) return;
                                  drillToChallans({
                                    pcIdFilter: row.pcId,
                                    ...(row.dateIso && row.dateIso !== 'unknown'
                                      ? { dateFrom: row.dateIso, dateTo: row.dateIso }
                                      : {}),
                                  });
                                }}
                                className={
                                  clickable
                                    ? 'hover:bg-blue-50/50 cursor-pointer'
                                    : '!bg-slate-50/70 text-slate-400 cursor-default'
                                }
                                title={
                                  clickable
                                    ? `View challans for ${shortSocietyLabel(row.pcId, row.societyName)} on ${row.dateDisplay}`
                                    : 'No challans dispatched on this date'
                                }
                              >
                                <td className="!px-2.5 !py-2 text-center font-mono text-slate-500 tabular-nums">{runningIdx}</td>
                                <td className="!px-3 !py-2 font-semibold text-navy-900 whitespace-nowrap">
                                  {row.dateDisplay}{' '}
                                  <span className="text-[10px] font-mono text-slate-400">({row.dateIso})</span>
                                </td>
                                <td className="!px-3 !py-2">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-bold text-navy-900">{row.pcId}</span>
                                    <span className="font-semibold text-slate-800">
                                      {shortSocietyLabel(row.pcId, row.societyName)}
                                    </span>
                                    {row.centerCategory === 'godown' && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold uppercase">
                                        Godown
                                      </span>
                                    )}
                                    {row.isZeroDispatch && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-600 text-[9px] font-bold">
                                        0-Dispatch
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums font-bold text-navy-900">{row.truckTrips}</td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums whitespace-nowrap" title={repeatTooltip}>
                                  <span className="font-semibold text-blue-700">{row.uniqueTrucks}</span>
                                  {row.repeatTripTrucks > 0 && (
                                    <>
                                      {' '}
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                        +{row.repeatTripTrucks} repeat
                                      </span>
                                    </>
                                  )}
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums text-slate-700">{row.challans}</td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums font-bold text-navy-900">
                                  {formatQuantityValue(row.qtyQtl, unit).toFixed(2)}
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums text-slate-700">
                                  {Number(row.bags || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-emerald-700">
                                  {formatQuantityValue(row.acQtl, unit).toFixed(2)}
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-amber-700">
                                  {formatQuantityValue(row.pendingAcQtyQtl, unit).toFixed(2)}
                                </td>
                                <td className="!px-2.5 !py-2 text-right tabular-nums">
                                  <span
                                    className={`font-semibold ${
                                      row.acPercent >= 90
                                        ? 'text-emerald-700'
                                        : row.acPercent > 0
                                        ? 'text-amber-700'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {row.acPercent}%
                                  </span>
                                </td>
                                <td className="!px-3 !py-2 text-slate-600 text-[11px] max-w-[240px]">
                                  {(row.godowns || []).length > 0 ? row.godowns.join(', ') : '—'}
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="!bg-slate-100/90 hover:!bg-slate-100 border-t border-b border-slate-200 font-bold text-navy-900">
                            <td className="!px-2.5 !py-2 text-center text-[10px] text-slate-500">∑</td>
                            <td colSpan={2} className="!px-3 !py-2 text-xs text-navy-900">
                              {societyDayGrouping === 'date_first' ? 'Daily Subtotal' : 'Society Subtotal'}:{' '}
                              <span className="font-semibold text-blue-800">{group.label}</span>{' '}
                              <span className="text-[10px] font-normal text-slate-500">
                                ({group.rowCount} row{group.rowCount === 1 ? '' : 's'})
                              </span>
                            </td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">{group.truckTrips}</td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">{group.uniqueTrucks}</td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">{group.challans}</td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">
                              {formatQuantityValue(group.qtyQtl, unit).toFixed(2)}
                            </td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">
                              {Number(group.bags || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums text-emerald-700">
                              {formatQuantityValue(group.acQtl, unit).toFixed(2)}
                            </td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums text-amber-700">
                              {formatQuantityValue(group.pendingAcQtyQtl, unit).toFixed(2)}
                            </td>
                            <td className="!px-2.5 !py-2 text-right tabular-nums">{group.acPercent}%</td>
                            <td className="!px-3 !py-2 text-[11px] font-medium text-slate-600">
                              {(group.godowns || []).length > 0 ? `${group.godowns.length} godown(s)` : '—'}
                            </td>
                          </tr>
                        </React.Fragment>
                      ));
                    })()}
                  </tbody>
                  <tfoot className="sticky bottom-0 z-20 bg-navy-900 text-white font-bold text-xs">
                    <tr>
                      <td className="!px-2.5 !py-2.5 text-center">Σ</td>
                      <td colSpan={2} className="!px-3 !py-2.5">
                        Grand Total ({societyDayData.grandTotal.societyCount} societies • {societyDayData.grandTotal.dateCount} dates)
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums">{societyDayData.grandTotal.truckTrips}</td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums" title="Distinct normalized vehicles across filtered view">
                        {societyDayData.grandTotal.distinctVehicles}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums">{societyDayData.grandTotal.challans}</td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                        {formatQuantityValue(societyDayData.grandTotal.qtyQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                        {Number(societyDayData.grandTotal.bags || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums text-emerald-300">
                        {formatQuantityValue(societyDayData.grandTotal.acQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums text-amber-300">
                        {formatQuantityValue(societyDayData.grandTotal.pendingAcQtyQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-right tabular-nums">{societyDayData.grandTotal.acPercent}%</td>
                      <td className="!px-3 !py-2.5 text-[11px] text-slate-200">
                        {(societyDayData.grandTotal.godowns || []).length} godown(s)
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4.2: TRUCK MASTER */}
      {activeTab === 'trucks' && (
        <div className="space-y-4">
          <div className="section-card !p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                ट्रक मास्टर व अधिकतम भार क्षमता डेटाबेस (Auto-Updated Truck Master)
              </h3>
              <p className="text-xs text-slate-500">
                Tracks each truck&apos;s maximum single-challan and single-trip weight to reconcile split challans vs 2nd same-day dispatches, and auto-registers new vehicles.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 mr-1">
                <button
                  type="button"
                  onClick={() => setShowAllMasterTrucks(true)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    showAllMasterTrucks ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Master ({allMasterTrucks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllMasterTrucks(false)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    !showAllMasterTrucks ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Filtered ({agg.byTruck.length})
                </button>
              </div>
              {['ALL', 'IDLE_TODAY', 'LOW_LOAD', '30+ MT (Heavy)', '27–29.9 MT (Standard+)', '26–26.9 MT (Medium)', '<26 MT (Light / 24 MT)'].map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setTruckClassFilter(cls)}
                  className={`px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
                    truckClassFilter === cls
                      ? 'bg-navy-900 text-white border-navy-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cls === 'ALL'
                    ? `All (${displayedMasterTrucks.length})`
                    : cls === 'IDLE_TODAY'
                      ? `Idle Today (${fleetUtilization.idleCount})`
                      : cls === 'LOW_LOAD'
                        ? `Avg <24 MT (${fleetUtilization.lowLoadCount})`
                        : cls}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                Active Today ({fleetUtilization.referenceYmd}): {fleetUtilization.activeTodayCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                Idle Today (active in last 5d): {fleetUtilization.idleCount}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                Under-loaded (&lt;24 MT avg): {fleetUtilization.lowLoadCount}
              </span>
            </div>
          </div>

          <div className="section-card !p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="data-table text-xs text-left border-collapse">
                <thead className="font-family-devanagari">
                  <tr>
                    <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                    <th className="!px-3 !py-2.5">गाड़ी क्रमाँक</th>
                    <th className="!px-3 !py-2.5">Capacity Class</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Max Challan Wt ({uLabel})</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Max Trip Wt ({uLabel})</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Max Trip Bags</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Avg Trip ({uLabel})</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Trips / Challans</th>
                    <th className="!px-2.5 !py-2.5 !whitespace-normal leading-tight text-right">Total Lifted ({uLabel})</th>
                    <th className="!px-3 !py-2.5">Challans &amp; Dates</th>
                    <th className="!px-3 !py-2.5">Societies &amp; Godowns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedMasterTrucks
                    .filter((t) => {
                      if (truckClassFilter === 'ALL') return true;
                      if (truckClassFilter === 'IDLE_TODAY') return fleetUtilization.idleSet.has(t.vehicleNo);
                      if (truckClassFilter === 'LOW_LOAD') return (Number(t.avgTripQtyQtl) || 0) > 0 && (Number(t.avgTripQtyQtl) || 0) < 240;
                      return t.capacityClass === truckClassFilter;
                    })
                    .map((t, idx) => (
                      <tr
                        key={t.vehicleNo}
                        onClick={() => drillToChallans({ search: t.vehicleNo })}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-navy-950">{t.vehicleNo}</span>
                            {t.isNewInLastRun && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                NEW
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400">{t.daysActive} day(s) active</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                            {t.capacityClass}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-700">
                          {formatQuantityValue(t.maxChallanQtyQtl, unit).toFixed(2)}
                          <div className="text-[10px] text-slate-400">{t.maxChallanBags} bags</div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-navy-900">
                          {formatQuantityValue(t.maxTripQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {t.maxTripBags.toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                          {formatQuantityValue(t.avgTripQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <strong className="text-navy-900">{t.tripCount}</strong> / <span className="text-slate-500">{t.challanCount}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                          {formatQuantityValue(t.totalQtyQtl, unit).toFixed(2)}
                          <div className="text-[10px] font-normal text-slate-500 whitespace-nowrap">
                            {Number(t.totalBags || 0).toLocaleString('en-IN')} bags • {Number(t.totalQtyQtl || 0).toFixed(2)} Qtl
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-600 min-w-[220px] whitespace-normal break-words align-top">
                          <div className="font-mono text-slate-700 leading-relaxed" title={(t.challanNumbers || []).join(', ')}>
                            {(t.challanNumbers || []).join(', ') || '—'}
                          </div>
                          <div className="text-[10px] text-slate-400 leading-relaxed mt-0.5" title={(t.dateDisplayList || t.dates || []).join(', ')}>
                            {(t.dateDisplayList || t.dates || []).join(', ') || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-600 min-w-[200px] whitespace-normal break-words align-top">
                          <div className="font-mono text-slate-700">{t.societies.join(', ')}</div>
                          <div className="text-slate-500 leading-relaxed mt-0.5" title={t.godowns.join(', ')}>
                            {t.godowns.join(', ')}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4.5: MULTI-CHALLAN AUDIT (CONFIRMED + SUSPECTED REVIEW) */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          {/* Configurable Rule Bar */}
          <div className="section-card !p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  मल्टी-चालान पहचान नियम (Non-Destructive Rule Settings)
                </h3>
                <p className="text-xs text-slate-500">
                  Original portal challans are preserved untouched. Only matching Vehicle No clusters count toward Truck Trips; unresolved &lt;{(tripRules.smallLoadQtl / 10).toFixed(0)} MT consecutive pairs (missing/unpaired vehicles within {tripRules.maxGapMinutes}m) are flagged separately below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTripRules(DEFAULT_TRIP_RULES)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 hover:text-navy-900 px-2.5 py-1 rounded-lg border border-slate-200 bg-white self-start shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">Small Challan (&lt; Qtl)</span>
                <input
                  type="number"
                  min={50}
                  max={300}
                  value={tripRules.smallLoadQtl}
                  onChange={(e) => setTripRules((r) => ({ ...r, smallLoadQtl: Math.max(50, Number(e.target.value) || 200) }))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">Benchmark (Qtl)</span>
                <input
                  type="number"
                  min={100}
                  max={400}
                  value={tripRules.benchmarkQtl}
                  onChange={(e) => setTripRules((r) => ({ ...r, benchmarkQtl: Math.max(100, Number(e.target.value) || 240) }))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">Benchmark (Bags)</span>
                <input
                  type="number"
                  min={250}
                  max={1000}
                  value={tripRules.benchmarkBags}
                  onChange={(e) => setTripRules((r) => ({ ...r, benchmarkBags: Math.max(250, Number(e.target.value) || 600) }))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">Max Single Trip (Qtl)</span>
                <input
                  type="number"
                  min={200}
                  max={500}
                  value={tripRules.maxTripQtl}
                  onChange={(e) => setTripRules((r) => ({ ...r, maxTripQtl: Math.max(200, Number(e.target.value) || 350) }))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 block">Max Issue Gap (Min)</span>
                <input
                  type="number"
                  min={15}
                  max={360}
                  value={tripRules.maxGapMinutes}
                  onChange={(e) => setTripRules((r) => ({ ...r, maxGapMinutes: Math.max(15, Number(e.target.value) || 120) }))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50"
                />
              </label>
              <div className="space-y-1.5 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!tripRules.requireBothSmall}
                    onChange={(e) => setTripRules((r) => ({ ...r, requireBothSmall: !e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  <span className="text-[11px] font-semibold text-slate-700">Allow mixed (&gt;20 MT + top-up)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tripRules.useTruckMasterCap !== false}
                    onChange={(e) => setTripRules((r) => ({ ...r, useTruckMasterCap: e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  <span className="text-[11px] font-semibold text-slate-700">Use Truck Master capacity limit</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section 1: Confirmed Same-Vehicle Multi-Challan Clusters */}
          <div className="section-card !p-0 overflow-hidden">
            <div className="px-4 py-3 bg-emerald-50/80 border-b border-emerald-100 flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Confirmed Multi-Challan Truck Loads ({agg.multiChallanAudit.confirmedClusters.length} clusters • {agg.multiChallanAudit.summary.confirmedChallansMerged} challans → -{agg.multiChallanAudit.summary.challansSavedByMerge} duplicate load counts)
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table text-xs text-left border-collapse">
                <thead className="font-family-devanagari">
                  <tr>
                    <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                    <th className="!px-3 !py-2.5">Date</th>
                    <th className="!px-3 !py-2.5">Society (PC)</th>
                    <th className="!px-2.5 !py-2.5">गाड़ी क्रमाँक</th>
                    <th className="!px-3 !py-2.5">Merged Challans</th>
                    <th className="!px-3 !py-2.5">Godown</th>
                    <th className="!px-2.5 !py-2.5 text-right">Span (min)</th>
                    <th className="!px-2.5 !py-2.5 text-right">Combined ({uLabel})</th>
                    <th className="!px-2.5 !py-2.5 text-right">Bags</th>
                    <th className="!px-2.5 !py-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {agg.multiChallanAudit.confirmedClusters.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                        No confirmed multi-challan clusters under active filters.
                      </td>
                    </tr>
                  ) : (
                    agg.multiChallanAudit.confirmedClusters.map((cl, idx) => (
                      <tr
                        key={cl.clusterId}
                        onClick={() => { setSelectedChallan(cl.challans[0]); setShowRawInModal(false); }}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-semibold">{cl.dateDisplay}</td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-bold text-navy-900">{cl.pcId}</span>{' '}
                          <span className="text-slate-600 font-family-devanagari">{shortSocietyLabel(cl.pcId, cl.societyName)}</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-navy-900">{cl.vehicleNo}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold text-slate-800">{cl.challanNos.join(' + ')}</div>
                          <div className="text-[10px] text-slate-500">
                            {cl.challans.map((c) => `${formatQuantityValue(c.quantityQtl, unit)} ${uLabel}`).join(' + ')}
                            {!cl.isConsecutive && ' • Interleaved'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{cl.godown || '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                          {cl.timeSpanMin !== null ? `${cl.timeSpanMin}m` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-navy-900">
                          {formatQuantityValue(cl.totalQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{cl.totalBags.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              cl.meetsBenchmark
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {cl.meetsBenchmark ? 'Confirmed ≥24 MT' : 'Confirmed Split'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Unresolved Suspected Consecutive <20 MT Pairs Without Vehicle Match */}
          <div className="section-card !p-0 overflow-hidden">
            <div
              className={`px-4 py-3 border-b flex items-center justify-between flex-wrap gap-2 ${
                agg.multiChallanAudit.suspectedPairs.length === 0
                  ? 'bg-emerald-50/70 border-emerald-100'
                  : 'bg-amber-50/70 border-amber-100'
              }`}
            >
              <div
                className={`text-xs font-bold flex items-center gap-1.5 ${
                  agg.multiChallanAudit.suspectedPairs.length === 0 ? 'text-emerald-900' : 'text-amber-900'
                }`}
              >
                {agg.multiChallanAudit.suspectedPairs.length === 0 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                )}
                Unresolved Suspected &lt;{(tripRules.smallLoadQtl / 10).toFixed(0)} MT Pairs — Review Queue ({agg.multiChallanAudit.suspectedPairs.length} pairs)
              </div>
            </div>
            {agg.multiChallanAudit.suspectedPairs.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-emerald-800 bg-white">
                All &lt;{(tripRules.smallLoadQtl / 10).toFixed(0)} MT challans are cleanly verified against confirmed vehicle truck loads — <strong>0 unresolved suspected pairs</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table text-xs text-left border-collapse">
                  <thead className="font-family-devanagari">
                    <tr>
                      <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                      <th className="!px-3 !py-2.5">Date &amp; Society</th>
                      <th className="!px-3 !py-2.5">Consecutive Pair</th>
                      <th className="!px-3 !py-2.5">Vehicles Observed</th>
                      <th className="!px-2.5 !py-2.5 text-right">Gap (min)</th>
                      <th className="!px-2.5 !py-2.5 text-right">Combined ({uLabel})</th>
                      <th className="!px-2.5 !py-2.5 text-right">Bags</th>
                      <th className="!px-3 !py-2.5">Audit Finding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {agg.multiChallanAudit.suspectedPairs.map((sp, idx) => (
                      <tr key={sp.pairId} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-800">{sp.dateDisplay}</div>
                          <div className="text-[11px] font-mono text-navy-800">{sp.pcId}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          <div className="font-bold text-slate-900">{sp.challanA.challanNo} + {sp.challanB.challanNo}</div>
                          <div className="text-[10px] text-slate-500">
                            {formatQuantityValue(sp.challanA.quantityQtl, unit)} + {formatQuantityValue(sp.challanB.quantityQtl, unit)} {uLabel}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          {sp.challanA.vehicleNo || 'MISSING'} vs {sp.challanB.vehicleNo || 'MISSING'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                          {sp.timeGapMin !== null ? `${sp.timeGapMin}m` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-amber-800">
                          {formatQuantityValue(sp.combinedQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{sp.combinedBags}</td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-700">{sp.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(agg.multiChallanAudit.resolvedCrossVehiclePairs || []).length > 0 && (
              <details className="border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-600 hover:text-navy-900">
                  Resolved Cross-Vehicle Consecutive Pairs ({agg.multiChallanAudit.resolvedCrossVehiclePairs.length} verified separately in confirmed truck loads / outside time window)
                </summary>
                <div className="overflow-x-auto mt-2 rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-[11px] text-left border-collapse">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="px-2.5 py-2 w-10 text-center">क्र.</th>
                        <th className="px-2.5 py-2">Date &amp; Society</th>
                        <th className="px-2.5 py-2">Consecutive Pair</th>
                        <th className="px-2.5 py-2">Verified Vehicles</th>
                        <th className="px-2.5 py-2 text-right">Gap (min)</th>
                        <th className="px-2.5 py-2 text-right">Combined ({uLabel})</th>
                        <th className="px-2.5 py-2">Resolution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {agg.multiChallanAudit.resolvedCrossVehiclePairs.map((rp, idx) => (
                        <tr key={rp.pairId}>
                          <td className="px-2.5 py-2 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="px-2.5 py-2">{rp.dateDisplay} ({rp.pcId})</td>
                          <td className="px-2.5 py-2 font-mono">{rp.challanA.challanNo} + {rp.challanB.challanNo}</td>
                          <td className="px-2.5 py-2 font-mono">{rp.challanA.vehicleNo} vs {rp.challanB.vehicleNo}</td>
                          <td className="px-2.5 py-2 text-right tabular-nums">{rp.timeGapMin !== null ? `${rp.timeGapMin}m` : '—'}</td>
                          <td className="px-2.5 py-2 text-right tabular-nums">{formatQuantityValue(rp.combinedQtyQtl, unit).toFixed(2)}</td>
                          <td className="px-2.5 py-2 text-slate-600">{rp.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: EXTRACTION LOGS & TRACEABILITY */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          {/* Read-Only Scheduler & Mode Banner */}
          <div className="section-card border-l-4 border-l-blue-600 !p-4 space-y-2">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Activity className="w-4 h-4 text-blue-700 flex-shrink-0" />
                <h3 className="text-sm font-bold text-navy-900">
                  Incremental Sync &amp; Completeness Status (Read-Only)
                </h3>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    completenessData.scheduleBanner.isFallbackMode
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200'
                  }`}
                >
                  {completenessData.scheduleBanner.modeLabel}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 flex items-center gap-3 flex-wrap">
                <span>
                  Last Scheduled: <strong>{formatDateTime(completenessData.scheduleBanner.lastScheduledRunAt)}</strong>
                </span>
                <span>
                  Last Full Verify: <strong>{formatDateTime(completenessData.scheduleBanner.lastFullReverifyAt)}</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
                Schedule: <strong>{completenessData.scheduleBanner.windowsText}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
                Startup Catch-Up:{' '}
                <strong className={completenessData.scheduleBanner.catchUpEnabled ? 'text-emerald-700' : 'text-slate-600'}>
                  {completenessData.scheduleBanner.catchUpEnabled ? 'Enabled' : 'Disabled'}
                </strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
                Re-verify: <strong>{completenessData.scheduleBanner.reverifyRuleText}</strong>
              </span>
              {completenessData.scheduleBanner.fallbackReason && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  Fallback Reason: <strong>{completenessData.scheduleBanner.fallbackReason}</strong>
                </span>
              )}
            </div>
          </div>

          {/* 4 Completeness KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <KPICard
              accent="emerald"
              titleHindi="पूर्ण सत्यापित दिनांक"
              titleEnglish="Complete Dates"
              value={completenessData.kpis.completeDates}
              icon={CheckCircle2}
              alert={completenessData.kpis.totalDates > 0 && completenessData.kpis.completeDates === completenessData.kpis.totalDates ? 'ok' : null}
              subValue={`of ${completenessData.kpis.totalDates} tracked date(s)`}
            />
            <KPICard
              accent="amber"
              titleHindi="लंबित / अपूर्ण कार्य"
              titleEnglish="Pending / Incomplete Tasks"
              value={completenessData.kpis.pendingIncompleteTasks}
              icon={Clock}
              alert={completenessData.kpis.pendingIncompleteTasks > 0 ? 'warning' : 'ok'}
              subValue="PENDING, PARTIAL, STALE_REVERIFY, IN_PROGRESS"
            />
            <KPICard
              accent="navy"
              titleHindi="असफल कार्य"
              titleEnglish="Failed Tasks"
              value={completenessData.kpis.failedTasks}
              icon={AlertTriangle}
              alert={completenessData.kpis.failedTasks > 0 ? 'critical' : 'ok'}
              subValue={completenessData.kpis.failedTasks > 0 ? 'Requires next scheduled retry' : 'Zero failed society-date tasks'}
            />
            <KPICard
              accent="indigo"
              titleHindi="लंबित AC पुनः सत्यापन"
              titleEnglish="Pending-AC Re-verify Queue"
              value={completenessData.kpis.pendingAcQueueDates}
              icon={FileCheck}
              alert={completenessData.kpis.pendingAcQueueDates > 0 ? 'warning' : 'ok'}
              subValue={`${completenessData.kpis.pendingAcQueueChallans} pending-AC challan(s) queued`}
            />
          </div>

          {/* Run Audit History Table */}
          <div className="section-card !p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-navy-900">Run Audit History</h3>
                <p className="text-xs text-slate-500">
                  Per-run record lifecycle counts across extracted, updated, duplicate, archived, and missed challans.
                </p>
              </div>
              <span className="text-xs text-slate-500 font-semibold">
                {completenessData.runAuditRows.length} run(s) recorded
              </span>
            </div>

            {completenessData.runAuditRows.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No extraction run history recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="data-table text-xs text-left border-collapse">
                  <thead className="font-family-devanagari">
                    <tr>
                      <th className="!px-3 !py-2">Run ID</th>
                      <th className="!px-3 !py-2">Slot / Mode</th>
                      <th className="!px-3 !py-2">Finished</th>
                      <th className="!px-2.5 !py-2">Status</th>
                      <th className="!px-2.5 !py-2 text-right">OK / Fail</th>
                      <th className="!px-2.5 !py-2 text-right">Extracted</th>
                      <th className="!px-2.5 !py-2 text-right">Updated</th>
                      <th className="!px-2.5 !py-2 text-right">Duplicate</th>
                      <th className="!px-2.5 !py-2 text-right">Archived</th>
                      <th className="!px-2.5 !py-2 text-right">Missed</th>
                      <th className="!px-3 !py-2">Queued Dates / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {completenessData.runAuditRows.map((run, idx) => (
                      <tr key={`${run.runId}-${idx}`}>
                        <td className="!px-3 !py-2 font-mono font-bold text-navy-900 whitespace-nowrap">{run.runId}</td>
                        <td className="!px-3 !py-2 whitespace-nowrap">
                          <div className="font-semibold text-slate-700">{run.slotKey || 'manual'}</div>
                          {run.mode && <div className="text-[10px] font-mono text-slate-400">{run.mode}</div>}
                        </td>
                        <td className="!px-3 !py-2 text-slate-600 whitespace-nowrap">{formatDateTime(run.finishedAt || run.startedAt)}</td>
                        <td className="!px-2.5 !py-2"><TaskStatusBadge status={run.status} /></td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-emerald-700">{run.societiesOk}</span>
                          {' / '}
                          <span className={run.societiesFailed > 0 ? 'font-bold text-rose-700' : 'text-slate-400'}>
                            {run.societiesFailed}
                          </span>
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-navy-900">{run.audit.extracted}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-blue-700">{run.audit.updated}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums text-slate-600">{run.audit.duplicate}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums">
                          <span className={run.audit.archived > 0 ? 'font-bold text-amber-700' : 'text-slate-400'}>
                            {run.audit.archived}
                          </span>
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums">
                          <span className={run.audit.missed > 0 ? 'px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold' : 'text-slate-400'}>
                            {run.audit.missed}
                          </span>
                        </td>
                        <td className="!px-3 !py-2 text-[11px] text-slate-600 max-w-[260px]">
                          {run.queuedDates.length > 0 ? `${run.queuedDates.length} date(s): ${run.queuedDates.join(', ')}` : '—'}
                          {run.fallbackReason && (
                            <div className="text-[10px] text-amber-700 font-medium">Fallback: {run.fallbackReason}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Filterable Date × Society Task Matrix */}
          <div className="section-card !p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-navy-900">Date × Society Task Matrix</h3>
                <p className="text-xs text-slate-500">
                  Per-date, per-society scrape verification state, pagination progress, retries, and quantity reconciliation.
                </p>
              </div>
              <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200 w-fit">
                {[
                  { id: 'all', label: `All (${completenessData.taskMatrixRows.length})` },
                  {
                    id: 'incomplete',
                    label: `Incomplete & Failed (${completenessData.taskMatrixRows.filter((r) => r.taskStatus !== 'COMPLETE').length})`,
                  },
                  {
                    id: 'complete',
                    label: `Complete (${completenessData.taskMatrixRows.filter((r) => r.taskStatus === 'COMPLETE').length})`,
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTaskMatrixFilter(opt.id)}
                    className={`px-3 py-1 text-[11px] font-bold rounded-lg transition-all whitespace-nowrap ${
                      taskMatrixFilter === opt.id
                        ? 'bg-white shadow text-navy-800'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {!completenessData.hasScrapeState ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Persistent scrape state (<code>transport_scrape_state.json</code>) is not synced yet. Run the scheduled or incremental transport scraper to populate Date × Society task completeness tracking.
              </div>
            ) : filteredTaskMatrixRows.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No tasks match the selected status filter.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[55vh] rounded-xl border border-slate-200 bg-white">
                <table className="data-table text-xs text-left border-collapse">
                  <thead className="font-family-devanagari">
                    <tr>
                      <th className="!px-3 !py-2">Date (ISO)</th>
                      <th className="!px-2.5 !py-2">Date Status</th>
                      <th className="!px-3 !py-2">PC ID &amp; Society</th>
                      <th className="!px-2.5 !py-2">Task Status</th>
                      <th className="!px-2.5 !py-2 text-right">Pages</th>
                      <th className="!px-2.5 !py-2 text-right">Retries</th>
                      <th className="!px-2.5 !py-2 text-right">Expected ({uLabel})</th>
                      <th className="!px-2.5 !py-2 text-right">Extracted ({uLabel})</th>
                      <th className="!px-2.5 !py-2 text-center">Pending AC</th>
                      <th className="!px-3 !py-2">Error / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTaskMatrixRows.map((task) => (
                      <tr key={task.key}>
                        <td className="!px-3 !py-2 font-mono font-semibold text-navy-900 whitespace-nowrap">{task.dateIso}</td>
                        <td className="!px-2.5 !py-2"><TaskStatusBadge status={task.dateStatus} /></td>
                        <td className="!px-3 !py-2">
                          <span className="font-mono font-bold text-navy-900">{task.pcId}</span>{' '}
                          <span className="text-slate-700 font-medium">{task.societyName}</span>
                        </td>
                        <td className="!px-2.5 !py-2"><TaskStatusBadge status={task.taskStatus} /></td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-mono">
                          {task.pagesCompleted}/{task.totalPages}
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums">{task.retryCount}</td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums">
                          {formatQuantityValue(task.expectedQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold text-navy-900">
                          {formatQuantityValue(task.extractedQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2 text-center">
                          {task.hasPendingAc ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                              YES ({task.pendingAcChallans})
                            </span>
                          ) : (
                            <span className="text-slate-400">NO</span>
                          )}
                        </td>
                        <td className="!px-3 !py-2 text-rose-600 max-w-[260px] break-words">
                          {task.lastError || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {latestRun && (
            <div className="section-card !p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-navy-900">Latest Extraction Run: {latestRun.runId}</h3>
                  <p className="text-xs text-slate-500">
                    Started {formatDateTime(latestRun.startedAt)} • Finished {formatDateTime(latestRun.finishedAt)} • Status:{' '}
                    <strong className="uppercase">{latestRun.status}</strong>
                  </p>
                </div>
                <div className="text-xs text-slate-600">
                  Attempted: <strong>{latestRun.societiesAttempted}</strong> • Succeeded:{' '}
                  <strong className="text-emerald-700">{latestRun.societiesSucceeded}</strong> • Failed:{' '}
                  <strong className="text-rose-700">{latestRun.societiesFailed}</strong>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="data-table text-xs text-left border-collapse">
                  <thead className="font-family-devanagari">
                    <tr>
                      <th className="!px-2.5 !py-2 w-10 text-center">क्र.</th>
                      <th className="!px-3 !py-2">PC ID</th>
                      <th className="!px-3 !py-2">Status</th>
                      <th className="!px-2.5 !py-2 text-right">Pages</th>
                      <th className="!px-2.5 !py-2 text-right">Challans</th>
                      <th className="!px-2.5 !py-2 text-right">Expected (Qtl)</th>
                      <th className="!px-2.5 !py-2 text-right">Extracted (Qtl)</th>
                      <th className="!px-2.5 !py-2 text-center">Reconciled</th>
                      <th className="!px-3 !py-2">Error / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(latestRun.perSocietyResults || []).map((r, idx) => (
                      <tr key={r.pcId}>
                        <td className="px-3 py-2 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-3 py-2 font-mono font-bold text-navy-900">{r.pcId}</td>
                        <td className="px-3 py-2 font-semibold">{r.status}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.pagesScraped}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.challanCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{Number(r.expectedQtyQtl || 0).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{Number(r.extractedQtyQtl || 0).toFixed(2)}</td>
                        <td className="px-3 py-2 text-center">{r.reconciled ? 'YES' : 'NO'}</td>
                        <td className="px-3 py-2 text-rose-600">{r.error || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* RECORD TRACEABILITY MODAL */}
      {selectedChallan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedChallan(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-mono text-slate-500">Challan Source Trace • {selectedChallan.recordKey}</div>
                <h3 className="text-base font-bold text-navy-950 font-family-devanagari">
                  ट्रक चालान #{selectedChallan.challanNo || selectedChallan.issueNo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedChallan(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {[
                ['PC ID', selectedChallan.pcId],
                ['Transport Date', `${selectedChallan.transportDateRaw || '—'} (${selectedChallan.transportDateIso || ''})`],
                ['Transporter', selectedChallan.transporterName],
                ['Vehicle No', selectedChallan.vehicleNo],
                ['Driver Name', selectedChallan.driverName],
                ['Issue No', selectedChallan.issueNo],
                ['Godown Type', selectedChallan.godownType],
                ['Issued Godown', selectedChallan.issuedGodown],
                ['Received Godown', getChallanGodown(selectedChallan)],
                ['Commodity', selectedChallan.commodity],
                [`Quantity (${uLabel})`, `${formatQuantityValue(selectedChallan.quantityQtl, unit).toFixed(2)} ${uLabel} (${selectedChallan.bags} bags)`],
                ['AC Note No', selectedChallan.acNoteNo || 'Pending'],
                [`Accepted (${uLabel})`, formatQuantityValue(selectedChallan.acceptedQtyQtl, unit).toFixed(2)],
                [`Rejected (${uLabel})`, formatQuantityValue(selectedChallan.rejectedQtyQtl, unit).toFixed(2)],
                ['Weighbridge', selectedChallan.weighbridgeName || '—'],
                ['Loaded / Empty Wt', `${selectedChallan.loadedWeight} / ${selectedChallan.emptyWeight}`],
                ['WHR Qty', selectedChallan.whrQty ?? '—'],
                ['District Scope', selectedChallan.districtScope],
              ].map(([k, v]) => (
                <div key={k} className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase">{k}</div>
                  <div className="font-semibold text-slate-800 mt-0.5 break-all">{v || '—'}</div>
                </div>
              ))}
            </div>

            <div className="bg-navy-50/60 border border-navy-100 rounded-xl p-3 text-xs space-y-1">
              <div className="font-bold text-navy-900 flex items-center gap-1.5">
                <Warehouse className="w-3.5 h-3.5" /> Portal Traceability &amp; Extraction Audit
              </div>
              <div className="text-slate-700">
                Drillthrough Action: <code className="font-mono bg-white px-1 rounded">{selectedChallan.sourceRef?.drillthroughAction || '—'}</code> •{' '}
                Page <strong>{selectedChallan.sourceRef?.pageNumber || 1}</strong>, Row{' '}
                <strong>{selectedChallan.sourceRef?.rowIndex ?? '—'}</strong>
              </div>
              <div className="text-slate-600">
                First Seen: {formatDateTime(selectedChallan.firstSeenAt)} • Last Verified: {formatDateTime(selectedChallan.lastSeenAt)} • Run:{' '}
                <code className="font-mono">{selectedChallan.lastRunId}</code>
              </div>
              <div className="pt-1 flex items-center gap-3">
                <a
                  href={selectedChallan.sourceRef?.url || PORTAL_SOURCE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-navy-800 font-bold underline"
                >
                  Open Source Portal Report <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setShowRawInModal((v) => !v)}
                  className="text-slate-600 hover:text-navy-900 underline"
                >
                  {showRawInModal ? 'Hide Raw Portal Row' : 'View Raw Portal Row'}
                </button>
              </div>
              {showRawInModal && (
                <pre className="mt-2 p-2.5 rounded bg-slate-900 text-slate-100 text-[10px] overflow-x-auto">
                  {JSON.stringify(selectedChallan.rawRow || [], null, 2)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
