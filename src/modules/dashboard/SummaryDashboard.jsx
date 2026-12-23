import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingCart,
  IndianRupee,
  Truck,
  AlertTriangle,
  Zap,
  Package,
  ChevronDown,
  ChevronUp,
  FileCheck,
} from 'lucide-react';
import { useReportData, useAllReportMeta } from '../../hooks/useReportData.js';
import { useGunnySheet } from '../../hooks/useGunnySheet.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { useHistoricalSnapshot, shouldShowAsOnPicker } from '../../hooks/useHistoricalSnapshot.js';
import { normalizeCategoryDateYmd } from '../../utils/centerCategoryRegistry.js';
import { computeGunnyAnalytics } from '../../utils/gunnySheet.js';
import { fetchTrueScrapedAt, syncScraperOutputs } from '../../utils/scraperSync.js';
import { useSettings } from '../../hooks/useSettings.js';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { AlertBanner } from '../../components/ui/AlertBanner.jsx';
import { formatMT, formatPercent, parseNumber, quintalToMT } from '../../utils/unitUtils.js';
import { getSeasonProgress, formatDate, hoursElapsed, isWorkingDay } from '../../utils/dateUtils.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { calculateSlotReconciliation } from '../../utils/slotAnalyticalUtils.js';
import { computeDashboardAnalytics } from '../../utils/dashboardAnalytics.js';
import {
  computePreArrivalForecast,
  computeForecastCalibration,
  computeCenterMomentum,
} from '../../utils/productivityAnalytics.js';
import {
  DASHBOARD_PILLARS,
  resolveDashboardRoute,
  buildDashboardRouteSnapshot,
  countExceptionItems,
} from '../../utils/dashboardRouting.js';
import { CenterDrilldownDrawer } from './CenterDrilldownDrawer.jsx';
import { DashboardCommandHeader } from './DashboardCommandHeader.jsx';
import { DashboardFilterBar } from './DashboardFilterBar.jsx';
import { DashboardOverviewTab } from './DashboardOverviewTab.jsx';
import { DashboardExceptionsTab } from './DashboardExceptionsTab.jsx';
import { DashboardOperationsTab } from './DashboardOperationsTab.jsx';
import { DashboardAnalyticsTab } from './DashboardAnalyticsTab.jsx';
import { DashboardHistoryTab } from './DashboardHistoryTab.jsx';
import { SmartPrintModal } from './smartPrint/SmartPrintModal.jsx';
import { PaymentDrilldownModal } from './PaymentDrilldownModal.jsx';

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
  const uploadedDate = record?.uploadedAt ? new Date(record.uploadedAt) : null;
  const hasValidDate = uploadedDate && !Number.isNaN(uploadedDate.getTime());
  const hours = hasValidDate ? hoursElapsed(uploadedDate) : null;
  const isFresh = hours !== null && Number.isFinite(hours) && hours <= 24;
  const label = SOURCE_LABELS[record?.reportType] || record?.filename || record?.reportType;
  const syncTimeStr = hasValidDate ? formatSyncTimestamp(record.uploadedAt) : '';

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
          {record?.rowCount?.toLocaleString?.() || 0} records{syncTimeStr ? ` • ${syncTimeStr}` : ''}
        </div>
      </div>
      <span className="font-semibold ml-2 flex-shrink-0">
        {hours === null || !Number.isFinite(hours)
          ? 'Synced'
          : isFresh
            ? '✓ ताज़ा'
            : `${Math.floor(hours)}h पहले`}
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
  const [selectedCenter, setSelectedCenter] = useState(null);
  const [route, setRoute] = useState(() =>
    resolveDashboardRoute(
      savedState?.dashTab || savedState?.subTab || savedState?.pillar || 'overview'
    )
  );
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [showSeasonControls, setShowSeasonControls] = useState(false);
  const [showSyncSources, setShowSyncSources] = useState(false);
  const [showSmartPrint, setShowSmartPrint] = useState(false);
  const [showPaymentDrilldown, setShowPaymentDrilldown] = useState(false);

  const avgSlotRef = useRef(null);
  const chartsRef = useRef(null);
  const matrixRef = useRef(null);
  const yoyRef = useRef(null);
  const tabsRef = useRef(null);

  const buildDashSnapshot = (overrides = {}) =>
    buildDashboardRouteSnapshot(
      {
        pillar: route.pillar,
        subTab: route.subTab,
        dashTab: route.subTab,
        statusFilter,
        selectedPcId: selectedCenter?.pcId || null,
      },
      overrides
    );

  const switchDashboardRoute = (targetId, statusOverride) => {
    const nextRoute = resolveDashboardRoute(targetId);
    const nextStatus = statusOverride !== undefined ? statusOverride : statusFilter;
    if (
      nextRoute.pillar !== route.pillar ||
      nextRoute.subTab !== route.subTab ||
      nextStatus !== statusFilter
    ) {
      onNavigateSubView?.(
        buildDashSnapshot(),
        buildDashSnapshot({
          pillar: nextRoute.pillar,
          subTab: nextRoute.subTab,
          dashTab: nextRoute.subTab,
          statusFilter: nextStatus,
        })
      );
    }
    if (statusOverride !== undefined) setStatusFilter(statusOverride);
    setRoute(nextRoute);
  };

  const openDashboardRoute = (targetId, statusOverride) => {
    switchDashboardRoute(targetId, statusOverride);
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

  // Payment KPI from Daily Purchase report (धान सादा) in Crore
  const paymentKpi = useMemo(() => {
    const dp = effectiveKmsReports?.reports?.daily_purchase;
    const toNum = (v) => parseFloat(String(v ?? '').replace(/,/g, '').trim()) || 0;
    let payableCr = 0;
    let netPayableCr = 0;
    let paidCr = 0;
    let hasData = false;

    const ps = dp?.paymentSummary;
    if (ps && ((Number(ps.payableRs) || 0) > 0 || (Number(ps.paidRs) || 0) > 0)) {
      payableCr = Number(ps.payableCr ?? (Number(ps.payableRs) || 0) / 1e7) || 0;
      netPayableCr = Number(ps.netPayableCr ?? (Number(ps.netPayableRs) || 0) / 1e7) || 0;
      paidCr = Number(ps.paidCr ?? (Number(ps.paidRs) || 0) / 1e7) || 0;
      hasData = true;
    } else if (Array.isArray(dp?.rows) && dp.rows.length >= 3) {
      let pIdx = -1;
      let nIdx = -1;
      let paidIdx = -1;
      let hdrIdx = -1;
      for (let i = 0; i < Math.min(dp.rows.length, 8); i++) {
        const r = dp.rows[i];
        if (!Array.isArray(r)) continue;
        const pi = r.findIndex((c) => /खरीदी गई मात्रा के विरुद्ध.*देय राशि/i.test(String(c || '')));
        const ni = r.findIndex((c) => /ऋण वसूली के पश्चात.*देय राशि/i.test(String(c || '')));
        const pd = r.findIndex((c) => /भुगतान की गई राशि.*ऋण वसूली सहित/i.test(String(c || '')));
        if (pi !== -1 || pd !== -1) {
          pIdx = pi !== -1 ? pi : 6;
          nIdx = ni !== -1 ? ni : 7;
          paidIdx = pd !== -1 ? pd : 8;
          hdrIdx = i;
          break;
        }
      }
      if (hdrIdx !== -1) {
        for (let i = dp.rows.length - 1; i > hdrIdx; i--) {
          const r = dp.rows[i];
          if (!Array.isArray(r)) continue;
          const label = String(r[1] || r[0] || '').trim();
          if (/^(योग|कुल|कुल योग|total|grand total)$/i.test(label)) {
            const pRs = toNum(r[pIdx]);
            const nRs = toNum(r[nIdx]);
            const pdRs = toNum(r[paidIdx]);
            if (pRs > 0 || pdRs > 0) {
              payableCr = pRs / 1e7;
              netPayableCr = nRs / 1e7;
              paidCr = pdRs / 1e7;
              hasData = true;
            }
            break;
          }
        }
      }
    }

    const paidPct = payableCr > 0 ? (paidCr / payableCr) * 100 : 0;
    const pendingCr = Math.max(0, payableCr - paidCr);
    return { hasData, payableCr, netPayableCr, paidCr, paidPct, pendingCr };
  }, [effectiveKmsReports]);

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

  const exceptionCount = countExceptionItems(exceptions, analytics.portalDiscrepancies);
  const alertsCount = criticalAlerts.length + (analytics.portalDiscrepancies?.length || 0);
  const hasExpandableAlerts = criticalAlerts.length > 1;
  const pillarBadges = {
    exceptions: exceptionCount,
    operations: sortedCenters.length,
    history: allMeta.length > 0 ? `${allMeta.length} sync` : undefined,
  };

  return (
    <div className="module-page fade-in" id="module-dashboard">
      {/* 1. Compact Executive Command Header */}
      <DashboardCommandHeader
        latestSyncStr={latestSyncStr}
        settings={settings}
        setSettings={setSettings}
        seasonProgress={seasonProgress}
        pace={pace}
        districtProcMT={districtProcMT}
        targetMT={targetMT}
        formatMT={formatMT}
        alertsCount={alertsCount}
        alertsExpanded={hasExpandableAlerts ? alertsExpanded : route.pillar === 'exceptions'}
        alertsExpandable={hasExpandableAlerts}
        onToggleAlerts={
          hasExpandableAlerts
            ? () => setAlertsExpanded((v) => !v)
            : () => openDashboardRoute('exceptions')
        }
        allMeta={allMeta}
        showSyncDrawer={showSyncSources}
        onToggleSyncDrawer={() => setShowSyncSources((v) => !v)}
        onSyncNow={() => syncScraperOutputs({ force: true })}
        onNavigate={onNavigate}
        onOpenSmartPrint={() => setShowSmartPrint(true)}
        showTargetEditor={showSeasonControls}
        onToggleTargetEditor={() => setShowSeasonControls((v) => !v)}
        SyncedSourceCardComponent={SyncedSourceCard}
      />

      {/* 2. Slim Global Operational Filter Bar */}
      <DashboardFilterBar
        categoryFilter={categoryFilter}
        setCategoryFilter={setCategoryFilter}
        unit={unit}
        setUnit={(u) => setSettings({ unit: u })}
        tehsilFilter={tehsilFilter}
        setTehsilFilter={setTehsilFilter}
        availableTehsils={analytics.availableTehsils}
        showAsOnPicker={showAsOnPicker}
        asOnDate={asOnDate}
        setAsOnDate={setAsOnDate}
        todayYmd={todayYmd}
        isHistoricalView={isHistoricalView}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        hasActiveFilter={hasActiveFilter}
        onResetFilters={resetFilters}
      />

      {/* 3. Advisory Portal Category Notice + Expandable Alert Strip */}
      {analytics.portalDiscrepancies?.length > 0 && (
        <div className="no-pdf rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Portal Category Change Detected:</strong>{' '}
              {analytics.portalDiscrepancies.length} center(s) show changed or split Society/Godown
              classification on eUparjan (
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
                className="no-pdf shrink-0 inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-white border border-slate-200 shadow-xs text-xs font-bold text-slate-700 hover:text-[#2563EB] hover:bg-slate-50 transition-colors"
              >
                <span>{alertsExpanded ? 'Hide' : `+${criticalAlerts.length - 1} Alerts`}</span>
                {alertsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
          {hasExpandableAlerts && alertsExpanded && (
            <>
              {criticalAlerts.slice(1).map((a, i) => (
                <AlertBanner
                  key={i + 1}
                  level={a.level}
                  message={a.message}
                  messageHindi={a.messageHindi}
                />
              ))}
              <div className="no-pdf flex justify-end">
                <button
                  type="button"
                  onClick={() => openDashboardRoute('exceptions')}
                  className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 hover:underline"
                >
                  View all {alertsCount} alerts &amp; exceptions →
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* 4. Executive Pulse: 6 High-Signal KPI Cards (3x2 Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {(() => {
          const dpRows = kmsReports?.reports?.daily_purchase?.rows;
          const dpTotalRow = Array.isArray(dpRows)
            ? [...dpRows].reverse().find((r) => Array.isArray(r) && /योग|total/i.test(String(r[1] || '')))
            : null;
          const dpTodayMT = dpTotalRow ? (parseFloat(String(dpTotalRow[4] || '0').replace(/,/g, '')) || 0) / 10 : null;
          const todayDisplayMT = dpTodayMT !== null && dpTodayMT > 0 ? dpTodayMT : summary.todayPackMT;
          return (
            <KPICard
              accent="emerald"
              titleHindi="कुल उपार्जन व आज की गति"
              titleEnglish="Procured & Today's Qty"
              value={formatUnitQty(summary.procuredMT)}
              icon={ShoppingCart}
              trend={todayDisplayMT > 0 ? 'up' : 'neutral'}
              trendValue={`+${formatUnitQty(todayDisplayMT, 2)} today`}
              subValue={`${summary.activeProcuringCenters}/${summary.totalCenters} active (${summary.totalCenters > 0 ? ((summary.activeProcuringCenters / summary.totalCenters) * 100).toFixed(0) : 0}%) • ${summary.farmersBilled.toLocaleString('en-IN')} farmers${targetMT > 0 ? ` • ${((summary.procuredMT / targetMT) * 100).toFixed(1)}% target` : ''}`}
              subLabel={`Reg: ${analytics.registration.filtered.paddyReg.toLocaleString('en-IN')} paddy (${analytics.registration.filtered.salePct.toFixed(1)}% sold) • ${analytics.registration.filtered.areaHa.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Ha`}
              onClick={() => openDashboardRoute('matrix', statusFilter === 'active' ? 'all' : 'active')}
            />
          );
        })()}
        <KPICard
          accent="amber"
          titleHindi="परिवहन हेतु लंबित स्टॉक"
          titleEnglish="Pending for Transportation"
          value={formatUnitQty(summary.r2tMT)}
          icon={Truck}
          alert={summary.r2tMT >= 200 ? 'critical' : summary.r2tMT > 0 ? 'warning' : null}
          subValue={`${summary.r2tSharePct.toFixed(1)}% of packed awaiting lift`}
          subLabel={`Cleared/Lifted: ${formatUnitQty(summary.liftedMT, 2)} (${summary.overallTransportVsR2tPct.toFixed(1)}% of R2T)`}
          onClick={() => openDashboardRoute('matrix', statusFilter === 'r2t' ? 'all' : 'r2t')}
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
          onClick={() => openDashboardRoute('transport')}
        />
        <KPICard
          accent="navy"
          titleHindi="स्वीकृति पत्रक (AC Note %)"
          titleEnglish="AC Note vs Transport & Proc."
          value={summary.hasCenterTypeData ? formatPercent(summary.acVsTransportPct) : '—'}
          icon={FileCheck}
          trend={summary.acVsTransportPct >= 90 ? 'up' : 'neutral'}
          trendValue={summary.hasCenterTypeData ? `vs Proc: ${summary.acVsProcuredPct.toFixed(1)}%` : '—'}
          subValue={`AC Note: ${formatUnitQty(summary.acceptedMT, 2)} • Pending: ${formatUnitQty(Math.max(0, (Number(summary.tcHcMT) || 0) - (Number(summary.acceptedMT) || 0)), 2)}`}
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
          onClick={() => openDashboardRoute('matrix', statusFilter === 'unpacked' ? 'all' : 'unpacked')}
        />
        <KPICard
          accent="emerald"
          titleHindi="भुगतान स्थिति (करोड़ में)"
          titleEnglish="Payment Status (Paid vs Payable)"
          value={paymentKpi.hasData ? `₹${paymentKpi.paidCr.toFixed(2)} Cr` : '—'}
          icon={IndianRupee}
          trend={paymentKpi.hasData && paymentKpi.paidPct >= 50 ? 'up' : 'neutral'}
          trendValue={paymentKpi.hasData ? `${paymentKpi.paidPct.toFixed(1)}% paid` : undefined}
          subValue={
            paymentKpi.hasData
              ? `देय: ₹${paymentKpi.payableCr.toFixed(2)} Cr • AC Note: ₹${(((Number(summary.acceptedMT) || 0) * 24410) / 1e7).toFixed(2)} Cr`
              : 'Run KMS scraper to sync'
          }
          subLabel={
            paymentKpi.hasData
              ? `शुद्ध देय: ₹${paymentKpi.netPayableCr.toFixed(2)} Cr • शेष: ₹${paymentKpi.pendingCr.toFixed(2)} Cr`
              : 'Source: Daily Purchase (धान सादा)'
          }
          onClick={() => setShowPaymentDrilldown(true)}
        />
      </div>

      {/* 5. 5-Pillar Executive Workspace Tab Bar */}
      <div
        ref={tabsRef}
        className="no-pdf flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200/90 p-1.5 shadow-xs"
      >
        <div
          className="flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label="Dashboard pillars"
        >
          {DASHBOARD_PILLARS.map((pillar) => {
            const isSelected = route.pillar === pillar.id;
            const badge = pillarBadges[pillar.id];
            const isAlertBadge = pillar.id === 'exceptions' && exceptionCount > 0;
            return (
              <button
                key={pillar.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => switchDashboardRoute(pillar.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-200 ${
                  isSelected
                    ? 'bg-navy-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span>{pillar.label}</span>
                {badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : isAlertBadge
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 pr-2 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => onNavigate?.('slot')}
            className="text-[#2563EB] hover:underline"
          >
            Slot Reports →
          </button>
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={() => onNavigate?.('procurement')}
            className="text-[#15803D] hover:underline"
          >
            Procurement →
          </button>
        </div>
      </div>

      {/* 6. All 5 Pillar Views */}
      <DashboardOverviewTab
        isActive={route.pillar === 'overview'}
        analytics={analytics}
        categoryBreakdown={categoryBreakdown}
        gunnyAnalytics={gunnyAnalytics}
        formatUnitQty={formatUnitQty}
        formatMT={formatMT}
        settings={settings}
        seasonProgress={seasonProgress}
        pace={pace}
        districtProcMT={districtProcMT}
        targetMT={targetMT}
        onNavigate={onNavigate}
        onSelectRegistrationTab={() => openDashboardRoute('registration')}
      />

      <DashboardExceptionsTab
        isActive={route.pillar === 'exceptions'}
        exceptions={exceptions}
        portalDiscrepancies={analytics.portalDiscrepancies}
        centerMomentum={centerMomentum}
        formatUnitQty={formatUnitQty}
        onOpenCenterDetail={openCenterDetail}
        onNavigate={onNavigate}
        onOpenMomentumTab={() => openDashboardRoute('forecast')}
      />

      <DashboardOperationsTab
        isActive={route.pillar === 'operations'}
        subTab={route.subTab}
        onSelectSubTab={(sub) => switchDashboardRoute(sub)}
        sortedCenters={sortedCenters}
        allCentersCount={analytics.allCentersCount}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        sortBy={sortBy}
        toggleSort={toggleSort}
        matrixRef={matrixRef}
        summary={summary}
        transportRows={analytics.centers}
        transportSort={transportSort}
        setTransportSort={setTransportSort}
        unitLabel={unitLabel}
        mult={mult}
        formatUnitQty={formatUnitQty}
        onOpenCenterDetail={openCenterDetail}
        gunnyAnalytics={gunnyAnalytics}
      />

      <DashboardAnalyticsTab
        isActive={route.pillar === 'analytics'}
        subTab={route.subTab}
        onSelectSubTab={(sub) => switchDashboardRoute(sub)}
        summary={summary}
        topAvgSlotCenters={topAvgSlotCenters}
        dailyDemandTrend={dailyDemandTrend}
        centerVarianceChart={centerVarianceChart}
        slotReconMetrics={slotReconMetrics}
        avgSlotRef={avgSlotRef}
        chartsRef={chartsRef}
        preArrivalForecast={preArrivalForecast}
        centerMomentum={centerMomentum}
        forecastCalibration={forecastCalibration}
        prevSnapshotDate={prevSnapshotDate}
        asOnDate={asOnDate}
        handleSaveCalibration={handleSaveCalibration}
        calibrationSavedMsg={calibrationSavedMsg}
        unitLabel={unitLabel}
        mult={mult}
        formatUnitQty={formatUnitQty}
        onOpenCenterDetail={openCenterDetail}
      />

      <DashboardHistoryTab
        isActive={route.pillar === 'history'}
        subTab={route.subTab}
        onSelectSubTab={(sub) => switchDashboardRoute(sub)}
        yoyRef={yoyRef}
        districtYoy={districtYoy}
        yoyIntegrity={yoyIntegrity}
        historicalMeta={historicalMeta}
        hasActiveFilter={hasActiveFilter}
        summary={summary}
        yoyRows={sortedCenters}
        sortBy={sortBy}
        toggleSort={toggleSort}
        unitLabel={unitLabel}
        mult={mult}
        formatUnitQty={formatUnitQty}
        analytics={analytics}
        allMeta={allMeta}
        onSyncNow={() => syncScraperOutputs({ force: true })}
        onOpenCenterDetail={openCenterDetail}
        SyncedSourceCardComponent={SyncedSourceCard}
      />

      {showPaymentDrilldown && (
        <PaymentDrilldownModal
          open={showPaymentDrilldown}
          onClose={() => setShowPaymentDrilldown(false)}
          dailyPurchaseReport={effectiveKmsReports?.reports?.daily_purchase}
          paymentKpi={paymentKpi}
          centers={analytics.centers}
          onOpenLevelReport={() => onNavigate?.('mappingreport')}
        />
      )}
      {showSmartPrint && (
        <SmartPrintModal
          isOpen={showSmartPrint}
          onClose={() => setShowSmartPrint(false)}
          initialFilters={{
            categoryFilter,
            tehsilFilter,
            statusFilter,
            unit,
            asOnDate,
            searchQuery,
          }}
          sourceData={{
            procData,
            pndData,
            slotData,
            wheatData,
            wheatFilename,
            acData,
            kmsReports,
            gunnySheetData,
            centerRegistry,
            prevSnapshotProcData,
            prevSnapshotDate,
          }}
          settings={settings}
          todayYmd={todayYmd}
          showAsOnPicker={showAsOnPicker}
          availableTehsils={analytics.availableTehsils}
          priorCalibration={priorCalibration}
          paymentKpi={paymentKpi}
          allMeta={allMeta}
        />
      )}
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
