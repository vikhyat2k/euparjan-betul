import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

const ACCENT_THEMES = {
  navy: {
    bar: 'from-slate-500 to-blue-500',
    icon: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/80',
    pill: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  emerald: {
    bar: 'from-emerald-400 to-teal-500',
    icon: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  amber: {
    bar: 'from-amber-400 to-orange-400',
    icon: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
    pill: 'bg-amber-50 text-amber-800 border-amber-200/80',
  },
  blue: {
    bar: 'from-sky-400 to-blue-500',
    icon: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/80',
    pill: 'bg-sky-50 text-sky-700 border-sky-200/80',
  },
  indigo: {
    bar: 'from-indigo-400 to-violet-400',
    icon: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80',
    pill: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
  },
  teal: {
    bar: 'from-teal-400 to-cyan-500',
    icon: 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80',
    pill: 'bg-teal-50 text-teal-700 border-teal-200/80',
  },
};

const ALERT_THEMES = {
  critical: {
    ring: 'ring-1 ring-rose-200 bg-gradient-to-br from-white via-white to-rose-50/40',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500',
  },
  warning: {
    ring: 'ring-1 ring-amber-200/90 bg-gradient-to-br from-white via-white to-amber-50/35',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
  },
  ok: {
    ring: 'ring-1 ring-emerald-200 bg-gradient-to-br from-white via-white to-emerald-50/30',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
  },
};

export function KPICard({
  titleHindi,
  titleEnglish,
  value,
  unit = '',
  subValue,
  subLabel,
  trend, // 'up' | 'down' | 'neutral'
  trendValue,
  alert, // 'critical' | 'warning' | 'ok' | null
  accent = 'navy', // 'navy' | 'emerald' | 'amber' | 'blue' | 'indigo' | 'teal'
  icon: Icon,
  onClick,
}) {
  const theme = ACCENT_THEMES[accent] || ACCENT_THEMES.navy;
  const alertTheme = alert ? ALERT_THEMES[alert] : null;

  const TrendIcon =
    trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;

  const trendPillClass =
    trend === 'up'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
      : trend === 'down'
      ? 'bg-rose-50 text-rose-700 border-rose-200/80'
      : theme.pill;

  const handleKeyDown = (e) => {
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-white/95 border border-slate-200/80 p-5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.07)] flex flex-col justify-between transition-all duration-200 ${
        alertTheme ? alertTheme.ring : ''
      } ${
        onClick
          ? 'cursor-pointer hover:shadow-[0_10px_28px_-8px_rgba(37,99,235,0.14)] hover:-translate-y-0.5 hover:border-slate-300/90'
          : 'cursor-default'
      }`}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {/* Subtle soothing top gradient bar */}
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${theme.bar} opacity-85`} />

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-bold text-slate-800 font-family-devanagari leading-snug">
            {titleHindi}
          </div>
          <div className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">
            {titleEnglish}
          </div>
        </div>
        {Icon && (
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${theme.icon}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      {/* Primary Metric & Pill */}
      <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight leading-none">
            {value ?? '—'}
          </span>
          {unit && <span className="text-xs font-semibold text-slate-500">{unit}</span>}
        </div>
        {trendValue && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${trendPillClass}`}
          >
            {trend && <TrendIcon className="w-3 h-3" />}
            <span>{trendValue}</span>
          </span>
        )}
      </div>

      {/* Clean Two-Line Footer */}
      {(subValue || subLabel) && (
        <div className="mt-3.5 pt-2.5 border-t border-slate-100 space-y-1">
          {subValue && (
            <div className="text-xs font-semibold text-slate-700 leading-snug tabular-nums">
              {subValue}
            </div>
          )}
          {subLabel && (
            <div className="text-[11px] text-slate-500 leading-snug tabular-nums">
              {subLabel}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
