import React from 'react';
import { ArrowUpDown, RefreshCw } from 'lucide-react';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { hoursElapsed } from '../../utils/dateUtils.js';

function formatFallbackSyncTime(iso) {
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

function DefaultSyncedSourceCard({ record }) {
  const uploadedDate = record?.uploadedAt ? new Date(record.uploadedAt) : null;
  const hasValidDate = uploadedDate && !Number.isNaN(uploadedDate.getTime());
  const hours = hasValidDate ? hoursElapsed(uploadedDate) : null;
  const isFresh = hours !== null && Number.isFinite(hours) && hours <= 24;
  const label = record?.filename || record?.reportType || 'Report Source';
  const syncTimeStr = hasValidDate ? formatFallbackSyncTime(record.uploadedAt) : '';

  return (
    <div
      className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
        isFresh
          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
          : 'bg-amber-50/70 border-amber-200 text-amber-900'
      }`}
    >
      <div className="min-w-0">
        <div className="font-family-devanagari font-semibold truncate">{label}</div>
        <div className="text-[10px] opacity-75 tabular-nums">
          {record?.rowCount?.toLocaleString?.() || 0} records
          {syncTimeStr ? ` • ${syncTimeStr}` : ''}
        </div>
      </div>
      <span className="font-semibold ml-2 flex-shrink-0">
        {hours === null || !Number.isFinite(hours)
          ? 'Synced'
          : isFresh
            ? '✓ ताज़ा'
            : `${Math.floor(hours)}h पहले`}
      </span>
    </div>
  );
}

/**
 * Pillar 5 (Historical & Reference):
 * Houses three sub-views:
 * 1. `yoy`: Always mounted inside `hidden print:block pdf-show` when inactive so Full-Page Print/PDF
 *    retains the KMS 2025-26 vs 2026-27 Year-on-Year Benchmark (`yoyRef`, `ExportActions`, 4 KPIs,
 *    and full center ranking table including `PROV-02`).
 * 2. `registration`: Conditionally rendered Tehsil-wise Farmer Registration (`FARMER_REGISTRATION_2026`)
 *    summary and table.
 * 3. `sync`: Conditionally rendered Live Folder Sync status grid and `Sync Latest Now` trigger.
 */
export function DashboardHistoryTab({
  isActive = false,
  subTab = 'yoy',
  onSelectSubTab,
  yoyRef,
  districtYoy = {},
  yoyIntegrity = {},
  historicalMeta = {},
  hasActiveFilter = false,
  summary = {},
  yoyRows,
  sortedCenters,
  sortBy,
  toggleSort,
  unitLabel = 'MT',
  mult,
  formatUnitQty,
  analytics = {},
  allMeta = [],
  onSyncNow,
  onOpenCenterDetail,
  SyncedSourceCardComponent,
}) {
  const activeSubTab = subTab === 'registration' || subTab === 'sync' ? subTab : 'yoy';
  const rows = Array.isArray(yoyRows)
    ? yoyRows
    : Array.isArray(sortedCenters)
      ? sortedCenters
      : [];
  const metaList = Array.isArray(allMeta) ? allMeta : [];
  const SourceCard = SyncedSourceCardComponent || DefaultSyncedSourceCard;

  const effectiveMult =
    typeof mult === 'number' && Number.isFinite(mult) ? mult : unitLabel === 'Qtl' ? 10 : 1;

  const fmtUnitQty =
    typeof formatUnitQty === 'function'
      ? formatUnitQty
      : (mt, decimals = 2) =>
          `${((Number(mt) || 0) * effectiveMult).toLocaleString('en-IN', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })} ${unitLabel}`;

  const yoy = districtYoy && typeof districtYoy === 'object' ? districtYoy : {};
  const integrity = yoyIntegrity && typeof yoyIntegrity === 'object' ? yoyIntegrity : {};
  const histMeta = historicalMeta && typeof historicalMeta === 'object' ? historicalMeta : {};
  const safeSummary = summary && typeof summary === 'object' ? summary : {};

  const prevYearMT = Number(yoy.prevYearMT) || 0;
  const prevYearFarmers = Number(yoy.prevYearFarmers) || 0;
  const yoyProcuredMT = Number(yoy.procuredMT) || 0;
  const yoyFarmersBilled = Number(yoy.farmersBilled) || 0;
  const yoyDiffMT = Number(yoy.yoyDiffMT) || 0;
  const yoyPct = Number(yoy.yoyPct) || 0;
  const progressVsPrevPct = Number(yoy.progressVsPrevPct) || 0;

  const reg =
    analytics?.registration && typeof analytics.registration === 'object'
      ? analytics.registration
      : {};
  const regTotals = reg.totals || {};
  const regTehsils = Array.isArray(reg.tehsils) ? reg.tehsils : [];
  const paddyReg = Number(regTotals.paddyReg) || 0;
  const totalReg = Number(regTotals.totalReg) || 0;
  const areaHa = Number(regTotals.areaHa) || 0;
  const regFarmersBilled = Number(regTotals.farmersBilled) || 0;
  const regBookedFarmers = Number(regTotals.bookedFarmers) || 0;
  const regProcuredMT = Number(regTotals.procuredMT) || 0;
  const regSalePct = Number(regTotals.salePct) || 0;
  const totalActiveCenters =
    analytics?.summary?.activeProcuringCenters ?? safeSummary.activeProcuringCenters ?? 0;
  const totalAllCenters = analytics?.allCentersCount ?? rows.length;

  const getYoyAriaSort = (key) => {
    if (sortBy?.key !== key) return undefined;
    return sortBy?.dir === 'asc' ? 'ascending' : 'descending';
  };

  const getYoySortIconCls = (key) =>
    `w-3 h-3 inline ml-0.5 ${sortBy?.key === key ? 'opacity-100 text-amber-300' : 'opacity-60'}`;

  return (
    <div className={isActive ? 'space-y-3' : 'hidden print:block pdf-show space-y-3'}>
      {/* Pillar 5 Sub-Tab Switcher (screen only) */}
      {isActive && (
        <div
          className="no-pdf print:hidden flex flex-wrap items-center justify-between gap-2"
          role="tablist"
          aria-label="Historical and reference views"
        >
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'yoy'}
              onClick={() => onSelectSubTab?.('yoy')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeSubTab === 'yoy'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>2025-26 YoY Benchmark</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                  activeSubTab === 'yoy'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {progressVsPrevPct.toFixed(1)}%
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'registration'}
              onClick={() => onSelectSubTab?.('registration')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeSubTab === 'registration'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span className="font-family-devanagari">किसान पंजीयन</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                  activeSubTab === 'registration'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {paddyReg.toLocaleString('en-IN')} ({regSalePct.toFixed(1)}%)
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'sync'}
              onClick={() => onSelectSubTab?.('sync')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeSubTab === 'sync'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span>Live Folder Sync ({metaList.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tab 1: KMS 2025-26 vs 2026-27 Year-on-Year Benchmark (always mounted for Print/PDF) */}
      <div className={isActive && activeSubTab === 'yoy' ? '' : 'hidden print:block pdf-show'}>
        <div ref={yoyRef} className="section-card">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-[var(--soft-text)] font-family-devanagari">
                विगत वर्ष तुलना (KMS 2025-26 बनाम 2026-27) — Year-on-Year Procurement Benchmark
              </h3>
              <p className="text-[11px] text-[var(--soft-muted)]">
                Authoritative 2025-26 reference ({histMeta.sourceFile || '2025-26.xlsx'}) matched by
                center name &amp; location • Includes offline center (PROV-02)
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold tabular-nums">
                {integrity.matchedCount || 0}/{integrity.historicalCount || 20} Matched
              </span>
              {integrity.unmatchedHistorical?.length > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold">
                  {integrity.unmatchedHistorical.length} Unmatched Historical
                </span>
              )}
              <ExportActions
                targetRef={yoyRef}
                filename="yoy_benchmark_2025_26"
                title="KMS 2025-26 vs 2026-27 YoY Benchmark"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <div className="well !p-3">
              <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">
                KMS 2025-26 Total
              </div>
              <div className="text-base font-bold text-[var(--soft-text)] mt-0.5 tabular-nums">
                {fmtUnitQty(prevYearMT, 2)}
              </div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                {prevYearFarmers.toLocaleString('en-IN')} farmers (2025-26)
                {hasActiveFilter && ` • Filtered: ${fmtUnitQty(Number(safeSummary.prevYearMT) || 0, 1)}`}
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">
                KMS 2026-27 Current
              </div>
              <div className="text-base font-bold text-[var(--soft-green-text)] mt-0.5 tabular-nums">
                {fmtUnitQty(yoyProcuredMT, 2)}
              </div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                {yoyFarmersBilled.toLocaleString('en-IN')} seller farmers
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">
                YoY Change (±)
              </div>
              <div
                className={`text-base font-bold mt-0.5 tabular-nums ${
                  yoyDiffMT >= 0 ? 'stat--up' : 'stat--warn'
                }`}
              >
                {yoyDiffMT >= 0 ? '+' : ''}
                {fmtUnitQty(yoyDiffMT, 2)}
              </div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                {yoyPct >= 0 ? '+' : ''}
                {yoyPct.toFixed(1)}% vs 2025-26
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] font-semibold uppercase text-[var(--soft-muted)]">
                Progress vs 2025-26
              </div>
              <div className="text-base font-bold text-[#1D4ED8] mt-0.5 tabular-nums">
                {progressVsPrevPct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                Achieved of last year&apos;s total
              </div>
            </div>
          </div>

          <div className="table-container max-h-[420px]">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="text-center">Rank (26 / 25)</th>
                  <th className="text-left">Center (26-27 / 25-26 ID)</th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getYoyAriaSort('prevYearMT')}
                    onClick={() => toggleSort?.('prevYearMT')}
                  >
                    2025-26 ({unitLabel}) <ArrowUpDown className={getYoySortIconCls('prevYearMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getYoyAriaSort('procuredMT')}
                    onClick={() => toggleSort?.('procuredMT')}
                  >
                    2026-27 ({unitLabel}) <ArrowUpDown className={getYoySortIconCls('procuredMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getYoyAriaSort('yoyDiffMT')}
                    onClick={() => toggleSort?.('yoyDiffMT')}
                  >
                    YoY Change (±) <ArrowUpDown className={getYoySortIconCls('yoyDiffMT')} />
                  </th>
                  <th
                    className="text-right cursor-pointer"
                    aria-sort={getYoyAriaSort('progressVsPrevPct')}
                    onClick={() => toggleSort?.('progressVsPrevPct')}
                  >
                    vs 25-26 % <ArrowUpDown className={getYoySortIconCls('progressVsPrevPct')} />
                  </th>
                  <th className="text-right">Share % (26 / 25)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const isSocietyChanged = c.matchStatus === 'location_match_society_changed';
                  const isGodownChanged = c.matchStatus === 'society_match_godown_changed';
                  const isOffline = c.matchStatus === 'offline_provisional';
                  const isUnmatched = c.matchStatus === 'unmatched';
                  return (
                    <tr
                      key={`yoy-${c.pcId}`}
                      onClick={() => onOpenCenterDetail?.(c)}
                      className="cursor-pointer"
                    >
                      <td className="text-center text-xs tabular-nums">
                        <span className="font-bold text-[var(--soft-text)]">
                          #{c.rank2026 ?? '—'}
                        </span>
                        <span className="text-[10px] text-[var(--soft-muted)] ml-1">
                          / #{c.rank2025 ?? '—'}
                        </span>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-xs text-navy-900">
                            {c.pcId}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700">
                            25-26: {c.pcId2025 || 'N/A'}
                          </span>
                          {isOffline && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                              Offline (20th)
                            </span>
                          )}
                          {isSocietyChanged && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold"
                              title={c.matchNote || ''}
                            >
                              Same Location • Society Changed
                            </span>
                          )}
                          {isGodownChanged && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold"
                              title={c.matchNote || ''}
                            >
                              Same Society • Godown Shifted
                            </span>
                          )}
                          {isUnmatched && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">
                              Unmatched
                            </span>
                          )}
                        </div>
                        <div
                          className="text-xs font-medium text-[var(--soft-text)] font-family-devanagari max-w-[260px] truncate"
                          title={c.name}
                        >
                          {c.shortName}
                        </div>
                        {c.location2025 && (
                          <div
                            className="text-[10px] text-[var(--soft-muted)] font-family-devanagari truncate max-w-[260px]"
                            title={c.location2025}
                          >
                            {c.location2025}
                          </div>
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        {c.prevYearMT !== null && c.prevYearMT !== undefined ? (
                          <>
                            <div className="font-bold text-[var(--soft-text)]">
                              {(c.prevYearMT * effectiveMult).toFixed(2)}
                            </div>
                            <div className="text-[10px] text-[var(--soft-muted)]">
                              {c.prevYearFarmers ?? 0} farmers
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        <div className="font-bold text-[var(--soft-green-text)]">
                          {((Number(c.procuredMT) || 0) * effectiveMult).toFixed(2)}
                        </div>
                        <div className="text-[10px] text-[var(--soft-muted)]">
                          {c.farmersBilled ?? 0} farmers
                        </div>
                      </td>
                      <td
                        className={`text-right text-xs font-bold tabular-nums ${
                          c.yoyDiffMT !== null && c.yoyDiffMT !== undefined && c.yoyDiffMT >= 0
                            ? 'stat--up'
                            : 'stat--warn'
                        }`}
                      >
                        {c.yoyDiffMT !== null && c.yoyDiffMT !== undefined ? (
                          <>
                            <div>
                              {c.yoyDiffMT >= 0 ? '+' : ''}
                              {(c.yoyDiffMT * effectiveMult).toFixed(2)}
                            </div>
                            {c.yoyPct !== null && c.yoyPct !== undefined && (
                              <div className="text-[10px] font-normal">
                                {c.yoyPct >= 0 ? '+' : ''}
                                {c.yoyPct.toFixed(1)}%
                              </div>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        {c.progressVsPrevPct !== null && c.progressVsPrevPct !== undefined ? (
                          <div className="inline-flex flex-col items-end">
                            <span className="font-bold text-[#1D4ED8]">
                              {c.progressVsPrevPct.toFixed(1)}%
                            </span>
                            <div className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden mt-0.5">
                              <div
                                className="h-full bg-[#22C55E] rounded-full"
                                style={{ width: `${Math.min(100, c.progressVsPrevPct)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="text-right text-xs tabular-nums">
                        <span className="font-semibold text-[var(--soft-text)]">
                          {(Number(c.sharePct2026) || 0).toFixed(1)}%
                        </span>
                        <span className="text-[10px] text-[var(--soft-muted)] ml-1">
                          / {(Number(c.sharePct2025) || 0).toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center text-xs text-slate-500 py-8">
                      No YoY benchmark rows match the current filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sub-Tab 2: Tehsil-wise Farmer Registration (KMS 2026-27, conditional mount) */}
      {isActive && activeSubTab === 'registration' && (
        <div className="section-card overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                किसान पंजीयन एवं उपार्जन प्रगति — जिला बैतूल ({reg.season || 'KMS 2026-27'})
              </h3>
              <p className="text-[11px] text-slate-500">
                Source: rpt_FarmerReg_SocietyWise • 11 Tehsils cross-referenced with active
                procurement centers
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">
                कुल पंजीयन (Total Reg.)
              </div>
              <div className="text-base font-bold text-navy-900 tabular-nums mt-0.5">
                {totalReg.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                रकबा:{' '}
                {areaHa.toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                Ha
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">
                धान पंजीयन (Paddy Reg.)
              </div>
              <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                {paddyReg.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums font-family-devanagari">
                बाजरा: {regTotals.bajraReg ?? 0} · ज्वार: {regTotals.jowarReg ?? 0} · सोया:{' '}
                {regTotals.soybeanReg ?? 0}
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">
                विक्रय किए किसान (Billed)
              </div>
              <div className="text-base font-bold text-[#1D4ED8] tabular-nums mt-0.5">
                {regFarmersBilled.toLocaleString('en-IN')} ({regSalePct.toFixed(1)}%)
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                vs {paddyReg.toLocaleString('en-IN')} Paddy Reg.
              </div>
            </div>
            <div className="well !p-3">
              <div className="text-[10px] text-[var(--soft-muted)] font-semibold font-family-devanagari">
                स्लॉट बुक किसान / खरीदी
              </div>
              <div className="text-base font-bold text-navy-900 tabular-nums mt-0.5">
                {regBookedFarmers.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-[var(--soft-muted)] tabular-nums">
                Procured: {fmtUnitQty(regProcuredMT, 1)}
              </div>
            </div>
          </div>

          <table className="data-table w-full">
            <thead>
              <tr>
                <th className="text-center">क्र.</th>
                <th className="text-left">तहसील / Tehsil</th>
                <th className="text-right">कुल पंजीयन</th>
                <th className="text-right">रकबा (हेक.)</th>
                <th className="text-right">धान</th>
                <th className="text-right">बाजरा / ज्वार</th>
                <th className="text-center">सक्रिय केंद्र</th>
                <th className="text-right">विक्रय किसान</th>
                <th className="text-right">विक्रय % (धान)</th>
                <th className="text-right">खरीदी ({unitLabel})</th>
              </tr>
            </thead>
            <tbody>
              {regTehsils.map((t) => (
                <tr key={t.tehsilCode}>
                  <td className="text-center text-xs tabular-nums">{t.sr}</td>
                  <td className="font-semibold text-xs text-navy-900">
                    <span className="font-family-devanagari">{t.tehsilHi}</span>
                    <span className="text-[10px] text-slate-400 ml-1.5">({t.tehsilEn})</span>
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">
                    {(Number(t.totalReg) || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="text-right text-xs tabular-nums">
                    {(Number(t.areaHa) || 0).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </td>
                  <td className="text-right text-xs font-semibold text-emerald-700 tabular-nums">
                    {(Number(t.paddyReg) || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="text-right text-xs text-slate-500 tabular-nums">
                    {t.bajraReg ?? 0} / {t.jowarReg ?? 0}
                  </td>
                  <td className="text-center text-xs tabular-nums">
                    {(t.centersCount || 0) > 0 ? `${t.activeCenters}/${t.centersCount}` : '—'}
                  </td>
                  <td className="text-right text-xs font-semibold text-[#1D4ED8] tabular-nums">
                    {(t.farmersBilled || 0) > 0 ? t.farmersBilled.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">
                    {(t.paddyReg || 0) > 0 && (t.farmersBilled || 0) > 0
                      ? `${Number(t.salePct || 0).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td className="text-right text-xs font-bold tabular-nums">
                    {(t.procuredMT || 0) > 0 ? fmtUnitQty(t.procuredMT, 1) : '—'}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-100/80 font-bold border-t-2 border-slate-300">
                <td className="text-center text-xs">—</td>
                <td className="text-xs text-navy-900 font-family-devanagari">
                  कुल योग / Total (Betul)
                </td>
                <td className="text-right text-xs tabular-nums">
                  {totalReg.toLocaleString('en-IN')}
                </td>
                <td className="text-right text-xs tabular-nums">
                  {areaHa.toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
                <td className="text-right text-xs text-emerald-700 tabular-nums">
                  {paddyReg.toLocaleString('en-IN')}
                </td>
                <td className="text-right text-xs tabular-nums">
                  {regTotals.bajraReg ?? 0} / {regTotals.jowarReg ?? 0}
                </td>
                <td className="text-center text-xs tabular-nums">
                  {totalActiveCenters}/{totalAllCenters}
                </td>
                <td className="text-right text-xs text-[#1D4ED8] tabular-nums">
                  {regFarmersBilled.toLocaleString('en-IN')}
                </td>
                <td className="text-right text-xs tabular-nums">{regSalePct.toFixed(1)}%</td>
                <td className="text-right text-xs tabular-nums">
                  {fmtUnitQty(regProcuredMT, 1)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-Tab 3: Auto-Synced Folder Data Status (conditional mount) */}
      {isActive && activeSubTab === 'sync' && (
        <div className="section-card no-pdf">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="section-title mb-0">
              ऑटो-सिंक डेटा स्थिति / Live Folder Sync ({metaList.length} files)
            </span>
            <button
              type="button"
              onClick={() => onSyncNow?.()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync Latest Now</span>
            </button>
          </div>
          {metaList.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
              {metaList.map((record, idx) => (
                <SourceCard
                  key={record?.reportType || record?.filename || idx}
                  record={record}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 mt-3">No synced report files available yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
