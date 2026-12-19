import React from 'react';
import { ArrowUpDown, ChevronRight } from 'lucide-react';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { STATUS_FILTER_OPTIONS } from '../../utils/dashboardRouting.js';

/**
 * Pillar 3 (Operations):
 * Houses two sub-views:
 * 1. `matrix`: Keeps the 6 center status filter pills (`no-pdf print:hidden`) right above the
 *    printable/exportable `Center Performance & Bottleneck Matrix` (`matrixRef`), staying mounted
 *    inside `hidden print:block pdf-show` when inactive so Full-Page Print/PDF captures it cleanly.
 * 2. `transport`: Conditionally renders the exact 8-column `table-fixed` Transport % Breakdown
 *    table with Asc/Desc + column sorting and the 2 overall summary header pills.
 */
export function DashboardOperationsTab({
  isActive = false,
  subTab = 'matrix',
  onSelectSubTab,
  sortedCenters = [],
  allCentersCount,
  statusFilter = 'all',
  setStatusFilter,
  sortBy,
  toggleSort,
  matrixRef,
  summary = {},
  transportRows,
  transportSort = { key: 'pctR2t', dir: 'asc' },
  setTransportSort,
  unitLabel = 'MT',
  mult = 1,
  formatUnitQty,
  onOpenCenterDetail,
  gunnyAnalytics = null,
}) {
  const centers = Array.isArray(sortedCenters) ? sortedCenters : [];
  const totalCentersCount =
    typeof allCentersCount === 'number' && Number.isFinite(allCentersCount)
      ? allCentersCount
      : centers.length;

  const safeSummary = summary && typeof summary === 'object' ? summary : {};
  const overallTransportVsR2tPct = Number(safeSummary.overallTransportVsR2tPct) || 0;
  const overallTransportVsProcPct = Number(safeSummary.overallTransportVsProcPct) || 0;

  const activeSubTab = subTab === 'transport' ? 'transport' : 'matrix';
  const gunnyMap = gunnyAnalytics?.byCenter instanceof Map ? gunnyAnalytics.byCenter : null;

  const fmtUnitQty =
    typeof formatUnitQty === 'function'
      ? formatUnitQty
      : (mt, decimals = 2) => `${((Number(mt) || 0) * mult).toFixed(decimals)} ${unitLabel}`;

  const getMatrixAriaSort = (key) => {
    if (sortBy?.key !== key) return undefined;
    return sortBy?.dir === 'asc' ? 'ascending' : 'descending';
  };

  const getMatrixSortIconCls = (key) =>
    `w-3 h-3 inline ml-0.5 ${sortBy?.key === key ? 'opacity-100 text-amber-300' : 'opacity-60'}`;

  const safeTransportSort =
    transportSort && typeof transportSort === 'object'
      ? {
          key: transportSort.key || 'pctR2t',
          dir: transportSort.dir === 'desc' ? 'desc' : 'asc',
        }
      : { key: 'pctR2t', dir: 'asc' };

  const toggleTransportSort = (key) => {
    setTransportSort?.((prev) => {
      const cur = prev || safeTransportSort;
      return { key, dir: cur.key === key && cur.dir === 'asc' ? 'desc' : 'asc' };
    });
  };

  const getTransportAriaSort = (key) => {
    if (safeTransportSort.key !== key) return undefined;
    return safeTransportSort.dir === 'asc' ? 'ascending' : 'descending';
  };

  const getTransportSortIconCls = (key) =>
    `w-3 h-3 inline ml-0.5 ${
      safeTransportSort.key === key ? 'opacity-100 text-amber-300' : 'opacity-60'
    }`;

  const baseTransportList = Array.isArray(transportRows) ? transportRows : centers;
  const computedTransportRows = [...baseTransportList]
    .filter(
      (c) =>
        (Number(c?.procuredMT) || 0) > 0 ||
        (Number(c?.totalR2tMT) || 0) > 0 ||
        (Number(c?.tcHcMT) || 0) > 0
    )
    .sort((a, b) => {
      const getVal = (c) => {
        const baseR2t = c.totalR2tMT || c.packedMT || 0;
        const baseProc = c.centerTypeProcMT || c.procuredMT || 0;
        const tcHc = c.tcHcMT || 0;
        if (safeTransportSort.key === 'name') return String(c.shortName || c.pcId || '');
        if (safeTransportSort.key === 'tehsil') return `${c.category || ''}-${c.tehsil || ''}`;
        if (safeTransportSort.key === 'procured') return baseProc;
        if (safeTransportSort.key === 'r2tTotal') return baseR2t;
        if (safeTransportSort.key === 'tcHc') return tcHc;
        if (safeTransportSort.key === 'pending') return c.r2tMT || 0;
        if (safeTransportSort.key === 'pctProc') return baseProc > 0 ? (tcHc * 100) / baseProc : 0;
        return baseR2t > 0 ? (tcHc * 100) / baseR2t : 0;
      };
      const av = getVal(a);
      const bv = getVal(b);
      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : av - bv;
      return safeTransportSort.dir === 'asc' ? cmp : -cmp;
    });

  return (
    <div className={isActive ? 'space-y-3' : 'hidden print:block pdf-show space-y-3'}>
      {/* Pillar 3 Sub-Tab Switcher (screen only) */}
      {isActive && (
        <div
          className="no-pdf print:hidden flex flex-wrap items-center justify-between gap-2"
          role="tablist"
          aria-label="Operations views"
        >
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'matrix'}
              onClick={() => onSelectSubTab?.('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeSubTab === 'matrix'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>Center Matrix ({centers.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'transport'}
              onClick={() => onSelectSubTab?.('transport')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeSubTab === 'transport'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>Transport % Breakdown ({overallTransportVsR2tPct.toFixed(1)}%)</span>
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tab 1: Center Performance & Bottleneck Matrix (always mounted for Full-Page Print/PDF) */}
      <div
        className={
          isActive && activeSubTab === 'matrix'
            ? 'space-y-3'
            : 'hidden print:block pdf-show space-y-3'
        }
      >
        {/* 6 Center Status Filter Pills */}
        <div className="no-pdf print:hidden flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-3.5 py-2 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Center Status Filter
          </span>
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 flex-wrap"
            role="group"
            aria-label="Center status filter"
          >
            {STATUS_FILTER_OPTIONS.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter?.(st.id)}
                aria-pressed={statusFilter === st.id}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  statusFilter === st.id
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Actionable Center Performance & Bottleneck Matrix (Click-to-Drilldown) */}
        <div ref={matrixRef} className="section-card p-0 overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                केंद्रवार प्रदर्शन एवं अवरोध मैट्रिक्स — Center Performance &amp; Bottleneck Matrix
              </h3>
              <p className="text-[11px] text-slate-500">
                Click column headers to sort • Click any center row to inspect slot schedule, godowns
                &amp; follow-up contacts
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-navy-700 bg-white border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
                Showing {centers.length} of {totalCentersCount} centers
              </span>
              <ExportActions
                targetRef={matrixRef}
                filename="center_matrix"
                title="Center Performance & Bottleneck Matrix"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[460px]">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="text-left">PC ID / Center</th>
                  <th
                    className="text-left cursor-pointer"
                    aria-sort={getMatrixAriaSort('tehsil')}
                    onClick={() => toggleSort?.('tehsil')}
                  >
                    Tehsil / Type <ArrowUpDown className={getMatrixSortIconCls('tehsil')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('dueBookedMT')}
                    onClick={() => toggleSort?.('dueBookedMT')}
                  >
                    Due Slots <ArrowUpDown className={getMatrixSortIconCls('dueBookedMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('avgQtyPerSlotMT')}
                    onClick={() => toggleSort?.('avgQtyPerSlotMT')}
                  >
                    Avg / Slot <ArrowUpDown className={getMatrixSortIconCls('avgQtyPerSlotMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('procuredMT')}
                    onClick={() => toggleSort?.('procuredMT')}
                  >
                    Procured ({unitLabel}){' '}
                    <ArrowUpDown className={getMatrixSortIconCls('procuredMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('farmersBilled')}
                    onClick={() => toggleSort?.('farmersBilled')}
                  >
                    Farmers <ArrowUpDown className={getMatrixSortIconCls('farmersBilled')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('dueConversionPct')}
                    onClick={() => toggleSort?.('dueConversionPct')}
                  >
                    Due Conv. <ArrowUpDown className={getMatrixSortIconCls('dueConversionPct')} />
                  </th>
                  <th className="text-right">Packed (Bags)</th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('unpackedMT')}
                    onClick={() => toggleSort?.('unpackedMT')}
                  >
                    Unpacked <ArrowUpDown className={getMatrixSortIconCls('unpackedMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getMatrixAriaSort('r2tMT')}
                    onClick={() => toggleSort?.('r2tMT')}
                  >
                    Pending Transport <ArrowUpDown className={getMatrixSortIconCls('r2tMT')} />
                  </th>
                  <th className="text-right">Gunny (गठान / Days)</th>
                  <th className="text-left">Bottleneck / Health</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {centers.map((c) => {
                  const g = gunnyMap?.get(c.pcId) ?? c?.gunny ?? null;
                  return (
                    <tr
                      key={c.pcId}
                      onClick={() => onOpenCenterDetail?.(c)}
                      className={`cursor-pointer ${
                        c.healthStatus === 'critical'
                          ? 'bg-red-50/40'
                          : c.healthStatus === 'warning'
                            ? 'bg-amber-50/30'
                            : ''
                      }`}
                    >
                      <td>
                        <div className="font-mono font-bold text-xs text-navy-900">{c.pcId}</div>
                        <div
                          className="text-xs font-medium text-slate-700 font-family-devanagari max-w-[230px] truncate"
                          title={c.name}
                        >
                          {c.shortName}
                        </div>
                      </td>
                      <td>
                        <div className="text-xs font-semibold text-slate-700">{c.tehsil}</div>
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          {c.category}
                        </span>
                      </td>
                      <td className="text-right text-xs">
                        <div className="font-semibold text-slate-800">
                          {((Number(c.dueBookedMT) || 0) * mult).toFixed(1)}
                        </div>
                        <div className="text-[10px] text-slate-400">{c.dueSlots ?? 0} slots</div>
                      </td>
                      <td className="text-right text-xs">
                        {c.avgQtyPerSlotMT !== null && c.avgQtyPerSlotMT !== undefined ? (
                          <>
                            <div className="font-semibold text-indigo-700">
                              {(c.avgQtyPerSlotMT * mult).toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {c.totalSlots ?? 0} total
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td
                        className="text-right font-bold text-xs text-emerald-700"
                        title={fmtUnitQty(c.procuredMT || 0, 2)}
                      >
                        {((Number(c.procuredMT) || 0) * mult).toFixed(2)}
                        {(Number(c.todayPackMT) || 0) > 0 && (
                          <div className="text-[10px] text-emerald-600 font-normal">
                            +{(c.todayPackMT * mult).toFixed(1)} today
                          </div>
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        {(Number(c.farmersBilled) || 0) > 0 ? (
                          <>
                            <div className="font-bold text-slate-800">
                              {c.farmersBilled.toLocaleString('en-IN')}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {c.avgQtyPerFarmerMT !== null && c.avgQtyPerFarmerMT !== undefined
                                ? `${(c.avgQtyPerFarmerMT * mult).toFixed(2)}/f`
                                : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>
                      <td className="text-right text-xs font-semibold">
                        {c.dueConversionPct !== null && c.dueConversionPct !== undefined ? (
                          <span
                            className={
                              c.dueConversionPct < 25 ? 'text-amber-700' : 'text-blue-700'
                            }
                          >
                            {c.dueConversionPct.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="text-right text-xs">
                        <div>{((Number(c.packedMT) || 0) * mult).toFixed(1)}</div>
                        <div className="text-[10px] text-slate-400">
                          {(Number(c.bags) || 0).toLocaleString('en-IN')}
                        </div>
                      </td>
                      <td
                        className={`text-right text-xs font-bold ${
                          (Number(c.unpackedMT) || 0) > 0 ? 'text-orange-700' : 'text-slate-400'
                        }`}
                      >
                        {((Number(c.unpackedMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td
                        className={`text-right text-xs font-bold ${
                          (Number(c.r2tMT) || 0) >= 50
                            ? 'text-red-700'
                            : (Number(c.r2tMT) || 0) > 0
                              ? 'text-amber-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {((Number(c.r2tMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        {(() => {
                          if (!g) return <span className="text-slate-300">—</span>;
                          const colorCls =
                            g.level === 'critical'
                              ? 'text-rose-700'
                              : g.level === 'warning'
                                ? 'text-amber-700'
                                : 'text-emerald-700';
                          return (
                            <div>
                              <div className={`font-bold ${colorCls}`}>
                                {Math.round(Number(g.balanceBales) || 0).toLocaleString('en-IN')} ग.
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {g.daysRemaining !== null && g.daysRemaining !== undefined
                                  ? `${g.daysRemaining.toFixed(1)}d`
                                  : '—'}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td>
                        {Array.isArray(c.flags) && c.flags.length > 0 ? (
                          <StatusBadge level={c.flags[0].level} label={c.flags[0].label} size="xs" />
                        ) : (Number(c.procuredMT) || 0) > 0 ? (
                          <StatusBadge level="ok" label="Running Smooth" size="xs" />
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Future Slots ({c.upcomingSlots ?? 0})
                          </span>
                        )}
                      </td>
                      <td className="text-slate-400">
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </td>
                    </tr>
                  );
                })}
                {centers.length === 0 && (
                  <tr>
                    <td colSpan={13} className="text-center text-xs text-slate-500 py-8">
                      No centers match the current filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
              {centers.length > 0 && (() => {
                const totDueBookedMT = centers.reduce((s, c) => s + (Number(c.dueBookedMT) || 0), 0);
                const totDueSlots = centers.reduce((s, c) => s + (Number(c.dueSlots) || 0), 0);
                const totTotalSlots = centers.reduce((s, c) => s + (Number(c.totalSlots) || 0), 0);
                const totTotalBookedMT = centers.reduce((s, c) => s + (Number(c.bookedMT ?? c.totalBookedMT) || 0), 0);
                const totProcMT = centers.reduce((s, c) => s + (Number(c.procuredMT) || 0), 0);
                const totTodayPackMT = centers.reduce((s, c) => s + (Number(c.todayPackMT) || 0), 0);
                const totFarmers = centers.reduce((s, c) => s + (Number(c.farmersBilled) || 0), 0);
                const totPackedMT = centers.reduce((s, c) => s + (Number(c.packedMT) || 0), 0);
                const totBags = centers.reduce((s, c) => s + (Number(c.bags) || 0), 0);
                const totUnpackedMT = centers.reduce((s, c) => s + (Number(c.unpackedMT) || 0), 0);
                const totR2tMT = centers.reduce((s, c) => s + (Number(c.r2tMT) || 0), 0);
                let hasGunny = false;
                const totGunnyBales = centers.reduce((s, c) => {
                  const g = gunnyMap?.get(c.pcId) ?? c?.gunny ?? null;
                  if (g) {
                    hasGunny = true;
                    return s + (Number(g.balanceBales) || 0);
                  }
                  return s;
                }, 0);
                const avgSlotMT = totTotalSlots > 0 && totTotalBookedMT > 0
                  ? totTotalBookedMT / totTotalSlots
                  : (totDueSlots > 0 ? totDueBookedMT / totDueSlots : null);
                const avgFarmerMT = totFarmers > 0 ? totProcMT / totFarmers : null;
                const overallDueConv = totDueBookedMT > 0 ? (totProcMT / totDueBookedMT) * 100 : null;
                return (
                  <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 tabular-nums">
                    <tr>
                      <td className="text-xs font-extrabold font-family-devanagari" colSpan={2}>
                        कुल योग / Grand Total ({centers.length} केंद्र)
                      </td>
                      <td className="text-right text-xs">
                        <div>{(totDueBookedMT * mult).toFixed(1)}</div>
                        <div className="text-[10px] font-semibold text-slate-500">{totDueSlots.toLocaleString('en-IN')} slots</div>
                      </td>
                      <td className="text-right text-xs">
                        {avgSlotMT !== null ? (
                          <>
                            <div className="text-indigo-800">{(avgSlotMT * mult).toFixed(2)}</div>
                            <div className="text-[10px] font-semibold text-slate-500">{totTotalSlots.toLocaleString('en-IN')} total</div>
                          </>
                        ) : '—'}
                      </td>
                      <td className="text-right text-xs text-emerald-800">
                        <div>{(totProcMT * mult).toFixed(2)}</div>
                        {totTodayPackMT > 0 && (
                          <div className="text-[10px] font-semibold text-emerald-700">+{(totTodayPackMT * mult).toFixed(1)} today</div>
                        )}
                      </td>
                      <td className="text-right text-xs">
                        <div>{totFarmers.toLocaleString('en-IN')}</div>
                        {avgFarmerMT !== null && (
                          <div className="text-[10px] font-semibold text-slate-500">{(avgFarmerMT * mult).toFixed(2)}/f</div>
                        )}
                      </td>
                      <td className="text-right text-xs text-blue-800">
                        {overallDueConv !== null ? `${overallDueConv.toFixed(1)}%` : '—'}
                      </td>
                      <td className="text-right text-xs">
                        <div>{(totPackedMT * mult).toFixed(1)}</div>
                        <div className="text-[10px] font-semibold text-slate-500">{totBags.toLocaleString('en-IN')}</div>
                      </td>
                      <td className={`text-right text-xs ${totUnpackedMT > 0 ? 'text-orange-800' : 'text-slate-500'}`}>
                        {(totUnpackedMT * mult).toFixed(2)}
                      </td>
                      <td className={`text-right text-xs ${totR2tMT > 0 ? 'text-red-800' : 'text-slate-500'}`}>
                        {(totR2tMT * mult).toFixed(2)}
                      </td>
                      <td className="text-right text-xs">
                        {hasGunny ? `${Math.round(totGunnyBales).toLocaleString('en-IN')} ग.` : '—'}
                      </td>
                      <td colSpan={2} className="text-[10px] text-slate-500 font-semibold">
                        Filtered Totals
                      </td>
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>
        </div>
      </div>

      {/* Sub-Tab 2: Center-wise & Level-wise Transport % Breakdown (conditional mount) */}
      {isActive && activeSubTab === 'transport' && (
        <div className="section-card p-0 overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                समग्र परिवहन % विश्लेषण (समिति + गोदाम स्तर) — Transport % Breakdown ({unitLabel})
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                TC/HC Quantity compared against Total R2T &amp; Total Procured Qty • Click any center
                for Deep Analysis
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <div
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
                role="group"
                aria-label="Transport sort direction"
              >
                <button
                  type="button"
                  onClick={() =>
                    setTransportSort?.((p) => ({ ...(p || { key: 'pctR2t' }), dir: 'asc' }))
                  }
                  aria-pressed={safeTransportSort.dir === 'asc'}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    safeTransportSort.dir === 'asc'
                      ? 'bg-navy-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ↑ Asc
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTransportSort?.((p) => ({ ...(p || { key: 'pctR2t' }), dir: 'desc' }))
                  }
                  aria-pressed={safeTransportSort.dir === 'desc'}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    safeTransportSort.dir === 'desc'
                      ? 'bg-navy-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ↓ Desc
                </button>
              </div>
              <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-bold">
                Overall vs R2T: {overallTransportVsR2tPct.toFixed(1)}%
              </span>
              <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                Overall vs Proc: {overallTransportVsProcPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="data-table w-full table-fixed min-w-[780px]">
              <thead>
                <tr>
                  <th
                    className="text-left !whitespace-normal leading-tight cursor-pointer w-[24%]"
                    aria-sort={getTransportAriaSort('name')}
                    onClick={() => toggleTransportSort('name')}
                  >
                    PC ID / Center <ArrowUpDown className={getTransportSortIconCls('name')} />
                  </th>
                  <th
                    className="text-left !whitespace-normal leading-tight cursor-pointer w-[13%]"
                    aria-sort={getTransportAriaSort('tehsil')}
                    onClick={() => toggleTransportSort('tehsil')}
                  >
                    Level / Tehsil <ArrowUpDown className={getTransportSortIconCls('tehsil')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]"
                    aria-sort={getTransportAriaSort('procured')}
                    onClick={() => toggleTransportSort('procured')}
                  >
                    Procured
                    <br />({unitLabel}) <ArrowUpDown className={getTransportSortIconCls('procured')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]"
                    aria-sort={getTransportAriaSort('r2tTotal')}
                    onClick={() => toggleTransportSort('r2tTotal')}
                  >
                    Total R2T
                    <br />({unitLabel}) <ArrowUpDown className={getTransportSortIconCls('r2tTotal')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[11%]"
                    aria-sort={getTransportAriaSort('tcHc')}
                    onClick={() => toggleTransportSort('tcHc')}
                  >
                    TC/HC Transported
                    <br />({unitLabel}) <ArrowUpDown className={getTransportSortIconCls('tcHc')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.5%]"
                    aria-sort={getTransportAriaSort('pending')}
                    onClick={() => toggleTransportSort('pending')}
                  >
                    Pending Transport
                    <br />({unitLabel}) <ArrowUpDown className={getTransportSortIconCls('pending')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.25%]"
                    aria-sort={getTransportAriaSort('pctR2t')}
                    onClick={() => toggleTransportSort('pctR2t')}
                  >
                    Transport %<br />
                    (vs R2T) <ArrowUpDown className={getTransportSortIconCls('pctR2t')} />
                  </th>
                  <th
                    className="text-right !whitespace-normal leading-tight cursor-pointer w-[10.25%]"
                    aria-sort={getTransportAriaSort('pctProc')}
                    onClick={() => toggleTransportSort('pctProc')}
                  >
                    Transport %<br />
                    (vs Proc.) <ArrowUpDown className={getTransportSortIconCls('pctProc')} />
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {computedTransportRows.map((c) => {
                  const baseR2t = c.totalR2tMT || c.packedMT || 0;
                  const baseProc = c.centerTypeProcMT || c.procuredMT || 0;
                  const tcHc = c.tcHcMT || 0;
                  const pctR2t = baseR2t > 0 ? (tcHc * 100) / baseR2t : 0;
                  const pctProc = baseProc > 0 ? (tcHc * 100) / baseProc : 0;
                  return (
                    <tr
                      key={`tr-${c.pcId}`}
                      onClick={() => onOpenCenterDetail?.(c)}
                      className="cursor-pointer"
                    >
                      <td>
                        <div className="font-mono font-bold text-xs text-navy-900">{c.pcId}</div>
                        <div className="text-xs text-slate-700 font-family-devanagari">
                          {c.shortName}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                            c.category === 'society'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-sky-50 text-sky-700 border border-sky-200'
                          }`}
                        >
                          {c.category}
                        </span>
                        <div className="text-[10px] text-slate-400 mt-0.5">{c.tehsil}</div>
                      </td>
                      <td className="text-right text-xs font-semibold">
                        {(baseProc * mult).toFixed(2)}
                      </td>
                      <td className="text-right text-xs">{(baseR2t * mult).toFixed(2)}</td>
                      <td className="text-right text-xs font-bold text-teal-700">
                        {(tcHc * mult).toFixed(2)}
                      </td>
                      <td
                        className={`text-right text-xs font-bold ${
                          (Number(c.r2tMT) || 0) > 0 ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {((Number(c.r2tMT) || 0) * mult).toFixed(2)}
                      </td>
                      <td className="text-right text-xs font-extrabold">
                        <span
                          className={
                            pctR2t < 60
                              ? 'text-rose-700'
                              : pctR2t < 90
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }
                        >
                          {pctR2t.toFixed(1)}%
                        </span>
                      </td>
                      <td className="text-right text-xs font-bold text-indigo-700">
                        {pctProc.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
                {computedTransportRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-center text-xs text-slate-500 py-8">
                      No transport activity recorded for the current filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
              {computedTransportRows.length > 0 && (() => {
                const totProc = computedTransportRows.reduce((s, c) => s + (c.centerTypeProcMT || c.procuredMT || 0), 0);
                const totR2t = computedTransportRows.reduce((s, c) => s + (c.totalR2tMT || c.packedMT || 0), 0);
                const totTcHc = computedTransportRows.reduce((s, c) => s + (c.tcHcMT || 0), 0);
                const totPending = computedTransportRows.reduce((s, c) => s + (Number(c.r2tMT) || 0), 0);
                const pctR2t = totR2t > 0 ? (totTcHc * 100) / totR2t : 0;
                const pctProc = totProc > 0 ? (totTcHc * 100) / totProc : 0;
                return (
                  <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 tabular-nums">
                    <tr>
                      <td colSpan={2} className="text-xs font-extrabold font-family-devanagari">
                        कुल योग / Grand Total ({computedTransportRows.length} केंद्र)
                      </td>
                      <td className="text-right text-xs">{(totProc * mult).toFixed(2)}</td>
                      <td className="text-right text-xs">{(totR2t * mult).toFixed(2)}</td>
                      <td className="text-right text-xs text-teal-800">{(totTcHc * mult).toFixed(2)}</td>
                      <td className={`text-right text-xs ${totPending > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                        {(totPending * mult).toFixed(2)}
                      </td>
                      <td className="text-right text-xs font-extrabold">{pctR2t.toFixed(1)}%</td>
                      <td className="text-right text-xs font-extrabold text-indigo-800">{pctProc.toFixed(1)}%</td>
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
