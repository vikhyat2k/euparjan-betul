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
    critical: 'border-l-4 border-l-red-600',
    warning: 'border-l-4 border-l-[#EA580C]',
    ok: 'border-l-4 border-l-[#22C55E]',
  };

  const accentTop = {
    navy: 'border-t-2 border-t-[#2563EB]',
    emerald: 'border-t-2 border-t-[#22C55E]',
    amber: 'border-t-2 border-t-[#EA580C]',
    blue: 'border-t-2 border-t-[#2563EB]',
  };

  const iconBg = {
    navy: 'text-[#2563EB] bg-[var(--soft-bg)] shadow-[inset_-3px_-3px_6px_var(--soft-light),inset_3px_3px_6px_var(--soft-shadow)]',
    emerald: 'text-[#15803D] bg-[var(--soft-bg)] shadow-[inset_-3px_-3px_6px_var(--soft-light),inset_3px_3px_6px_var(--soft-shadow)]',
    amber: 'text-[#C2410C] bg-[var(--soft-bg)] shadow-[inset_-3px_-3px_6px_var(--soft-light),inset_3px_3px_6px_var(--soft-shadow)]',
    blue: 'text-[#2563EB] bg-[var(--soft-bg)] shadow-[inset_-3px_-3px_6px_var(--soft-light),inset_3px_3px_6px_var(--soft-shadow)]',
  };

  const cardClass = `kpi-card cursor-default transition-all duration-200 ${
    alertColors[alert] || `${accentTop[accent] || accentTop.navy}`
  } ${onClick ? 'cursor-pointer hover:shadow-[-8px_-8px_18px_var(--soft-light),8px_8px_18px_var(--soft-shadow)] hover:-translate-y-0.5' : ''}`;

  const TrendIcon =
    trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;
  const trendColor =
    trend === 'up'
      ? 'stat--up'
      : trend === 'down'
      ? 'text-red-700'
      : 'text-[var(--soft-muted)]';

  const handleKeyDown = (e) => {
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      className={cardClass}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="text-xs font-semibold text-[var(--soft-text)] font-family-devanagari leading-tight">
            {titleHindi}
          </div>
          <div className="text-xs text-[var(--soft-muted)]">{titleEnglish}</div>
        </div>
        {Icon && (
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ml-2 ${iconBg[accent] || iconBg.navy}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      <div className="mt-2 tabular-nums">
        <span className="text-2xl font-bold text-[var(--soft-text)] tracking-tight">{value ?? '—'}</span>
        {unit && <span className="text-sm text-[var(--soft-muted)] ml-1">{unit}</span>}
      </div>

      {(subValue || trend) && (
        <div className="flex items-center gap-2 mt-1">
          {trend && trendValue && (
            <div className={`flex items-center gap-1 text-xs font-semibold ${trendColor}`}>
              <TrendIcon className="w-3 h-3" />
              <span>{trendValue}</span>
            </div>
          )}
          {subValue && (
            <div className="text-xs text-[var(--soft-muted)]">
              {subLabel && `${subLabel}: `}
              {subValue}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
