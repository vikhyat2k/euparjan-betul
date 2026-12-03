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
    navy: 'bg-navy-700',
    green: 'bg-green-500',
    red: 'bg-red-500',
    orange: 'bg-orange-500',
    wheat: 'bg-wheat-500',
  };
  const barColor = colorMap[color] || colorMap.navy;

  return (
    <div className="w-full">
      {(label || labelHindi) && (
        <div className="flex items-center justify-between mb-1.5">
          <div>
            {labelHindi && (
              <span className="text-xs font-semibold text-gray-700 font-family-devanagari">
                {labelHindi}
              </span>
            )}
            {label && <span className="text-xs text-gray-500 ml-2">{label}</span>}
          </div>
          {showPercent && (
            <span className="text-xs font-bold text-navy-700">{pct.toFixed(1)}%</span>
          )}
        </div>
      )}
      <div className={`w-full bg-gray-200 rounded-full ${height} overflow-hidden`}>
        <div
          className={`${barColor} ${height} rounded-full ${animate ? 'transition-all duration-700' : ''}`}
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
