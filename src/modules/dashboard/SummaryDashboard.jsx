import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingCart,
  Target,
  Truck,
  Calendar,
  AlertTriangle,
  AlertCircle,
  Clock,
  Zap,
  History,
  Info,
  TrendingDown,
  Package,
  Search,
  RotateCcw,
  ArrowUpDown,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Warehouse,
  FileCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { useReportData, useAllReportMeta } from '../../hooks/useReportData.js';
import { useGunnySheet } from '../../hooks/useGunnySheet.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { useHistoricalSnapshot, shouldShowAsOnPicker } from '../../hooks/useHistoricalSnapshot.js';
import { normalizeCategoryDateYmd } from '../../utils/centerCategoryRegistry.js';
import { computeGunnyAnalytics } from '../../utils/gunnySheet.js';
import { fetchTrueScrapedAt } from '../../utils/scraperSync.js';
import { useSettings } from '../../hooks/useSettings.js';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { AlertBanner } from '../../components/ui/AlertBanner.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { ProcurementFunnelCard } from './ProcurementFunnelCard.jsx';
import { formatMT, formatPercent, parseNumber, quintalToMT } from '../../utils/unitUtils.js';
import { getSeasonProgress, formatDate, hoursElapsed, isWorkingDay } from '../../utils/dateUtils.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY } from '../../constants/policyRules.js';
import { calculateSlotReconciliation } from '../../utils/slotAnalyticalUtils.js';
import { syncScraperOutputs } from '../../utils/scraperSync.js';
import { computeDashboardAnalytics } from '../../utils/dashboardAnalytics.js';
import { computePreArrivalForecast, computeForecastCalibration, computeCenterMomentum } from '../../utils/productivityAnalytics.js';
import { CenterDrilldownDrawer } from './CenterDrilldownDrawer.jsx';
import { ExportActions } from '../../components/ui/ExportActions.jsx';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

const SOURCE_LABELS = {
  [REPORT_TYPES.PROCUREMENT_TO_DATE]: 'आज तक खरीदी (Live)',
  [REPORT_TYPES.SLOT_REPORT]: 'स्लॉट बुकिंग (Live)',
  [REPORT_TYPES.SLOT_PND]: 'अविक्रीत सूची (PND)',
  [REPORT_TYPES.SLOT_WHEAT]: 'खरीदी मिलान (Slot Match)',
  [REPORT_TYPES.BEG_ANALYSIS]: 'बारदाना विश्लेषण',
};

function formatSyncTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function SyncedSourceCard({ record }) {
  const hours = record?.uploadedAt ? hoursElapsed(new Date(record.uploadedAt)) : null;
  const isFresh = hours !== null && hours <= 24;
  const label = SOURCE_LABELS[record.reportType] || record.filename || record.reportType;
  const syncTimeStr = formatSyncTimestamp(record?.uploadedAt);

  return (
    <div
      className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
        isFresh
          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
          : 'bg-amber-50/70 border-amber-200 text-amber-900'
      }`}
    >
      <div className="min-w-0">
        <div className="font-family-devanagari font-semibold truncate">{label}</div>
        <div className="text-[10px] opacity-75 tabular-nums">
          {record.rowCount?.toLocaleString?.() || 0} records{syncTimeStr ? ` • ${syncTimeStr}` : ''}
        </div>
      </div>
      <span className="font-semibold ml-2 flex-shrink-0">
        {hours === null ? 'Synced' : isFresh ? '✓ ताज़ा' : `${Math.floor(hours)}h पहले`}
      </span>
    </div>
  );
}

export function SummaryDashboard({
  onNavigate,
  focusCenterId = null,
  onClearFocusCenter,
  savedState = null,
  onNavigateSubView,
  onSyncState,
  onRequestBack,
}) {
  const { settings, setSettings } = useSettings();
  const { meta: allMeta } = useAllReportMeta();
  const hasAnyData = allMeta.length > 0;

  // ── Live Data Hooks ──
  const { data: slotData } = useReportData(REPORT_TYPES.SLOT_REPORT);
  const { data: procData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: pndData } = useReportData(REPORT_TYPES.SLOT_PND);
  const { data: wheatData, filename: wheatFilename } = useReportData(REPORT_TYPES.SLOT_WHEAT);
  const { data: acData } = useReportData(REPORT_TYPES.ACCEPTANCE_DETAILS);

  const [kmsReports, setKmsReports] = useState(null);
  const [tehsilFilter, setTehsilFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const todayYmd = useMemo(() => normalizeCategoryDateYmd(new Date()), []);
  const [asOnDate, setAsOnDate] = useState(() => normalizeCategoryDateYmd(new Date()));
  const [statusFilter, setStatusFilter] = useState(() => savedState?.statusFilter || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState({ key: 'r2tMT', dir: 'desc' });
  const [transportSort, setTransportSort] = useState({ key: 'pctR2t', dir: 'asc' });
  const toggleTransportSort = (key) =>
    setTransportSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }));
  const [selectedCenter, setSelectedCenter] = useState(null);
  const [dashTab, setDashTab] = useState(() => savedState?.dashTab || 'triage'); // 'triage' | 'matrix' | 'yoy' | 'analytics'
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [showSeasonControls, setShowSeasonControls] = useState(false);
  const [showSyncSources, setShowSyncSources] = useState(false);

  const avgSlotRef = useRef(null);
  const chartsRef = useRef(null);
  const matrixRef = useRef(null);
  const yoyRef = useRef(null);
  const tabsRef = useRef(null);

  const buildDashSnapshot = (overrides = {}) => ({
    dashTab,
    statusFilter,
    selectedPcId: selectedCenter?.pcId || null,
    ...overrides,
  });

  const switchDashTab = (tabId, statusOverride) => {
    const nextStatus = statusOverride !== undefined ? statusOverride : statusFilter;
    if (tabId !== dashTab || nextStatus !== statusFilter) {
      onNavigateSubView?.(buildDashSnapshot(), buildDashSnapshot({ dashTab: tabId, statusFilter: nextStatus }));
    }
    if (statusOverride !== undefined) setStatusFilter(statusOverride);
    setDashTab(tabId);
  };

  const openWorkspaceTab = (tabId, statusOverride) => {
    switchDashTab(tabId, statusOverride);
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const openCenterDetail = (center) => {
    if (!center) return;
    onNavigateSubView?.(buildDashSnapshot(), buildDashSnapshot({ selectedPcId: center.pcId }));
    setSelectedCenter(center);
  };

  useEffect(() => {
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/kms_reports.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setKmsReports(json);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [allMeta.length]);

  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);
  const { sheetData: gunnySheetData } = useGunnySheet();
  const { registry: centerRegistry } = useCenterRegistry();
  const {
    availableDates: snapshotDates,
    isHistoricalView,
    snapshotProcData,
    snapshotKmsReports,
  } = useHistoricalSnapshot(asOnDate);
  const showAsOnPicker = shouldShowAsOnPicker(centerRegistry, snapshotDates, todayYmd);
  const effectiveProcData = isHistoricalView && snapshotProcData ? snapshotProcData : procData;
  const effectiveKmsReports = isHistoricalView && snapshotKmsReports ? snapshotKmsReports : kmsReports;
  const targetMT = parseNumber(settings.districtTargetMT);
  const unit = settings.unit || 'MT';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const mult = unit === 'MT' ? 1 : 10;

  const formatUnitQty = (mt, decimals = 2) =>
    `${(mt * mult).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${unitLabel}`;

  const reportDate = useMemo(() => {
    const m = String(asOnDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    }
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, [asOnDate]);

  const [priorCalibration, setPriorCalibration] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('euparjan_forecast_calibration_v1') || '{}');
    } catch {
      return {};
    }
  });
  const [calibrationSavedMsg, setCalibrationSavedMsg] = useState('');

  const prevSnapshotDate = useMemo(() => {
    const target = asOnDate || todayYmd;
    return (snapshotDates || []).find((d) => d < target) || '';
  }, [snapshotDates, asOnDate, todayYmd]);
  const { snapshotProcData: prevSnapshotProcData } = useHistoricalSnapshot(prevSnapshotDate);

  // ── Core Actionable Analytics Engine ──
  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        procData: effectiveProcData,
        slotData,
        kmsReports: effectiveKmsReports,
        acData,
        filters: {
          tehsil: tehsilFilter,
          category: categoryFilter,
          status: statusFilter,
          search: searchQuery,
        },
        referenceDate: reportDate,
        unit,
        centerRegistry,
      }),
    [effectiveProcData, slotData, effectiveKmsReports, acData, tehsilFilter, categoryFilter, statusFilter, searchQuery, reportDate, unit, centerRegistry]
  );

  // ── Live Bardana / Gunny Bag Analytics (Consumed from Qty Procured) ──
  const gunnyAnalytics = useMemo(() => {
    const procQtlByCenter = new Map();
    analytics.centers.forEach((c) => {
      if (c.procuredMT > 0) procQtlByCenter.set(c.pcId, c.procuredMT * 10);
    });
    return computeGunnyAnalytics({
      sheetData: gunnySheetData,
      procQtlByCenter,
      elapsedDays: seasonProgress?.elapsed || 1,
      centerRegistry,
      asOnDate,
    });
  }, [gunnySheetData, analytics.centers, seasonProgress, centerRegistry, asOnDate]);

  // ── Pre-Arrival 3-Working-Day Forecast, Self-Training Calibration & Center Momentum ──
  const forecastCalibration = useMemo(
    () =>
      computeForecastCalibration({
        centers: analytics.centers,
        previousProcData: prevSnapshotProcData || [],
        prevSnapshotDateYmd: prevSnapshotDate,
        referenceDate: reportDate,
        priorWeights: priorCalibration,
      }),
    [analytics.centers, prevSnapshotProcData, prevSnapshotDate, reportDate, priorCalibration]
  );

  const handleSaveCalibration = () => {
    try {
      localStorage.setItem('euparjan_forecast_calibration_v1', JSON.stringify(forecastCalibration.nextWeights));
      setPriorCalibration(forecastCalibration.nextWeights);
      setCalibrationSavedMsg('Calibration weights saved');
      setTimeout(() => setCalibrationSavedMsg(''), 2500);
    } catch {
      // Ignore storage errors
    }
  };

  const preArrivalForecast = useMemo(
    () =>
      computePreArrivalForecast({
        centers: analytics.centers,
        gunnyRows: gunnyAnalytics.rows,
        referenceDate: reportDate,
        workingDaysAhead: 3,
        calibrationFactors: forecastCalibration.factorMap,
      }),
    [analytics.centers, gunnyAnalytics.rows, reportDate, forecastCalibration.factorMap]
  );

  const centerMomentum = useMemo(
    () =>
      computeCenterMomentum({
        currentCenters: analytics.centers,
        previousProcData: prevSnapshotProcData || [],
      }),
    [analytics.centers, prevSnapshotProcData]
  );

  const savedPcId = savedState?.selectedPcId || null;
  const activeDrawerCenter = useMemo(
    () =>
      selectedCenter ||
      (focusCenterId ? analytics.centers.find((c) => c.pcId === focusCenterId) || null : null) ||
      (savedPcId ? analytics.centers.find((c) => c.pcId === savedPcId) || null : null),
    [selectedCenter, focusCenterId, savedPcId, analytics.centers]
  );

  useEffect(() => {
    onSyncState?.(buildDashSnapshot({ selectedPcId: activeDrawerCenter?.pcId || null }));
  });

  // ── District-wide Unfiltered Procurement Pace ──
  const districtProcMT = useMemo(() => {
    if (!Array.isArray(procData) || procData.length === 0) return analytics.summary.procuredMT;
    let qtl = 0;
    procData.forEach((row) => {
      if (!row) return;
      qtl += Array.isArray(row)
        ? parseNumber(row[2] || row[18] || 0) || 0
        : parseNumber(row.total_quantity_qtl || row.total_quantity || 0) || 0;
    });
    return quintalToMT(qtl) || 0;
  }, [procData, analytics.summary.procuredMT]);

  const pace = useMemo(() => {
    if (!seasonProgress || (!procData?.length && !analytics.summary.procuredMT)) return null;
    const { elapsed, remaining } = seasonProgress;
    if (elapsed === 0) return { edgeCase: 'start' };
    if (remaining === 0) return { edgeCase: 'end', procuredMT: districtProcMT };
    const currentPace = districtProcMT / elapsed;
    if (!targetMT) return { currentPace, noTarget: true, procuredMT: districtProcMT };
    const requiredPace = (targetMT - districtProcMT) / remaining;
    const projectedTotal = districtProcMT + currentPace * remaining;
    const onTrack = currentPace >= requiredPace;
    return {
      currentPace,
      requiredPace,
      projectedTotal,
      onTrack,
      shortfall: Math.max(0, targetMT - projectedTotal),
      surplus: Math.max(0, projectedTotal - targetMT),
      procuredMT: districtProcMT,
    };
  }, [procData, districtProcMT, analytics.summary.procuredMT, seasonProgress, targetMT]);

  // ── Optional PND Slot Reconciliation ──
  const slotReconMetrics = useMemo(() => {
    if (!slotData || !pndData || !wheatData) return null;
    const toDisplay = (val) => {
      if (val === null || val === undefined) return val;
      const num = parseFloat(val);
      if (Number.isNaN(num)) return val;
      return unit === 'MT' ? num / 10 : num;
    };
    const isQtlSource =
      wheatFilename?.includes('(auto-sync)') ||
      wheatFilename?.includes('procurement_live') ||
      (Array.isArray(wheatData?.[0]) && wheatData[0].length >= 18) ||
      (Array.isArray(wheatData) && wheatData.some((r) => r && r.total_quantity_qtl !== undefined));
    const wheatUnit = isQtlSource ? 'Qtl' : localStorage.getItem('slot_wheat_unit') || 'Qtl';
    const raw = calculateSlotReconciliation(slotData, pndData, wheatData, wheatUnit, reportDate);
    if (!raw) return null;

    const cutoff = new Date(reportDate);
    let count = 0;
    while (count < 7) {
      cutoff.setDate(cutoff.getDate() - 1);
      if (isWorkingDay(cutoff)) count++;
    }
    return {
      leakageGap: toDisplay(raw.leakageGapQtl),
      expiredPending: toDisplay(raw.expiredPendingQtl),
      expiredSlots: raw.expiredSlots,
      mismatches: raw.mismatches,
      cutoffDateStr: cutoff.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    };
  }, [slotData, pndData, wheatData, wheatFilename, reportDate, unit]);

  // ── Critical Executive Alert Strip ──
  const criticalAlerts = useMemo(() => {
    const alerts = [];
    const { summary } = analytics;
    if (summary.r2tMT >= 200) {
      alerts.push({
        level: 'critical',
        messageHindi: `परिवहन बैकलॉग अलर्ट: ${summary.r2tMT.toFixed(1)} MT (${summary.r2tSharePct.toFixed(0)}% पैक्ड स्टॉक) उठाव हेतु लंबित`,
        message: `Top R2T queue concentrated at ${analytics.exceptions.r2tBacklogCenters.slice(0, 3).map((c) => `${c.pcId} (${c.shortName})`).join(', ')}. Dispatch trucks immediately.`,
      });
    }
    if (analytics.exceptions.zeroProcCenters.length > 0) {
      alerts.push({
        level: 'warning',
        messageHindi: `केंद्र सक्रियता अलर्ट: ${analytics.exceptions.zeroProcCenters.length} केंद्रों में आज तक के स्लॉट बुक हैं पर खरीदी 0.00 MT`,
        message: `Centers ${analytics.exceptions.zeroProcCenters.map((c) => `${c.pcId} (${c.shortName})`).join(', ')} have due farmer slots with zero recorded procurement.`,
      });
    }
    if (pace && !pace.edgeCase && !pace.noTarget && !pace.onTrack) {
      alerts.push({
        level: 'warning',
        messageHindi: `सीजन गति अलर्ट: वर्तमान गति ${pace.currentPace.toFixed(1)} MT/दिन — लक्ष्य हेतु ${pace.requiredPace.toFixed(1)} MT/दिन आवश्यक`,
        message: `Target completion requires faster daily arrival conversion (${((districtProcMT / targetMT) * 100).toFixed(2)}% achieved in ${seasonProgress.elapsed} days).`,
      });
    }
    return alerts;
  }, [analytics, pace, districtProcMT, targetMT, seasonProgress]);

  // ── Sortable Center Matrix Rows ──
  const sortedCenters = useMemo(() => {
    const list = [...analytics.centers];
    const { key, dir } = sortBy;
    list.sort((a, b) => {
      if (key === 'name' || key === 'tehsil' || key === 'category') {
        const av = String(a[key] || '');
        const bv = String(b[key] || '');
        return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const av = a[key] ?? -1;
      const bv = b[key] ?? -1;
      return dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [analytics.centers, sortBy]);

  const toggleSort = (key) => {
    setSortBy((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }
    );
  };

  const [trueScrapedAt, setTrueScrapedAt] = useState(null);
  useEffect(() => {
    let active = true;
    fetchTrueScrapedAt().then((iso) => {
      if (active && iso) setTrueScrapedAt(iso);
    });
    return () => { active = false; };
  }, [allMeta]);

  const latestSyncStr = useMemo(() => {
    if (trueScrapedAt) return formatSyncTimestamp(trueScrapedAt);
    if (!Array.isArray(allMeta) || allMeta.length === 0) return '';
    let latestMs = 0;
    allMeta.forEach((m) => {
      if (!m?.uploadedAt) return;
      const ms = new Date(m.uploadedAt).getTime();
      if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
    });
    return latestMs ? formatSyncTimestamp(new Date(latestMs).toISOString()) : '';
  }, [allMeta, trueScrapedAt]);

  const hasActiveFilter =
    tehsilFilter !== 'all' ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    searchQuery.trim() !== '' ||
    asOnDate !== todayYmd;

  const resetFilters = () => {
    setTehsilFilter('all');
    setCategoryFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    setAsOnDate(todayYmd);
  };

  if (!hasAnyData) {
    return <WelcomeScreen onNavigate={onNavigate} settings={settings} />;
  }

  const {
    summary,
    districtYoy,
    yoyIntegrity,
    historicalMeta,
    exceptions,
    categoryBreakdown,
    topAvgSlotCenters,
    dailyDemandTrend,
    centerVarianceChart,
  } = analytics;

  if (activeDrawerCenter) {
    return (
      <CenterDrilldownDrawer
        center={activeDrawerCenter}
        gunnyInfo={gunnyAnalytics.byCenter.get(activeDrawerCenter.pcId) || null}
        unit={unit}
        onClose={() => {
          if (onRequestBack) {
            onRequestBack();
          } else {
            setSelectedCenter(null);
            onClearFocusCenter?.();
          }
        }}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <div className="module-page fade-in" id="module-dashboard">
      {/* Executive Command Hero */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-indigo-950 text-white p-5 shadow-lg border border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-wheat-500 text-white">
                KMS 2026-27
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-navy-100">
                Paddy Common • MSP ₹{POLICY.MSP_PER_QUINTAL}/Qtl
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 tabular-nums">
                Live Auto-Sync Active{latestSyncStr ? ` • ${latestSyncStr}` : ''}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold font-family-devanagari mt-2 tracking-tight">
              बैतूल जिला धान उपार्जन कमांड सेंटर
            </h2>
            <p className="text-xs text-navy-200 mt-0.5">
              Management Control Tower • Target: {Number(settings.districtTargetMT || 50000).toLocaleString('en-IN')} MT • Day {seasonProgress?.elapsed || 1} of {seasonProgress?.totalDays || 51}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 no-pdf">
            <button
              onClick={() => onNavigate('slot')}
              className="px-3 py-1.5 rounded-xl bg-wheat-500 hover:bg-wheat-600 text-white text-xs font-bold shadow-md transition-all"
            >
              Slot Analytics →
            </button>
            <button
              onClick={() => onNavigate('transportmapping')}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-all"
            >
              Transport Plan
            </button>
            <button
              onClick={() => onNavigate('messenger')}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-all"
            >
              WhatsApp Alerts
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Operational Filter Bar */}
      <div className="no-pdf bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Category Pills */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {[
              { id: 'all', label: 'All Types' },
              { id: 'society', label: 'Society' },
              { id: 'godown', label: 'Godown' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setCategoryFilter(item.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  categoryFilter === item.id ? 'bg-navy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Bottleneck Status Filter */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 flex-wrap">
            {[
              { id: 'all', label: 'All Centers' },
              { id: 'active', label: 'Procuring' },
              { id: 'bottleneck', label: 'Bottlenecks' },
              { id: 'r2t', label: 'Pending for Transport' },
              { id: 'unpacked', label: 'Unpacked' },
              { id: 'zero_proc', label: '0 MT' },
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => setStatusFilter(st.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  statusFilter === st.id ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
            role="group"
            aria-label="Quantity unit"
          >
            {['MT', 'Qtl'].map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setSettings({ unit: u })}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  unit === u ? 'bg-[#2563EB] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
                aria-pressed={unit === u}
              >
                {u}
              </button>
            ))}
          </div>
          <select
            value={tehsilFilter}
            onChange={(e) => setTehsilFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 font-medium text-slate-700 outline-none focus:border-navy-600"
          >
            <option value="all">All Tehsils</option>
            {analytics.availableTehsils.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          {showAsOnPicker && (
            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">As On:</span>
              <input
                type="date"
                value={asOnDate}
                onChange={(e) => setAsOnDate(e.target.value || todayYmd)}
                className="text-xs font-medium text-slate-700 bg-transparent outline-none"
                title="View historical snapshot & center categories on selected date"
              />
              {isHistoricalView && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                  Snapshot
                </span>
              )}
            </div>
          )}
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter center / PC ID..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-navy-600 outline-none"
            />
          </div>
          {hasActiveFilter && (
            <button
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200"
              title="Reset all filters"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          )}
        </div>
      </div>

      {/* Advisory Portal Category Change Notice */}
      {analytics.portalDiscrepancies?.length > 0 && (
        <div className="no-pdf rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Portal Category Change Detected:</strong>{' '}
              {analytics.portalDiscrepancies.length} center(s) show changed or split Society/Godown classification on eUparjan (
              {analytics.portalDiscrepancies.map((d) => d.pcId).join(', ')}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate?.('transportmapping')}
            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] transition-colors"
          >
            Review &amp; Record Conversion →
          </button>
        </div>
      )}

      {/* Compact / Expandable Alert Strip */}
      {criticalAlerts.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <AlertBanner
                level={criticalAlerts[0].level}
                message={criticalAlerts[0].message}
                messageHindi={criticalAlerts[0].messageHindi}
              />
            </div>
            {criticalAlerts.length > 1 && (
              <button
                type="button"
                onClick={() => setAlertsExpanded((v) => !v)}
                className="no-pdf shrink-0 inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-[var(--soft-bg)] border border-[rgba(209,217,230,0.7)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] text-xs font-bold text-[var(--soft-text)] hover:text-[#2563EB] transition-colors"
              >
                <span>{alertsExpanded ? 'Hide' : `+${criticalAlerts.length - 1} Alerts`}</span>
                {alertsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          {alertsExpanded &&
            criticalAlerts.slice(1).map((a, i) => (
              <AlertBanner key={i + 1} level={a.level} message={a.message} messageHindi={a.messageHindi} />
            ))}
        </div>
      )}

      {/* 6 High-Signal Executive KPIs (3x2 Grid: 1,4,5 / 6,3,2) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KPICard
          accent="emerald"
          titleHindi="कुल उपार्जन व आज की गति"
          titleEnglish="Procured & Today's Pack"
          value={formatUnitQty(summary.procuredMT)}
          icon={ShoppingCart}
          trend={summary.todayPackMT > 0 ? 'up' : 'neutral'}
          trendValue={`+${formatUnitQty(summary.todayPackMT, 1)} today`}
          subValue={`${summary.activeProcuringCenters}/${summary.totalCenters} active (${summary.totalCenters > 0 ? ((summary.activeProcuringCenters / summary.totalCenters) * 100).toFixed(0) : 0}%) • ${summary.farmersBilled.toLocaleString('en-IN')} farmers${targetMT > 0 ? ` • ${((summary.procuredMT / targetMT) * 100).toFixed(1)}% target` : ''}`}
          subLabel={`Reg: ${analytics.registration.filtered.paddyReg.toLocaleString('en-IN')} paddy (${analytics.registration.filtered.salePct.toFixed(1)}% sold) • ${analytics.registration.filtered.areaHa.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Ha`}
          onClick={() => openWorkspaceTab('matrix', statusFilter === 'active' ? 'all' : 'active')}
        />
        <KPICard
          accent="amber"
          titleHindi="परिवहन हेतु लंबित स्टॉक"
          titleEnglish="Pending for Transportation"
          value={formatUnitQty(summary.r2tMT)}
          icon={Truck}
          alert={summary.r2tMT >= 200 ? 'critical' : summary.r2tMT > 0 ? 'warning' : null}
          subValue={`${summary.r2tSharePct.toFixed(1)}% of packed awaiting lift`}
          subLabel={`Cleared/Lifted: ${formatUnitQty(summary.liftedMT, 2)} (${summary.overallTransportVsR2tPct.toFixed(1)}% of R2T)`}
          onClick={() => openWorkspaceTab('matrix', statusFilter === 'r2t' ? 'all' : 'r2t')}
        />
        <KPICard
          accent="teal"
          titleHindi="समग्र परिवहन % (समिति + गोदाम)"
          titleEnglish="Overall Transport % vs R2T & Proc."
          value={summary.hasCenterTypeData ? formatPercent(summary.overallTransportVsR2tPct) : '—'}
          icon={Truck}
          trend={summary.overallTransportVsR2tPct >= 80 ? 'up' : 'neutral'}
          trendValue={summary.hasCenterTypeData ? `vs Proc: ${summary.overallTransportVsProcPct.toFixed(1)}%` : '—'}
          subValue={`TC/HC: ${formatUnitQty(summary.tcHcMT, 2)}`}
          subLabel={`vs R2T: ${formatUnitQty(summary.totalR2tMT, 1)} • Proc: ${formatUnitQty(summary.procuredForAcMT, 1)}`}
          onClick={() => openWorkspaceTab('transport')}
        />
        <KPICard
          accent="navy"
          titleHindi="स्वीकृति पत्रक (AC Note %)"
          titleEnglish="AC Note vs Transport & Proc."
          value={summary.hasCenterTypeData ? formatPercent(summary.acVsTransportPct) : '—'}
          icon={FileCheck}
          trend={summary.acVsTransportPct >= 90 ? 'up' : 'neutral'}
          trendValue={summary.hasCenterTypeData ? `vs Proc: ${summary.acVsProcuredPct.toFixed(1)}%` : '—'}
          subValue={`AC Note: ${formatUnitQty(summary.acceptedMT, 2)}`}
          subLabel={`TC/HC: ${formatUnitQty(summary.tcHcMT, 1)} • Proc: ${formatUnitQty(summary.procuredForAcMT, 1)}`}
          onClick={() => onNavigate?.('pendingac')}
        />
        <KPICard
          accent="indigo"
          titleHindi="पैकिंग क्षमता व अवशेष स्टॉक"
          titleEnglish="Packing & Unpacked Stock"
          value={summary.procuredMT > 0 ? formatPercent(summary.packingPct) : '—'}
          icon={Package}
          alert={summary.unpackedMT >= 25 ? 'warning' : null}
          subValue={`Packed: ${formatUnitQty(summary.packedMT, 1)} (${summary.bags.toLocaleString('en-IN')} bags)`}
          subLabel={`Unpacked waiting: ${formatUnitQty(summary.unpackedMT, 2)} (${summary.procuredMT > 0 ? (100 - summary.packingPct).toFixed(1) : '0.0'}%)`}
          onClick={() => openWorkspaceTab('matrix', statusFilter === 'unpacked' ? 'all' : 'unpacked')}
        />
        <KPICard
          accent="blue"
          titleHindi="देय स्लॉट रूपांतरण (≤ आज)"
          titleEnglish="Due-Slot Conversion"
          value={summary.dueBookedMT > 0 ? formatPercent(summary.dueConversionPct) : '—'}
          icon={Target}
          alert={summary.dueBookedMT > 0 && summary.dueConversionPct < 40 ? 'warning' : null}
          trendValue={summary.bookedMT > 0 ? `${summary.overallConversionPct.toFixed(1)}% overall` : undefined}
          subValue={`Booked Due: ${formatUnitQty(summary.dueBookedMT, 0)} (${summary.dueSlots} slots • ${summary.totalSlots > 0 ? ((summary.dueSlots / summary.totalSlots) * 100).toFixed(0) : 0}%)`}
          subLabel={`Upcoming: ${formatUnitQty(summary.upcomingBookedMT, 0)} (${summary.upcomingSlots} slots)`}
          onClick={() => openWorkspaceTab('matrix', statusFilter === 'zero_proc' ? 'all' : 'zero_proc')}
        />
      </div>

      {/* Live Bardana / Gunny Bag Summary Strip */}
      {gunnyAnalytics.rows.length > 0 && (
        <div
          onClick={() => onNavigate?.('gunny')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate?.('gunny');
            }
          }}
          className="rounded-2xl bg-white/95 border border-slate-200/80 px-5 py-3.5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)] flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-slate-300 transition-all"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-200/80 flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-800 font-family-devanagari">
                वारदाना / बारदाना स्टॉक स्थिति (गठान • 1 गठान = 500 नग)
              </div>
              <div className="text-[11px] text-slate-500">
                प्रदाय: {Math.round(gunnyAnalytics.totals.receivedBales).toLocaleString('en-IN')} गठान • उपयोग: {Math.round(gunnyAnalytics.totals.consumedBales).toLocaleString('en-IN')} गठान
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-bold">
              शेष: {Math.round(gunnyAnalytics.totals.balanceBales).toLocaleString('en-IN')} गठान
              {gunnyAnalytics.totals.daysRemaining !== null ? ` (${gunnyAnalytics.totals.daysRemaining.toFixed(1)}d)` : ''}
            </span>
            {(gunnyAnalytics.totals.criticalCount > 0 || gunnyAnalytics.totals.warningCount > 0) && (
              <span className="px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 font-bold">
                ⚠️ {gunnyAnalytics.totals.criticalCount} Critical • {gunnyAnalytics.totals.warningCount} Warning
              </span>
            )}
            <span className="text-[11px] font-semibold text-blue-600 inline-flex items-center gap-0.5">
              Details <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      )}

      {/* Society vs Godown Comparative Benchmarking (Always Visible) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {categoryBreakdown.map((cb) => (
          <div
            key={cb.category}
            className="rounded-2xl bg-white/95 border border-slate-200/80 p-5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)] flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  cb.category === 'society'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                    : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/70'
                }`}>
                  <Warehouse className="w-4 h-4" />
                </div>
                <span className="text-sm font-bold text-slate-800 font-family-devanagari">{cb.labelHindi}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold tabular-nums font-family-devanagari">
                  {cb.farmersBilled.toLocaleString('en-IN')} किसान
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-semibold tabular-nums">
                  {cb.active}/{cb.centers} Active
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                <div className="text-[10px] text-slate-500 font-semibold">Procured</div>
                <div className="text-xs font-bold text-emerald-700 mt-0.5 tabular-nums">{formatUnitQty(cb.procuredMT, 1)}</div>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                <div className="text-[10px] text-slate-500 font-semibold">Due Conv.</div>
                <div className="text-xs font-bold text-sky-700 mt-0.5 tabular-nums">{cb.convPct.toFixed(1)}%</div>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                <div className="text-[10px] text-slate-500 font-semibold">Unpacked</div>
                <div className="text-xs font-bold text-amber-700 mt-0.5 tabular-nums">{formatUnitQty(cb.unpackedMT, 1)}</div>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                <div className="text-[10px] text-slate-500 font-semibold font-family-devanagari" title="Pending for Transportation">परिवहन हेतु लंबित</div>
                <div className="text-xs font-bold text-amber-700 mt-0.5 tabular-nums">{formatUnitQty(cb.r2tMT, 1)}</div>
              </div>
              <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5 col-span-2 sm:col-span-1">
                <div className="text-[10px] text-sky-700 font-semibold font-family-devanagari">स्वीकृति पत्रक</div>
                <div className="text-xs font-bold text-slate-800 mt-0.5 tabular-nums">
                  {cb.hasAcData ? formatUnitQty(cb.acceptedMT, 1) : '—'}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5 text-center">
              <div className="rounded-xl bg-indigo-50/55 border border-indigo-100 p-2.5">
                <div className="text-[10px] text-indigo-700 font-semibold">Transport % (vs R2T)</div>
                <div className="text-sm font-extrabold text-indigo-800 mt-0.5 tabular-nums">
                  {cb.hasCenterTypeData ? `${cb.transportVsR2tPct.toFixed(1)}%` : '—'}
                </div>
                {cb.hasCenterTypeData && (
                  <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {formatUnitQty(cb.tcHcMT, 1)} / {formatUnitQty(cb.totalR2tMT, 1)}
                  </div>
                )}
              </div>
              <div className="rounded-xl bg-teal-50/55 border border-teal-100 p-2.5">
                <div className="text-[10px] text-teal-700 font-semibold">Transport % (vs Procured)</div>
                <div className="text-sm font-extrabold text-teal-800 mt-0.5 tabular-nums">
                  {cb.hasCenterTypeData ? `${cb.transportVsProcPct.toFixed(1)}%` : '—'}
                </div>
                {cb.hasCenterTypeData && (
                  <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {formatUnitQty(cb.tcHcMT, 1)} / {formatUnitQty(cb.procuredForTransportMT, 1)}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* End-to-End District Procurement Funnel (7 Stages) */}
      <ProcurementFunnelCard
        analytics={analytics}
        formatUnitQty={formatUnitQty}
        onNavigate={onNavigate}
        onSelectRegistrationTab={() => openWorkspaceTab('registration')}
      />

      {/* Dashboard Workspace Tabs (Eliminates Multi-Screen Scrolling) */}
      <div ref={tabsRef} className="no-pdf flex flex-wrap items-center justify-between gap-3 p-1.5 rounded-2xl bg-[var(--soft-bg)] border border-[rgba(209,217,230,0.7)] shadow-[inset_-3px_-3px_8px_var(--soft-light),inset_3px_3px_8px_var(--soft-shadow)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              id: 'triage',
              label: 'Triage & Action Queues',
              badge: exceptions.zeroProcCenters.length + exceptions.r2tBacklogCenters.length + exceptions.unpackedCenters.length,
            },
            { id: 'matrix', label: 'Center Matrix', badge: sortedCenters.length },
            { id: 'transport', label: 'Transport % Breakdown', badge: `${summary.overallTransportVsR2tPct.toFixed(1)}%` },
            { id: 'yoy', label: '2025-26 YoY Benchmark', badge: `${districtYoy.progressVsPrevPct.toFixed(1)}%` },
            { id: 'registration', label: `किसान पंजीयन (${analytics.registration.totals.paddyReg.toLocaleString('en-IN')})`, badge: `${analytics.registration.totals.salePct.toFixed(1)}%` },
            { id: 'forecast', label: 'Logistics & Momentum', badge: centerMomentum.stalledCount > 0 ? `${centerMomentum.stalledCount} stalled` : `${preArrivalForecast.totals.nextSlots} slots` },
            { id: 'analytics', label: 'Charts & Slot Pace' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchDashTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-200 ${
                dashTab === t.id
                  ? 'bg-[#2563EB] text-white shadow-md'
                  : 'text-[var(--soft-muted)] hover:text-[var(--soft-text)] hover:bg-white/60'
              }`}
            >
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                    dashTab === t.id ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 pr-1 text-[11px] font-semibold">
          <button type="button" onClick={() => onNavigate?.('slot')} className="text-[#2563EB] hover:underline">
            Slot Reports →
          </button>
          <span className="text-slate-300">|</span>
          <button type="button" onClick={() => onNavigate?.('procurement')} className="text-[#15803D] hover:underline">
            Procurement →
          </button>
        </div>
      </div>

      {/* Bottleneck Triage & Exception Queues */}
      {(exceptions.zeroProcCenters.length > 0 || exceptions.r2tBacklogCenters.length > 0 || exceptions.unpackedCenters.length > 0) && (
        <div className={dashTab === 'triage' ? '' : 'hidden print:block pdf-show'}>
        <div className={`grid grid-cols-1 gap-4 ${exceptions.zeroProcCenters.length > 0 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          {/* Queue 1: Zero Procurement despite Due Slots (auto-hidden when 0) */}
          {exceptions.zeroProcCenters.length > 0 && (
          <div className="section-card border-t-2 border-t-red-500 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-red-800 font-family-devanagari">
                  🔴 शून्य खरीदी (स्लॉट देय हैं)
                </h3>
                <p className="text-[11px] text-slate-500">Due slots ≤ today with 0 MT procured</p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 tabular-nums">
                {exceptions.zeroProcCenters.length}
              </span>
            </div>
            <div className="space-y-1.5">
              {exceptions.zeroProcCenters.slice(0, 5).map((c) => (
                <button
                  key={c.pcId}
                  onClick={() => openCenterDetail(c)}
                  className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-red-50/50 hover:bg-red-50 border border-red-100 text-xs transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                      <span className="font-mono text-red-700 mr-1.5">{c.pcId}</span>
                      {c.shortName}
                    </div>
                    <div className="text-[11px] text-slate-500">{c.tehsil} • {c.dueSlots} due slots</div>
                  </div>
                  <span className="font-mono font-bold text-red-700 text-xs ml-2 shrink-0">
                    {formatUnitQty(c.dueBookedMT, 1)}
                  </span>
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Queue 2: R2T Lifting Backlog */}
          <div className="section-card border-t-2 border-t-amber-500 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-amber-800 font-family-devanagari">
                  🟠 परिवहन हेतु लंबित स्टॉक
                </h3>
                <p className="text-[11px] text-slate-500">Packed stock awaiting transport / lifting</p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                {formatUnitQty(summary.r2tMT, 1)}
              </span>
            </div>
            {exceptions.r2tBacklogCenters.length > 0 ? (
              <div className="space-y-1.5">
                {exceptions.r2tBacklogCenters.slice(0, 5).map((c) => (
                  <button
                    key={c.pcId}
                    onClick={() => openCenterDetail(c)}
                    className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-amber-50/50 hover:bg-amber-50 border border-amber-100 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                        <span className="font-mono text-amber-700 mr-1.5">{c.pcId}</span>
                        {c.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500 capitalize">{c.category} • {c.tehsil}</div>
                    </div>
                    <span className="font-mono font-bold text-amber-800 text-xs ml-2 shrink-0">
                      {formatUnitQty(c.r2tMT, 2)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-3">No stock pending for transportation.</div>
            )}
          </div>

          {/* Queue 3: Unpacked / Bagging Delay */}
          <div className="section-card border-t-2 border-t-orange-500 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-orange-800 font-family-devanagari">
                  🟡 अन-पैक्ड / बोरों में भराई लंबित
                </h3>
                <p className="text-[11px] text-slate-500">Procured paddy not yet packed (R2T = 0)</p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800 tabular-nums">
                {formatUnitQty(summary.unpackedMT, 1)}
              </span>
            </div>
            {exceptions.unpackedCenters.length > 0 ? (
              <div className="space-y-1.5">
                {exceptions.unpackedCenters.slice(0, 5).map((c) => (
                  <button
                    key={c.pcId}
                    onClick={() => openCenterDetail(c)}
                    className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-orange-50/50 hover:bg-orange-50 border border-orange-100 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                        <span className="font-mono text-orange-700 mr-1.5">{c.pcId}</span>
                        {c.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500">{c.tehsil} • Packed: {formatUnitQty(c.packedMT, 1)}</div>
                    </div>
                    <span className="font-mono font-bold text-orange-800 text-xs ml-2 shrink-0">
                      {formatUnitQty(c.unpackedMT, 2)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-3">100% of procured stock is packed in bags.</div>
            )}
          </div>
        </div>
        </div>
      )}

      {/* Avg Qty / Slot & Farmer Ticket Size Analytics */}
      {dashTab === 'analytics' && summary.totalSlots > 0 && (
        <div ref={avgSlotRef} className="section-card p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <div className="section-title mb-0">औसत मात्रा प्रति स्लॉट विश्लेषण / Avg Qty per Slot &amp; Ticket Size ({unitLabel})</div>
              <p className="text-[11px] text-slate-500">
                Average booked paddy per slot vs average procured per billed farmer across filtered centers
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
              <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200">
                <span className="text-amber-700 font-semibold mr-1.5 font-family-devanagari">किसान (Seller):</span>
                <strong className="text-amber-900">{summary.farmersBilled.toLocaleString('en-IN')}</strong>
                <span className="text-amber-700 ml-1 text-[11px]">
                  / {summary.dueSlots.toLocaleString('en-IN')} due ({summary.farmerConversionPct.toFixed(1)}%)
                </span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200">
                <span className="text-indigo-600 font-semibold mr-1.5">Avg / Slot:</span>
                <strong className="text-indigo-900">{formatUnitQty(summary.avgQtyPerSlotMT, 2)}</strong>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="text-emerald-700 font-semibold mr-1.5">Avg / Farmer:</span>
                <strong className="text-emerald-900">{summary.farmersBilled > 0 ? formatUnitQty(summary.avgQtyPerFarmerMT, 2) : '—'}</strong>
              </div>
              <ExportActions targetRef={avgSlotRef} filename="avg_qty_per_slot" title="Avg Qty per Slot Analytics" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {topAvgSlotCenters.map((c) => (
              <button
                key={c.pcId}
                onClick={() => openCenterDetail(c)}
                className="text-left p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-indigo-50/60 hover:border-indigo-200 transition-colors"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                  <span>{c.pcId}</span>
                  <span>{c.totalSlots} slots</span>
                </div>
                <div className="text-sm font-bold text-navy-900 mt-0.5 tabular-nums">
                  {formatUnitQty(c.avgQtyPerSlotMT, 2)}
                </div>
                <div className="text-[11px] text-slate-600 font-family-devanagari truncate" title={c.name}>
                  {c.shortName}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Decision-Oriented Charts */}
      {dashTab === 'analytics' && (dailyDemandTrend.length > 0 || centerVarianceChart.length > 0) && (
        <div ref={chartsRef} className="space-y-2">
          <div className="flex justify-end no-pdf print:hidden">
            <ExportActions targetRef={chartsRef} filename="dashboard_charts" title="Daily Arrival & Variance Charts" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {dailyDemandTrend.length > 0 && (
            <div className="section-card">
              <div className="flex items-center justify-between mb-3">
                <div className="section-title mb-0">दिनांकवार स्लॉट मांग (देय बनाम आगामी) / Daily Arrival Load ({unitLabel})</div>
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full tabular-nums">
                  Today: {formatUnitQty(summary.todayBookedMT, 0)}
                </span>
              </div>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyDemandTrend} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="pastQty" stackId="a" name="Past Due" fill="#64748b" />
                    <Bar dataKey="todayQty" stackId="a" name="Today Due" fill="#f59e0b" />
                    <Bar dataKey="upcomingQty" stackId="a" name="Upcoming Slots" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {centerVarianceChart.length > 0 && (
            <div className="section-card">
              <div className="flex items-center justify-between mb-3">
                <div className="section-title mb-0">केंद्रवार अंतर विश्लेषण / Booked Due vs Procured vs Pending Transport ({unitLabel})</div>
                <span className="text-[11px] font-semibold text-navy-700 bg-navy-50 px-2 py-0.5 rounded-full">
                  Top {centerVarianceChart.length} Centers
                </span>
              </div>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={centerVarianceChart} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-18} textAnchor="end" height={45} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="dueBooked" name="Slots Due" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="procured" name="Procured" fill="#059669" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="r2t" name="Pending for Transport" fill="#d97706" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
        </div>
      )}

      {/* Actionable Center Performance & Bottleneck Matrix (Click-to-Drilldown) */}
      <div className={dashTab === 'matrix' ? '' : 'hidden print:block pdf-show'}>
      <div ref={matrixRef} className="section-card p-0 overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
              केंद्रवार प्रदर्शन एवं अवरोध मैट्रिक्स — Center Performance &amp; Bottleneck Matrix
            </h3>
            <p className="text-[11px] text-slate-500">
              Click column headers to sort • Click any center row to inspect slot schedule, godowns &amp; follow-up contacts
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-navy-700 bg-white border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
              Showing {sortedCenters.length} of {analytics.allCentersCount} centers
            </span>
            <ExportActions targetRef={matrixRef} filename="center_matrix" title="Center Performance & Bottleneck Matrix" />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[460px]">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="text-left">PC ID / Center</th>
                <th className="text-left cursor-pointer" onClick={() => toggleSort('tehsil')}>
                  Tehsil / Type <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('dueBookedMT')}>
                  Due Slots <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('avgQtyPerSlotMT')}>
                  Avg / Slot <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('procuredMT')}>
                  Procured ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('farmersBilled')}>
                  Farmers <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('dueConversionPct')}>
                  Due Conv. <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right">Packed (Bags)</th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('unpackedMT')}>
                  Unpacked <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('r2tMT')}>
                  Pending Transport <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right">Gunny (गठान / Days)</th>
                <th className="text-left">Bottleneck / Health</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {sortedCenters.map((c) => (
                <tr
                  key={c.pcId}
                  onClick={() => openCenterDetail(c)}
                  className={`cursor-pointer ${
                    c.healthStatus === 'critical'
                      ? 'bg-red-50/40'
                      : c.healthStatus === 'warning'
                      ? 'bg-amber-50/30'
                      : ''
                  }`}
                >
                  <td>
                    <div className="font-mono font-bold text-xs text-navy-900">{c.pcId}</div>
                    <div className="text-xs font-medium text-slate-700 font-family-devanagari max-w-[230px] truncate" title={c.name}>
                      {c.shortName}
                    </div>
                  </td>
                  <td>
                    <div className="text-xs font-semibold text-slate-700">{c.tehsil}</div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">{c.category}</span>
                  </td>
                  <td className="text-right text-xs">
                    <div className="font-semibold text-slate-800">{(c.dueBookedMT * mult).toFixed(1)}</div>
                    <div className="text-[10px] text-slate-400">{c.dueSlots} slots</div>
                  </td>
                  <td className="text-right text-xs">
                    {c.avgQtyPerSlotMT !== null ? (
                      <>
                        <div className="font-semibold text-indigo-700">{(c.avgQtyPerSlotMT * mult).toFixed(2)}</div>
                        <div className="text-[10px] text-slate-400">{c.totalSlots} total</div>
                      </>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="text-right font-bold text-xs text-emerald-700">
                    {(c.procuredMT * mult).toFixed(2)}
                    {c.todayPackMT > 0 && (
                      <div className="text-[10px] text-emerald-600 font-normal">+{(c.todayPackMT * mult).toFixed(1)} today</div>
                    )}
                  </td>
                  <td className="text-right text-xs tabular-nums">
                    {c.farmersBilled > 0 ? (
                      <>
                        <div className="font-bold text-slate-800">{c.farmersBilled.toLocaleString('en-IN')}</div>
                        <div className="text-[10px] text-slate-400">
                          {c.avgQtyPerFarmerMT !== null ? `${(c.avgQtyPerFarmerMT * mult).toFixed(2)}/f` : ''}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-300">0</span>
                    )}
                  </td>
                  <td className="text-right text-xs font-semibold">
                    {c.dueConversionPct !== null ? (
                      <span className={c.dueConversionPct < 25 ? 'text-amber-700' : 'text-blue-700'}>
                        {c.dueConversionPct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="text-right text-xs">
                    <div>{(c.packedMT * mult).toFixed(1)}</div>
                    <div className="text-[10px] text-slate-400">{c.bags.toLocaleString('en-IN')}</div>
                  </td>
                  <td className={`text-right text-xs font-bold ${c.unpackedMT > 0 ? 'text-orange-700' : 'text-slate-400'}`}>
                    {(c.unpackedMT * mult).toFixed(2)}
                  </td>
                  <td className={`text-right text-xs font-bold ${c.r2tMT >= 50 ? 'text-red-700' : c.r2tMT > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                    {(c.r2tMT * mult).toFixed(2)}
                  </td>
                  <td className="text-right text-xs tabular-nums">
                    {(() => {
                      const g = gunnyAnalytics.byCenter.get(c.pcId);
                      if (!g) return <span className="text-slate-300">—</span>;
                      const colorCls =
                        g.level === 'critical'
                          ? 'text-rose-700'
                          : g.level === 'warning'
                          ? 'text-amber-700'
                          : 'text-emerald-700';
                      return (
                        <div>
                          <div className={`font-bold ${colorCls}`}>
                            {Math.round(g.balanceBales).toLocaleString('en-IN')} ग.
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {g.daysRemaining !== null ? `${g.daysRemaining.toFixed(1)}d` : '—'}
                          </div>
                        </div>
                      );
                    })()}
                  </td>
                  <td>
                    {c.flags.length > 0 ? (
                      <StatusBadge level={c.flags[0].level} label={c.flags[0].label} size="xs" />
                    ) : c.procuredMT > 0 ? (
                      <StatusBadge level="ok" label="Running Smooth" size="xs" />
                    ) : (
                      <span className="text-[11px] text-slate-400">Future Slots ({c.upcomingSlots})</span>
                    )}
                  </td>
                  <td className="text-slate-400">
                    <ChevronRight className="w-4 h-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </div>

      {/* KMS 2025-26 vs 2026-27 Year-on-Year Benchmark & Comparison */}
      <div className={dashTab === 'yoy' ? '' : 'hidden print:block pdf-show'}>
      <div ref={yoyRef} className="section-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--soft-text)] font-family-devanagari">
              विगत वर्ष तुलना (KMS 2025-26 बनाम 2026-27) — Year-on-Year Procurement Benchmark
            </h3>
            <p className="text-[11px] text-[var(--soft-muted)]">
              Authoritative 2025-26 reference ({historicalMeta?.sourceFile || '2025-26.xlsx'}) matched by center name &amp; location • Includes offline center (PROV-02)
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold tabular-nums">
              {yoyIntegrity?.matchedCount || 0}/{yoyIntegrity?.historicalCount || 20} Matched
            </span>
            {yoyIntegrity?.unmatchedHistorical?.length > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold">
                {yoyIntegrity.unmatchedHistorical.length} Unmatched Historical
              </span>
            )}
            <ExportActions targetRef={yoyRef} filename="yoy_benchmark_2025_26" title="KMS 2025-26 vs 2026-27 YoY Benchmark" />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div className="well !p-3">
            <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">KMS 2025-26 Total</div>
            <div className="text-base font-bold text-[var(--soft-text)] mt-0.5 tabular-nums">
              {formatUnitQty(districtYoy.prevYearMT, 2)}
            </div>
            <div className="text-[11px] text-[var(--soft-muted)]">
              {districtYoy.prevYearFarmers.toLocaleString('en-IN')} farmers (2025-26)
              {hasActiveFilter && ` • Filtered: ${formatUnitQty(summary.prevYearMT, 1)}`}
            </div>
          </div>
          <div className="well !p-3">
            <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">KMS 2026-27 Current</div>
            <div className="text-base font-bold text-[var(--soft-green-text)] mt-0.5 tabular-nums">
              {formatUnitQty(districtYoy.procuredMT, 2)}
            </div>
            <div className="text-[11px] text-[var(--soft-muted)]">
              {districtYoy.farmersBilled.toLocaleString('en-IN')} seller farmers
            </div>
          </div>
          <div className="well !p-3">
            <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">YoY Change (±)</div>
            <div className={`text-base font-bold mt-0.5 tabular-nums ${districtYoy.yoyDiffMT >= 0 ? 'stat--up' : 'stat--warn'}`}>
              {districtYoy.yoyDiffMT >= 0 ? '+' : ''}
              {formatUnitQty(districtYoy.yoyDiffMT, 2)}
            </div>
            <div className="text-[11px] text-[var(--soft-muted)]">
              {districtYoy.yoyPct >= 0 ? '+' : ''}
              {districtYoy.yoyPct.toFixed(1)}% vs 2025-26
            </div>
          </div>
          <div className="well !p-3">
            <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">Progress vs 2025-26</div>
            <div className="text-base font-bold text-[#1D4ED8] mt-0.5 tabular-nums">
              {districtYoy.progressVsPrevPct.toFixed(2)}%
            </div>
            <div className="text-[11px] text-[var(--soft-muted)]">
              Achieved of last year&apos;s total
            </div>
          </div>
        </div>

        <div className="table-container max-h-[420px]">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="text-center">Rank (26 / 25)</th>
                <th className="text-left">Center (26-27 / 25-26 ID)</th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('prevYearMT')}>
                  2025-26 ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('procuredMT')}>
                  2026-27 ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('yoyDiffMT')}>
                  YoY Change (±) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('progressVsPrevPct')}>
                  vs 25-26 % <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right">Share % (26 / 25)</th>
              </tr>
            </thead>
            <tbody>
              {sortedCenters.map((c) => {
                const isSocietyChanged = c.matchStatus === 'location_match_society_changed';
                const isGodownChanged = c.matchStatus === 'society_match_godown_changed';
                const isOffline = c.matchStatus === 'offline_provisional';
                const isUnmatched = c.matchStatus === 'unmatched';
                return (
                  <tr key={`yoy-${c.pcId}`} onClick={() => openCenterDetail(c)} className="cursor-pointer">
                    <td className="text-center text-xs tabular-nums">
                      <span className="font-bold text-[var(--soft-text)]">#{c.rank2026 ?? '—'}</span>
                      <span className="text-[10px] text-[var(--soft-muted)] ml-1">/ #{c.rank2025 ?? '—'}</span>
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-xs text-navy-900">{c.pcId}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700">
                          25-26: {c.pcId2025 || 'N/A'}
                        </span>
                        {isOffline && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                            Offline (20th)
                          </span>
                        )}
                        {isSocietyChanged && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold"
                            title={c.matchNote || ''}
                          >
                            Same Location • Society Changed
                          </span>
                        )}
                        {isGodownChanged && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold"
                            title={c.matchNote || ''}
                          >
                            Same Society • Godown Shifted
                          </span>
                        )}
                        {isUnmatched && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">
                            Unmatched
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-[var(--soft-text)] font-family-devanagari max-w-[260px] truncate" title={c.name}>
                        {c.shortName}
                      </div>
                      {c.location2025 && (
                        <div className="text-[10px] text-[var(--soft-muted)] font-family-devanagari truncate max-w-[260px]" title={c.location2025}>
                          {c.location2025}
                        </div>
                      )}
                    </td>
                    <td className="text-right text-xs tabular-nums">
                      {c.prevYearMT !== null ? (
                        <>
                          <div className="font-bold text-[var(--soft-text)]">{(c.prevYearMT * mult).toFixed(2)}</div>
                          <div className="text-[10px] text-[var(--soft-muted)]">{c.prevYearFarmers} farmers</div>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="text-right text-xs tabular-nums">
                      <div className="font-bold text-[var(--soft-green-text)]">{(c.procuredMT * mult).toFixed(2)}</div>
                      <div className="text-[10px] text-[var(--soft-muted)]">{c.farmersBilled} farmers</div>
                    </td>
                    <td className={`text-right text-xs font-bold tabular-nums ${c.yoyDiffMT !== null && c.yoyDiffMT >= 0 ? 'stat--up' : 'stat--warn'}`}>
                      {c.yoyDiffMT !== null ? (
                        <>
                          <div>
                            {c.yoyDiffMT >= 0 ? '+' : ''}
                            {(c.yoyDiffMT * mult).toFixed(2)}
                          </div>
                          {c.yoyPct !== null && (
                            <div className="text-[10px] font-normal">
                              {c.yoyPct >= 0 ? '+' : ''}
                              {c.yoyPct.toFixed(1)}%
                            </div>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="text-right text-xs tabular-nums">
                      {c.progressVsPrevPct !== null ? (
                        <div className="inline-flex flex-col items-end">
                          <span className="font-bold text-[#1D4ED8]">{c.progressVsPrevPct.toFixed(1)}%</span>
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden mt-0.5">
                            <div
                              className="h-full bg-[#22C55E] rounded-full"
                              style={{ width: `${Math.min(100, c.progressVsPrevPct)}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="text-right text-xs tabular-nums">
                      <span className="font-semibold text-[var(--soft-text)]">{c.sharePct2026.toFixed(1)}%</span>
                      <span className="text-[10px] text-[var(--soft-muted)] ml-1">/ {c.sharePct2025.toFixed(1)}%</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </div>

      {/* Season Target & Pace Controls (Compact + Expandable Settings) */}
      <div className="section-card">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-wheat-500" />
            <span className="section-title mb-0">सीजन प्रगति व लक्ष्य गति / Season Target &amp; Pace</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSeasonControls((v) => !v)}
            className="no-pdf inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[var(--soft-text)] self-start md:self-auto"
          >
            <span>{showSeasonControls ? 'Hide Target Controls' : 'Edit Target / Dates'}</span>
            {showSeasonControls ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
        {showSeasonControls && (
          <div className="no-pdf flex flex-wrap items-center gap-2 bg-navy-50 p-2 rounded-xl border border-navy-100 mb-3">
            <div className="flex flex-col items-center px-2">
              <label className="text-[8px] font-black text-navy-400 uppercase tracking-tighter">Season Start</label>
              <input
                type="date"
                value={settings.seasonStart}
                onChange={(e) => setSettings({ seasonStart: e.target.value })}
                className="bg-transparent border-none p-0 text-[10px] font-black focus:ring-0 w-[85px] cursor-pointer text-navy-900"
              />
            </div>
            <div className="text-gray-300 font-light">—</div>
            <div className="flex flex-col items-center px-2">
              <label className="text-[8px] font-black text-navy-400 uppercase tracking-tighter">Season End</label>
              <input
                type="date"
                value={settings.seasonEnd}
                onChange={(e) => setSettings({ seasonEnd: e.target.value })}
                className="bg-transparent border-none p-0 text-[10px] font-black focus:ring-0 w-[85px] cursor-pointer text-navy-900"
              />
            </div>
            <div className="text-gray-300 font-light">—</div>
            <div className="flex flex-col items-center px-2">
              <label className="text-[8px] font-black text-navy-400 uppercase tracking-tighter">Target (MT)</label>
              <input
                type="number"
                value={settings.districtTargetMT}
                onChange={(e) => setSettings({ districtTargetMT: e.target.value })}
                placeholder="Target"
                className="bg-transparent border-none p-0 text-[10px] font-black focus:ring-0 w-[70px] cursor-pointer text-navy-900"
              />
            </div>
          </div>
        )}

        {seasonProgress && (
          <>
            <ProgressBar
              value={districtProcMT}
              max={targetMT || districtProcMT || 1}
              labelHindi="खरीदी बनाम लक्ष्य"
              label={targetMT ? `${formatMT(districtProcMT)} of ${formatMT(targetMT)}` : 'Set target in Settings'}
              color={pace?.onTrack ? 'green' : 'orange'}
            />

            <div className="flex flex-wrap items-center gap-5 mt-3 text-xs text-gray-600">
              <div className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-navy-500" />
                <span className="font-family-devanagari">बीते दिन:</span>
                <strong>{seasonProgress.elapsed}</strong>
              </div>
              <div className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-orange-500" />
                <span className="font-family-devanagari">शेष दिन:</span>
                <strong>{seasonProgress.remaining}</strong>
              </div>
              {pace && !pace.edgeCase && (
                <div>
                  Current Pace: <strong>{pace.currentPace.toFixed(1)} MT/day</strong>
                  {!pace.noTarget && (
                    <span className="ml-2 text-slate-500">
                      (Required: <strong>{pace.requiredPace.toFixed(1)} MT/day</strong>)
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Preserved Slot Reconciliation Summary (when PND Excel/JSON is available) */}
      {dashTab === 'analytics' && slotReconMetrics && (
        <div className="section-card border-l-4 border-l-red-400">
          <div className="flex items-center gap-2 mb-4">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <span className="section-title mb-0">स्लॉट समाधान सारांश / Slot Reconciliation Summary</span>
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-red-50 border border-red-200 p-4 rounded-xl">
              <div className="flex items-center gap-1.5 mb-1.5">
                <TrendingDown className="w-3.5 h-3.5 text-red-500" />
                <p className="text-[10px] font-black text-red-600 uppercase">Total Leakage Gap</p>
              </div>
              <p className="text-xl font-black text-red-900">
                {slotReconMetrics.leakageGap?.toLocaleString('en-IN', { minimumFractionDigits: 2 }) || '0.00'}
              </p>
              <p className="text-[10px] text-red-500 mt-1 font-bold uppercase">{unitLabel} · Unaccounted (A−B−C)</p>
            </div>

            <div className="bg-orange-50 border border-orange-200 p-4 rounded-xl">
              <div className="flex items-center gap-1.5 mb-1.5">
                <History className="w-3.5 h-3.5 text-orange-500" />
                <p className="text-[10px] font-black text-orange-600 uppercase">Expired Pending Qty</p>
              </div>
              <p className="text-xl font-black text-orange-900">
                {slotReconMetrics.expiredPending?.toLocaleString('en-IN', { minimumFractionDigits: 2 }) || '0.00'}
              </p>
              <p className="text-[10px] text-orange-500 mt-1 font-bold uppercase">Cutoff: {slotReconMetrics.cutoffDateStr}</p>
            </div>

            <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl">
              <div className="flex items-center gap-1.5 mb-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <p className="text-[10px] font-black text-amber-700 uppercase">Expired Slots</p>
              </div>
              <p className="text-xl font-black text-amber-900">
                {slotReconMetrics.expiredSlots?.toLocaleString('en-IN') || '0'}
              </p>
              <p className="text-[10px] text-amber-600 mt-1 font-bold uppercase">&gt; 7 Working Days</p>
            </div>

            <div className={`p-4 rounded-xl border ${slotReconMetrics.mismatches > 0 ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'}`}>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Info className={`w-3.5 h-3.5 ${slotReconMetrics.mismatches > 0 ? 'text-red-500' : 'text-green-500'}`} />
                <p className={`text-[10px] font-black uppercase ${slotReconMetrics.mismatches > 0 ? 'text-red-600' : 'text-green-600'}`}>Data Mismatches</p>
              </div>
              <p className={`text-xl font-black ${slotReconMetrics.mismatches > 0 ? 'text-red-900' : 'text-green-800'}`}>
                {slotReconMetrics.mismatches.toLocaleString('en-IN')}
              </p>
              <p className={`text-[10px] mt-1 font-bold uppercase ${slotReconMetrics.mismatches > 0 ? 'text-red-500' : 'text-green-600'}`}>
                {slotReconMetrics.mismatches === 0 ? '✓ All Farmers Matched' : 'PND IDs Not in Scraper'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Tehsil-wise Farmer Registration (KMS 2026-27) */}
      {dashTab === 'registration' && (
        <div className="section-card overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                किसान पंजीयन एवं उपार्जन प्रगति — जिला बैतूल ({analytics.registration.season})
              </h3>
              <p className="text-[11px] text-slate-500">
                Source: rpt_FarmerReg_SocietyWise • 11 Tehsils cross-referenced with active procurement centers
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">कुल पंजीयन (Total Reg.)</div>
              <div className="text-base font-bold text-navy-900 tabular-nums mt-0.5">
                {analytics.registration.totals.totalReg.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                रकबा: {analytics.registration.totals.areaHa.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ha
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">धान पंजीयन (Paddy Reg.)</div>
              <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                {analytics.registration.totals.paddyReg.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums font-family-devanagari">
                बाजरा: {analytics.registration.totals.bajraReg} · ज्वार: {analytics.registration.totals.jowarReg} · सोया: {analytics.registration.totals.soybeanReg}
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">विक्रय किए किसान (Billed)</div>
              <div className="text-base font-bold text-[#1D4ED8] tabular-nums mt-0.5">
                {analytics.registration.totals.farmersBilled.toLocaleString('en-IN')} ({analytics.registration.totals.salePct.toFixed(1)}%)
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                vs {analytics.registration.totals.paddyReg.toLocaleString('en-IN')} Paddy Reg.
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">स्लॉट बुक किसान / खरीदी</div>
              <div className="text-base font-bold text-navy-900 tabular-nums mt-0.5">
                {analytics.registration.totals.bookedFarmers.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                Procured: {formatUnitQty(analytics.registration.totals.procuredMT, 1)}
              </div>
            </div>
          </div>

          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="text-center">क्र.</th>
                <th className="text-left">तहसील / Tehsil</th>
                <th className="text-right">कुल पंजीयन</th>
                <th className="text-right">रकबा (हेक.)</th>
                <th className="text-right">धान</th>
                <th className="text-right">बाजरा / ज्वार</th>
                <th className="text-center">सक्रिय केंद्र</th>
                <th className="text-right">विक्रय किसान</th>
                <th className="text-right">विक्रय % (धान)</th>
                <th className="text-right">खरीदी ({unitLabel})</th>
              </tr>
            </thead>
            <tbody>
              {analytics.registration.tehsils.map((t) => (
                <tr key={t.tehsilCode}>
                  <td className="text-center text-xs tabular-nums">{t.sr}</td>
                  <td className="font-semibold text-xs text-navy-900">
                    <span className="font-family-devanagari">{t.tehsilHi}</span>
                    <span className="text-[10px] text-slate-400 ml-1.5">({t.tehsilEn})</span>
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">{t.totalReg.toLocaleString('en-IN')}</td>
                  <td className="text-right text-xs tabular-nums">{t.areaHa.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td className="text-right text-xs font-semibold text-emerald-700 tabular-nums">{t.paddyReg.toLocaleString('en-IN')}</td>
                  <td className="text-right text-xs text-slate-500 tabular-nums">{t.bajraReg} / {t.jowarReg}</td>
                  <td className="text-center text-xs tabular-nums">
                    {t.centersCount > 0 ? `${t.activeCenters}/${t.centersCount}` : '—'}
                  </td>
                  <td className="text-right text-xs font-semibold text-[#1D4ED8] tabular-nums">
                    {t.farmersBilled > 0 ? t.farmersBilled.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">
                    {t.paddyReg > 0 && t.farmersBilled > 0 ? `${t.salePct.toFixed(1)}%` : '—'}
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">
                    {t.procuredMT > 0 ? formatUnitQty(t.procuredMT, 1) : '—'}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-100/80 font-bold border-t-2 border-slate-300">
                <td className="text-center text-xs">—</td>
                <td className="text-xs text-navy-900 font-family-devanagari">कुल योग / Total (Betul)</td>
                <td className="text-right text-xs tabular-nums">{analytics.registration.totals.totalReg.toLocaleString('en-IN')}</td>
                <td className="text-right text-xs tabular-nums">{analytics.registration.totals.areaHa.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="text-right text-xs text-emerald-700 tabular-nums">{analytics.registration.totals.paddyReg.toLocaleString('en-IN')}</td>
                <td className="text-right text-xs tabular-nums">{analytics.registration.totals.bajraReg} / {analytics.registration.totals.jowarReg}</td>
                <td className="text-center text-xs tabular-nums">{analytics.summary.activeProcuringCenters}/{analytics.allCentersCount}</td>
                <td className="text-right text-xs text-[#1D4ED8] tabular-nums">{analytics.registration.totals.farmersBilled.toLocaleString('en-IN')}</td>
                <td className="text-right text-xs tabular-nums">{analytics.registration.totals.salePct.toFixed(1)}%</td>
                <td className="text-right text-xs tabular-nums">{formatUnitQty(analytics.registration.totals.procuredMT, 1)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Center-wise & Level-wise Transport % Breakdown */}
      {dashTab === 'transport' && (
        <div className="section-card p-0 overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                समग्र परिवहन % विश्लेषण (समिति + गोदाम स्तर) — Transport % Breakdown ({unitLabel})
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                TC/HC Quantity compared against Total R2T & Total Procured Qty • Click any center for Deep Analysis
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setTransportSort((p) => ({ ...p, dir: 'asc' }))}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    transportSort.dir === 'asc' ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ↑ Asc
                </button>
                <button
                  type="button"
                  onClick={() => setTransportSort((p) => ({ ...p, dir: 'desc' }))}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    transportSort.dir === 'desc' ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ↓ Desc
                </button>
              </div>
              <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-bold">
                Overall vs R2T: {summary.overallTransportVsR2tPct.toFixed(1)}%
              </span>
              <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                Overall vs Proc: {summary.overallTransportVsProcPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="data-table w-full table-fixed min-w-[780px]">
              <thead>
                <tr>
                  <th className="text-left !whitespace-normal leading-tight cursor-pointer w-[24%]" onClick={() => toggleTransportSort('name')}>
                    PC ID / Center <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-left !whitespace-normal leading-tight cursor-pointer w-[13%]" onClick={() => toggleTransportSort('tehsil')}>
                    Level / Tehsil <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]" onClick={() => toggleTransportSort('procured')}>
                    Procured<br />({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]" onClick={() => toggleTransportSort('r2tTotal')}>
                    Total R2T<br />({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[11%]" onClick={() => toggleTransportSort('tcHc')}>
                    TC/HC Transported<br />({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]" onClick={() => toggleTransportSort('pending')}>
                    Pending Transport<br />({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.25%]" onClick={() => toggleTransportSort('pctR2t')}>
                    Transport %<br />(vs R2T) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                  <th className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.25%]" onClick={() => toggleTransportSort('pctProc')}>
                    Transport %<br />(vs Proc.) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...sortedCenters]
                  .filter((c) => c.procuredMT > 0 || (c.totalR2tMT || 0) > 0 || (c.tcHcMT || 0) > 0)
                  .sort((a, b) => {
                    const getVal = (c) => {
                      const baseR2t = c.totalR2tMT || c.packedMT || 0;
                      const baseProc = c.centerTypeProcMT || c.procuredMT || 0;
                      const tcHc = c.tcHcMT || 0;
                      if (transportSort.key === 'name') return String(c.shortName || c.pcId);
                      if (transportSort.key === 'tehsil') return `${c.category}-${c.tehsil}`;
                      if (transportSort.key === 'procured') return baseProc;
                      if (transportSort.key === 'r2tTotal') return baseR2t;
                      if (transportSort.key === 'tcHc') return tcHc;
                      if (transportSort.key === 'pending') return c.r2tMT || 0;
                      if (transportSort.key === 'pctProc') return baseProc > 0 ? (tcHc * 100) / baseProc : 0;
                      return baseR2t > 0 ? (tcHc * 100) / baseR2t : 0;
                    };
                    const av = getVal(a);
                    const bv = getVal(b);
                    const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : av - bv;
                    return transportSort.dir === 'asc' ? cmp : -cmp;
                  })
                  .map((c) => {
                    const baseR2t = c.totalR2tMT || c.packedMT || 0;
                    const baseProc = c.centerTypeProcMT || c.procuredMT || 0;
                    const tcHc = c.tcHcMT || 0;
                    const pctR2t = baseR2t > 0 ? (tcHc * 100) / baseR2t : 0;
                    const pctProc = baseProc > 0 ? (tcHc * 100) / baseProc : 0;
                    return (
                      <tr key={`tr-${c.pcId}`} onClick={() => openCenterDetail(c)} className="cursor-pointer">
                        <td>
                          <div className="font-mono font-bold text-xs text-navy-900">{c.pcId}</div>
                          <div className="text-xs text-slate-700 font-family-devanagari">{c.shortName}</div>
                        </td>
                        <td>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                            c.category === 'society'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}>
                            {c.category}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5">{c.tehsil}</div>
                        </td>
                        <td className="text-right text-xs font-semibold">{(baseProc * mult).toFixed(2)}</td>
                        <td className="text-right text-xs">{(baseR2t * mult).toFixed(2)}</td>
                        <td className="text-right text-xs font-bold text-teal-700">{(tcHc * mult).toFixed(2)}</td>
                        <td className={`text-right text-xs font-bold ${c.r2tMT > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                          {(c.r2tMT * mult).toFixed(2)}
                        </td>
                        <td className="text-right text-xs font-extrabold">
                          <span className={pctR2t < 60 ? 'text-rose-700' : pctR2t < 90 ? 'text-amber-700' : 'text-emerald-700'}>
                            {pctR2t.toFixed(1)}%
                          </span>
                        </td>
                        <td className="text-right text-xs font-bold text-indigo-700">{pctProc.toFixed(1)}%</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Pre-Arrival 3-Day Logistics Forecast & Center Momentum */}
      {dashTab === 'forecast' && (
        <div className="space-y-4">
          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  आगामी 3 कार्यदिवस लॉजिस्टिक्स पूर्वानुमान / 3-Working-Day Pre-Arrival Forecast ({unitLabel})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Upcoming booked arrivals + pending R2T + unpacked stock vs Bardana balance
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
                  Booked (3d): {preArrivalForecast.totals.nextSlots.toLocaleString('en-IN')} ({formatUnitQty(preArrivalForecast.totals.nextBookedMT, 1)})
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                  Trained Expected: {formatUnitQty(preArrivalForecast.totals.trainedBookedMT, 1)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                  Total Load Ahead: {formatUnitQty(preArrivalForecast.totals.totalLoadMT, 1)}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Next 3d Slots</th>
                    <th className="text-right">Booked ({unitLabel})</th>
                    <th className="text-right">Trained Est. ({unitLabel})</th>
                    <th className="text-right">Pending R2T ({unitLabel})</th>
                    <th className="text-right">Unpacked ({unitLabel})</th>
                    <th className="text-right">Total Load ({unitLabel})</th>
                    <th className="text-right">Bales Req (3d)</th>
                    <th className="text-right">Balance Bales</th>
                  </tr>
                </thead>
                <tbody>
                  {preArrivalForecast.rows.map((r, idx) => (
                    <tr key={r.pcId} className="hover:bg-slate-50">
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-navy-900">{r.pcId} — {r.shortName}</div>
                        <div className="text-[10px] text-slate-500">{r.tehsil} • {r.category}</div>
                      </td>
                      <td className="text-right font-mono">{r.nextSlots.toLocaleString('en-IN')}</td>
                      <td className="text-right font-mono text-slate-600">{(r.nextBookedMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono text-indigo-700 font-semibold">
                        {(r.trainedBookedMT * mult).toFixed(2)}
                        <span className="text-[10px] text-slate-400 ml-1">({Math.round(r.trainedFactor * 100)}%)</span>
                      </td>
                      <td className="text-right font-mono text-amber-700">{(r.r2tMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono text-orange-700">{(r.unpackedMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono font-bold text-navy-900">{(r.totalLoadMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono">{r.requiredBalesNext.toLocaleString('en-IN')}</td>
                      <td className="text-right font-mono">
                        {r.balanceBales !== null ? (
                          <span className={r.gunnyGapBales > 0 || r.gunnyStatus === 'critical' ? 'text-rose-700 font-bold' : 'text-emerald-700 font-semibold'}>
                            {r.balanceBales.toLocaleString('en-IN')}
                            {r.gunnyDaysLeft !== null ? ` (${r.gunnyDaysLeft.toFixed(1)}d)` : ''}
                          </span>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  केंद्रवार दैनिक गति एवं स्थिर केंद्र अलर्ट / Center Momentum &amp; Stall Alerts
                </h3>
                <p className="text-[11px] text-slate-500">
                  {centerMomentum.hasPreviousSnapshot
                    ? `Comparing live procurement vs archived snapshot (${prevSnapshotDate})`
                    : 'Waiting for 2+ daily snapshots in history/ to compute day-over-day delta'}
                </p>
              </div>
              {centerMomentum.hasPreviousSnapshot && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                    24h Net Gain: +{formatUnitQty(centerMomentum.totals.deltaMT, 2)}
                  </span>
                  {centerMomentum.stalledCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-bold">
                      {centerMomentum.stalledCount} Stalled Center(s)
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Prev Snapshot ({unitLabel})</th>
                    <th className="text-right">Current ({unitLabel})</th>
                    <th className="text-right">Delta ({unitLabel})</th>
                    <th className="text-right">Due Slots</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {centerMomentum.rows.map((r, idx) => (
                    <tr key={r.pcId} className={r.isStalled ? 'bg-rose-50/40' : 'hover:bg-slate-50'}>
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-navy-900">{r.pcId} — {r.shortName}</div>
                        <div className="text-[10px] text-slate-500">{r.tehsil} • {r.category}</div>
                      </td>
                      <td className="text-right font-mono text-slate-500">{r.prevMT !== null ? (r.prevMT * mult).toFixed(2) : '—'}</td>
                      <td className="text-right font-mono font-semibold text-navy-900">{(r.procuredMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono font-bold">
                        {r.deltaMT !== null ? (
                          <span className={r.deltaMT > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {r.deltaMT > 0 ? '+' : ''}{(r.deltaMT * mult).toFixed(2)}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="text-right font-mono">{r.dueSlots.toLocaleString('en-IN')}</td>
                      <td>
                        {r.isStalled ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">Stalled (0 Gain)</span>
                        ) : r.deltaMT !== null && r.deltaMT > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Active</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">Baseline</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  पूर्वानुमान बनाम वास्तविक सत्यापन व स्व-प्रशिक्षण / Forecast vs. Actual Self-Training Calibration
                </h3>
                <p className="text-[11px] text-slate-500">
                  {forecastCalibration.hasEvalWindow
                    ? `Evaluating booked vs realized arrivals (${prevSnapshotDate} → ${asOnDate}) to auto-tune per-center weights`
                    : 'Calibrated from cumulative due-slot conversion (window evaluation activates as daily snapshots accumulate)'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {forecastCalibration.avgAccuracyPct !== null && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                    Model Accuracy: {forecastCalibration.avgAccuracyPct.toFixed(1)}%
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                  Avg Realization: {forecastCalibration.avgRealizationPct.toFixed(1)}%
                </span>
                <button
                  type="button"
                  onClick={handleSaveCalibration}
                  className="px-3 py-1 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold transition-colors"
                >
                  {calibrationSavedMsg || 'Train & Save Weights'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Forecasted ({unitLabel})</th>
                    <th className="text-right">Actual Realized ({unitLabel})</th>
                    <th className="text-right">Accuracy %</th>
                    <th className="text-right">Trained Factor</th>
                  </tr>
                </thead>
                <tbody>
                  {forecastCalibration.rows.map((r, idx) => (
                    <tr key={`cal-${r.pcId}`} className="hover:bg-slate-50">
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td className="font-semibold text-navy-900">{r.pcId} — {r.shortName}</td>
                      <td className="text-right font-mono text-slate-600">{(r.evalPredictedMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono font-semibold text-navy-900">{(r.evalActualMT * mult).toFixed(2)}</td>
                      <td className="text-right font-mono">
                        {r.accuracyPct !== null ? (
                          <span className={r.accuracyPct >= 80 ? 'text-emerald-700 font-bold' : r.accuracyPct >= 60 ? 'text-amber-700 font-semibold' : 'text-rose-700 font-semibold'}>
                            {r.accuracyPct.toFixed(1)}%
                          </span>
                        ) : '—'}
                      </td>
                      <td className="text-right font-mono font-bold text-indigo-700">{(r.trainedFactor * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Auto-Synced Folder Data Status (Collapsible) */}
      <div className="section-card no-pdf">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowSyncSources((v) => !v)}
            className="flex items-center gap-2 text-left"
          >
            <span className="section-title mb-0">ऑटो-सिंक डेटा स्थिति / Live Folder Sync ({allMeta.length} files)</span>
            {showSyncSources ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
          </button>
          <button
            onClick={() => syncScraperOutputs({ force: true })}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors"
          >
            Sync Latest Now
          </button>
        </div>
        {showSyncSources && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
            {allMeta.map((record) => (
              <SyncedSourceCard key={record.reportType} record={record} />
            ))}
          </div>
        )}
      </div>

    </div>
  );
}

// ============================================
// Welcome Screen (first-run experience)
// ============================================
function WelcomeScreen({ onNavigate, settings }) {
  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);

  return (
    <div className="module-page fade-in max-w-4xl mx-auto">
      <div className="section-card bg-gradient-to-br from-navy-900 to-navy-700 text-white">
        <div className="flex items-start gap-4">
          <div className="w-16 h-16 rounded-2xl bg-wheat-500 flex items-center justify-center flex-shrink-0">
            <ShoppingCart className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold font-family-devanagari">उपार्जन डैशबोर्ड</h1>
            <p className="text-navy-100 text-sm mt-1">District Paddy Procurement Monitoring System</p>
            <div className="flex items-center gap-3 mt-3">
              <span className="bg-wheat-500 text-white text-xs font-bold px-3 py-1 rounded-full">
                {settings.districtName} जिला
              </span>
              <span className="bg-white/10 text-white text-xs px-3 py-1 rounded-full">KMS 2026-27</span>
              <span className="bg-white/10 text-white text-xs px-3 py-1 rounded-full">MPSCSC</span>
            </div>
          </div>
        </div>

        {seasonProgress && (
          <div className="mt-5 grid grid-cols-3 gap-4 pt-5 border-t border-white/20">
            <div className="text-center">
              <div className="text-2xl font-bold">{formatDate(seasonProgress.start)}</div>
              <div className="text-xs text-navy-200 mt-1">सीजन प्रारंभ</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold">{seasonProgress.remaining}</div>
              <div className="text-xs text-navy-200 mt-1">शेष दिन</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold">{formatDate(seasonProgress.end)}</div>
              <div className="text-xs text-navy-200 mt-1">सीजन समाप्ति</div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-6">
        <button
          onClick={() => syncScraperOutputs({ force: true })}
          className="flex items-center gap-2 px-6 py-3 bg-emerald-600 text-white font-semibold rounded-xl hover:bg-emerald-500 transition-colors shadow-lg"
        >
          <Zap className="w-5 h-5" />
          <span>Sync Latest Scraper Data</span>
        </button>
        <button
          onClick={() => onNavigate('slot')}
          className="flex items-center gap-2 px-6 py-3 bg-navy-900 text-white font-semibold rounded-xl hover:bg-navy-800 transition-colors shadow-lg"
        >
          <ShoppingCart className="w-5 h-5" />
          <span className="font-family-devanagari">स्लॉट रिपोर्ट्स खोलें</span>
        </button>
      </div>
    </div>
  );
}
