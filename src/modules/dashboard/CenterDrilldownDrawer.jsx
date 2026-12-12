import React from 'react';
import { X, Phone, MessageCircle, MapPin, Warehouse, Scale, AlertTriangle, CheckCircle2, Calendar } from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { buildGunnyWhatsAppAlert } from '../../utils/gunnySheet.js';

export function CenterDrilldownDrawer({ center, gunnyInfo = null, unit = 'MT', onClose, onNavigate }) {
  if (!center) return null;

  const mult = unit === 'MT' ? 1 : 10;
  const uLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const fmt = (mt) => (mt * mult).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const openWhatsApp = (mobile, personName, roleLabel) => {
    const issueSummary =
      center.flags.length > 0
        ? center.flags.map((f) => `• ${f.label}`).join('\n')
        : `• Procured: ${fmt(center.procuredMT)} ${uLabel}`;
    const msg = `नमस्ते ${personName} जी (${roleLabel}),\nकेंद्र: [${center.pcId}] ${center.name}\nअद्यतन स्थिति (KMS 2026-27):\n${issueSummary}\nकृपया पोर्टल पर अद्यतन व आवश्यक कार्यवाही सुनिश्चित करें।`;
    window.open(`https://wa.me/91${mobile}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const contacts = [
    center.staff?.manager && { role: 'Society Manager', name: center.staff.manager, mobile: center.staff.manager_mobile, cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    center.staff?.operator && { role: 'Data Entry Operator', name: center.staff.operator, mobile: center.staff.operator_mobile, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    center.staff?.society_surveyor && { role: 'Society Surveyor', name: center.staff.society_surveyor, mobile: center.staff.society_surveyor_mobile, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    center.staff?.godown_surveyor && { role: 'Godown Surveyor', name: center.staff.godown_surveyor, mobile: center.staff.godown_surveyor_mobile, cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-navy-900 to-slate-900 text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-amber-400 text-navy-950 font-mono text-xs font-bold">
                {center.pcId}
              </span>
              <span className="px-2 py-0.5 rounded bg-white/15 text-xs font-semibold capitalize">
                {center.category}
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10 text-xs text-slate-200">
                {center.tehsil}
              </span>
            </div>
            <h3 className="text-sm font-bold font-family-devanagari mt-2 leading-snug">{center.name}</h3>
            {center.godown && (
              <p className="text-xs text-slate-300 mt-1 flex items-center gap-1.5 font-family-devanagari">
                <Warehouse className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>{center.godown}</span>
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Close drawer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Bottleneck Flags */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Operational Diagnostics
            </div>
            {center.flags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {center.flags.map((f) => (
                  <StatusBadge key={f.id} level={f.level} label={f.label} />
                ))}
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>No critical bottlenecks flagged</span>
              </div>
            )}
          </div>

          {/* Pipeline Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[10px] font-semibold text-slate-500 uppercase">Slots Due (≤ Today)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
                {fmt(center.dueBookedMT)} {uLabel}
              </div>
              <div className="text-[11px] text-slate-500">{center.dueSlots} booked slots</div>
            </div>
            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
              <div className="text-[10px] font-semibold text-emerald-700 uppercase">Total Procured</div>
              <div className="text-base font-bold text-emerald-900 mt-0.5 tabular-nums">
                {fmt(center.procuredMT)} {uLabel}
              </div>
              <div className="text-[11px] text-emerald-700">
                {center.farmersBilled.toLocaleString('en-IN')} seller farmers • {center.dueConversionPct !== null ? `${center.dueConversionPct.toFixed(1)}% conv.` : 'No due slots'}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/50">
              <div className="text-[10px] font-semibold text-blue-700 uppercase">Packed / Today</div>
              <div className="text-base font-bold text-blue-900 mt-0.5 tabular-nums">
                {fmt(center.packedMT)} {uLabel}
              </div>
              <div className="text-[11px] text-blue-700">
                +{fmt(center.todayPackMT)} today ({center.bags.toLocaleString('en-IN')} bags)
              </div>
            </div>
            <div className={`p-3 rounded-xl border ${center.unpackedMT > 0 ? 'border-orange-300 bg-orange-50' : 'border-slate-200 bg-white'}`}>
              <div className="text-[10px] font-semibold text-slate-600 uppercase">Unpacked Stock</div>
              <div className={`text-base font-bold mt-0.5 tabular-nums ${center.unpackedMT > 0 ? 'text-orange-800' : 'text-slate-700'}`}>
                {fmt(center.unpackedMT)} {uLabel}
              </div>
              <div className="text-[11px] text-slate-500">Procured − Packed</div>
            </div>
            <div className={`p-3 rounded-xl border ${center.r2tMT > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
              <div className="text-[10px] font-semibold text-slate-600 uppercase">Pending for Transportation</div>
              <div className={`text-base font-bold mt-0.5 tabular-nums ${center.r2tMT > 0 ? 'text-amber-800' : 'text-slate-700'}`}>
                {fmt(center.r2tMT)} {uLabel}
              </div>
              <div className="text-[11px] text-slate-500">Lifted: {fmt(center.liftedMT)} {uLabel}</div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-white">
              <div className="text-[10px] font-semibold text-slate-500 uppercase">Upcoming / Avg Slot</div>
              <div className="text-base font-bold text-navy-900 mt-0.5 tabular-nums">
                {fmt(center.upcomingBookedMT)} {uLabel}
              </div>
              <div className="text-[11px] text-slate-500">
                {center.upcomingSlots} future • {center.avgQtyPerSlotMT !== null ? `${fmt(center.avgQtyPerSlotMT)}/slot` : '—'}
              </div>
            </div>
          </div>

          {/* Bardana / Gunny Bag Stock */}
          {gunnyInfo && (
            <div className={`p-3.5 rounded-xl border space-y-2 ${
              gunnyInfo.level === 'critical'
                ? 'border-rose-200 bg-rose-50/50'
                : gunnyInfo.level === 'warning'
                ? 'border-amber-200 bg-amber-50/50'
                : 'border-emerald-200 bg-emerald-50/40'
            }`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-800 font-family-devanagari">
                  वारदाना / बारदाना स्टॉक (Gunny Bags)
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge level={gunnyInfo.level} size="xs" />
                  <button
                    type="button"
                    onClick={() => {
                      const msg = buildGunnyWhatsAppAlert({ singleCenter: gunnyInfo });
                      const mob = gunnyInfo.staff?.manager_mobile ? `91${gunnyInfo.staff.manager_mobile}` : '';
                      window.open(`https://wa.me/${mob}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors"
                  >
                    <MessageCircle className="w-3 h-3" />
                    WhatsApp Alert
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">प्राप्त (गठान)</div>
                  <div className="font-bold text-slate-800">{gunnyInfo.receivedBales.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="text-[10px] text-slate-400">{gunnyInfo.receivedBags.toLocaleString('en-IN')} नग</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">उपयोग (गठान)</div>
                  <div className="font-bold text-slate-800">{gunnyInfo.consumedBales.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                  <div className="text-[10px] text-slate-400">{gunnyInfo.consumedBags.toLocaleString('en-IN')} नग</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">शेष (गठान)</div>
                  <div className={`font-bold ${gunnyInfo.balanceBales <= 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {gunnyInfo.balanceBales.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-slate-400">{gunnyInfo.balanceBags.toLocaleString('en-IN')} नग</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">शेष दिन (Days Left)</div>
                  <div className="font-bold text-slate-900">
                    {gunnyInfo.daysRemaining !== null ? `${gunnyInfo.daysRemaining.toFixed(1)} दिन` : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* KMS 2025-26 Historical Benchmark */}
          {center.prevYearMT !== null && (
            <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-900">
                  KMS 2025-26 Historical Reference ({center.pcId2025})
                </div>
                <div className="text-[11px] font-semibold text-indigo-700 tabular-nums">
                  Rank #{center.rank2026 ?? '—'} (was #{center.rank2025 ?? '—'}) • Share {center.sharePct2026.toFixed(1)}% (was {center.sharePct2025.toFixed(1)}%)
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[10px] text-slate-500">2025-26 Total</div>
                  <div className="font-bold text-slate-900 tabular-nums">{fmt(center.prevYearMT)} {uLabel}</div>
                  <div className="text-[10px] text-slate-500">{center.prevYearFarmers} farmers</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">YoY Change</div>
                  <div className={`font-bold tabular-nums ${center.yoyDiffMT >= 0 ? 'text-emerald-700' : 'text-orange-700'}`}>
                    {center.yoyDiffMT >= 0 ? '+' : ''}{fmt(center.yoyDiffMT)} {uLabel}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {center.yoyPct >= 0 ? '+' : ''}{center.yoyPct?.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">vs Last Year</div>
                  <div className="font-bold text-indigo-800 tabular-nums">{center.progressVsPrevPct?.toFixed(1)}%</div>
                  <div className="text-[10px] text-slate-500">Achieved</div>
                </div>
              </div>
              {center.matchNote && center.matchStatus !== 'exact' && (
                <div className="text-[11px] text-indigo-800 bg-white/80 rounded-lg px-2.5 py-1.5 border border-indigo-100 font-family-devanagari">
                  {center.matchNote}
                </div>
              )}
            </div>
          )}

          {/* Slot Arrival Schedule */}
          {center.slotsByDate.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Date-wise Slot Schedule ({center.totalSlots} total slots)</span>
              </div>
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 border-b border-slate-200">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Window</th>
                      <th className="py-2 px-3 text-right">Slots</th>
                      <th className="py-2 px-3 text-right">Booked ({uLabel})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {center.slotsByDate.map((d) => (
                      <tr key={d.date} className={d.bucket === 'today' ? 'bg-amber-50/60 font-semibold' : ''}>
                        <td className="py-1.5 px-3 font-mono">{d.date}</td>
                        <td className="py-1.5 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              d.bucket === 'today'
                                ? 'bg-amber-100 text-amber-800'
                                : d.bucket === 'past'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {d.bucket === 'today' ? 'Today' : d.bucket === 'past' ? 'Past Due' : 'Upcoming'}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-right">{d.slots}</td>
                        <td className="py-1.5 px-3 text-right font-semibold">{fmt(d.qtyMT)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Mapped Godowns (for Society Centers) */}
          {center.mappedGodowns.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Mapped Transport Godowns (प्रथम चक्र)
              </div>
              <div className="space-y-2">
                {center.mappedGodowns.map((g, i) => (
                  <div key={g.godownId} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 font-family-devanagari">
                        {i + 1}. {g.name}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                        <span className="inline-flex items-center gap-1"><Scale className="w-3 h-3" /> {g.weighbridge}</span>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] shrink-0 inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {g.distanceKm} km
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Responsible Staff Accountability Contacts */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Center Accountability Contacts
              </span>
              {center.flags.length > 0 && (
                <button
                  onClick={() => {
                    onClose();
                    onNavigate('messenger');
                  }}
                  className="text-[11px] font-semibold text-navy-700 hover:underline inline-flex items-center gap-1"
                >
                  <AlertTriangle className="w-3 h-3 text-amber-500" /> Open Transport Messenger
                </button>
              )}
            </div>
            {contacts.length > 0 ? (
              <div className="space-y-2">
                {contacts.map((ct) => (
                  <div key={ct.role} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold border mb-1 ${ct.cls}`}>
                        {ct.role}
                      </span>
                      <div className="text-xs font-bold text-slate-900 truncate">{ct.name}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 px-2 py-1 rounded-md">
                        {ct.mobile}
                      </span>
                      <a
                        href={`tel:+91${ct.mobile}`}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
                        title={`Call ${ct.mobile}`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                      <button
                        onClick={() => openWhatsApp(ct.mobile, ct.name, ct.role)}
                        className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                        title="Send pre-filled WhatsApp follow-up"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No contacts mapped in Staff Directory for this center.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
