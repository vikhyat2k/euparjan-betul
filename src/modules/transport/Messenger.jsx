import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Upload, FileSpreadsheet, FileText, Smartphone, RefreshCw, MessageCircle, AlertTriangle, Truck, FileCheck, Copy, Check, ArrowLeftRight, ChevronsUpDown, ChevronUp, ChevronDown, AlertCircle, Calendar } from 'lucide-react';
import * as XLSX from 'xlsx';
import { parseExcelSmart } from '../../utils/excelParser.js';
import { extractQuantity, getCenterDetails, cleanCenterName } from '../../utils/dataExtraction.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { ingestReportData, getReportData } from '../../utils/dataIngestion.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { useSettings } from '../../hooks/useSettings.js';
import { exportComparisonToPDF, exportToPDF } from '../../utils/exportUtils.js';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { parseReadyToTransportRows, parseCenterTypeProcRows } from '../../utils/dashboardAnalytics.js';
import { fetchCachedJson } from '../../utils/jsonCache.js';
import {
  loadSavedMessages,
  persistSavedMessages,
  appendSavedMessage,
  toLocalDateYmd,
} from '../../utils/savedMessages.js';
import {
  getOffsetYmd,
  ymdToDmy,
  saveDailySnapshot,
  buildDailyPurchaseSnapshots,
  resolveComparisonDataForDate,
} from '../../utils/dailySnapshots.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError(error) { return { hasError: true }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-10 text-center bg-red-50 rounded-3xl border border-red-100 fade-in m-5">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h3 className="text-lg font-black text-red-900 mb-2">Something went wrong</h3>
          <p className="text-sm text-red-600 mb-6">The Messenger module encountered an error. Please refresh the page or try different data.</p>
          <button onClick={() => window.location.reload()} className="px-6 py-2 bg-red-600 text-white rounded-xl text-xs font-bold shadow-lg shadow-red-200">Refresh Portal</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Messenger({
  savedState = null,
  onNavigateSubView,
  onSyncState,
} = {}) {
  return (
    <ErrorBoundary>
      <MessengerContent
        savedState={savedState}
        onNavigateSubView={onNavigateSubView}
        onSyncState={onSyncState}
      />
    </ErrorBoundary>
  );
}

function MessengerContent({ savedState = null, onNavigateSubView, onSyncState }) {
  const [activeTab, setActiveTab] = useState(() => savedState?.activeTab || 'transport'); // 'transport', 'acnote', 'comparison', or 'saved_messages'
  const { resolveCategory, getProfile } = useCenterRegistry();

  useEffect(() => {
    onSyncState?.({ activeTab });
  });
  
  // Saved Messages States
  const [savedMessages, setSavedMessages] = useState(() => loadSavedMessages());
  const [savedDateFilter, setSavedDateFilter] = useState('');
  const [savedSearch, setSavedSearch] = useState('');

  useEffect(() => {
    if (activeTab === 'saved_messages') {
      setSavedMessages(loadSavedMessages());
    }
  }, [activeTab]);

  const saveGeneratedMessage = (title, content, tab) => {
    const next = appendSavedMessage({ title, content, tab });
    setSavedMessages(next);
  };

  const filteredSavedMessages = useMemo(() => {
    return savedMessages.filter((msg) => {
      if (!msg || typeof msg !== 'object') return false;
      if (savedDateFilter) {
        const d1 = toLocalDateYmd(msg.date);
        if (d1 !== savedDateFilter) return false;
      }
      if (savedSearch) {
        const srch = savedSearch.toLowerCase();
        const matchesTitle = String(msg.title || '').toLowerCase().includes(srch);
        const matchesContent = String(msg.content || '').toLowerCase().includes(srch);
        const matchesTab = String(msg.tab || '').toLowerCase().includes(srch);
        if (!matchesTitle && !matchesContent && !matchesTab) return false;
      }
      return true;
    });
  }, [savedMessages, savedDateFilter, savedSearch]);

  // Comparison Data States
  const [comparisonDays, setComparisonDays] = useState(() => {
    const yestYmd = getOffsetYmd(-1);
    const todayYmd = getOffsetYmd(0);
    return [
      { id: 1, ymd: yestYmd, text: '', label: ymdToDmy(yestYmd), source: '' },
      { id: 2, ymd: todayYmd, text: '', label: ymdToDmy(todayYmd), source: '' }
    ];
  });
  const hasAutoFilledCompRef = useRef(false);
  const [selectedCompMetric, setSelectedCompMetric] = useState('all'); // 'p1'=Ready, 'p2'=Transported, 'p3'=Pending, 'all'=Both
  const [comparisonResults, setComparisonResults] = useState(null);
  const [compSort, setCompSort] = useState({ key: 'name', dir: 'asc' });
  const [isComparisonCopied, setIsComparisonCopied] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);

  // Auto-fetched data from global report hooks
  const { data: societyData, loading: isParsingSoc } = useReportData(REPORT_TYPES.SOCIETY_DETAILS);
  const { data: mandiData, loading: isParsingMandi } = useReportData(REPORT_TYPES.MANDI_DETAILS);
  const { data: godownData, loading: isParsingGodown } = useReportData(REPORT_TYPES.ACCEPTANCE_DETAILS); // Godowns usually in AC report
  
  const [isParsingSmart, setIsParsingSmart] = useState(false);
  
  // AC Note Data — Using same hooks as above where appropriate
  const { data: acSocietyData, loading: isParsingAcSoc } = useReportData(REPORT_TYPES.SOCIETY_DETAILS);
  const { data: acMandiData, loading: isParsingAcMandi } = useReportData(REPORT_TYPES.MANDI_DETAILS);
  const { data: acGodamData, loading: isParsingAcGodam } = useReportData(REPORT_TYPES.ACCEPTANCE_DETAILS);
  const { data: liveProcData, uploadedAt: liveProcUploadedAt } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const [kmsReports, setKmsReports] = useState(null);

  const preferLiveProc = useMemo(() => {
    if (!Array.isArray(liveProcData) || liveProcData.length === 0) return false;
    const liveTs = Date.parse(liveProcUploadedAt || '');
    const kmsTs = Date.parse(kmsReports?.scrapedAt || '');
    if (Number.isNaN(kmsTs)) return true;
    if (Number.isNaN(liveTs)) return false;
    return liveTs >= kmsTs;
  }, [liveProcData, liveProcUploadedAt, kmsReports?.scrapedAt]);

  useEffect(() => {
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/kms_reports.json`)
      .then((json) => {
        if (active && json) setKmsReports(json);
      });
    return () => { active = false; };
  }, []);

  // Auto-save daily center snapshots whenever live portal/transport data loads
  useEffect(() => {
    if (!kmsReports) return;
    const { todayCenters, yesterdayCenters } = buildDailyPurchaseSnapshots(kmsReports);
    if (yesterdayCenters.length > 0) {
      saveDailySnapshot(getOffsetYmd(-1), yesterdayCenters, 'portal-yesterday');
    }
    if (todayCenters.length > 0) {
      saveDailySnapshot(getOffsetYmd(0), todayCenters, 'portal-today');
    }
  }, [kmsReports]);
  
  const { settings, setSettings } = useSettings();
  const unit = settings.unit || 'Qtl';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const unitLabelHindi = unit === 'MT' ? 'मीट्रिक टन' : 'क्विंटल';

  const convertVal = (val) => {
    if (val === null || val === undefined) return val;
    const num = parseFloat(val);
    if (isNaN(num)) return val;
    return unit === 'MT' ? num / 10 : num;
  };

  const [showManualUpload, setShowManualUpload] = useState(false);
  const [selectedCenter, setSelectedCenter] = useState(null);
  const [messageTemplate, setMessageTemplate] = useState('urgent');
  const [isCopied, setIsCopied] = useState(false);

  const socFileRef = useRef(null);
  const mandiFileRef = useRef(null);
  const smartFileRef = useRef(null);
  const reportTableRef = useRef(null);
  
  const acGodamFileRef = useRef(null);
  const acSocFileRef = useRef(null);
  const acMandiFileRef = useRef(null);

  const handleFileUpload = (e, reportType) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const buf = ev.target.result;
        const { data } = parseExcelSmart(buf);
        if (!data || data.length === 0) throw new Error('Excel file is empty or cannot be parsed.');
        
        const taggedData = data.map(r => ({ ...r, __uploadSource: 'individual' }));
        await ingestReportData(reportType, taggedData, { filename: file.name });
      } catch (err) {
        alert('Failed to parse Excel file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleSmartUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsingSmart(true);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const buf = ev.target.result;
        const { data } = parseExcelSmart(buf);
        if (!data || data.length === 0) throw new Error('Excel file is empty or cannot be parsed.');

        const taggedData = data.map(r => ({ ...r, __uploadSource: 'smart' }));

        const godownRows = [];
        const societyRows = [];
        const mandiRows = [];

        taggedData.forEach(row => {
          const { code } = getCenterDetails(row);
          const category = resolveCategory(code);
          if (category === 'godown') godownRows.push(row);
          else if (category === 'mandi') mandiRows.push(row);
          else societyRows.push(row);
        });

        if (activeTab === 'transport') {
          if (societyRows.length > 0) await ingestReportData(REPORT_TYPES.SOCIETY_DETAILS, societyRows, { filename: `Smart_${file.name}` });
          if (mandiRows.length > 0) await ingestReportData(REPORT_TYPES.MANDI_DETAILS, mandiRows, { filename: `Smart_${file.name}` });
          if (godownRows.length > 0) await ingestReportData(REPORT_TYPES.ACCEPTANCE_DETAILS, godownRows, { filename: `Smart_${file.name}` });
        } else {
          await ingestReportData(REPORT_TYPES.ACCEPTANCE_DETAILS, taggedData, { filename: file.name });
        }
      } catch (err) {
        alert('Failed to parse Excel file: ' + err.message);
      } finally {
        setIsParsingSmart(false);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };
  
  const copyToClipboard = (target = selectedCenter) => {
    if (!target) return;
    const isSum = target === 'summary';
    const text = generateWhatsAppText(isSum ? null : target, isSum);
    saveGeneratedMessage(isSum ? 'Transport/AC Note Summary' : `Alert for ${target.name || target.code}`, text, activeTab);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      }).catch(() => {});
    }
  };

  const formatCenterDisplay = (center) => {
    if (!center) return 'अज्ञात केंद्र';
    const profile = getProfile(center.code);
    const mapped = CENTER_CATEGORIES[center.code];
    const baseName = (profile.name !== center.code ? profile.name : '') || mapped?.name || cleanCenterName(center.name);
    if (center.code && baseName) {
       if (baseName.startsWith(center.code)) return baseName;
       return `${center.code} - ${baseName}`;
    }
    return baseName || center.code || 'अज्ञात केंद्र';
  };

  const transportData = useMemo(() => {
    const ctLookup = parseCenterTypeProcRows(kmsReports);
    const r2tLookup = parseReadyToTransportRows(kmsReports);
    const hasManual =
      (Array.isArray(societyData) && societyData.length > 0) ||
      (Array.isArray(mandiData) && mandiData.length > 0) ||
      (Array.isArray(godownData) && godownData.length > 0);
    if (!hasManual && ctLookup.size === 0 && r2tLookup.size === 0 && (!Array.isArray(liveProcData) || liveProcData.length === 0)) {
      return { rows: [], totals: null, sourceLabel: 'none' };
    }
    const processRows = (rawArray, categoryLabel) => {
      if (!rawArray) return [];
      return rawArray
        .map(r => {
          const { code, name } = getCenterDetails(r);
          const displayName = name || code || 'अज्ञात केंद्र';
          const centerCategory = resolveCategory(code);
          const isGodownCenter = centerCategory === 'godown';
          const procured = r['__mapped_procured'] !== undefined
            ? parseFloat(String(r['__mapped_procured']).replace(/[^\d.-]/g, '')) || 0
            : extractQuantity(r, ['procured', 'purchase', 'कुल खरीदी', 'खरीदी', 'कुल उपार्जन मात्रा /procured qty', 'proc. quatity', 'proc.']);

          let ready = 0;
          let transported = 0;
          if (r['__mapped_ready'] !== undefined && r['__mapped_transported'] !== undefined) {
            ready = parseFloat(String(r['__mapped_ready']).replace(/[^\d.-]/g, '')) || 0;
            transported = parseFloat(String(r['__mapped_transported']).replace(/[^\d.-]/g, '')) || 0;
          } else {
            ready = extractQuantity(r, ['ready', 'r2t', 'ready for transport']);
            transported = extractQuantity(r, ['tc/hc', 'transported', 'despatched', 'dispatched', 'dispatched qty/ कुल परिवाहन मात्रा', 'कुल परिवाहन मात्रा']);
          }
          const pending = Math.max(0, ready - transported);
          return { name: displayName, code, procured, ready, transported, pending, category: isGodownCenter ? 'Godown' : categoryLabel, isGodown: isGodownCenter, _key: (code || displayName.substring(0, 25).toLowerCase()), pcId: code };
        });
    };

    const socClean = processRows(societyData, 'Society');
    const mandiClean = processRows(mandiData, 'Mandi');
    const godownClean = processRows(godownData, 'Godown');
    const mergeMap = new Map();
    const addToMap = (rows) => {
      rows.forEach(r => {
        if (!r.name || r.name.toLowerCase() === 'total' || r.name.toLowerCase().includes('अज्ञात') || r.name.includes('जिला कुल')) return;
        if (mergeMap.has(r._key)) {
          const existing = mergeMap.get(r._key);
          existing.procured += r.procured;
          existing.ready += r.ready;
          existing.transported += r.transported;
          existing.pending += r.pending;
        } else {
          mergeMap.set(r._key, { ...r });
        }
      });
    };
    addToMap(socClean);
    addToMap(mandiClean);
    addToMap(godownClean);

    const hasLiveProc = Array.isArray(liveProcData) && liveProcData.length > 0;
    const useCtLookup = !preferLiveProc && ctLookup.size > 0;
    if (!hasManual) {
      if (useCtLookup) {
        ctLookup.forEach((ctVal, code) => {
          const mapped = CENTER_CATEGORIES[code];
          const cat = resolveCategory(code);
          const isGodownCenter = cat === 'godown';
          const procured = ctVal.procQtl || 0;
          const ready = ctVal.r2tQtl || 0;
          const transported = ctVal.tcHcQtl || 0;
          const pending = Math.max(0, ready - transported);
          if (procured <= 0 && ready <= 0) return;
          mergeMap.set(code, {
            name: mapped?.name || code,
            code,
            procured,
            ready,
            transported,
            pending,
            category: isGodownCenter ? 'Godown' : cat === 'mandi' ? 'Mandi' : 'Society',
            isGodown: isGodownCenter,
            _key: code,
            pcId: code,
          });
        });
      } else if (hasLiveProc) {
        liveProcData.forEach((row) => {
          const code = Array.isArray(row)
            ? String(row[0] || '').trim()
            : String(row.center_code || row.pc_id || '').trim();
          if (!code) return;
          const mapped = CENTER_CATEGORIES[code];
          const cat = resolveCategory(code);
          const isGodownCenter = cat === 'godown';
          const procured = Array.isArray(row)
            ? (parseFloat(String(row[2] || '0').replace(/,/g, '')) || 0)
            : (Number(row.total_quantity_qtl) || 0);
          const ready = Array.isArray(row)
            ? (parseFloat(String(row[3] || '0').replace(/,/g, '')) || 0)
            : (Number(row.packed_qtl) || 0);
          const transported = Array.isArray(row)
            ? (parseFloat(String(row[6] || row[8] || '0').replace(/,/g, '')) || 0)
            : (Number(row.transported_qtl) || 0);
          const pending = Math.max(0, ready - transported);
          if (procured <= 0 && ready <= 0) return;
          mergeMap.set(code, {
            name: mapped?.name || code,
            code,
            procured,
            ready,
            transported,
            pending,
            category: isGodownCenter ? 'Godown' : cat === 'mandi' ? 'Mandi' : 'Society',
            isGodown: isGodownCenter,
            _key: code,
            pcId: code,
          });
        });
      } else if (r2tLookup.size > 0) {
        r2tLookup.forEach((val, code) => {
          const mapped = CENTER_CATEGORIES[code];
          const cat = resolveCategory(code);
          const isGodownCenter = cat === 'godown';
          const procured = val.procuMT * 10;
          const ready = val.packMT * 10;
          const transported = Math.max(0, val.packMT - val.r2tMT) * 10;
          const pending = val.r2tMT * 10;
          if (procured <= 0 && ready <= 0) return;
          mergeMap.set(code, {
            name: mapped?.name || code,
            code,
            procured,
            ready,
            transported,
            pending,
            category: isGodownCenter ? 'Godown' : cat === 'mandi' ? 'Mandi' : 'Society',
            isGodown: isGodownCenter,
            _key: code,
            pcId: code,
          });
        });
      }
    }

    const rows = Array.from(mergeMap.values()).map(c => {
      const pendingQty = c.pending;
      const isCritical = !c.isGodown && (pendingQty / 10) > 30;
      return {
        ...c,
        procuredVal: convertVal(c.procured),
        readyVal: c.isGodown ? 0 : convertVal(c.ready),
        transportedVal: c.isGodown ? 0 : convertVal(c.transported),
        pendingVal: c.isGodown ? 0 : convertVal(c.pending),
        isCritical
      };
    });

    const nonGodownRows = rows.filter(r => !r.isGodown);
    const totals = {
      name: 'जिला कुल / District Total',
      procuredVal: nonGodownRows.reduce((s, c) => s + c.procuredVal, 0),
      readyVal: nonGodownRows.reduce((s, c) => s + c.readyVal, 0),
      transportedVal: nonGodownRows.reduce((s, c) => s + c.transportedVal, 0),
      pendingVal: nonGodownRows.reduce((s, c) => s + c.pendingVal, 0),
    };
    return {
      rows,
      totals,
      sourceLabel: hasManual
        ? 'manual'
        : useCtLookup
          ? 'center_type'
          : (hasLiveProc ? 'procurement_live' : 'r2t'),
    };
  }, [societyData, mandiData, godownData, kmsReports, liveProcData, preferLiveProc, unit, resolveCategory]);

  useEffect(() => {
    if (!transportData.rows || transportData.rows.length === 0) return;
    const { todayCenters: portalToday } = buildDailyPurchaseSnapshots(kmsReports);
    if (portalToday.length === 0) {
      const todayCenters = transportData.rows.map((r) => ({
        pcId: r.code,
        name: r.name,
        readyQtl: unit === 'MT' ? (r.readyVal || 0) * 10 : (r.readyVal || 0),
        transportedQtl: unit === 'MT' ? (r.transportedVal || 0) * 10 : (r.transportedVal || 0),
        pendingQtl: unit === 'MT' ? (r.pendingVal || 0) * 10 : (r.pendingVal || 0),
      }));
      if (todayCenters.length > 0) {
        saveDailySnapshot(getOffsetYmd(0), todayCenters, 'live-transport');
      }
    }
  }, [transportData.rows, kmsReports, unit]);

  const runComparisonFromDays = (daysList, { silent = false } = {}) => {
    const parseMessage = (text, fallbackLabel, dayYmd = null) => {
      if (!text) return { centers: new Map(), date: fallbackLabel || null };
      const dateMatch = text.match(/(?:दिनांक|Date|समय)[^0-9]*(\d{1,2}\/\d{1,2}\/\d{4})/i);
      const date = dateMatch ? dateMatch[1] : (fallbackLabel || null);
      const regex = /\b(5\d{7})\b/g;
      const matches = [...text.matchAll(regex)];
      const centerMap = new Map();
      const isMT = /\bmt\b/i.test(text) || text.includes('मीट्रिक टन');
      const multiplier = isMT ? 10 : 1;

      for (let i = 0; i < matches.length; i++) {
        const pcId = matches[i][1];
        const startIndex = matches[i].index + pcId.length;
        const endIndex = i + 1 < matches.length ? matches[i + 1].index : text.length;
        const block = text.substring(startIndex, endIndex);
        const metrics = { p1: 0, p2: 0, p3: null };
        const keywords = [
          { field: 'p1', patterns: [/ready/i, /तैयार/i, /procured/i, /खरीदी/i] },
          { field: 'p2', patterns: [/परिवहन(?!\s*हेतु)/i, /उठाव/i, /transported/i, /accepted/i] },
          { field: 'p3', patterns: [/शेष/i, /लंबित/i, /balance/i, /pending/i] },
        ];
        keywords.forEach((kw) => {
          for (const pattern of kw.patterns) {
            const kwIdx = block.search(pattern);
            if (kwIdx !== -1) {
              const afterKw = block.substring(kwIdx);
              const numMatch = afterKw.match(/\d+(?:,\d+)*(?:\.\d+)?/);
              if (numMatch) {
                metrics[kw.field] = Number(numMatch[0].replace(/,/g, '')) * multiplier;
                break;
              }
            }
          }
        });
        if (metrics.p3 === null) {
          metrics.p3 = Math.max(0, metrics.p1 - metrics.p2);
        }
        const lines = text.substring(0, matches[i].index).split('\n');
        const extractedName = lines[lines.length - 1].replace(/🔹|🟢|✅|🚚|⚠️|📦|📊|[*_([]/g, '').trim();
        const profileOnDate = getProfile(pcId, dayYmd || date);
        centerMap.set(pcId, {
          name: (profileOnDate.name !== pcId ? profileOnDate.name : '') || CENTER_CATEGORIES[pcId]?.name || extractedName || pcId,
          vals: [metrics.p1, metrics.p2, metrics.p3],
        });
      }
      return { centers: centerMap, date };
    };

    const activeDays = (daysList || []).filter((d) => d.text && d.text.trim().length > 0);
    if (activeDays.length < 2) {
      if (!silent) alert('At least 2 messages are required for comparison.');
      return;
    }

    const seenDateKeys = new Map();
    const parsedDays = activeDays.map((d, idx) => {
      const parsed = parseMessage(d.text, d.label || `Day ${idx + 1}`, d.ymd || null);
      const baseKey = parsed.date || `Day ${idx + 1}`;
      const count = (seenDateKeys.get(baseKey) || 0) + 1;
      seenDateKeys.set(baseKey, count);
      return {
        ...parsed,
        date: count > 1 ? `${baseKey} (#${count})` : baseKey,
      };
    });

    const allIds = new Set();
    parsedDays.forEach((d) => d.centers.forEach((_, id) => allIds.add(id)));
    if (allIds.size === 0) {
      if (!silent) alert('No 8-digit center codes (e.g. 59431056) found in the pasted messages.');
      return;
    }

    const res = Array.from(allIds).map((id) => {
      const entry = { pcId: id, name: '', metricsByDate: {} };
      parsedDays.forEach((day, idx) => {
        const center = day.centers.get(id) || { name: '', vals: [0, 0, 0] };
        if (!entry.name) entry.name = center.name || id;
        entry.metricsByDate[day.date || `Day ${idx + 1}`] = {
          p1: center.vals[0] || 0,
          p2: center.vals[1] || 0,
          p3: center.vals[2] || 0,
        };
      });
      return entry;
    });

    const dates = parsedDays.map((d, i) => d.date || `Day ${i + 1}`);
    setComparisonResults({ rows: res, dates });
  };

  const handleComparisonDateChange = (index, newYmd) => {
    const resolved = resolveComparisonDataForDate(newYmd, {
      kmsReports,
      savedMessages,
      transportRows: transportData.rows,
      unit,
    });
    const next = comparisonDays.map((d, i) =>
      i === index
        ? {
            ...d,
            ymd: newYmd,
            label: ymdToDmy(newYmd) || d.label,
            text: resolved.text,
            source: resolved.source,
          }
        : d
    );
    setComparisonDays(next);
    if (resolved.found) {
      runComparisonFromDays(next, { silent: true });
    }
  };

  useEffect(() => {
    if (activeTab !== 'comparison' || hasAutoFilledCompRef.current) return;
    if (!kmsReports && transportData.rows.length === 0 && savedMessages.length === 0) return;

    let anyResolved = false;
    const next = comparisonDays.map((day) => {
      if (day.text && day.text.trim().length > 0) {
        anyResolved = true;
        return day;
      }
      const targetYmd = day.ymd || getOffsetYmd(0);
      const resolved = resolveComparisonDataForDate(targetYmd, {
        kmsReports,
        savedMessages,
        transportRows: transportData.rows,
        unit,
      });
      if (resolved.found) anyResolved = true;
      return {
        ...day,
        ymd: targetYmd,
        label: ymdToDmy(targetYmd) || day.label,
        text: resolved.text,
        source: resolved.source,
      };
    });

    if (anyResolved) {
      hasAutoFilledCompRef.current = true;
      setComparisonDays(next);
      runComparisonFromDays(next, { silent: true });
    }
  }, [activeTab, kmsReports, transportData.rows, savedMessages, unit, comparisonDays]);

  const acceptanceData = useMemo(() => {
    const centerTypeLookup = parseCenterTypeProcRows(kmsReports);
    const r2tLookup = parseReadyToTransportRows(kmsReports);
    const hasManual =
      (Array.isArray(acGodamData) && acGodamData.length > 0) ||
      (Array.isArray(acSocietyData) && acSocietyData.length > 0) ||
      (Array.isArray(acMandiData) && acMandiData.length > 0);
    if (!hasManual && centerTypeLookup.size === 0 && r2tLookup.size === 0 && (!Array.isArray(liveProcData) || liveProcData.length === 0)) {
      return { rows: [], totals: null };
    }
    const processRows = (rawArray, categoryLabel) => {
      if (!rawArray) return [];
      return rawArray.map(r => {
        const { code, name } = getCenterDetails(r);
        const displayName = name || code || 'अज्ञात केंद्र';
        const procured = extractQuantity(r, ['procured quantity', 'proc. quatity', 'कुल खरीदी', 'खरीदी', 'purchase', 'total purchase']);
        const accepted = extractQuantity(r, ['accept qty', 'ac quantity', 'accepted quantity', 'accepted', 'स्वीकृत', 'स्वीकृति', 'accepted qty (mt)']);
        return { name: displayName, code, procured, accepted, category: categoryLabel, _key: (code || displayName.substring(0,25).toLowerCase()), pcId: code };
      });
    };

    const godamClean = processRows(acGodamData, 'Godown');
    const socClean = processRows(acSocietyData, 'Society');
    const mandiClean = processRows(acMandiData, 'Mandi');
    const mergeMap = new Map();
    const addToMap = (rows) => {
      rows.forEach(r => {
        if (!r.name || r.name.toLowerCase() === 'total' || r.name.toLowerCase().includes('अज्ञात') || r.name.includes('जिला कुल')) return;
        if (mergeMap.has(r._key)) {
          const existing = mergeMap.get(r._key);
          existing.procured += r.procured;
          existing.accepted += r.accepted;
        } else {
          mergeMap.set(r._key, { ...r });
        }
      });
    };
    addToMap(godamClean);
    addToMap(socClean);
    addToMap(mandiClean);

    const hasLiveProc = Array.isArray(liveProcData) && liveProcData.length > 0;
    if (!hasManual) {
      if (!preferLiveProc && (centerTypeLookup.size > 0 || r2tLookup.size > 0)) {
        const allCodes = new Set([...centerTypeLookup.keys(), ...r2tLookup.keys()]);
        allCodes.forEach((code) => {
          const mapped = CENTER_CATEGORIES[code];
          const cat = resolveCategory(code);
          const r2tVal = r2tLookup.get(code);
          const ctVal = centerTypeLookup.get(code);
          const procured = ctVal ? (ctVal.procQtl || 0) : (r2tVal ? r2tVal.procuMT * 10 : 0);
          const accepted = ctVal ? (ctVal.acQtl || 0) : 0;
          if (procured <= 0 && accepted <= 0) return;
          mergeMap.set(code, {
            name: mapped?.name || code,
            code,
            procured,
            accepted,
            category: cat === 'godown' ? 'Godown' : cat === 'mandi' ? 'Mandi' : 'Society',
            _key: code,
            pcId: code,
          });
        });
      } else if (hasLiveProc) {
        liveProcData.forEach((row) => {
          const code = Array.isArray(row)
            ? String(row[0] || '').trim()
            : String(row.center_code || row.pc_id || '').trim();
          if (!code) return;
          const mapped = CENTER_CATEGORIES[code];
          const cat = resolveCategory(code);
          const procured = Array.isArray(row)
            ? (parseFloat(String(row[2] || '0').replace(/,/g, '')) || 0)
            : (Number(row.total_quantity_qtl) || 0);
          const accepted = Array.isArray(row)
            ? (parseFloat(String(row[9] || '0').replace(/,/g, '')) || 0)
            : (Number(row.ac_qtl) || 0);
          if (procured <= 0 && accepted <= 0) return;
          mergeMap.set(code, {
            name: mapped?.name || code,
            code,
            procured,
            accepted,
            category: cat === 'godown' ? 'Godown' : cat === 'mandi' ? 'Mandi' : 'Society',
            _key: code,
            pcId: code,
          });
        });
      }
    }

    const rows = Array.from(mergeMap.values()).map(r => {
      const difference = Math.max(0, r.procured - r.accepted);
      return {
        ...r,
        procuredVal: convertVal(r.procured),
        acceptedVal: convertVal(r.accepted),
        pendingVal: convertVal(difference),
        isCritical: (difference / 10) > 0.1
      };
    }).filter(r => (r.procuredVal > 0 || r.acceptedVal > 0));

    const totals = {
      name: 'कुल लंबित स्वीकृति / Total Pending AC',
      procuredVal: rows.reduce((s, c) => s + c.procuredVal, 0),
      acceptedVal: rows.reduce((s, c) => s + c.acceptedVal, 0),
      pendingVal: rows.reduce((s, c) => s + c.pendingVal, 0),
    };
    return { rows, totals };
  }, [acGodamData, acSocietyData, acMandiData, kmsReports, liveProcData, preferLiveProc, unit, resolveCategory]);

  const exportExcel = () => {
    const data = activeTab === 'transport' ? transportData : acceptanceData;
    if (!data?.rows || data.rows.length === 0) return;
    const toNum = (v) => Number((Number(v) || 0).toFixed(2));
    const wb = XLSX.utils.book_new();
    const wsData = activeTab === 'transport'
      ? data.rows.map((c, idx) => ({
          'S.No.': idx + 1,
          'Center': formatCenterDisplay(c),
          'Level': c.category,
          [`Purchased (${unitLabel})`]: toNum(c.procuredVal),
          [`Ready (${unitLabel})`]: toNum(c.readyVal),
          [`Transported (${unitLabel})`]: toNum(c.transportedVal),
          [`Pending (${unitLabel})`]: toNum(c.pendingVal),
        }))
      : data.rows.map((c, idx) => ({
          'S.No.': idx + 1,
          'Center': formatCenterDisplay(c),
          'Level': c.category,
          [`Procured (${unitLabel})`]: toNum(c.procuredVal),
          [`Accepted (${unitLabel})`]: toNum(c.acceptedVal),
          [`Pending AC Note (${unitLabel})`]: toNum(c.pendingVal),
        }));
    if (data.totals) {
      wsData.push(
        activeTab === 'transport'
          ? {
              'S.No.': '',
              'Center': data.totals.name || 'Total',
              'Level': '',
              [`Purchased (${unitLabel})`]: toNum(data.totals.procuredVal),
              [`Ready (${unitLabel})`]: toNum(data.totals.readyVal),
              [`Transported (${unitLabel})`]: toNum(data.totals.transportedVal),
              [`Pending (${unitLabel})`]: toNum(data.totals.pendingVal),
            }
          : {
              'S.No.': '',
              'Center': data.totals.name || 'Total',
              'Level': '',
              [`Procured (${unitLabel})`]: toNum(data.totals.procuredVal),
              [`Accepted (${unitLabel})`]: toNum(data.totals.acceptedVal),
              [`Pending AC Note (${unitLabel})`]: toNum(data.totals.pendingVal),
            }
      );
    }
    const ws = XLSX.utils.json_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, `${activeTab}_Report_${unitLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportTablePDF = async () => {
    if (!reportTableRef.current) return;
    setIsExportingPDF(true);
    try {
      const title = activeTab === 'transport' ? `Transport Report (${unitLabel})` : `AC Note Report (${unitLabel})`;
      await exportToPDF(reportTableRef.current, `${activeTab}_report_${unitLabel}`, title, {
        captureWidth: 960,
        largerText: true,
      });
    } finally {
      setIsExportingPDF(false);
    }
  };

  const generateWhatsAppText = (center, isSummary = false) => {
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    
    if (activeTab === 'transport') {
      if (isSummary) {
        const transportRows = transportData.rows.filter(r => r.category !== 'Godown' && r.pendingVal > 0).sort((a,b) => b.pendingVal - a.pendingVal).slice(0, 40);
        const totalProcured = transportData.rows.filter(r => r.category !== 'Godown').reduce((s, r) => s + r.procuredVal, 0);
        const totalReady = transportData.rows.filter(r => r.category !== 'Godown').reduce((s, r) => s + r.readyVal, 0);
        const totalTransported = transportData.rows.filter(r => r.category !== 'Godown').reduce((s, r) => s + r.transportedVal, 0);
        const totalPending = transportData.rows.filter(r => r.category !== 'Godown').reduce((s, r) => s + r.pendingVal, 0);
        const transportPercent = totalReady > 0 ? ((totalTransported / totalReady) * 100).toFixed(1) : '0.0';

        let headerTitle = `*🏛️ जिला बैतूल KMS 2026-27 धान परिवहन सारांश - 🏛️*\n`;
        let closingNote = `*कृपया समस्त केंद्रों पर अधिक से अधिक ट्रक भेज कर परिवहन कार्य को गति प्रदान करें।*`;
        if (messageTemplate === 'urgent') {
          headerTitle = `*🚨 अति-महत्वपूर्ण: जिला बैतूल KMS 2026-27 धान परिवहन अलर्ट 🚨*\n`;
          closingNote = `*अति-आवश्यक: समस्त लंबित केंद्रों पर तत्काल अतिरिक्त ट्रक लगाकर उठाव पूर्ण करें।*`;
        } else if (messageTemplate === 'verification') {
          headerTitle = `*🔍 KMS 2026-27 धान परिवहन मिलान एवं सत्यापन 🔍*\n`;
          closingNote = `*कृपया पोर्टल पर R2T एवं परिवहन मात्रा का मिलान कर अद्यतन स्थिति से अवगत कराएं।*`;
        }

        let msg = headerTitle;
        msg += `━━━━━━━━━━━━━━━━━━\n*दिनांक:* ${dateStr} | *समय:* ${timeStr}\n\n`;
        msg += `प्रिय परिवहनकर्ता, जिले के मुख्य उपार्जन केंद्रों की अद्यतन स्थिति:\n\n`;
        msg += `🔹 *Total*\n`;
        msg += `📦 कुल खरीदी: *${totalProcured.toFixed(2)} ${unitLabel}*\n`;
        msg += `   🟢 Ready for Transport : *${totalReady.toFixed(2)} ${unitLabel}* | आज दिनांक तक कुल परिवहन: *${totalTransported.toFixed(2)} ${unitLabel}* | ⚠️परिवहन हेतु  शेष: *${totalPending.toFixed(2)} ${unitLabel}*\n\n`;

        if (transportRows.length > 0) {
          transportRows.forEach(r => {
            msg += `🔹 *${formatCenterDisplay(r)}*\n`;
            msg += `   🟢 Ready: *${r.readyVal.toFixed(2)} ${unitLabel}* | परिवहन: *${r.transportedVal.toFixed(2)} ${unitLabel}* | ⚠️ शेष: *${r.pendingVal.toFixed(2)} ${unitLabel}*\n\n`;
          });
        }

        msg += `*📊 जिले का परिवहन सारांश रिपोर्ट:*\n`;
        msg += `━━━━━━━━━━━━━━━━━━\n`;
        msg += `📦 कुल खरीदी: *${totalProcured.toFixed(2)} ${unitLabel}*\n`;
        msg += `🟢 Ready for Transport : *${totalReady.toFixed(2)} ${unitLabel}* |\n`;
        msg += `🚛 कुल परिवहन: *${totalTransported.toFixed(2)} ${unitLabel}*\n`;
        msg += `🏁 परिवहन प्रतिशत : *${transportPercent}%*\n`;
        msg += `⚠️ *परिवहन हेतु कुल शेष मात्रा : ${totalPending.toFixed(2)} ${unitLabel}*\n`;
        msg += `━━━━━━━━━━━━━━━━━━\n\n`;
        msg += closingNote;
        return msg;
      } else {
        const isGodown = center.category === 'Godown';
        if (isGodown) {
          return `*🏗️ हैंडलिंग अलर्ट (Handling) 🏗️*\n━━━━━━━━━━━━━━━━━━\n*केंद्र:* ${formatCenterDisplay(center)}\n*दिनांक:* ${dateStr} | *समय:* ${timeStr}\n\nप्रिय प्रभारी,\nआपके गोदाम स्तरीय केंद्र पर धान की हैंडलिंग एवं स्टैकिंग हेतु मात्रा लंबित है। कृपया लेबर बढ़ाकर इसे तत्काल पूर्ण करें:\n\n*📈 अद्यतन आंकड़े (${unitLabel}):*\n📦 कुल खरीदी: *${center.procuredVal.toFixed(2)} ${unitLabel}*\n🏗️ हैंडलिंग पूर्ण: *${center.transportedVal.toFixed(2)} ${unitLabel}*\n━━━━━━━━━━━━━━━━━━\n⚠️ *हैंडलिंग हेतु शेष: ${center.pendingVal.toFixed(2)} ${unitLabel}* ⚠️\n━━━━━━━━━━━━━━━━━━\n\n*इसे प्राथमिकता पर पूर्ण करें।*`;
        } else {
          return `*🚨 परिवहन अलर्ट (Transportation) 🚨*\n━━━━━━━━━━━━━━━━━━\n*केंद्र:* ${formatCenterDisplay(center)}\n*दिनांक:* ${dateStr} | *समय:* ${timeStr}\n\nप्रिय परिवहनकर्ता,\nकेंद्र पर परिवहन हेतु बड़ी मात्रा में उपज शेष है। कृपया ट्रकों की संख्या तत्काल बढ़ाएं:\n\n*📈 अद्यतन आंकड़े (${unitLabel}):*\n📦 कुल खरीदी: *${center.procuredVal.toFixed(2)} ${unitLabel}*\n🟢 Ready: *${center.readyVal.toFixed(2)} ${unitLabel}*\n🚛 परिवहन हुआ: *${center.transportedVal.toFixed(2)} ${unitLabel}*\n━━━━━━━━━━━━━━━━━━\n⚠️ *परिवहन हेतु शेष: ${center.pendingVal.toFixed(2)} ${unitLabel}* ⚠️\n━━━━━━━━━━━━━━━━━━\n\n*कृपया अधिक से अधिक ट्रक लगा कर उठाव सुनिश्चित करें।*`;
        }
      }
    } else {
      const rows = acceptanceData.rows.filter(r => r.pendingVal > 0).sort((a,b) => b.pendingVal - a.pendingVal).slice(0, 30);
      if (isSummary) {
        let h = '', b = '', f = '';
        switch(messageTemplate) {
          case 'standard': h = `*🏛️ KMS 2026-27: AC Note पेंडेंसी रिपोर्ट 🏛️*\n`; b = `*समस्त केंद्र प्रभारी,* \nजिले के उपार्जन केंद्रों पर प्रेषित उपज की स्वीकृति की अद्यतन स्थिति निम्नानुसार है:\n\n`; f = `\n*निर्देश:* कृपया पोर्टल पर स्वीकृतियां यथाशीघ्र पूर्ण करें।`; break;
          case 'verification': h = `*🔍 AC Note मिलान सूचना 🔍*\n`; b = `*समस्त केंद्र प्रभारी,* \nलंबित AC Note को रिकॉर्ड मिलान के उपरांत तत्काल जारी करें:\n\n`; f = `\n*महत्वपूर्ण:* पेंडेंसी वाले केंद्र आज ही कार्य पूर्ण करें।`; break;
          default: h = `*🏛️ जिला बैतूल: अति-महत्वपूर्ण (AC Note पेंडेंसी) 🏛️*\n`; b = `*समस्त केंद्र प्रभारी,* \nस्वीकृति पत्रक (AC Note) जनरेट करने हेतु अद्यतन स्थिति निम्नानुसार है। कृपया इसे *सर्वोच्च प्राथमिकता* दें:\n\n`; f = `\n*निर्देश:* विलंब की स्थिति में केंद्र प्रभारी स्वयं उत्तरदायी होंगे।`;
        }
        let msg = h + `━━━━━━━━━━━━━━━━━━\n*दिनांक:* ${dateStr} | *समय:* ${timeStr}\n\n` + b;
        if (rows.length === 0) msg += `✅ *सभी केंद्रों की स्वीकृतियां संतोषजनक रूप से पूर्ण हैं।*\n\n`;
        else rows.forEach((r, i) => { msg += `*${i + 1}. ${formatCenterDisplay(r)}* (${r.category})\n   📦 खरीदी: *${r.procuredVal.toFixed(2)} ${unitLabel}* | ✅ स्वीकृत: *${r.acceptedVal.toFixed(2)} ${unitLabel}*\n   ⚠️ *लंबित: ${r.pendingVal.toFixed(2)} ${unitLabel}*\n\n`; });
        msg += `*📊 जिला स्तरीय सारांश:* \n━━━━━━━━━━━━━━━━━━\n📦 कुल खरीदी: *${acceptanceData.totals.procuredVal.toFixed(2)} ${unitLabel}*\n✅ कुल स्वीकृत: *${acceptanceData.totals.acceptedVal.toFixed(2)} ${unitLabel}*\n⚠️ *कुल लंबित : ${acceptanceData.totals.pendingVal.toFixed(2)} ${unitLabel}*\n━━━━━━━━━━━━━━━━━━\n` + f;
        return msg;
      } else {
        return messageTemplate === 'verification' 
          ? `*🔍 AC Note परिक्षण अलर्ट 🔍*\n━━━━━━━━━━━━━━━━━━\n*केंद्र:* ${formatCenterDisplay(center)}\n*दिनांक:* ${dateStr}\n\nमहोदय, उपार्जित उपज का रिकॉर्ड मिलान कर लंबित AC Note तत्काल जारी करें।\n\n📦 खरीदी: *${center.procuredVal.toFixed(2)} ${unitLabel}*\n✅ स्वीकृत: *${center.acceptedVal.toFixed(2)} ${unitLabel}*\n⚠️ *शेष: ${center.pendingVal.toFixed(2)} ${unitLabel}*\n━━━━━━━━━━━━━━━━━━\n*परिक्षण उपरांत आज ही पूर्ण करें।*`
          : `*🚨 AC Note पेंडेंसी अलर्ट 🚨*\n━━━━━━━━━━━━━━━━━━\n*प्रति:* केंद्र प्रभारी, ${formatCenterDisplay(center)}\n*दिनांक:* ${dateStr}\n\nमहोदय, आपके केंद्र पर लंबित AC Note की स्थिति निम्नानुसार है:\n\n📦 खरीदी: *${center.procuredVal.toFixed(2)} ${unitLabel}*\n✅ पोर्टल स्वीकृत: *${center.acceptedVal.toFixed(2)} ${unitLabel}*\n━━━━━━━━━━━━━━━━━━\n⚠️ *लंबित AC Note: ${center.pendingVal.toFixed(2)} ${unitLabel}* ⚠️\n━━━━━━━━━━━━━━━━━━\n*कृपया तत्काल पोर्टल पर शेष AC Note जनरेट करें।*`;
      }
    }
  };

  const generatedHindiMsg = useMemo(() => {
    if (!comparisonResults || !comparisonResults.rows || comparisonResults.rows.length === 0) return '';
    const now = new Date();
    const dates = comparisonResults.dates;
    const isTwoDay = dates.length === 2;
    
    const lastDate = dates[dates.length - 1];
    const dateStr = (lastDate && lastDate.includes('/')) 
      ? lastDate 
      : now.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase();
    
    let msg = `*📊 जिला बैतूल: दैनिक परिवहन एवं उठाव प्रगति रिपोर्ट 📊*\n━━━━━━━━━━━━━━━━━━\n*दिनांक:* ${dateStr} | *समय:* ${timeStr}\n\n`;
    
    if (isTwoDay) {
      msg += `प्रिय परिवहनकर्ता,\nकल और आज की स्थिति का तुलनात्मक विश्लेषण व केंद्रों की अद्यतन उठाव प्रगति निम्नानुसार है:\n\n`;
      let totalTransportedDiff = 0;
      comparisonResults.rows.forEach((r) => { 
        const todayVal = r.metricsByDate[dates[1]]?.p2 || 0;
        const yestVal = r.metricsByDate[dates[0]]?.p2 || 0;
        const diff = todayVal - yestVal;
        if (diff > 0) totalTransportedDiff += diff; 
      });
      if (totalTransportedDiff > 0) msg += `✅ *कल कुल ${convertVal(totalTransportedDiff).toFixed(2)} ${unitLabelHindi}* का  परिवहन हुआ है।\n\n`;
      msg += `*📌 केंद्रवार अद्यतन प्रगति एवं लंबित उठाव:* \n\n`;
      comparisonResults.rows.forEach((r) => {
        const todayVal = r.metricsByDate[dates[1]]?.p2 || 0;
        const yestVal = r.metricsByDate[dates[0]]?.p2 || 0;
        const pendingVal = r.metricsByDate[dates[1]]?.p3 || 0;
        const diff = todayVal - yestVal;
        msg += `🔹 *${r.name}*\n   🚚 कल उठाओ प्रगति: ${diff > 0 ? `+${convertVal(diff).toFixed(2)}` : '❌ *कोई प्रगति नहीं*'} ${unitLabelHindi}\n   📦 कुल परिवहन: *${convertVal(todayVal).toFixed(2)} ${unitLabelHindi}* | ⚠️ *परिवहन हेतु शेष: ${convertVal(pendingVal).toFixed(2)} ${unitLabelHindi}*\n\n`;
      });
    } else {
      const metricLabel = selectedCompMetric === 'p1' ? 'Ready' : selectedCompMetric === 'p2' ? 'Transported' : 'Pending';
      msg += `*📌 ${dates.length} दिवसीय केंद्रवार उठाव विश्लेषण (${metricLabel}) — ${dates[0]} से ${dates[dates.length - 1]}:*\n\n`;

      // Compute per-row stats
      const rowStats = comparisonResults.rows.map((r) => {
        const vals = dates.map(d => r.metricsByDate[d]?.[selectedCompMetric] || 0);
        const readyVals = dates.map(d => r.metricsByDate[d]?.p1 || 0); // p1 = Ready
        const currentVal = vals[vals.length - 1];
        const prevVal = vals[vals.length - 2] || 0;
        const firstVal = vals[0];
        const lastDayDiff = currentVal - prevVal;
        const currentReady = readyVals[readyVals.length - 1];
        const pendingTransport = Math.max(0, currentReady - currentVal); // ready - transported
        // Trend: count how many day-over-day diffs are positive
        let positiveDays = 0;
        for (let i = 1; i < vals.length; i++) {
          if (vals[i] > vals[i - 1]) positiveDays++;
        }
        const trendDays = vals.length - 1;
        return { r, vals, readyVals, currentVal, prevVal, firstVal, lastDayDiff, positiveDays, trendDays, currentReady, pendingTransport };
      });

      // Sort by currentVal descending for summary
      const sorted = [...rowStats].sort((a, b) => b.currentVal - a.currentVal);

      // Categorize
      const good = sorted.filter(s => s.lastDayDiff > 0);
      const stagnant = sorted.filter(s => s.lastDayDiff === 0);
      const regressed = sorted.filter(s => s.lastDayDiff < 0);

      // District totals across all days
      const districtTotals = dates.map(d =>
        comparisonResults.rows.reduce((sum, r) => sum + (r.metricsByDate[d]?.[selectedCompMetric] || 0), 0)
      );
      const districtReadyTotals = dates.map(d =>
        comparisonResults.rows.reduce((sum, r) => sum + (r.metricsByDate[d]?.p1 || 0), 0)
      );
      const districtCurrent = districtTotals[districtTotals.length - 1];
      const districtFirstDay = districtTotals[0];
      const districtLastDayDiff = districtTotals[districtTotals.length - 1] - districtTotals[districtTotals.length - 2];
      const districtCurrentReady = districtReadyTotals[districtReadyTotals.length - 1];
      const districtPendingTransport = Math.max(0, districtCurrentReady - districtCurrent);

      msg += `📊 *जिला जोड़ (${dates[0]} → ${dates[dates.length-1]}):*\n`;
      msg += `   🟢 Ready: ${dates.map((d, i) => `${d}: *${convertVal(districtReadyTotals[i]).toFixed(2)}*`).join(' | ')}\n`;
      msg += `   🚛 ${metricLabel}: ${dates.map((d, i) => `${d}: *${convertVal(districtTotals[i]).toFixed(2)}*`).join(' | ')}\n`;
      msg += `   📈 कल वृद्धि (${metricLabel}): *${districtLastDayDiff >= 0 ? '+' : ''}${convertVal(districtLastDayDiff).toFixed(2)} ${unitLabelHindi}*\n`;
      msg += `   📦 समग्र वृद्धि: *+${convertVal(districtCurrent - districtFirstDay).toFixed(2)} ${unitLabelHindi}* (${dates[0]} से)\n`;
      msg += `   ⚠️ परिवहन हेतु शेष (Ready − Transported): *${convertVal(districtPendingTransport).toFixed(2)} ${unitLabelHindi}*\n`;
      msg += `━━━━━━━━━━━━━━━━━━\n\n`;

      if (good.length > 0) {
        msg += `✅ *सक्रिय प्रगति (${good.length} केंद्र):*\n\n`;
        good.forEach(({ r, vals, readyVals, currentVal, lastDayDiff, positiveDays, trendDays, currentReady, pendingTransport }) => {
          const pcCode = r.pcId || '—';
          const trendEmoji = positiveDays === trendDays ? '🔥' : positiveDays > trendDays / 2 ? '📈' : '➡️';
          msg += `🔹 *${r.name}* [${pcCode}]\n`;
          msg += `   🟢 Ready: ${dates.map((d, i) => `${d}: *${convertVal(readyVals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   ${trendEmoji} ${metricLabel}: ${dates.map((d, i) => `${d}: *${convertVal(vals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   ✅ कल प्रगति: *+${convertVal(lastDayDiff).toFixed(2)} ${unitLabelHindi}* | ट्रेंड: ${positiveDays}/${trendDays} दिन सक्रिय\n`;
          msg += `   ⚠️ शेष उठाव: *${convertVal(pendingTransport).toFixed(2)} ${unitLabelHindi}*\n\n`;
        });
      }

      if (stagnant.length > 0) {
        msg += `⏸️ *शून्य प्रगति (${stagnant.length} केंद्र — अतिरिक्त ट्रक लगाएं):*\n\n`;
        stagnant.forEach(({ r, vals, readyVals, currentVal, currentReady, pendingTransport }) => {
          const pcCode = r.pcId || '—';
          msg += `🔸 *${r.name}* [${pcCode}]\n`;
          msg += `   🟢 Ready: ${dates.map((d, i) => `${d}: *${convertVal(readyVals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   ❌ ${metricLabel}: ${dates.map((d, i) => `${d}: *${convertVal(vals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   ❌ कल कोई उठाव नहीं | ⚠️ शेष उठाव: *${convertVal(pendingTransport).toFixed(2)} ${unitLabelHindi}*\n\n`;
        });
      }

      if (regressed.length > 0) {
        msg += `🚨 *नकारात्मक/संदिग्ध डेटा (${regressed.length} केंद्र — जांच करें):*\n\n`;
        regressed.forEach(({ r, vals, readyVals, currentVal, lastDayDiff, currentReady, pendingTransport }) => {
          const pcCode = r.pcId || '—';
          msg += `🔴 *${r.name}* [${pcCode}]\n`;
          msg += `   🟢 Ready: ${dates.map((d, i) => `${d}: *${convertVal(readyVals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   ⚠️ ${metricLabel}: ${dates.map((d, i) => `${d}: *${convertVal(vals[i]).toFixed(2)}*`).join(' | ')}\n`;
          msg += `   🚨 परिवर्तन: *${convertVal(lastDayDiff).toFixed(2)} ${unitLabelHindi}* (डेटा सत्यापन आवश्यक)\n\n`;
        });
      }
    }
    
    msg += `━━━━━━━━━━━━━━━━━━\n*निर्देश:* कृपया जिन केंद्रों पर अधिक मात्रा में धान परिवहन हेतु शेष है, वहां तत्काल अतिरिक्त ट्रक लगाकर उठाव कार्य में तेजी लाएं।\n━━━━━━━━━━━━━━━━━━\n\n*जिला प्रबंधक  बैतूल*`;
    return msg;
  }, [comparisonResults, unitLabelHindi, selectedCompMetric]);

  const openWhatsApp = (isSummary = false) => {
    const isSum = isSummary || selectedCenter === 'summary';
    if (!isSum && !selectedCenter) return alert('Select a center.');
    const text = generateWhatsAppText(isSum ? null : selectedCenter, isSum);
    saveGeneratedMessage(isSum ? 'Transport/AC Note Summary' : `Alert for ${selectedCenter.name || selectedCenter.code}`, text, activeTab);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const sortedComparisonRows = useMemo(() => {
    if (!comparisonResults?.rows) return [];
    const { key, dir } = compSort;
    const dates = comparisonResults.dates;
    const latestDate = dates[dates.length - 1];
    
    return [...comparisonResults.rows].sort((a, b) => {
      let av, bv;
      if (key === 'name' || key === 'pcId') {
        av = String(a[key]).toLowerCase();
        bv = String(b[key]).toLowerCase();
      } else {
        // Multi-day sort: sort by selected metric of the latest date
        av = a.metricsByDate[latestDate]?.[selectedCompMetric] || 0;
        bv = b.metricsByDate[latestDate]?.[selectedCompMetric] || 0;
      }
      return dir === 'asc' ? (av < bv ? -1 : av > bv ? 1 : 0) : (av > bv ? -1 : av < bv ? 1 : 0);
    });
  }, [comparisonResults, compSort, selectedCompMetric]);

  const handleCompSort = (key) => setCompSort(prev => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }));
  const SortIcon = ({ k }) => {
    if (compSort.key !== k) return <ChevronsUpDown className="w-3 h-3 opacity-20" />;
    return compSort.dir === 'asc' ? <ChevronUp className="w-3 h-3 text-orange-400" /> : <ChevronDown className="w-3 h-3 text-orange-400" />;
  };

  return (
    <div className="module-page fade-in">
      <div className="flex gap-2 mb-6 bg-gray-100 p-1 rounded-2xl w-fit print:hidden">
        {['transport', 'acnote', 'comparison', 'saved_messages'].map((tab) => (
          <button
            key={tab}
            onClick={() => {
              if (tab !== activeTab) {
                onNavigateSubView?.({ activeTab }, { activeTab: tab });
              }
              setActiveTab(tab);
              setSelectedCenter(null);
            }}
            className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold transition-all ${activeTab === tab ? 'bg-white text-navy-900 shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:text-navy-600'}`}
          >
            {tab === 'transport' && <Truck className={`w-4 h-4 ${activeTab === tab ? 'text-navy-500' : 'text-gray-400'}`} />}
            {tab === 'acnote' && <FileCheck className={`w-4 h-4 ${activeTab === tab ? 'text-green-500' : 'text-gray-400'}`} />}
            {tab === 'comparison' && <ArrowLeftRight className={`w-4 h-4 ${activeTab === tab ? 'text-indigo-600' : 'text-gray-400'}`} />}
            {tab === 'saved_messages' && <FileText className={`w-4 h-4 ${activeTab === tab ? 'text-teal-600' : 'text-gray-400'}`} />}
            {tab === 'transport' ? 'परिवहन / Transport' : tab === 'acnote' ? 'AC Note' : tab === 'comparison' ? 'तुलना / Comparison' : 'इतिहास / Saved'}
          </button>
        ))}
      </div>

      <div className={`section-card border-l-4 ${activeTab === 'transport' ? 'border-l-green-500' : activeTab === 'comparison' ? 'border-l-indigo-500' : activeTab === 'saved_messages' ? 'border-l-teal-500' : 'border-l-blue-500'} mb-5 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 group relative overflow-hidden`}>
        <div className="relative z-10">
          <h2 className="text-xl font-extrabold text-navy-900 flex items-center gap-2 font-family-devanagari tracking-tight">
            <MessageCircle className={`w-7 h-7 ${activeTab === 'transport' ? 'text-green-500' : activeTab === 'comparison' ? 'text-indigo-500' : activeTab === 'saved_messages' ? 'text-teal-500' : 'text-blue-500'} animate-pulse`} />
            {activeTab === 'transport' ? 'ट्रांसपोर्ट मैसेंजर' : activeTab === 'comparison' ? 'संदेश तुलना / Comparison' : activeTab === 'saved_messages' ? 'सुरक्षित संदेश / Saved History' : 'स्वीकृति (AC Note) मैसेंजर'}
          </h2>
          <p className="text-xs font-medium text-gray-500 mt-1 max-w-xl flex items-center gap-2 flex-wrap">
            {activeTab === 'transport' ? (
              <>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  transportData.sourceLabel === 'manual'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {transportData.sourceLabel === 'manual'
                    ? 'Manual Excel Override'
                    : transportData.sourceLabel === 'center_type'
                      ? 'Auto-Synced: CenterTypeWise Portal'
                      : 'Auto-Synced: Live Procurement'}
                </span>
                <span>Society &amp; Godown transport summary ready without manual upload.</span>
              </>
            ) : activeTab === 'comparison' ? 'Compare messages from yesterday and today.' : activeTab === 'saved_messages' ? 'Browse past messages.' : 'Live auto-synced AC Note status (with optional manual override).'}
          </p>
        </div>
        
        {(activeTab !== 'comparison' && activeTab !== 'saved_messages') && (
          <div className="flex flex-wrap items-center gap-2 z-10 print:hidden">
              <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2 py-1">
                <span className="text-[10px] font-bold text-gray-400 uppercase ml-1">Template:</span>
                <select value={messageTemplate} onChange={(e) => setMessageTemplate(e.target.value)} className="bg-transparent border-none text-xs font-bold text-navy-900 focus:ring-0 cursor-pointer py-1">
                  <option value="urgent">Urgent</option>
                  <option value="standard">Standard</option>
                  <option value="verification">Verification</option>
                </select>
              </div>
              <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2 py-1">
                <span className="text-[10px] font-bold text-gray-400 uppercase ml-1">Unit:</span>
                <select value={unit} onChange={(e) => setSettings({ unit: e.target.value })} className="bg-transparent border-none text-xs font-bold text-navy-900 focus:ring-0 cursor-pointer py-1">
                  <option value="Qtl">Quintal</option>
                  <option value="MT">MT</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCenter('summary')}
                disabled={activeTab === 'transport' ? transportData.rows.length === 0 : acceptanceData.rows.length === 0}
                className="flex items-center gap-2 px-4 py-2 bg-white border border-navy-900 text-navy-900 rounded-xl text-xs font-bold hover:bg-gray-50 shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                  <MessageCircle className="w-4 h-4" /> Summary
              </button>
              <button
                type="button"
                onClick={() => { setSelectedCenter('summary'); copyToClipboard('summary'); }}
                disabled={activeTab === 'transport' ? transportData.rows.length === 0 : acceptanceData.rows.length === 0}
                className="flex items-center gap-2 px-4 py-2 bg-white border border-navy-900 text-navy-900 rounded-xl text-xs font-bold hover:bg-gray-50 transition-all active:scale-95 disabled:opacity-50"
              >
                  <Copy className="w-4 h-4" /> Copy
              </button>
              <button
                type="button"
                onClick={() => setShowManualUpload((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                  showManualUpload || transportData.sourceLabel === 'manual'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-gray-200 text-slate-600 hover:bg-gray-50'
                }`}
              >
                <Upload className="w-3.5 h-3.5" /> Manual Override
              </button>
              <input ref={smartFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleSmartUpload} />
              <input ref={socFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => handleFileUpload(e, REPORT_TYPES.SOCIETY_DETAILS)} />
              <input ref={mandiFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => handleFileUpload(e, REPORT_TYPES.MANDI_DETAILS)} />
              <input ref={acGodamFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => handleFileUpload(e, REPORT_TYPES.ACCEPTANCE_DETAILS)} />
              <input ref={acSocFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => handleFileUpload(e, REPORT_TYPES.ACCEPTANCE_DETAILS)} />
              {(showManualUpload || (activeTab === 'transport' ? transportData.rows.length === 0 : acceptanceData.rows.length === 0)) && (
                <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto pt-1 lg:pt-0">
                  <button type="button" onClick={() => smartFileRef.current?.click()} className="flex items-center gap-2 px-3.5 py-2 bg-navy-900 text-white rounded-xl text-xs font-bold hover:bg-navy-800 shadow-md transition-all active:scale-95">
                      {isParsingSmart ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileCheck className="w-4 h-4 text-green-400" />} Smart Upload
                  </button>
                  {activeTab === 'transport' ? (
                    <>
                      <button type="button" onClick={() => socFileRef.current?.click()} className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-[10px] font-bold hover:bg-gray-50 whitespace-nowrap"> {isParsingSoc ? '...' : 'Soc Level'} </button>
                      <button type="button" onClick={() => mandiFileRef.current?.click()} className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-[10px] font-bold hover:bg-gray-50 whitespace-nowrap"> {isParsingMandi ? '...' : 'Mandi Level'} </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => acGodamFileRef.current?.click()} className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-[10px] font-bold hover:bg-gray-50 whitespace-nowrap"> {isParsingAcGodam ? '...' : 'Godown'} </button>
                      <button type="button" onClick={() => acSocFileRef.current?.click()} className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-[10px] font-bold hover:bg-gray-50 whitespace-nowrap"> {isParsingAcSoc ? '...' : 'Soc'} </button>
                    </>
                  )}
                  <button type="button" onClick={() => {
                    ingestReportData(REPORT_TYPES.SOCIETY_DETAILS, []);
                    ingestReportData(REPORT_TYPES.MANDI_DETAILS, []);
                    ingestReportData(REPORT_TYPES.ACCEPTANCE_DETAILS, []);
                    setSelectedCenter(null);
                  }} className="px-3 py-2 text-red-600 hover:bg-red-50 text-xs font-bold rounded-xl">Clear Manual Data</button>
                </div>
              )}
          </div>
        )}
      </div>

      {((activeTab === 'transport' && (societyData || mandiData || godownData || transportData.rows.length > 0)) || (activeTab === 'acnote' && (acGodamData || acSocietyData || acMandiData || acceptanceData.rows.length > 0))) ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div ref={reportTableRef} id="messenger-report-export" className="lg:col-span-2 section-card flex flex-col h-[700px]">
               <div className="flex justify-between items-center mb-4">
                 <div className="font-bold text-navy-900 border-l-4 border-l-navy-600 pl-2 text-base">
                    {activeTab === 'transport' ? `Transport Report (${unitLabel})` : `AC Note Report (${unitLabel})`}
                 </div>
                 <div className="hidden pdf-show text-xs font-semibold text-slate-600">
                   Date &amp; Time: {new Date().toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                 </div>
                 <div className="flex gap-2 print:hidden">
                     <button type="button" onClick={exportExcel} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 rounded-lg font-semibold cursor-pointer"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
                     <button type="button" onClick={handleExportTablePDF} disabled={isExportingPDF} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg font-semibold cursor-pointer disabled:opacity-60">
                       {isExportingPDF ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} PDF
                     </button>
                 </div>
               </div>

               <div className="flex-1 border border-gray-100 rounded-xl relative overflow-hidden">
                 <DataTable
                    showIndex
                    maxHeight="630px"
                    data={activeTab === 'transport' ? transportData.rows : acceptanceData.rows}
                    columns={activeTab === 'transport' ? [
                      {
                        key: 'actions',
                        header: 'Copy',
                        headerHindi: 'Copy',
                        sortable: false,
                        width: '10',
                        align: 'center',
                        render: (v, r) => (
                          <button onClick={(e) => { e.stopPropagation(); setSelectedCenter(r); copyToClipboard(r); }} className="p-2 text-navy-600 hover:bg-navy-100 rounded-lg transition-colors" title="Copy alert">
                             <Copy className="w-4 h-4" />
                           </button>
                        )
                      },
                      { 
                        key: 'name', 
                        header: 'Center', 
                        headerHindi: 'केंद्र', 
                        searchable: true,
                        render: (v, r) => (
                          <div className="font-bold text-navy-800 flex items-center gap-2">
                             {r.isCritical && <AlertTriangle className="w-3.5 h-3.5 text-red-500 animate-bounce" />}
                             {formatCenterDisplay(r)}
                          </div>
                        )
                      },
                      { key: 'procuredVal', header: 'Procured', headerHindi: 'खरीदी', align: 'right', render: (v) => v.toFixed(2), cellClass: 'font-mono text-gray-600' },
                      { key: 'readyVal', header: 'Ready', headerHindi: 'Ready', align: 'right', render: (v) => v.toFixed(2), cellClass: 'font-mono text-green-700 font-semibold' },
                      { key: 'transportedVal', header: 'Transported', headerHindi: 'परिवहन', align: 'right', render: (v) => v.toFixed(2), cellClass: 'font-mono text-blue-600' },
                      { 
                        key: 'pendingVal', 
                        header: 'Pending', 
                        headerHindi: 'शेष', 
                        align: 'right', 
                        render: (v, r) => (
                          <div className={`font-mono font-black text-sm ${r.isCritical ? 'text-red-700' : 'text-orange-600'}`}>
                            {v.toFixed(2)}
                            <div className="text-[8px] opacity-50 uppercase tracking-tighter">PENDING</div>
                          </div>
                        )
                      },
                    ] : [
                      {
                        key: 'actions',
                        header: 'Copy',
                        headerHindi: 'Copy',
                        sortable: false,
                        width: '10',
                        align: 'center',
                        render: (v, r) => (
                          <button onClick={(e) => { e.stopPropagation(); setSelectedCenter(r); copyToClipboard(r); }} className="p-2 text-navy-600 hover:bg-navy-100 rounded-lg transition-colors" title="Copy alert">
                             <Copy className="w-4 h-4" />
                           </button>
                        )
                      },
                      { 
                        key: 'name', 
                        header: 'Center', 
                        headerHindi: 'केंद्र', 
                        searchable: true,
                        render: (v, r) => (
                          <div className="font-bold text-navy-800 flex items-center gap-2">
                             {r.isCritical && <AlertTriangle className="w-3.5 h-3.5 text-red-500 animate-bounce" />}
                             {formatCenterDisplay(r)}
                          </div>
                        )
                      },
                      { key: 'procuredVal', header: 'Procured', headerHindi: 'खरीदी', align: 'right', render: (v) => v.toFixed(2), cellClass: 'font-mono text-gray-600' },
                      { key: 'acceptedVal', header: 'Accepted', headerHindi: 'स्वीकृत', align: 'right', render: (v) => v.toFixed(2), cellClass: 'font-mono text-green-700 font-semibold' },
                      { 
                        key: 'pendingVal', 
                        header: 'Pending AC', 
                        headerHindi: 'लंबित AC', 
                        align: 'right', 
                        render: (v, r) => (
                          <div className={`font-mono font-black text-sm ${r.isCritical ? 'text-red-700' : 'text-gray-500'}`}>
                            {v.toFixed(2)}
                            <div className="text-[8px] opacity-50 uppercase tracking-tighter">PENDING</div>
                          </div>
                        )
                      },
                    ]}
                    searchKeys={['name', 'pcId']}
                    searchPlaceholder="खोजें..."
                    rowClass={(r) => `cursor-pointer ${selectedCenter && selectedCenter !== 'summary' && selectedCenter.pcId && selectedCenter.pcId === r.pcId ? 'bg-navy-50 ring-2 ring-inset ring-navy-200' : (r.isCritical ? 'bg-red-50/40' : '')}`}
                    totalsRow={activeTab === 'transport' ? {
                      name: transportData.totals.name,
                      procuredVal: transportData.totals.procuredVal.toFixed(2),
                      readyVal: transportData.totals.readyVal.toFixed(2),
                      transportedVal: transportData.totals.transportedVal.toFixed(2),
                      pendingVal: transportData.totals.pendingVal.toFixed(2)
                    } : {
                      name: acceptanceData.totals.name,
                      procuredVal: acceptanceData.totals.procuredVal.toFixed(2),
                      acceptedVal: acceptanceData.totals.acceptedVal.toFixed(2),
                      pendingVal: acceptanceData.totals.pendingVal.toFixed(2)
                    }}
                    onRowClick={(r) => setSelectedCenter(r)}
                 />
              </div>
            </div>

            <div className="lg:col-span-1 section-card bg-gradient-to-br from-gray-100 to-gray-200 border-none print:hidden flex flex-col h-[700px]">
               <div className="bg-[#075E54] p-4 -m-5 mb-5 shadow-lg flex items-center justify-between">
                  <div className="flex items-center gap-3">
                     <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center text-white"><Smartphone className="w-5 h-5" /></div>
                     <div>
                       <div className="text-white font-bold text-sm">{activeTab === 'transport' ? 'Transporter alert' : 'Manager Alert'}</div>
                       <div className="text-[#25D366] text-[10px] uppercase font-black tracking-widest">{selectedCenter ? 'READY' : 'AWAITING'}</div>
                     </div>
                  </div>
                  {selectedCenter && (
                    <button onClick={() => copyToClipboard()} className="p-2.5 bg-white/10 hover:bg-white/20 rounded-xl transition-all flex items-center gap-2">
                      {isCopied ? <><Check className="w-4 h-4 text-[#25D366]" /><span className="text-[10px] font-bold text-[#25D366]">COPIED</span></> : <><Copy className="w-4 h-4 text-white" /><span className="text-[10px] font-bold text-white/70">COPY</span></>}
                    </button>
                  )}
               </div>
               <div className="flex-1 bg-white/80 backdrop-blur-md rounded-2xl p-6 shadow-inner overflow-y-auto mb-4 border border-white">
                  {!selectedCenter ? <div className="h-full flex flex-col items-center justify-center text-gray-400 animate-pulse"><MessageCircle className="w-12 h-12 mb-2 opacity-20" /><p className="text-sm font-bold">Select a row to preview</p></div> : <div className="whitespace-pre-wrap text-[14px] leading-relaxed font-sans text-gray-900 font-medium"> {generateWhatsAppText(selectedCenter === 'summary' ? null : selectedCenter, selectedCenter === 'summary')} </div>}
               </div>
               <button onClick={() => openWhatsApp(selectedCenter === 'summary')} disabled={!selectedCenter} className="w-full py-4 bg-[#25D366] text-white rounded-2xl shadow-xl hover:bg-[#1DA851] active:transform active:scale-95 transition-all text-sm font-black disabled:opacity-30 flex items-center justify-center gap-2">
                  SEND VIA WHATSAPP
               </button>
            </div>
        </div>
      ) : activeTab === 'comparison' ? (
        <div className="space-y-6">
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-navy-50/70 border border-navy-100 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-bold text-navy-800">
                <Calendar className="w-4 h-4 text-navy-600" />
                <span>कैलेंडर से दिनांक चुनें — डेटा अपने आप भरकर तुलना हो जाएगी</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const yestYmd = getOffsetYmd(-1);
                  const todayYmd = getOffsetYmd(0);
                  const next = [yestYmd, todayYmd].map((ymd, i) => {
                    const resolved = resolveComparisonDataForDate(ymd, {
                      kmsReports,
                      savedMessages,
                      transportRows: transportData.rows,
                      unit,
                    });
                    return {
                      id: comparisonDays[i]?.id || Date.now() + i,
                      ymd,
                      label: ymdToDmy(ymd),
                      text: resolved.text,
                      source: resolved.source,
                    };
                  });
                  setComparisonDays(next);
                  runComparisonFromDays(next, { silent: true });
                }}
                className="px-3 py-1.5 bg-white border border-navy-200 text-navy-800 hover:bg-navy-900 hover:text-white rounded-xl text-[11px] font-black transition-all shadow-sm flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Auto-Fill कल तक vs आज
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {comparisonDays.map((day, index) => (
                <div key={day.id} className="section-card bg-white p-4 flex flex-col relative group">
                  <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] font-black text-navy-800 uppercase">{index + 1}. {day.label}</label>
                      {day.source && (
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                          day.source === 'No Data'
                            ? 'bg-red-50 text-red-600 border border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}>
                          {day.source}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={day.ymd || ''}
                        max={getOffsetYmd(0)}
                        onChange={(e) => handleComparisonDateChange(index, e.target.value)}
                        className="px-2 py-1 text-[10px] font-bold text-navy-800 bg-navy-50 border border-navy-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-200"
                        title="दिनांक चुनें / Select date"
                      />
                      {comparisonDays.length > 2 && (
                        <button 
                          onClick={() => {
                            const next = comparisonDays.filter(d => d.id !== day.id);
                            setComparisonDays(next);
                            runComparisonFromDays(next, { silent: true });
                          }}
                          className="text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea 
                    value={day.text} 
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = [...comparisonDays];
                      next[index].text = val;
                      
                      const dateMatch = val.match(/(?:दिनांक|Date|समय)[^0-9]*(\d{1,2}\/\d{1,2}\/\d{4})/i);
                      if (dateMatch) {
                        next[index].label = dateMatch[1];
                      } else if (!next[index].label) {
                        next[index].label = `Day ${index + 1}`;
                      }
                      setComparisonDays(next);
                    }} 
                    placeholder={`Paste message for ${day.label}...`} 
                    className="w-full h-32 p-3 text-[10px] font-mono border border-gray-100 rounded-xl bg-gray-50 focus:ring-2 focus:ring-navy-100 transition-all" 
                  />
                  {index === comparisonDays.length - 1 && (
                    <button 
                      onClick={async () => {
                        const stored = await getReportData(REPORT_TYPES.TRANSPORT_ACCEPTANCE_DEPOSITOR);
                        const depRows = stored?.data;
                        const now = new Date();
                        const dateStr = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth()+1).toString().padStart(2, '0')}/${now.getFullYear()}`;
                        const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
                        
                        let text = `*📊 जिला बैतूल: दैनिक परिवहन एवं उठाव प्रगति रिपोर्ट 📊*\n`;
                        text += `*दिनांक:* ${dateStr} | *समय:* ${timeStr} (${unitLabel})\n\n`;

                        if (Array.isArray(depRows) && depRows.length > 0) {
                          depRows.forEach(r => {
                            const name = r.society_name || r.pc_name || 'Center';
                            const code = r.pc_id || r.pc_code || '';
                            const ready = convertVal(parseFloat(r.ready_qtl || r.ready || 0));
                            const trans = convertVal(parseFloat(r.transported_qtl || r.transported || 0));
                            const pend = Math.max(0, ready - trans);
                            text += `🔹 *${name}* [${code}]\n`;
                            text += `   🟢 Ready: ${ready.toFixed(2)} ${unitLabel} | 🚛 परिवहन: ${trans.toFixed(2)} ${unitLabel} | ⚠️ शेष: ${pend.toFixed(2)} ${unitLabel}\n\n`;
                          });
                        } else if (transportData.rows.length > 0) {
                          transportData.rows.forEach(r => {
                            text += `🔹 *${formatCenterDisplay(r)}* [${r.code}]\n`;
                            text += `   🟢 Ready: ${r.readyVal.toFixed(2)} ${unitLabel} | 🚛 परिवहन: ${r.transportedVal.toFixed(2)} ${unitLabel} | ⚠️ शेष: ${r.pendingVal.toFixed(2)} ${unitLabel}\n\n`;
                          });
                        } else {
                          return alert('No live or uploaded transport data available yet.');
                        }
                        
                        const next = [...comparisonDays];
                        next[index].text = text;
                        next[index].label = dateStr;
                        setComparisonDays(next);
                      }}
                      className="absolute bottom-6 right-6 px-2 py-1 bg-navy-100 text-navy-600 text-[8px] font-bold rounded-lg hover:bg-navy-200 transition-all"
                    >
                      Load Today&apos;s Live Data
                    </button>
                  )}
                </div>
              ))}
              {comparisonDays.length < 15 && (
                <button 
                  onClick={() => setComparisonDays(prev => {
                    const offset = -prev.length;
                    const newYmd = getOffsetYmd(offset);
                    const resolved = resolveComparisonDataForDate(newYmd, {
                      kmsReports,
                      savedMessages,
                      transportRows: transportData.rows,
                      unit,
                    });
                    const next = [
                      { id: Date.now(), ymd: newYmd, text: resolved.text, label: ymdToDmy(newYmd), source: resolved.source },
                      ...prev
                    ];
                    if (resolved.found) {
                      setTimeout(() => runComparisonFromDays(next, { silent: true }), 0);
                    }
                    return next;
                  })}
                  className="flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-2xl hover:border-navy-200 hover:bg-navy-50/30 transition-all group py-8"
                >
                  <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center group-hover:bg-navy-100 transition-all mb-2">
                    <Upload className="w-5 h-5 text-gray-400 group-hover:text-navy-600" />
                  </div>
                  <span className="text-[10px] font-bold text-gray-400 group-hover:text-navy-600 uppercase">Add Another Day</span>
                </button>
              )}
            </div>
          </div>
          
          <div className="flex justify-center gap-4">
            <button onClick={() => runComparisonFromDays(comparisonDays, { silent: false })} className="px-8 py-3.5 bg-navy-900 text-white rounded-2xl text-sm font-black flex items-center gap-3 hover:bg-navy-800 transition-all shadow-lg active:scale-95">
              <RefreshCw className="w-5 h-5" /> तुलना करें / Compare {comparisonDays.filter(d => d.text.trim()).length} Days
            </button>
          </div>
          {comparisonResults && (
            <div className="section-card bg-white rounded-3xl p-6 fade-in">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div>
                  <h3 className="text-base font-black text-navy-900">तुलनात्मक विश्लेषण / Comparative Analysis</h3>
                  <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider mt-1">{comparisonResults.dates.length} Days Analysis</p>
                </div>
                
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-3 bg-gray-50 p-1.5 rounded-xl border border-gray-100">
                    <span className="text-[9px] font-black text-gray-400 uppercase ml-2">Metric:</span>
                    {[
                      { id: 'p1', label: 'Ready' },
                      { id: 'p2', label: 'Transported' },
                      { id: 'all', label: 'Ready + Trans.' }
                    ].map(m => (
                      <button 
                        key={m.id}
                        onClick={() => setSelectedCompMetric(m.id)}
                        className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all ${selectedCompMetric === m.id ? 'bg-navy-900 text-white shadow-md' : 'text-gray-500 hover:text-navy-900'}`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <button 
                    onClick={() => {
                      const comps = savedMessages.filter(m => m.tab === 'comparison');
                      if (comps.length === 0) return alert('No saved comparisons found. Please "Copy & Save" some results first.');
                      
                      const trends = comps.map(m => {
                        const dateMatch = m.title.match(/(\d{2}\/\d{2}\/\d{4})/);
                        const date = dateMatch ? dateMatch[1] : new Date(m.date).toLocaleDateString('en-IN');
                        
                        const readyMatch = m.content.match(/Ready: .*?\*([\d,.]+)\*/);
                        const transMatch = m.content.match(/Transported: .*?\*([\d,.]+)\*/);
                        
                        return {
                          date,
                          ready: readyMatch ? parseFloat(readyMatch[1].replace(/,/g, '')) : 0,
                          trans: transMatch ? parseFloat(transMatch[1].replace(/,/g, '')) : 0,
                          id: m.id
                        };
                      }).sort((a, b) => {
                        const parseDate = (s) => {
                          const [d, m, y] = s.split('/').map(Number);
                          return new Date(y, m - 1, d);
                        };
                        return parseDate(a.date) - parseDate(b.date);
                      });

                      // Remove duplicate dates, keeping latest
                      const uniqueTrends = [];
                      const seenDates = new Set();
                      for (let i = trends.length - 1; i >= 0; i--) {
                        if (!seenDates.has(trends[i].date)) {
                          seenDates.add(trends[i].date);
                          uniqueTrends.unshift(trends[i]);
                        }
                      }

                      setComparisonResults({
                        isTrend: true,
                        dates: uniqueTrends.map(t => t.date),
                        rows: [{
                          name: 'District Total Progress Trend',
                          pcId: 'TOTAL',
                          metricsByDate: uniqueTrends.reduce((acc, t) => {
                            acc[t.date] = { p1: t.ready, p2: t.trans };
                            return acc;
                          }, {})
                        }]
                      });
                      setSelectedCompMetric('all');
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-black border border-indigo-100 hover:bg-indigo-100 transition-all shadow-sm"
                  >
                    📊 Analyze History Trend
                  </button>
                </div>

                <button onClick={async () => { setIsExportingPDF(true); try { await exportComparisonToPDF(comparisonResults, unitLabel, selectedCompMetric); } finally { setIsExportingPDF(false); } }} className="flex items-center gap-1.5 px-4 py-2 bg-navy-900 text-white rounded-xl text-xs font-bold hover:bg-navy-800 transition-all shadow-md active:scale-95">
                  {isExportingPDF ? <RefreshCw className="w-3 h-3 animate-spin" /> : <FileText className="w-4 h-4 text-orange-400" />} PDF Report
                </button>
              </div>

              <div className="overflow-x-auto border border-gray-100 rounded-2xl shadow-sm">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-navy-900 text-white">
                      <th className="p-4 w-10 border-b border-navy-800">क्र.</th>
                      <th onClick={() => handleCompSort('pcId')} className="p-4 cursor-pointer border-b border-navy-800 group">
                        Code <SortIcon k="pcId" />
                      </th>
                      <th onClick={() => handleCompSort('name')} className="p-4 cursor-pointer border-b border-navy-800 min-w-[200px]">
                        Name <SortIcon k="name" />
                      </th>
                      {comparisonResults.dates.map((date, idx) => (
                        <th key={idx} colSpan={selectedCompMetric === 'all' ? 2 : 1} className="p-4 text-center border-b border-navy-800 bg-navy-800 font-family-devanagari">
                          {date}
                        </th>
                      ))}
                    </tr>
                    {selectedCompMetric === 'all' && (
                      <tr className="bg-navy-800 text-white text-[9px]">
                        <th className="p-2 border-b border-navy-700"></th>
                        <th className="p-2 border-b border-navy-700"></th>
                        <th className="p-2 border-b border-navy-700"></th>
                        {comparisonResults.dates.map((_, idx) => (
                          <React.Fragment key={idx}>
                            <th className="p-2 text-center border-b border-navy-700 border-l border-navy-700 bg-navy-700/50">Ready</th>
                            <th className="p-2 text-center border-b border-navy-700 bg-navy-700/50">Trans.</th>
                          </React.Fragment>
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {sortedComparisonRows.map((r, i) => (
                      <tr key={r.pcId} className={`hover:bg-navy-50/30 transition-colors ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/30'}`}>
                        <td className="p-4 text-center text-gray-400 font-mono">{i + 1}</td>
                        <td className="p-4 font-mono font-bold text-navy-700">{r.pcId}</td>
                        <td className="p-4 font-bold text-navy-900">{r.name}</td>
                        {comparisonResults.dates.map((date, idx) => {
                          if (selectedCompMetric === 'all') {
                            const rVal = r.metricsByDate[date]?.p1 || 0;
                            const tVal = r.metricsByDate[date]?.p2 || 0;
                            const prevTDate = idx > 0 ? comparisonResults.dates[idx-1] : null;
                            const prevTVal = prevTDate ? (r.metricsByDate[prevTDate]?.p2 || 0) : null;
                            const tDiff = prevTVal !== null ? tVal - prevTVal : 0;

                            return (
                              <React.Fragment key={idx}>
                                <td className="p-4 border-l border-gray-100/50 bg-green-50/20">
                                  <div className="flex flex-col items-center">
                                    <span className="font-mono font-bold text-green-800 text-[12px]">{convertVal(rVal).toFixed(2)}</span>
                                  </div>
                                </td>
                                <td className="p-4 border-l border-gray-100/50">
                                  <div className="flex flex-col items-center">
                                    <span className="font-mono font-black text-navy-800 text-[12px]">{convertVal(tVal).toFixed(2)}</span>
                                    {idx > 0 && tDiff !== 0 && (
                                      <span className={`text-[9px] font-black mt-0.5 ${tDiff > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                        {tDiff > 0 ? `+${convertVal(tDiff).toFixed(2)}` : convertVal(tDiff).toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </React.Fragment>
                            );
                          }

                          const val = r.metricsByDate[date]?.[selectedCompMetric] || 0;
                          const prevDate = idx > 0 ? comparisonResults.dates[idx-1] : null;
                          const prevVal = prevDate ? (r.metricsByDate[prevDate]?.[selectedCompMetric] || 0) : null;
                          const diff = prevVal !== null ? val - prevVal : 0;
                          
                          return (
                            <td key={idx} className="p-4 border-l border-gray-100/50">
                              <div className="flex flex-col items-center">
                                <span className="font-mono font-black text-navy-800 text-[13px]">{convertVal(val).toFixed(2)}</span>
                                {idx > 0 && diff !== 0 && (
                                  <span className={`text-[9px] font-black mt-0.5 ${diff > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                    {diff > 0 ? `+${convertVal(diff).toFixed(2)}` : convertVal(diff).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  {sortedComparisonRows.length > 0 && (
                    <tfoot className="bg-navy-50/90 border-t-2 border-navy-200 font-bold text-navy-900">
                      <tr>
                        <td colSpan={3} className="p-4 text-xs font-extrabold font-family-devanagari">
                          कुल योग / Grand Total ({sortedComparisonRows.length} केंद्र)
                        </td>
                        {comparisonResults.dates.map((date, idx) => {
                          if (selectedCompMetric === 'all') {
                            const sumReady = sortedComparisonRows.reduce((s, r) => s + (r.metricsByDate[date]?.p1 || 0), 0);
                            const sumTrans = sortedComparisonRows.reduce((s, r) => s + (r.metricsByDate[date]?.p2 || 0), 0);
                            const prevDate = idx > 0 ? comparisonResults.dates[idx - 1] : null;
                            const prevTrans = prevDate ? sortedComparisonRows.reduce((s, r) => s + (r.metricsByDate[prevDate]?.p2 || 0), 0) : null;
                            const tDiff = prevTrans !== null ? sumTrans - prevTrans : 0;
                            return (
                              <React.Fragment key={idx}>
                                <td className="p-4 border-l border-gray-200 bg-green-50/40 text-center font-mono text-[12px] text-green-900">
                                  {convertVal(sumReady).toFixed(2)}
                                </td>
                                <td className="p-4 border-l border-gray-200 text-center">
                                  <div className="flex flex-col items-center">
                                    <span className="font-mono font-black text-navy-900 text-[12px]">{convertVal(sumTrans).toFixed(2)}</span>
                                    {idx > 0 && tDiff !== 0 && (
                                      <span className={`text-[9px] font-black mt-0.5 ${tDiff > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                                        {tDiff > 0 ? `+${convertVal(tDiff).toFixed(2)}` : convertVal(tDiff).toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </React.Fragment>
                            );
                          }
                          const sumVal = sortedComparisonRows.reduce((s, r) => s + (r.metricsByDate[date]?.[selectedCompMetric] || 0), 0);
                          const prevDate = idx > 0 ? comparisonResults.dates[idx - 1] : null;
                          const prevVal = prevDate ? sortedComparisonRows.reduce((s, r) => s + (r.metricsByDate[prevDate]?.[selectedCompMetric] || 0), 0) : null;
                          const diff = prevVal !== null ? sumVal - prevVal : 0;
                          return (
                            <td key={idx} className="p-4 border-l border-gray-200 text-center">
                              <div className="flex flex-col items-center">
                                <span className="font-mono font-black text-navy-900 text-[13px]">{convertVal(sumVal).toFixed(2)}</span>
                                {idx > 0 && diff !== 0 && (
                                  <span className={`text-[9px] font-black mt-0.5 ${diff > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                                    {diff > 0 ? `+${convertVal(diff).toFixed(2)}` : convertVal(diff).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              
              <div className="mt-8 border-t border-gray-100 pt-8">
                 <div className="flex items-center justify-between mb-4">
                    <h4 className="text-xs font-black text-navy-900 uppercase tracking-widest">Comparison Summary Message</h4>
                     <button onClick={() => {
                       navigator.clipboard.writeText(generatedHindiMsg);
                       setIsComparisonCopied(true);
                       setTimeout(() => setIsComparisonCopied(false), 2000);
                       saveGeneratedMessage(
                         `Comparison Report (${comparisonResults.dates.join(' → ')})`,
                         generatedHindiMsg,
                         'comparison'
                       );
                     }} className="flex items-center gap-2 px-4 py-2 bg-navy-900 text-white rounded-xl text-xs font-bold hover:bg-navy-800 transition-all active:scale-95 shadow-md">
                       {isComparisonCopied ? <><Check className="w-4 h-4 text-green-400" /> Copied &amp; Saved</> : <><Copy className="w-4 h-4" /> Copy &amp; Save</>}
                     </button>
                  </div>
                  <div className="bg-gray-50 p-6 rounded-2xl border border-gray-100 shadow-inner">
                    <pre className="whitespace-pre-wrap text-[13px] text-gray-800 font-medium leading-relaxed">{generatedHindiMsg}</pre>
                 </div>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'saved_messages' ? (
        <div className="space-y-6 fade-in">
           <div className="section-card bg-white p-5 border border-gray-100 rounded-3xl flex justify-between items-center">
              <div className="flex gap-3">
                 <input type="date" value={savedDateFilter} onChange={(e) => setSavedDateFilter(e.target.value)} className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold" />
                 <input type="text" placeholder="Search..." value={savedSearch} onChange={(e) => setSavedSearch(e.target.value)} className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold" />
              </div>
              <button onClick={() => { if (window.confirm('Clear all?')) { setSavedMessages([]); persistSavedMessages([]); } }} className="px-4 py-2 text-red-600 text-xs font-bold">Clear All</button>
           </div>
                      {filteredSavedMessages.length === 0 ? (
              <div className="py-24 text-center bg-gray-50/50 rounded-3xl border-2 border-dashed border-gray-200 fade-in">
                <MessageCircle className="w-12 h-12 text-gray-200 mx-auto mb-3" />
                <p className="text-sm font-black text-gray-500 mb-2">
                  {savedMessages.length === 0 ? 'कोई सुरक्षित संदेश नहीं / No Saved Messages' : 'कोई मिलान नहीं / No Matches'}
                </p>
                <p className="text-xs text-gray-400 max-w-xs mx-auto leading-relaxed">
                  {savedMessages.length === 0
                    ? 'Transport, AC Note या Comparison tab से संदेश Copy या WhatsApp करें — वह यहाँ सहेजा जाएगा।'
                    : 'अपनी खोज या दिनांक फ़िल्टर बदलें।'}
                </p>
              </div>
           ) : (
<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredSavedMessages.map((msg) => (
                 <div key={msg.id} className="section-card bg-white p-5 border border-gray-100 rounded-3xl hover:shadow-lg transition-all group flex flex-col h-full">
                    <div className="flex justify-between items-center mb-4">
                       <span className="px-2.5 py-1 bg-navy-50 text-navy-700 rounded-lg text-[9px] font-black uppercase tracking-wider border border-navy-100">{msg.tab}</span>
                       <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              window.open(`https://wa.me/?text=${encodeURIComponent(msg.content)}`, '_blank', 'noopener,noreferrer');
                            }}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                            title="Send via WhatsApp"
                          >
                             <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={() => {
                              navigator.clipboard?.writeText(msg.content);
                              alert('Message copied!');
                            }}
                            className="p-1.5 text-navy-500 hover:bg-navy-50 rounded-lg transition-colors"
                            title="Copy to clipboard"
                          >
                             <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={() => { 
                              if (window.confirm('Delete this message?')) {
                                const next = savedMessages.filter((m) => m.id !== msg.id); 
                                setSavedMessages(next); 
                                persistSavedMessages(next);
                              }
                            }} 
                            className="p-1.5 text-red-400 hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors"
                            title="Delete message"
                            aria-label="Delete message"
                          >
                            <RefreshCw className="w-3.5 h-3.5 rotate-45" />
                          </button>
                       </div>
                    </div>
                    <div className="flex-1">
                      <h4 className="text-xs font-black mb-1 text-navy-900 line-clamp-1">{msg.title || 'Saved Message'}</h4>
                      <p className="text-[9px] text-gray-400 font-bold mb-3">
                        {msg.date && !Number.isNaN(new Date(msg.date).getTime()) ? new Date(msg.date).toLocaleString('en-IN') : '—'}
                      </p>
                      <div className="bg-gray-50/80 p-4 rounded-xl max-h-[160px] overflow-auto border border-gray-100 shadow-inner group-hover:bg-white transition-colors">
                        <pre className="whitespace-pre-wrap text-[11px] text-gray-700 font-medium leading-relaxed">{msg.content}</pre>
                      </div>
                    </div>
                 </div>
              ))}
           </div>
           )}
        </div>
      ) : (
        <div className="section-card py-20 bg-gray-50/50 border-dashed border-2 border-gray-200 flex flex-col items-center justify-center text-center">
            <h3 className="text-lg font-bold text-navy-900 mb-1">Upload Data to Begin</h3>
            <p className="text-sm text-gray-500">Please upload Excel reports to generate professional alerts.</p>
        </div>
      )}
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #messenger-table, #messenger-table * { visibility: visible; }
          #messenger-table { position: absolute; left: 0; top: 0; width: 100% !important; border-collapse: collapse; }
          #messenger-table th, #messenger-table td { border: 1px solid black !important; padding: 6px !important; font-size: 9pt !important; }
          @page { margin: 10mm; size: auto; }
        }
      `}</style>
    </div>
  );
}
