import React from 'react';
import { Calendar, RotateCcw, Search } from 'lucide-react';
import { getStatusFilterLabel } from '../../utils/dashboardRouting.js';

const CATEGORY_OPTIONS = [
  { id: 'all', label: 'All Types' },
  { id: 'society', label: 'Society' },
  { id: 'godown', label: 'Godown' },
];

const UNIT_OPTIONS = ['MT', 'Qtl'];

/**
 * Slim global operational filter bar keeping cross-pillar controls (category, active status chip,
 * unit toggle, tehsil, historical snapshot date, center search, and conditional reset).
 */
export function DashboardFilterBar({
  categoryFilter = 'all',
  setCategoryFilter,
  unit = 'MT',
  setUnit,
  tehsilFilter = 'all',
  setTehsilFilter,
  availableTehsils = [],
  showAsOnPicker = false,
  asOnDate = '',
  setAsOnDate,
  todayYmd = '',
  isHistoricalView = false,
  searchQuery = '',
  setSearchQuery,
  statusFilter = 'all',
  setStatusFilter,
  hasActiveFilter = false,
  onResetFilters,
}) {
  const tehsilList = Array.isArray(availableTehsils) ? availableTehsils : [];
  const activeStatusLabel = getStatusFilterLabel(statusFilter);

  return (
    <div className="no-pdf bg-white rounded-xl border border-slate-200 px-4 py-2.5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          role="group"
          aria-label="Center category"
        >
          {CATEGORY_OPTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategoryFilter?.(item.id)}
              aria-pressed={categoryFilter === item.id}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                categoryFilter === item.id
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {activeStatusLabel && (
          <button
            type="button"
            onClick={() => setStatusFilter?.('all')}
            aria-label={`Clear Status: ${activeStatusLabel} filter`}
            title="Clear status filter"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors"
          >
            <span>Status: {activeStatusLabel}</span>
            <span className="font-bold leading-none" aria-hidden="true">
              ×
            </span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div
          className="flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
          role="group"
          aria-label="Quantity unit"
        >
          {UNIT_OPTIONS.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit?.(u)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                unit === u ? 'bg-[#2563EB] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
              aria-pressed={unit === u}
            >
              {u}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter by tehsil"
          value={tehsilFilter}
          onChange={(e) => setTehsilFilter?.(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 font-medium text-slate-700 outline-none focus:border-navy-600"
        >
          <option value="all">All Tehsils</option>
          {tehsilList.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        {showAsOnPicker && (
          <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50">
            <Calendar className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <label
              htmlFor="filter-as-on-date"
              className="text-[11px] font-semibold text-slate-500 whitespace-nowrap"
            >
              As On:
            </label>
            <input
              id="filter-as-on-date"
              type="date"
              value={asOnDate}
              onChange={(e) => setAsOnDate?.(e.target.value || todayYmd)}
              className="text-xs font-medium text-slate-700 bg-transparent outline-none"
              title="View historical snapshot & center categories on selected date"
            />
            {isHistoricalView && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                Snapshot
              </span>
            )}
          </div>
        )}

        <div className="relative flex-1 sm:w-52">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Filter center or PC ID"
            value={searchQuery}
            onChange={(e) => setSearchQuery?.(e.target.value)}
            placeholder="Filter center / PC ID..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-navy-600 outline-none"
          />
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => onResetFilters?.()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 transition-colors"
            title="Reset all filters"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" /> Reset
          </button>
        )}
      </div>
    </div>
  );
}
