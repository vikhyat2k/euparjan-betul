import React from 'react';
import { AlertCircle, AlertTriangle, History, Info, TrendingDown } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { ExportActions } from '../../components/ui/ExportActions.jsx';

/**
 * Pillar 4 (Analytics & Forecast):
 * Conditionally mounted ONLY when `isActive` so Recharts `ResponsiveContainer` never measures 0x0
 * inside a `display: none` ancestor.
 * Houses two sub-views:
 * 1. `charts`: Avg Qty per Slot (`avgSlotRef`), Daily Arrival Load & Center Variance bar charts
 *    (`chartsRef`), and Slot Reconciliation Summary (`slotReconMetrics`).
 * 2. `forecast`: Strictly the 3 existing forecast tables (3-Working-Day Pre-Arrival Forecast,
 *    Center Momentum & Stall Alerts, and Forecast vs. Actual Self-Training Calibration).
 */
export function DashboardAnalyticsTab({
  isActive = false,
  subTab = 'charts',
  onSelectSubTab,
  summary = {},
  topAvgSlotCenters = [],
  dailyDemandTrend = [],
  centerVarianceChart = [],
  slotReconMetrics = null,
  avgSlotRef,
  chartsRef,
  preArrivalForecast = null,
  centerMomentum = null,
  forecastCalibration = null,
  prevSnapshotDate = '',
  asOnDate = '',
  handleSaveCalibration,
  calibrationSavedMsg = '',
  unitLabel = 'MT',
  mult = 1,
  formatUnitQty,
  onOpenCenterDetail,
}) {
  if (!isActive) return null;

  const activeSubTab = subTab === 'forecast' ? 'forecast' : 'charts';
  const safeSummary = summary && typeof summary === 'object' ? summary : {};
  const topCenters = Array.isArray(topAvgSlotCenters) ? topAvgSlotCenters : [];
  const demandTrend = Array.isArray(dailyDemandTrend) ? dailyDemandTrend : [];
  const varianceChart = Array.isArray(centerVarianceChart) ? centerVarianceChart : [];

  const fmtUnitQty =
    typeof formatUnitQty === 'function'
      ? formatUnitQty
      : (mt, decimals = 2) => `${((Number(mt) || 0) * mult).toFixed(decimals)} ${unitLabel}`;

  const totalSlots = Number(safeSummary.totalSlots) || 0;
  const farmersBilled = Number(safeSummary.farmersBilled) || 0;
  const dueSlots = Number(safeSummary.dueSlots) || 0;
  const farmerConversionPct = Number(safeSummary.farmerConversionPct) || 0;
  const avgQtyPerSlotMT = Number(safeSummary.avgQtyPerSlotMT) || 0;
  const avgQtyPerFarmerMT = Number(safeSummary.avgQtyPerFarmerMT) || 0;
  const todayBookedMT = Number(safeSummary.todayBookedMT) || 0;

  const forecastTotals = preArrivalForecast?.totals || {
    nextSlots: 0,
    nextBookedMT: 0,
    trainedBookedMT: 0,
    totalLoadMT: 0,
  };
  const forecastRows = Array.isArray(preArrivalForecast?.rows) ? preArrivalForecast.rows : [];

  const momentum = centerMomentum && typeof centerMomentum === 'object' ? centerMomentum : {};
  const momentumRows = Array.isArray(momentum.rows) ? momentum.rows : [];
  const momentumTotals = momentum.totals || { deltaMT: 0 };
  const stalledCount = Number(momentum.stalledCount) || 0;

  const calibration =
    forecastCalibration && typeof forecastCalibration === 'object' ? forecastCalibration : {};
  const calibrationRows = Array.isArray(calibration.rows) ? calibration.rows : [];
  const avgRealizationPct = Number(calibration.avgRealizationPct) || 0;

  const forecastBadge =
    centerMomentum?.stalledCount > 0
      ? `${centerMomentum.stalledCount} stalled`
      : `${preArrivalForecast?.totals?.nextSlots || 0} slots`;

  const hasChartsContent =
    totalSlots > 0 || demandTrend.length > 0 || varianceChart.length > 0 || Boolean(slotReconMetrics);

  return (
    <div className="space-y-4">
      {/* Pillar 4 Sub-Tab Switcher (screen only) */}
      <div
        className="no-pdf print:hidden flex flex-wrap items-center justify-between gap-2"
        role="tablist"
        aria-label="Analytics and forecast views"
      >
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'charts'}
            onClick={() => onSelectSubTab?.('charts')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              activeSubTab === 'charts'
                ? 'bg-navy-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span>Charts &amp; Slot Pace</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'forecast'}
            onClick={() => onSelectSubTab?.('forecast')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              activeSubTab === 'forecast'
                ? 'bg-navy-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span>Logistics Forecast &amp; Momentum</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                activeSubTab === 'forecast'
                  ? 'bg-white/20 text-white'
                  : stalledCount > 0
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              {forecastBadge}
            </span>
          </button>
        </div>
      </div>

      {/* Sub-Tab 1: Charts & Slot Pace */}
      {activeSubTab === 'charts' && (
        <div className="space-y-4">
          {/* Avg Qty / Slot & Farmer Ticket Size Analytics */}
          {totalSlots > 0 && (
            <div ref={avgSlotRef} className="section-card p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div>
                  <div className="section-title mb-0">
                    औसत मात्रा प्रति स्लॉट विश्लेषण / Avg Qty per Slot &amp; Ticket Size ({unitLabel})
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Average booked paddy per slot vs average procured per billed farmer across
                    filtered centers
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                  <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200">
                    <span className="text-amber-700 font-semibold mr-1.5 font-family-devanagari">
                      किसान (Seller):
                    </span>
                    <strong className="text-amber-900">
                      {farmersBilled.toLocaleString('en-IN')}
                    </strong>
                    <span className="text-amber-700 ml-1 text-[11px]">
                      / {dueSlots.toLocaleString('en-IN')} due ({farmerConversionPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200">
                    <span className="text-indigo-600 font-semibold mr-1.5">Avg / Slot:</span>
                    <strong className="text-indigo-900">{fmtUnitQty(avgQtyPerSlotMT, 2)}</strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 font-semibold mr-1.5">Avg / Farmer:</span>
                    <strong className="text-emerald-900">
                      {farmersBilled > 0 ? fmtUnitQty(avgQtyPerFarmerMT, 2) : '—'}
                    </strong>
                  </div>
                  <ExportActions
                    targetRef={avgSlotRef}
                    filename="avg_qty_per_slot"
                    title="Avg Qty per Slot Analytics"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {topCenters.map((c) => (
                  <button
                    key={c.pcId}
                    type="button"
                    onClick={() => onOpenCenterDetail?.(c)}
                    className="text-left p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-indigo-50/60 hover:border-indigo-200 transition-colors"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>{c.pcId}</span>
                      <span>{c.totalSlots} slots</span>
                    </div>
                    <div className="text-sm font-bold text-navy-900 mt-0.5 tabular-nums">
                      {fmtUnitQty(c.avgQtyPerSlotMT || 0, 2)}
                    </div>
                    <div
                      className="text-[11px] text-slate-600 font-family-devanagari truncate"
                      title={c.name}
                    >
                      {c.shortName}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Decision-Oriented Charts */}
          {(demandTrend.length > 0 || varianceChart.length > 0) && (
            <div ref={chartsRef} className="space-y-2">
              <div className="flex justify-end no-pdf print:hidden">
                <ExportActions
                  targetRef={chartsRef}
                  filename="dashboard_charts"
                  title="Daily Arrival & Variance Charts"
                />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {demandTrend.length > 0 && (
                  <div className="section-card">
                    <div className="flex items-center justify-between mb-3">
                      <div className="section-title mb-0">
                        दिनांकवार स्लॉट मांग (देय बनाम आगामी) / Daily Arrival Load ({unitLabel})
                      </div>
                      <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full tabular-nums">
                        Today: {fmtUnitQty(todayBookedMT, 0)}
                      </span>
                    </div>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={demandTrend}
                          margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar dataKey="pastQty" stackId="a" name="Past Due" fill="#64748b" />
                          <Bar dataKey="todayQty" stackId="a" name="Today Due" fill="#f59e0b" />
                          <Bar
                            dataKey="upcomingQty"
                            stackId="a"
                            name="Upcoming Slots"
                            fill="#2563eb"
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {varianceChart.length > 0 && (
                  <div className="section-card">
                    <div className="flex items-center justify-between mb-3">
                      <div className="section-title mb-0">
                        केंद्रवार अंतर विश्लेषण / Booked Due vs Procured vs Pending Transport (
                        {unitLabel})
                      </div>
                      <span className="text-[11px] font-semibold text-navy-700 bg-navy-50 px-2 py-0.5 rounded-full">
                        Top {varianceChart.length} Centers
                      </span>
                    </div>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={varianceChart}
                          margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis
                            dataKey="name"
                            tick={{ fontSize: 9 }}
                            interval={0}
                            angle={-18}
                            textAnchor="end"
                            height={45}
                          />
                          <YAxis tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                          <Bar
                            dataKey="dueBooked"
                            name="Slots Due"
                            fill="#94a3b8"
                            radius={[3, 3, 0, 0]}
                          />
                          <Bar
                            dataKey="procured"
                            name="Procured"
                            fill="#059669"
                            radius={[3, 3, 0, 0]}
                          />
                          <Bar
                            dataKey="r2t"
                            name="Pending for Transport"
                            fill="#d97706"
                            radius={[3, 3, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Preserved Slot Reconciliation Summary (when PND Excel/JSON is available) */}
          {slotReconMetrics && (
            <div className="section-card border-l-4 border-l-red-400">
              <div className="flex items-center gap-2 mb-4">
                <AlertCircle className="w-4 h-4 text-red-500" aria-hidden="true" />
                <span className="section-title mb-0">
                  स्लॉट समाधान सारांश / Slot Reconciliation Summary
                </span>
              </div>

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-red-50 border border-red-200 p-4 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <TrendingDown className="w-3.5 h-3.5 text-red-500" aria-hidden="true" />
                    <p className="text-[10px] font-black text-red-600 uppercase">
                      Total Leakage Gap
                    </p>
                  </div>
                  <p className="text-xl font-black text-red-900">
                    {slotReconMetrics.leakageGap?.toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                    }) || '0.00'}
                  </p>
                  <p className="text-[10px] text-red-500 mt-1 font-bold uppercase">
                    {unitLabel} · Unaccounted (A−B−C)
                  </p>
                </div>

                <div className="bg-orange-50 border border-orange-200 p-4 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <History className="w-3.5 h-3.5 text-orange-500" aria-hidden="true" />
                    <p className="text-[10px] font-black text-orange-600 uppercase">
                      Expired Pending Qty
                    </p>
                  </div>
                  <p className="text-xl font-black text-orange-900">
                    {slotReconMetrics.expiredPending?.toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                    }) || '0.00'}
                  </p>
                  <p className="text-[10px] text-orange-500 mt-1 font-bold uppercase">
                    Cutoff: {slotReconMetrics.cutoffDateStr}
                  </p>
                </div>

                <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                    <p className="text-[10px] font-black text-amber-700 uppercase">Expired Slots</p>
                  </div>
                  <p className="text-xl font-black text-amber-900">
                    {slotReconMetrics.expiredSlots?.toLocaleString('en-IN') || '0'}
                  </p>
                  <p className="text-[10px] text-amber-600 mt-1 font-bold uppercase">
                    &gt; 7 Working Days
                  </p>
                </div>

                <div
                  className={`p-4 rounded-xl border ${
                    (slotReconMetrics.mismatches || 0) > 0
                      ? 'bg-red-50 border-red-200'
                      : 'bg-green-50 border-green-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <Info
                      className={`w-3.5 h-3.5 ${
                        (slotReconMetrics.mismatches || 0) > 0 ? 'text-red-500' : 'text-green-500'
                      }`}
                      aria-hidden="true"
                    />
                    <p
                      className={`text-[10px] font-black uppercase ${
                        (slotReconMetrics.mismatches || 0) > 0 ? 'text-red-600' : 'text-green-600'
                      }`}
                    >
                      Data Mismatches
                    </p>
                  </div>
                  <p
                    className={`text-xl font-black ${
                      (slotReconMetrics.mismatches || 0) > 0 ? 'text-red-900' : 'text-green-800'
                    }`}
                  >
                    {(slotReconMetrics.mismatches ?? 0).toLocaleString('en-IN')}
                  </p>
                  <p
                    className={`text-[10px] mt-1 font-bold uppercase ${
                      (slotReconMetrics.mismatches || 0) > 0 ? 'text-red-500' : 'text-green-600'
                    }`}
                  >
                    {(slotReconMetrics.mismatches ?? 0) === 0
                      ? '✓ All Farmers Matched'
                      : 'PND IDs Not in Scraper'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {!hasChartsContent && (
            <div className="section-card">
              <EmptyState
                titleHindi="विश्लेषण चार्ट डेटा उपलब्ध नहीं"
                titleEnglish="No Chart or Slot Analytics Available"
                messageHindi="स्लॉट या खरीदी डेटा लोड होने के बाद चार्ट और स्लॉट विश्लेषण यहाँ दिखाई देगा।"
              />
            </div>
          )}
        </div>
      )}

      {/* Sub-Tab 2: Pre-Arrival 3-Day Logistics Forecast, Center Momentum & Self-Training Calibration */}
      {activeSubTab === 'forecast' && (
        <div className="space-y-4">
          {/* Table 1: 3-Working-Day Pre-Arrival Forecast */}
          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  आगामी 3 कार्यदिवस लॉजिस्टिक्स पूर्वानुमान / 3-Working-Day Pre-Arrival Forecast (
                  {unitLabel})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Upcoming booked arrivals + pending R2T + unpacked stock vs Bardana balance
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
                  Booked (3d): {(Number(forecastTotals.nextSlots) || 0).toLocaleString('en-IN')} (
                  {fmtUnitQty(forecastTotals.nextBookedMT || 0, 1)})
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                  Trained Expected: {fmtUnitQty(forecastTotals.trainedBookedMT || 0, 1)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                  Total Load Ahead: {fmtUnitQty(forecastTotals.totalLoadMT || 0, 1)}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Next 3d Slots</th>
                    <th className="text-right">Booked ({unitLabel})</th>
                    <th className="text-right">Trained Est. ({unitLabel})</th>
                    <th className="text-right">Pending R2T ({unitLabel})</th>
                    <th className="text-right">Unpacked ({unitLabel})</th>
                    <th className="text-right">Total Load ({unitLabel})</th>
                    <th className="text-right">Bales Req (3d)</th>
                    <th className="text-right">Balance Bales</th>
                  </tr>
                </thead>
                <tbody>
                  {forecastRows.map((r, idx) => (
                    <tr key={r.pcId} className="hover:bg-slate-50">
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-navy-900">
                          {r.pcId} — {r.shortName}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.tehsil} • {r.category}
                        </div>
                      </td>
                      <td className="text-right font-mono">
                        {(Number(r.nextSlots) || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="text-right font-mono text-slate-600">
                        {((Number(r.nextBookedMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono text-indigo-700 font-semibold">
                        {((Number(r.trainedBookedMT) || 0) * mult).toFixed(2)}
                        <span className="text-[10px] text-slate-400 ml-1">
                          ({Math.round((Number(r.trainedFactor) || 0) * 100)}%)
                        </span>
                      </td>
                      <td className="text-right font-mono text-amber-700">
                        {((Number(r.r2tMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono text-orange-700">
                        {((Number(r.unpackedMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono font-bold text-navy-900">
                        {((Number(r.totalLoadMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono">
                        {(Number(r.requiredBalesNext) || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="text-right font-mono">
                        {r.balanceBales !== null && r.balanceBales !== undefined ? (
                          <span
                            className={
                              r.gunnyGapBales > 0 || r.gunnyStatus === 'critical'
                                ? 'text-rose-700 font-bold'
                                : 'text-emerald-700 font-semibold'
                            }
                          >
                            {r.balanceBales.toLocaleString('en-IN')}
                            {r.gunnyDaysLeft !== null && r.gunnyDaysLeft !== undefined
                              ? ` (${r.gunnyDaysLeft.toFixed(1)}d)`
                              : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {forecastRows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="text-center text-slate-500 py-6">
                        No upcoming 3-day arrivals or pending load for the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
                {forecastRows.length > 0 && (() => {
                  const totSlots = forecastRows.reduce((s, r) => s + (Number(r.nextSlots) || 0), 0);
                  const totBooked = forecastRows.reduce((s, r) => s + (Number(r.nextBookedMT) || 0), 0);
                  const totTrained = forecastRows.reduce((s, r) => s + (Number(r.trainedBookedMT) || 0), 0);
                  const totR2t = forecastRows.reduce((s, r) => s + (Number(r.r2tMT) || 0), 0);
                  const totUnpacked = forecastRows.reduce((s, r) => s + (Number(r.unpackedMT) || 0), 0);
                  const totLoad = forecastRows.reduce((s, r) => s + (Number(r.totalLoadMT) || 0), 0);
                  const totReqBales = forecastRows.reduce((s, r) => s + (Number(r.requiredBalesNext) || 0), 0);
                  let hasBal = false;
                  const totBalBales = forecastRows.reduce((s, r) => {
                    if (r.balanceBales !== null && r.balanceBales !== undefined) {
                      hasBal = true;
                      return s + (Number(r.balanceBales) || 0);
                    }
                    return s;
                  }, 0);
                  return (
                    <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 font-mono">
                      <tr>
                        <td colSpan={2} className="font-sans font-extrabold text-xs font-family-devanagari">
                          कुल योग / Grand Total ({forecastRows.length})
                        </td>
                        <td className="text-right">{totSlots.toLocaleString('en-IN')}</td>
                        <td className="text-right">{(totBooked * mult).toFixed(2)}</td>
                        <td className="text-right text-indigo-800">{(totTrained * mult).toFixed(2)}</td>
                        <td className="text-right text-amber-800">{(totR2t * mult).toFixed(2)}</td>
                        <td className="text-right text-orange-800">{(totUnpacked * mult).toFixed(2)}</td>
                        <td className="text-right font-extrabold">{(totLoad * mult).toFixed(2)}</td>
                        <td className="text-right">{totReqBales.toLocaleString('en-IN')}</td>
                        <td className="text-right">{hasBal ? totBalBales.toLocaleString('en-IN') : '—'}</td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
          </div>

          {/* Table 2: Center Momentum & Stall Alerts */}
          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  केंद्रवार दैनिक गति एवं स्थिर केंद्र अलर्ट / Center Momentum &amp; Stall Alerts
                </h3>
                <p className="text-[11px] text-slate-500">
                  {momentum.hasPreviousSnapshot
                    ? `Comparing live procurement vs archived snapshot (${prevSnapshotDate})`
                    : 'Waiting for 2+ daily snapshots in history/ to compute day-over-day delta'}
                </p>
              </div>
              {momentum.hasPreviousSnapshot && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                    24h Net Gain: {(Number(momentumTotals.deltaMT) || 0) >= 0 ? '+' : ''}
                    {fmtUnitQty(momentumTotals.deltaMT || 0, 2)}
                  </span>
                  {stalledCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-bold">
                      {stalledCount} Stalled Center(s)
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Prev Snapshot ({unitLabel})</th>
                    <th className="text-right">Current ({unitLabel})</th>
                    <th className="text-right">Delta ({unitLabel})</th>
                    <th className="text-right">Due Slots</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {momentumRows.map((r, idx) => (
                    <tr
                      key={r.pcId}
                      className={r.isStalled ? 'bg-rose-50/40' : 'hover:bg-slate-50'}
                    >
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-navy-900">
                          {r.pcId} — {r.shortName}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.tehsil} • {r.category}
                        </div>
                      </td>
                      <td className="text-right font-mono text-slate-500">
                        {r.prevMT !== null && r.prevMT !== undefined
                          ? (r.prevMT * mult).toFixed(2)
                          : '—'}
                      </td>
                      <td className="text-right font-mono font-semibold text-navy-900">
                        {((Number(r.procuredMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono font-bold">
                        {r.deltaMT !== null && r.deltaMT !== undefined ? (
                          <span className={r.deltaMT > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            {r.deltaMT > 0 ? '+' : ''}
                            {(r.deltaMT * mult).toFixed(2)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="text-right font-mono">
                        {(Number(r.dueSlots) || 0).toLocaleString('en-IN')}
                      </td>
                      <td>
                        {r.isStalled ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                            Stalled (0 Gain)
                          </span>
                        ) : r.deltaMT !== null && r.deltaMT !== undefined && r.deltaMT > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            Active
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">
                            Baseline
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {momentumRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center text-slate-500 py-6">
                        No center momentum records available.
                      </td>
                    </tr>
                  )}
                </tbody>
                {momentumRows.length > 0 && (() => {
                  let hasPrev = false;
                  const totPrev = momentumRows.reduce((s, r) => {
                    if (r.prevMT !== null && r.prevMT !== undefined) {
                      hasPrev = true;
                      return s + (Number(r.prevMT) || 0);
                    }
                    return s;
                  }, 0);
                  const totCurr = momentumRows.reduce((s, r) => s + (Number(r.procuredMT) || 0), 0);
                  const totDelta = momentumRows.reduce((s, r) => s + (r.deltaMT !== null && r.deltaMT !== undefined ? Number(r.deltaMT) || 0 : 0), 0);
                  const totDueSlots = momentumRows.reduce((s, r) => s + (Number(r.dueSlots) || 0), 0);
                  const stalledCount = momentumRows.filter((r) => r.isStalled).length;
                  return (
                    <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 font-mono">
                      <tr>
                        <td colSpan={2} className="font-sans font-extrabold text-xs font-family-devanagari">
                          कुल योग / Grand Total ({momentumRows.length})
                        </td>
                        <td className="text-right text-slate-600">{hasPrev ? (totPrev * mult).toFixed(2) : '—'}</td>
                        <td className="text-right">{(totCurr * mult).toFixed(2)}</td>
                        <td className={`text-right ${totDelta > 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                          {hasPrev ? `${totDelta > 0 ? '+' : ''}${(totDelta * mult).toFixed(2)}` : '—'}
                        </td>
                        <td className="text-right">{totDueSlots.toLocaleString('en-IN')}</td>
                        <td className="font-sans text-[10px] text-slate-600 font-semibold">
                          {stalledCount > 0 ? `${stalledCount} stalled` : 'All active'}
                        </td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
          </div>

          {/* Table 3: Forecast vs. Actual Self-Training Calibration */}
          <div className="section-card p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                  पूर्वानुमान बनाम वास्तविक सत्यापन व स्व-प्रशिक्षण / Forecast vs. Actual
                  Self-Training Calibration
                </h3>
                <p className="text-[11px] text-slate-500">
                  {calibration.hasEvalWindow
                    ? `Evaluating booked vs realized arrivals (${prevSnapshotDate} → ${asOnDate}) to auto-tune per-center weights`
                    : 'Calibrated from cumulative due-slot conversion (window evaluation activates as daily snapshots accumulate)'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {calibration.avgAccuracyPct !== null &&
                  calibration.avgAccuracyPct !== undefined && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                      Model Accuracy: {Number(calibration.avgAccuracyPct).toFixed(1)}%
                    </span>
                  )}
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                  Avg Realization: {avgRealizationPct.toFixed(1)}%
                </span>
                <button
                  type="button"
                  onClick={() => handleSaveCalibration?.()}
                  className="px-3 py-1 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-semibold transition-colors"
                >
                  {calibrationSavedMsg || 'Train & Save Weights'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-xs">
                <thead>
                  <tr>
                    <th>क्र.</th>
                    <th>Center</th>
                    <th className="text-right">Forecasted ({unitLabel})</th>
                    <th className="text-right">Actual Realized ({unitLabel})</th>
                    <th className="text-right">Accuracy %</th>
                    <th className="text-right">Trained Factor</th>
                  </tr>
                </thead>
                <tbody>
                  {calibrationRows.map((r, idx) => (
                    <tr key={`cal-${r.pcId}`} className="hover:bg-slate-50">
                      <td className="text-center font-mono text-slate-500">{idx + 1}</td>
                      <td className="font-semibold text-navy-900">
                        {r.pcId} — {r.shortName}
                      </td>
                      <td className="text-right font-mono text-slate-600">
                        {((Number(r.evalPredictedMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono font-semibold text-navy-900">
                        {((Number(r.evalActualMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right font-mono">
                        {r.accuracyPct !== null && r.accuracyPct !== undefined ? (
                          <span
                            className={
                              r.accuracyPct >= 80
                                ? 'text-emerald-700 font-bold'
                                : r.accuracyPct >= 60
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-rose-700 font-semibold'
                            }
                          >
                            {r.accuracyPct.toFixed(1)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="text-right font-mono font-bold text-indigo-700">
                        {((Number(r.trainedFactor) || 0) * 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                  {calibrationRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-slate-500 py-6">
                        No calibration weights computed yet.
                      </td>
                    </tr>
                  )}
                </tbody>
                {calibrationRows.length > 0 && (() => {
                  const totPred = calibrationRows.reduce((s, r) => s + (Number(r.evalPredictedMT) || 0), 0);
                  const totAct = calibrationRows.reduce((s, r) => s + (Number(r.evalActualMT) || 0), 0);
                  const scoredRows = calibrationRows.filter((r) => r.accuracyPct !== null && r.accuracyPct !== undefined);
                  const overallAcc = scoredRows.length > 0
                    ? scoredRows.reduce((s, r) => s + Number(r.accuracyPct), 0) / scoredRows.length
                    : null;
                  const avgFactor = calibrationRows.reduce((s, r) => s + (Number(r.trainedFactor) || 0), 0) / calibrationRows.length;
                  return (
                    <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 font-mono">
                      <tr>
                        <td colSpan={2} className="font-sans font-extrabold text-xs font-family-devanagari">
                          कुल योग / Grand Total ({calibrationRows.length})
                        </td>
                        <td className="text-right text-slate-700">{(totPred * mult).toFixed(2)}</td>
                        <td className="text-right">{(totAct * mult).toFixed(2)}</td>
                        <td className="text-right text-emerald-800">{overallAcc !== null ? `${overallAcc.toFixed(1)}%` : '—'}</td>
                        <td className="text-right text-indigo-800">{(avgFactor * 100).toFixed(1)}% avg</td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
