import React, { useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ChevronRight, FileText, Filter, Image as ImageIcon, Layers, SplitSquareHorizontal } from 'lucide-react';
import { buildProcurementFunnel } from '../../utils/procurementFunnel';
import { exportToImage, exportToPDF } from '../../utils/exportUtils';

const TONE_STYLES = {
  slate: {
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    bar: 'from-slate-500 to-slate-600',
    pill: 'bg-slate-50 text-slate-700 border-slate-200/80',
  },
  blue: {
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    bar: 'from-blue-500 to-blue-600',
    pill: 'bg-blue-50 text-blue-700 border-blue-200/80',
  },
  indigo: {
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    bar: 'from-indigo-500 to-indigo-600',
    pill: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
  },
  emerald: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    bar: 'from-emerald-500 to-emerald-600',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  teal: {
    badge: 'bg-teal-50 text-teal-700 border-teal-200',
    bar: 'from-teal-500 to-teal-600',
    pill: 'bg-teal-50 text-teal-700 border-teal-200/80',
  },
  cyan: {
    badge: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    bar: 'from-cyan-500 to-sky-600',
    pill: 'bg-cyan-50 text-cyan-700 border-cyan-200/80',
  },
  violet: {
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
    bar: 'from-violet-500 to-purple-600',
    pill: 'bg-violet-50 text-violet-700 border-violet-200/80',
  },
};

function formatStagePrimaryValue(stage, formatUnitQty) {
  if (stage.kind === 'mt') {
    return formatUnitQty(stage.value, 1);
  }
  if (stage.kind === 'count_and_mt') {
    return `${Math.round(stage.value).toLocaleString('en-IN')} स्लॉट • ${formatUnitQty(stage.qtyMT || 0, 1)}`;
  }
  return `${Math.round(stage.value).toLocaleString('en-IN')} ${stage.unitLabel || ''}`.trim();
}

export function ProcurementFunnelCard({
  analytics,
  formatUnitQty,
  onNavigate,
  onSelectRegistrationTab,
}) {
  const [viewMode, setViewMode] = useState('all'); // 'all' | 'society' | 'godown' | 'split'
  const [exporting, setExporting] = useState(null); // 'pdf' | 'png' | null
  const cardRef = useRef(null);

  const activeFunnel = useMemo(
    () => buildProcurementFunnel(analytics, viewMode === 'split' ? 'all' : viewMode),
    [analytics, viewMode]
  );

  const societyFunnel = useMemo(() => buildProcurementFunnel(analytics, 'society'), [analytics]);
  const godownFunnel = useMemo(() => buildProcurementFunnel(analytics, 'godown'), [analytics]);

  const handleStageClick = (stage) => {
    if (!stage) return;
    if (stage.targetModule === 'dashboard' && stage.targetTab === 'registration') {
      onSelectRegistrationTab?.();
      return;
    }
    if (stage.targetModule) {
      onNavigate?.(stage.targetModule);
    }
  };

  const scopeOptions = [
    { id: 'all', label: `All District (${analytics?.allCentersCount ?? analytics?.centers?.length ?? 0})` },
    { id: 'society', label: `Society (${societyFunnel.centersCount})` },
    { id: 'godown', label: `Godown (${godownFunnel.centersCount})` },
    { id: 'split', label: 'Split Compare', icon: SplitSquareHorizontal },
  ];

  const scopeLabelMap = {
    all: 'All District',
    society: 'Society Level',
    godown: 'Godown Level',
    split: 'Society vs Godown Split',
  };

  const handleExport = async (type) => {
    if (!cardRef.current || exporting) return;
    setExporting(type);
    const title = `Betul District — End-to-End Procurement Funnel (${scopeLabelMap[viewMode] || 'All District'})`;
    const filename = `Euparjan_Procurement_Funnel_${viewMode}`;
    try {
      if (type === 'pdf') {
        await exportToPDF(cardRef.current, filename, title, {
          forceSinglePage: true,
          orientation: 'landscape',
          largerText: true,
        });
      } else {
        await exportToImage(cardRef.current, filename, title);
      }
    } finally {
      setExporting(null);
    }
  };

  return (
    <div ref={cardRef} className="procurement-funnel-card rounded-2xl bg-white/95 border border-slate-200/80 p-4 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)]">
      {/* Header + Scope Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 flex items-center justify-center shrink-0">
            <Layers className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="funnel-title text-xs sm:text-sm font-bold text-slate-800 font-family-devanagari">
              एंड-टू-एंड उपार्जन फ़नल / Procurement Funnel (MT)
            </h3>
            <p className="funnel-subtitle text-[10px] text-slate-500 mt-0.5">
              Click any stage to drill down • Registered Farmers → Slot Booked → Sold → Procured → R2T → Lifted → AC Accepted
            </p>
          </div>
        </div>

        <div className="no-pdf flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1 rounded-xl border border-slate-200/80">
            <Filter className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
            {scopeOptions.map((opt) => {
              const Icon = opt.icon;
              const active = viewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setViewMode(opt.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-white text-indigo-700 shadow-sm border border-indigo-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {Icon && <Icon className="w-3 h-3" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('png')}
              title="Export Procurement Funnel as PNG Image"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{exporting === 'png' ? 'Saving...' : 'PNG'}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('pdf')}
              title="Export Procurement Funnel as PDF"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/80 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{exporting === 'pdf' ? 'Saving...' : 'PDF'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Funnel Body: Single Scoped Funnel OR Society vs Godown Split Compare */}
      {viewMode === 'split' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                <th className="py-1.5 pr-3">Stage</th>
                <th className="py-1.5 px-3 text-emerald-700">समिति स्तर / Society ({societyFunnel.centersCount})</th>
                <th className="py-1.5 px-3 text-sky-700">गोदाम स्तर / Godown ({godownFunnel.centersCount})</th>
                <th className="py-1.5 px-3 text-indigo-800 bg-indigo-50/60 rounded-t-lg">कुल योग / Grand Total ({activeFunnel.centersCount})</th>
                <th className="no-pdf py-1.5 pl-3 text-right">Drill-down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11px]">
              {societyFunnel.stages.map((socStage, idx) => {
                const gdwStage = godownFunnel.stages[idx];
                const totStage = activeFunnel.stages[idx];
                const tone = TONE_STYLES[socStage.tone] || TONE_STYLES.slate;
                return (
                  <tr
                    key={socStage.id}
                    onClick={() => handleStageClick(socStage)}
                    className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                  >
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-5 h-5 rounded-md border text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${tone.badge}`}>
                          {socStage.step}
                        </span>
                        <div>
                          <div className="funnel-stage-title font-bold text-slate-800 font-family-devanagari text-[11px] sm:text-xs">{socStage.labelHi}</div>
                          <div className="funnel-stage-sub text-[9.5px] text-slate-500">{socStage.labelEn}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3 tabular-nums">
                      {socStage.isDistrictPool ? (
                        <div>
                          <div className="funnel-stage-val font-extrabold text-slate-800 text-[11px] sm:text-xs">
                            {formatStagePrimaryValue(socStage, formatUnitQty)}
                          </div>
                          <div className="funnel-stage-meta text-[10px] text-slate-500 font-semibold mt-0.5">
                            District Pool
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="funnel-stage-val font-extrabold text-slate-800 text-[11px] sm:text-xs">{formatStagePrimaryValue(socStage, formatUnitQty)}</div>
                          <div className="funnel-stage-meta text-[10px] text-emerald-700 font-semibold mt-0.5">
                            {socStage.stepPct !== null ? `${socStage.stepPct.toFixed(1)}% ${socStage.stepPctLabel}` : '—'}
                            {socStage.gapMT > 0 ? ` • ${socStage.gapLabel}: ${formatUnitQty(socStage.gapMT, 1)}` : ''}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 tabular-nums">
                      {gdwStage.isDistrictPool ? (
                        <div>
                          <div className="funnel-stage-val font-extrabold text-slate-800 text-[11px] sm:text-xs">
                            {formatStagePrimaryValue(gdwStage, formatUnitQty)}
                          </div>
                          <div className="funnel-stage-meta text-[10px] text-slate-500 font-semibold mt-0.5">
                            District Pool
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="funnel-stage-val font-extrabold text-slate-800 text-[11px] sm:text-xs">{formatStagePrimaryValue(gdwStage, formatUnitQty)}</div>
                          <div className="funnel-stage-meta text-[10px] text-sky-700 font-semibold mt-0.5">
                            {gdwStage.stepPct !== null ? `${gdwStage.stepPct.toFixed(1)}% ${gdwStage.stepPctLabel}` : '—'}
                            {gdwStage.gapMT > 0 ? ` • ${gdwStage.gapLabel}: ${formatUnitQty(gdwStage.gapMT, 1)}` : ''}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 tabular-nums bg-indigo-50/35">
                      <div>
                        <div className="funnel-stage-val font-extrabold text-indigo-950 text-[11px] sm:text-xs">{formatStagePrimaryValue(totStage, formatUnitQty)}</div>
                        <div className="funnel-stage-meta text-[10px] text-indigo-700 font-semibold mt-0.5">
                          {totStage.stepPct !== null ? `${totStage.stepPct.toFixed(1)}% ${totStage.stepPctLabel}` : (totStage.subLabel || 'District Baseline')}
                          {totStage.gapMT > 0 ? ` • ${totStage.gapLabel}: ${formatUnitQty(totStage.gapMT, 1)}` : ''}
                        </div>
                      </div>
                    </td>
                    <td className="no-pdf py-2 pl-3 text-right">
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                        Open <ChevronRight className="w-3 h-3" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                <th className="py-1.5 pr-3">Stage</th>
                <th className="py-1.5 px-3 text-right">Value</th>
                <th className="py-1.5 px-3 text-center">Conversion %</th>
                <th className="py-1.5 px-3 text-right">Pending / Gap</th>
                <th className="no-pdf py-1.5 pl-3 text-right">Drill-down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11px]">
              {activeFunnel.stages.map((stage) => {
                const tone = TONE_STYLES[stage.tone] || TONE_STYLES.slate;
                return (
                  <tr
                    key={stage.id}
                    tabIndex={0}
                    onClick={() => handleStageClick(stage)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleStageClick(stage);
                      }
                    }}
                    className="hover:bg-slate-50/90 transition-colors cursor-pointer group focus:outline-none focus-visible:bg-indigo-50/50"
                  >
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-5 h-5 rounded-md border text-[10px] font-extrabold inline-flex items-center justify-center shrink-0 ${tone.badge}`}>
                          {stage.step}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="funnel-stage-title text-[11px] sm:text-xs font-bold text-slate-800 font-family-devanagari">
                              {stage.labelHi}
                            </span>
                            {stage.isDistrictPool && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 text-[9.5px] font-semibold">
                                District Pool
                              </span>
                            )}
                          </div>
                          <div className="funnel-stage-sub text-[9.5px] text-slate-500">
                            {stage.subLabel || stage.labelEn}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      <span className="funnel-stage-val text-[11px] sm:text-xs font-extrabold text-slate-900">
                        {formatStagePrimaryValue(stage, formatUnitQty)}
                      </span>
                    </td>

                    <td className="py-2 px-3 text-center tabular-nums whitespace-nowrap">
                      {stage.stepPct !== null ? (
                        <span className={`funnel-stage-meta inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold ${tone.pill}`}>
                          {stage.stepPct.toFixed(1)}% {stage.stepPctLabel}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-medium">Baseline</span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {stage.gapMT > 0 ? (
                        <span
                          className="funnel-stage-meta inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 text-[10px] font-semibold"
                          title={`${stage.gapLabel}: ${formatUnitQty(stage.gapMT, 1)}`}
                        >
                          <ArrowDownRight className="w-2.5 h-2.5" />
                          {stage.gapLabel}: {formatUnitQty(stage.gapMT, 1)}
                        </span>
                      ) : stage.gapMT === null && stage.gapCount > 0 && stage.gapLabel ? (
                        <span className="funnel-stage-meta inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-[10px] font-semibold">
                          {stage.gapLabel}: {stage.gapCount.toLocaleString('en-IN')}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">—</span>
                      )}
                    </td>

                    <td className="no-pdf py-2 pl-3 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                        Open <ChevronRight className="w-3 h-3" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Grand Total Summary Strip at the End */}
      <div className="funnel-grand-total mt-3 pt-2.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[10.5px] sm:text-[11px] tabular-nums">
        <div className="font-extrabold text-slate-800 font-family-devanagari">
          कुल योग / Grand Total ({activeFunnel.centersCount} Centers)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center px-2.5 py-1.5 leading-snug rounded-lg bg-blue-50 text-blue-800 border border-blue-200/80 font-bold">
            Booked: {formatUnitQty(activeFunnel.summaryMetrics.bookedMT, 1)}
            {activeFunnel.summaryMetrics.paddyReg > 0
              ? ` (${((activeFunnel.summaryMetrics.totalSlots * 100) / activeFunnel.summaryMetrics.paddyReg).toFixed(1)}% Reg)`
              : ''}
          </span>
          <span className="inline-flex items-center px-2.5 py-1.5 leading-snug rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-bold">
            Procured: {formatUnitQty(activeFunnel.summaryMetrics.procuredMT, 1)}
            {activeFunnel.summaryMetrics.bookedMT > 0
              ? ` (${((activeFunnel.summaryMetrics.procuredMT * 100) / activeFunnel.summaryMetrics.bookedMT).toFixed(1)}% Booked)`
              : ''}
          </span>
          <span className="inline-flex items-center px-2.5 py-1.5 leading-snug rounded-lg bg-teal-50 text-teal-800 border border-teal-200/80 font-bold">
            R2T: {formatUnitQty(activeFunnel.summaryMetrics.packedR2tMT, 1)}
            {activeFunnel.summaryMetrics.procuredMT > 0
              ? ` (${((activeFunnel.summaryMetrics.packedR2tMT * 100) / activeFunnel.summaryMetrics.procuredMT).toFixed(1)}% Proc.)`
              : ''}
          </span>
          <span className="inline-flex items-center px-2.5 py-1.5 leading-snug rounded-lg bg-cyan-50 text-cyan-800 border border-cyan-200/80 font-bold">
            Lifted: {formatUnitQty(activeFunnel.summaryMetrics.tcHcMT, 1)}
            {activeFunnel.summaryMetrics.packedR2tMT > 0
              ? ` (${((activeFunnel.summaryMetrics.tcHcMT * 100) / activeFunnel.summaryMetrics.packedR2tMT).toFixed(1)}% R2T)`
              : ''}
          </span>
          <span className="inline-flex items-center px-2.5 py-1.5 leading-snug rounded-lg bg-violet-50 text-violet-800 border border-violet-200/80 font-bold">
            AC Accepted: {formatUnitQty(activeFunnel.summaryMetrics.acceptedMT, 1)}
            {activeFunnel.summaryMetrics.tcHcMT > 0
              ? ` (${((activeFunnel.summaryMetrics.acceptedMT * 100) / activeFunnel.summaryMetrics.tcHcMT).toFixed(1)}% Lifted)`
              : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
