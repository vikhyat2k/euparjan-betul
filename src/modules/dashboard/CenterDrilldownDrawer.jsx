import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  X,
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
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { buildGunnyWhatsAppAlert } from '../../utils/gunnySheet.js';
import { exportToPDF } from '../../utils/exportUtils.js';

export function CenterDrilldownDrawer({ center, gunnyInfo = null, unit = 'MT', onClose, onNavigate }) {
  const pageRef = useRef(null);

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

    // Actionable recommendations prioritized by severity
    const actions = [];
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
      actions.push({
        level: center.r2tMT >= 50 ? 'critical' : 'warning',
        title: `Pending for Transportation: ${center.r2tMT.toFixed(2)} MT`,
        detail: `Packed stock awaiting truck dispatch. ${center.mappedGodowns?.length > 0 ? `Primary godown: ${center.mappedGodowns[0].name} (${center.mappedGodowns[0].distanceKm} km).` : ''}`,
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
      actions,
    };
  }, [center, gunnyInfo]);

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

  const funnelStages = [
    { label: 'Due Booked', val: center.dueBookedMT, sub: `${center.dueSlots} slots`, color: 'bg-slate-500' },
    { label: 'Procured', val: center.procuredMT, sub: `${center.farmersBilled} farmers`, color: 'bg-emerald-500' },
    { label: 'Packed', val: center.packedMT, sub: `${metrics.packingPct.toFixed(1)}% packed`, color: 'bg-indigo-500' },
    { label: 'Transported (TC/HC)', val: metrics.tcHcMT, sub: `${metrics.transVsR2tPct.toFixed(1)}% of R2T`, color: 'bg-teal-500' },
    { label: 'AC Note Issued', val: metrics.acceptedMT, sub: `${metrics.acVsTransPct.toFixed(1)}% of TC/HC`, color: 'bg-blue-600' },
  ];
  const funnelMax = Math.max(1, ...funnelStages.map((s) => s.val || 0));

  return (
    <div className="fixed inset-0 z-50 bg-[#F0F4F8] overflow-y-auto fade-in" ref={pageRef}>
      {/* Sticky Full-Page Header */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-6 py-3.5 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Dashboard</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-navy-900 text-white">
                  {center.pcId}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 capitalize">
                  {center.category} • {center.tehsil}
                </span>
                {center.flags.length > 0 ? (
                  <StatusBadge level={center.flags[0].level} label={center.flags[0].label} size="xs" />
                ) : (
                  <StatusBadge level="ok" label="Running Smooth" size="xs" />
                )}
              </div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1 font-family-devanagari truncate">
                {center.name}
              </h1>
              {center.godown && (
                <div className="text-xs text-slate-500 flex items-center gap-1.5 font-family-devanagari">
                  <Warehouse className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{center.godown}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 no-pdf">
            {center.staff?.manager_mobile && (
              <button
                type="button"
                onClick={() => openWhatsApp(center.staff.manager_mobile, center.staff.manager, 'Manager')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp Manager</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => pageRef.current && exportToPDF(pageRef.current, `center_${center.pcId}`, `${center.pcId} Deep Analysis`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              title="Close (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        {/* 1. 6-Card Executive KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Procured & Farmers</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">{fmt(center.procuredMT)} {uLabel}</div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {center.farmersBilled} farmers • Avg {fmt(metrics.avgPerFarmerMT)} {uLabel}/farmer
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Due-Slot Conversion (≤ Today)</span>
              <Calendar className="w-4 h-4 text-sky-600" />
            </div>
            <div className="text-2xl font-extrabold text-sky-700 mt-1.5 tabular-nums">
              {center.dueConversionPct !== null ? `${center.dueConversionPct.toFixed(1)}%` : '—'}
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              Due: {fmt(center.dueBookedMT, 1)} {uLabel} ({center.dueSlots}) • Upcoming: {fmt(center.upcomingBookedMT, 1)} ({center.upcomingSlots})
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Packing & Unpacked Stock</span>
              <Package className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-extrabold text-indigo-700 mt-1.5 tabular-nums">{metrics.packingPct.toFixed(1)}%</div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              Packed: {fmt(center.packedMT, 1)} {uLabel} ({center.bags.toLocaleString('en-IN')} bags) • Unpacked: <span className={center.unpackedMT > 0 ? 'font-bold text-amber-700' : ''}>{fmt(center.unpackedMT)} {uLabel}</span>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Transport & Pending Lift</span>
              <Truck className="w-4 h-4 text-teal-600" />
            </div>
            <div className="text-2xl font-extrabold text-teal-700 mt-1.5 tabular-nums">{metrics.transVsR2tPct.toFixed(1)}% <span className="text-xs font-semibold text-slate-500">vs R2T</span></div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              TC/HC: {fmt(metrics.tcHcMT, 1)} {uLabel} ({metrics.transVsProcPct.toFixed(1)}% Proc) • Pending: <span className={center.r2tMT > 0 ? 'font-bold text-amber-700' : ''}>{fmt(center.r2tMT)} {uLabel}</span>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Acceptance Note (स्वीकृति पत्रक)</span>
              <FileCheck className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-extrabold text-blue-700 mt-1.5 tabular-nums">{metrics.acVsTransPct.toFixed(1)}% <span className="text-xs font-semibold text-slate-500">vs TC/HC</span></div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              AC Issued: {fmt(metrics.acceptedMT)} {uLabel} • Pending AC: <span className={metrics.pendingAcMT > 0 ? 'font-bold text-rose-700' : ''}>{fmt(metrics.pendingAcMT)} {uLabel}</span>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">Bardana / Gunny Stock (गठान)</span>
              <Boxes className="w-4 h-4 text-amber-600" />
            </div>
            {gunnyInfo ? (
              <>
                <div className={`text-2xl font-extrabold mt-1.5 tabular-nums ${gunnyInfo.balanceBales <= 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {Math.round(gunnyInfo.balanceBales).toLocaleString('en-IN')} गठान
                  <span className="text-xs font-semibold text-slate-500 ml-1.5">
                    ({gunnyInfo.daysRemaining !== null ? `${gunnyInfo.daysRemaining.toFixed(1)}d left` : '—'})
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  प्रदाय: {Math.round(gunnyInfo.receivedBales)} • उपयोग: {Math.round(gunnyInfo.consumedBales)} गठान
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-400 mt-3">Google Sheet sync pending</div>
            )}
          </div>
        </div>

        {/* 2. End-to-End Pipeline Funnel + Prioritized Action Items */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs space-y-3.5">
            <h2 className="text-sm font-bold text-slate-900">End-to-End Procurement Funnel ({uLabel})</h2>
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
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${st.color} transition-all duration-500`} style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Actionable Diagnostics & Next Steps</h2>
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

        {/* 3. Two-Column Deep Dive: Slot Schedule & Historical / Godowns / Contacts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Date-wise Slot Arrival Schedule */}
          <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs">
            <div className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-navy-700" />
              <span>Date-wise Slot Arrival Schedule ({center.totalSlots} total slots)</span>
            </div>
            {center.slotsByDate.length > 0 ? (
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[420px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-100 z-10">
                    <tr className="text-[10px] font-bold uppercase text-slate-600 border-b border-slate-200">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Window</th>
                      <th className="py-2.5 px-3 text-right">Slots</th>
                      <th className="py-2.5 px-3 text-right">Booked ({uLabel})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {center.slotsByDate.map((d) => {
                      const barW = Math.max(4, (d.qtyMT / maxSlotQtyMT) * 100);
                      return (
                        <tr key={d.date} className={d.bucket === 'today' ? 'bg-amber-50/70 font-semibold' : ''}>
                          <td className="py-2 px-3 font-mono">{d.date}</td>
                          <td className="py-2 px-3">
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
                          <td className="py-2 px-3 text-right">{d.slots}</td>
                          <td className="py-2 px-3 text-right">
                            <div className="font-semibold">{fmt(d.qtyMT)}</div>
                            <div className="w-20 ml-auto h-1 rounded-full bg-slate-100 mt-1 overflow-hidden">
                              <div className="h-full bg-blue-500 rounded-full" style={{ width: `${barW}%` }} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-slate-400 py-8 text-center">No slot schedule recorded yet.</div>
            )}
          </div>

          {/* Right Column: Historical YoY, Mapped Godowns & Contacts */}
          <div className="space-y-5">
            {center.prevYearMT !== null && (
              <div className="rounded-2xl bg-white border border-indigo-200/80 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                    KMS 2025-26 Historical Benchmark ({center.pcId2025})
                  </div>
                  <div className="text-xs font-semibold text-indigo-700 tabular-nums">
                    Rank #{center.rank2026 ?? '—'} (was #{center.rank2025 ?? '—'}) • Share {center.sharePct2026.toFixed(1)}% (was {center.sharePct2025.toFixed(1)}%)
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-indigo-50/50">
                    <div className="text-[10px] text-slate-500">2025-26 Total</div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{fmt(center.prevYearMT)} {uLabel}</div>
                    <div className="text-[10px] text-slate-500">{center.prevYearFarmers} farmers</div>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50/50">
                    <div className="text-[10px] text-slate-500">YoY Change</div>
                    <div className={`text-sm font-bold tabular-nums mt-0.5 ${center.yoyDiffMT >= 0 ? 'text-emerald-700' : 'text-orange-700'}`}>
                      {center.yoyDiffMT >= 0 ? '+' : ''}{fmt(center.yoyDiffMT)} {uLabel}
                    </div>
                    <div className="text-[10px] text-slate-500">{center.yoyPct >= 0 ? '+' : ''}{center.yoyPct?.toFixed(1)}%</div>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50/50">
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

            {center.mappedGodowns.length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Mapped Transport Godowns (प्रथम चक्र)
                </div>
                <div className="space-y-2">
                  {center.mappedGodowns.map((g, i) => (
                    <div key={g.godownId} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 font-family-devanagari">
                          {i + 1}. {g.name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span className="inline-flex items-center gap-1"><Scale className="w-3 h-3" /> {g.weighbridge}</span>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] shrink-0 inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {g.distanceKm} km
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Staff Contacts & 1-Click Follow-Up
              </div>
              {contacts.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {contacts.map((ct) => (
                    <div key={ct.role} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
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
          <div className="flex flex-wrap justify-end gap-2 pt-2 no-pdf">
            <button
              type="button"
              onClick={() => { onClose(); onNavigate('gunny'); }}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              Open Gunny Bag Stock
            </button>
            <button
              type="button"
              onClick={() => { onClose(); onNavigate('pendingac'); }}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              Open Pending AC Note
            </button>
            <button
              type="button"
              onClick={() => { onClose(); onNavigate('messenger'); }}
              className="px-4 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-xs font-semibold text-white transition-colors"
            >
              Open Messenger
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
