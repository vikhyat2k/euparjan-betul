import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { ChevronUp, ChevronDown, Search, ChevronsUpDown } from 'lucide-react';

/**
 * Sortable, searchable, sticky-header data table.
 *
 * Props:
 * - columns: Array<{ key, header, headerHindi, render, sortable, width, align }>
 * - data: Array<Object>
 * - searchPlaceholder: string
 * - searchKeys: string[] — keys to search against
 * - rowClass: (row) => string — optional custom row class
 * - emptyMessage: string
 * - maxHeight: string — CSS max-height for scroll container
 * - totalsRow: Object — optional totals row data displayed at bottom (always visible)
 */
export function DataTable({
  columns = [],
  data = [],
  searchPlaceholder = 'खोजें...',
  searchKeys = [],
  rowClass,
  emptyMessage = 'कोई डेटा उपलब्ध नहीं',
  maxHeight = '480px',
  totalsRow,
  stickyFirstCol = false,
  showIndex = false,
  onRowClick,
  hideSearch = false,
}) {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('asc');

  const scrollRef   = useRef(null); // the scrollable div
  const theadRowRef = useRef(null); // the <tr> inside <thead>
  const footerRowRef = useRef(null); // the <tr> inside the footer table

  // ── Sync footer column widths to match the header's actual rendered widths ──
  const syncWidths = useCallback(() => {
    if (!theadRowRef.current || !footerRowRef.current) return;
    const ths = Array.from(theadRowRef.current.querySelectorAll('th'));
    const tds = Array.from(footerRowRef.current.querySelectorAll('td'));
    ths.forEach((th, i) => {
      if (tds[i]) {
        const w = th.getBoundingClientRect().width;
        tds[i].style.width    = w + 'px';
        tds[i].style.minWidth = w + 'px';
        tds[i].style.maxWidth = w + 'px';
      }
    });
  }, []);

  // Run sync after every render that might change column widths
  useEffect(() => {
    syncWidths();
  });

  // Also sync on window resize
  useEffect(() => {
    window.addEventListener('resize', syncWidths);
    return () => window.removeEventListener('resize', syncWidths);
  }, [syncWidths]);

  // Remove inline maxHeight during print so ALL rows are visible in PDF,
  // and re-sync widths after layout changes
  useEffect(() => {
    const onBefore = () => {
      if (scrollRef.current) {
        scrollRef.current.style.maxHeight = 'none';
        scrollRef.current.style.overflow  = 'visible';
      }
      setTimeout(syncWidths, 0); // re-sync after layout settles
    };
    const onAfter = () => {
      if (scrollRef.current) {
        scrollRef.current.style.maxHeight = maxHeight;
        scrollRef.current.style.overflow  = '';
      }
    };
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint',  onAfter);
    return () => {
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint',  onAfter);
    };
  }, [maxHeight, syncWidths]);

  const filtered = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter((row) =>
      searchKeys.some((key) => {
        const val = row[key];
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      })
    );
  }, [data, search, searchKeys]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    return [...filtered].sort((a, b) => {
      let av = a[sortKey];
      let bv = b[sortKey];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (!isNaN(av) && !isNaN(bv)) {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      av = String(av).toLowerCase();
      bv = String(bv).toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filtered, sortKey, sortDir]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Search — hidden in print */}
      {!hideSearch && (
        <div className="relative max-w-sm no-print">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-navy-300 focus:border-navy-400"
          />
        </div>
      )}

      {/* ── Outer wrapper — both tables share the same horizontal scroll ── */}
      <div className="rounded-lg border border-gray-200 overflow-hidden">

        {/* Scrollable data area */}
        <div ref={scrollRef} className="dt-scroll overflow-x-auto overflow-y-auto" style={{ maxHeight }}>
          <table className="data-table w-full">
            <thead>
              {/* theadRowRef lets us measure column widths for the footer */}
              <tr ref={theadRowRef}>
                {showIndex && (
                  <th className="w-10 text-center font-bold">#</th>
                )}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`${col.width ? `w-${col.width}` : ''} ${
                      col.sortable !== false ? 'cursor-pointer select-none hover:bg-navy-800 transition-colors' : ''
                    } ${sortKey === col.key ? 'bg-navy-800' : ''}`}
                    style={{ textAlign: col.align || 'left' }}
                    onClick={() => col.sortable !== false && handleSort(col.key)}
                  >
                    <div className="flex items-center gap-1 group">
                      <div className="flex-1">
                        {col.headerHindi && (
                          <div className="font-family-devanagari text-xs leading-tight">{col.headerHindi}</div>
                        )}
                        <div className="text-[10px] uppercase font-bold tracking-wider opacity-70 group-hover:opacity-100">{col.header}</div>
                      </div>
                      {col.sortable !== false && (
                        <span className="flex-shrink-0 transition-opacity">
                          {sortKey === col.key ? (
                            sortDir === 'asc' ? (
                              <ChevronUp className="w-4 h-4 text-orange-400" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-orange-400" />
                            )
                          ) : (
                            <ChevronsUpDown className="w-3.5 h-3.5 opacity-20 group-hover:opacity-50" />
                          )}
                        </span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + (showIndex ? 1 : 0)} className="text-center py-12 text-gray-400 text-sm">
                    {search ? `"${search}" के लिए कोई परिणाम नहीं` : emptyMessage}
                  </td>
                </tr>
              ) : (
                sorted.map((row, i) => (
                  <tr
                    key={i}
                    onClick={() => onRowClick && onRowClick(row)}
                    className={`hover:bg-gray-50 transition-colors ${onRowClick ? 'cursor-pointer' : ''} ${rowClass ? rowClass(row) : ''}`}
                  >
                    {showIndex && (
                      <td className="text-center font-mono text-gray-400 text-xs border-r border-gray-100">
                        {i + 1}
                      </td>
                    )}
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        style={{ textAlign: col.align || 'left' }}
                        className={`${typeof col.cellClass === 'function' ? col.cellClass(row[col.key], row) : (col.cellClass || '')} ${sortKey === col.key ? 'bg-navy-50/30' : ''}`}
                      >
                        {col.render ? col.render(row[col.key], row) : (row[col.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* ── Totals row: pinned below scroll, pixel-width-synced to the header ── */}
        {totalsRow && sorted.length > 0 && (
          <div className="overflow-x-auto border-t-2 border-navy-700 shadow-[0_-4px_12px_rgba(0,0,0,0.12)]">
            <table className="data-table w-full" style={{ tableLayout: 'fixed' }}>
              <tbody>
                <tr ref={footerRowRef} className="bg-navy-900 font-bold">
                  {showIndex && (
                    <td className="px-3 py-2.5 text-center text-xs !text-white/60">∑</td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      style={{ textAlign: col.align || 'left' }}
                      className="px-3 py-2.5 text-xs font-black !text-white"
                    >
                      {totalsRow[col.key] !== undefined ? totalsRow[col.key] : ''}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Footer row count */}
      <div className="text-xs text-gray-400 no-print">
        {sorted.length} / {data.length} पंक्तियाँ
        {search && ` (फ़िल्टर: "${search}")`}
      </div>
    </div>
  );
}
