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
  ArrowUpDown,
  ArrowLeft,
  FileCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import * as XLSX from 'xlsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { KPICard } from '../../components/ui/KPICard.jsx';
import {
  DEFAULT_TRIP_RULES,
  extractTransportDb,
  filterChallans,
  aggregateTransportViews,
  buildTruckMasterView,
  formatQuantityValue,
  getChallanGodown,
  buildTransportCsv,
} from '../../utils/societyTransportAnalytics.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const PORTAL_SOURCE_URL =
  'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_CenterTypeWise_procurD.aspx';
const PAGE_SIZE = 25;
const TAB_LABELS = {
  challans: 'Challans',
  societies: 'Societies',
  transporters: 'Transporters',
  dates: 'Date-wise',
  trucks: 'Truck Master',
  audit: 'Multi-Challan Audit',
  logs: 'Extraction Logs',
};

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
  const { registry: centerRegistry, getProfile } = useCenterRegistry();
  const [fallbackRaw, setFallbackRaw] = useState(null);
  const [unit, setUnit] = useState(() => savedState?.unit || 'MT');
  const [activeTab, setActiveTab] = useState(() => savedState?.activeTab || 'challans');
  const [search, setSearch] = useState(() => savedState?.search || '');
  const [pcIdFilter, setPcIdFilter] = useState(() => savedState?.pcIdFilter || '');
  const [transporterFilter, setTransporterFilter] = useState(() => savedState?.transporterFilter || '');
  const [godownFilter, setGodownFilter] = useState(() => savedState?.godownFilter || '');
  const [acStatusFilter, setAcStatusFilter] = useState(() => savedState?.acStatusFilter || 'all');
  const [centerCategoryFilter, setCenterCategoryFilter] = useState(() => savedState?.centerCategoryFilter || 'all');
  const [dateFrom, setDateFrom] = useState(() => savedState?.dateFrom || '');
  const [dateTo, setDateTo] = useState(() => savedState?.dateTo || '');
  const [sortField, setSortField] = useState(() => savedState?.sortField || 'transportDateIso');
  const [sortDir, setSortDir] = useState(() => savedState?.sortDir || 'desc');
  const [page, setPage] = useState(() => savedState?.page || 1);
  const [selectedChallan, setSelectedChallan] = useState(null);
  const [showRawInModal, setShowRawInModal] = useState(false);
  const [tripRules, setTripRules] = useState(DEFAULT_TRIP_RULES);
  const [truckClassFilter, setTruckClassFilter] = useState('ALL');
  const [showAllMasterTrucks, setShowAllMasterTrucks] = useState(true);
  const [drillSourceTab, setDrillSourceTab] = useState(() => savedState?.drillSourceTab || null);
  const [drillBackStack, setDrillBackStack] = useState([]);
  const reportRef = useRef(null);

  const buildViewSnapshot = (overrides = {}) => ({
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
    sortField,
    sortDir,
    page,
    drillSourceTab,
    ...overrides,
  });

  useEffect(() => {
    onSyncState?.(buildViewSnapshot());
  });

  useEffect(() => {
    if (syncedRaw) return;
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/society_transport_db.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setFallbackRaw(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [syncedRaw]);

  const db = useMemo(() => extractTransportDb(syncedRaw || fallbackRaw), [syncedRaw, fallbackRaw]);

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

  const allMasterTrucks = useMemo(
    () => buildTruckMasterView(db.challans, db.truckMaster, tripRules),
    [db.challans, db.truckMaster, tripRules]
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
    const nextSnap = buildViewSnapshot({ activeTab: nextTab, drillSourceTab: null });
    if (onNavigateSubView) {
      onNavigateSubView(prevSnap, nextSnap);
    } else {
      setDrillBackStack((prev) => [...prev.slice(-19), prevSnap]);
    }
    setDrillSourceTab(null);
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
    if (patch.dateFrom !== undefined) setDateFrom(patch.dateFrom);
    if (patch.dateTo !== undefined) setDateTo(patch.dateTo);
    setDrillSourceTab(activeTab);
    setActiveTab('challans');
    setPage(1);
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
      setDrillSourceTab(snap.drillSourceTab || null);
      setActiveTab(snap.activeTab || 'challans');
      setPage(snap.page || 1);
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

    const tmSheet = (displayedMasterTrucks || []).map((t, idx) => ({
      'S.No.': idx + 1,
      'Vehicle No': t.vehicleNo,
      'Capacity Class': t.capacityClass,
      [`Max Challan Wt (${u})`]: formatQuantityValue(t.maxChallanQtyQtl, u),
      'Max Challan Bags': t.maxChallanBags,
      [`Max Trip Wt (${u})`]: formatQuantityValue(t.maxTripQtyQtl, u),
      'Max Trip Bags': t.maxTripBags,
      [`Avg Trip (${u})`]: formatQuantityValue(t.avgTripQtyQtl, u),
      Trips: t.tripCount,
      Challans: t.challanCount,
      'Days Active': t.daysActive,
      [`Total Lifted (${u})`]: formatQuantityValue(t.totalQtyQtl, u),
      Bags: t.totalBags,
      Societies: (t.societies || []).join(', '),
      Godowns: (t.godowns || []).join(', '),
      New: t.isNewInLastRun ? 'NEW' : '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tmSheet.length ? tmSheet : [{}]), 'Truck_Master');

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
  const avgQtyPerTrip = agg.kpis.totalTruckTrips
    ? formatQuantityValue(agg.kpis.totalQtyQtl / agg.kpis.totalTruckTrips, unit).toFixed(2)
    : '0.00';
  const drillBackTab = drillSourceTab || drillBackStack[drillBackStack.length - 1]?.activeTab || null;

  return (
    <div ref={reportRef} className="module-page fade-in space-y-5">
      {/* Executive Header (Soft-UI Portal Theme) */}
      <div className="section-card border-l-4 border-l-navy-600 !p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-9 h-9 rounded-xl bg-navy-50 text-navy-700 border border-navy-100 flex items-center justify-center flex-shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-bold text-navy-900 tracking-tight font-family-devanagari leading-tight">
                अनाज परिवहन एवं परिवहनकर्ता की जानकारी (समिति स्तरीय)
              </h1>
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
            <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500">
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

          <div className="flex items-center gap-2 flex-wrap print:hidden">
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
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold shadow-xs transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold shadow-xs transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel ({filteredChallans.length})
            </button>
            <ExportActions targetRef={reportRef} filename="society_transportation_report" title="Society Transportation Report" />
          </div>
        </div>
      </div>

      {/* KPI Strip (Portal KPICard Theme) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KPICard
          accent="navy"
          titleHindi="कुल परिवहन (TC/HC)"
          titleEnglish="Total Lifted Quantity"
          value={`${formatQuantityValue(agg.kpis.totalQtyQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={Truck}
          subValue={`${agg.kpis.totalBags.toLocaleString('en-IN')} Bags • ${agg.kpis.activeSocieties} Societies`}
        />
        <KPICard
          accent="blue"
          titleHindi="कुल ट्रक चालान"
          titleEnglish="Truck Challans"
          value={agg.kpis.totalChallans.toLocaleString('en-IN')}
          icon={Warehouse}
          subValue={`${agg.kpis.uniqueGodowns} Destination Godown(s)`}
        />
        <KPICard
          accent="amber"
          titleHindi="अद्वितीय ट्रक व ट्रिप"
          titleEnglish="Unique Trucks & Trips"
          value={`${agg.kpis.uniqueVehicles} Trucks`}
          icon={Truck}
          trendValue={`${agg.kpis.totalTruckTrips} Trips`}
          subValue={`Avg ${avgQtyPerTrip} ${uLabel}/trip`}
          subLabel={`${agg.kpis.totalChallans} Challans • ${agg.kpis.uniqueTransporters} Transporter`}
        />
        <KPICard
          accent="emerald"
          titleHindi="स्वीकृति पत्रक (AC Note)"
          titleEnglish="AC Note Verified"
          value={`${agg.kpis.acCoveragePct}%`}
          icon={FileCheck}
          trend={agg.kpis.acCoveragePct >= 90 ? 'up' : 'neutral'}
          subValue={`${formatQuantityValue(agg.kpis.totalAcQtl, unit).toLocaleString('en-IN')} ${uLabel} accepted`}
        />
        <KPICard
          accent="indigo"
          titleHindi="लंबित स्वीकृति पत्रक"
          titleEnglish="Pending AC Note"
          value={`${formatQuantityValue(agg.kpis.pendingAcQtyQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={AlertTriangle}
          alert={agg.kpis.pendingAcChallans > 0 ? 'warning' : 'ok'}
          subValue={`${agg.kpis.pendingAcChallans} challan(s) awaiting AC`}
        />
      </div>

      {/* Filters Toolbar */}
      <div className="section-card !p-4 space-y-3 print:hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-navy-900 flex-wrap">
            {drillBackTab && activeTab === 'challans' && (
              <button
                type="button"
                onClick={handleDrillBack}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-navy-900 border border-slate-300 shadow-xs text-xs font-bold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-blue-600" />
                Back to {TAB_LABELS[drillBackTab] || 'Previous View'}
              </button>
            )}
            <Filter className="w-4 h-4 text-navy-600" />
            <span>Search &amp; Multi-Dimensional Filters</span>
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
              <RotateCcw className="w-3.5 h-3.5" /> Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5">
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

          <div className="flex items-center gap-1.5">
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
          </div>
        </div>
      </div>

      {/* View Switch Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto bg-gray-100 p-1 rounded-xl border border-gray-200/80 w-fit max-w-full print:hidden">
        {[
          { id: 'challans', label: `चालान विवरण / Challans (${filteredChallans.length})` },
          { id: 'societies', label: `समिति स्तरीय / Societies (${agg.bySociety.length})` },
          { id: 'transporters', label: `परिवहनकर्ता / Transporters (${agg.byTransporter.length})` },
          { id: 'dates', label: `दिनांकवार / Date-wise (${agg.byDate.length})` },
          { id: 'trucks', label: `ट्रक मास्टर / Truck Master (${displayedMasterTrucks.length})` },
          { id: 'audit', label: `मल्टी-चालान ऑडिट / Multi-Challan Audit (${agg.multiChallanAudit.confirmedClusters.length} / ${agg.multiChallanAudit.suspectedPairs.length})` },
          { id: 'logs', label: `सिंक लॉग / Extraction Logs (${db.extractionLogs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => switchTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all font-family-devanagari ${
              activeTab === tab.id ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: CHALLANS LEDGER */}
      {activeTab === 'challans' && (
        <div className="section-card !p-0 overflow-hidden">
          {drillBackTab && (
            <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2 text-xs print:hidden">
              <span className="text-navy-900 font-medium">
                Filtered drill-down from <strong>{TAB_LABELS[drillBackTab] || 'Previous View'}</strong>
              </span>
              <button
                type="button"
                onClick={handleDrillBack}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to {TAB_LABELS[drillBackTab] || 'Previous View'}
              </button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="data-table text-xs text-left border-collapse">
              <thead className="font-family-devanagari">
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="!px-3 !py-2.5">Society (PC)</th>
                  <th className="!px-2.5 !py-2.5 cursor-pointer select-none" onClick={() => toggleSort('transportDateIso')}>
                    <span className="inline-flex items-center gap-1">परिवहन दिनांक <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5 cursor-pointer select-none" onClick={() => toggleSort('challanNo')}>
                    <span className="inline-flex items-center gap-1">ट्रक चालान क्रमाँक <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5">गाड़ी क्रमाँक</th>
                  <th className="!px-3 !py-2.5">गोदाम (Godown)</th>
                  <th className="!px-2.5 !py-2.5 text-right cursor-pointer select-none" onClick={() => toggleSort('quantityQtl')}>
                    <span className="inline-flex items-center justify-end gap-1">TC/HC ({uLabel}) <ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="!px-2.5 !py-2.5 text-right">बोरी</th>
                  <th className="!px-3 !py-2.5 cursor-pointer select-none" onClick={() => toggleSort('acceptedQtyQtl')}>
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
                    <Bar dataKey="dispatched" name={`TC/HC Dispatched (${uLabel})`} fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="accepted" name={`AC Accepted (${uLabel})`} fill="#10b981" radius={[4, 4, 0, 0]} />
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
                दिनांकवार अनाज परिवहन एवं AC सत्यापन प्रवृत्ति ({uLabel})
              </h3>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartDateData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={50} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="dispatched" name={`Dispatched (${uLabel})`} fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="accepted" name={`AC Accepted (${uLabel})`} fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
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
                          <span className="font-semibold text-blue-700">{uniqueVal}</span>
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
                          {formatQuantityValue(d.qtyQtl, unit).toFixed(2)}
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
              {hasActiveFilters && (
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
              )}
              {['ALL', '30+ MT (Heavy)', '27–29.9 MT (Standard+)', '26–26.9 MT (Medium)', '<26 MT (Light / 24 MT)'].map((cls) => (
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
                  {cls === 'ALL' ? `All (${displayedMasterTrucks.length})` : cls}
                </button>
              ))}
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
                    <th className="!px-3 !py-2.5">Societies &amp; Godowns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedMasterTrucks
                    .filter((t) => truckClassFilter === 'ALL' || t.capacityClass === truckClassFilter)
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
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-emerald-700">
                          {formatQuantityValue(t.totalQtyQtl, unit).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-600">
                          <div className="font-mono text-slate-700">{t.societies.join(', ')}</div>
                          <div className="text-slate-500 truncate max-w-[260px]" title={t.godowns.join(', ')}>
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
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={!tripRules.requireBothSmall}
                    onChange={(e) => setTripRules((r) => ({ ...r, requireBothSmall: !e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  <span className="text-[11px] font-semibold text-slate-700">Allow mixed (&gt;20 MT + top-up)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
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
                <summary className="cursor-pointer font-semibold text-slate-600 hover:text-navy-900 select-none">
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
    </div>
  );
}
