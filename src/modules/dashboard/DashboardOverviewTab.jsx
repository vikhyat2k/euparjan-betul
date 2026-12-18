import React, { useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Package,
  Warehouse,
  Zap,
} from 'lucide-react';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { formatMT as defaultFormatMT, parseNumber } from '../../utils/unitUtils.js';
import { ProcurementFunnelCard } from './ProcurementFunnelCard.jsx';

/**
 * Pillar 1 (Overview & Funnel):
 * Renders the 7-stage Procurement Funnel, Society vs Godown comparative benchmarking cards
 * (compact by default with 1-click toggle and full visibility in print/PDF exports),
 * the live Gunny / Bardana summary strip, and the Season Target & Pace progress card.
 */
export function DashboardOverviewTab({
  isActive = false,
  analytics,
  categoryBreakdown = [],
  gunnyAnalytics = { rows: [], totals: {} },
  formatUnitQty,
  formatMT,
  settings = {},
  seasonProgress = null,
  pace = null,
  districtProcMT = 0,
  targetMT = null,
  onNavigate,
  onSelectRegistrationTab,
}) {
  const [showAllMetrics, setShowAllMetrics] = useState(false);

  const fmtUnitQty =
    typeof formatUnitQty === 'function'
      ? formatUnitQty
      : (mt, decimals = 2) => `${(Number(mt) || 0).toFixed(decimals)} MT`;
  const fmtMT = typeof formatMT === 'function' ? formatMT : defaultFormatMT;

  const categories = Array.isArray(categoryBreakdown) ? categoryBreakdown : [];
  const gunnyRows = Array.isArray(gunnyAnalytics?.rows) ? gunnyAnalytics.rows : [];
  const gunnyTotals = gunnyAnalytics?.totals || {};

  const safeDistrictProcMT = Number(districtProcMT) || 0;
  const parsedSettingsTarget = parseNumber(settings?.districtTargetMT);
  const hasExplicitTarget = targetMT !== null && targetMT !== undefined && targetMT !== '';
  const explicitTarget = hasExplicitTarget ? parseNumber(targetMT) : null;
  const effectiveTargetMT =
    explicitTarget !== null
      ? Math.max(0, explicitTarget)
      : parsedSettingsTarget && parsedSettingsTarget > 0
        ? parsedSettingsTarget
        : 0;

  return (
    <div className={isActive ? 'space-y-4' : 'hidden print:block pdf-show space-y-4'}>
      {/* 1. End-to-End District Procurement Funnel (7 Stages) */}
      <ProcurementFunnelCard
        analytics={analytics}
        formatUnitQty={fmtUnitQty}
        onNavigate={onNavigate}
        onSelectRegistrationTab={onSelectRegistrationTab}
      />

      {/* 2. Society vs Godown Comparative Benchmarking Cards */}
      {categories.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider font-family-devanagari">
              समिति बनाम गोदाम तुलनात्मक प्रदर्शन / Society vs Godown Benchmarking
            </h3>
            <button
              type="button"
              onClick={() => setShowAllMetrics((v) => !v)}
              aria-expanded={showAllMetrics}
              className="no-pdf inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <span>{showAllMetrics ? 'Compact' : 'Show Unpacked & All'}</span>
              {showAllMetrics ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {categories.map((cb) => (
              <div
                key={cb.category}
                className="rounded-2xl bg-white/95 border border-slate-200/80 p-5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)] flex flex-col justify-between"
              >
                <div className="flex items-center justify-between mb-3.5 gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        cb.category === 'society'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                          : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/70'
                      }`}
                    >
                      <Warehouse className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <span className="text-sm font-bold text-slate-800 font-family-devanagari">
                      {cb.labelHindi}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold tabular-nums font-family-devanagari">
                      {Number(cb.farmersBilled || 0).toLocaleString('en-IN')} किसान
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-semibold tabular-nums">
                      {cb.active ?? 0}/{cb.centers ?? 0} Active
                    </span>
                  </div>
                </div>

                <div
                  className={`grid gap-2.5 text-center ${
                    showAllMetrics
                      ? 'grid-cols-2 sm:grid-cols-5'
                      : 'grid-cols-2 sm:grid-cols-4 print:grid-cols-5 pdf-grid-5'
                  }`}
                >
                  <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Procured</div>
                    <div className="text-xs font-bold text-emerald-700 mt-0.5 tabular-nums">
                      {fmtUnitQty(cb.procuredMT || 0, 1)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Due Conv.</div>
                    <div className="text-xs font-bold text-sky-700 mt-0.5 tabular-nums">
                      {Number(cb.convPct || 0).toFixed(1)}%
                    </div>
                  </div>
                  <div
                    className={`${
                      showAllMetrics ? '' : 'hidden print:block pdf-show '
                    }rounded-xl bg-slate-50/80 border border-slate-100 p-2.5`}
                  >
                    <div className="text-[10px] text-slate-500 font-semibold">Unpacked</div>
                    <div className="text-xs font-bold text-amber-700 mt-0.5 tabular-nums">
                      {fmtUnitQty(cb.unpackedMT || 0, 1)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50/80 border border-slate-100 p-2.5">
                    <div
                      className="text-[10px] text-slate-500 font-semibold font-family-devanagari"
                      title="Pending for Transportation"
                    >
                      परिवहन हेतु लंबित
                    </div>
                    <div className="text-xs font-bold text-amber-700 mt-0.5 tabular-nums">
                      {fmtUnitQty(cb.r2tMT || 0, 1)}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl bg-slate-50/80 border border-slate-100 p-2.5 ${
                      showAllMetrics ? 'col-span-2 sm:col-span-1' : 'print:col-span-1'
                    }`}
                  >
                    <div className="text-[10px] text-sky-700 font-semibold font-family-devanagari">
                      स्वीकृति पत्रक
                    </div>
                    <div className="text-xs font-bold text-slate-800 mt-0.5 tabular-nums">
                      {cb.hasAcData ? fmtUnitQty(cb.acceptedMT || 0, 1) : '—'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5 text-center">
                  <div className="rounded-xl bg-indigo-50/55 border border-indigo-100 p-2.5">
                    <div className="text-[10px] text-indigo-700 font-semibold">
                      Transport % (vs R2T)
                    </div>
                    <div className="text-sm font-extrabold text-indigo-800 mt-0.5 tabular-nums">
                      {cb.hasCenterTypeData
                        ? `${Number(cb.transportVsR2tPct || 0).toFixed(1)}%`
                        : '—'}
                    </div>
                    {cb.hasCenterTypeData && (
                      <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                        {fmtUnitQty(cb.tcHcMT || 0, 1)} / {fmtUnitQty(cb.totalR2tMT || 0, 1)}
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-teal-50/55 border border-teal-100 p-2.5">
                    <div className="text-[10px] text-teal-700 font-semibold">
                      Transport % (vs Procured)
                    </div>
                    <div className="text-sm font-extrabold text-teal-800 mt-0.5 tabular-nums">
                      {cb.hasCenterTypeData
                        ? `${Number(cb.transportVsProcPct || 0).toFixed(1)}%`
                        : '—'}
                    </div>
                    {cb.hasCenterTypeData && (
                      <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                        {fmtUnitQty(cb.tcHcMT || 0, 1)} /{' '}
                        {fmtUnitQty(cb.procuredForTransportMT || 0, 1)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Live Bardana / Gunny Bag Summary Strip */}
      {gunnyRows.length > 0 && (
        <div
          onClick={() => onNavigate?.('gunny')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate?.('gunny');
            }
          }}
          className="rounded-2xl bg-white/95 border border-slate-200/80 px-5 py-3.5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.06)] flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-slate-300 transition-all"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-200/80 flex items-center justify-center">
              <Package className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-800 font-family-devanagari">
                वारदाना / बारदाना स्टॉक स्थिति (गठान • 1 गठान = 500 नग)
              </div>
              <div className="text-[11px] text-slate-500">
                प्रदाय: {Math.round(gunnyTotals.receivedBales || 0).toLocaleString('en-IN')} गठान
                {' • '}उपयोग: {Math.round(gunnyTotals.consumedBales || 0).toLocaleString('en-IN')}{' '}
                गठान
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-bold">
              शेष: {Math.round(gunnyTotals.balanceBales || 0).toLocaleString('en-IN')} गठान
              {gunnyTotals.daysRemaining !== null && gunnyTotals.daysRemaining !== undefined
                ? ` (${Number(gunnyTotals.daysRemaining).toFixed(1)}d)`
                : ''}
            </span>
            {((gunnyTotals.criticalCount || 0) > 0 || (gunnyTotals.warningCount || 0) > 0) && (
              <span className="px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 font-bold">
                ⚠️ {gunnyTotals.criticalCount || 0} Critical • {gunnyTotals.warningCount || 0}{' '}
                Warning
              </span>
            )}
            <span className="text-[11px] font-semibold text-blue-600 inline-flex items-center gap-0.5">
              Details <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
        </div>
      )}

      {/* 4. Season Target & Pace Progress Card */}
      <div className="section-card">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-wheat-500" aria-hidden="true" />
            <span className="section-title mb-0">
              सीजन प्रगति व लक्ष्य गति / Season Target &amp; Pace
            </span>
          </div>
          {effectiveTargetMT > 0 && (
            <span className="text-xs font-semibold text-slate-600 tabular-nums">
              Target: <strong className="text-slate-900">{fmtMT(effectiveTargetMT, 0)}</strong>
              {settings?.seasonStart && settings?.seasonEnd
                ? ` • ${settings.seasonStart} → ${settings.seasonEnd}`
                : ''}
            </span>
          )}
        </div>

        {seasonProgress ? (
          <>
            <ProgressBar
              value={safeDistrictProcMT}
              max={effectiveTargetMT || safeDistrictProcMT || 1}
              labelHindi="खरीदी बनाम लक्ष्य"
              label={
                effectiveTargetMT
                  ? `${fmtMT(safeDistrictProcMT)} of ${fmtMT(effectiveTargetMT)}`
                  : 'Set target in Settings'
              }
              color={pace?.onTrack ? 'green' : 'orange'}
            />

            <div className="flex flex-wrap items-center gap-5 mt-3 text-xs text-gray-600">
              <div className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-navy-500" aria-hidden="true" />
                <span className="font-family-devanagari">बीते दिन:</span>
                <strong>{seasonProgress.elapsed}</strong>
              </div>
              <div className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-orange-500" aria-hidden="true" />
                <span className="font-family-devanagari">शेष दिन:</span>
                <strong>{seasonProgress.remaining}</strong>
              </div>
              {pace && !pace.edgeCase && Number.isFinite(pace.currentPace) && (
                <div>
                  Current Pace: <strong>{pace.currentPace.toFixed(1)} MT/day</strong>
                  {!pace.noTarget && Number.isFinite(pace.requiredPace) && (
                    <span className="ml-2 text-slate-500">
                      (Required: <strong>{pace.requiredPace.toFixed(1)} MT/day</strong>)
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            Configure season start and end dates to track procurement pace.
          </p>
        )}
      </div>
    </div>
  );
}
