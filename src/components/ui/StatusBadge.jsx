import React from 'react';

const LEVEL_STYLES = {
  critical: 'bg-red-100 text-red-800 border border-red-200',
  warning: 'bg-orange-100 text-orange-800 border border-orange-200',
  ok: 'bg-green-100 text-green-800 border border-green-200',
  info: 'bg-blue-100 text-blue-800 border border-blue-200',
  anomaly: 'bg-yellow-100 text-yellow-800 border border-yellow-200',
};

const LEVEL_EMOJIS = {
  critical: '🔴',
  warning: '🟠',
  ok: '🟢',
  info: '🔵',
  anomaly: '🟡',
};

const LEVEL_LABELS = {
  critical: 'CRITICAL',
  warning: 'WARNING',
  ok: 'OK',
  info: 'INFO',
  anomaly: 'ANOMALY',
};

export function StatusBadge({ level = 'ok', label, showEmoji = true, size = 'sm' }) {
  const styles = LEVEL_STYLES[level] || LEVEL_STYLES.info;
  const emoji = LEVEL_EMOJIS[level] || '⚪';
  const text = label || LEVEL_LABELS[level] || level;

  const sizeClass = size === 'xs' ? 'text-xs px-1.5 py-0.5' : 'text-xs px-2 py-1';

  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap ${styles} ${sizeClass}`}>
      {showEmoji && <span>{emoji}</span>}
      <span>{text}</span>
    </span>
  );
}

// Row background class for table rows
export function getRowClass(level) {
  const classes = {
    critical: 'row-critical',
    warning: 'row-warning',
    ok: '',
    info: 'row-info',
    anomaly: 'row-anomaly',
  };
  return classes[level] || '';
}
