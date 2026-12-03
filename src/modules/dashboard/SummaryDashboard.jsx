import React, { useMemo } from 'react';
import {
  TrendingUp, TrendingDown, AlertTriangle, Package, Truck,
  FileCheck, ShoppingCart, Calendar, Target, Zap, Clock, History, Info, AlertCircle
} from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer
} from 'recharts';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { AlertBanner } from '../../components/ui/AlertBanner.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { useReportData, useAllReportMeta } from '../../hooks/useReportData.js';
import { useSettings } from '../../hooks/useSettings.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY } from '../../constants/policyRules.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { getSeasonProgress, hoursElapsed, formatDate } from '../../utils/dateUtils.js';
import { quintalToMT, formatMT, formatPercent, parseNumber } from '../../utils/unitUtils.js';
import { syncScraperOutputs } from '../../utils/scraperSync.js';
import { calculateSlotReconciliation } from '../../utils/slotAnalyticalUtils.js';

const SYNCED_LABELS = {
  [REPORT_TYPES.SLOT_REPORT]: 'स्लॉट बुकिंग डेटा (Slots)',
  [REPORT_TYPES.SLOT_PND]: 'अविक्रीत सूची (PND)',
  [REPORT_TYPES.PROCUREMENT_TO_DATE]: 'आज तक खरीदी (Procurement)',
  [REPORT_TYPES.BEG_ANALYSIS]: 'बारदाना विश्लेषण (Bag Analysis)',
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
  const label = SYNCED_LABELS[record.reportType] || record.filename || record.reportType;
  const syncTimeStr = formatSyncTimestamp(record?.uploadedAt);
  const isFresh = hours !== null && hours <= 24;
  const badgeClass =
    hours === null
      ? 'bg-gray-100 text-gray-600'
      : isFresh
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'bg-amber-50 text-amber-700 border border-amber-200';

  return (
    <div className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl ${badgeClass} text-xs`}>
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

function QuickNavTile(props) {
  const { labelHindi, labelEnglish, Icon, alertCount, onClick, color, metric } = props;
  return (
    <button
      onClick={onClick}
      className={`relative flex flex-col items-center gap-2 p-4 rounded-xl border transition-all hover:shadow-md hover:scale-105 bg-white ${color || 'border-gray-200'}`}
    >
      {alertCount > 0 && (
        <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold z-10">
          {alertCount > 9 ? '9+' : alertCount}
        </span>
      )}
      {metric && (
        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-navy-50 text-navy-600 text-[10px] font-bold border border-navy-100">
          {metric}
        </span>
      )}
      <div className="w-10 h-10 rounded-lg bg-navy-100 flex items-center justify-center">
        <Icon className="w-5 h-5 text-navy-700" />
      </div>
      <div className="text-center">
        <div className="text-xs font-bold text-navy-900 font-family-devanagari">{labelHindi}</div>
        <div className="text-xs text-gray-400">{labelEnglish}</div>
      </div>
    </button>
  );
}

export function SummaryDashboard({ onNavigate }) {
  const { settings, setSettings } = useSettings();
  const { meta: allMeta } = useAllReportMeta();
  const hasAnyData = allMeta.length > 0;
  
  // ── Analytical Data Hooks ──
  const { data: slotData } = useReportData(REPORT_TYPES.SLOT_REPORT);
  const { data: procData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: pndData } = useReportData(REPORT_TYPES.SLOT_PND);
  const { data: wheatData } = useReportData(REPORT_TYPES.SLOT_WHEAT);

  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);
  const targetMT = parseNumber(settings.districtTargetMT);

  // ── Slot Reconciliation Metrics (Centralized Engine) ──
  const reportDate = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const unit = settings.unit || 'MT';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';

  const slotReconMetrics = useMemo(() => {
    if (!slotData || !pndData || !wheatData) return null;
    const toDisplayUnit = (val) => {
      if (val === null || val === undefined) return val;
      const num = parseFloat(val);
      if (isNaN(num)) return val;
      return unit === 'MT' ? num / 10 : num;
    };
    const wheatUnit = localStorage.getItem('slot_wheat_unit') || 'Qtl';
    const raw = calculateSlotReconciliation(slotData, pndData, wheatData, wheatUnit, reportDate);
    if (!raw) return null;

    const calcCutoff = () => {
      const current = new Date(reportDate || new Date());
      current.setHours(0, 0, 0, 0);
      let count = 0;
      while (count < 7) {
        current.setDate(current.getDate() - 1);
        const dow = current.getDay();
        if (dow !== 0) {
          count++;
        }
      }
      return current;
    };
    const cutoff = calcCutoff();

    return {
      leakageGap: toDisplayUnit(raw.leakageGapQtl),
      expiredPending: toDisplayUnit(raw.expiredPendingQtl),
      expiredSlots: raw.expiredSlots,
      mismatches: raw.mismatches,
      cutoffDateStr: cutoff.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    };
  }, [slotData, pndData, wheatData, reportDate, unit]);

  // Slot totals
  const slotTotals = useMemo(() => {
    if (!Array.isArray(slotData) || slotData.length === 0) return null;
    let totalSlots = 0;
    slotData.forEach(c => {
      if (c && Array.isArray(c.slots)) {
        totalSlots += c.slots.length;
      }
    });
    return { totalSlots };
  }, [slotData]);

  // Procurement totals
  const procTotals = useMemo(() => {
    if (!Array.isArray(procData) || procData.length === 0) return null;
    let totalQtl = 0, todayQtl = 0, totalFarmers = 0, activeCenters = 0;
    procData.forEach((row) => {
      if (!row) return;
      let tq = 0, dq = 0, tf = 0;
      if (Array.isArray(row)) {
        // procurement_live.json column layout:
        // [0]=PC_ID, [1]=Center Name, [2]=Total Purchased Qty (Qtl) — confirmed sum: 219,675.08
        tq = parseNumber(row[2] || row[18] || 0);
        dq = parseNumber(row[5] || row[19] || 0);
        tf = parseNumber(row[7] || row[20] || 0);
      } else if (typeof row === 'object') {
        tq = parseNumber(row.total_quantity_qtl || row.total_quantity || 0);
        dq = parseNumber(row.today_quantity_qtl || row.today_quantity || 0);
        tf = parseNumber(row.total_farmers || row.farmers || 0);
      }
      if (tq) totalQtl += tq;
      if (dq) todayQtl += dq;
      if (tf) totalFarmers += tf;
      if (dq && dq > 0) activeCenters++;
    });
    const totalMT = quintalToMT(totalQtl);
    const todayMT = quintalToMT(todayQtl);
    return { totalMT, todayMT, totalFarmers, activeCenters, centers: procData.length };
  }, [procData]);

  // Pace calculations
  const pace = useMemo(() => {
    if (!procTotals || !seasonProgress) return null;
    const { elapsed, remaining } = seasonProgress;
    const procuredMT = procTotals.totalMT;
    if (elapsed === 0) return { edgeCase: 'start' };
    if (remaining === 0) return { edgeCase: 'end', procuredMT };
    const currentPace = procuredMT / elapsed;
    if (!targetMT) return { currentPace, noTarget: true, procuredMT };
    const requiredPace = (targetMT - procuredMT) / remaining;
    const projectedTotal = procuredMT + currentPace * remaining;
    const onTrack = currentPace >= requiredPace;
    const shortfall = Math.max(0, targetMT - projectedTotal);
    const surplus = Math.max(0, projectedTotal - targetMT);
    return { currentPace, requiredPace, projectedTotal, onTrack, shortfall, surplus, procuredMT };
  }, [procTotals, seasonProgress, targetMT]);

  // Exception alert: centers with active booked slots but 0 procurement recorded
  const slotVsProcExceptions = useMemo(() => {
    if (!Array.isArray(slotData) || slotData.length === 0) return [];
    const procuredByCenter = new Map();
    if (Array.isArray(procData)) {
      procData.forEach((row) => {
        if (!row) return;
        const code = Array.isArray(row)
          ? String(row[0] || '').trim()
          : String(row.center_code || row.pc_id || '').trim();
        const tq = Array.isArray(row)
          ? parseNumber(row[2] || row[18] || 0)
          : parseNumber(row.total_quantity_qtl || row.total_quantity || 0);
        if (code) procuredByCenter.set(code, (procuredByCenter.get(code) || 0) + (tq || 0));
      });
    }
    return slotData
      .filter((c) => c && Array.isArray(c.slots) && c.slots.length > 0)
      .map((c) => {
        const pcId = String(c.pc_id || '').trim();
        const bookedQtl = c.slots.reduce((s, sl) => s + (parseNumber(sl.upaj_qtl) || 0), 0);
        const procuredQtl = procuredByCenter.get(pcId) || 0;
        const mapped = CENTER_CATEGORIES[pcId];
        return {
          pcId,
          name: mapped?.name || c.center_name || pcId,
          bookedMT: quintalToMT(bookedQtl) || 0,
          slots: c.slots.length,
          procuredQtl,
        };
      })
      .filter((item) => item.procuredQtl <= 0 && item.bookedMT > 0)
      .sort((a, b) => b.bookedMT - a.bookedMT);
  }, [slotData, procData]);

  // Slot booking insights for executive charts
  const slotInsights = useMemo(() => {
    if (!Array.isArray(slotData) || slotData.length === 0) return null;
    const byDate = new Map();
    const byCenter = [];
    let totalSlots = 0;
    let totalQtyQtl = 0;

    for (const c of slotData) {
      const slots = Array.isArray(c.slots) ? c.slots : [];
      let cQty = 0;
      for (const s of slots) {
        const q = Number(s.upaj_qtl) || 0;
        cQty += q;
        totalQtyQtl += q;
        totalSlots++;
        const d = s.booking_date || 'Unknown';
        const cur = byDate.get(d) || { date: d, qty: 0, farmers: 0 };
        cur.qty += q;
        cur.farmers += 1;
        byDate.set(d, cur);
      }
      const rawName = (c.center_name || c.pc_id || '').split(',')[1] || c.pc_id;
      byCenter.push({
        name: rawName.length > 18 ? `${rawName.slice(0, 18)}…` : rawName,
        pcId: c.pc_id,
        qty: Math.round(unit === 'MT' ? cQty / 10 : cQty),
        slots: slots.length,
      });
    }

    const dailyTrend = Array.from(byDate.values())
      .map((d) => ({
        date: d.date,
        qty: Math.round((unit === 'MT' ? d.qty / 10 : d.qty) * 10) / 10,
        farmers: d.farmers,
      }))
      .sort((a, b) => {
        const [da, ma, ya] = String(a.date).split('/').map(Number);
        const [db, mb, yb] = String(b.date).split('/').map(Number);
        return new Date(ya, ma - 1, da) - new Date(yb, mb - 1, db);
      });

    const topCenters = byCenter.sort((a, b) => b.qty - a.qty).slice(0, 8);
    return {
      centersCount: slotData.length,
      totalSlots,
      totalQty: unit === 'MT' ? totalQtyQtl / 10 : totalQtyQtl,
      dailyTrend,
      topCenters,
    };
  }, [slotData, unit]);

  // Critical alerts list
  const criticalAlerts = useMemo(() => {
    const alerts = [];
    if (pace && !pace.edgeCase && !pace.noTarget && !pace.onTrack) {
      alerts.push({
        level: 'warning',
        messageHindi: `गति अलर्ट: वर्तमान गति ${pace.currentPace?.toFixed(1)} MT/दिन — लक्ष्य के लिए ${pace.requiredPace?.toFixed(1)} MT/दिन चाहिए`,
        message: `Pace Alert: At current rate, projected shortfall is ${pace.shortfall?.toFixed(1)} MT`,
      });
    }
    return alerts;
  }, [pace]);

  const latestSyncStr = useMemo(() => {
    if (!Array.isArray(allMeta) || allMeta.length === 0) return '';
    let latestMs = 0;
    for (const m of allMeta) {
      if (!m?.uploadedAt) continue;
      const ms = new Date(m.uploadedAt).getTime();
      if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
    }
    return latestMs ? formatSyncTimestamp(new Date(latestMs).toISOString()) : '';
  }, [allMeta]);

  if (!hasAnyData) {
    return <WelcomeScreen onNavigate={onNavigate} settings={settings} />;
  }

  return (
    <div className="module-page fade-in" id="module-dashboard">
      {/* Executive Command Hero */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-indigo-950 text-white p-6 shadow-lg border border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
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
            <p className="text-xs text-navy-200 mt-1">
              Season: {settings.seasonStart} to {settings.seasonEnd} • District Target: {Number(settings.districtTargetMT || 50000).toLocaleString('en-IN')} MT
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onNavigate('slot')}
              className="px-3.5 py-2 rounded-xl bg-wheat-500 hover:bg-wheat-600 text-white text-xs font-bold shadow-md transition-all"
            >
              Slot Reports →
            </button>
            <button
              onClick={() => onNavigate('messenger')}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-all"
            >
              WhatsApp Alerts
            </button>
            <button
              onClick={() => onNavigate('printstudio')}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-all"
            >
              Print Studio
            </button>
          </div>
        </div>
      </div>

      {/* Alert strip */}
      {criticalAlerts.length > 0 && (
        <div className="flex flex-col gap-2">
          {criticalAlerts.map((a, i) => (
            <AlertBanner key={i} level={a.level} message={a.message} messageHindi={a.messageHindi} />
          ))}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KPICard
          accent="emerald"
          titleHindi="कुल खरीदी (सीजन)"
          titleEnglish="Total Procurement"
          value={procTotals ? formatMT(procTotals.totalMT) : slotInsights ? `${slotInsights.totalQty.toFixed(1)}` : '—'}
          unit={procTotals ? '' : slotInsights ? `${unit} (Booked)` : ''}
          icon={ShoppingCart}
          alert={pace && !pace.onTrack && !pace.edgeCase && !pace.noTarget ? 'warning' : null}
        />
        <KPICard
          accent="blue"
          titleHindi="लक्ष्य प्राप्ति"
          titleEnglish="Target Achievement"
          value={
            procTotals && targetMT
              ? formatPercent((procTotals.totalMT / targetMT) * 100)
              : '—'
          }
          icon={Target}
          subValue={targetMT ? `लक्ष्य: ${formatMT(targetMT)}` : 'लक्ष्य सेट करें'}
          alert={
            procTotals && targetMT && procTotals.totalMT / targetMT < 0.5
              ? 'warning'
              : null
          }
        />
        <KPICard
          accent="amber"
          titleHindi="सक्रिय स्लॉट / केंद्र"
          titleEnglish="Booked Slots & Centers"
          value={slotInsights ? slotInsights.totalSlots.toLocaleString('en-IN') : procTotals ? procTotals.activeCenters : '—'}
          icon={Truck}
          subValue={slotInsights ? `${slotInsights.centersCount} / ${POLICY.TOTAL_CENTERS} केंद्र` : procTotals ? `/ ${procTotals.centers} कुल` : ''}
        />
        <KPICard
          accent="navy"
          titleHindi="सीजन प्रगति"
          titleEnglish="Season Days"
          value={seasonProgress ? `${seasonProgress.elapsed} / ${seasonProgress.totalDays}` : '—'}
          icon={Calendar}
          subValue="दिन व्यतीत"
        />
      </div>

      {/* Management Exceptions: Booked Slots with Zero Procurement */}
      {slotVsProcExceptions.length > 0 && (
        <div className="section-card border-l-4 border-l-amber-500">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <div className="section-title mb-0 text-amber-800">
                ⚠️ प्रबंधन ध्यान (Exception Alert): स्लॉट बुक हैं पर खरीदी 0.00 MT
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Centers with active farmer slot bookings that have not recorded any procurement yet.
              </p>
            </div>
            <button
              onClick={() => onNavigate('messenger')}
              className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold border border-amber-200 transition-colors self-start sm:self-auto"
            >
              Send Follow-up →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {slotVsProcExceptions.map((ex) => (
              <div key={ex.pcId} className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-amber-50/50 border border-amber-200/70 text-xs">
                <div className="min-w-0">
                  <div className="font-family-devanagari font-semibold text-navy-900 truncate">
                    <span className="font-mono text-amber-700 mr-1.5">{ex.pcId}</span>
                    {ex.name}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Booked: {ex.bookedMT.toFixed(1)} MT
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px] flex-shrink-0 ml-2 tabular-nums">
                  {ex.slots} slots
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Executive Charts from Live Slot Data */}
      {slotInsights && slotInsights.dailyTrend.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="section-card">
            <div className="flex items-center justify-between mb-3">
              <div className="section-title mb-0">दिनांकवार स्लॉट बुकिंग ट्रेंड / Daily Slot Trend ({unit})</div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                {slotInsights.totalSlots} Farmers
              </span>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={slotInsights.dailyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="slotTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f29010" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#f29010" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="qty" name={`Booked (${unit})`} stroke="#e0720a" strokeWidth={2.5} fill="url(#slotTrendGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="section-card">
            <div className="flex items-center justify-between mb-3">
              <div className="section-title mb-0">शीर्ष 8 उपार्जन केंद्र / Top 8 Centers ({unit})</div>
              <span className="text-[11px] font-semibold text-navy-700 bg-navy-50 px-2 py-0.5 rounded-full">
                {slotInsights.centersCount} Active
              </span>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={slotInsights.topCenters} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="qty" name={`Booked (${unit})`} fill="#1e3a5f" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      <div className="section-card mt-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-wheat-500" />
            <span className="section-title mb-0">सीजन प्रगति / Season Pace</span>
          </div>
          <div className="flex items-center gap-2 bg-navy-50 p-1.5 rounded-xl border border-navy-100">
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
        </div>

        {seasonProgress && (
          <>
            <ProgressBar
              value={procTotals?.totalMT || 0}
              max={targetMT || procTotals?.totalMT || 1}
              labelHindi="खरीदी बनाम लक्ष्य"
              label={targetMT ? `${formatMT(procTotals?.totalMT || 0)} of ${formatMT(targetMT)}` : 'Set target in Settings'}
              color={pace?.onTrack ? 'green' : 'orange'}
            />

            <div className="flex items-center gap-4 mt-4 text-xs text-gray-600">
              <div className="flex items-center gap-1">
                <Calendar className="w-3 h-3 text-navy-500" />
                <span className="font-family-devanagari">बीते दिन:</span>
                <strong>{seasonProgress.elapsed}</strong>
              </div>
              <div className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-orange-500" />
                <span className="font-family-devanagari">शेष दिन:</span>
                <strong>{seasonProgress.remaining}</strong>
              </div>
              <div className="flex items-center gap-1">
                <span className="font-family-devanagari">कुल दिन:</span>
                <strong>{seasonProgress.totalDays}</strong>
              </div>
            </div>

            {pace && !pace.edgeCase && (
              <div className="mt-4">
                {pace.noTarget ? (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 font-family-devanagari">
                    📌 लक्ष्य सेट करें (Settings में) ताकि गति अलर्ट सक्रिय हो सकें।
                    <div className="mt-1 text-blue-600">
                      Set district target in Season Settings to enable pace alerts.
                    </div>
                  </div>
                ) : pace.onTrack ? (
                  <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                    <div className="font-semibold text-green-700 text-sm font-family-devanagari">
                      🟢 लक्ष्य पर — अनुमानित अधिशेष: {formatMT(pace.surplus)}
                    </div>
                    <div className="text-xs text-green-600 mt-1">
                      ON TRACK — Projected to exceed target by {formatMT(pace.surplus)}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg pulse-alert">
                    <div className="font-semibold text-red-700 text-sm font-family-devanagari">
                      🔴 गति अलर्ट — अनुमानित कमी: {formatMT(pace.shortfall)}
                    </div>
                    <div className="text-xs text-red-600 mt-1">
                      PACE ALERT — Projected shortfall: {formatMT(pace.shortfall)}. Need {pace.requiredPace?.toFixed(2)} MT/day.
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        <div className="mt-3 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
          <strong>📌 संदर्भ:</strong> {POLICY.REVISED_SEASON_NOTE}
        </div>
      </div>

      {/* Quick nav */}
      <div className="section-card mt-4">
        <div className="section-title">त्वरित नेविगेशन / Quick Nav</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <QuickNavTile id="procurement" labelHindi="खरीदी" labelEnglish="Procurement" Icon={ShoppingCart} alertCount={0} onClick={() => onNavigate('procurement')} />
          <QuickNavTile id="messenger" labelHindi="मैसेंजर" labelEnglish="Messenger" Icon={Truck} alertCount={0} onClick={() => onNavigate('messenger')} />
          <QuickNavTile id="slot" labelHindi="स्लॉट रिपोर्ट्स" labelEnglish="Slot Reports" Icon={Calendar} alertCount={0} metric={slotTotals ? `${slotTotals.totalSlots}` : null} onClick={() => onNavigate('slot')} />
          <QuickNavTile id="printstudio" labelHindi="प्रिंट स्टूडियो" labelEnglish="Print Studio" Icon={FileCheck} alertCount={0} onClick={() => onNavigate('printstudio')} />
        </div>
      </div>


      {/* Slot Reconciliation Summary */}
      {slotReconMetrics && (
        <div className="section-card mt-4 border-l-4 border-l-red-400">
          <div className="flex items-center gap-2 mb-4">
            <AlertCircle className="w-4 h-4 text-red-500" />
            <span className="section-title mb-0">स्लॉट समाधान सारांश / Slot Reconciliation Summary</span>
          </div>
          
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Total Leakage Gap */}
            <div className="bg-red-50 border border-red-200 p-5 rounded-2xl shadow-sm hover:shadow-md transition-all group relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-br from-red-50 to-red-100/40 pointer-events-none" />
              <div className="relative">
                <div className="flex items-center gap-1.5 mb-2">
                  <TrendingDown className="w-3.5 h-3.5 text-red-500" />
                  <p className="text-[10px] font-black text-red-600 uppercase tracking-wider">Total Leakage Gap</p>
                </div>
                <p className="text-2xl font-black text-red-900 leading-none tracking-tight">
                  {slotReconMetrics.leakageGap?.toLocaleString('en-IN', { minimumFractionDigits: 3 }) || '0.000'}
                </p>
                <p className="text-[10px] text-red-500 mt-1.5 font-bold uppercase">{unitLabel} · Unaccounted (A−B−C)</p>
                <div className="absolute top-full left-0 mt-2 w-60 p-3 bg-gray-900 text-white text-[10px] rounded-xl opacity-0 group-hover:opacity-100 transition-opacity z-10 pointer-events-none shadow-xl leading-relaxed">
                  <span className="text-red-300 font-bold block mb-1">लीकेज गैप क्या है?</span>
                  स्लॉट बुक हुआ लेकिन न Pending में है न Purchased में — अनहिसाबी मात्रा।
                </div>
              </div>
            </div>

            {/* Expired Pending Qty */}
            <div className="bg-orange-50 border border-orange-200 p-5 rounded-2xl shadow-sm hover:shadow-md transition-all">
              <div className="flex items-center gap-1.5 mb-2">
                <History className="w-3.5 h-3.5 text-orange-500" />
                <p className="text-[10px] font-black text-orange-600 uppercase tracking-wider">Expired Pending Qty</p>
              </div>
              <p className="text-2xl font-black text-orange-900 leading-none tracking-tight">
                {slotReconMetrics.expiredPending?.toLocaleString('en-IN', { minimumFractionDigits: 3 }) || '0.000'}
              </p>
              <p className="text-[10px] text-orange-500 mt-1.5 font-bold uppercase">{unitLabel} · In PND List &gt; 7 Working Days</p>
              <p className="text-[9px] text-orange-600 mt-0.5 font-medium">Cutoff Date: Before {slotReconMetrics.cutoffDateStr}</p>
            </div>

            {/* Expired Slots */}
            <div className="bg-amber-50 border border-amber-200 p-5 rounded-2xl shadow-sm hover:shadow-md transition-all">
              <div className="flex items-center gap-1.5 mb-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <p className="text-[10px] font-black text-amber-700 uppercase tracking-wider">Expired Slots</p>
              </div>
              <p className="text-2xl font-black text-amber-900 leading-none tracking-tight">
                {slotReconMetrics.expiredSlots?.toLocaleString('en-IN') || '0'}
              </p>
              <p className="text-[10px] text-amber-600 mt-1.5 font-bold uppercase">स्लॉट · Slot &gt; 7 Working Days</p>
              <p className="text-[9px] text-amber-700 mt-0.5 font-medium">Cutoff Date: Before {slotReconMetrics.cutoffDateStr}</p>
            </div>

            {/* Data Mismatches */}
            <div className={`p-5 rounded-2xl shadow-sm hover:shadow-md transition-all border ${slotReconMetrics.mismatches > 0 ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'}`}>
              <div className="flex items-center gap-1.5 mb-2">
                <Info className={`w-3.5 h-3.5 ${slotReconMetrics.mismatches > 0 ? 'text-red-500' : 'text-green-500'}`} />
                <p className={`text-[10px] font-black uppercase tracking-wider ${slotReconMetrics.mismatches > 0 ? 'text-red-600' : 'text-green-600'}`}>Data Mismatches</p>
              </div>
              <p className={`text-2xl font-black leading-none tracking-tight ${slotReconMetrics.mismatches > 0 ? 'text-red-900' : 'text-green-800'}`}>
                {slotReconMetrics.mismatches.toLocaleString('en-IN')}
              </p>
              <p className={`text-[10px] mt-1.5 font-bold uppercase ${slotReconMetrics.mismatches > 0 ? 'text-red-500' : 'text-green-600'}`}>
                {slotReconMetrics.mismatches === 0 ? '✓ All Farmers Matched' : 'PND IDs Not in Scraper'}
              </p>
            </div>
          </div>
          
          <p className="text-[10px] text-gray-400 mt-3 text-right">
            Source: Slot Scraper + Purchase Not Done + Paddy Purchase Excel · Navigate to <strong>Slot Reports → Analytical Report</strong> for details.
          </p>
        </div>
      )}

      {/* Auto-Synced Folder Data Status */}
      <div className="section-card">
        <div className="flex items-center justify-between mb-3">
          <div className="section-title mb-0">ऑटो-सिंक डेटा स्थिति / Live Folder Sync (`scraper/output/`)</div>
          <button
            onClick={() => syncScraperOutputs({ force: true })}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors"
          >
            Sync Latest Now
          </button>
        </div>
        {allMeta.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {allMeta.map((record) => (
              <SyncedSourceCard key={record.reportType} record={record} />
            ))}
          </div>
        ) : (
          <div className="text-xs text-gray-500 py-3">
            No synced files yet — run <code className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">scraper\run.bat</code> and data will appear automatically.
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
      {/* Hero */}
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
              <span className="bg-white/10 text-white text-xs px-3 py-1 rounded-full">
                KMS 2026-27
              </span>
              <span className="bg-white/10 text-white text-xs px-3 py-1 rounded-full">
                MPSCSC
              </span>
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

      {/* Auto-Sync Quick Start */}
      <div className="section-card">
        <div className="section-title">⚡ त्वरित प्रारंभ — ऑटो-सिंक वर्कफ़्लो (KMS 2026-27)</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-100">
            <div className="font-bold text-navy-900 mb-1">1. Run Scraper Suite</div>
            <div className="text-gray-500">Launch <code className="font-mono bg-white px-1 py-0.5 rounded border">scraper\run.bat</code> and choose <strong>[0] Full Daily Sync</strong>.</div>
          </div>
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-100">
            <div className="font-bold text-navy-900 mb-1">2. Automatic Folder Sync</div>
            <div className="text-gray-500">Latest JSONs in <code className="font-mono bg-white px-1 py-0.5 rounded border">scraper/output/</code> sync automatically into the portal.</div>
          </div>
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-100">
            <div className="font-bold text-navy-900 mb-1">3. Explore &amp; Export</div>
            <div className="text-gray-500">Use <strong>Slot Reports</strong>, <strong>Messenger</strong>, <strong>Print Studio</strong>, or press <kbd className="px-1 bg-white border rounded">Ctrl+K</kbd>.</div>
          </div>
        </div>
      </div>

      {/* CTA */}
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
          <span className="text-navy-300">— Open Slot Reports</span>
        </button>
        <button
          onClick={() => {
            if (window.confirm('क्या आप वाकई सारा डेटा और कैश हटाना चाहते हैं?\nThis will clear all uploaded data, settings and restore everything to default.')) {
              localStorage.clear();
              sessionStorage.clear();
              if (window.indexedDB && window.indexedDB.databases) {
                window.indexedDB.databases().then(dbs => {
                  dbs.forEach(db => window.indexedDB.deleteDatabase(db.name));
                  window.location.reload();
                });
              } else {
                window.location.reload();
              }
            }
          }}
          className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-500 transition-colors shadow-lg"
        >
          <span>🗑️</span>
          <span className="font-family-devanagari">डेटा रीसेट करें</span>
          <span className="text-red-100">— Reset Cache</span>
        </button>
      </div>
    </div>
  );
}
