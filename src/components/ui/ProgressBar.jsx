import React from 'react';

export function ProgressBar({
  value = 0,
  max = 100,
  label,
  labelHindi,
  showPercent = true,
  color = 'navy',
  height = 'h-3',
  animate = true,
}) {
  const pct = Math.min(100, Math.max(0, max > 0 ? (value / max) * 100 : 0));
  
  const colorMap = {
    navy: 'bg-[#2563EB]',
    green: 'bg-[#22C55E]',
    red: 'bg-red-500',
    orange: 'bg-[#EA580C]',
    wheat: 'bg-[#EA580C]',
  };
  const barColor = colorMap[color] || colorMap.navy;

  return (
    <div className="w-full">
      {(label || labelHindi) && (
        <div className="flex items-center justify-between mb-1.5">
          <div>
            {labelHindi && (
              <span className="text-xs font-semibold text-[var(--soft-text)] font-family-devanagari">
                {labelHindi}
              </span>
            )}
            {label && <span className="text-xs text-[var(--soft-muted)] ml-2">{label}</span>}
          </div>
          {showPercent && (
            <span className="text-xs font-bold text-[var(--soft-text)] tabular-nums">{pct.toFixed(1)}%</span>
          )}
        </div>
      )}
      <div className={`w-full bg-[var(--soft-bg)] rounded-full ${height} overflow-hidden shadow-[inset_2px_2px_4px_var(--soft-shadow),inset_-2px_-2px_4px_var(--soft-light)]`}>
        <div
          className={`${barColor} ${height} rounded-full ${animate ? 'transition-all duration-700 motion-reduce:transition-none' : ''}`}
          style={{ width: `${pct}%` }}
          role="progressbar"
          aria-valuenow={value}
          aria-valuemin={0}
          aria-valuemax={max}
        />
      </div>
    </div>
  );
}
