import React from 'react';
import { AlertTriangle, ChevronRight, TrendingDown } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState.jsx';

/**
 * Pillar 2 (Alerts & Exceptions):
 * Consolidates the 3 operational bottleneck triage queues (Zero Procurement with Due Slots,
 * R2T Lifting Backlog, Unpacked/Bagging Delay), Portal Category Classification Discrepancies,
 * and a quick Stalled Center Momentum callout jumping directly to Pillar 4's momentum table.
 */
export function DashboardExceptionsTab({
  isActive = false,
  exceptions = {},
  portalDiscrepancies = [],
  centerMomentum = null,
  formatUnitQty,
  onOpenCenterDetail,
  onNavigate,
  onOpenMomentumTab,
}) {
  const fmtUnitQty =
    typeof formatUnitQty === 'function'
      ? formatUnitQty
      : (mt, decimals = 2) => `${(Number(mt) || 0).toFixed(decimals)} MT`;

  const zeroProcCenters = Array.isArray(exceptions?.zeroProcCenters)
    ? exceptions.zeroProcCenters
    : [];
  const r2tBacklogCenters = Array.isArray(exceptions?.r2tBacklogCenters)
    ? exceptions.r2tBacklogCenters
    : [];
  const unpackedCenters = Array.isArray(exceptions?.unpackedCenters)
    ? exceptions.unpackedCenters
    : [];
  const discrepancies = Array.isArray(portalDiscrepancies) ? portalDiscrepancies : [];

  const totalR2tMT = r2tBacklogCenters.reduce((sum, c) => sum + (Number(c?.r2tMT) || 0), 0);
  const totalUnpackedMT = unpackedCenters.reduce((sum, c) => sum + (Number(c?.unpackedMT) || 0), 0);

  const hasQueues =
    zeroProcCenters.length > 0 || r2tBacklogCenters.length > 0 || unpackedCenters.length > 0;
  const hasAnyException = hasQueues || discrepancies.length > 0;

  const stalledCount = Number(centerMomentum?.stalledCount) || 0;
  const stalledRows = Array.isArray(centerMomentum?.rows)
    ? centerMomentum.rows.filter((r) => r?.isStalled)
    : [];

  return (
    <div className={isActive ? 'space-y-4' : 'hidden print:block pdf-show space-y-4'}>
      {/* 1. Bottleneck Triage & Exception Queues */}
      {hasQueues && (
        <div
          className={`grid grid-cols-1 gap-4 ${
            zeroProcCenters.length > 0 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          }`}
        >
          {/* Queue 1: Zero Procurement despite Due Slots (auto-hidden when 0) */}
          {zeroProcCenters.length > 0 && (
            <div className="section-card border-t-2 border-t-red-500 p-4">
              <div className="flex items-center justify-between mb-2.5">
                <div>
                  <h3 className="text-xs font-bold text-red-800 font-family-devanagari">
                    🔴 शून्य खरीदी (स्लॉट देय हैं)
                  </h3>
                  <p className="text-[11px] text-slate-500">Due slots ≤ today with 0 MT procured</p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 tabular-nums">
                  {zeroProcCenters.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {zeroProcCenters.slice(0, 5).map((c) => (
                  <button
                    key={c.pcId}
                    type="button"
                    onClick={() => onOpenCenterDetail?.(c)}
                    className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-red-50/50 hover:bg-red-50 border border-red-100 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                        <span className="font-mono text-red-700 mr-1.5">{c.pcId}</span>
                        {c.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.tehsil} • {c.dueSlots} due slots
                      </div>
                    </div>
                    <span className="font-mono font-bold text-red-700 text-xs ml-2 shrink-0">
                      {fmtUnitQty(c.dueBookedMT || 0, 1)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Queue 2: R2T Lifting Backlog */}
          <div className="section-card border-t-2 border-t-amber-500 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-amber-800 font-family-devanagari">
                  🟠 परिवहन हेतु लंबित स्टॉक
                </h3>
                <p className="text-[11px] text-slate-500">
                  Packed stock awaiting transport / lifting
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                {fmtUnitQty(totalR2tMT, 1)}
              </span>
            </div>
            {r2tBacklogCenters.length > 0 ? (
              <div className="space-y-1.5">
                {r2tBacklogCenters.slice(0, 5).map((c) => (
                  <button
                    key={c.pcId}
                    type="button"
                    onClick={() => onOpenCenterDetail?.(c)}
                    className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-amber-50/50 hover:bg-amber-50 border border-amber-100 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                        <span className="font-mono text-amber-700 mr-1.5">{c.pcId}</span>
                        {c.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500 capitalize">
                        {c.category} • {c.tehsil}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-amber-800 text-xs ml-2 shrink-0">
                      {fmtUnitQty(c.r2tMT || 0, 2)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-3">
                No stock pending for transportation.
              </div>
            )}
          </div>

          {/* Queue 3: Unpacked / Bagging Delay */}
          <div className="section-card border-t-2 border-t-orange-500 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-orange-800 font-family-devanagari">
                  🟡 अन-पैक्ड / बोरों में भराई लंबित
                </h3>
                <p className="text-[11px] text-slate-500">
                  Procured paddy not yet packed (R2T = 0)
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800 tabular-nums">
                {fmtUnitQty(totalUnpackedMT, 1)}
              </span>
            </div>
            {unpackedCenters.length > 0 ? (
              <div className="space-y-1.5">
                {unpackedCenters.slice(0, 5).map((c) => (
                  <button
                    key={c.pcId}
                    type="button"
                    onClick={() => onOpenCenterDetail?.(c)}
                    className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-orange-50/50 hover:bg-orange-50 border border-orange-100 text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug font-family-devanagari">
                        <span className="font-mono text-orange-700 mr-1.5">{c.pcId}</span>
                        {c.shortName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.tehsil} • Packed: {fmtUnitQty(c.packedMT || 0, 1)}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-orange-800 text-xs ml-2 shrink-0">
                      {fmtUnitQty(c.unpackedMT || 0, 2)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-3">
                100% of procured stock is packed in bags.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Portal Category Classification Discrepancies Panel */}
      {discrepancies.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/85 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>
                <strong>Portal Category Change Detected:</strong> {discrepancies.length} center(s)
                show changed or split Society/Godown classification on eUparjan (
                {discrepancies.map((d) => d.pcId).join(', ')}).
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.('transportmapping')}
              className="no-pdf px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] transition-colors shrink-0"
            >
              Review &amp; Record Conversion →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {discrepancies.map((d) => (
              <div
                key={d.pcId}
                className="rounded-lg bg-white/85 border border-amber-200/80 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate font-family-devanagari">
                    <span className="font-mono text-amber-700 mr-1.5">{d.pcId}</span>
                    {d.centerName}
                  </div>
                  <div className="text-[11px] text-slate-500 capitalize">
                    Registry: {d.registryCategory} → Portal:{' '}
                    {d.type === 'SPLIT_ON_PORTAL'
                      ? (d.portalTypes || []).join(' + ')
                      : d.portalCategory}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                  {d.type === 'SPLIT_ON_PORTAL' ? 'Split' : 'Moved'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Screen-Only EmptyState when all 3 queues & portal discrepancies are empty */}
      {!hasAnyException && (
        <div className="no-pdf print:hidden section-card">
          <EmptyState
            titleHindi="कोई अवरोध या विसंगति लंबित नहीं है"
            titleEnglish="No Active Bottlenecks or Discrepancies"
            messageHindi="सभी केंद्र सामान्य रूप से कार्य कर रहे हैं — शून्य खरीदी, परिवहन लंबित, अन-पैक्ड स्टॉक एवं पोर्टल श्रेणी अंतर शून्य हैं।"
          />
        </div>
      )}

      {/* 3. Compact Stalled Center Momentum Callout */}
      {stalledCount > 0 && (
        <div
          className="w-full text-left rounded-2xl bg-rose-50/75 border border-rose-200/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <TrendingDown className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-rose-900 font-family-devanagari">
                स्थिर केंद्र गति चेतावनी / Stalled Center Momentum Alert ({stalledCount})
              </div>
              <div className="text-[11px] text-rose-700 truncate">
                {stalledCount} Stalled Center(s) recorded 0 MT gain vs previous snapshot despite due
                slots
                {stalledRows.length > 0
                  ? ` (${stalledRows
                      .slice(0, 4)
                      .map((r) => `${r.pcId} ${r.shortName}`)
                      .join(', ')}${stalledRows.length > 4 ? '…' : ''})`
                  : ''}
              </div>
            </div>
          </div>
          {onOpenMomentumTab && (
            <button
              type="button"
              onClick={() => onOpenMomentumTab()}
              className="no-pdf inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              Center Momentum &amp; Stall Alerts
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
