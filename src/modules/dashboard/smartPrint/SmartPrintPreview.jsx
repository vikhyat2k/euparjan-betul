import React from 'react';
import { Calendar, FileText, History, Layers } from 'lucide-react';
import {
  DEFAULT_PRINT_SETTINGS,
  MARGIN_PRESETS_MM,
  groupPrintBlocks,
} from '../../../utils/smartPrintRegistry.js';
import {
  SmartPrintKpiGrid,
  SmartPrintSectionRenderer,
} from './SmartPrintSectionRenderer.jsx';

const A4_PX = Object.freeze({
  portrait: { width: 794, height: 1123 },
  landscape: { width: 1123, height: 794 },
});

const MM_TO_PX = 3.7795275591;

/**
 * Computes explicit pixel dimensions for the A4 preview sheet, margin padding,
 * and Recharts fixed-pixel chart width (never using ResponsiveContainer).
 */
function getSheetMetrics(settings) {
  const orientation = settings?.orientation === 'portrait' ? 'portrait' : 'landscape';
  const marginKey = settings?.margin in MARGIN_PRESETS_MM ? settings.margin : 'normal';
  const marginMm = MARGIN_PRESETS_MM[marginKey];
  const marginPx = Math.round(marginMm * MM_TO_PX);
  const { width: pageWidthPx, height: pageHeightPx } = A4_PX[orientation];
  const chartWidthPx = Math.max(360, pageWidthPx - marginPx * 2 - 42);
  return {
    orientation,
    marginKey,
    marginMm,
    marginPx,
    pageWidthPx,
    pageHeightPx,
    chartWidthPx,
  };
}

/**
 * Renders the live A4-proportioned Smart Print document used for on-screen preview,
 * `html2canvas` + `jsPDF` export, and native `window.print()` portal printing.
 */
export function SmartPrintPreview({
  documentRef = null,
  docId = 'smart-print-document',
  isPrintPortal = false,
  settings = DEFAULT_PRINT_SETTINGS,
  visibleItems = [],
  data = {},
  filtersSummary = '',
  asOnDate = '',
  isHistoricalView = false,
  todayYmd = '',
  generatedAtStr = '',
  estPages = 0,
  formatUnitQty,
  formatMT,
  mult = 1,
  unitLabel = 'MT',
}) {
  const mergedSettings = { ...DEFAULT_PRINT_SETTINGS, ...(settings || {}) };
  const safeItems = Array.isArray(visibleItems) ? visibleItems : [];
  const blocks = groupPrintBlocks(safeItems);
  const sheet = getSheetMetrics(mergedSettings);

  const includeHeader = mergedSettings.includeHeader !== false;
  const includeNotes =
    mergedSettings.includeNotes !== false && String(mergedSettings.notes || '').trim().length > 0;
  const includeTimestamps = mergedSettings.includeTimestamps !== false;
  const includePageNumbers = mergedSettings.includePageNumbers !== false;
  const isCompact = mergedSettings.density !== 'detailed';

  const effectiveDate = asOnDate || todayYmd || '';
  const pageCount = Math.max(0, Number(estPages) || 0);
  const guideCount = isPrintPortal ? 0 : Math.max(0, pageCount - 1);

  const docStyle = isPrintPortal
    ? { width: '100%' }
    : {
        width: `${sheet.pageWidthPx}px`,
        minHeight: `${sheet.pageHeightPx}px`,
        padding: `${sheet.marginPx}px`,
      };

  return (
    <div
      ref={documentRef}
      id={docId}
      data-export-target="true"
      className={`smart-print-doc relative bg-white text-slate-900 box-border ${
        isPrintPortal
          ? 'm-0 p-0 shadow-none border-0'
          : 'mx-auto rounded-sm border border-slate-300 shadow-lg'
      }`}
      style={docStyle}
    >
      {/* Screen-only dashed A4 page-break estimate cues (hidden in print & PDF export) */}
      {guideCount > 0 &&
        Array.from({ length: guideCount }, (_, idx) => {
          const breakNum = idx + 1;
          const topPx = breakNum * sheet.pageHeightPx;
          return (
            <div
              key={`page-break-cue-${breakNum}`}
              aria-hidden="true"
              className="smart-print-screen-only no-pdf pointer-events-none absolute left-0 right-0 z-10 flex items-center"
              style={{ top: `${topPx}px` }}
            >
              <div className="w-full border-t border-dashed border-sky-400/90" />
              <span className="shrink-0 -mt-2.5 mr-2 rounded bg-sky-50 border border-sky-300 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-800 shadow-2xs">
                Est. Page {breakNum + 1} Break
              </span>
            </div>
          );
        })}

      {/* Visual inner margin guide frame on screen only (hidden in print & PDF export) */}
      <div className={`relative ${isCompact ? 'space-y-2' : 'space-y-3'}`}>
        {!isPrintPortal && (
          <div
            aria-hidden="true"
            className="smart-print-screen-only no-pdf pointer-events-none absolute -inset-1 border border-dashed border-slate-200/90 rounded-[2px]"
          />
        )}
        {/* Official Report Letterhead Header */}
        {includeHeader && (
          <header className="smart-print-avoid-break border-b-2 border-slate-900 pb-3 mb-1">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-700 leading-snug">
                  {String(mergedSettings.orgName || '').trim() ||
                    DEFAULT_PRINT_SETTINGS.orgName}
                </div>
                <h1
                  className={`${
                    isCompact ? 'text-xl' : 'text-2xl'
                  } font-extrabold text-black leading-snug mt-0.5 font-family-devanagari`}
                >
                  {String(mergedSettings.reportTitle || '').trim() ||
                    DEFAULT_PRINT_SETTINGS.reportTitle}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-800 leading-normal">
                  <span className="inline-flex items-center gap-1.5 rounded border border-slate-400 bg-slate-100 px-2 py-0.5">
                    District: <strong className="text-black">Betul</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-slate-400 bg-slate-100 px-2 py-0.5">
                    <Calendar className="w-3 h-3 text-slate-700 shrink-0" aria-hidden="true" />
                    Period: <strong className="text-black">KMS 2026–27</strong>
                    {effectiveDate ? ` • As On: ${effectiveDate}` : ''}
                  </span>
                  {filtersSummary && (
                    <span className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-800 break-words">
                      <Layers className="w-3 h-3 text-slate-600 shrink-0" aria-hidden="true" />
                      <span>{filtersSummary}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0 text-right flex flex-col items-end gap-1.5 pt-0.5">
                <span className="inline-flex items-center rounded border border-slate-900 bg-slate-900 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white leading-none whitespace-nowrap">
                  A4 {sheet.orientation} • {sheet.marginKey}
                </span>
                {includeTimestamps && generatedAtStr && (
                  <div className="text-[10px] font-semibold text-slate-700 tabular-nums leading-snug whitespace-nowrap">
                    Generated: {generatedAtStr}
                  </div>
                )}
                {isHistoricalView && (
                  <div className="inline-flex items-center gap-1 rounded border border-amber-500 bg-amber-50 px-2 py-0.5 text-[9.5px] font-bold text-amber-950 leading-snug">
                    <History className="w-3 h-3 text-amber-800 shrink-0" aria-hidden="true" />
                    <span>Snapshot as of {effectiveDate}</span>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Explanatory Notes Box */}
        {includeNotes && (
          <div className="smart-print-avoid-break rounded-md border border-slate-400 bg-slate-50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wide text-slate-900 mb-0.5">
              <FileText className="w-3 h-3 text-slate-700" aria-hidden="true" />
              Explanatory Notes / टिप्पणियाँ
            </div>
            <p className="text-[10px] leading-relaxed text-slate-800 whitespace-pre-wrap">
              {mergedSettings.notes}
            </p>
          </div>
        )}

        {/* Report Body Blocks */}
        {blocks.length === 0 ? (
          <div className="smart-print-screen-only no-pdf rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-16 text-center">
            <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-bold text-slate-700">No printable sections selected</p>
            <p className="text-xs text-slate-500 mt-1">
              Select a preset template or check items in the left configuration panel to build your
              report.
            </p>
          </div>
        ) : (
          <div className={isCompact ? 'space-y-2' : 'space-y-3'}>
            {blocks.map((block, index) => {
              if (block.type === 'kpi_grid') {
                return (
                  <SmartPrintKpiGrid
                    key={`kpi-grid-${index}-${block.items.map((i) => i.id).join('-')}`}
                    items={block.items}
                    data={data}
                    settings={mergedSettings}
                    formatUnitQty={formatUnitQty}
                  />
                );
              }
              if (block.type === 'pair_row' && Array.isArray(block.items) && block.items.length === 2) {
                const isLandscape = sheet.orientation === 'landscape';
                const halfChartW = isLandscape
                  ? Math.max(260, Math.floor((sheet.chartWidthPx - 16) / 2))
                  : sheet.chartWidthPx;
                return (
                  <div
                    key={`pair-${index}-${block.items.map((i) => i.id).join('-')}`}
                    className={`smart-print-avoid-break grid ${
                      isLandscape ? 'grid-cols-2 gap-2 items-stretch' : 'grid-cols-1 gap-2'
                    }`}
                  >
                    {block.items.map((subItem) => (
                      <div key={subItem.id} className="min-w-0">
                        <SmartPrintSectionRenderer
                          item={subItem}
                          data={data}
                          settings={mergedSettings}
                          chartWidthPx={halfChartW}
                          formatUnitQty={formatUnitQty}
                          formatMT={formatMT}
                          mult={mult}
                          unitLabel={unitLabel}
                        />
                      </div>
                    ))}
                  </div>
                );
              }
              return (
                <SmartPrintSectionRenderer
                  key={`section-${block.item.id}-${index}`}
                  item={block.item}
                  data={data}
                  settings={mergedSettings}
                  chartWidthPx={sheet.chartWidthPx}
                  formatUnitQty={formatUnitQty}
                  formatMT={formatMT}
                  mult={mult}
                  unitLabel={unitLabel}
                />
              );
            })}
          </div>
        )}

        {/* Screen-only preview footer (native @page margin boxes handle print; exportToPDF handles PDF) */}
        <footer className="smart-print-screen-only no-pdf mt-4 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-semibold text-slate-600 tabular-nums">
          <span>Euparjan Betul • KMS 2026-27</span>
          <div className="flex items-center gap-3">
            {includeTimestamps && generatedAtStr && <span>Generated: {generatedAtStr}</span>}
            {includePageNumbers && pageCount > 0 && (
              <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-bold text-slate-800">
                Est. {pageCount} page{pageCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
