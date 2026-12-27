import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCheck,
  Search,
  Upload,
  FileSpreadsheet,
  Phone,
  MessageCircle,
  ArrowUpDown,
  AlertTriangle,
  Warehouse,
  CheckCircle2,
  Scale,
  Copy,
  Check,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useSettings } from '../../hooks/useSettings.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { useHistoricalSnapshot, shouldShowAsOnPicker } from '../../hooks/useHistoricalSnapshot.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { normalizeCategoryDateYmd } from '../../utils/centerCategoryRegistry.js';
import { STAFF_DIRECTORY } from '../../constants/staffDirectory.js';
import { parseCenterTypeProcRows, shortCenterLabel, isProcNewerThanKms } from '../../utils/dashboardAnalytics.js';
import { parseExcelSmart } from '../../utils/excelParser.js';
import { extractQuantity, getCenterDetails } from '../../utils/dataExtraction.js';
import { parseNumber } from '../../utils/unitUtils.js';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { appendSavedMessage } from '../../utils/savedMessages.js';
import { fetchCachedJson } from '../../utils/jsonCache.js';
import { buildLastAcNoteGodownMap, resolveActiveSocietyGodownLabel } from '../../utils/societyTransportAnalytics.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

export function PendingAcNoteReport() {
  const { settings, setSettings } = useSettings();
  const { registry: centerRegistry, getProfile } = useCenterRegistry();
  const [asOnDate, setAsOnDate] = useState(() => normalizeCategoryDateYmd(new Date()));
  const {
    todayYmd,
    availableDates: snapshotDates,
    isHistoricalView,
    snapshotProcData,
    snapshotKmsReports,
  } = useHistoricalSnapshot(asOnDate);
  const showAsOnPicker = shouldShowAsOnPicker(centerRegistry, snapshotDates, todayYmd);
  const { data: procData, uploadedAt: procUploadedAt } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const [kmsReports, setKmsReports] = useState(null);
  const [scraperMeta, setScraperMeta] = useState(null);
  const [rawProcFallback, setRawProcFallback] = useState(null);
  const [societyTransportDb, setSocietyTransportDb] = useState(null);
  const [manual2dMap, setManual2dMap] = useState(new Map());
  const [manual2dFile, setManual2dFile] = useState('');

  const [levelFilter, setLevelFilter] = useState('all'); // 'all' | 'society' | 'godown'
  const [pendingOnly, setPendingOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState({ key: 'pendingAcQtl', dir: 'desc' });
  const [copiedWaGroup, setCopiedWaGroup] = useState(false);

  const fileInputRef = useRef(null);
  const reportRef = useRef(null);

  const unit = settings.unit || 'MT';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const mult = unit === 'MT' ? 0.1 : 1; // internal quantities are in Quintals (Qtl)
  const fmtQty = (qtl, dec = 2) =>
    (qtl * mult).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  useEffect(() => {
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/kms_reports.json`)
      .then((json) => {
        if (active && json) setKmsReports(json);
      });

    fetchCachedJson(`${BASE_PREFIX}/scraper/output/procurement_live.json`)
      .then((json) => {
        if (active && Array.isArray(json)) setRawProcFallback(json);
      });

    fetchCachedJson(`${BASE_PREFIX}/scraper/output/scraper_metadata.json`)
      .then((json) => {
        if (active && json) setScraperMeta(json);
      });

    fetchCachedJson(`${BASE_PREFIX}/scraper/output/society_transport_db.json`)
      .then((json) => {
        if (active && json) setSocietyTransportDb(json);
      });

    return () => { active = false; };
  }, []);

  // Auto-compute >2 calendar days pending AC note quantity from scraper data (all 7 days count)
  const auto2dMap = useMemo(() => {
    const map = new Map();
    const portal2dRows = kmsReports?.reports?.pending_ac_note_2d?.rows;
    if (Array.isArray(portal2dRows) && portal2dRows.length > 1) {
      for (const r of portal2dRows) {
        if (!Array.isArray(r)) continue;
        const pcMatch = r.join(' ').match(/\b(5\d{7})\b/);
        if (!pcMatch) continue;
        const qty = r
          .slice(1)
          .map((c) => parseNumber(c))
          .find((n) => Number.isFinite(n) && n > 0 && n !== Number(pcMatch[1]));
        if (qty > 0) map.set(pcMatch[1], (map.get(pcMatch[1]) || 0) + qty);
      }
      if (map.size > 0) return map;
    }

    const challans = societyTransportDb?.challans;
    if (!Array.isArray(challans) || challans.length === 0) return map;
    const refDate = asOnDate ? new Date(`${asOnDate}T00:00:00Z`) : new Date();
    for (const ch of challans) {
      const hasAc = Boolean(String(ch?.acNoteNo || '').trim()) || (Number(ch?.acceptedQtyQtl) || 0) > 0;
      if (hasAc || !ch?.transportDateIso) continue;
      const chDate = new Date(`${ch.transportDateIso}T00:00:00Z`);
      if (Number.isNaN(chDate.getTime())) continue;
      const ageDays = Math.floor((refDate - chDate) / 86400000);
      if (ageDays > 2) {
        const pcId = String(ch.pcId || '').trim();
        const qty = Number(ch.quantityQtl) || 0;
        if (pcId && qty > 0) map.set(pcId, (map.get(pcId) || 0) + qty);
      }
    }
    return map;
  }, [kmsReports, societyTransportDb, asOnDate]);

  const staffByPc = useMemo(() => {
    const map = new Map();
    STAFF_DIRECTORY.forEach((s) => map.set(String(s.pc_id).trim(), s));
    return map;
  }, []);

  const handleManual2dUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const { data } = parseExcelSmart(ev.target.result);
        const map = new Map();
        (data || []).forEach((row) => {
          const { code } = getCenterDetails(row);
          if (!code) return;
          const qtl = extractQuantity(row, ['pending', 'ac', 'not generated', 'लंबित', 'स्वीकृति', 'qty', 'quantity']);
          map.set(code, (map.get(code) || 0) + (qtl || 0));
        });
        setManual2dMap(map);
        setManual2dFile(file.name);
      } catch (err) {
        alert(`Failed to parse Excel file: ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const lastAcGodownMap = useMemo(
    () => buildLastAcNoteGodownMap(societyTransportDb?.challans),
    [societyTransportDb]
  );

  const { allRows, rows, levelBreakdown, totals, dataSourceLabel } = useMemo(() => {
    const effectiveKms = isHistoricalView && snapshotKmsReports ? snapshotKmsReports : kmsReports;
    const ctMap = parseCenterTypeProcRows(effectiveKms);

    // Fallback map from frm_rpt_Paddy_RecvTrns_accept_Dist.aspx (procurement_live.json)
    const fallbackMap = new Map();
    const fallbackSource = isHistoricalView && snapshotProcData
      ? snapshotProcData
      : (Array.isArray(rawProcFallback) && rawProcFallback.length > 0 ? rawProcFallback : procData);
    if (Array.isArray(fallbackSource)) {
      fallbackSource.forEach((r) => {
        if (!r) return;
        const code = Array.isArray(r) ? String(r[0] || '').trim() : String(r.center_code || r.pc_id || '').trim();
        if (!code) return;
        const procQtl = Array.isArray(r) ? parseNumber(r[2]) || 0 : parseNumber(r.total_quantity_qtl) || 0;
        const tcHcQtl = Array.isArray(r) ? parseNumber(r[6]) || 0 : parseNumber(r.transported_qtl) || 0;
        const acQtl = Array.isArray(r) ? parseNumber(r[9]) || 0 : parseNumber(r.ac_qtl) || 0;
        const rejectedQtl = Array.isArray(r) ? (parseNumber(r[12]) || parseNumber(r[13]) || 0) : parseNumber(r.rejected_qtl) || 0;
        const farmers = Array.isArray(r)
          ? parseInt(String(r[7] || '0').replace(/,/g, ''), 10) || 0
          : parseInt(r.total_farmers || 0, 10) || 0;
        fallbackMap.set(code, { procQtl, tcHcQtl, acQtl, rejectedQtl, farmers });
      });
    }

    const fallbackTs =
      Array.isArray(rawProcFallback) && rawProcFallback.length > 0
        ? (scraperMeta?.scraped_at || procUploadedAt)
        : procUploadedAt;
    const preferLiveProc =
      !isHistoricalView &&
      fallbackMap.size > 0 &&
      isProcNewerThanKms(fallbackTs, effectiveKms);

    const allCodes = new Set([
      ...Object.keys(CENTER_CATEGORIES).filter((id) => !id.startsWith('PROV-')),
      ...Object.keys(centerRegistry?.centres || {}),
      ...ctMap.keys(),
      ...fallbackMap.keys(),
    ]);
    const built = [];

    allCodes.forEach((pcId) => {
      const ct = ctMap.get(pcId);
      const fb = fallbackMap.get(pcId);
      const useFb = preferLiveProc && Boolean(fb);
      const mapped = CENTER_CATEGORIES[pcId];
      const staff = staffByPc.get(pcId) || null;
      const profile = getProfile(pcId, asOnDate);
      const isUnknownInRegistry = !mapped && !centerRegistry?.centres?.[pcId];

      // Authoritative category from Admin Registry on asOnDate (portalType fallback only for unmapped pcId)
      const resolvedCategory =
        isUnknownInRegistry && ct?.portalCategoriesPresent?.length === 1
          ? ct.portalCategoriesPresent[0]
          : profile.category;
      const portalType = resolvedCategory === 'godown' ? 'godown' : 'society';
      const procQtl = useFb ? fb.procQtl : (ct ? ct.procQtl : (fb?.procQtl || 0));
      const tcHcQtl = useFb ? fb.tcHcQtl : (ct ? ct.tcHcQtl : (fb?.tcHcQtl || 0));
      const acQtl = useFb ? fb.acQtl : (ct ? ct.acQtl : (fb?.acQtl || 0));
      const rejectedQtl = useFb ? fb.rejectedQtl : (ct ? ct.rejectedQtl : (fb?.rejectedQtl || 0));
      const farmers = ct ? ct.farmers : (fb?.farmers || 0);

      // Pending AC Note = TC/HC Quantity - AC Quantity (for both Society & Godown levels)
      const pendingAcQtl = Math.max(0, tcHcQtl - acQtl);
      const pendingPct = tcHcQtl > 0 ? (pendingAcQtl / tcHcQtl) * 100 : 0;
      const pending2dQtl = manual2dFile ? (manual2dMap.get(pcId) || 0) : (auto2dMap.get(pcId) || 0);

      const name = (profile.name !== pcId ? profile.name : '') || mapped?.name || staff?.center_name || pcId;
      built.push({
        pcId,
        name,
        shortName: shortCenterLabel(name, pcId),
        portalType,
        portalTypeHindi: portalType === 'godown' ? 'गोदाम स्तरीय' : 'सोसाइटी मुख्य.',
        isConverted: profile.isConvertedAtDate,
        isPortalSplit: Boolean(ct?.isPortalSplit),
        portalCategoriesPresent: ct?.portalCategoriesPresent || [],
        godown:
          portalType === 'society'
            ? resolveActiveSocietyGodownLabel(
                profile.mappedGodowns?.length ? profile.mappedGodowns : mapped?.mappedGodowns,
                lastAcGodownMap.get(pcId),
                profile.godown || mapped?.godown || staff?.location || '—'
              )
            : (profile.godown || mapped?.godown || staff?.location || '—'),
        tehsil: staff?.tehsil || (pcId.startsWith('PROV') ? 'Ghoradongri' : 'Betul'),
        staff,
        farmers,
        procQtl,
        tcHcQtl,
        acQtl,
        pendingAcQtl,
        rejectedQtl,
        pendingPct,
        pending2dQtl,
      });
    });

    const filtered = built.filter((r) => {
      if (levelFilter !== 'all' && r.portalType !== levelFilter) return false;
      if (pendingOnly && r.pendingAcQtl <= 0) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${r.pcId} ${r.name} ${r.godown} ${r.tehsil} ${r.staff?.manager || ''} ${r.staff?.godown_surveyor || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const { key, dir } = sortBy;
      if (key === 'name' || key === 'pcId' || key === 'portalType') {
        const cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
        return dir === 'asc' ? cmp : -cmp;
      }
      const diff = (a[key] ?? 0) - (b[key] ?? 0);
      return dir === 'asc' ? diff : -diff;
    });

    const calcSum = (list) => {
      const s = list.reduce(
        (acc, r) => {
          acc.centers += 1;
          if (r.pendingAcQtl > 0) acc.pendingCenters += 1;
          acc.procQtl += r.procQtl;
          acc.tcHcQtl += r.tcHcQtl;
          acc.acQtl += r.acQtl;
          acc.pendingAcQtl += r.pendingAcQtl;
          acc.rejectedQtl += r.rejectedQtl;
          acc.pending2dQtl += r.pending2dQtl;
          return acc;
        },
        { centers: 0, pendingCenters: 0, procQtl: 0, tcHcQtl: 0, acQtl: 0, pendingAcQtl: 0, rejectedQtl: 0, pending2dQtl: 0 }
      );
      s.pendingPct = s.tcHcQtl > 0 ? (s.pendingAcQtl / s.tcHcQtl) * 100 : 0;
      return s;
    };

    const levelBreakdown = [
      { type: 'society', label: 'सोसाइटी मुख्य. (Society)', ...calcSum(built.filter((r) => r.portalType === 'society')) },
      { type: 'godown', label: 'गोदाम स्तरीय (Godown)', ...calcSum(built.filter((r) => r.portalType === 'godown')) },
    ];

    return {
      allRows: built,
      rows: filtered,
      levelBreakdown,
      totals: calcSum(filtered),
      dataSourceLabel: preferLiveProc
        ? `Live: Paddy_RecvTrns_accept_Dist (${fallbackMap.size} centers — newer than kms_reports)`
        : ctMap.size > 0
        ? `Live: CenterTypeWise_procurD (${ctMap.size} centers)`
        : fallbackMap.size > 0
        ? `Fallback: Paddy_RecvTrns_accept_Dist (${fallbackMap.size} centers)`
        : 'No live AC data synced yet',
    };
  }, [kmsReports, rawProcFallback, procData, procUploadedAt, scraperMeta, staffByPc, manual2dMap, manual2dFile, auto2dMap, lastAcGodownMap, levelFilter, pendingOnly, searchQuery, sortBy, centerRegistry, getProfile, asOnDate, isHistoricalView, snapshotProcData, snapshotKmsReports]);

  const toggleSort = (key) => {
    setSortBy((prev) => (prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }));
  };

  const handleExportExcel = () => {
    if (rows.length === 0) return;
    const sheetRows = rows.map((r) => ({
      'PC ID': r.pcId,
      'Center Name': r.name,
      'Portal Level': r.portalTypeHindi,
      'Mapped Godown': r.godown,
      [`Procured (${unitLabel})`]: Number((r.procQtl * mult).toFixed(2)),
      [`TC/HC Qty (${unitLabel})`]: Number((r.tcHcQtl * mult).toFixed(2)),
      [`AC Note Qty (${unitLabel})`]: Number((r.acQtl * mult).toFixed(2)),
      [`Pending AC (${unitLabel})`]: Number((r.pendingAcQtl * mult).toFixed(2)),
      [`Rejected (${unitLabel})`]: Number((r.rejectedQtl * mult).toFixed(2)),
      'Pending %': Number(r.pendingPct.toFixed(1)),
      [`>2 Days Pending (${unitLabel})`]: Number((r.pending2dQtl * mult).toFixed(2)),
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheetRows), 'Pending AC Note');
    XLSX.writeFile(wb, `Pending_AC_Note_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const getReportTimestamp = () => {
    const parseMetaDate = (raw) => {
      const m = String(raw || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (!m) return null;
      const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
      return Number.isNaN(d.getTime()) ? null : d;
    };
    const metaDt = parseMetaDate(scraperMeta?.scraped_at);
    const kmsDt = kmsReports?.scrapedAt ? new Date(kmsReports.scrapedAt) : null;
    const validKms = kmsDt && !Number.isNaN(kmsDt.getTime()) ? kmsDt : null;
    const dt =
      metaDt && validKms
        ? metaDt.getTime() >= validKms.getTime()
          ? metaDt
          : validKms
        : metaDt || validKms || new Date();
    return dt.toLocaleString('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const sendWhatsAppFollowup = (r) => {
    const mobile = r.staff?.godown_surveyor_mobile || r.staff?.manager_mobile;
    if (!mobile) return alert('No mobile number mapped for this center.');
    const person = r.staff?.godown_surveyor || r.staff?.manager || 'प्रभारी';
    const ts = getReportTimestamp();
    const lines = [
      '*अति आवश्यक: लंबित स्वीकृति पत्रक (Pending AC Note) सूचना*',
      `🕒 *अद्यतन समय:* ${ts} | 🌾 *खरीफ 2026-27 (धान)*`,
      '',
      `नमस्ते *${person}* जी,`,
      '',
      'आपके उपार्जन केंद्र पर *TC/HC* के विरुद्ध *स्वीकृति पत्रक (AC Note)* जारी होना शेष है:',
      '',
      `🏢 *केंद्र:* \`${r.pcId}\` - ${r.shortName}`,
      `🏷️ *केंद्र स्तर:* ${r.portalTypeHindi}`,
      `🏬 *टैग गोदाम:* ${r.godown || '—'}`,
      '',
      `📊 *मात्रा विवरण (${unitLabel}):*`,
      `• कुल TC/HC मात्रा: *${fmtQty(r.tcHcQtl)} ${unitLabel}*`,
      `• जारी AC Note: *${fmtQty(r.acQtl)} ${unitLabel}*`,
      `• ⚠️ *लंबित AC Note:* *${fmtQty(r.pendingAcQtl)} ${unitLabel}* (*${r.pendingPct.toFixed(1)}%*)`,
    ];
    if (r.rejectedQtl > 0) {
      lines.push(`• अस्वीकृत (Rejected): ${fmtQty(r.rejectedQtl)} ${unitLabel}`);
    }
    if (r.pending2dQtl > 0) {
      lines.push(`• ⏳ *2 दिन से अधिक लंबित:* *${fmtQty(r.pending2dQtl)} ${unitLabel}*`);
    }
    lines.push(
      '',
      '👉 *निर्देश:* कृपया आज ही ई-उपार्जन पोर्टल पर शेष स्वीकृति पत्रक (AC Note) जारी कराना सुनिश्चित करें एवं अद्यतन स्थिति से अवगत कराएं।',
      '',
      'सादर,',
      '*जिला उपार्जन नियंत्रण कक्ष*',
    );
    const text = lines.join('\n');
    appendSavedMessage({
      title: `Pending AC: ${r.pcId} ${r.shortName}`,
      content: text,
      tab: 'pendingac',
    });
    window.open(`https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const shortGodownLabel = (name) => {
    const raw = String(name || '').trim();
    if (!raw || raw === '—') return '';
    const cleaned = raw
      .replace(/म\.?प्र\.?\s*वेयर\s*हाउसिंग\s*(एवं|एण्ड)?\s*लॉ?जिस्टिक्स\s*(कार्पोरेशन|गोदाम)?/gi, 'MPWLC')
      .replace(/एमपी\s*डब्ल्यूएलसी\s*गोदाम\s*परिसर/gi, 'MPWLC')
      .replace(/वेयर\s*हाउसिंग/gi, 'वे.हा.')
      .replace(/वेयरहाउस/gi, 'वे.हा.')
      .replace(/वे०हा०/gi, 'वे.हा.')
      .replace(/गोदाम\s*क्र\.?/gi, 'गोदाम')
      .replace(/\(बैतूल\)/g, '')
      .replace(/,\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const out = cleaned || raw;
    return out.length > 26 ? `${out.slice(0, 25).trim()}…` : out;
  };

  const handleCopyGroupWhatsApp = async () => {
    const ts = getReportTimestamp();
    const godownPending = allRows
      .filter((r) => r.portalType === 'godown' && r.pendingAcQtl > 0)
      .sort((a, b) => b.pendingAcQtl - a.pendingAcQtl);
    const societyPending = allRows
      .filter((r) => r.portalType === 'society' && r.pendingAcQtl > 0)
      .sort((a, b) => b.pendingAcQtl - a.pendingAcQtl);

    const gTotal = godownPending.reduce((s, r) => s + r.pendingAcQtl, 0);
    const sTotal = societyPending.reduce((s, r) => s + r.pendingAcQtl, 0);
    const grandTotal = gTotal + sTotal;
    const totalPendingCenters = godownPending.length + societyPending.length;

    const lines = [
      '📢 *जिला स्तरीय समीक्षा: लंबित स्वीकृति पत्रक (Pending AC Note)*',
      `🕒 *अद्यतन समय:* ${ts} | 🌾 *खरीफ 2026-27*`,
      '',
      'समस्त केंद्र प्रभारी कृपया ध्यान दें—',
      '',
      'ई-उपार्जन पोर्टल की अद्यतन रिपोर्ट के अनुसार निम्नलिखित केंद्रों पर *TC/HC* के विरुद्ध *स्वीकृति पत्रक (AC Note)* जारी होना लंबित है:',
      '',
      '🏬 *1. गोदाम स्तरीय केंद्र (Pending AC):*',
      ...(godownPending.length
        ? godownPending.map((r, i) => {
            const gShort = shortGodownLabel(r.godown);
            return `${i + 1}. \`${r.pcId}\` ${r.shortName}${gShort ? ` [${gShort}]` : ''} — *लंबित:* ${fmtQty(r.pendingAcQtl)} ${unitLabel}`;
          })
        : ['• कोई लंबित प्रकरण नहीं']),
      `*(कुल गोदाम स्तरीय लंबित: ${fmtQty(gTotal)} ${unitLabel})*`,
      '',
      '🚛 *2. सोसाइटी मुख्य. केंद्र (Pending AC):*',
      ...(societyPending.length
        ? societyPending.map((r, i) => {
            const gShort = shortGodownLabel(r.godown);
            return `${i + 1}. \`${r.pcId}\` ${r.shortName}${gShort ? ` [${gShort}]` : ''} — *लंबित:* ${fmtQty(r.pendingAcQtl)} ${unitLabel}`;
          })
        : ['• कोई लंबित प्रकरण नहीं']),
      `*(कुल सोसाइटी स्तरीय लंबित: ${fmtQty(sTotal)} ${unitLabel})*`,
      '',
      '⚠️ *विशेष निर्देश:*',
      '• *2 दिवस से अधिक लंबित* सभी प्रकरणों का आज ही प्राथमिकता से निराकरण करें।',
      '• किसी तकनीकी या गुणवत्ता (FAQ) त्रुटि/लंबित गुणवत्ता परिक्षण की स्थिति में तत्काल जिला कार्यालय को सूचित करें।',
      '',
      `📊 *कुल जिला लंबित (Total Pendency):* *${fmtQty(grandTotal)} ${unitLabel}* (${totalPendingCenters} केंद्र)`,
    ];

    const text = lines.join('\n');
    appendSavedMessage({
      title: `Pending AC Group Summary (${totalPendingCenters} centers)`,
      content: text,
      tab: 'pendingac',
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWaGroup(true);
      setTimeout(() => setCopiedWaGroup(false), 2500);
    } catch {
      alert('Clipboard copy failed. Please allow clipboard permission.');
    }
  };

  return (
    <div className="module-page fade-in" ref={reportRef} id="module-pending-ac">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-pdf print:hidden">
        <div>
          <h2 className="text-xl font-bold text-[var(--soft-text)] font-family-devanagari">
            लंबित स्वीकृति पत्रक रिपोर्ट (Pending AC Note = TC/HC − AC)
          </h2>
          <p className="text-xs text-[var(--soft-muted)] mt-0.5">
            {dataSourceLabel}
            {kmsReports?.scrapedAt ? ` • Updated ${new Date(kmsReports.scrapedAt).toLocaleString('en-IN')}` : ''}
            {manual2dFile ? ` • >2d Override: ${manual2dFile}` : auto2dMap.size > 0 ? ' • >2d Pending: Auto (Scraper)' : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleManual2dUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--soft-bg)] text-slate-600 text-xs font-semibold border border-[rgba(209,217,230,0.7)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:-translate-y-0.5 transition-all"
            title="Optional manual Excel override for >2 Days Pending AC Note"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{manual2dFile ? 'Override >2d Excel' : 'Override >2d (Opt.)'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopyGroupWhatsApp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold shadow-sm transition-colors"
            title="Copy District Group WhatsApp Message (1-Click)"
          >
            {copiedWaGroup ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedWaGroup ? 'Copied WA Msg!' : 'Copy WA Group'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <ExportActions targetRef={reportRef} filename="pending_ac_note_report" title="Pending AC Note Report (TC/HC - AC)" />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KPICard
          accent="blue"
          titleHindi="कुल TC/HC मात्रा (प्राप्त)"
          titleEnglish="Total TC/HC Quantity"
          value={`${fmtQty(totals.tcHcQtl)} ${unitLabel}`}
          icon={Warehouse}
          subValue={`Procured: ${fmtQty(totals.procQtl)} ${unitLabel} (${totals.procQtl > 0 ? ((totals.tcHcQtl / totals.procQtl) * 100).toFixed(1) : '0.0'}% lifted)`}
        />
        <KPICard
          accent="emerald"
          titleHindi="जारी स्वीकृति पत्रक (AC)"
          titleEnglish="AC Note Issued"
          value={`${fmtQty(totals.acQtl)} ${unitLabel}`}
          icon={CheckCircle2}
          subValue={`${totals.tcHcQtl > 0 ? ((totals.acQtl / totals.tcHcQtl) * 100).toFixed(1) : '0.0'}% of TC/HC accepted`}
        />
        <KPICard
          accent="amber"
          titleHindi="लंबित स्वीकृति पत्रक (Pending AC)"
          titleEnglish="Pending AC (TC/HC − AC)"
          value={`${fmtQty(totals.pendingAcQtl)} ${unitLabel}`}
          icon={AlertTriangle}
          alert={totals.pendingAcQtl > 0 ? 'warning' : 'ok'}
          subValue={`${totals.pendingCenters}/${totals.centers} centers pending (${totals.pendingPct.toFixed(1)}%)`}
          onClick={() => setPendingOnly((v) => !v)}
        />
        <KPICard
          accent="navy"
          titleHindi="अस्वीकृत मात्रा (Rejected)"
          titleEnglish="Rejected & >2d Pending"
          value={`${fmtQty(totals.rejectedQtl)} ${unitLabel}`}
          icon={Scale}
          subValue={
            manual2dFile
              ? `>2d Override: ${fmtQty(totals.pending2dQtl)} ${unitLabel}`
              : auto2dMap.size > 0
                ? `>2d (Scraper): ${fmtQty(totals.pending2dQtl)} ${unitLabel}`
                : `${totals.tcHcQtl > 0 ? ((totals.rejectedQtl / totals.tcHcQtl) * 100).toFixed(2) : '0.00'}% of TC/HC • Auto >2d from scraper`
          }
        />
      </div>

      {/* Society vs Godown Comparison (Grouped by Portal Center-Type) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {levelBreakdown.map((lv) => (
          <div key={lv.type} className="section-card !p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-[var(--soft-text)] font-family-devanagari">{lv.label}</span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                {lv.pendingCenters}/{lv.centers} Pending
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="well !p-2.5">
                <div className="text-[10px] text-[var(--soft-muted)] font-semibold">TC/HC</div>
                <div className="text-xs font-bold text-[#1D4ED8] mt-0.5 tabular-nums">{fmtQty(lv.tcHcQtl, 1)}</div>
              </div>
              <div className="well !p-2.5">
                <div className="text-[10px] text-[var(--soft-muted)] font-semibold">AC Issued</div>
                <div className="text-xs font-bold text-[var(--soft-green-text)] mt-0.5 tabular-nums">{fmtQty(lv.acQtl, 1)}</div>
              </div>
              <div className="well !p-2.5">
                <div className="text-[10px] text-[var(--soft-muted)] font-semibold">Pending AC</div>
                <div className="text-xs font-bold text-[var(--soft-orange-text)] mt-0.5 tabular-nums">{fmtQty(lv.pendingAcQtl, 1)}</div>
              </div>
              <div className="well !p-2.5">
                <div className="text-[10px] text-[var(--soft-muted)] font-semibold">Pending %</div>
                <div className="text-xs font-bold text-[var(--soft-text)] mt-0.5 tabular-nums">{lv.pendingPct.toFixed(1)}%</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="section-card !p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 no-pdf print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            {[
              { id: 'all', label: 'All Levels' },
              { id: 'society', label: 'सोसाइटी मुख्य.' },
              { id: 'godown', label: 'गोदाम स्तरीय' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLevelFilter(opt.id)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors font-family-devanagari ${
                  levelFilter === opt.id ? 'bg-[#2563EB] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPendingOnly((v) => !v)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
              pendingOnly
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {pendingOnly ? 'Pending > 0 Only ✓' : 'Show Pending Only'}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {showAsOnPicker && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs">
              <span className="text-[11px] font-semibold text-slate-500">As On:</span>
              <input
                type="date"
                value={asOnDate}
                onChange={(e) => setAsOnDate(e.target.value || todayYmd)}
                className="text-xs font-semibold text-slate-700 bg-transparent outline-none"
              />
              {isHistoricalView && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                  Snapshot
                </span>
              )}
            </div>
          )}
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200" role="group" aria-label="Quantity unit">
            {['MT', 'Qtl'].map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setSettings({ unit: u })}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  unit === u ? 'bg-[#2563EB] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search center / PC ID / godown..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#2563EB]"
            />
          </div>
        </div>
      </div>

      {/* Center-wise Pending AC Note Table */}
      <div className="section-card p-0 overflow-hidden">
        <div className="table-container max-h-[540px]">
          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="text-left cursor-pointer" onClick={() => toggleSort('pcId')}>
                  PC ID / Center <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-left cursor-pointer" onClick={() => toggleSort('portalType')}>
                  Portal Type <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-left">Mapped Godown</th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('procQtl')}>
                  Procured ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('tcHcQtl')}>
                  TC/HC ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('acQtl')}>
                  AC Note ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('pendingAcQtl')}>
                  Pending AC ({unitLabel}) <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('rejectedQtl')}>
                  Rejected <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                <th className="text-right cursor-pointer" onClick={() => toggleSort('pendingPct')}>
                  Pending % <ArrowUpDown className="w-3 h-3 inline ml-0.5 opacity-60" />
                </th>
                {(manual2dFile || auto2dMap.size > 0) && (
                  <th className="text-right cursor-pointer" onClick={() => toggleSort('pending2dQtl')}>
                    {manual2dFile ? '>2d Excel' : '>2d (Scraper)'}
                  </th>
                )}
                <th className="text-center sticky right-0 z-30 bg-navy-900 text-white shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.25)] no-pdf print:hidden">Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const mobile = r.staff?.godown_surveyor_mobile || r.staff?.manager_mobile;
                return (
                  <tr key={r.pcId} className={r.pendingAcQtl > 0 ? 'bg-orange-50/35' : ''}>
                    <td>
                      <div className="font-mono text-xs font-bold text-navy-900">{r.pcId}</div>
                      <div className="text-xs font-medium text-slate-700 font-family-devanagari max-w-[210px] truncate" title={r.name}>
                        {r.shortName}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-family-devanagari ${
                          r.portalType === 'godown'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {r.portalTypeHindi}
                        </span>
                        {r.isPortalSplit && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-cyan-100 text-cyan-800" title="Merged across Godown & Society portal tables">
                            G+S Split
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-xs text-slate-600 font-family-devanagari max-w-[180px] truncate" title={r.godown}>
                      {r.godown}
                    </td>
                    <td className="text-right text-xs tabular-nums">{fmtQty(r.procQtl)}</td>
                    <td className="text-right text-xs font-semibold text-[#1D4ED8] tabular-nums">{fmtQty(r.tcHcQtl)}</td>
                    <td className="text-right text-xs font-semibold text-[#15803D] tabular-nums">{fmtQty(r.acQtl)}</td>
                    <td className={`text-right text-xs font-bold tabular-nums ${r.pendingAcQtl > 0 ? 'text-[#C2410C]' : 'text-slate-400'}`}>
                      {fmtQty(r.pendingAcQtl)}
                    </td>
                    <td className={`text-right text-xs tabular-nums ${r.rejectedQtl > 0 ? 'text-red-700 font-bold' : 'text-slate-400'}`}>
                      {fmtQty(r.rejectedQtl)}
                    </td>
                    <td className={`text-right text-xs font-semibold tabular-nums ${r.pendingPct > 25 ? 'text-[#C2410C]' : 'text-slate-600'}`}>
                      {r.pendingPct.toFixed(1)}%
                    </td>
                    {(manual2dFile || auto2dMap.size > 0) && (
                      <td className="text-right text-xs font-semibold text-amber-800 tabular-nums">
                        {r.pending2dQtl > 0 ? fmtQty(r.pending2dQtl) : '—'}
                      </td>
                    )}
                    <td className="text-center sticky right-0 bg-white shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)] no-pdf print:hidden">
                      <div className="inline-flex items-center gap-1">
                        {mobile ? (
                          <>
                            <a
                              href={`tel:+91${mobile}`}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                              title={`Call ${r.staff?.godown_surveyor || r.staff?.manager || ''} (${mobile})`}
                              aria-label={`Call ${r.shortName}`}
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => sendWhatsAppFollowup(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                              title="Send WhatsApp AC Note Follow-up"
                              aria-label={`WhatsApp ${r.shortName}`}
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WA</span>
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold text-xs text-navy-900">
                <td colSpan={3} className="px-3.5 py-2.5">TOTAL ({totals.centers} Centers)</td>
                <td className="text-right px-3.5 py-2.5 tabular-nums">{fmtQty(totals.procQtl)}</td>
                <td className="text-right px-3.5 py-2.5 text-[#1D4ED8] tabular-nums">{fmtQty(totals.tcHcQtl)}</td>
                <td className="text-right px-3.5 py-2.5 text-[#15803D] tabular-nums">{fmtQty(totals.acQtl)}</td>
                <td className="text-right px-3.5 py-2.5 text-[#C2410C] tabular-nums">{fmtQty(totals.pendingAcQtl)}</td>
                <td className="text-right px-3.5 py-2.5 tabular-nums">{fmtQty(totals.rejectedQtl)}</td>
                <td className="text-right px-3.5 py-2.5 tabular-nums">{totals.pendingPct.toFixed(1)}%</td>
                {(manual2dFile || auto2dMap.size > 0) && <td className="text-right px-3.5 py-2.5 tabular-nums">{fmtQty(totals.pending2dQtl)}</td>}
                <td className="no-pdf print:hidden" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
