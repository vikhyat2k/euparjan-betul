import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  GripVertical,
  History,
  LayoutTemplate,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useHistoricalSnapshot } from '../../../hooks/useHistoricalSnapshot.js';
import { normalizeCategoryDateYmd } from '../../../utils/centerCategoryRegistry.js';
import { computeGunnyAnalytics } from '../../../utils/gunnySheet.js';
import { formatMT, parseNumber, quintalToMT } from '../../../utils/unitUtils.js';
import { getSeasonProgress, isWorkingDay } from '../../../utils/dateUtils.js';
import { calculateSlotReconciliation } from '../../../utils/slotAnalyticalUtils.js';
import { computeDashboardAnalytics } from '../../../utils/dashboardAnalytics.js';
import {
  computeCenterMomentum,
  computeForecastCalibration,
  computePreArrivalForecast,
} from '../../../utils/productivityAnalytics.js';
import {
  STATUS_FILTER_OPTIONS,
  getStatusFilterLabel,
} from '../../../utils/dashboardRouting.js';
import { exportToPDF } from '../../../utils/exportUtils.js';
import {
  DEFAULT_PRINT_SETTINGS,
  MARGIN_PRESETS_MM,
  SMART_PRINT_CATEGORIES,
  SMART_PRINT_ITEMS,
  SMART_PRINT_TEMPLATES,
  applyTemplate,
  deleteCustomTemplate,
  estimateSmartPrintPages,
  filterVisiblePrintItems,
  getItemById,
  getItemsByCategory,
  loadSavedTemplates,
  reorderSelectedItems,
  saveCustomTemplate,
  toggleCategorySelection,
} from '../../../utils/smartPrintRegistry.js';
import { SmartPrintPreview } from './SmartPrintPreview.jsx';

const PRINT_STYLE_ID = 'smart-print-page-style';

const CATEGORY_OPTIONS = [
  { id: 'all', label: 'All Types' },
  { id: 'society', label: 'Society' },
  { id: 'godown', label: 'Godown' },
];

const FUNNEL_SCOPE_OPTIONS = [
  { id: 'all', label: 'All District' },
  { id: 'society', label: 'Society' },
  { id: 'godown', label: 'Godown' },
  { id: 'split', label: 'Split View' },
];

const MARGIN_OPTIONS = [
  { id: 'narrow', label: 'Narrow (6mm)' },
  { id: 'normal', label: 'Normal (10mm)' },
  { id: 'wide', label: 'Wide (16mm)' },
];

const TOGGLE_FIELDS = [
  { key: 'includeHeader', label: 'Official Report Header' },
  { key: 'includeCharts', label: 'Include Charts' },
  { key: 'includeTables', label: 'Include Data Tables' },
  { key: 'includeNotes', label: 'Explanatory Notes Box' },
  { key: 'includeTimestamps', label: 'Generation Date & Time' },
  { key: 'includePageNumbers', label: 'Page Numbers / Footer' },
];

function buildInitialFilters(initialFilters, appSettings, resolvedTodayYmd) {
  const src = initialFilters && typeof initialFilters === 'object' ? initialFilters : {};
  return {
    categoryFilter: src.categoryFilter || 'all',
    tehsilFilter: src.tehsilFilter || 'all',
    statusFilter: src.statusFilter || 'all',
    unit: src.unit === 'Qtl' ? 'Qtl' : src.unit === 'MT' ? 'MT' : appSettings?.unit === 'Qtl' ? 'Qtl' : 'MT',
    asOnDate: src.asOnDate || resolvedTodayYmd,
    searchQuery: src.searchQuery || '',
  };
}

function buildSafePdfFilename(reportTitle) {
  const slug = String(reportTitle || 'Euparjan_Smart_Print')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return slug || 'Euparjan_Report';
}

function resolveFunnelScope(value, fallback = DEFAULT_PRINT_SETTINGS.funnelScope) {
  return value === 'all' || value === 'society' || value === 'godown' || value === 'split'
    ? value
    : fallback;
}

function waitForPaintTick() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 60);
        });
      });
    } else {
      setTimeout(resolve, 60);
    }
  });
}

function formatGeneratedTimestamp() {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function buildFiltersSummary(localFilters, funnelScope) {
  const catLabel =
    localFilters.categoryFilter === 'society'
      ? 'Society'
      : localFilters.categoryFilter === 'godown'
        ? 'Godown'
        : 'All Types';
  const tehsilLabel = localFilters.tehsilFilter === 'all' ? 'All Tehsils' : localFilters.tehsilFilter;
  const statusLabel = getStatusFilterLabel(localFilters.statusFilter) || 'All Centers';
  const funnelObj = FUNNEL_SCOPE_OPTIONS.find((f) => f.id === funnelScope);

  const parts = [
    `Category: ${catLabel}`,
    `Tehsil: ${tehsilLabel}`,
    `Status: ${statusLabel}`,
    `Unit: ${localFilters.unit}`,
    funnelObj ? `Funnel: ${funnelObj.label}` : '',
    localFilters.searchQuery.trim() ? `Search: "${localFilters.searchQuery.trim()}"` : '',
  ].filter(Boolean);

  return parts.join(' • ');
}

function SmartPrintModalInner({
  onClose,
  initialFilters = {},
  sourceData = {},
  settings: appSettings = {},
  todayYmd = '',
  showAsOnPicker = false,
  availableTehsils = [],
  priorCalibration = {},
  paymentKpi = null,
  allMeta = [],
}) {
  const resolvedTodayYmd = useMemo(
    () => todayYmd || normalizeCategoryDateYmd(new Date()),
    [todayYmd]
  );

  const initialPreset = useMemo(() => {
    const preset = applyTemplate('executive_summary', DEFAULT_PRINT_SETTINGS);
    const hasExplicitScope =
      initialFilters?.funnelScope === 'all' ||
      initialFilters?.funnelScope === 'society' ||
      initialFilters?.funnelScope === 'godown' ||
      initialFilters?.funnelScope === 'split';
    return {
      ...preset,
      settings: {
        ...preset.settings,
        funnelScope: hasExplicitScope ? initialFilters.funnelScope : preset.settings.funnelScope,
      },
    };
  }, [initialFilters?.funnelScope]);

  const [activeTemplateId, setActiveTemplateId] = useState('executive_summary');
  const [selectedIds, setSelectedIds] = useState(() => initialPreset.selectedIds);
  const [order, setOrder] = useState(() => initialPreset.order);
  const [printSettings, setPrintSettings] = useState(() => initialPreset.settings);
  const [localFilters, setLocalFilters] = useState(() =>
    buildInitialFilters(initialFilters, appSettings, resolvedTodayYmd)
  );
  const [savedTemplates, setSavedTemplates] = useState(() => loadSavedTemplates());
  const [saveTplName, setSaveTplName] = useState('');
  const [templateFeedback, setTemplateFeedback] = useState('');
  const [expandedCategories, setExpandedCategories] = useState({
    kpis: true,
    overview: true,
    exceptions: false,
    operations: false,
    analytics: false,
    reference: false,
  });
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const [mobileTab, setMobileTab] = useState('configure');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [portalEl, setPortalEl] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const previewDocRef = useRef(null);
  const portalNodeRef = useRef(null);
  const afterPrintHandlerRef = useRef(null);
  const templateTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  const generatedAtStr = useMemo(() => formatGeneratedTimestamp(), []);

  // Safe extraction of source datasets
  const procData = sourceData?.procData;
  const pndData = sourceData?.pndData;
  const slotData = sourceData?.slotData;
  const wheatData = sourceData?.wheatData;
  const wheatFilename = sourceData?.wheatFilename;
  const acData = sourceData?.acData;
  const kmsReports = sourceData?.kmsReports;
  const gunnySheetData = sourceData?.gunnySheetData;
  const centerRegistry = sourceData?.centerRegistry;
  const prevSnapshotProcData = sourceData?.prevSnapshotProcData;
  const prevSnapshotDate = sourceData?.prevSnapshotDate || '';

  // Historical snapshot lookup driven strictly by modal's local asOnDate
  const snapshotResult = useHistoricalSnapshot(localFilters.asOnDate);
  const snapshotDates = Array.isArray(snapshotResult?.availableDates)
    ? snapshotResult.availableDates
    : [];
  const isHistoricalView = Boolean(snapshotResult?.isHistoricalView);
  const snapshotProcData = snapshotResult?.snapshotProcData || null;
  const snapshotKmsReports = snapshotResult?.snapshotKmsReports || null;
  const snapshotLoading = Boolean(snapshotResult?.loading);
  const canShowAsOnPicker = Boolean(showAsOnPicker || snapshotDates.length > 0);

  const effectiveProcData =
    isHistoricalView && snapshotProcData ? snapshotProcData : procData;
  const effectiveKmsReports =
    isHistoricalView && snapshotKmsReports ? snapshotKmsReports : kmsReports;

  // Derived unit formatting & dates
  const seasonProgress = useMemo(
    () => getSeasonProgress(appSettings?.seasonStart, appSettings?.seasonEnd),
    [appSettings?.seasonStart, appSettings?.seasonEnd]
  );
  const targetMT = parseNumber(appSettings?.districtTargetMT);
  const unit = localFilters.unit === 'Qtl' ? 'Qtl' : 'MT';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const mult = unit === 'MT' ? 1 : 10;

  const formatUnitQty = useCallback(
    (mt, decimals = 2) =>
      `${((Number(mt) || 0) * mult).toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })} ${unitLabel}`,
    [mult, unitLabel]
  );

  const reportDate = useMemo(() => {
    const m = String(localFilters.asOnDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    }
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, [localFilters.asOnDate]);

  // ── Core analytics recomputed strictly with localFilters (identical to SummaryDashboard) ──
  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        procData: effectiveProcData,
        slotData,
        kmsReports: effectiveKmsReports,
        acData,
        filters: {
          tehsil: localFilters.tehsilFilter,
          category: localFilters.categoryFilter,
          status: localFilters.statusFilter,
          search: localFilters.searchQuery,
        },
        referenceDate: reportDate,
        unit,
        centerRegistry,
      }),
    [
      effectiveProcData,
      slotData,
      effectiveKmsReports,
      acData,
      localFilters.tehsilFilter,
      localFilters.categoryFilter,
      localFilters.statusFilter,
      localFilters.searchQuery,
      reportDate,
      unit,
      centerRegistry,
    ]
  );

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
      asOnDate: localFilters.asOnDate,
    });
  }, [gunnySheetData, analytics.centers, seasonProgress, centerRegistry, localFilters.asOnDate]);

  const forecastCalibration = useMemo(
    () =>
      computeForecastCalibration({
        centers: analytics.centers,
        previousProcData: prevSnapshotProcData || [],
        prevSnapshotDateYmd: prevSnapshotDate,
        referenceDate: reportDate,
        priorWeights: priorCalibration || {},
      }),
    [analytics.centers, prevSnapshotProcData, prevSnapshotDate, reportDate, priorCalibration]
  );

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

  // District-wide unfiltered procurement pace using effective (snapshot-aware) procurement rows
  const districtProcMT = useMemo(() => {
    if (!Array.isArray(effectiveProcData) || effectiveProcData.length === 0) {
      return analytics.summary.procuredMT;
    }
    let qtl = 0;
    effectiveProcData.forEach((row) => {
      if (!row) return;
      qtl += Array.isArray(row)
        ? parseNumber(row[2] || row[18] || 0) || 0
        : parseNumber(row.total_quantity_qtl || row.total_quantity || 0) || 0;
    });
    return quintalToMT(qtl) || 0;
  }, [effectiveProcData, analytics.summary.procuredMT]);

  const pace = useMemo(() => {
    if (!seasonProgress || (!effectiveProcData?.length && !analytics.summary.procuredMT)) {
      return null;
    }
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
  }, [effectiveProcData, districtProcMT, analytics.summary.procuredMT, seasonProgress, targetMT]);

  // Optional PND Slot Reconciliation (matches SummaryDashboard.jsx:382-412)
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
    let storedUnit = 'Qtl';
    try {
      if (typeof localStorage !== 'undefined') {
        storedUnit = localStorage.getItem('slot_wheat_unit') || 'Qtl';
      }
    } catch {
      storedUnit = 'Qtl';
    }
    const wheatUnit = isQtlSource ? 'Qtl' : storedUnit;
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
      cutoffDateStr: cutoff.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
    };
  }, [slotData, pndData, wheatData, wheatFilename, reportDate, unit]);

  // Critical alerts (matches SummaryDashboard.jsx:415-440)
  const criticalAlerts = useMemo(() => {
    const alerts = [];
    const { summary } = analytics;
    if (summary.r2tMT >= 200) {
      alerts.push({
        level: 'critical',
        messageHindi: `परिवहन बैकलॉग अलर्ट: ${summary.r2tMT.toFixed(1)} MT (${summary.r2tSharePct.toFixed(0)}% पैक्ड स्टॉक) उठाव हेतु लंबित`,
        message: `Top R2T queue concentrated at ${analytics.exceptions.r2tBacklogCenters
          .slice(0, 3)
          .map((c) => `${c.pcId} (${c.shortName})`)
          .join(', ')}. Dispatch trucks immediately.`,
      });
    }
    if (analytics.exceptions.zeroProcCenters.length > 0) {
      alerts.push({
        level: 'warning',
        messageHindi: `केंद्र सक्रियता अलर्ट: ${analytics.exceptions.zeroProcCenters.length} केंद्रों में आज तक के स्लॉट बुक हैं पर खरीदी 0.00 MT`,
        message: `Centers ${analytics.exceptions.zeroProcCenters
          .map((c) => `${c.pcId} (${c.shortName})`)
          .join(', ')} have due farmer slots with zero recorded procurement.`,
      });
    }
    if (pace && !pace.edgeCase && !pace.noTarget && !pace.onTrack) {
      alerts.push({
        level: 'warning',
        messageHindi: `सीजन गति अलर्ट: वर्तमान गति ${pace.currentPace.toFixed(1)} MT/दिन — लक्ष्य हेतु ${pace.requiredPace.toFixed(1)} MT/दिन आवश्यक`,
        message: `Target completion requires faster daily arrival conversion (${(
          (districtProcMT / targetMT) *
          100
        ).toFixed(2)}% achieved in ${seasonProgress.elapsed} days).`,
      });
    }
    return alerts;
  }, [analytics, pace, districtProcMT, targetMT, seasonProgress]);

  // Default dashboard sort: r2tMT desc
  const sortedCenters = useMemo(() => {
    const list = [...analytics.centers];
    list.sort((a, b) => (b.r2tMT ?? -1) - (a.r2tMT ?? -1));
    return list;
  }, [analytics.centers]);

  const hasActiveFilter =
    localFilters.tehsilFilter !== 'all' ||
    localFilters.categoryFilter !== 'all' ||
    localFilters.statusFilter !== 'all' ||
    localFilters.searchQuery.trim() !== '' ||
    localFilters.asOnDate !== resolvedTodayYmd;

  const tehsilOptions = useMemo(() => {
    if (Array.isArray(availableTehsils) && availableTehsils.length > 0) {
      return availableTehsils;
    }
    const set = new Set();
    analytics.centers.forEach((c) => {
      if (c?.tehsil) set.add(c.tehsil);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [availableTehsils, analytics.centers]);

  const previewData = useMemo(
    () => ({
      analytics,
      gunnyAnalytics,
      forecastCalibration,
      preArrivalForecast,
      centerMomentum,
      districtProcMT,
      pace,
      paymentKpi,
      seasonProgress,
      targetMT,
      slotReconMetrics,
      criticalAlerts,
      sortedCenters,
      transportRows: sortedCenters,
      hasActiveFilter,
      asOnDate: localFilters.asOnDate,
      prevSnapshotDate,
      allMetaCount: Array.isArray(allMeta) ? allMeta.length : 0,
    }),
    [
      analytics,
      gunnyAnalytics,
      forecastCalibration,
      preArrivalForecast,
      centerMomentum,
      districtProcMT,
      pace,
      paymentKpi,
      seasonProgress,
      targetMT,
      slotReconMetrics,
      criticalAlerts,
      sortedCenters,
      hasActiveFilter,
      localFilters.asOnDate,
      prevSnapshotDate,
      allMeta,
    ]
  );

  // Ordered visible items & estimated pages
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleItems = useMemo(
    () => filterVisiblePrintItems(order, printSettings),
    [order, printSettings]
  );
  const estPages = useMemo(() => {
    const queueCount = Math.max(
      analytics.exceptions?.zeroProcCenters?.length || 0,
      analytics.exceptions?.r2tBacklogCenters?.length || 0,
      analytics.exceptions?.unpackedCenters?.length || 0
    );
    return estimateSmartPrintPages(order, printSettings, {
      centerCount: sortedCenters.length,
      transportCount: sortedCenters.filter(
        (c) => (c?.procuredMT || 0) > 0 || (c?.totalR2tMT || 0) > 0 || (c?.tcHcMT || 0) > 0
      ).length,
      queueCount,
    });
  }, [order, printSettings, sortedCenters, analytics.exceptions]);

  const filtersSummary = useMemo(
    () => buildFiltersSummary(localFilters, printSettings.funnelScope),
    [localFilters, printSettings.funnelScope]
  );

  const marginMm =
    MARGIN_PRESETS_MM[printSettings.margin in MARGIN_PRESETS_MM ? printSettings.margin : 'normal'];

  // Auto-scale the A4 preview sheet to fit the available viewport width with zero horizontal scroll
  const previewPaneRef = useRef(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [previewHeightPx, setPreviewHeightPx] = useState(null);
  const targetSheetWidthPx = printSettings.orientation === 'portrait' ? 794 : 1123;

  useEffect(() => {
    const pane = previewPaneRef.current;
    if (!pane) return;
    const recompute = () => {
      const style = window.getComputedStyle(pane);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const availW = Math.max(240, pane.clientWidth - padX - 8);
      const nextScale = Math.min(1, availW / targetSheetWidthPx);
      setPreviewScale(Number(nextScale.toFixed(3)));
      if (previewDocRef.current) {
        setPreviewHeightPx(Math.ceil(previewDocRef.current.scrollHeight * nextScale));
      }
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(pane);
    if (previewDocRef.current) ro.observe(previewDocRef.current);
    return () => ro.disconnect();
  }, [targetSheetWidthPx, visibleItems.length, printSettings.density, printSettings.margin, mobileTab]);

  // ── Print cleanup helpers ──
  const cleanupPrintArtifacts = useCallback(() => {
    if (typeof document !== 'undefined') {
      document.body.classList.remove('smart-print-active');
      const existingStyle = document.getElementById(PRINT_STYLE_ID);
      if (existingStyle) existingStyle.remove();
      if (portalNodeRef.current && portalNodeRef.current.parentNode) {
        portalNodeRef.current.parentNode.removeChild(portalNodeRef.current);
      }
    }
    if (typeof window !== 'undefined' && afterPrintHandlerRef.current) {
      window.removeEventListener('afterprint', afterPrintHandlerRef.current);
      afterPrintHandlerRef.current = null;
    }
    portalNodeRef.current = null;
    if (isMountedRef.current) {
      setPortalEl(null);
      setIsPrinting(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (templateTimerRef.current) {
        clearTimeout(templateTimerRef.current);
        templateTimerRef.current = null;
      }
      cleanupPrintArtifacts();
    };
  }, [cleanupPrintArtifacts]);

  // Close modal on Escape key
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const showTemplateMessage = useCallback((msg) => {
    if (templateTimerRef.current) {
      clearTimeout(templateTimerRef.current);
    }
    setTemplateFeedback(msg);
    templateTimerRef.current = setTimeout(() => {
      templateTimerRef.current = null;
      if (isMountedRef.current) setTemplateFeedback('');
    }, 2400);
  }, []);

  // ── Template actions ──
  const handleApplyPredefinedTemplate = (templateId) => {
    const applied = applyTemplate(templateId, printSettings);
    setActiveTemplateId(templateId);
    setSelectedIds(applied.selectedIds);
    setOrder(applied.order);
    setPrintSettings(applied.settings);
    setErrorMsg('');
  };

  const handleLoadSavedTemplate = (tpl) => {
    const applied = applyTemplate(tpl, printSettings);
    setActiveTemplateId(tpl.id);
    setSelectedIds(applied.selectedIds);
    setOrder(applied.order);
    setPrintSettings(applied.settings);
    showTemplateMessage(`Loaded "${tpl.name}"`);
  };

  const handleSaveCustomTemplate = () => {
    const trimmed = saveTplName.trim();
    if (!trimmed) {
      showTemplateMessage('Enter a template name first');
      return;
    }
    const nextList = saveCustomTemplate(savedTemplates, {
      name: trimmed,
      selectedIds,
      order,
      settings: printSettings,
    });
    setSavedTemplates(nextList);
    setSaveTplName('');
    showTemplateMessage(`Saved "${trimmed}"`);
  };

  const handleDeleteSavedTemplate = (id, name) => {
    const nextList = deleteCustomTemplate(savedTemplates, id);
    setSavedTemplates(nextList);
    if (activeTemplateId === id) setActiveTemplateId('custom');
    showTemplateMessage(`Deleted "${name}"`);
  };

  // ── Selection & ordering actions ──
  const handleToggleItem = (itemId) => {
    setActiveTemplateId('custom');
    if (selectedSet.has(itemId)) {
      setSelectedIds((prev) => prev.filter((id) => id !== itemId));
      setOrder((prev) => prev.filter((id) => id !== itemId));
    } else {
      setSelectedIds((prev) => (prev.includes(itemId) ? prev : [...prev, itemId]));
      setOrder((prev) => (prev.includes(itemId) ? prev : [...prev, itemId]));
    }
  };

  const handleSelectAll = () => {
    const allIds = SMART_PRINT_ITEMS.map((i) => i.id);
    setActiveTemplateId('complete_dashboard');
    setSelectedIds(allIds);
    setOrder(allIds);
  };

  const handleDeselectAll = () => {
    setActiveTemplateId('custom');
    setSelectedIds([]);
    setOrder([]);
  };

  const handleToggleCategory = (categoryId, shouldSelect) => {
    setActiveTemplateId('custom');
    const next = toggleCategorySelection(selectedIds, order, categoryId, shouldSelect);
    setSelectedIds(next.selectedIds);
    setOrder(next.order);
  };

  const handleRemoveOrderItem = (itemId) => {
    setActiveTemplateId('custom');
    setSelectedIds((prev) => prev.filter((id) => id !== itemId));
    setOrder((prev) => prev.filter((id) => id !== itemId));
  };

  const handleMoveOrderItem = (fromIndex, toIndex) => {
    setActiveTemplateId('custom');
    setOrder((prev) => reorderSelectedItems(prev, fromIndex, toIndex));
  };

  // Native HTML5 Drag-and-Drop handlers
  const handleDragStart = (e, idx) => {
    setDragIndex(idx);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', String(idx));
      } catch {
        // Ignore browsers blocking setData
      }
    }
  };

  const handleDragOver = (e, idx) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== idx) setDragOverIndex(idx);
  };

  const handleDrop = (e, toIdx) => {
    e.preventDefault();
    let fromIdx = dragIndex;
    if (fromIdx === null && e.dataTransfer) {
      const parsed = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (Number.isInteger(parsed)) fromIdx = parsed;
    }
    if (fromIdx !== null && fromIdx !== toIdx) {
      handleMoveOrderItem(fromIdx, toIdx);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleResetFilters = () => {
    setLocalFilters(buildInitialFilters(initialFilters, appSettings, resolvedTodayYmd));
    setPrintSettings((prev) => ({
      ...prev,
      funnelScope: resolveFunnelScope(initialFilters?.funnelScope, initialPreset.settings.funnelScope),
    }));
  };

  const updateSetting = (key, value) => {
    setPrintSettings((prev) => ({ ...prev, [key]: value }));
  };

  // ── Native Browser Print via body portal + injected @page CSS ──
  const handlePrint = async () => {
    if (snapshotLoading || isPrinting || isExportingPdf || visibleItems.length === 0) return;
    setErrorMsg('');
    cleanupPrintArtifacts();
    setIsPrinting(true);

    try {
      const node = document.createElement('div');
      node.className = 'smart-print-portal';
      node.style.position = 'fixed';
      node.style.left = '-99999px';
      node.style.top = '0';
      node.style.width = printSettings.orientation === 'portrait' ? '794px' : '1123px';
      node.style.pointerEvents = 'none';
      document.body.appendChild(node);
      portalNodeRef.current = node;

      const existingStyle = document.getElementById(PRINT_STYLE_ID);
      if (existingStyle) existingStyle.remove();
      const styleEl = document.createElement('style');
      styleEl.id = PRINT_STYLE_ID;
      const pageFooterCss = printSettings.includePageNumbers
        ? '@bottom-left { content: "Euparjan Betul KMS 2026-27"; font-size: 9px; color: #334155; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #334155; }'
        : '';
      styleEl.textContent = `@page { size: A4 ${printSettings.orientation}; margin: ${marginMm}mm; ${pageFooterCss} }`;
      document.head.appendChild(styleEl);

      document.body.classList.add('smart-print-active');
      setPortalEl(node);

      const onAfterPrint = () => cleanupPrintArtifacts();
      afterPrintHandlerRef.current = onAfterPrint;
      window.addEventListener('afterprint', onAfterPrint, { once: true });

      await waitForPaintTick();
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready.catch(() => {});
      }
      if (!isMountedRef.current) return;
      window.print();
    } catch (err) {
      cleanupPrintArtifacts();
      setErrorMsg(err?.message || 'Unable to launch browser print dialog.');
    }
  };

  // ── PDF Download via html2canvas + jsPDF ──
  const handleDownloadPdf = async () => {
    if (snapshotLoading || isExportingPdf || isPrinting || visibleItems.length === 0) return;
    setErrorMsg('');
    setIsExportingPdf(true);

    try {
      if (mobileTab !== 'preview') {
        setMobileTab('preview');
      }
      await waitForPaintTick();
      if (!isMountedRef.current) return;

      if (!previewDocRef.current) {
        throw new Error('Preview document is not ready yet. Please try again.');
      }

      const safeFileName = buildSafePdfFilename(printSettings.reportTitle);
      const ok = await exportToPDF(previewDocRef.current, safeFileName, '', {
        orientation: printSettings.orientation,
        marginMm,
        captureWidth: printSettings.orientation === 'portrait' ? 900 : 1280,
        skipDefaultHeader: true,
        showFooter: true,
        showPageNumbers: printSettings.includePageNumbers,
        hideTimestamp: !printSettings.includeTimestamps,
        footerLabel: 'Euparjan Betul KMS 2026-27',
      });
      if (!ok) {
        throw new Error('PDF export failed. Please try again.');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'PDF export failed. Please try again.');
    } finally {
      if (isMountedRef.current) setIsExportingPdf(false);
    }
  };

  const actionsDisabled =
    snapshotLoading || isExportingPdf || isPrinting || visibleItems.length === 0;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-label="Smart Print Report Builder"
      >
        {/* Top Action Bar */}
        <div className="shrink-0 bg-navy-900 text-white border-b border-white/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4 text-amber-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight truncate">
                Smart Print Report Builder
              </div>
              <div className="text-[11px] text-navy-200 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span>
                  {selectedIds.length} / {SMART_PRINT_ITEMS.length} selected
                </span>
                <span>•</span>
                <span>{visibleItems.length} visible</span>
                <span>•</span>
                <span className="font-semibold text-white">
                  Est. {estPages} A4 {printSettings.orientation} page{estPages === 1 ? '' : 's'}
                </span>
                {snapshotLoading && (
                  <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    Loading snapshot...
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile Configure / Preview tabs */}
            <div className="flex lg:hidden rounded-lg bg-white/10 p-0.5 border border-white/15">
              <button
                type="button"
                onClick={() => setMobileTab('configure')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  mobileTab === 'configure'
                    ? 'bg-white text-navy-900'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                Configure
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  mobileTab === 'preview'
                    ? 'bg-white text-navy-900'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                Preview
              </button>
            </div>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={actionsDisabled}
              title="Quick image-based PDF download (uses canvas snapshot)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors shadow-xs"
            >
              {isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isExportingPdf ? 'Exporting...' : 'Quick PDF (Image)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={actionsDisabled}
              title="Recommended: Select 'Save as PDF' in the print dialog for crisp vector Hindi/English text"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors shadow-xs"
            >
              {isPrinting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isPrinting ? 'Preparing...' : 'Print / Save Vector PDF'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Smart Print Builder"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Status / Error Banner */}
        {(errorMsg || isHistoricalView) && (
          <div className="shrink-0 flex flex-col">
            {isHistoricalView && (
              <div className="bg-amber-50 border-b border-amber-300 px-4 py-1.5 text-[11px] font-semibold text-amber-950 flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                <span>
                  Snapshot Procurement/KMS as of {localFilters.asOnDate} | Slots/AC/Gunny: Live
                </span>
              </div>
            )}
            {errorMsg && (
              <div className="bg-rose-50 border-b border-rose-300 px-4 py-1.5 text-[11px] font-semibold text-rose-900 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                  {errorMsg}
                </span>
                <button
                  type="button"
                  onClick={() => setErrorMsg('')}
                  className="text-rose-700 hover:text-rose-950 font-bold"
                  aria-label="Dismiss error"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Split Workspace: Config 360px | Live Preview flex-1 */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Configuration Panel */}
          <aside
            className={`${
              mobileTab === 'configure' ? 'flex' : 'hidden'
            } lg:flex flex-col w-full lg:w-[360px] shrink-0 bg-white border-r border-slate-300 overflow-y-auto scrollbar-thin`}
          >
            <div className="p-3.5 space-y-4">
              {/* 1. Templates Panel */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <LayoutTemplate className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                    Templates
                  </h2>
                  {templateFeedback && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      {templateFeedback}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {SMART_PRINT_TEMPLATES.map((tpl) => {
                    const isActive = activeTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyPredefinedTemplate(tpl.id)}
                        className={`text-left rounded-lg border px-2.5 py-2 transition-colors ${
                          isActive
                            ? 'border-blue-600 bg-blue-50/80 ring-1 ring-blue-500/40'
                            : 'border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">{tpl.name}</span>
                          <span className="text-[10px] font-semibold text-slate-500 tabular-nums shrink-0">
                            {tpl.itemIds.length} items
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-600 leading-snug mt-0.5">
                          {tpl.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Save / Load / Delete Custom Templates */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    Saved Custom Templates
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={saveTplName}
                      onChange={(e) => setSaveTplName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveCustomTemplate();
                        }
                      }}
                      placeholder="Template name..."
                      aria-label="Custom template name"
                      className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCustomTemplate}
                      className="inline-flex items-center gap-1 rounded-md bg-navy-900 hover:bg-navy-800 px-2.5 py-1 text-[11px] font-bold text-white shrink-0 transition-colors"
                    >
                      <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                      Save Current
                    </button>
                  </div>

                  {savedTemplates.length === 0 ? (
                    <p className="text-[10px] text-slate-500">
                      No saved templates yet. Customize sections and save them here.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-32 overflow-y-auto scrollbar-thin">
                      {savedTemplates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-1 bg-white ${
                            activeTemplateId === tpl.id ? 'border-blue-500' : 'border-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-800 truncate">
                              {tpl.name}
                            </div>
                            <div className="text-[9.5px] text-slate-500 tabular-nums">
                              {tpl.order.length} items • {tpl.settings.orientation}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleLoadSavedTemplate(tpl)}
                              className="rounded border border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 hover:bg-blue-100"
                            >
                              Load
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedTemplate(tpl.id, tpl.name)}
                              aria-label={`Delete template ${tpl.name}`}
                              className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* 2. Local Data Filters (isolated from live dashboard) */}
              <section className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                    Report Filters (Local Only)
                  </h2>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-900"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset to Dashboard Filters
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="sp-filter-category"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Category
                    </label>
                    <select
                      id="sp-filter-category"
                      value={localFilters.categoryFilter}
                      onChange={(e) =>
                        setLocalFilters((prev) => ({ ...prev, categoryFilter: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="sp-filter-tehsil"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Tehsil
                    </label>
                    <select
                      id="sp-filter-tehsil"
                      value={localFilters.tehsilFilter}
                      onChange={(e) =>
                        setLocalFilters((prev) => ({ ...prev, tehsilFilter: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                    >
                      <option value="all">All Tehsils</option>
                      {tehsilOptions.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="sp-filter-status"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Status
                    </label>
                    <select
                      id="sp-filter-status"
                      value={localFilters.statusFilter}
                      onChange={(e) =>
                        setLocalFilters((prev) => ({ ...prev, statusFilter: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                    >
                      {STATUS_FILTER_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Unit
                    </span>
                    <div
                      className="grid grid-cols-2 rounded-md border border-slate-300 bg-slate-100 p-0.5"
                      role="group"
                      aria-label="Report unit"
                    >
                      {['MT', 'Qtl'].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setLocalFilters((prev) => ({ ...prev, unit: u }))}
                          aria-pressed={localFilters.unit === u}
                          className={`rounded py-0.5 text-xs font-bold transition-colors ${
                            localFilters.unit === u
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {canShowAsOnPicker && (
                  <div>
                    <label
                      htmlFor="sp-filter-ason"
                      className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      <Calendar className="w-3 h-3 text-slate-500" aria-hidden="true" />
                      As On Date
                      {snapshotLoading && (
                        <span className="text-amber-700 font-bold ml-1">(Loading...)</span>
                      )}
                    </label>
                    <input
                      id="sp-filter-ason"
                      type="date"
                      value={localFilters.asOnDate}
                      max={resolvedTodayYmd}
                      onChange={(e) =>
                        setLocalFilters((prev) => ({
                          ...prev,
                          asOnDate: e.target.value || resolvedTodayYmd,
                        }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                    />
                  </div>
                )}

                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={localFilters.searchQuery}
                    onChange={(e) =>
                      setLocalFilters((prev) => ({ ...prev, searchQuery: e.target.value }))
                    }
                    placeholder="Filter centers by name or code..."
                    aria-label="Filter centers by name or code"
                    className="w-full rounded-md border border-slate-300 bg-slate-50 pl-7 pr-2 py-1 text-xs text-slate-800 outline-none focus:border-blue-600"
                  />
                </div>
              </section>

              {/* 3. Item Selection Tree */}
              <section className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                    Sections ({selectedIds.length} / {SMART_PRINT_ITEMS.length} selected)
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-[10px] font-bold text-blue-700 hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={handleDeselectAll}
                      className="text-[10px] font-bold text-slate-600 hover:underline"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {SMART_PRINT_CATEGORIES.map((cat) => {
                    const catItems = getItemsByCategory(cat.id);
                    const catSelectedCount = catItems.filter((i) => selectedSet.has(i.id)).length;
                    const allCatSelected =
                      catItems.length > 0 && catSelectedCount === catItems.length;
                    const isExpanded = Boolean(expandedCategories[cat.id]);

                    return (
                      <div
                        key={cat.id}
                        className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                      >
                        <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-slate-50 border-b border-slate-100">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCategories((prev) => ({
                                ...prev,
                                [cat.id]: !prev[cat.id],
                              }))
                            }
                            aria-expanded={isExpanded}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown
                                className="w-3.5 h-3.5 text-slate-500 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="w-3.5 h-3.5 text-slate-500 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {cat.label}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500 tabular-nums shrink-0">
                              ({catSelectedCount}/{catItems.length})
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleCategory(cat.id, !allCatSelected)}
                            className="text-[10px] font-bold text-blue-700 hover:text-blue-900 shrink-0"
                          >
                            {allCatSelected ? 'Clear' : 'Select Category'}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="p-2 space-y-1">
                            {catItems.map((item) => {
                              const checked = selectedSet.has(item.id);
                              return (
                                <label
                                  key={item.id}
                                  className="flex items-start gap-2 rounded px-1.5 py-1 hover:bg-slate-50 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => handleToggleItem(item.id)}
                                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                  />
                                  <span className="text-[11px] font-medium text-slate-800 leading-tight flex-1">
                                    {item.label}
                                  </span>
                                  <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
                                    {item.kind}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 4. Selected Order List (Drag-and-drop + ↑ / ↓ / ×) */}
              <section className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                    Selected Order ({order.length})
                  </h2>
                  <span className="text-[10px] text-slate-500">Drag or use arrows</span>
                </div>

                {order.length === 0 ? (
                  <p className="text-[11px] text-slate-500 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-center">
                    No items selected.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto scrollbar-thin pr-0.5">
                    {order.map((itemId, idx) => {
                      const item = getItemById(itemId);
                      if (!item) return null;
                      const hiddenByToggle =
                        (item.kind === 'chart' && !printSettings.includeCharts) ||
                        (item.kind === 'table' && !printSettings.includeTables);
                      const isOver = dragOverIndex === idx && dragIndex !== idx;

                      return (
                        <div
                          key={itemId}
                          draggable
                          onDragStart={(e) => handleDragStart(e, idx)}
                          onDragOver={(e) => handleDragOver(e, idx)}
                          onDrop={(e) => handleDrop(e, idx)}
                          onDragEnd={handleDragEnd}
                          className={`flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-[11px] transition-colors ${
                            isOver
                              ? 'border-blue-600 bg-blue-50'
                              : dragIndex === idx
                                ? 'border-slate-400 bg-slate-100 opacity-60'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <GripVertical
                            className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-[10px] font-bold text-slate-400 w-4 text-right tabular-nums shrink-0">
                            {idx + 1}.
                          </span>
                          <span
                            className={`flex-1 min-w-0 truncate font-medium ${
                              hiddenByToggle ? 'text-slate-400 line-through' : 'text-slate-800'
                            }`}
                            title={
                              hiddenByToggle
                                ? `${item.label} (hidden by ${item.kind} toggle)`
                                : item.label
                            }
                          >
                            {item.label}
                          </span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveOrderItem(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label={`Move ${item.label} up`}
                              className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveOrderItem(idx, idx + 1)}
                              disabled={idx === order.length - 1}
                              aria-label={`Move ${item.label} down`}
                              className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveOrderItem(itemId)}
                              aria-label={`Remove ${item.label}`}
                              className="p-0.5 rounded hover:bg-rose-50 text-rose-600"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 5. Layout & Formatting Controls */}
              <section className="space-y-2.5 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                    Layout & Formatting
                  </h2>
                  <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                    A4
                  </span>
                </div>

                {/* Orientation */}
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'portrait', label: 'Portrait' },
                    { id: 'landscape', label: 'Landscape' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateSetting('orientation', opt.id)}
                      aria-pressed={printSettings.orientation === opt.id}
                      className={`rounded-md border px-2 py-1.5 text-xs font-bold transition-colors ${
                        printSettings.orientation === opt.id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Margins & Density */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="sp-margin"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Margins
                    </label>
                    <select
                      id="sp-margin"
                      value={printSettings.margin}
                      onChange={(e) => updateSetting('margin', e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                    >
                      {MARGIN_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Density
                    </span>
                    <div
                      className="grid grid-cols-2 rounded-md border border-slate-300 bg-slate-100 p-0.5"
                      role="group"
                      aria-label="Report density"
                    >
                      {[
                        { id: 'compact', label: 'Compact' },
                        { id: 'detailed', label: 'Detailed' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateSetting('density', opt.id)}
                          aria-pressed={printSettings.density === opt.id}
                          className={`rounded py-0.5 text-[11px] font-bold transition-colors ${
                            printSettings.density === opt.id
                              ? 'bg-navy-900 text-white'
                              : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Funnel Scope */}
                <div>
                  <span className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Funnel Scope
                  </span>
                  <div
                    className="grid grid-cols-4 gap-1"
                    role="group"
                    aria-label="Procurement funnel scope"
                  >
                    {FUNNEL_SCOPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSetting('funnelScope', opt.id)}
                        aria-pressed={printSettings.funnelScope === opt.id}
                        className={`rounded-md border px-1 py-1 text-[10px] font-bold transition-colors ${
                          printSettings.funnelScope === opt.id
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Org Name, Report Title, Notes */}
                <div className="space-y-2">
                  <div>
                    <label
                      htmlFor="sp-org-name"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Organization Name
                    </label>
                    <input
                      id="sp-org-name"
                      type="text"
                      value={printSettings.orgName}
                      onChange={(e) => updateSetting('orgName', e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sp-report-title"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Report Title
                    </label>
                    <input
                      id="sp-report-title"
                      type="text"
                      value={printSettings.reportTitle}
                      onChange={(e) => updateSetting('reportTitle', e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sp-notes"
                      className="block text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Explanatory Notes
                    </label>
                    <textarea
                      id="sp-notes"
                      rows={3}
                      value={printSettings.notes}
                      onChange={(e) => updateSetting('notes', e.target.value)}
                      placeholder="Optional officer remarks, meeting reference, or action instructions..."
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 resize-y"
                    />
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="space-y-1.5 pt-1">
                  {TOGGLE_FIELDS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 cursor-pointer hover:bg-slate-100/70"
                    >
                      <span className="text-[11px] font-semibold text-slate-800">{label}</span>
                      <input
                        type="checkbox"
                        checked={printSettings[key] !== false}
                        onChange={(e) => updateSetting(key, e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </label>
                  ))}
                </div>
              </section>
            </div>
          </aside>

          {/* Right Live A4 Preview Pane */}
          <main
            ref={previewPaneRef}
            className={`${
              mobileTab === 'preview' ? 'flex' : 'hidden'
            } lg:flex flex-1 min-w-0 flex-col bg-slate-200/90 overflow-y-auto overflow-x-hidden p-4 lg:p-5`}
          >
            <div className="shrink-0 mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
              <div className="inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <span>
                  Live A4 Preview ({printSettings.orientation}, {marginMm}mm margin)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-white border border-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums">
                  Fit {Math.round(previewScale * 100)}%
                </span>
                <span className="rounded-full bg-white border border-slate-300 px-2.5 py-0.5 text-[10px] font-bold text-slate-800 tabular-nums">
                  Est. {estPages} page{estPages === 1 ? '' : 's'} • {visibleItems.length} block
                  {visibleItems.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <div
              className="mx-auto pb-10 shrink-0"
              style={{
                width: `${Math.round(targetSheetWidthPx * previewScale)}px`,
                height: previewHeightPx ? `${previewHeightPx + 40}px` : 'auto',
              }}
            >
              <div
                style={{
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top left',
                  width: `${targetSheetWidthPx}px`,
                }}
              >
                <SmartPrintPreview
                  documentRef={previewDocRef}
                  docId="smart-print-document"
                  settings={printSettings}
                  visibleItems={visibleItems}
                  data={previewData}
                  filtersSummary={filtersSummary}
                  asOnDate={localFilters.asOnDate}
                  isHistoricalView={isHistoricalView}
                  todayYmd={resolvedTodayYmd}
                  generatedAtStr={generatedAtStr}
                  estPages={estPages}
                  formatUnitQty={formatUnitQty}
                  formatMT={formatMT}
                  mult={mult}
                  unitLabel={unitLabel}
                />
              </div>
            </div>
          </main>
        </div>
      </div>

      {/* Dedicated Body Portal for Clean Native Browser Print Output */}
      {portalEl &&
        createPortal(
          <SmartPrintPreview
            docId="smart-print-document-print"
            isPrintPortal
            settings={printSettings}
            visibleItems={visibleItems}
            data={previewData}
            filtersSummary={filtersSummary}
            asOnDate={localFilters.asOnDate}
            isHistoricalView={isHistoricalView}
            todayYmd={resolvedTodayYmd}
            generatedAtStr={generatedAtStr}
            estPages={estPages}
            formatUnitQty={formatUnitQty}
            formatMT={formatMT}
            mult={mult}
            unitLabel={unitLabel}
          />,
          portalEl
        )}
    </>
  );
}

/**
 * Full-screen Smart Print report builder modal.
 * Returns `null` when closed so zero analytics hooks or snapshot fetches execute while hidden.
 */
export function SmartPrintModal(props) {
  if (!props.isOpen) return null;
  return <SmartPrintModalInner {...props} />;
}
