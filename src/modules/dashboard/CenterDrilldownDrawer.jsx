import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  MapPin,
  Warehouse,
  Scale,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  TrendingUp,
  Package,
  Truck,
  FileCheck,
  Printer,
  Boxes,
} from 'lucide-react';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { buildGunnyWhatsAppAlert } from '../../utils/gunnySheet.js';
import { exportToPDF } from '../../utils/exportUtils.js';
import { fetchCachedJson } from '../../utils/jsonCache.js';
import { buildLastAcNoteGodownMap, resolveActiveMappedGodowns } from '../../utils/societyTransportAnalytics.js';
import { extractPendingFarmerIds } from '../../utils/slotAnalyticalUtils.js';
import { parseDate, workingDaysElapsed } from '../../utils/dateUtils.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

export function CenterDrilldownDrawer({ center, gunnyInfo = null, pndData = null, reportDate = null, unit = 'MT', onClose, onNavigate }) {
  const pageRef = useRef(null);
  const [transportDb, setTransportDb] = useState(null);

  useEffect(() => {
    if (!center) return undefined;
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/society_transport_db.json`)
      .then((json) => {
        if (active && json) setTransportDb(json);
      });
    return () => { active = false; };
  }, [center]);

  const activeGodownInfo = useMemo(() => {
    if (!center || !Array.isArray(center.mappedGodowns) || center.mappedGodowns.length === 0) {
      return { activeGodowns: [], priorGodowns: [], lastAcEntry: null };
    }
    const lastAcMap = buildLastAcNoteGodownMap(transportDb?.challans);
    return resolveActiveMappedGodowns(center.mappedGodowns, lastAcMap.get(String(center.pcId || '').trim()));
  }, [center, transportDb]);

  useEffect(() => {
    if (!center) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [center, onClose]);

  const metrics = useMemo(() => {
    if (!center) return null;
    const tcHcMT = center.tcHcMT || 0;
    const totalR2tMT = center.totalR2tMT || center.packedMT || 0;
    const acceptedMT = center.acceptedMT || 0;
    const pendingAcMT = Math.max(0, tcHcMT - acceptedMT);
    const packingPct = center.procuredMT > 0 ? (center.packedMT / center.procuredMT) * 100 : 0;
    const transVsR2tPct = totalR2tMT > 0 ? (tcHcMT / totalR2tMT) * 100 : 0;
    const transVsProcPct = center.procuredMT > 0 ? (tcHcMT / center.procuredMT) * 100 : 0;
    const acVsTransPct = tcHcMT > 0 ? (acceptedMT / tcHcMT) * 100 : 0;
    const avgPerFarmerMT = center.farmersBilled > 0 ? center.procuredMT / center.farmersBilled : 0;

    const expiredStats = (() => {
      const slots = Array.isArray(center.slots) ? center.slots : [];
      if (slots.length === 0 || !Array.isArray(pndData) || pndData.length === 0) {
        return { count: 0, qtyMT: 0 };
      }
      const pendingIds = extractPendingFarmerIds(pndData);
      const refDate = reportDate instanceof Date && !Number.isNaN(reportDate.getTime()) ? reportDate : new Date();
      let count = 0;
      let qtyQtl = 0;
      for (const slot of slots) {
        const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        if (!fId || !pendingIds.has(fId)) continue;
        const d = parseDate(slot.booking_date);
        if (!d) continue;
        if (workingDaysElapsed(d, refDate) > 7) {
          count += 1;
          qtyQtl += parseFloat(slot.upaj_qtl) || 0;
        }
      }
      return { count, qtyMT: qtyQtl / 10 };
    })();

    const actions = [];
    if (expiredStats.count > 0) {
      actions.push({
        level: expiredStats.qtyMT >= 50 ? 'critical' : 'warning',
        title: `Expired Slots (>7 Days): ${expiredStats.qtyMT.toFixed(2)} MT (${expiredStats.count} slots)`,
        detail: `${expiredStats.count} pending slot(s) have exceeded 7 working days without purchase. Verify farmer turnout or slot cancellation.`,
      });
    }
    if (gunnyInfo && (gunnyInfo.level === 'critical' || gunnyInfo.level === 'warning')) {
      const bales = Math.round(gunnyInfo.balanceBales);
      const days = gunnyInfo.daysRemaining !== null ? `${gunnyInfo.daysRemaining.toFixed(1)}d` : '0d';
      actions.push({
        level: gunnyInfo.level,
        title: `Gunny Bag ${bales <= 0 ? 'Shortage' : 'Low Stock'} (${bales} Bales / ${days})`,
        detail: `Provided ${Math.round(gunnyInfo.receivedBales)} Bales vs Consumed ${Math.round(gunnyInfo.consumedBales)} Bales. Dispatch additional bales to avoid procurement stoppage.`,
      });
    }
    if (pendingAcMT > 0.5) {
      actions.push({
        level: pendingAcMT >= 100 ? 'critical' : 'warning',
        title: `Pending AC Note: ${pendingAcMT.toFixed(2)} MT (${(100 - acVsTransPct).toFixed(1)}% of TC/HC)`,
        detail: `TC/HC dispatched ${tcHcMT.toFixed(2)} MT, AC issued ${acceptedMT.toFixed(2)} MT. Follow up with surveyor/godown for acceptance note.`,
      });
    }
    if (center.r2tMT > 0) {
      const primaryGodown = activeGodownInfo.activeGodowns[0];
      actions.push({
        level: center.r2tMT >= 50 ? 'critical' : 'warning',
        title: `Pending for Transportation: ${center.r2tMT.toFixed(2)} MT`,
        detail: `Packed stock awaiting truck dispatch. ${primaryGodown ? `Active godown: ${primaryGodown.name}${primaryGodown.distanceKm !== null && primaryGodown.distanceKm !== undefined ? ` (${primaryGodown.distanceKm} km)` : ''}.` : ''}`,
      });
    }
    if (center.unpackedMT > 0.5) {
      actions.push({
        level: center.unpackedMT >= 10 ? 'warning' : 'info',
        title: `Unpacked Stock Waiting: ${center.unpackedMT.toFixed(2)} MT`,
        detail: `Procured ${center.procuredMT.toFixed(2)} MT vs Packed ${center.packedMT.toFixed(2)} MT. Prioritize bagging & stitching.`,
      });
    }
    if (center.dueConversionPct !== null && center.dueConversionPct < 50 && center.dueBookedMT > 0) {
      actions.push({
        level: 'warning',
        title: `Low Due-Slot Conversion: ${center.dueConversionPct.toFixed(1)}%`,
        detail: `Procured ${center.procuredMT.toFixed(1)} MT out of ${center.dueBookedMT.toFixed(1)} MT booked up to today (${center.dueSlots} slots). Contact pending farmers.`,
      });
    }

    return {
      tcHcMT,
      totalR2tMT,
      acceptedMT,
      pendingAcMT,
      packingPct,
      transVsR2tPct,
      transVsProcPct,
      acVsTransPct,
      avgPerFarmerMT,
      expiredStats,
      actions,
    };
  }, [center, gunnyInfo, activeGodownInfo, pndData, reportDate]);

  if (!center || !metrics) return null;

  const mult = unit === 'MT' ? 1 : 10;
  const uLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const fmt = (mt, dec = 2) => (Number(mt || 0) * mult).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  const openWhatsApp = (mobile, personName, roleLabel) => {
    const issueSummary =
      metrics.actions.length > 0
        ? metrics.actions.map((a) => `• ${a.title}`).join('\n')
        : `• Procured: ${fmt(center.procuredMT)} ${uLabel} (Running Smooth)`;
    const msg = `नमस्ते ${personName} जी (${roleLabel}),\nकेंद्र: [${center.pcId}] ${center.name}\nअद्यतन स्थिति (KMS 2026-27):\n${issueSummary}\nकृपया पोर्टल पर अद्यतन व आवश्यक कार्यवाही सुनिश्चित करें।`;
    const clean = String(mobile || '').replace(/\D/g, '');
    const prefix = clean.length === 10 ? `91${clean}` : clean;
    window.open(`https://wa.me/${prefix}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const contacts = [
    center.staff?.manager && { role: 'Society Manager', name: center.staff.manager, mobile: center.staff.manager_mobile, cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    center.staff?.operator && { role: 'Data Entry Operator', name: center.staff.operator, mobile: center.staff.operator_mobile, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    center.staff?.society_surveyor && { role: 'Society Surveyor', name: center.staff.society_surveyor, mobile: center.staff.society_surveyor_mobile, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    center.staff?.godown_surveyor && { role: 'Godown Surveyor', name: center.staff.godown_surveyor, mobile: center.staff.godown_surveyor_mobile, cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  ].filter(Boolean);

  const maxSlotQtyMT = Math.max(1, ...center.slotsByDate.map((d) => d.qtyMT || 0));

  const netDueMT = Math.max(0, (center.dueBookedMT || 0) - metrics.expiredStats.qtyMT);
  const netDueSlots = Math.max(0, (center.dueSlots || 0) - metrics.expiredStats.count);

  const funnelStages = [
    { label: 'Due Booked', val: center.dueBookedMT, sub: `${center.dueSlots} slots`, color: 'bg-slate-500' },
    { label: 'Expired Slots (>7 Days)', val: metrics.expiredStats.qtyMT, sub: `${metrics.expiredStats.count} slots`, color: 'bg-rose-500' },
    { label: 'Due After − Expired', val: netDueMT, sub: `${netDueSlots} slots`, color: 'bg-amber-500' },
    { label: 'Procured', val: center.procuredMT, sub: `${center.farmersBilled} farmers`, color: 'bg-emerald-500' },
    { label: 'Packed', val: center.packedMT, sub: `${metrics.packingPct.toFixed(1)}% packed`, color: 'bg-indigo-500' },
    { label: 'Transported (TC/HC)', val: metrics.tcHcMT, sub: `${metrics.transVsR2tPct.toFixed(1)}% of R2T`, color: 'bg-teal-500' },
    { label: 'AC Note Issued', val: metrics.acceptedMT, sub: `${metrics.acVsTransPct.toFixed(1)}% of TC/HC`, color: 'bg-blue-600' },
  ];
  const funnelMax = Math.max(1, ...funnelStages.map((s) => s.val || 0));

  return (
    <div className="module-page fade-in" ref={pageRef}>
      {/* Executive Center Hero (Matches Dashboard Hero Theme) */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-indigo-950 text-white p-5 shadow-lg border border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-wheat-500 text-white font-mono">
                {center.pcId}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-navy-100 capitalize">
                {center.category} • {center.tehsil}
              </span>
              {center.isConvertedAtDate && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/30 capitalize">
                  Converted ({center.initialCategory} → {center.category})
                </span>
              )}
              {center.isPortalSplit && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-400/20 text-cyan-200 border border-cyan-300/30">
                  Portal G+S Split Merged
                </span>
              )}
              {center.flags.length > 0 ? (
                <StatusBadge level={center.flags[0].level} label={center.flags[0].label} size="xs" />
              ) : (
                <StatusBadge level="ok" label="Running Smooth" size="xs" />
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold font-family-devanagari mt-2 tracking-tight">
              {center.name}
            </h2>
            {center.godown && (
              <p className="text-xs text-navy-200 mt-1 flex items-center gap-1.5 font-family-devanagari">
                <Warehouse className="w-3.5 h-3.5 text-navy-300 shrink-0" />
                <span>{center.godown}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 no-pdf shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors border border-white/15"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
            {center.staff?.manager_mobile && (
              <button
                type="button"
                onClick={() => openWhatsApp(center.staff.manager_mobile, center.staff.manager, 'Manager')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold shadow-xs transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Manager</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => pageRef.current && exportToPDF(pageRef.current, `center_${center.pcId}`, `${center.pcId} Deep Analysis`)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* 6 High-Signal Executive KPI Tiles (Same KPICard Component as Dashboard) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KPICard
          accent="emerald"
          titleHindi="कुल उपार्जन व किसान संख्या"
          titleEnglish="Procured & Farmers Billed"
          value={`${fmt(center.procuredMT)} ${uLabel}`}
          icon={TrendingUp}
          trend={center.todayPackMT > 0 ? 'up' : 'neutral'}
          trendValue={`+${fmt(center.todayPackMT, 1)} ${uLabel} today`}
          subValue={`${center.farmersBilled.toLocaleString('en-IN')} seller farmers`}
          subLabel={`Avg per farmer: ${fmt(metrics.avgPerFarmerMT)} ${uLabel}`}
        />
        <KPICard
          accent="teal"
          titleHindi="परिवहन प्रगति (TC/HC)"
          titleEnglish="Transport & Pending Lift"
          value={`${metrics.transVsR2tPct.toFixed(1)}%`}
          icon={Truck}
          trend={metrics.transVsR2tPct >= 80 ? 'up' : 'neutral'}
          trendValue={`vs Proc: ${metrics.transVsProcPct.toFixed(1)}%`}
          subValue={`TC/HC: ${fmt(metrics.tcHcMT, 1)} ${uLabel}`}
          subLabel={`Pending for Transport: ${fmt(center.r2tMT)} ${uLabel}`}
        />
        <KPICard
          accent="navy"
          titleHindi="स्वीकृति पत्रक (AC Note)"
          titleEnglish="AC Note vs Transport & Pending"
          value={`${metrics.acVsTransPct.toFixed(1)}%`}
          icon={FileCheck}
          alert={metrics.pendingAcMT >= 100 ? 'critical' : metrics.pendingAcMT > 10 ? 'warning' : null}
          trend={metrics.acVsTransPct >= 90 ? 'up' : 'neutral'}
          trendValue={`AC: ${fmt(metrics.acceptedMT, 1)} ${uLabel}`}
          subValue={`Pending AC Note: ${fmt(metrics.pendingAcMT)} ${uLabel}`}
          subLabel={`vs TC/HC: ${fmt(metrics.tcHcMT, 1)} ${uLabel}`}
        />
        <KPICard
          accent="amber"
          titleHindi="वारदाना / बारदाना स्टॉक"
          titleEnglish="Gunny Bag Stock (गठान)"
          value={gunnyInfo ? `${Math.round(gunnyInfo.balanceBales).toLocaleString('en-IN')} गठान` : '—'}
          icon={Boxes}
          alert={gunnyInfo?.level === 'critical' ? 'critical' : gunnyInfo?.level === 'warning' ? 'warning' : null}
          trendValue={gunnyInfo?.daysRemaining !== null && gunnyInfo?.daysRemaining !== undefined ? `${gunnyInfo.daysRemaining.toFixed(1)} days left` : undefined}
          subValue={gunnyInfo ? `प्रदाय: ${Math.round(gunnyInfo.receivedBales)} • उपयोग: ${Math.round(gunnyInfo.consumedBales)} गठान` : 'Google Sheet sync pending'}
          subLabel={gunnyInfo ? `${gunnyInfo.balanceBags.toLocaleString('en-IN')} bags balance` : undefined}
        />
        <KPICard
          accent="indigo"
          titleHindi="पैकिंग क्षमता व अवशेष स्टॉक"
          titleEnglish="Packing & Unpacked Stock"
          value={`${metrics.packingPct.toFixed(1)}%`}
          icon={Package}
          alert={center.unpackedMT >= 10 ? 'warning' : null}
          subValue={`Packed: ${fmt(center.packedMT, 1)} ${uLabel} (${center.bags.toLocaleString('en-IN')} bags)`}
          subLabel={`Unpacked waiting: ${fmt(center.unpackedMT)} ${uLabel}`}
        />
        <KPICard
          accent="blue"
          titleHindi="देय स्लॉट रूपांतरण (≤ आज)"
          titleEnglish="Due-Slot Conversion"
          value={center.dueConversionPct !== null ? `${center.dueConversionPct.toFixed(1)}%` : '—'}
          icon={Calendar}
          alert={center.dueBookedMT > 0 && center.dueConversionPct < 40 ? 'warning' : null}
          subValue={`Booked Due: ${fmt(center.dueBookedMT, 1)} ${uLabel} (${center.dueSlots} slots)`}
          subLabel={`Upcoming: ${fmt(center.upcomingBookedMT, 1)} ${uLabel} (${center.upcomingSlots} slots)`}
        />
      </div>

      {/* End-to-End Procurement Funnel + Actionable Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="section-card space-y-3.5">
          <h3 className="section-title mb-0">एंड-टू-एंड उपार्जन फ़नल / Procurement Funnel ({uLabel})</h3>
          <div className="space-y-3">
            {funnelStages.map((st) => {
              const widthPct = Math.min(100, Math.max(2, (st.val / funnelMax) * 100));
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{st.label}</span>
                    <span className="tabular-nums font-bold text-slate-900">
                      {fmt(st.val)} {uLabel} <span className="text-[11px] font-normal text-slate-500">({st.sub})</span>
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-200/70 overflow-hidden">
                    <div className={`h-full rounded-full ${st.color} transition-all duration-500`} style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="section-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="section-title mb-0">तत्काल कार्यवाही बिंदु / Actionable Diagnostics</h3>
            {gunnyInfo && (
              <button
                type="button"
                onClick={() => {
                  const msg = buildGunnyWhatsAppAlert({ singleCenter: gunnyInfo });
                  const mob = gunnyInfo.staff?.manager_mobile ? `91${gunnyInfo.staff.manager_mobile}` : '';
                  window.open(`https://wa.me/${mob}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Send Gunny Alert
              </button>
            )}
          </div>
          {metrics.actions.length > 0 ? (
            <div className="space-y-2.5">
              {metrics.actions.map((act, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs ${
                    act.level === 'critical'
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : act.level === 'warning'
                      ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                      : 'bg-sky-50/70 border-sky-200 text-sky-900'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{act.title}</span>
                  </div>
                  <p className="mt-1 opacity-90 leading-relaxed">{act.detail}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>All operational stages (Slots, Packing, Transport, AC Note & Gunny Stock) are on track.</span>
            </div>
          )}
        </div>
      </div>

      {/* Two-Column Deep Dive: Slot Schedule & Historical / Godowns / Contacts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="section-card p-0 overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-bold text-navy-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-navy-700" />
              <span>दिनांकवार स्लॉट समय-सारणी / Slot Schedule ({center.totalSlots})</span>
            </span>
          </div>
          {center.slotsByDate.length > 0 ? (
            <div className="overflow-x-auto max-h-[420px]">
              <table className="data-table w-full">
                <thead>
                  <tr>
                    <th className="text-left">Date</th>
                    <th className="text-left">Window</th>
                    <th className="text-right">Slots</th>
                    <th className="text-right">Booked ({uLabel})</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {center.slotsByDate.map((d) => {
                    const barW = Math.max(4, (d.qtyMT / maxSlotQtyMT) * 100);
                    return (
                      <tr key={d.date} className={d.bucket === 'today' ? 'bg-amber-50/60 font-semibold' : ''}>
                        <td className="font-mono text-xs">{d.date}</td>
                        <td>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              d.bucket === 'today'
                                ? 'bg-amber-100 text-amber-800'
                                : d.bucket === 'past'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-sky-50 text-sky-700'
                            }`}
                          >
                            {d.bucket === 'today' ? 'Today' : d.bucket === 'past' ? 'Past Due' : 'Upcoming'}
                          </span>
                        </td>
                        <td className="text-right text-xs">{d.slots}</td>
                        <td className="text-right text-xs">
                          <div className="font-semibold">{fmt(d.qtyMT)}</div>
                          <div className="w-20 ml-auto h-1 rounded-full bg-slate-200 mt-1 overflow-hidden">
                            <div className="h-full bg-blue-600 rounded-full" style={{ width: `${barW}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-slate-400 py-10 text-center">No slot schedule recorded yet.</div>
          )}
        </div>

        <div className="space-y-5">
          {center.prevYearMT !== null && (
            <div className="section-card space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="section-title mb-0">
                  KMS 2025-26 YoY Benchmark ({center.pcId2025})
                </span>
                <span className="text-xs font-semibold text-indigo-700 tabular-nums">
                  Rank #{center.rank2026 ?? '—'} (was #{center.rank2025 ?? '—'}) • Share {center.sharePct2026.toFixed(1)}% (was {center.sharePct2025.toFixed(1)}%)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="well !p-3">
                  <div className="text-[10px] text-slate-500">2025-26 Total</div>
                  <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{fmt(center.prevYearMT)} {uLabel}</div>
                  <div className="text-[10px] text-slate-500">{center.prevYearFarmers} farmers</div>
                </div>
                <div className="well !p-3">
                  <div className="text-[10px] text-slate-500">YoY Change</div>
                  <div className={`text-sm font-bold tabular-nums mt-0.5 ${center.yoyDiffMT >= 0 ? 'text-emerald-700' : 'text-orange-700'}`}>
                    {center.yoyDiffMT >= 0 ? '+' : ''}{fmt(center.yoyDiffMT)} {uLabel}
                  </div>
                  <div className="text-[10px] text-slate-500">{center.yoyPct >= 0 ? '+' : ''}{center.yoyPct?.toFixed(1)}%</div>
                </div>
                <div className="well !p-3">
                  <div className="text-[10px] text-slate-500">vs Last Year</div>
                  <div className="text-sm font-bold text-indigo-800 tabular-nums mt-0.5">{center.progressVsPrevPct?.toFixed(1)}%</div>
                  <div className="text-[10px] text-slate-500">Achieved</div>
                </div>
              </div>
              {center.matchNote && center.matchStatus !== 'exact' && (
                <div className="text-[11px] text-indigo-800 bg-indigo-50/40 rounded-lg px-3 py-2 border border-indigo-100 font-family-devanagari">
                  {center.matchNote}
                </div>
              )}
            </div>
          )}

          {center.isPortalSplit && center.byPortalType && (
            <div className="section-card space-y-2.5 border-l-4 border-l-cyan-500">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="section-title mb-0">Portal Center-Type Split Breakdown (Merged under {center.pcId})</h3>
                <span className="text-[11px] font-semibold text-cyan-700">Godown + Society Period Sum</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {['godown', 'society'].map((pt) => {
                  const b = center.byPortalType[pt];
                  if (!b) return null;
                  return (
                    <div key={pt} className="well !p-3">
                      <div className="text-[11px] font-bold uppercase text-slate-600">{pt === 'godown' ? 'गोदाम स्तर (Godown)' : 'समिति स्तर (Society)'}</div>
                      <div className="mt-1 font-mono text-slate-900 font-bold">
                        Proc: {fmt(b.procQtl / 10)} {uLabel} • TC/HC: {fmt(b.tcHcQtl / 10)} {uLabel}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        AC: {fmt(b.acQtl / 10)} {uLabel} • Farmers: {b.farmers}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {Array.isArray(center.conversionHistory) && center.conversionHistory.length > 0 && (
            <div className="section-card space-y-2.5">
              <h3 className="section-title mb-0">श्रेणी परिवर्तन इतिहास / Category Conversion Audit Log</h3>
              <div className="space-y-2">
                {center.conversionHistory.map((tr) => (
                  <div
                    key={tr.id}
                    className={`p-3 rounded-xl border text-xs ${
                      tr.status === 'voided'
                        ? 'border-slate-200 bg-slate-50/70 text-slate-500 line-through'
                        : 'border-amber-200 bg-amber-50/50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="capitalize">
                        {tr.previousCategory} → {tr.newCategory} (w.e.f. {tr.effectiveDate})
                      </span>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white border border-slate-200">
                        {tr.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1">{tr.reason}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Auth: {tr.authorizedBy} • Ref: {tr.authorizationRef}
                      {tr.relatedGodown ? ` • Godown: ${tr.relatedGodown}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeGodownInfo.activeGodowns.length > 0 && (
            <div className="section-card space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="section-title mb-0">सक्रिय टैग गोदाम / Active Mapped Godown (Last AC Note)</h3>
                {activeGodownInfo.lastAcEntry && (
                  <span className="text-[11px] font-mono text-slate-500">
                    AC: {activeGodownInfo.lastAcEntry.acNoteNo} ({activeGodownInfo.lastAcEntry.transportDateIso || '—'})
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {activeGodownInfo.activeGodowns.map((g, i) => (
                  <div key={g.godownId || g.name || i} className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 font-family-devanagari flex items-center gap-1.5 flex-wrap">
                        <span>{g.originalPriority ? `${g.originalPriority}. ` : ''}{g.name}</span>
                        {g.fromAcNote && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                        {g.weighbridge && (
                          <span className="inline-flex items-center gap-1"><Scale className="w-3 h-3" /> {g.weighbridge}</span>
                        )}
                        {g.portalGodownName && !g.weighbridge && (
                          <span className="font-mono">{g.portalGodownName}</span>
                        )}
                      </div>
                    </div>
                    {g.distanceKm !== null && g.distanceKm !== undefined && (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] shrink-0 inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {g.distanceKm} km
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="section-card space-y-2.5">
            <h3 className="section-title mb-0">प्रभारी संपर्क / Staff Contacts & 1-Click Follow-Up</h3>
            {contacts.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {contacts.map((ct) => (
                  <div key={ct.role} className="p-3 rounded-xl border border-slate-200 bg-white/80 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded border ${ct.cls}`}>
                        {ct.role}
                      </span>
                      <div className="text-xs font-semibold text-slate-900 mt-1 truncate font-family-devanagari">{ct.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{ct.mobile || '—'}</div>
                    </div>
                    {ct.mobile && (
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={`tel:${ct.mobile}`}
                          className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                          title="Call"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => openWhatsApp(ct.mobile, ct.name, ct.role)}
                          className="p-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 transition-colors"
                          title="Send WhatsApp"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500">No contact directory record linked for {center.pcId}.</div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Quick Navigation */}
      {onNavigate && (
        <div className="flex flex-wrap justify-end gap-2 no-pdf">
          <button
            type="button"
            onClick={() => { onClose(); onNavigate('gunny'); }}
            className="btn-outline text-xs"
          >
            Open Gunny Bag Stock
          </button>
          <button
            type="button"
            onClick={() => { onClose(); onNavigate('pendingac'); }}
            className="btn-outline text-xs"
          >
            Open Pending AC Note
          </button>
          <button
            type="button"
            onClick={() => { onClose(); onNavigate('messenger'); }}
            className="btn-primary text-xs"
          >
            Open Messenger
          </button>
        </div>
      )}
    </div>
  );
}
