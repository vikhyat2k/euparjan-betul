import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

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
  accent = 'navy', // 'navy' | 'emerald' | 'amber' | 'blue'
  icon: Icon,
  onClick,
}) {
  const alertColors = {
    critical: 'border-l-4 border-red-500 bg-red-50',
    warning: 'border-l-4 border-orange-400 bg-orange-50',
    ok: 'border-l-4 border-green-500 bg-green-50',
  };

  const accentTop = {
    navy: 'border-t-2 border-t-navy-600',
    emerald: 'border-t-2 border-t-emerald-500',
    amber: 'border-t-2 border-t-amber-500',
    blue: 'border-t-2 border-t-blue-500',
  };

  const iconBg = {
    navy: 'bg-navy-50 text-navy-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    blue: 'bg-blue-50 text-blue-700',
  };

  const cardClass = `kpi-card cursor-default transition-all duration-200 ${
    alertColors[alert] || `border border-slate-200/80 bg-white shadow-sm ${accentTop[accent] || accentTop.navy}`
  } ${onClick ? 'cursor-pointer hover:shadow-md hover:-translate-y-0.5' : ''}`;

  const TrendIcon =
    trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;
  const trendColor =
    trend === 'up'
      ? 'text-green-600'
      : trend === 'down'
      ? 'text-red-600'
      : 'text-gray-400';

  return (
    <div className={cardClass} onClick={onClick}>
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="text-xs font-semibold text-gray-500 font-family-devanagari leading-tight">
            {titleHindi}
          </div>
          <div className="text-xs text-gray-400">{titleEnglish}</div>
        </div>
        {Icon && (
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ml-2 ${iconBg[accent] || iconBg.navy}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      <div className="mt-2 tabular-nums">
        <span className="text-2xl font-bold text-navy-900 tracking-tight">{value ?? '—'}</span>
        {unit && <span className="text-sm text-gray-500 ml-1">{unit}</span>}
      </div>

      {(subValue || trend) && (
        <div className="flex items-center gap-2 mt-1">
          {trend && trendValue && (
            <div className={`flex items-center gap-1 text-xs font-medium ${trendColor}`}>
              <TrendIcon className="w-3 h-3" />
              <span>{trendValue}</span>
            </div>
          )}
          {subValue && (
            <div className="text-xs text-gray-500">
              {subLabel && `${subLabel}: `}
              {subValue}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
