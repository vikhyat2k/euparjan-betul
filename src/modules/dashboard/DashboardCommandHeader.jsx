import React from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Database, Printer, RefreshCw } from 'lucide-react';
import { POLICY } from '../../constants/policyRules.js';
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
          ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
          : 'bg-amber-50/90 border-amber-200 text-amber-900'
      }`}
    >
      <div className="min-w-0">
        <div className="font-family-devanagari font-semibold truncate">{label}</div>
        <div className="text-[10px] opacity-75 tabular-nums">
          {record?.rowCount?.toLocaleString?.() || 0} records{syncTimeStr ? ` • ${syncTimeStr}` : ''}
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

function formatQtyMT(mt, decimals, formatMTFn) {
  const num = Number(mt);
  const safeVal = Number.isFinite(num) ? num : 0;
  if (typeof formatMTFn === 'function') {
    return formatMTFn(safeVal, decimals);
  }
  return `${safeVal.toFixed(decimals)} MT`;
}

/**
 * Compact dark executive command header uniting season status badges, inline target/pace summary,
 * expandable target/dates drawer, live folder sync drawer, alert toggle, and module shortcuts.
 */
export function DashboardCommandHeader({
  latestSyncStr = '',
  settings = {},
  setSettings,
  seasonProgress,
  pace,
  districtProcMT = 0,
  targetMT,
  formatMT,
  alertsCount = 0,
  alertsExpanded = false,
  alertsExpandable = true,
  onToggleAlerts,
  allMeta = [],
  showSyncDrawer = false,
  onToggleSyncDrawer,
  onSyncNow,
  onNavigate,
  onOpenSmartPrint,
  showTargetEditor = false,
  onToggleTargetEditor,
  SyncedSourceCardComponent,
}) {
  const metaList = Array.isArray(allMeta) ? allMeta : [];
  const SourceCard = SyncedSourceCardComponent || DefaultSyncedSourceCard;

  const numericTarget = Number(targetMT ?? settings?.districtTargetMT ?? 0);
  const hasTarget = Number.isFinite(numericTarget) && numericTarget > 0;
  const elapsedDays = seasonProgress?.elapsed ?? 1;
  const totalDays = seasonProgress?.totalDays ?? 51;

  return (
    <div className="rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-indigo-950 text-white px-4 py-3 sm:px-5 sm:py-3.5 shadow-lg border border-white/10">
      {/* Row 1: Title + status badges on left, compact action buttons on right */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 className="text-lg sm:text-xl font-bold font-family-devanagari tracking-tight leading-tight">
            बैतूल जिला धान उपार्जन कमांड सेंटर
          </h2>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-wheat-500 text-white whitespace-nowrap">
              KMS 2026-27
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-navy-100 whitespace-nowrap">
              Paddy Common • MSP ₹{POLICY.MSP_PER_QUINTAL}/Qtl
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 tabular-nums whitespace-nowrap">
              Live Auto-Sync Active{latestSyncStr ? ` • ${latestSyncStr}` : ''}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 no-pdf xl:justify-end shrink-0">
          {alertsCount > 0 && (
            <button
              type="button"
              onClick={() => onToggleAlerts?.()}
              aria-expanded={alertsExpandable ? Boolean(alertsExpanded) : undefined}
              aria-label={
                alertsExpandable
                  ? undefined
                  : `${alertsCount} ${alertsCount === 1 ? 'Alert' : 'Alerts'} — Open Alerts & Exceptions`
              }
              title={
                alertsExpandable
                  ? alertsExpanded
                    ? 'Hide additional alert banners'
                    : 'Expand additional alert banners'
                  : 'Open Alerts & Exceptions workspace'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                alertsExpanded
                  ? 'bg-amber-500 text-white border-amber-400 shadow-md'
                  : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-400/30'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {alertsCount} {alertsCount === 1 ? 'Alert' : 'Alerts'}
              </span>
              {alertsExpandable ? (
                alertsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleSyncDrawer?.()}
            aria-expanded={Boolean(showSyncDrawer)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
              showSyncDrawer
                ? 'bg-emerald-500 text-white border-emerald-400 shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Sync: {metaList.length} files</span>
            {showSyncDrawer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => onOpenSmartPrint?.()}
            title="Open Smart Print & custom PDF report builder"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold border border-blue-400/40 shadow-md transition-all"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Smart Print</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate?.('slot')}
            className="px-2.5 py-1 rounded-lg bg-wheat-500 hover:bg-wheat-600 text-white text-[11px] font-bold shadow-md transition-all"
          >
            Slot Reports →
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('transportmapping')}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold border border-white/15 transition-all"
          >
            Transport Plan
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('messenger')}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold border border-white/15 transition-all"
          >
            WhatsApp Alerts
          </button>
        </div>
      </div>

      {/* Row 2: Evenly distributed season metrics strip */}
      <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-navy-200 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 flex-1 justify-between sm:justify-start">
          <span className="whitespace-nowrap">
            Target:{' '}
            <strong className="text-white">
              {hasTarget ? formatQtyMT(numericTarget, 0, formatMT) : 'Not set'}
            </strong>
          </span>
          <span className="whitespace-nowrap">
            Procured:{' '}
            <strong className="text-white">
              {formatQtyMT(districtProcMT, 1, formatMT)}
            </strong>
          </span>
          <span className="whitespace-nowrap">
            Day <strong className="text-white">{elapsedDays}</strong> of {totalDays}
          </span>
          {pace && !pace.edgeCase && Number.isFinite(pace.currentPace) && (
            <span className="whitespace-nowrap">
              Pace:{' '}
              <strong className="text-white">{pace.currentPace.toFixed(1)} MT/day</strong>
              {!pace.noTarget && Number.isFinite(pace.requiredPace) && (
                <span className={`ml-1.5 ${pace.onTrack ? 'text-emerald-300' : 'text-amber-300'}`}>
                  (Req: {pace.requiredPace.toFixed(1)} MT/day)
                </span>
              )}
            </span>
          )}
          {pace?.edgeCase === 'start' && (
            <span className="whitespace-nowrap text-navy-200">Pace: Season starting</span>
          )}
          {pace?.edgeCase === 'end' && (
            <span className="whitespace-nowrap text-navy-200">Pace: Season complete</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleTargetEditor?.()}
          aria-expanded={Boolean(showTargetEditor)}
          className="no-pdf inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold border border-white/15 transition-colors whitespace-nowrap shrink-0"
        >
          <span>{showTargetEditor ? 'Hide Target / Dates' : 'Edit Target / Dates'}</span>
          {showTargetEditor ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {showTargetEditor && (
        <div className="no-pdf mt-3 pt-3 border-t border-white/10">
          <div className="flex flex-wrap items-end gap-3 bg-white/10 border border-white/15 rounded-xl p-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="cmd-season-start"
                className="text-[10px] font-bold text-navy-200 uppercase tracking-wider"
              >
                Season Start
              </label>
              <input
                id="cmd-season-start"
                type="date"
                value={settings?.seasonStart || ''}
                onChange={(e) => setSettings?.({ seasonStart: e.target.value })}
                className="px-2.5 py-1 rounded-lg bg-white text-navy-900 text-xs font-semibold outline-none focus:ring-2 focus:ring-wheat-400 cursor-pointer"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="cmd-season-end"
                className="text-[10px] font-bold text-navy-200 uppercase tracking-wider"
              >
                Season End
              </label>
              <input
                id="cmd-season-end"
                type="date"
                value={settings?.seasonEnd || ''}
                onChange={(e) => setSettings?.({ seasonEnd: e.target.value })}
                className="px-2.5 py-1 rounded-lg bg-white text-navy-900 text-xs font-semibold outline-none focus:ring-2 focus:ring-wheat-400 cursor-pointer"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="cmd-district-target"
                className="text-[10px] font-bold text-navy-200 uppercase tracking-wider"
              >
                Target (MT)
              </label>
              <input
                id="cmd-district-target"
                type="number"
                value={settings?.districtTargetMT ?? ''}
                onChange={(e) => setSettings?.({ districtTargetMT: e.target.value })}
                placeholder="Target"
                className="px-2.5 py-1 rounded-lg bg-white text-navy-900 text-xs font-semibold w-28 outline-none focus:ring-2 focus:ring-wheat-400 tabular-nums"
              />
            </div>
          </div>
        </div>
      )}

      {showSyncDrawer && (
        <div className="no-pdf mt-3 pt-3 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-navy-100 font-family-devanagari">
              ऑटो-सिंक डेटा स्थिति / Live Folder Sync ({metaList.length} files)
            </span>
            <button
              type="button"
              onClick={() => onSyncNow?.()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white shadow-xs transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync Latest Now</span>
            </button>
          </div>
          {metaList.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 mt-2.5">
              {metaList.map((record, idx) => (
                <SourceCard key={record?.reportType || record?.filename || idx} record={record} />
              ))}
            </div>
          ) : (
            <p className="text-xs text-navy-200 mt-2">No synced report files available yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
