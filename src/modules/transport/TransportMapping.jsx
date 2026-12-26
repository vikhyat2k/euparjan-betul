import React, { useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Search,
  MapPin,
  Scale,
  Warehouse,
  Download,
  UserCheck,
  ArrowRight,
  FileCheck,
  ArrowLeftRight,
  History,
  AlertTriangle,
  UploadCloud,
  Calendar,
  Ban,
} from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { STAFF_DIRECTORY, SPECIAL_SURVEYORS } from '../../constants/staffDirectory.js';
import { useReportData } from '../../hooks/useReportData.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { KPICard } from '../../components/ui/KPICard.jsx';
import {
  extractTransportDb,
  buildGodownDepositMetrics,
  buildLastAcNoteGodownMap,
  resolveActiveMappedGodowns,
  resolveCanonicalGodownKey,
  formatQuantityValue,
} from '../../utils/societyTransportAnalytics.js';
import { parseCenterTypeProcRows } from '../../utils/dashboardAnalytics.js';
import {
  resolveCenterCategoryAtDate,
  detectPortalCategoryDiscrepancies,
  normalizeCategoryDateYmd,
} from '../../utils/centerCategoryRegistry.js';
import { CenterConversionModal, VoidTransitionModal } from './CenterConversionModal.jsx';
import { fetchCachedJson } from '../../utils/jsonCache.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function findDepositSurveyor(godownName) {
  const n = String(godownName || '').replace(/[\u200c\u200d]/g, '');
  const lower = n.toLowerCase();
  if (n.includes('पूर्वी') || lower.includes('purvi')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-1');
  if (n.includes('ओम सतीश') || lower.includes('shatish') || lower.includes('satish')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-2');
  }
  if (n.includes('गुप्ता') || lower.includes('gupta')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-3');
  if (n.includes('बालाजी एग्रो') || n.includes('रातामाटी') || lower.includes('balaji agro')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-4');
  }
  return null;
}

export function TransportMapping({ embedded = false } = {}) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('society');
  const [unit, setUnit] = useState('MT');
  const [asOnDate, setAsOnDate] = useState(() => normalizeCategoryDateYmd(new Date()));
  const { data: procData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: syncedTransportRaw } = useReportData(REPORT_TYPES.SOCIETY_TRANSPORT);
  const {
    registry: centerRegistry,
    authConfigured,
    renderSyncConfigured,
    submitConversion,
    voidTransition,
    pushRegistryToRender,
  } = useCenterRegistry();
  const [kmsReports, setKmsReports] = useState(null);
  const [fallbackTransportRaw, setFallbackTransportRaw] = useState(null);
  const [conversionModalState, setConversionModalState] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [showPushAuth, setShowPushAuth] = useState(false);
  const [pushPin, setPushPin] = useState('');
  const [pushStatus, setPushStatus] = useState({ type: '', text: '' });
  const [pushingRender, setPushingRender] = useState(false);

  useEffect(() => {
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/kms_reports.json`)
      .then((json) => {
        if (active && json) setKmsReports(json);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (syncedTransportRaw) return;
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/society_transport_db.json`)
      .then((json) => {
        if (active && json) setFallbackTransportRaw(json);
      });
    return () => { active = false; };
  }, [syncedTransportRaw]);

  const transportDb = useMemo(
    () => extractTransportDb(syncedTransportRaw || fallbackTransportRaw),
    [syncedTransportRaw, fallbackTransportRaw]
  );

  const godownDeposits = useMemo(
    () => buildGodownDepositMetrics(transportDb.challans),
    [transportDb.challans]
  );

  const lastAcGodownMap = useMemo(
    () => buildLastAcNoteGodownMap(transportDb.challans),
    [transportDb.challans]
  );

  const [showPriorGodowns, setShowPriorGodowns] = useState(false);

  const liveByCode = useMemo(() => {
    const map = new Map();
    const r2tRows = kmsReports?.reports?.ready_to_transport?.rows;
    if (Array.isArray(r2tRows)) {
      r2tRows.forEach((r) => {
        if (!Array.isArray(r) || r.length < 8) return;
        const m = String(r[0] || '').trim().match(/(\d{8})$/);
        if (!m) return;
        const code = m[1];
        if (map.has(code)) return;
        map.set(code, {
          procuredMT: parseFloat(String(r[1] || '0').replace(/,/g, '')) || 0,
          bags: parseInt(String(r[3] || '0').replace(/,/g, ''), 10) || 0,
          farmers: parseInt(String(r[4] || '0').replace(/,/g, ''), 10) || 0,
          readyMT: parseFloat(String(r[7] || '0').replace(/,/g, '')) || 0,
        });
      });
    }
    if (Array.isArray(procData)) {
      procData.forEach((row) => {
        if (!row) return;
        const code = Array.isArray(row) ? String(row[0] || '').trim() : String(row.center_code || '').trim();
        if (!code || map.has(code)) return;
        const qtl = Array.isArray(row)
          ? parseFloat(String(row[2] || '0').replace(/,/g, '')) || 0
          : parseFloat(row.total_quantity_qtl || 0) || 0;
        map.set(code, { procuredMT: qtl / 10, bags: 0, farmers: 0, readyMT: 0 });
      });
    }
    return map;
  }, [kmsReports, procData]);

  const staffByCode = useMemo(() => {
    const map = new Map();
    STAFF_DIRECTORY.forEach((s) => map.set(s.pc_id, s));
    return map;
  }, []);

  const centerTypeLookup = useMemo(() => parseCenterTypeProcRows(kmsReports), [kmsReports]);

  const portalDiscrepancies = useMemo(
    () => detectPortalCategoryDiscrepancies(kmsReports, centerRegistry, asOnDate, CENTER_CATEGORIES),
    [kmsReports, centerRegistry, asOnDate]
  );

  const { societyCenters, godownCenters, centerByPcId, totalRoutes, societyR2T } = useMemo(() => {
    const soc = [];
    const gdn = [];
    const byId = new Map();
    let routes = 0;
    let socR2T = 0;

    const allCodes = new Set([
      ...Object.keys(CENTER_CATEGORIES).filter((id) => !id.startsWith('PROV-')),
      ...Object.keys(centerRegistry?.centres || {}),
      ...centerTypeLookup.keys(),
    ]);

    allCodes.forEach((pcId) => {
      const staticInfo = CENTER_CATEGORIES[pcId] || {};
      const resolved = resolveCenterCategoryAtDate(pcId, asOnDate, centerRegistry, CENTER_CATEGORIES);
      const ct = centerTypeLookup.get(pcId);
      const isUnknown = !CENTER_CATEGORIES[pcId] && !centerRegistry?.centres?.[pcId];
      const effectiveCategory =
        isUnknown && ct?.portalCategoriesPresent?.length === 1
          ? ct.portalCategoriesPresent[0]
          : resolved.category;

      const effectiveMapped =
        resolved.mappedGodowns && resolved.mappedGodowns.length > 0
          ? resolved.mappedGodowns
          : (staticInfo.mappedGodowns || []);
      const effectiveGodown = resolved.godown || staticInfo.godown || '';
      const centerName = (resolved.name !== pcId ? resolved.name : '') || staticInfo.name || pcId;

      const live = liveByCode.get(pcId) || { procuredMT: 0, bags: 0, farmers: 0, readyMT: 0 };
      const staff = staffByCode.get(pcId) || null;
      let totalSocAcceptedQtl = 0;
      let totalSocTcHcQtl = 0;
      (effectiveMapped || []).forEach((mg) => {
        const gKey = resolveCanonicalGodownKey(mg.name);
        const sg = godownDeposits.bySocietyGodown.get(`${pcId}|${gKey}`);
        if (sg) {
          totalSocAcceptedQtl += sg.acceptedQtl;
          totalSocTcHcQtl += sg.tcHcQtl;
        }
      });
      const { activeGodowns, priorGodowns, lastAcEntry } = resolveActiveMappedGodowns(
        effectiveMapped,
        effectiveCategory === 'society' ? lastAcGodownMap.get(pcId) : null
      );
      const entry = {
        pcId,
        name: centerName,
        category: effectiveCategory,
        initialCategory: resolved.initialCategory,
        isConvertedAtDate: resolved.isConvertedAtDate,
        activeTransition: resolved.activeTransition,
        conversionHistory: resolved.history,
        godown: effectiveGodown,
        mappedGodowns: effectiveCategory === 'society' ? activeGodowns : effectiveMapped,
        priorGodowns: effectiveCategory === 'society' ? priorGodowns : [],
        lastAcEntry: effectiveCategory === 'society' ? lastAcEntry : null,
        isPortalSplit: Boolean(ct?.isPortalSplit),
        portalCategoriesPresent: ct?.portalCategoriesPresent || [],
        live,
        staff,
        totalSocAcceptedQtl,
        totalSocTcHcQtl,
      };
      byId.set(pcId, entry);
      if (effectiveCategory === 'society') {
        soc.push(entry);
        routes += activeGodowns.length;
        socR2T += live.readyMT;
      } else {
        gdn.push(entry);
      }
    });

    return {
      societyCenters: soc,
      godownCenters: gdn,
      centerByPcId: byId,
      totalRoutes: routes,
      societyR2T: socR2T,
    };
  }, [centerRegistry, asOnDate, centerTypeLookup, liveByCode, staffByCode, godownDeposits.bySocietyGodown, lastAcGodownMap]);

  const transitionsChrono = useMemo(() => {
    return [...(centerRegistry?.transitions || [])].sort((a, b) =>
      String(b.effectiveDate || '').localeCompare(String(a.effectiveDate || '')) ||
      String(b.recordedAt || '').localeCompare(String(a.recordedAt || ''))
    );
  }, [centerRegistry?.transitions]);

  const filteredTransitions = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return transitionsChrono;
    return transitionsChrono.filter((t) =>
      `${t.pcId} ${t.centerName} ${t.previousCategory} ${t.newCategory} ${t.reason} ${t.relatedGodown || ''} ${t.authorizedBy} ${t.authorizationRef}`
        .toLowerCase()
        .includes(kw)
    );
  }, [transitionsChrono, search]);

  const activeTransitionCount = useMemo(
    () => (centerRegistry?.transitions || []).filter((t) => t.status !== 'voided').length,
    [centerRegistry?.transitions]
  );

  const q = search.trim().toLowerCase();

  const filteredGodownDeposits = useMemo(() => {
    if (!q) return godownDeposits.byGodown;
    return godownDeposits.byGodown.filter(
      (g) =>
        g.godownName.toLowerCase().includes(q) ||
        g.portalGodownNames.some((n) => n.toLowerCase().includes(q)) ||
        g.societies.some((s) => s.toLowerCase().includes(q))
    );
  }, [godownDeposits.byGodown, q]);

  const filteredSociety = useMemo(() => {
    if (!q) return societyCenters;
    return societyCenters.filter(
      (c) =>
        c.pcId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.mappedGodowns || []).some(
          (g) => g.name.toLowerCase().includes(q) || g.godownId.includes(q) || g.weighbridge.toLowerCase().includes(q)
        )
    );
  }, [societyCenters, q]);

  const filteredGodown = useMemo(() => {
    if (!q) return godownCenters;
    return godownCenters.filter(
      (c) =>
        c.pcId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.godown || '').toLowerCase().includes(q)
    );
  }, [godownCenters, q]);

  const uLabel = unit;
  const qtyFactor = unit === 'MT' ? 1 : 10;

  const handleExportCsv = () => {
    const esc = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    if (tab === 'history') {
      const headers = [
        'Sr_No', 'Transition_ID', 'PC_ID', 'Center_Name', 'Previous_Type', 'New_Type',
        'Effective_Date', 'Related_Godown', 'Reason', 'Remarks', 'Authorized_By',
        'Order_Ref', 'Recorded_At', 'Status', 'Void_Reason',
      ];
      const hRows = filteredTransitions.map((t, idx) =>
        [
          idx + 1, t.id, t.pcId, t.centerName, t.previousCategory, t.newCategory,
          t.effectiveDate, t.relatedGodown, t.reason, t.remarks, t.authorizedBy,
          t.authorizationRef, t.recordedAt, t.status, t.voidInfo?.voidReason || '',
        ].map(esc).join(',')
      );
      const csv = '\uFEFF' + [headers.join(','), ...hRows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KMS_2026_27_Center_Category_Audit_${asOnDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const headers = [
      'PC_ID',
      'Type',
      'Center_Name',
      'Mapped_Godown_ID',
      'Mapped_Godown',
      'Distance_KM',
      'Weighbridge',
      `Procured_${uLabel}`,
      `R2T_${uLabel}`,
      `TC_HC_Sent_${uLabel}`,
      `Deposited_Accepted_${uLabel}`,
    ];
    const rows = [];
    societyCenters.forEach((c) => {
      if (c.mappedGodowns && c.mappedGodowns.length > 0) {
        c.mappedGodowns.forEach((g) => {
          const gKey = resolveCanonicalGodownKey(g.name);
          const sg = godownDeposits.bySocietyGodown.get(`${c.pcId}|${gKey}`);
          rows.push([
            c.pcId,
            'Society',
            c.name,
            g.godownId,
            g.name,
            g.distanceKm,
            g.weighbridge,
            (c.live.procuredMT * qtyFactor).toFixed(2),
            (c.live.readyMT * qtyFactor).toFixed(2),
            sg ? formatQuantityValue(sg.tcHcQtl, unit).toFixed(2) : '0.00',
            sg ? formatQuantityValue(sg.acceptedQtl, unit).toFixed(2) : '0.00',
          ].map(esc).join(','));
        });
      } else {
        rows.push([
          c.pcId,
          'Society',
          c.name,
          '',
          'Pending Mapping',
          '',
          '',
          (c.live.procuredMT * qtyFactor).toFixed(2),
          (c.live.readyMT * qtyFactor).toFixed(2),
          '0.00',
          '0.00',
        ].map(esc).join(','));
      }
    });
    godownCenters.forEach((c) => {
      rows.push([
        c.pcId,
        'Godown',
        c.name,
        '',
        c.godown || '',
        0,
        'Self',
        (c.live.procuredMT * qtyFactor).toFixed(2),
        (c.live.readyMT * qtyFactor).toFixed(2),
        '0.00',
        '0.00',
      ].map(esc).join(','));
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KMS_2026_27_Transport_Mapping_Betul_${unit}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={embedded ? 'space-y-5' : 'module-page fade-in space-y-5'}>
      {/* Executive Header (Soft-UI Portal Theme) */}
      <div className="section-card border-l-4 border-l-navy-600 !p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-9 h-9 rounded-xl bg-navy-50 text-navy-700 border border-navy-100 flex items-center justify-center flex-shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-bold text-navy-900 tracking-tight font-family-devanagari">
                परिवहन मेपिंग प्लान — Transport Mapping Plan
              </h1>
              <span className="px-2.5 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-full">
                प्रथम चक्र • KMS 2026-27
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Society-to-Godown Tagging, Distance (KM), Weighbridges, Live R2T &amp; Godown-Wise स्वीकृत मात्रा (Deposited Quantity)
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 rounded-xl border border-slate-200 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold text-slate-500">Category As On:</span>
              <input
                type="date"
                value={asOnDate}
                onChange={(e) => setAsOnDate(e.target.value || normalizeCategoryDateYmd(new Date()))}
                className="text-xs font-bold text-navy-900 bg-transparent outline-none"
                title="View mapping & categories applicable on selected date"
              />
            </div>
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export Mapping CSV
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip (Portal KPICard Theme) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KPICard
          accent="navy"
          titleHindi="समिति स्तरीय केंद्र"
          titleEnglish="Society Centers"
          value={societyCenters.length}
          icon={Warehouse}
          subValue={`${totalRoutes} Mapped Godown Routes`}
        />
        <KPICard
          accent="emerald"
          titleHindi="कुल स्वीकृत जमा (गोदाम)"
          titleEnglish="Godown Deposited (AC)"
          value={`${formatQuantityValue(godownDeposits.totalAcceptedQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={FileCheck}
          trendValue={`${godownDeposits.byGodown.length} Godowns`}
          subValue={`Sent (TC/HC): ${formatQuantityValue(godownDeposits.totalTcHcQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          subLabel={`Pending AC: ${formatQuantityValue(godownDeposits.totalPendingAcQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
        />
        <KPICard
          accent="amber"
          titleHindi="परिवहन हेतु लंबित स्टॉक"
          titleEnglish="Society Pending R2T"
          value={`${(societyR2T * qtyFactor).toFixed(2)} ${uLabel}`}
          icon={Truck}
          alert={societyR2T > 0 ? 'warning' : 'ok'}
          subValue="Ready at society waiting lift"
        />
        <KPICard
          accent="blue"
          titleHindi="टैग किए गोदाम मार्ग"
          titleEnglish="Mapped Routes"
          value={totalRoutes}
          icon={MapPin}
          subValue="Priority 1, 2 & 3 routes"
        />
        <KPICard
          accent="indigo"
          titleHindi="गोदाम स्तरीय केंद्र"
          titleEnglish="Godown-Level Centers"
          value={godownCenters.length}
          icon={Warehouse}
          subValue="Direct godown procurement"
        />
      </div>

      {/* Advisory Portal Discrepancy Banner (frm_rpt_CenterTypeWise_procurD.aspx) */}
      {portalDiscrepancies.length > 0 && (
        <div className="section-card !p-4 border-l-4 border-l-amber-500 bg-amber-50/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                eUparjan Portal Classification Change Detected ({portalDiscrepancies.length}) — Admin Verification Required
              </span>
            </div>
            <span className="text-[11px] text-amber-700 font-medium">
              Source: frm_rpt_CenterTypeWise_procurD.aspx (never auto-converted)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {portalDiscrepancies.map((d) => {
              const targetCenter = centerByPcId.get(d.pcId) || { pcId: d.pcId, name: d.centerName };
              return (
                <div key={d.pcId} className="p-3 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-navy-900 truncate font-family-devanagari">
                      <span className="font-mono mr-1.5">{d.pcId}</span>
                      {d.centerName}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Registry: <strong className="uppercase">{d.registryCategory}</strong> • Portal:{' '}
                      <strong className="uppercase text-amber-700">{d.portalTypes.join(' + ')}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setConversionModalState({
                        center: targetCenter,
                        prefillNewCategory: d.suggestedNewCategory,
                        portalObservedType: d.portalCategory,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0 transition-colors"
                  >
                    Verify &amp; Convert →
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Godown-Wise Deposited Quantity Summary (As per अनाज परिवहन एवं परिवहनकर्ता की जानकारी) */}
      <div className="section-card !p-0 overflow-hidden">
        <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-navy-900 font-family-devanagari flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-emerald-600" />
              गोदामवार धान जमा विवरण — कुल स्वीकृत मात्रा ({uLabel})
            </h2>
            <p className="text-[11px] text-slate-600">
              Source: अनाज परिवहन एवं परिवहनकर्ता की जानकारी • Uses portal &quot;गोदाम&quot; (right of अस्वीकृत मात्रा) for deposited paddy &amp; स्वीकृत मात्रा
            </p>
          </div>
          <div className="text-xs font-bold text-emerald-800 bg-white px-3 py-1 rounded-lg border border-emerald-200 tabular-nums self-start sm:self-auto">
            Total Deposited: {formatQuantityValue(godownDeposits.totalAcceptedQtl, unit).toLocaleString('en-IN')} {uLabel}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table text-xs text-left border-collapse">
            <thead className="font-family-devanagari">
              <tr>
                <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                <th className="!px-3 !py-2.5">गोदाम का नाम (Godown)</th>
                <th className="!px-3 !py-2.5">Depositing Societies (समिति वार जमा)</th>
                <th className="!px-2.5 !py-2.5 text-right">Challans</th>
                <th className="!px-2.5 !py-2.5 text-right">TC/HC Sent ({uLabel})</th>
                <th className="!px-3 !py-2.5 text-right">स्वीकृत मात्रा / Deposited ({uLabel})</th>
                <th className="!px-2.5 !py-2.5 text-right">Pending AC ({uLabel})</th>
                <th className="!px-2.5 !py-2.5 text-right">AC %</th>
                <th className="!px-3 !py-2.5">Deposit Surveyor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGodownDeposits.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-400">
                    No godown deposit data synced yet. Click &quot;Sync Scraper&quot; in the top bar.
                  </td>
                </tr>
              ) : (
                <>
                  {filteredGodownDeposits.map((g, idx) => {
                    const depSurv = findDepositSurveyor(g.godownName) || findDepositSurveyor(g.portalGodownNames[0]);
                    return (
                      <tr key={g.godownKey} className="hover:bg-blue-50/40 transition-colors">
                        <td className="!px-2.5 !py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="!px-3 !py-2.5">
                          <div className="font-bold text-navy-950 font-family-devanagari">{g.godownName}</div>
                          {g.portalGodownNames.length > 0 && (
                            <div className="text-[10px] font-mono text-slate-400">{g.portalGodownNames.join(', ')}</div>
                          )}
                        </td>
                        <td className="!px-3 !py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {g.societyBreakdown.map((sb) => (
                              <span
                                key={sb.pcId}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono"
                              >
                                <strong className="text-navy-900">{sb.pcId}</strong>:
                                <span className="text-emerald-700 font-bold">
                                  {formatQuantityValue(sb.acceptedQtl, unit).toFixed(2)} {uLabel}
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums text-slate-700">{g.challans}</td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-semibold text-navy-900">
                          {formatQuantityValue(g.tcHcQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-3 !py-2.5 text-right tabular-nums font-extrabold text-emerald-700 bg-emerald-50/30">
                          {formatQuantityValue(g.acceptedQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-semibold text-amber-700">
                          {formatQuantityValue(g.pendingAcQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-bold">{g.acPercent}%</td>
                        <td className="!px-3 !py-2.5 whitespace-nowrap">
                          {depSurv ? (
                            <div className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-family-devanagari">
                              <UserCheck className="w-3 h-3 text-emerald-600" />
                              <span>{depSurv.name}</span>
                              <span className="font-mono font-bold">({depSurv.mobile})</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[11px]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!q && godownDeposits.unreceivedChallans > 0 && (
                    <tr className="bg-amber-50/40 text-amber-900">
                      <td className="!px-2.5 !py-2 text-center font-mono text-amber-600">—</td>
                      <td className="!px-3 !py-2">
                        <div className="font-semibold font-family-devanagari">अनागमित / Pending Godown Receipt</div>
                        <div className="text-[10px] text-amber-700">गोदाम (right of अस्वीकृत मात्रा) blank — awaiting unloading / AC Note</div>
                      </td>
                      <td className="!px-3 !py-2 text-[11px] text-amber-800">In-transit / Unverified challans</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums">{godownDeposits.unreceivedChallans}</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold">
                        {formatQuantityValue(godownDeposits.unreceivedQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-3 !py-2 text-right tabular-nums">0.00</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold">
                        {formatQuantityValue(godownDeposits.unreceivedQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums">0%</td>
                      <td className="!px-3 !py-2" />
                    </tr>
                  )}
                  <tr className="bg-slate-100/90 font-bold text-navy-950 border-t-2 border-slate-300">
                    <td className="!px-2.5 !py-2.5 text-center">—</td>
                    <td className="!px-3 !py-2.5 font-family-devanagari">कुल योग / Total ({filteredGodownDeposits.length} Godowns)</td>
                    <td className="!px-3 !py-2.5 text-xs text-slate-600">
                      {!q && godownDeposits.unreceivedChallans > 0 ? 'All received + pending-receipt dispatches' : 'Filtered godown receipts'}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {filteredGodownDeposits.reduce((s, r) => s + r.challans, 0) + (!q ? godownDeposits.unreceivedChallans : 0)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {formatQuantityValue(
                        filteredGodownDeposits.reduce((s, r) => s + r.tcHcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0),
                        unit
                      ).toFixed(2)}
                    </td>
                    <td className="!px-3 !py-2.5 text-right tabular-nums text-emerald-800">
                      {formatQuantityValue(filteredGodownDeposits.reduce((s, r) => s + r.acceptedQtl, 0), unit).toFixed(2)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums text-amber-800">
                      {formatQuantityValue(
                        filteredGodownDeposits.reduce((s, r) => s + r.pendingAcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0),
                        unit
                      ).toFixed(2)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {(() => {
                        const totSent =
                          filteredGodownDeposits.reduce((s, r) => s + r.tcHcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0);
                        const totAcc = filteredGodownDeposits.reduce((s, r) => s + r.acceptedQtl, 0);
                        return totSent > 0 ? `${((totAcc / totSent) * 100).toFixed(2)}%` : '0%';
                      })()}
                    </td>
                    <td className="!px-3 !py-2.5" />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filter & View Tabs */}
      <div className="section-card !p-3 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="flex flex-wrap p-1 bg-gray-100 rounded-xl border border-gray-200/80 w-full sm:w-auto gap-1">
          <button
            type="button"
            onClick={() => setTab('society')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              tab === 'society' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Society → Godown ({filteredSociety.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('godown')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              tab === 'godown' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Godown-Level Centers ({filteredGodown.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              tab === 'history' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Conversion History ({activeTransitionCount})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search PC ID, center, godown or weighbridge..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:ring-2 focus:ring-navy-500/20 focus:border-navy-600 outline-none bg-white"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Society -> Godown Mapping Cards */}
      {tab === 'society' ? (
        <div className="space-y-4">
          {filteredSociety.map((center) => (
            <div
              key={center.pcId}
              className="section-card !p-0 border-l-4 border-l-navy-800 overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-white/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-navy-900 text-white font-mono text-xs font-bold">
                      {center.pcId}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 font-family-devanagari">{center.name}</h3>
                    {center.isConvertedAtDate && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold capitalize">
                        Converted ({center.initialCategory} → {center.category})
                      </span>
                    )}
                    {center.isPortalSplit && (
                      <span className="px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-800 border border-cyan-200 text-[10px] font-bold">
                        Portal G+S Split
                      </span>
                    )}
                  </div>
                  {center.staff && (
                    <div className="text-xs text-slate-600 mt-1 flex items-center gap-3 flex-wrap">
                      <span>Manager: <strong className="text-slate-800">{center.staff.manager}</strong> (<span className="font-mono font-semibold">{center.staff.manager_mobile}</span>)</span>
                      <span>Operator: <strong className="text-slate-800">{center.staff.operator}</strong> (<span className="font-mono font-semibold">{center.staff.operator_mobile}</span>)</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                  <div className="text-right px-3 py-1 rounded-lg bg-white border border-slate-200">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase">Procured</div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums">{(center.live.procuredMT * qtyFactor).toFixed(2)} {uLabel}</div>
                  </div>
                  <div className="text-right px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] font-semibold text-emerald-700 uppercase">स्वीकृत जमा (AC)</div>
                    <div className="text-xs font-bold text-emerald-800 tabular-nums">
                      {formatQuantityValue(center.totalSocAcceptedQtl, unit).toFixed(2)} {uLabel}
                    </div>
                  </div>
                  <div className={`text-right px-3 py-1 rounded-lg border ${center.live.readyMT > 0 ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Pending Transport</div>
                    <div className={`text-xs font-bold tabular-nums ${center.live.readyMT > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                      {(center.live.readyMT * qtyFactor).toFixed(2)} {uLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConversionModalState({ center })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition-colors"
                    title="Authorize category change to Godown or Mandi"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Convert ⇄</span>
                  </button>
                </div>
              </div>

              {center.mappedGodowns && center.mappedGodowns.length > 0 ? (
                <div className="overflow-x-auto bg-white">
                  <div className="px-4 py-1.5 bg-slate-50/50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 font-medium">
                      {center.lastAcEntry ? (
                        <>
                          Active godown from last AC Note:{' '}
                          <strong className="font-mono text-navy-900">{center.lastAcEntry.acNoteNo}</strong>{' '}
                          ({center.lastAcEntry.transportDateIso || '—'})
                        </>
                      ) : (
                        'Showing default Cycle-1 godown (no AC note recorded yet)'
                      )}
                    </span>
                    {center.priorGodowns?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPriorGodowns((v) => !v)}
                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                      >
                        {showPriorGodowns
                          ? `Hide ${center.priorGodowns.length} prior/filled`
                          : `Show ${center.priorGodowns.length} prior/filled`}
                      </button>
                    )}
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-4 w-12">Priority</th>
                        <th className="py-2 px-4">Tagged Destination Godown</th>
                        <th className="py-2 px-4 w-24">Distance</th>
                        <th className="py-2 px-4">Weighbridge (धर्मकांटा)</th>
                        <th className="py-2 px-4 text-right">TC/HC Sent ({uLabel})</th>
                        <th className="py-2 px-4 text-right">स्वीकृत मात्रा / Deposited ({uLabel})</th>
                        <th className="py-2 px-4">Deposit Surveyor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(showPriorGodowns
                        ? [...center.mappedGodowns, ...(center.priorGodowns || [])]
                        : center.mappedGodowns
                      ).map((g, idx) => {
                        const isPrior = idx >= center.mappedGodowns.length;
                        const depSurv = findDepositSurveyor(g.name);
                        const gKey = resolveCanonicalGodownKey(g.name);
                        const sg = godownDeposits.bySocietyGodown.get(`${center.pcId}|${gKey}`);
                        const priorityLabel = g.originalPriority || idx + 1;
                        return (
                          <tr
                            key={`${g.godownId || g.name}-${idx}`}
                            className={`transition-colors ${isPrior ? 'bg-slate-50/70 opacity-65' : 'hover:bg-blue-50/30'}`}
                          >
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-bold text-[11px] border ${
                                  isPrior
                                    ? 'bg-slate-100 text-slate-500 border-slate-300'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                }`}
                                title={isPrior ? 'Prior/filled mapping' : 'Active godown (last AC note)'}
                              >
                                {priorityLabel}
                              </span>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900 font-family-devanagari flex items-center gap-1.5 flex-wrap">
                                <ArrowRight className={`w-3 h-3 shrink-0 ${isPrior ? 'text-slate-400' : 'text-emerald-600'}`} />
                                {g.name}
                                {!isPrior && g.fromAcNote && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase">
                                    Active (Last AC)
                                  </span>
                                )}
                                {isPrior && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] font-bold uppercase">
                                    Prior
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 pl-4.5">
                                {g.godownId ? `ID: ${g.godownId}` : (g.portalGodownName ? `Portal: ${g.portalGodownName}` : '—')}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {g.distanceKm !== null && g.distanceKm !== undefined ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] tabular-nums">
                                  <MapPin className="w-3 h-3" />
                                  {g.distanceKm} km
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[11px]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-family-devanagari text-slate-700">
                              <span className="inline-flex items-center gap-1.5">
                                <Scale className="w-3.5 h-3.5 text-slate-400" />
                                {g.weighbridge || '—'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-700">
                              {sg && sg.tcHcQtl > 0 ? formatQuantityValue(sg.tcHcQtl, unit).toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums">
                              {sg && sg.acceptedQtl > 0 ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-extrabold text-emerald-700">
                                  {formatQuantityValue(sg.acceptedQtl, unit).toFixed(2)} {uLabel}
                                </span>
                              ) : sg && sg.tcHcQtl > 0 ? (
                                <span className="text-amber-700 font-semibold">0.00 (Pending AC)</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {depSurv ? (
                                <div className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-family-devanagari">
                                  <UserCheck className="w-3 h-3 text-emerald-600" />
                                  <span>{depSurv.name}</span>
                                  <span className="font-mono font-bold">({depSurv.mobile})</span>
                                </div>
                              ) : (
                                <span className="text-slate-400 text-[11px]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-5 py-3 text-xs text-amber-700 bg-amber-50/40 font-family-devanagari">
                  मैपिंग प्लान में गोदाम टैगिंग लंबित (Awaiting godown mapping in next cycle)
                </div>
              )}
            </div>
          ))}
        </div>
      ) : tab === 'godown' ? (
        <div className="section-card !p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table text-left border-collapse">
              <thead>
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="py-3 px-4 w-28">PC ID</th>
                  <th className="py-3 px-4">Society / Procurement Center</th>
                  <th className="py-3 px-4">Tagged Godown (गोदाम)</th>
                  <th className="py-3 px-4 text-right">Procured ({uLabel})</th>
                  <th className="py-3 px-4 text-right">Pending Transport ({uLabel})</th>
                  <th className="py-3 px-4">Godown Surveyor</th>
                  <th className="py-3 px-4 text-center">Category Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredGodown.map((c, idx) => (
                  <tr key={c.pcId} className="even:bg-slate-50/60 hover:bg-blue-50/40 transition-colors">
                    <td className="!px-2.5 !py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-navy-900 whitespace-nowrap">{c.pcId}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 font-family-devanagari">
                      <div>{c.name}</div>
                      {c.isConvertedAtDate && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold capitalize">
                          Converted ({c.initialCategory} → {c.category})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 font-family-devanagari">
                      <span className="inline-flex items-center gap-1.5">
                        <Warehouse className="w-3.5 h-3.5 text-navy-600 shrink-0" />
                        {c.godown || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums">{(c.live.procuredMT * qtyFactor).toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-amber-700">{(c.live.readyMT * qtyFactor).toFixed(2)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-family-devanagari">
                      {c.staff?.godown_surveyor ? (
                        <span>
                          {c.staff.godown_surveyor}{' '}
                          <span className="font-mono font-bold text-slate-800">({c.staff.godown_surveyor_mobile})</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setConversionModalState({ center: c })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold transition-colors"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>Convert ⇄</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="section-card !p-0 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-navy-900 font-family-devanagari">
                श्रेणी परिवर्तन ऑडिट इतिहास — Centre Category Conversion History
              </h2>
              <p className="text-[11px] text-slate-500">
                Append-only administrative conversion ledger. Historical procurement &amp; challan records remain intact under original PC ID.
              </p>
            </div>
            {renderSyncConfigured && (
              <div className="flex items-center gap-2">
                {showPushAuth ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!pushPin.trim()) return;
                      setPushingRender(true);
                      setPushStatus({ type: '', text: '' });
                      try {
                        const res = await pushRegistryToRender(pushPin.trim());
                        setPushStatus({ type: 'ok', text: `Pushed to Render at ${new Date(res.syncedAt).toLocaleTimeString('en-IN')}` });
                        setShowPushAuth(false);
                        setPushPin('');
                      } catch (err) {
                        setPushStatus({ type: 'err', text: err?.message || 'Push failed' });
                      } finally {
                        setPushingRender(false);
                      }
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="password"
                      value={pushPin}
                      onChange={(e) => setPushPin(e.target.value)}
                      placeholder="Admin PIN"
                      className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 font-mono w-32 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={pushingRender}
                      className="px-2.5 py-1 rounded-lg bg-navy-900 text-white text-xs font-bold"
                    >
                      {pushingRender ? 'Syncing...' : 'Push'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPushAuth(false)}
                      className="px-2 py-1 rounded-lg border border-slate-300 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowPushAuth(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold shadow-xs"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Push Registry → Render</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {pushStatus.text && (
            <div className={`px-4 py-2 text-xs font-semibold border-b ${pushStatus.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>
              {pushStatus.text}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="data-table text-xs text-left border-collapse">
              <thead>
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="!px-3 !py-2.5">Centre ID &amp; Name</th>
                  <th className="!px-2.5 !py-2.5">Previous → New</th>
                  <th className="!px-2.5 !py-2.5">Effective Date</th>
                  <th className="!px-3 !py-2.5">Related Godown</th>
                  <th className="!px-3 !py-2.5">Reason &amp; Remarks</th>
                  <th className="!px-3 !py-2.5">Authorized By &amp; Order Ref</th>
                  <th className="!px-2.5 !py-2.5">Recorded At</th>
                  <th className="!px-2.5 !py-2.5 text-center">Status</th>
                  <th className="!px-2.5 !py-2.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransitions.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                      No centre-type conversions recorded yet. All 20 centres remain on their initial KMS 2026-27 classification.
                    </td>
                  </tr>
                ) : (
                  filteredTransitions.map((t, idx) => (
                    <tr key={t.id} className={t.status === 'voided' ? 'bg-slate-50/70 text-slate-400' : 'hover:bg-blue-50/30'}>
                      <td className="!px-2.5 !py-2.5 text-center font-mono tabular-nums">{idx + 1}</td>
                      <td className="!px-3 !py-2.5">
                        <div className="font-mono font-bold text-navy-900">{t.pcId}</div>
                        <div className="text-[11px] font-family-devanagari max-w-[180px] truncate">{t.centerName}</div>
                      </td>
                      <td className="!px-2.5 !py-2.5 whitespace-nowrap capitalize font-bold">
                        <span>{t.previousCategory}</span> → <span className="text-indigo-700">{t.newCategory}</span>
                      </td>
                      <td className="!px-2.5 !py-2.5 font-mono whitespace-nowrap font-semibold">{t.effectiveDate}</td>
                      <td className="!px-3 !py-2.5 font-family-devanagari">{t.relatedGodown || '—'}</td>
                      <td className="!px-3 !py-2.5 max-w-[220px]">
                        <div className="font-medium text-slate-700">{t.reason}</div>
                        {t.remarks && <div className="text-[10px] text-slate-500 mt-0.5">{t.remarks}</div>}
                        {t.voidInfo?.voidReason && (
                          <div className="text-[10px] text-rose-700 font-semibold mt-0.5">
                            Voided: {t.voidInfo.voidReason} ({t.voidInfo.voidedBy})
                          </div>
                        )}
                      </td>
                      <td className="!px-3 !py-2.5">
                        <div className="font-semibold text-slate-800">{t.authorizedBy}</div>
                        <div className="text-[10px] font-mono text-slate-500">{t.authorizationRef}</div>
                      </td>
                      <td className="!px-2.5 !py-2.5 font-mono text-[11px] whitespace-nowrap">
                        {t.recordedAt ? new Date(t.recordedAt).toLocaleString('en-IN') : '—'}
                      </td>
                      <td className="!px-2.5 !py-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            t.status === 'voided'
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="!px-2.5 !py-2.5 text-center">
                        {t.status !== 'voided' ? (
                          <button
                            type="button"
                            onClick={() => setVoidTarget(t)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold"
                            title="Authorized Void (restores prior category)"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Void</span>
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CenterConversionModal
        isOpen={Boolean(conversionModalState)}
        center={conversionModalState?.center || null}
        registry={centerRegistry}
        authConfigured={authConfigured}
        prefillNewCategory={conversionModalState?.prefillNewCategory || ''}
        prefillGodown={conversionModalState?.prefillGodown || ''}
        portalObservedType={conversionModalState?.portalObservedType || null}
        onClose={() => setConversionModalState(null)}
        onSubmit={submitConversion}
      />

      <VoidTransitionModal
        isOpen={Boolean(voidTarget)}
        transition={voidTarget}
        onClose={() => setVoidTarget(null)}
        onSubmit={voidTransition}
      />
    </div>
  );
}
