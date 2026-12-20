import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  Calendar,
  Clock,
  FileCheck,
  History,
  Info,
  Layers,
  Package,
  ShoppingCart,
  Target,
  TrendingDown,
  Truck,
  Warehouse,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ProgressBar } from '../../../components/ui/ProgressBar.jsx';
import { StatusBadge } from '../../../components/ui/StatusBadge.jsx';
import { buildProcurementFunnel } from '../../../utils/procurementFunnel.js';
import { formatMT as defaultFormatMT, parseNumber } from '../../../utils/unitUtils.js';

const FUNNEL_TONE_STYLES = {
  slate: {
    badge: 'bg-slate-100 text-slate-900 border-slate-400',
    bar: 'bg-slate-600',
    pill: 'bg-slate-100 text-slate-900 border-slate-300',
  },
  blue: {
    badge: 'bg-blue-50 text-blue-900 border-blue-400',
    bar: 'bg-blue-600',
    pill: 'bg-blue-50 text-blue-900 border-blue-300',
  },
  indigo: {
    badge: 'bg-indigo-50 text-indigo-900 border-indigo-400',
    bar: 'bg-indigo-600',
    pill: 'bg-indigo-50 text-indigo-900 border-indigo-300',
  },
  emerald: {
    badge: 'bg-emerald-50 text-emerald-900 border-emerald-400',
    bar: 'bg-emerald-600',
    pill: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  },
  teal: {
    badge: 'bg-teal-50 text-teal-900 border-teal-400',
    bar: 'bg-teal-600',
    pill: 'bg-teal-50 text-teal-900 border-teal-300',
  },
  cyan: {
    badge: 'bg-cyan-50 text-cyan-900 border-cyan-400',
    bar: 'bg-cyan-600',
    pill: 'bg-cyan-50 text-cyan-900 border-cyan-300',
  },
  violet: {
    badge: 'bg-violet-50 text-violet-900 border-violet-400',
    bar: 'bg-violet-600',
    pill: 'bg-violet-50 text-violet-900 border-violet-300',
  },
};

const KPI_ACCENT_STYLES = {
  emerald: 'border-t-emerald-600 bg-emerald-50/20',
  amber: 'border-t-amber-600 bg-amber-50/20',
  teal: 'border-t-teal-600 bg-teal-50/20',
  navy: 'border-t-slate-800 bg-slate-50/40',
  indigo: 'border-t-indigo-600 bg-indigo-50/20',
  blue: 'border-t-blue-600 bg-blue-50/20',
};

function getDensityTokens(settings) {
  const isCompact = settings?.density !== 'detailed';
  return {
    isCompact,
    cardPad: isCompact ? 'p-1.5' : 'p-2.5',
    headerPad: isCompact ? 'px-2.5 py-1.5' : 'px-3 py-2',
    kpiPad: isCompact ? 'p-2' : 'p-2.5',
    titleText: isCompact ? 'text-[13px]' : 'text-[14.5px]',
    subText: isCompact ? 'text-[10.5px]' : 'text-[11.5px]',
    kpiVal: isCompact ? 'text-lg' : 'text-xl',
    thCls: isCompact
      ? 'px-1.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-slate-900 bg-slate-100 border border-slate-400 align-bottom leading-tight'
      : 'px-2 py-1.5 text-[11.5px] font-bold uppercase tracking-wide text-slate-900 bg-slate-100 border border-slate-400 align-bottom leading-tight',
    tdCls: isCompact
      ? 'px-1.5 py-1 text-[11px] text-slate-900 border border-slate-300 align-top leading-tight'
      : 'px-2 py-1.5 text-[12px] text-slate-900 border border-slate-300 align-top leading-snug',
    sectionGap: isCompact ? 'space-y-1.5' : 'space-y-2.5',
    chartHeight: isCompact ? 225 : 275,
  };
}

function safeFmtUnitQty(formatUnitQty, mt, decimals = 2, mult = 1, unitLabel = 'MT') {
  if (typeof formatUnitQty === 'function') {
    return formatUnitQty(Number(mt) || 0, decimals);
  }
  return `${((Number(mt) || 0) * mult).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${unitLabel}`;
}

function formatStagePrimaryValue(stage, fmtUnitQty) {
  if (stage.kind === 'mt') {
    return fmtUnitQty(stage.value, 1);
  }
  if (stage.kind === 'count_and_mt') {
    return `${Math.round(stage.value).toLocaleString('en-IN')} स्लॉट • ${fmtUnitQty(stage.qtyMT || 0, 1)}`;
  }
  return `${Math.round(stage.value).toLocaleString('en-IN')} ${stage.unitLabel || ''}`.trim();
}

function getKpiGridColsClass(count, orientation, isCompact) {
  if (orientation === 'portrait') {
    return count <= 2 ? 'grid-cols-2' : 'grid-cols-3';
  }
  if (count <= 1) return 'grid-cols-1';
  if (count === 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-3';
  if (count === 4) return 'grid-cols-4';
  if (count === 5) return isCompact ? 'grid-cols-5' : 'grid-cols-3';
  return isCompact ? 'grid-cols-6' : 'grid-cols-3';
}

function SectionCard({ titleHi, titleEn, subtitle, rightBadges = null, dt, avoidBreak = false, children }) {
  return (
    <section
      className={`h-full flex flex-col rounded-lg bg-white border border-slate-400 text-slate-900 ${
        avoidBreak ? 'smart-print-avoid-break' : ''
      }`}
    >
      <div
        className={`${dt.headerPad} border-b border-slate-300 bg-slate-50 flex flex-wrap items-start justify-between gap-2`}
      >
        <div className="min-w-0">
          <h3 className={`${dt.titleText} font-bold text-black font-family-devanagari leading-snug break-words`}>
            {titleHi}
            {titleEn ? ` / ${titleEn}` : ''}
          </h3>
          {subtitle && (
            <p className={`${dt.subText} text-slate-700 mt-0.5 leading-snug break-words`}>{subtitle}</p>
          )}
        </div>
        {rightBadges && (
          <div className="flex flex-wrap items-center justify-end gap-1.5">{rightBadges}</div>
        )}
      </div>
      <div className={`${dt.cardPad} flex-1`}>{children}</div>
    </section>
  );
}

function Pill({ children, tone = 'slate', compact = true }) {
  const toneCls =
    tone === 'emerald'
      ? 'bg-emerald-50 text-emerald-900 border-emerald-400'
      : tone === 'amber'
        ? 'bg-amber-50 text-amber-900 border-amber-400'
        : tone === 'red' || tone === 'rose'
          ? 'bg-rose-50 text-rose-900 border-rose-400'
          : tone === 'blue'
            ? 'bg-blue-50 text-blue-900 border-blue-400'
            : tone === 'indigo'
              ? 'bg-indigo-50 text-indigo-900 border-indigo-400'
              : tone === 'teal'
                ? 'bg-teal-50 text-teal-900 border-teal-400'
                : tone === 'cyan'
                  ? 'bg-cyan-50 text-cyan-900 border-cyan-400'
                  : tone === 'violet'
                    ? 'bg-violet-50 text-violet-900 border-violet-400'
                    : 'bg-slate-100 text-slate-900 border-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded border font-bold tabular-nums leading-tight ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${toneCls}`}
    >
      {children}
    </span>
  );
}

function DistrictWideBadge({ compact }) {
  return (
    <Pill tone="indigo" compact={compact}>
      District-wide
    </Pill>
  );
}

/**
 * Resolves the printable card definition for each of the 6 Executive KPI item IDs.
 */
function buildKpiCardSpec(id, data, fmtUnitQty) {
  const analytics = data?.analytics || {};
  const summary = analytics.summary || {};
  const regFiltered = analytics.registration?.filtered || analytics.registration?.totals || {};
  const targetMT = Number(data?.targetMT) || 0;

  const procuredMT = Number(summary.procuredMT) || 0;
  const todayPackMT = Number(summary.todayPackMT) || 0;
  const activeCenters = Number(summary.activeProcuringCenters) || 0;
  const totalCenters = Number(summary.totalCenters) || 0;
  const farmersBilled = Number(summary.farmersBilled) || 0;
  const paddyReg = Number(regFiltered.paddyReg) || 0;
  const regSalePct = Number(regFiltered.salePct) || 0;
  const areaHa = Number(regFiltered.areaHa) || 0;
  const r2tMT = Number(summary.r2tMT) || 0;
  const r2tSharePct = Number(summary.r2tSharePct) || 0;
  const liftedMT = Number(summary.liftedMT) || 0;
  const overallTransportVsR2tPct = Number(summary.overallTransportVsR2tPct) || 0;
  const overallTransportVsProcPct = Number(summary.overallTransportVsProcPct) || 0;
  const tcHcMT = Number(summary.tcHcMT) || 0;
  const totalR2tMT = Number(summary.totalR2tMT) || 0;
  const procuredForAcMT = Number(summary.procuredForAcMT) || 0;
  const acVsTransportPct = Number(summary.acVsTransportPct) || 0;
  const acVsProcuredPct = Number(summary.acVsProcuredPct) || 0;
  const acceptedMT = Number(summary.acceptedMT) || 0;
  const packingPct = Number(summary.packingPct) || 0;
  const packedMT = Number(summary.packedMT) || 0;
  const bags = Number(summary.bags) || 0;
  const unpackedMT = Number(summary.unpackedMT) || 0;
  const dueBookedMT = Number(summary.dueBookedMT) || 0;
  const dueConversionPct = Number(summary.dueConversionPct) || 0;
  const dueSlots = Number(summary.dueSlots) || 0;
  const totalSlots = Number(summary.totalSlots) || 0;
  const hasCenterTypeData = Boolean(summary.hasCenterTypeData);

  switch (id) {
    case 'kpi_procured':
      return {
        accent: 'emerald',
        Icon: ShoppingCart,
        titleHi: 'कुल उपार्जन व आज की गति',
        titleEn: "Procured & Today's Pack",
        value: fmtUnitQty(procuredMT),
        badge: todayPackMT > 0 ? `+${fmtUnitQty(todayPackMT, 1)} today` : null,
        badgeTone: 'emerald',
        sub1: `${activeCenters}/${totalCenters} active (${
          totalCenters > 0 ? ((activeCenters / totalCenters) * 100).toFixed(0) : 0
        }%) • ${farmersBilled.toLocaleString('en-IN')} farmers${
          targetMT > 0 ? ` • ${((procuredMT / targetMT) * 100).toFixed(1)}% target` : ''
        }`,
        sub2: `Reg: ${paddyReg.toLocaleString('en-IN')} paddy (${regSalePct.toFixed(1)}% sold) • ${areaHa.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Ha`,
      };
    case 'kpi_pending_r2t':
      return {
        accent: 'amber',
        Icon: Truck,
        titleHi: 'परिवहन हेतु लंबित स्टॉक',
        titleEn: 'Pending for Transportation',
        value: fmtUnitQty(r2tMT),
        badge: r2tMT >= 200 ? 'CRITICAL' : r2tMT > 0 ? 'WARNING' : null,
        badgeTone: r2tMT >= 200 ? 'red' : 'amber',
        sub1: `${r2tSharePct.toFixed(1)}% of packed awaiting lift`,
        sub2: `Cleared/Lifted: ${fmtUnitQty(liftedMT, 2)} (${overallTransportVsR2tPct.toFixed(1)}% of R2T)`,
      };
    case 'kpi_transport_pct':
      return {
        accent: 'teal',
        Icon: Truck,
        titleHi: 'समग्र परिवहन % (समिति + गोदाम)',
        titleEn: 'Overall Transport % vs R2T & Proc.',
        value: hasCenterTypeData ? `${overallTransportVsR2tPct.toFixed(1)}%` : '—',
        badge: hasCenterTypeData ? `vs Proc: ${overallTransportVsProcPct.toFixed(1)}%` : null,
        badgeTone: overallTransportVsR2tPct >= 80 ? 'emerald' : 'teal',
        sub1: `TC/HC: ${fmtUnitQty(tcHcMT, 2)}`,
        sub2: `vs R2T: ${fmtUnitQty(totalR2tMT, 1)} • Proc: ${fmtUnitQty(procuredForAcMT, 1)}`,
      };
    case 'kpi_ac_note':
      return {
        accent: 'navy',
        Icon: FileCheck,
        titleHi: 'स्वीकृति पत्रक (AC Note %)',
        titleEn: 'AC Note vs Transport & Proc.',
        value: hasCenterTypeData ? `${acVsTransportPct.toFixed(1)}%` : '—',
        badge: hasCenterTypeData ? `vs Proc: ${acVsProcuredPct.toFixed(1)}%` : null,
        badgeTone: acVsTransportPct >= 90 ? 'emerald' : 'indigo',
        sub1: `AC Note: ${fmtUnitQty(acceptedMT, 2)}`,
        sub2: `TC/HC: ${fmtUnitQty(tcHcMT, 1)} • Proc: ${fmtUnitQty(procuredForAcMT, 1)}`,
      };
    case 'kpi_packing':
      return {
        accent: 'indigo',
        Icon: Package,
        titleHi: 'पैकिंग क्षमता व अवशेष स्टॉक',
        titleEn: 'Packing & Unpacked Stock',
        value: procuredMT > 0 ? `${packingPct.toFixed(1)}%` : '—',
        badge: unpackedMT >= 25 ? 'WARNING' : null,
        badgeTone: 'amber',
        sub1: `Packed: ${fmtUnitQty(packedMT, 1)} (${bags.toLocaleString('en-IN')} bags)`,
        sub2: `Unpacked waiting: ${fmtUnitQty(unpackedMT, 2)} (${
          procuredMT > 0 ? (100 - packingPct).toFixed(1) : '0.0'
        }%)`,
      };
    case 'kpi_due_slot': {
      const pk = data?.paymentKpi || {};
      const hasPay = Boolean(pk.hasData);
      const acNoteCr = (acceptedMT * 24410) / 1e7;
      return {
        accent: 'emerald',
        Icon: Target,
        titleHi: 'भुगतान स्थिति (करोड़ में)',
        titleEn: 'Payment Status (Paid vs Payable)',
        value: hasPay ? `₹${(Number(pk.paidCr) || 0).toFixed(2)} Cr` : '—',
        badge: hasPay ? `${(Number(pk.paidPct) || 0).toFixed(1)}% paid` : null,
        badgeTone: hasPay && (Number(pk.paidPct) || 0) >= 50 ? 'emerald' : 'amber',
        sub1: hasPay
          ? `देय: ₹${(Number(pk.payableCr) || 0).toFixed(2)} Cr • AC Note: ₹${acNoteCr.toFixed(2)} Cr`
          : 'Daily Purchase (धान सादा) pending sync',
        sub2: hasPay
          ? `शुद्ध देय: ₹${(Number(pk.netPayableCr) || 0).toFixed(2)} Cr • शेष: ₹${(Number(pk.pendingCr) || 0).toFixed(2)} Cr`
          : `Due Conv.: ${dueBookedMT > 0 ? `${dueConversionPct.toFixed(1)}%` : '—'} (${dueSlots}/${totalSlots} slots)`,
      };
    }
    default:
      return null;
  }
}

/**
 * Packs all selected Executive KPI cards onto shared high-contrast horizontal rows.
 * Renders 2–3 columns in portrait and 3–6 columns in landscape based on count & density.
 */
export function SmartPrintKpiGrid({ items = [], data = {}, settings = {}, formatUnitQty }) {
  const kpiItems = Array.isArray(items) ? items : [];
  if (kpiItems.length === 0) return null;

  const dt = getDensityTokens(settings);
  const orientation = settings?.orientation === 'portrait' ? 'portrait' : 'landscape';
  const colsCls = getKpiGridColsClass(kpiItems.length, orientation, dt.isCompact);
  const fmtUnitQty = (mt, decimals = 2) => safeFmtUnitQty(formatUnitQty, mt, decimals);

  return (
    <div className={`smart-print-avoid-break grid ${colsCls} items-stretch ${dt.isCompact ? 'gap-2' : 'gap-3'}`}>
      {kpiItems.map((item) => {
        const spec = buildKpiCardSpec(item.id, data, fmtUnitQty);
        if (!spec) return null;
        const { Icon } = spec;
        const accentCls = KPI_ACCENT_STYLES[spec.accent] || KPI_ACCENT_STYLES.navy;
        return (
          <div
            key={item.id}
            className={`smart-print-avoid-break h-full rounded-lg border border-slate-400 border-t-[3px] ${accentCls} ${dt.kpiPad} flex flex-col justify-between min-w-0`}
          >
            <div>
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <div
                    className={`${
                      dt.isCompact ? 'text-[10.5px]' : 'text-[10.5px]'
                    } font-bold text-slate-900 font-family-devanagari leading-snug break-words`}
                  >
                    {spec.titleHi}
                  </div>
                  <div
                    className={`${
                      dt.isCompact ? 'text-[10px]' : 'text-[10.5px]'
                    } font-semibold text-slate-700 leading-snug break-words`}
                  >
                    {spec.titleEn}
                  </div>
                </div>
                <Icon className="w-3.5 h-3.5 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
              </div>

              <div className="flex flex-wrap items-baseline gap-1.5 mt-2">
                <span className={`${dt.kpiVal} font-extrabold text-black tabular-nums leading-tight`}>
                  {spec.value}
                </span>
                {spec.badge && (
                  <Pill tone={spec.badgeTone} compact>
                    {spec.badge}
                  </Pill>
                )}
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-slate-300/90 space-y-0.5">
              <div
                className={`${
                  dt.isCompact ? 'text-[10px]' : 'text-[10.5px]'
                } font-semibold text-slate-900 leading-snug break-words tabular-nums`}
              >
                {spec.sub1}
              </div>
              <div
                className={`${
                  dt.isCompact ? 'text-[10.5px]' : 'text-[10px]'
                } text-slate-700 leading-snug break-words tabular-nums`}
              >
                {spec.sub2}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Renders the 7-stage Procurement Funnel cleanly for print/PDF with no interactive toolbars.
 */
function renderFunnel(data, settings, dt, fmtUnitQty) {
  const analytics = data?.analytics || {};
  const rawScope = settings?.funnelScope;
  const viewMode =
    rawScope === 'society' || rawScope === 'godown' || rawScope === 'split' ? rawScope : 'all';

  const activeFunnel = buildProcurementFunnel(analytics, viewMode === 'split' ? 'all' : viewMode);
  const societyFunnel = viewMode === 'split' ? buildProcurementFunnel(analytics, 'society') : null;
  const godownFunnel = viewMode === 'split' ? buildProcurementFunnel(analytics, 'godown') : null;

  const scopeLabelMap = {
    all: 'All District',
    society: 'Society Level',
    godown: 'Godown Level',
    split: 'Society vs Godown Split',
  };

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="एंड-टू-एंड उपार्जन फ़नल"
      titleEn="Procurement Funnel"
      subtitle="Registered Farmers → Slot Booked → Sold → Procured → Packed / R2T → Lifted → AC Accepted"
      rightBadges={
        <>
          <Pill tone="indigo" compact={dt.isCompact}>
            <Layers className="w-2.5 h-2.5" aria-hidden="true" />
            {scopeLabelMap[viewMode]}
          </Pill>
          <Pill tone="slate" compact={dt.isCompact}>
            {activeFunnel.centersCount} Centers
          </Pill>
        </>
      }
    >
      {viewMode === 'split' ? (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th className={`${dt.thCls} text-left`}>Stage</th>
              <th className={`${dt.thCls} text-left`}>
                समिति स्तर / Society ({societyFunnel.centersCount})
              </th>
              <th className={`${dt.thCls} text-left`}>
                गोदाम स्तर / Godown ({godownFunnel.centersCount})
              </th>
              <th className={`${dt.thCls} text-left bg-indigo-50`}>
                कुल योग / Grand Total ({activeFunnel.centersCount})
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {societyFunnel.stages.map((socStage, idx) => {
              const gdwStage = godownFunnel.stages[idx];
              const totStage = activeFunnel.stages[idx];
              const tone = FUNNEL_TONE_STYLES[socStage.tone] || FUNNEL_TONE_STYLES.slate;
              return (
                <tr key={socStage.id}>
                  <td className={dt.tdCls}>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-4 h-4 rounded border text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${tone.badge}`}
                      >
                        {socStage.step}
                      </span>
                      <div>
                        <div className="font-bold text-black font-family-devanagari">
                          {socStage.labelHi}
                        </div>
                        <div className="text-[10px] text-slate-700">{socStage.labelEn}</div>
                      </div>
                    </div>
                  </td>
                  <td className={dt.tdCls}>
                    <div className="font-bold text-black">
                      {formatStagePrimaryValue(socStage, fmtUnitQty)}
                    </div>
                    <div className="text-[10px] text-emerald-800 font-semibold mt-0.5">
                      {socStage.isDistrictPool
                        ? 'District Pool'
                        : socStage.stepPct !== null
                          ? `${socStage.stepPct.toFixed(1)}% ${socStage.stepPctLabel}`
                          : '—'}
                      {!socStage.isDistrictPool && socStage.gapMT > 0
                        ? ` • ${socStage.gapLabel}: ${fmtUnitQty(socStage.gapMT, 1)}`
                        : ''}
                    </div>
                  </td>
                  <td className={dt.tdCls}>
                    <div className="font-bold text-black">
                      {formatStagePrimaryValue(gdwStage, fmtUnitQty)}
                    </div>
                    <div className="text-[10px] text-sky-900 font-semibold mt-0.5">
                      {gdwStage.isDistrictPool
                        ? 'District Pool'
                        : gdwStage.stepPct !== null
                          ? `${gdwStage.stepPct.toFixed(1)}% ${gdwStage.stepPctLabel}`
                          : '—'}
                      {!gdwStage.isDistrictPool && gdwStage.gapMT > 0
                        ? ` • ${gdwStage.gapLabel}: ${fmtUnitQty(gdwStage.gapMT, 1)}`
                        : ''}
                    </div>
                  </td>
                  <td className={`${dt.tdCls} bg-indigo-50/40`}>
                    <div className="font-extrabold text-black">
                      {formatStagePrimaryValue(totStage, fmtUnitQty)}
                    </div>
                    <div className="text-[10px] text-indigo-900 font-semibold mt-0.5">
                      {totStage.stepPct !== null
                        ? `${totStage.stepPct.toFixed(1)}% ${totStage.stepPctLabel}`
                        : totStage.subLabel || 'District Baseline'}
                      {totStage.gapMT > 0
                        ? ` • ${totStage.gapLabel}: ${fmtUnitQty(totStage.gapMT, 1)}`
                        : ''}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr className={`border-b-2 border-slate-400 ${dt.isCompact ? 'text-[10px]' : 'text-[11px]'} font-bold text-slate-900 uppercase tracking-wide`}>
              <th className="py-1.5 pr-2 text-left">Stage</th>
              <th className="py-1.5 px-2 text-right">Value</th>
              <th className="py-1.5 px-2 text-center">Conversion %</th>
              <th className="py-1.5 pl-2 text-right">Pending / Gap</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-300">
            {activeFunnel.stages.map((stage) => {
              const tone = FUNNEL_TONE_STYLES[stage.tone] || FUNNEL_TONE_STYLES.slate;
              return (
                <tr key={stage.id} className="break-inside-avoid">
                  <td className={`${dt.isCompact ? 'py-1 pr-2' : 'py-1.5 pr-2'}`}>
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-5 h-5 rounded border text-[10px] font-extrabold inline-flex items-center justify-center shrink-0 ${tone.badge}`}
                      >
                        {stage.step}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`${
                              dt.isCompact ? 'text-[11.5px]' : 'text-[12.5px]'
                            } font-bold text-black font-family-devanagari leading-tight`}
                          >
                            {stage.labelHi}
                          </span>
                          {stage.isDistrictPool && (
                            <span className="px-1.5 rounded bg-slate-200 text-slate-900 text-[10.5px] font-semibold">
                              District Pool
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-700 leading-tight">
                          {stage.subLabel || stage.labelEn}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className={`${dt.isCompact ? 'py-1 px-2 text-[11.5px]' : 'py-1.5 px-2 text-[12.5px]'} text-right font-extrabold text-black tabular-nums whitespace-nowrap`}>
                    {formatStagePrimaryValue(stage, fmtUnitQty)}
                  </td>

                  <td className={`${dt.isCompact ? 'py-1 px-2' : 'py-1.5 px-2'} text-center tabular-nums whitespace-nowrap`}>
                    {stage.stepPct !== null ? (
                      <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold ${tone.pill}`}>
                        {stage.stepPct.toFixed(1)}% {stage.stepPctLabel}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-600 font-medium">Baseline</span>
                    )}
                  </td>

                  <td className={`${dt.isCompact ? 'py-1 pl-2' : 'py-1.5 pl-2'} text-right tabular-nums whitespace-nowrap`}>
                    {stage.gapMT > 0 ? (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-400 text-[10px] font-semibold">
                        <ArrowDownRight className="w-3 h-3" aria-hidden="true" />
                        {stage.gapLabel}: {fmtUnitQty(stage.gapMT, 1)}
                      </span>
                    ) : stage.gapMT === null && stage.gapCount > 0 && stage.gapLabel ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-900 border border-slate-300 text-[10px] font-semibold">
                        {stage.gapLabel}: {stage.gapCount.toLocaleString('en-IN')}
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* Grand Total Summary Strip */}
      <div className="smart-print-avoid-break break-inside-avoid mt-1.5 pt-1.5 border-t border-slate-400 tabular-nums">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div
            className={`${dt.isCompact ? 'text-[10.5px]' : 'text-[11.5px]'} font-extrabold text-black font-family-devanagari shrink-0`}
          >
            कुल योग / Grand Total ({activeFunnel.centersCount} Centers)
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Pill tone="blue" compact={dt.isCompact}>
              Booked: {fmtUnitQty(activeFunnel.summaryMetrics.bookedMT, 1)}
              {activeFunnel.summaryMetrics.paddyReg > 0
                ? ` (${((activeFunnel.summaryMetrics.totalSlots * 100) / activeFunnel.summaryMetrics.paddyReg).toFixed(1)}% Reg)`
                : ''}
            </Pill>
            <Pill tone="emerald" compact={dt.isCompact}>
              Procured: {fmtUnitQty(activeFunnel.summaryMetrics.procuredMT, 1)}
              {activeFunnel.summaryMetrics.bookedMT > 0
                ? ` (${((activeFunnel.summaryMetrics.procuredMT * 100) / activeFunnel.summaryMetrics.bookedMT).toFixed(1)}% Booked)`
                : ''}
            </Pill>
            <Pill tone="teal" compact={dt.isCompact}>
              R2T: {fmtUnitQty(activeFunnel.summaryMetrics.packedR2tMT, 1)}
              {activeFunnel.summaryMetrics.procuredMT > 0
                ? ` (${((activeFunnel.summaryMetrics.packedR2tMT * 100) / activeFunnel.summaryMetrics.procuredMT).toFixed(1)}% Proc.)`
                : ''}
            </Pill>
            <Pill tone="cyan" compact={dt.isCompact}>
              Lifted: {fmtUnitQty(activeFunnel.summaryMetrics.tcHcMT, 1)}
              {activeFunnel.summaryMetrics.packedR2tMT > 0
                ? ` (${((activeFunnel.summaryMetrics.tcHcMT * 100) / activeFunnel.summaryMetrics.packedR2tMT).toFixed(1)}% R2T)`
                : ''}
            </Pill>
            <Pill tone="violet" compact={dt.isCompact}>
              AC Accepted: {fmtUnitQty(activeFunnel.summaryMetrics.acceptedMT, 1)}
              {activeFunnel.summaryMetrics.tcHcMT > 0
                ? ` (${((activeFunnel.summaryMetrics.acceptedMT * 100) / activeFunnel.summaryMetrics.tcHcMT).toFixed(1)}% Lifted)`
                : ''}
            </Pill>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

function renderCategoryBenchmark(data, settings, dt, fmtUnitQty) {
  const categories = Array.isArray(data?.analytics?.categoryBreakdown)
    ? data.analytics.categoryBreakdown
    : [];
  const isPortrait = settings?.orientation === 'portrait';

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="समिति बनाम गोदाम तुलनात्मक प्रदर्शन"
      titleEn="Society vs Godown Benchmarking"
    >
      {categories.length === 0 ? (
        <p className={`${dt.subText} text-slate-700`}>No category breakdown data available.</p>
      ) : (
        <div className={`grid ${isPortrait ? 'grid-cols-1 gap-2' : 'grid-cols-2 gap-3'}`}>
          {categories.map((cb) => (
            <div
              key={cb.category}
              className={`rounded-lg border border-slate-400 bg-white ${dt.cardPad}`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Warehouse className="w-3.5 h-3.5 text-slate-800 shrink-0" aria-hidden="true" />
                  <span
                    className={`${
                      dt.isCompact ? 'text-[10.5px]' : 'text-xs'
                    } font-bold text-black font-family-devanagari`}
                  >
                    {cb.labelHindi}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Pill tone="emerald" compact>
                    {Number(cb.farmersBilled || 0).toLocaleString('en-IN')} किसान
                  </Pill>
                  <Pill tone="slate" compact>
                    {cb.active ?? 0}/{cb.centers ?? 0} Active
                  </Pill>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5 text-center tabular-nums">
                <div className="rounded border border-slate-300 bg-slate-50 p-1.5">
                  <div className="text-[10px] font-bold text-slate-700">Procured</div>
                  <div className="text-[10px] font-extrabold text-emerald-900 mt-0.5">
                    {fmtUnitQty(cb.procuredMT || 0, 1)}
                  </div>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-1.5">
                  <div className="text-[10px] font-bold text-slate-700">Due Conv.</div>
                  <div className="text-[10px] font-extrabold text-blue-900 mt-0.5">
                    {Number(cb.convPct || 0).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-1.5">
                  <div className="text-[10px] font-bold text-slate-700">Unpacked</div>
                  <div className="text-[10px] font-extrabold text-amber-900 mt-0.5">
                    {fmtUnitQty(cb.unpackedMT || 0, 1)}
                  </div>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-1.5">
                  <div className="text-[10px] font-bold text-slate-700 font-family-devanagari">
                    परिवहन लंबित
                  </div>
                  <div className="text-[10px] font-extrabold text-amber-900 mt-0.5">
                    {fmtUnitQty(cb.r2tMT || 0, 1)}
                  </div>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-1.5">
                  <div className="text-[10px] font-bold text-blue-900 font-family-devanagari">
                    स्वीकृति पत्रक
                  </div>
                  <div className="text-[10px] font-extrabold text-black mt-0.5">
                    {cb.hasAcData ? fmtUnitQty(cb.acceptedMT || 0, 1) : '—'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 mt-2 text-center tabular-nums">
                <div className="rounded border border-indigo-300 bg-indigo-50/50 p-1.5">
                  <div className="text-[10px] font-bold text-indigo-900">
                    Transport % (vs R2T)
                  </div>
                  <div className="text-xs font-extrabold text-black mt-0.5">
                    {cb.hasCenterTypeData
                      ? `${Number(cb.transportVsR2tPct || 0).toFixed(1)}%`
                      : '—'}
                  </div>
                  {cb.hasCenterTypeData && (
                    <div className="text-[10px] text-slate-700">
                      {fmtUnitQty(cb.tcHcMT || 0, 1)} / {fmtUnitQty(cb.totalR2tMT || 0, 1)}
                    </div>
                  )}
                </div>
                <div className="rounded border border-teal-300 bg-teal-50/50 p-1.5">
                  <div className="text-[10px] font-bold text-teal-900">
                    Transport % (vs Procured)
                  </div>
                  <div className="text-xs font-extrabold text-black mt-0.5">
                    {cb.hasCenterTypeData
                      ? `${Number(cb.transportVsProcPct || 0).toFixed(1)}%`
                      : '—'}
                  </div>
                  {cb.hasCenterTypeData && (
                    <div className="text-[10px] text-slate-700">
                      {fmtUnitQty(cb.tcHcMT || 0, 1)} /{' '}
                      {fmtUnitQty(cb.procuredForTransportMT || 0, 1)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function renderGunnySummary(data, dt) {
  const gunnyRows = Array.isArray(data?.gunnyAnalytics?.rows) ? data.gunnyAnalytics.rows : [];
  const totals = data?.gunnyAnalytics?.totals || {};

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="वारदाना / बारदाना स्टॉक स्थिति (गठान • 1 गठान = 500 नग)"
      titleEn="Gunny Bag Inventory Summary"
      rightBadges={
        gunnyRows.length > 0 ? (
          <>
            <Pill tone="emerald" compact={dt.isCompact}>
              शेष: {Math.round(totals.balanceBales || 0).toLocaleString('en-IN')} गठान
              {totals.daysRemaining !== null && totals.daysRemaining !== undefined
                ? ` (${Number(totals.daysRemaining).toFixed(1)}d)`
                : ''}
            </Pill>
            {((totals.criticalCount || 0) > 0 || (totals.warningCount || 0) > 0) && (
              <Pill tone="rose" compact={dt.isCompact}>
                {totals.criticalCount || 0} Critical • {totals.warningCount || 0} Warning
              </Pill>
            )}
          </>
        ) : null
      }
    >
      {gunnyRows.length === 0 ? (
        <p className={`${dt.subText} text-slate-700`}>No gunny / bardana stock records loaded.</p>
      ) : (
        <div className="grid grid-cols-4 gap-2 tabular-nums">
          <div className="rounded border border-slate-300 bg-slate-50 p-2">
            <div className="text-[10px] font-bold text-slate-700 uppercase">प्रदाय / Received</div>
            <div className="text-xs font-extrabold text-black mt-0.5">
              {Math.round(totals.receivedBales || 0).toLocaleString('en-IN')} गठान
            </div>
          </div>
          <div className="rounded border border-slate-300 bg-slate-50 p-2">
            <div className="text-[10px] font-bold text-slate-700 uppercase">उपयोग / Consumed</div>
            <div className="text-xs font-extrabold text-black mt-0.5">
              {Math.round(totals.consumedBales || 0).toLocaleString('en-IN')} गठान
            </div>
          </div>
          <div className="rounded border border-emerald-400 bg-emerald-50/40 p-2">
            <div className="text-[10px] font-bold text-emerald-900 uppercase">शेष / Balance</div>
            <div className="text-xs font-extrabold text-black mt-0.5">
              {Math.round(totals.balanceBales || 0).toLocaleString('en-IN')} गठान
            </div>
          </div>
          <div className="rounded border border-slate-300 bg-slate-50 p-2">
            <div className="text-[10px] font-bold text-slate-700 uppercase">Days / Alerts</div>
            <div className="text-xs font-extrabold text-black mt-0.5">
              {totals.daysRemaining !== null && totals.daysRemaining !== undefined
                ? `${Number(totals.daysRemaining).toFixed(1)}d`
                : '—'}{' '}
              <span className="text-[10px] font-bold text-rose-800">
                ({totals.criticalCount || 0}C / {totals.warningCount || 0}W)
              </span>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function renderSeasonTarget(data, dt, fmtMT) {
  const seasonProgress = data?.seasonProgress || null;
  const pace = data?.pace || null;
  const safeDistrictProcMT = Number(data?.districtProcMT) || 0;
  const rawTarget = parseNumber(data?.targetMT);
  const effectiveTargetMT = rawTarget && rawTarget > 0 ? rawTarget : 0;

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="सीजन प्रगति व लक्ष्य गति"
      titleEn="Season Target & Pace"
      rightBadges={
        effectiveTargetMT > 0 ? (
          <Pill tone="slate" compact={dt.isCompact}>
            <Zap className="w-2.5 h-2.5" aria-hidden="true" />
            Target: {fmtMT(effectiveTargetMT, 0)}
          </Pill>
        ) : null
      }
    >
      {seasonProgress ? (
        <div className="space-y-2">
          <ProgressBar
            value={safeDistrictProcMT}
            max={effectiveTargetMT || safeDistrictProcMT || 1}
            labelHindi="खरीदी बनाम लक्ष्य"
            label={
              effectiveTargetMT
                ? `${fmtMT(safeDistrictProcMT)} of ${fmtMT(effectiveTargetMT)}`
                : 'Target not configured'
            }
            color={pace?.onTrack ? 'green' : 'orange'}
            animate={false}
          />

          <div className="flex flex-wrap items-center gap-4 text-[10px] text-slate-900 tabular-nums">
            <div className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 text-slate-700" aria-hidden="true" />
              <span className="font-family-devanagari">बीते दिन:</span>
              <strong className="text-black">{seasonProgress.elapsed}</strong>
            </div>
            <div className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-700" aria-hidden="true" />
              <span className="font-family-devanagari">शेष दिन:</span>
              <strong className="text-black">{seasonProgress.remaining}</strong>
            </div>
            {pace && !pace.edgeCase && Number.isFinite(pace.currentPace) && (
              <div>
                Current Pace: <strong className="text-black">{pace.currentPace.toFixed(1)} MT/day</strong>
                {!pace.noTarget && Number.isFinite(pace.requiredPace) && (
                  <span className="ml-2 text-slate-700">
                    (Required:{' '}
                    <strong className="text-black">{pace.requiredPace.toFixed(1)} MT/day</strong>)
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className={`${dt.subText} text-slate-700`}>
          Configure season start and end dates to track procurement pace.
        </p>
      )}
    </SectionCard>
  );
}

function renderCriticalAlerts(data, dt) {
  const alerts = Array.isArray(data?.criticalAlerts) ? data.criticalAlerts : [];

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="महत्वपूर्ण अलर्ट व अवरोध"
      titleEn="Critical Alerts & Bottlenecks"
      rightBadges={
        <Pill tone={alerts.length > 0 ? 'rose' : 'emerald'} compact={dt.isCompact}>
          {alerts.length} Alert{alerts.length === 1 ? '' : 's'}
        </Pill>
      }
    >
      {alerts.length === 0 ? (
        <p className={`${dt.subText} text-emerald-900 font-semibold`}>
          No active critical alerts or bottleneck escalations.
        </p>
      ) : (
        <div className="space-y-1.5">
          {alerts.map((alert, idx) => {
            const isCrit = alert.level === 'critical';
            return (
              <div
                key={`${alert.level}-${idx}`}
                className={`rounded border border-l-4 px-2.5 py-1.5 ${
                  isCrit
                    ? 'border-red-400 border-l-red-600 bg-red-50/60'
                    : 'border-amber-400 border-l-amber-600 bg-amber-50/60'
                }`}
              >
                <div className="flex items-start gap-1.5">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                      isCrit ? 'text-red-700' : 'text-amber-800'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    {alert.messageHindi && (
                      <div className="text-[10px] font-bold text-black font-family-devanagari leading-relaxed break-words">
                        {alert.messageHindi}
                      </div>
                    )}
                    {alert.message && (
                      <div className="text-[10.5px] text-slate-900 leading-relaxed break-words mt-0.5">
                        {alert.message}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

function renderQueueZeroProc(data, dt, fmtUnitQty) {
  const rows = Array.isArray(data?.analytics?.exceptions?.zeroProcCenters)
    ? data.analytics.exceptions.zeroProcCenters
    : [];

  return (
    <SectionCard
      dt={dt}
      titleHi="शून्य खरीदी (स्लॉट देय हैं)"
      titleEn="Zero Procurement Centers Queue"
      subtitle="All centers with due slots <= today and 0 MT procured (complete un-truncated list)"
      rightBadges={
        <Pill tone={rows.length > 0 ? 'red' : 'emerald'} compact={dt.isCompact}>
          {rows.length} Center{rows.length === 1 ? '' : 's'}
        </Pill>
      }
    >
      {rows.length === 0 ? (
        <p className={`${dt.subText} text-emerald-900 font-semibold`}>
          All centers with due slots have recorded procurement.
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center w-8`}>क्र.</th>
              <th className={`${dt.thCls} text-left`}>PC ID</th>
              <th className={`${dt.thCls} text-left`}>Center</th>
              <th className={`${dt.thCls} text-left`}>Tehsil</th>
              <th className={`${dt.thCls} text-left`}>Type</th>
              <th className={`${dt.thCls} text-right`}>Due Slots</th>
              <th className={`${dt.thCls} text-right`}>Due Booked</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((c, idx) => (
              <tr key={c.pcId || idx} className="bg-red-50/30">
                <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
                <td className={`${dt.tdCls} font-mono font-bold`}>{c.pcId}</td>
                <td className={`${dt.tdCls} font-family-devanagari font-semibold`}>
                  {c.shortName || c.name}
                </td>
                <td className={dt.tdCls}>{c.tehsil || '—'}</td>
                <td className={`${dt.tdCls} capitalize`}>{c.category || '—'}</td>
                <td className={`${dt.tdCls} text-right font-bold`}>{c.dueSlots ?? 0}</td>
                <td className={`${dt.tdCls} text-right font-extrabold text-red-900`}>
                  {fmtUnitQty(c.dueBookedMT || 0, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

function renderQueueR2t(data, dt, fmtUnitQty) {
  const r2tRows = Array.isArray(data?.analytics?.exceptions?.r2tBacklogCenters)
    ? data.analytics.exceptions.r2tBacklogCenters
    : [];
  const unpackedRows = Array.isArray(data?.analytics?.exceptions?.unpackedCenters)
    ? data.analytics.exceptions.unpackedCenters
    : [];

  // Merge both queues by pcId into one unified table (zero repeated centers)
  const mergedMap = new Map();
  for (const c of [...r2tRows, ...unpackedRows]) {
    if (!c?.pcId) continue;
    const prev = mergedMap.get(c.pcId) || {};
    mergedMap.set(c.pcId, { ...prev, ...c });
  }
  const rows = Array.from(mergedMap.values())
    .map((c) => {
      const r2tMT = Number(c?.r2tMT) || 0;
      const unpackedMT = Number(c?.unpackedMT) || 0;
      return { ...c, r2tMT, unpackedMT, totalPendingMT: r2tMT + unpackedMT };
    })
    .sort((a, b) => b.totalPendingMT - a.totalPendingMT);

  const totalPackedMT = rows.reduce((sum, c) => sum + (Number(c?.packedMT) || 0), 0);
  const totalUnpackedMT = rows.reduce((sum, c) => sum + c.unpackedMT, 0);
  const totalR2tMT = rows.reduce((sum, c) => sum + c.r2tMT, 0);
  const totalPendingMT = totalUnpackedMT + totalR2tMT;

  return (
    <SectionCard
      dt={dt}
      titleHi="परिवहन एवं अन-पैक्ड लंबित स्टॉक"
      titleEn="R2T Backlog & Unpacked Stock Queue"
      subtitle="Unified queue combining packed stock awaiting transport (R2T) and procured paddy pending packing"
      rightBadges={
        <>
          <Pill tone={rows.length > 0 ? 'amber' : 'emerald'} compact={dt.isCompact}>
            {rows.length} Center{rows.length === 1 ? '' : 's'}
          </Pill>
          <Pill tone="amber" compact={dt.isCompact}>
            R2T: {fmtUnitQty(totalR2tMT, 1)}
          </Pill>
          <Pill tone="slate" compact={dt.isCompact}>
            Unpacked: {fmtUnitQty(totalUnpackedMT, 1)}
          </Pill>
        </>
      }
    >
      {rows.length === 0 ? (
        <p className={`${dt.subText} text-emerald-900 font-semibold`}>
          No stock pending for packing or transportation.
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center w-8`}>क्र.</th>
              <th className={`${dt.thCls} text-left`}>PC ID</th>
              <th className={`${dt.thCls} text-left`}>Center</th>
              <th className={`${dt.thCls} text-left`}>Type</th>
              <th className={`${dt.thCls} text-left`}>Tehsil</th>
              <th className={`${dt.thCls} text-right`}>Packed</th>
              <th className={`${dt.thCls} text-right`}>Unpacked</th>
              <th className={`${dt.thCls} text-right`}>Pending R2T</th>
              <th className={`${dt.thCls} text-right`}>Total Pending</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((c, idx) => (
              <tr key={c.pcId || idx} className="bg-amber-50/20">
                <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
                <td className={`${dt.tdCls} font-mono font-bold`}>{c.pcId}</td>
                <td className={`${dt.tdCls} font-family-devanagari font-semibold`}>
                  {c.shortName || c.name}
                </td>
                <td className={`${dt.tdCls} capitalize`}>{c.category || '—'}</td>
                <td className={dt.tdCls}>{c.tehsil || '—'}</td>
                <td className={`${dt.tdCls} text-right`}>{fmtUnitQty(c.packedMT || 0, 1)}</td>
                <td className={`${dt.tdCls} text-right font-semibold ${c.unpackedMT > 0 ? 'text-orange-800' : 'text-slate-400'}`}>
                  {c.unpackedMT > 0 ? fmtUnitQty(c.unpackedMT, 2) : '—'}
                </td>
                <td className={`${dt.tdCls} text-right font-semibold ${c.r2tMT > 0 ? 'text-amber-900' : 'text-slate-400'}`}>
                  {c.r2tMT > 0 ? fmtUnitQty(c.r2tMT, 2) : '—'}
                </td>
                <td className={`${dt.tdCls} text-right font-extrabold text-rose-900`}>
                  {fmtUnitQty(c.totalPendingMT, 2)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-100 font-bold text-black tabular-nums">
            <tr>
              <td colSpan={5} className={`${dt.tdCls} font-extrabold font-family-devanagari`}>
                कुल योग / Grand Total ({rows.length} Centers)
              </td>
              <td className={`${dt.tdCls} text-right`}>{fmtUnitQty(totalPackedMT, 1)}</td>
              <td className={`${dt.tdCls} text-right text-orange-900`}>{fmtUnitQty(totalUnpackedMT, 2)}</td>
              <td className={`${dt.tdCls} text-right text-amber-900`}>{fmtUnitQty(totalR2tMT, 2)}</td>
              <td className={`${dt.tdCls} text-right font-extrabold text-rose-900`}>{fmtUnitQty(totalPendingMT, 2)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </SectionCard>
  );
}

function renderQueueUnpacked(data, dt, fmtUnitQty) {
  const rows = Array.isArray(data?.analytics?.exceptions?.unpackedCenters)
    ? data.analytics.exceptions.unpackedCenters
    : [];
  const totalUnpackedMT = rows.reduce((sum, c) => sum + (Number(c?.unpackedMT) || 0), 0);

  return (
    <SectionCard
      dt={dt}
      titleHi="अन-पैक्ड / बोरों में भराई लंबित"
      titleEn="Unpacked Stock Queue"
      subtitle="All centers with procured paddy not yet packed (complete un-truncated list)"
      rightBadges={
        <>
          <Pill tone={rows.length > 0 ? 'amber' : 'emerald'} compact={dt.isCompact}>
            {rows.length} Center{rows.length === 1 ? '' : 's'}
          </Pill>
          <Pill tone="amber" compact={dt.isCompact}>
            Total: {fmtUnitQty(totalUnpackedMT, 2)}
          </Pill>
        </>
      }
    >
      {rows.length === 0 ? (
        <p className={`${dt.subText} text-emerald-900 font-semibold`}>
          100% of procured stock is packed in bags.
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center w-8`}>क्र.</th>
              <th className={`${dt.thCls} text-left`}>PC ID</th>
              <th className={`${dt.thCls} text-left`}>Center</th>
              <th className={`${dt.thCls} text-left`}>Tehsil</th>
              <th className={`${dt.thCls} text-right`}>Packed</th>
              <th className={`${dt.thCls} text-right`}>Unpacked</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((c, idx) => (
              <tr key={c.pcId || idx} className="bg-amber-50/20">
                <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
                <td className={`${dt.tdCls} font-mono font-bold`}>{c.pcId}</td>
                <td className={`${dt.tdCls} font-family-devanagari font-semibold`}>
                  {c.shortName || c.name}
                </td>
                <td className={dt.tdCls}>{c.tehsil || '—'}</td>
                <td className={`${dt.tdCls} text-right`}>{fmtUnitQty(c.packedMT || 0, 1)}</td>
                <td className={`${dt.tdCls} text-right font-extrabold text-amber-900`}>
                  {fmtUnitQty(c.unpackedMT || 0, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

function renderPortalDiscrepancies(data, dt) {
  const rows = Array.isArray(data?.analytics?.portalDiscrepancies)
    ? data.analytics.portalDiscrepancies
    : [];

  return (
    <SectionCard
      dt={dt}
      titleHi="पोर्टल श्रेणी परिवर्तन विसंगतियाँ"
      titleEn="Portal Category Discrepancies"
      subtitle="Centers showing changed or split Society/Godown classification on eUparjan"
      rightBadges={
        <Pill tone={rows.length > 0 ? 'amber' : 'emerald'} compact={dt.isCompact}>
          {rows.length} Discrepanc{rows.length === 1 ? 'y' : 'ies'}
        </Pill>
      }
    >
      {rows.length === 0 ? (
        <p className={`${dt.subText} text-emerald-900 font-semibold`}>
          No portal category classification discrepancies detected.
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center w-8`}>क्र.</th>
              <th className={`${dt.thCls} text-left`}>PC ID</th>
              <th className={`${dt.thCls} text-left`}>Center Name</th>
              <th className={`${dt.thCls} text-left`}>Registry Category</th>
              <th className={`${dt.thCls} text-left`}>Portal Category</th>
              <th className={`${dt.thCls} text-center`}>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d, idx) => (
              <tr key={d.pcId || idx}>
                <td className={`${dt.tdCls} text-center tabular-nums`}>{idx + 1}</td>
                <td className={`${dt.tdCls} font-mono font-bold`}>{d.pcId}</td>
                <td className={`${dt.tdCls} font-family-devanagari font-semibold`}>
                  {d.centerName}
                </td>
                <td className={`${dt.tdCls} capitalize`}>{d.registryCategory || '—'}</td>
                <td className={`${dt.tdCls} capitalize`}>
                  {d.type === 'SPLIT_ON_PORTAL'
                    ? (d.portalTypes || []).join(' + ')
                    : d.portalCategory || '—'}
                </td>
                <td className={`${dt.tdCls} text-center`}>
                  <Pill tone="amber" compact>
                    {d.type === 'SPLIT_ON_PORTAL' ? 'Split' : 'Moved'}
                  </Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

function renderCenterMatrix(data, dt, mult, unitLabel) {
  const centers = Array.isArray(data?.sortedCenters) ? data.sortedCenters : [];
  const allCentersCount = Number(data?.analytics?.allCentersCount ?? centers.length);
  const gunnyMap = data?.gunnyAnalytics?.byCenter instanceof Map ? data.gunnyAnalytics.byCenter : null;

  return (
    <SectionCard
      dt={dt}
      titleHi="केंद्रवार प्रदर्शन एवं अवरोध मैट्रिक्स"
      titleEn="Center Performance & Bottleneck Matrix"
      rightBadges={
        <Pill tone="slate" compact={dt.isCompact}>
          Showing {centers.length} of {allCentersCount} centers
        </Pill>
      }
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${dt.thCls} text-center w-6`}>क्र.</th>
            <th className={`${dt.thCls} text-left`}>PC ID / Center</th>
            <th className={`${dt.thCls} text-left`}>Tehsil / Type</th>
            <th className={`${dt.thCls} text-right`}>Due Slots</th>
            <th className={`${dt.thCls} text-right`}>Avg / Slot</th>
            <th className={`${dt.thCls} text-right`}>Procured ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Farmers</th>
            <th className={`${dt.thCls} text-right`}>Due Conv.</th>
            <th className={`${dt.thCls} text-right`}>Packed (Bags)</th>
            <th className={`${dt.thCls} text-right`}>Unpacked</th>
            <th className={`${dt.thCls} text-right`}>Pending Transport</th>
            <th className={`${dt.thCls} text-right`}>Gunny (गठान / Days)</th>
            <th className={`${dt.thCls} text-left`}>Bottleneck / Health</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {centers.map((c, idx) => {
            const g = gunnyMap?.get(c.pcId) ?? c?.gunny ?? null;
            return (
              <tr
                key={c.pcId || idx}
                className={
                  c.healthStatus === 'critical'
                    ? 'bg-red-50/40'
                    : c.healthStatus === 'warning'
                      ? 'bg-amber-50/30'
                      : ''
                }
              >
                <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
                <td className={dt.tdCls}>
                  <div className="font-mono font-bold text-black">{c.pcId}</div>
                  <div className="font-family-devanagari text-slate-900">
                    {c.shortName || c.name}
                  </div>
                </td>
                <td className={dt.tdCls}>
                  <div className="font-semibold">{c.tehsil || '—'}</div>
                  <div className="text-[10.5px] uppercase font-bold text-slate-700">
                    {c.category || '—'}
                  </div>
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  <div className="font-semibold">{((Number(c.dueBookedMT) || 0) * mult).toFixed(1)}</div>
                  <div className="text-[10.5px] text-slate-700">{c.dueSlots ?? 0} slots</div>
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  {c.avgQtyPerSlotMT !== null && c.avgQtyPerSlotMT !== undefined ? (
                    <>
                      <div className="font-semibold text-indigo-900">
                        {(c.avgQtyPerSlotMT * mult).toFixed(2)}
                      </div>
                      <div className="text-[10.5px] text-slate-700">{c.totalSlots ?? 0} total</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={`${dt.tdCls} text-right font-bold text-emerald-900`}>
                  {((Number(c.procuredMT) || 0) * mult).toFixed(2)}
                  {(Number(c.todayPackMT) || 0) > 0 && (
                    <div className="text-[10.5px] font-normal text-emerald-800">
                      +{(c.todayPackMT * mult).toFixed(1)} today
                    </div>
                  )}
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  {(Number(c.farmersBilled) || 0) > 0 ? (
                    <>
                      <div className="font-bold">{c.farmersBilled.toLocaleString('en-IN')}</div>
                      {c.avgQtyPerFarmerMT !== null && c.avgQtyPerFarmerMT !== undefined && (
                        <div className="text-[10.5px] text-slate-700">
                          {(c.avgQtyPerFarmerMT * mult).toFixed(2)}/f
                        </div>
                      )}
                    </>
                  ) : (
                    '0'
                  )}
                </td>
                <td className={`${dt.tdCls} text-right font-semibold`}>
                  {c.dueConversionPct !== null && c.dueConversionPct !== undefined
                    ? `${c.dueConversionPct.toFixed(1)}%`
                    : '—'}
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  <div>{((Number(c.packedMT) || 0) * mult).toFixed(1)}</div>
                  <div className="text-[10.5px] text-slate-700">
                    {(Number(c.bags) || 0).toLocaleString('en-IN')}
                  </div>
                </td>
                <td
                  className={`${dt.tdCls} text-right font-bold ${
                    (Number(c.unpackedMT) || 0) > 0 ? 'text-amber-900' : 'text-slate-600'
                  }`}
                >
                  {((Number(c.unpackedMT) || 0) * mult).toFixed(2)}
                </td>
                <td
                  className={`${dt.tdCls} text-right font-bold ${
                    (Number(c.r2tMT) || 0) >= 50
                      ? 'text-red-900'
                      : (Number(c.r2tMT) || 0) > 0
                        ? 'text-amber-900'
                        : 'text-slate-600'
                  }`}
                >
                  {((Number(c.r2tMT) || 0) * mult).toFixed(2)}
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  {g ? (
                    <div>
                      <div
                        className={`font-bold ${
                          g.level === 'critical'
                            ? 'text-rose-900'
                            : g.level === 'warning'
                              ? 'text-amber-900'
                              : 'text-emerald-900'
                        }`}
                      >
                        {Math.round(Number(g.balanceBales) || 0).toLocaleString('en-IN')} ग.
                      </div>
                      <div className="text-[10.5px] text-slate-700">
                        {g.daysRemaining !== null && g.daysRemaining !== undefined
                          ? `${Number(g.daysRemaining).toFixed(1)}d`
                          : '—'}
                      </div>
                    </div>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={dt.tdCls}>
                  {Array.isArray(c.flags) && c.flags.length > 0 ? (
                    <StatusBadge
                      level={c.flags[0].level}
                      label={c.flags[0].label}
                      showEmoji={false}
                      size="xs"
                    />
                  ) : (Number(c.procuredMT) || 0) > 0 ? (
                    <StatusBadge level="ok" label="Running Smooth" showEmoji={false} size="xs" />
                  ) : (
                    <span className="text-[10px] text-slate-700">
                      Future Slots ({c.upcomingSlots ?? 0})
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
          {centers.length === 0 && (
            <tr>
              <td colSpan={13} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                No centers match the current filter criteria.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </SectionCard>
  );
}

function renderTransportBreakdown(data, dt, mult, unitLabel) {
  const summary = data?.analytics?.summary || {};
  const overallTransportVsR2tPct = Number(summary.overallTransportVsR2tPct) || 0;
  const overallTransportVsProcPct = Number(summary.overallTransportVsProcPct) || 0;
  const baseRows = Array.isArray(data?.transportRows)
    ? data.transportRows
    : Array.isArray(data?.sortedCenters)
      ? data.sortedCenters
      : [];

  const rows = baseRows
    .filter(
      (c) =>
        (Number(c?.procuredMT) || 0) > 0 ||
        (Number(c?.totalR2tMT) || 0) > 0 ||
        (Number(c?.tcHcMT) || 0) > 0
    )
    .sort((a, b) => {
      const aR2t = a.totalR2tMT || a.packedMT || 0;
      const bR2t = b.totalR2tMT || b.packedMT || 0;
      const aPct = aR2t > 0 ? ((a.tcHcMT || 0) * 100) / aR2t : 0;
      const bPct = bR2t > 0 ? ((b.tcHcMT || 0) * 100) / bR2t : 0;
      return aPct - bPct;
    });

  return (
    <SectionCard
      dt={dt}
      titleHi="समग्र परिवहन % विश्लेषण (समिति + गोदाम स्तर)"
      titleEn={`Transport % Breakdown (${unitLabel})`}
      subtitle="TC/HC Quantity compared against Total R2T & Total Procured Qty"
      rightBadges={
        <>
          <Pill tone="teal" compact={dt.isCompact}>
            Overall vs R2T: {overallTransportVsR2tPct.toFixed(1)}%
          </Pill>
          <Pill tone="indigo" compact={dt.isCompact}>
            Overall vs Proc: {overallTransportVsProcPct.toFixed(1)}%
          </Pill>
        </>
      }
    >
      <table className="w-full border-collapse table-fixed">
        <thead>
          <tr>
            <th className={`${dt.thCls} text-left w-[24%]`}>PC ID / Center</th>
            <th className={`${dt.thCls} text-left w-[13%]`}>Level / Tehsil</th>
            <th className={`${dt.thCls} text-right w-[10.5%]`}>Procured ({unitLabel})</th>
            <th className={`${dt.thCls} text-right w-[10.5%]`}>Total R2T ({unitLabel})</th>
            <th className={`${dt.thCls} text-right w-[11%]`}>TC/HC Transported ({unitLabel})</th>
            <th className={`${dt.thCls} text-right w-[10.5%]`}>Pending Transport ({unitLabel})</th>
            <th className={`${dt.thCls} text-right w-[10.25%]`}>Transport % (vs R2T)</th>
            <th className={`${dt.thCls} text-right w-[10.25%]`}>Transport % (vs Proc.)</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((c, idx) => {
            const baseR2t = c.totalR2tMT || c.packedMT || 0;
            const baseProc = c.centerTypeProcMT || c.procuredMT || 0;
            const tcHc = c.tcHcMT || 0;
            const pctR2t = baseR2t > 0 ? (tcHc * 100) / baseR2t : 0;
            const pctProc = baseProc > 0 ? (tcHc * 100) / baseProc : 0;
            return (
              <tr key={`tr-${c.pcId || idx}`}>
                <td className={dt.tdCls}>
                  <div className="font-mono font-bold text-black">{c.pcId}</div>
                  <div className="font-family-devanagari text-slate-900">
                    {c.shortName || c.name}
                  </div>
                </td>
                <td className={dt.tdCls}>
                  <div className="font-bold capitalize">{c.category || '—'}</div>
                  <div className="text-[10px] text-slate-700">{c.tehsil || '—'}</div>
                </td>
                <td className={`${dt.tdCls} text-right font-semibold`}>
                  {(baseProc * mult).toFixed(2)}
                </td>
                <td className={`${dt.tdCls} text-right`}>{(baseR2t * mult).toFixed(2)}</td>
                <td className={`${dt.tdCls} text-right font-bold text-teal-900`}>
                  {(tcHc * mult).toFixed(2)}
                </td>
                <td
                  className={`${dt.tdCls} text-right font-bold ${
                    (Number(c.r2tMT) || 0) > 0 ? 'text-amber-900' : 'text-slate-600'
                  }`}
                >
                  {((Number(c.r2tMT) || 0) * mult).toFixed(2)}
                </td>
                <td
                  className={`${dt.tdCls} text-right font-extrabold ${
                    pctR2t < 60
                      ? 'text-rose-900'
                      : pctR2t < 90
                        ? 'text-amber-900'
                        : 'text-emerald-900'
                  }`}
                >
                  {pctR2t.toFixed(1)}%
                </td>
                <td className={`${dt.tdCls} text-right font-bold text-indigo-900`}>
                  {pctProc.toFixed(1)}%
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={8} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                No transport activity recorded for the current filter criteria.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </SectionCard>
  );
}

function renderAvgSlot(data, settings, dt, fmtUnitQty, unitLabel) {
  const analytics = data?.analytics || {};
  const summary = analytics.summary || {};
  const topCenters = Array.isArray(analytics.topAvgSlotCenters) ? analytics.topAvgSlotCenters : [];
  const isPortrait = settings?.orientation === 'portrait';
  const farmersBilled = Number(summary.farmersBilled) || 0;
  const dueSlots = Number(summary.dueSlots) || 0;
  const farmerConversionPct = Number(summary.farmerConversionPct) || 0;
  const avgQtyPerSlotMT = Number(summary.avgQtyPerSlotMT) || 0;
  const avgQtyPerFarmerMT = Number(summary.avgQtyPerFarmerMT) || 0;

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="औसत मात्रा प्रति स्लॉट विश्लेषण"
      titleEn={`Avg Qty per Slot & Ticket Size (${unitLabel})`}
      rightBadges={
        <>
          <Pill tone="amber" compact={dt.isCompact}>
            किसान (Seller): {farmersBilled.toLocaleString('en-IN')} /{' '}
            {dueSlots.toLocaleString('en-IN')} due ({farmerConversionPct.toFixed(1)}%)
          </Pill>
          <Pill tone="indigo" compact={dt.isCompact}>
            Avg / Slot: {fmtUnitQty(avgQtyPerSlotMT, 2)}
          </Pill>
          <Pill tone="emerald" compact={dt.isCompact}>
            Avg / Farmer: {farmersBilled > 0 ? fmtUnitQty(avgQtyPerFarmerMT, 2) : '—'}
          </Pill>
        </>
      }
    >
      {topCenters.length === 0 ? (
        <p className={`${dt.subText} text-slate-700`}>No slot utilization data available.</p>
      ) : (
        <div className={`grid ${isPortrait ? 'grid-cols-3' : 'grid-cols-6'} gap-2 tabular-nums`}>
          {topCenters.map((c, idx) => (
            <div
              key={c.pcId || idx}
              className="rounded border border-slate-300 bg-slate-50/70 p-2 min-w-0"
            >
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-700">
                <span>{c.pcId}</span>
                <span>{c.totalSlots ?? 0} sl.</span>
              </div>
              <div className="text-[11px] font-extrabold text-black mt-0.5">
                {fmtUnitQty(c.avgQtyPerSlotMT || 0, 2)}
              </div>
              <div className="text-[10px] text-slate-800 font-family-devanagari truncate">
                {c.shortName || c.name}
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function renderChartDailyLoad(data, dt, safeChartW, fmtUnitQty, unitLabel) {
  const analytics = data?.analytics || {};
  const demandTrend = Array.isArray(analytics.dailyDemandTrend) ? analytics.dailyDemandTrend : [];
  const todayBookedMT = Number(analytics.summary?.todayBookedMT) || 0;

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="दिनांकवार स्लॉट मांग (देय बनाम आगामी)"
      titleEn={`Daily Arrival Load (${unitLabel})`}
      rightBadges={
        <Pill tone="blue" compact={dt.isCompact}>
          Today: {fmtUnitQty(todayBookedMT, 0)}
        </Pill>
      }
    >
      {demandTrend.length === 0 ? (
        <p className={`${dt.subText} text-slate-700`}>No daily arrival load trend data available.</p>
      ) : (
        <div className="flex justify-center overflow-visible">
          <BarChart
            width={safeChartW}
            height={dt.chartHeight}
            data={demandTrend}
            margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#0f172a' }} />
            <YAxis tick={{ fontSize: 10, fill: '#0f172a' }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11, color: '#0f172a' }} />
            <Bar
              dataKey="pastQty"
              stackId="a"
              name="Past Due"
              fill="#64748b"
              isAnimationActive={false}
            />
            <Bar
              dataKey="todayQty"
              stackId="a"
              name="Today Due"
              fill="#f59e0b"
              isAnimationActive={false}
            />
            <Bar
              dataKey="upcomingQty"
              stackId="a"
              name="Upcoming Slots"
              fill="#2563eb"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </div>
      )}
    </SectionCard>
  );
}

function renderChartVariance(data, dt, safeChartW, unitLabel) {
  const varianceChart = Array.isArray(data?.analytics?.centerVarianceChart)
    ? data.analytics.centerVarianceChart
    : [];

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="केंद्रवार अंतर विश्लेषण"
      titleEn={`Booked Due vs Procured vs Pending Transport (${unitLabel})`}
      rightBadges={
        <Pill tone="slate" compact={dt.isCompact}>
          Top {varianceChart.length} Centers
        </Pill>
      }
    >
      {varianceChart.length === 0 ? (
        <p className={`${dt.subText} text-slate-700`}>No variance chart data available.</p>
      ) : (
        <div className="flex justify-center overflow-visible">
          <BarChart
            width={safeChartW}
            height={dt.chartHeight}
            data={varianceChart}
            margin={{ top: 8, right: 16, left: 4, bottom: 26 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 9, fill: '#0f172a' }}
              interval={0}
              angle={-18}
              textAnchor="end"
              height={46}
            />
            <YAxis tick={{ fontSize: 10, fill: '#0f172a' }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11, color: '#0f172a' }} />
            <Bar
              dataKey="dueBooked"
              name="Slots Due"
              fill="#94a3b8"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="procured"
              name="Procured"
              fill="#059669"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="r2t"
              name="Pending for Transport"
              fill="#d97706"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </div>
      )}
    </SectionCard>
  );
}

function renderSlotRecon(data, dt, unitLabel) {
  const m = data?.slotReconMetrics || null;

  return (
    <SectionCard
      dt={dt}
      avoidBreak
      titleHi="स्लॉट समाधान सारांश"
      titleEn="Slot Reconciliation Summary"
    >
      {!m ? (
        <p className={`${dt.subText} text-slate-700`}>
          Slot reconciliation metrics require PND and Wheat/Live procurement match files.
        </p>
      ) : (
        <div className="grid grid-cols-4 gap-2.5 tabular-nums">
          <div className="rounded border border-red-400 bg-red-50/50 p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold text-red-900 uppercase">
              <TrendingDown className="w-3 h-3" aria-hidden="true" />
              Total Leakage Gap
            </div>
            <div className="text-base font-extrabold text-black mt-0.5">
              {Number(m.leakageGap || 0).toLocaleString('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
            <div className="text-[10px] font-bold text-red-900 uppercase">
              {unitLabel} · Unaccounted (A−B−C)
            </div>
          </div>

          <div className="rounded border border-amber-400 bg-amber-50/50 p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold text-amber-900 uppercase">
              <History className="w-3 h-3" aria-hidden="true" />
              Expired Pending Qty
            </div>
            <div className="text-base font-extrabold text-black mt-0.5">
              {Number(m.expiredPending || 0).toLocaleString('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
            <div className="text-[10px] font-bold text-amber-900 uppercase">
              Cutoff: {m.cutoffDateStr || '—'}
            </div>
          </div>

          <div className="rounded border border-amber-400 bg-amber-50/40 p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold text-amber-900 uppercase">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              Expired Slots
            </div>
            <div className="text-base font-extrabold text-black mt-0.5">
              {Number(m.expiredSlots || 0).toLocaleString('en-IN')}
            </div>
            <div className="text-[10px] font-bold text-amber-900 uppercase">&gt; 7 Working Days</div>
          </div>

          <div
            className={`rounded border p-2.5 ${
              (m.mismatches || 0) > 0
                ? 'border-red-400 bg-red-50/50'
                : 'border-emerald-400 bg-emerald-50/50'
            }`}
          >
            <div
              className={`flex items-center gap-1 text-[10px] font-bold uppercase ${
                (m.mismatches || 0) > 0 ? 'text-red-900' : 'text-emerald-900'
              }`}
            >
              {(m.mismatches || 0) > 0 ? (
                <AlertCircle className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Info className="w-3 h-3" aria-hidden="true" />
              )}
              Data Mismatches
            </div>
            <div className="text-base font-extrabold text-black mt-0.5">
              {Number(m.mismatches ?? 0).toLocaleString('en-IN')}
            </div>
            <div
              className={`text-[10px] font-bold uppercase ${
                (m.mismatches || 0) > 0 ? 'text-red-900' : 'text-emerald-900'
              }`}
            >
              {(m.mismatches ?? 0) === 0 ? 'All Farmers Matched' : 'PND IDs Not in Scraper'}
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function renderForecast3d(data, dt, fmtUnitQty, mult, unitLabel) {
  const forecast = data?.preArrivalForecast || {};
  const totals = forecast.totals || {};
  const rows = Array.isArray(forecast.rows) ? forecast.rows : [];
  const calRows = Array.isArray(data?.forecastCalibration?.rows) ? data.forecastCalibration.rows : [];
  const calByPc = new Map();
  for (const cr of calRows) {
    if (cr?.pcId) calByPc.set(String(cr.pcId), cr);
  }
  const hasCal = calByPc.size > 0;

  return (
    <SectionCard
      dt={dt}
      titleHi="आगामी 3 कार्यदिवस लॉजिस्टिक्स पूर्वानुमान व सत्यापन"
      titleEn={`3-Working-Day Pre-Arrival Forecast & Accuracy (${unitLabel})`}
      subtitle="Upcoming booked arrivals + pending R2T + unpacked stock vs Bardana balance (with calibration accuracy)"
      rightBadges={
        <>
          <Pill tone="blue" compact={dt.isCompact}>
            Booked (3d): {(Number(totals.nextSlots) || 0).toLocaleString('en-IN')} (
            {fmtUnitQty(totals.nextBookedMT || 0, 1)})
          </Pill>
          <Pill tone="indigo" compact={dt.isCompact}>
            Trained Est.: {fmtUnitQty(totals.trainedBookedMT || 0, 1)}
          </Pill>
          <Pill tone="amber" compact={dt.isCompact}>
            Total Load: {fmtUnitQty(totals.totalLoadMT || 0, 1)}
          </Pill>
        </>
      }
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${dt.thCls} text-center w-7`}>क्र.</th>
            <th className={`${dt.thCls} text-left`}>Center</th>
            <th className={`${dt.thCls} text-right`}>Next 3d Slots</th>
            <th className={`${dt.thCls} text-right`}>Booked ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Trained Est. ({unitLabel})</th>
            {hasCal && <th className={`${dt.thCls} text-right`}>Actual / Acc %</th>}
            <th className={`${dt.thCls} text-right`}>Pending R2T ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Unpacked ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Total Load ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Bales Req (3d)</th>
            <th className={`${dt.thCls} text-right`}>Balance Bales</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r, idx) => {
            const cal = calByPc.get(String(r.pcId));
            return (
            <tr key={r.pcId || idx}>
              <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
              <td className={dt.tdCls}>
                <div className="font-semibold text-black font-family-devanagari">
                  {r.pcId} — {r.shortName || r.name}
                </div>
                <div className="text-[10.5px] text-slate-700">
                  {r.tehsil || '—'} • {r.category || '—'}
                </div>
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {(Number(r.nextSlots) || 0).toLocaleString('en-IN')}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {((Number(r.nextBookedMT) || 0) * mult).toFixed(2)}
              </td>
              <td className={`${dt.tdCls} text-right font-semibold text-indigo-900`}>
                {((Number(r.trainedBookedMT) || 0) * mult).toFixed(2)}{' '}
                <span className="text-[10.5px] text-slate-700">
                  ({Math.round((Number(r.trainedFactor) || 0) * 100)}%)
                </span>
              </td>
              {hasCal && (
                <td className={`${dt.tdCls} text-right`}>
                  {cal ? (
                    <>
                      <span className="font-semibold text-black">
                        {((Number(cal.evalActualMT) || 0) * mult).toFixed(1)}
                      </span>{' '}
                      <span className={`text-[10px] font-bold ${
                        cal.accuracyPct >= 80 ? 'text-emerald-800' : cal.accuracyPct >= 60 ? 'text-amber-800' : 'text-rose-800'
                      }`}>
                        ({cal.accuracyPct !== null && cal.accuracyPct !== undefined ? `${cal.accuracyPct.toFixed(0)}%` : '—'})
                      </span>
                    </>
                  ) : '—'}
                </td>
              )}
              <td className={`${dt.tdCls} text-right text-amber-900`}>
                {((Number(r.r2tMT) || 0) * mult).toFixed(2)}
              </td>
              <td className={`${dt.tdCls} text-right text-amber-900`}>
                {((Number(r.unpackedMT) || 0) * mult).toFixed(2)}
              </td>
              <td className={`${dt.tdCls} text-right font-extrabold text-black`}>
                {((Number(r.totalLoadMT) || 0) * mult).toFixed(2)}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {(Number(r.requiredBalesNext) || 0).toLocaleString('en-IN')}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {r.balanceBales !== null && r.balanceBales !== undefined ? (
                  <span
                    className={
                      r.gunnyGapBales > 0 || r.gunnyStatus === 'critical'
                        ? 'text-rose-900 font-bold'
                        : 'text-emerald-900 font-semibold'
                    }
                  >
                    {Number(r.balanceBales).toLocaleString('en-IN')}
                    {r.gunnyDaysLeft !== null && r.gunnyDaysLeft !== undefined
                      ? ` (${Number(r.gunnyDaysLeft).toFixed(1)}d)`
                      : ''}
                  </span>
                ) : (
                  '—'
                )}
              </td>
            </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={hasCal ? 11 : 10} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                No upcoming 3-day arrivals or pending load for the current filter.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </SectionCard>
  );
}

function renderCenterMomentum(data, dt, fmtUnitQty, mult, unitLabel) {
  const momentum = data?.centerMomentum || {};
  const rows = Array.isArray(momentum.rows) ? momentum.rows : [];
  const deltaTotal = Number(momentum.totals?.deltaMT) || 0;
  const stalledCount = Number(momentum.stalledCount) || 0;
  const prevDate = data?.prevSnapshotDate || '';

  return (
    <SectionCard
      dt={dt}
      titleHi="केंद्रवार दैनिक गति एवं स्थिर केंद्र अलर्ट"
      titleEn="Center Momentum & Stall Alerts"
      subtitle={
        momentum.hasPreviousSnapshot
          ? `Comparing live procurement vs archived snapshot (${prevDate})`
          : 'Waiting for 2+ daily snapshots to compute day-over-day delta'
      }
      rightBadges={
        momentum.hasPreviousSnapshot ? (
          <>
            <Pill tone="emerald" compact={dt.isCompact}>
              24h Net Gain: {deltaTotal >= 0 ? '+' : ''}
              {fmtUnitQty(deltaTotal, 2)}
            </Pill>
            {stalledCount > 0 && (
              <Pill tone="rose" compact={dt.isCompact}>
                {stalledCount} Stalled Center(s)
              </Pill>
            )}
          </>
        ) : null
      }
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${dt.thCls} text-center w-7`}>क्र.</th>
            <th className={`${dt.thCls} text-left`}>Center</th>
            <th className={`${dt.thCls} text-right`}>Prev Snapshot ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Current ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Delta ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Due Slots</th>
            <th className={`${dt.thCls} text-center`}>Status</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r, idx) => (
            <tr key={r.pcId || idx} className={r.isStalled ? 'bg-rose-50/40' : ''}>
              <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
              <td className={dt.tdCls}>
                <div className="font-semibold text-black font-family-devanagari">
                  {r.pcId} — {r.shortName || r.name}
                </div>
                <div className="text-[10.5px] text-slate-700">
                  {r.tehsil || '—'} • {r.category || '—'}
                </div>
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {r.prevMT !== null && r.prevMT !== undefined
                  ? (r.prevMT * mult).toFixed(2)
                  : '—'}
              </td>
              <td className={`${dt.tdCls} text-right font-semibold text-black`}>
                {((Number(r.procuredMT) || 0) * mult).toFixed(2)}
              </td>
              <td
                className={`${dt.tdCls} text-right font-bold ${
                  r.deltaMT !== null && r.deltaMT !== undefined
                    ? r.deltaMT > 0
                      ? 'text-emerald-900'
                      : 'text-rose-900'
                    : ''
                }`}
              >
                {r.deltaMT !== null && r.deltaMT !== undefined
                  ? `${r.deltaMT > 0 ? '+' : ''}${(r.deltaMT * mult).toFixed(2)}`
                  : '—'}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {(Number(r.dueSlots) || 0).toLocaleString('en-IN')}
              </td>
              <td className={`${dt.tdCls} text-center`}>
                {r.isStalled ? (
                  <Pill tone="rose" compact>
                    Stalled (0 Gain)
                  </Pill>
                ) : r.deltaMT !== null && r.deltaMT !== undefined && r.deltaMT > 0 ? (
                  <Pill tone="emerald" compact>
                    Active
                  </Pill>
                ) : (
                  <Pill tone="slate" compact>
                    Baseline
                  </Pill>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                No center momentum records available.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </SectionCard>
  );
}

function renderForecastCalibration(data, dt, mult, unitLabel) {
  const cal = data?.forecastCalibration || {};
  const rows = Array.isArray(cal.rows) ? cal.rows : [];
  const avgRealizationPct = Number(cal.avgRealizationPct) || 0;
  const prevDate = data?.prevSnapshotDate || '';
  const asOnDate = data?.asOnDate || '';

  return (
    <SectionCard
      dt={dt}
      titleHi="पूर्वानुमान बनाम वास्तविक सत्यापन व स्व-प्रशिक्षण"
      titleEn="Forecast vs. Actual Self-Training Calibration"
      subtitle={
        cal.hasEvalWindow
          ? `Evaluating booked vs realized arrivals (${prevDate} → ${asOnDate})`
          : 'Calibrated from cumulative due-slot conversion'
      }
      rightBadges={
        <>
          {cal.avgAccuracyPct !== null && cal.avgAccuracyPct !== undefined && (
            <Pill tone="emerald" compact={dt.isCompact}>
              Model Accuracy: {Number(cal.avgAccuracyPct).toFixed(1)}%
            </Pill>
          )}
          <Pill tone="indigo" compact={dt.isCompact}>
            Avg Realization: {avgRealizationPct.toFixed(1)}%
          </Pill>
        </>
      }
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${dt.thCls} text-center w-7`}>क्र.</th>
            <th className={`${dt.thCls} text-left`}>Center</th>
            <th className={`${dt.thCls} text-right`}>Forecasted ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Actual Realized ({unitLabel})</th>
            <th className={`${dt.thCls} text-right`}>Accuracy %</th>
            <th className={`${dt.thCls} text-right`}>Trained Factor</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r, idx) => (
            <tr key={`cal-${r.pcId || idx}`}>
              <td className={`${dt.tdCls} text-center`}>{idx + 1}</td>
              <td className={`${dt.tdCls} font-semibold text-black font-family-devanagari`}>
                {r.pcId} — {r.shortName || r.name}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {((Number(r.evalPredictedMT) || 0) * mult).toFixed(2)}
              </td>
              <td className={`${dt.tdCls} text-right font-semibold text-black`}>
                {((Number(r.evalActualMT) || 0) * mult).toFixed(2)}
              </td>
              <td
                className={`${dt.tdCls} text-right font-bold ${
                  r.accuracyPct !== null && r.accuracyPct !== undefined
                    ? r.accuracyPct >= 80
                      ? 'text-emerald-900'
                      : r.accuracyPct >= 60
                        ? 'text-amber-900'
                        : 'text-rose-900'
                    : ''
                }`}
              >
                {r.accuracyPct !== null && r.accuracyPct !== undefined
                  ? `${Number(r.accuracyPct).toFixed(1)}%`
                  : '—'}
              </td>
              <td className={`${dt.tdCls} text-right font-bold text-indigo-900`}>
                {((Number(r.trainedFactor) || 0) * 100).toFixed(1)}%
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                No calibration weights computed yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </SectionCard>
  );
}

function renderYoyBenchmark(data, settings, dt, fmtUnitQty, mult, unitLabel) {
  const analytics = data?.analytics || {};
  const yoy = analytics.districtYoy || {};
  const integrity = analytics.yoyIntegrity || {};
  const histMeta = analytics.historicalMeta || {};
  const safeSummary = analytics.summary || {};
  const rows = Array.isArray(data?.sortedCenters) ? data.sortedCenters : [];
  const showTable = settings?.includeTables !== false;
  const hasActiveFilter = Boolean(data?.hasActiveFilter);

  const prevYearMT = Number(yoy.prevYearMT) || 0;
  const prevYearFarmers = Number(yoy.prevYearFarmers) || 0;
  const yoyProcuredMT = Number(yoy.procuredMT) || 0;
  const yoyFarmersBilled = Number(yoy.farmersBilled) || 0;
  const yoyDiffMT = Number(yoy.yoyDiffMT) || 0;
  const yoyPct = Number(yoy.yoyPct) || 0;
  const progressVsPrevPct = Number(yoy.progressVsPrevPct) || 0;

  return (
    <SectionCard
      dt={dt}
      avoidBreak={!showTable}
      titleHi="विगत वर्ष तुलना (KMS 2025-26 बनाम 2026-27)"
      titleEn="Year-on-Year Procurement Benchmark"
      subtitle={`Authoritative 2025-26 reference (${histMeta.sourceFile || '2025-26.xlsx'}) • Includes offline center (PROV-02)`}
      rightBadges={
        <>
          {hasActiveFilter && <DistrictWideBadge compact={dt.isCompact} />}
          <Pill tone="emerald" compact={dt.isCompact}>
            {integrity.matchedCount || 0}/{integrity.historicalCount || 20} Matched
          </Pill>
          {integrity.unmatchedHistorical?.length > 0 && (
            <Pill tone="red" compact={dt.isCompact}>
              {integrity.unmatchedHistorical.length} Unmatched Historical
            </Pill>
          )}
        </>
      }
    >
      {/* 4 Summary KPI Cards (always shown even when includeTables === false) */}
      <div
        className={`smart-print-avoid-break grid grid-cols-4 gap-2 tabular-nums ${
          showTable ? 'mb-2.5' : ''
        }`}
      >
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold uppercase text-slate-700">KMS 2025-26 Total</div>
          <div className="text-xs font-extrabold text-black mt-0.5">
            {fmtUnitQty(prevYearMT, 2)}
          </div>
          <div className="text-[10px] text-slate-700">
            {prevYearFarmers.toLocaleString('en-IN')} farmers (2025-26)
            {hasActiveFilter ? ` • Filtered: ${fmtUnitQty(safeSummary.prevYearMT || 0, 1)}` : ''}
          </div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold uppercase text-slate-700">KMS 2026-27 Current</div>
          <div className="text-xs font-extrabold text-emerald-900 mt-0.5">
            {fmtUnitQty(yoyProcuredMT, 2)}
          </div>
          <div className="text-[10px] text-slate-700">
            {yoyFarmersBilled.toLocaleString('en-IN')} seller farmers
          </div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold uppercase text-slate-700">YoY Change (±)</div>
          <div
            className={`text-xs font-extrabold mt-0.5 ${
              yoyDiffMT >= 0 ? 'text-emerald-900' : 'text-amber-900'
            }`}
          >
            {yoyDiffMT >= 0 ? '+' : ''}
            {fmtUnitQty(yoyDiffMT, 2)}
          </div>
          <div className="text-[10px] text-slate-700">
            {yoyPct >= 0 ? '+' : ''}
            {yoyPct.toFixed(1)}% vs 2025-26
          </div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold uppercase text-slate-700">Progress vs 2025-26</div>
          <div className="text-xs font-extrabold text-blue-900 mt-0.5">
            {progressVsPrevPct.toFixed(2)}%
          </div>
          <div className="text-[10px] text-slate-700">Achieved of last year&apos;s total</div>
        </div>
      </div>

      {/* 7-Column Table (hidden ONLY when settings.includeTables === false) */}
      {showTable && (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center`}>Rank (26 / 25)</th>
              <th className={`${dt.thCls} text-left`}>Center (26-27 / 25-26 ID)</th>
              <th className={`${dt.thCls} text-right`}>2025-26 ({unitLabel})</th>
              <th className={`${dt.thCls} text-right`}>2026-27 ({unitLabel})</th>
              <th className={`${dt.thCls} text-right`}>YoY Change (±)</th>
              <th className={`${dt.thCls} text-right`}>vs 25-26 %</th>
              <th className={`${dt.thCls} text-right`}>Share % (26 / 25)</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((c, idx) => {
              const isOffline = c.matchStatus === 'offline_provisional';
              const isSocietyChanged = c.matchStatus === 'location_match_society_changed';
              const isGodownChanged = c.matchStatus === 'society_match_godown_changed';
              const isUnmatched = c.matchStatus === 'unmatched';
              return (
                <tr key={`yoy-${c.pcId || idx}`}>
                  <td className={`${dt.tdCls} text-center`}>
                    <span className="font-bold">#{c.rank2026 ?? '—'}</span>
                    <span className="text-[10px] text-slate-700 ml-1">/ #{c.rank2025 ?? '—'}</span>
                  </td>
                  <td className={dt.tdCls}>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-mono font-bold text-black">{c.pcId}</span>
                      <span className="font-mono text-[10.5px] px-1 rounded bg-slate-200 text-slate-900">
                        25-26: {c.pcId2025 || 'N/A'}
                      </span>
                      {isOffline && (
                        <Pill tone="amber" compact>
                          Offline (20th)
                        </Pill>
                      )}
                      {isSocietyChanged && (
                        <Pill tone="blue" compact>
                          Society Changed
                        </Pill>
                      )}
                      {isGodownChanged && (
                        <Pill tone="indigo" compact>
                          Godown Shifted
                        </Pill>
                      )}
                      {isUnmatched && (
                        <Pill tone="red" compact>
                          Unmatched
                        </Pill>
                      )}
                    </div>
                    <div className="font-family-devanagari font-semibold text-slate-900">
                      {c.shortName || c.name}
                    </div>
                    {c.location2025 && (
                      <div className="text-[10.5px] text-slate-700 font-family-devanagari">
                        {c.location2025}
                      </div>
                    )}
                  </td>
                  <td className={`${dt.tdCls} text-right`}>
                    {c.prevYearMT !== null && c.prevYearMT !== undefined ? (
                      <>
                        <div className="font-bold">{(c.prevYearMT * mult).toFixed(2)}</div>
                        <div className="text-[10.5px] text-slate-700">
                          {c.prevYearFarmers ?? 0} farmers
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${dt.tdCls} text-right`}>
                    <div className="font-bold text-emerald-900">
                      {((Number(c.procuredMT) || 0) * mult).toFixed(2)}
                    </div>
                    <div className="text-[10.5px] text-slate-700">{c.farmersBilled ?? 0} farmers</div>
                  </td>
                  <td
                    className={`${dt.tdCls} text-right font-bold ${
                      c.yoyDiffMT !== null && c.yoyDiffMT !== undefined && c.yoyDiffMT >= 0
                        ? 'text-emerald-900'
                        : 'text-amber-900'
                    }`}
                  >
                    {c.yoyDiffMT !== null && c.yoyDiffMT !== undefined ? (
                      <>
                        <div>
                          {c.yoyDiffMT >= 0 ? '+' : ''}
                          {(c.yoyDiffMT * mult).toFixed(2)}
                        </div>
                        {c.yoyPct !== null && c.yoyPct !== undefined && (
                          <div className="text-[10.5px] font-normal">
                            {c.yoyPct >= 0 ? '+' : ''}
                            {Number(c.yoyPct).toFixed(1)}%
                          </div>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${dt.tdCls} text-right`}>
                    {c.progressVsPrevPct !== null && c.progressVsPrevPct !== undefined ? (
                      <div className="inline-flex flex-col items-end">
                        <span className="font-bold text-blue-900">
                          {Number(c.progressVsPrevPct).toFixed(1)}%
                        </span>
                        <div className="w-14 h-1.5 rounded bg-slate-200 border border-slate-300 overflow-hidden mt-0.5">
                          <div
                            className="h-full bg-emerald-600"
                            style={{ width: `${Math.min(100, Math.max(0, c.progressVsPrevPct))}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${dt.tdCls} text-right`}>
                    <span className="font-semibold">
                      {(Number(c.sharePct2026) || 0).toFixed(1)}%
                    </span>
                    <span className="text-[10px] text-slate-700 ml-1">
                      / {(Number(c.sharePct2025) || 0).toFixed(1)}%
                    </span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className={`${dt.tdCls} text-center py-4 text-slate-700`}>
                  No YoY benchmark rows match the current filter criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

function renderRegistrationTehsil(data, settings, dt, fmtUnitQty, unitLabel) {
  const analytics = data?.analytics || {};
  const reg = analytics.registration || {};
  const regTotals = reg.totals || {};
  const regTehsils = Array.isArray(reg.tehsils) ? reg.tehsils : [];
  const showTable = settings?.includeTables !== false;
  const hasActiveFilter = Boolean(data?.hasActiveFilter);

  const paddyReg = Number(regTotals.paddyReg) || 0;
  const areaHa = Number(regTotals.areaHa) || 0;
  const regFarmersBilled = Number(regTotals.farmersBilled) || 0;
  const regBookedFarmers = Number(regTotals.bookedFarmers) || 0;
  const regProcuredMT = Number(regTotals.procuredMT) || 0;
  const regSalePct = Number(regTotals.salePct) || 0;
  const totalActiveCenters = Number(analytics.summary?.activeProcuringCenters) || 0;
  const totalAllCenters = Number(analytics.allCentersCount ?? data?.sortedCenters?.length ?? 0);

  return (
    <SectionCard
      dt={dt}
      avoidBreak={!showTable}
      titleHi={`किसान पंजीयन एवं उपार्जन प्रगति — जिला बैतूल (${reg.season || 'KMS 2026-27'})`}
      titleEn="Tehsil-wise Paddy Registration"
      subtitle="Source: rpt_FarmerReg_SocietyWise • 11 Tehsils cross-referenced with active procurement centers"
      rightBadges={hasActiveFilter ? <DistrictWideBadge compact={dt.isCompact} /> : null}
    >
      {/* 4 Summary KPI Cards (always shown even when includeTables === false) */}
      <div
        className={`smart-print-avoid-break grid grid-cols-4 gap-2 tabular-nums ${
          showTable ? 'mb-2.5' : ''
        }`}
      >
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold text-slate-700 font-family-devanagari">
            धान पंजीयन (Paddy Reg.)
          </div>
          <div className="text-xs font-extrabold text-emerald-900 mt-0.5">
            {paddyReg.toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-700">KMS 2026-27 • 11 Tehsils</div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold text-slate-700 font-family-devanagari">
            पंजीकृत रकबा (Area Ha)
          </div>
          <div className="text-xs font-extrabold text-black mt-0.5">
            {areaHa.toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            Ha
          </div>
          <div className="text-[10px] text-slate-700">
            Avg: {(paddyReg > 0 ? areaHa / paddyReg : 0).toFixed(2)} Ha/farmer
          </div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold text-slate-700 font-family-devanagari">
            विक्रय किए किसान (Billed)
          </div>
          <div className="text-xs font-extrabold text-blue-900 mt-0.5">
            {regFarmersBilled.toLocaleString('en-IN')} ({regSalePct.toFixed(1)}%)
          </div>
          <div className="text-[10px] text-slate-700">
            vs {paddyReg.toLocaleString('en-IN')} Paddy Reg.
          </div>
        </div>
        <div className="rounded border border-slate-400 bg-slate-50 p-2">
          <div className="text-[10px] font-bold text-slate-700 font-family-devanagari">
            स्लॉट बुक किसान / खरीदी
          </div>
          <div className="text-xs font-extrabold text-black mt-0.5">
            {regBookedFarmers.toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-700">
            Procured: {fmtUnitQty(regProcuredMT, 1)}
          </div>
        </div>
      </div>

      {/* Paddy-only 8-Column Table (hidden ONLY when settings.includeTables === false) */}
      {showTable && (
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[20%]" />
            <col className="w-[22%]" />
            <col className="w-[24%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={`${dt.thCls} text-center w-8`}>क्र.</th>
              <th className={`${dt.thCls} text-left`}>तहसील / Tehsil</th>
              <th className={`${dt.thCls} text-right`}>धान पंजीयन (Paddy)</th>
              <th className={`${dt.thCls} text-right`}>रकबा (हेक.)</th>
              <th className={`${dt.thCls} text-center`}>सक्रिय केंद्र</th>
              <th className={`${dt.thCls} text-right`}>विक्रय किसान</th>
              <th className={`${dt.thCls} text-right`}>विक्रय % (धान)</th>
              <th className={`${dt.thCls} text-right`}>खरीदी ({unitLabel})</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {regTehsils.map((t, idx) => (
              <tr key={t.tehsilCode || idx}>
                <td className={`${dt.tdCls} text-center`}>{t.sr ?? idx + 1}</td>
                <td className={`${dt.tdCls} font-semibold text-black`}>
                  <span className="font-family-devanagari">{t.tehsilHi}</span>{' '}
                  <span className="text-[10px] text-slate-700">({t.tehsilEn})</span>
                </td>
                <td className={`${dt.tdCls} text-right font-bold text-emerald-900`}>
                  {(Number(t.paddyReg) || 0).toLocaleString('en-IN')}
                </td>
                <td className={`${dt.tdCls} text-right`}>
                  {(Number(t.areaHa) || 0).toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
                <td className={`${dt.tdCls} text-center`}>
                  {(t.centersCount || 0) > 0 ? `${t.activeCenters}/${t.centersCount}` : '—'}
                </td>
                <td className={`${dt.tdCls} text-right font-semibold text-blue-900`}>
                  {(t.farmersBilled || 0) > 0 ? Number(t.farmersBilled).toLocaleString('en-IN') : '—'}
                </td>
                <td className={`${dt.tdCls} text-right font-bold`}>
                  {(t.paddyReg || 0) > 0 && (t.farmersBilled || 0) > 0
                    ? `${Number(t.salePct || 0).toFixed(1)}%`
                    : '—'}
                </td>
                <td className={`${dt.tdCls} text-right font-bold`}>
                  {(t.procuredMT || 0) > 0 ? fmtUnitQty(t.procuredMT, 1) : '—'}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-500">
              <td className={`${dt.tdCls} text-center`}>—</td>
              <td className={`${dt.tdCls} font-family-devanagari text-black`}>
                कुल योग / Total (Betul)
              </td>
              <td className={`${dt.tdCls} text-right text-emerald-900`}>
                {paddyReg.toLocaleString('en-IN')}
              </td>
              <td className={`${dt.tdCls} text-right`}>
                {areaHa.toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </td>
              <td className={`${dt.tdCls} text-center`}>
                {totalActiveCenters}/{totalAllCenters}
              </td>
              <td className={`${dt.tdCls} text-right text-blue-900`}>
                {regFarmersBilled.toLocaleString('en-IN')}
              </td>
              <td className={`${dt.tdCls} text-right`}>{regSalePct.toFixed(1)}%</td>
              <td className={`${dt.tdCls} text-right`}>{fmtUnitQty(regProcuredMT, 1)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

/**
 * Renders any single non-KPI Smart Print dashboard element using print-safe markup
 * and explicit-pixel Recharts charts with zero animation and no scroll clipping.
 */
export function SmartPrintSectionRenderer({
  item,
  data = {},
  settings = {},
  chartWidthPx = 680,
  formatUnitQty,
  formatMT,
  mult = 1,
  unitLabel = 'MT',
}) {
  if (!item?.id) return null;

  const dt = getDensityTokens(settings);
  const safeMult = Number.isFinite(Number(mult)) && Number(mult) > 0 ? Number(mult) : 1;
  const safeUnitLabel = unitLabel || 'MT';
  const fmtUnitQty = (mt, decimals = 2) =>
    safeFmtUnitQty(formatUnitQty, mt, decimals, safeMult, safeUnitLabel);
  const fmtMT = typeof formatMT === 'function' ? formatMT : defaultFormatMT;
  const rawW = Number(chartWidthPx);
  const safeChartW = Number.isFinite(rawW) && rawW > 0 ? Math.max(320, Math.round(rawW)) : 680;

  switch (item.id) {
    case 'funnel':
      return renderFunnel(data, settings, dt, fmtUnitQty);
    case 'category_benchmark':
      return renderCategoryBenchmark(data, settings, dt, fmtUnitQty);
    case 'gunny_summary':
      return renderGunnySummary(data, dt);
    case 'season_target':
      return renderSeasonTarget(data, dt, fmtMT);
    case 'critical_alerts':
      return renderCriticalAlerts(data, dt);
    case 'queue_zero_proc':
      return renderQueueZeroProc(data, dt, fmtUnitQty);
    case 'queue_r2t':
      return renderQueueR2t(data, dt, fmtUnitQty);
    case 'queue_unpacked':
      return renderQueueUnpacked(data, dt, fmtUnitQty);
    case 'portal_discrepancies':
      return renderPortalDiscrepancies(data, dt);
    case 'center_matrix':
      return renderCenterMatrix(data, dt, safeMult, safeUnitLabel);
    case 'transport_breakdown':
      return renderTransportBreakdown(data, dt, safeMult, safeUnitLabel);
    case 'avg_slot':
      return renderAvgSlot(data, settings, dt, fmtUnitQty, safeUnitLabel);
    case 'chart_daily_load':
      return renderChartDailyLoad(data, dt, safeChartW, fmtUnitQty, safeUnitLabel);
    case 'chart_variance':
      return renderChartVariance(data, dt, safeChartW, safeUnitLabel);
    case 'slot_recon':
      return renderSlotRecon(data, dt, safeUnitLabel);
    case 'forecast_3d':
      return renderForecast3d(data, dt, fmtUnitQty, safeMult, safeUnitLabel);
    case 'center_momentum':
      return renderCenterMomentum(data, dt, fmtUnitQty, safeMult, safeUnitLabel);
    case 'forecast_calibration':
      return renderForecastCalibration(data, dt, safeMult, safeUnitLabel);
    case 'yoy_benchmark':
      return renderYoyBenchmark(data, settings, dt, fmtUnitQty, safeMult, safeUnitLabel);
    case 'registration_tehsil':
      return renderRegistrationTehsil(data, settings, dt, fmtUnitQty, safeUnitLabel);
    default:
      return null;
  }
}
