import React, { useState } from 'react';
import { X, AlertTriangle } from 'lucide-react';

const LEVEL_STYLES = {
  critical: 'bg-red-600 text-white border-red-700',
  warning: 'bg-orange-500 text-white border-orange-600',
  info: 'bg-blue-600 text-white border-blue-700',
};

/**
 * Dismissible alert banner for critical/warning alerts at top of dashboard.
 */
export function AlertBanner({ level = 'critical', message, messageHindi, onDismiss }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const styles = LEVEL_STYLES[level] || LEVEL_STYLES.info;
  const emoji = level === 'critical' ? '🔴' : level === 'warning' ? '🟠' : '🔵';

  const handleDismiss = () => {
    setDismissed(true);
    onDismiss?.();
  };

  return (
    <div
      className={`flex items-start gap-3 px-4 py-3 rounded-lg border ${styles} fade-in`}
      role="alert"
    >
      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        {messageHindi && (
          <div className="font-semibold text-sm font-family-devanagari">{messageHindi}</div>
        )}
        {message && <div className="text-sm opacity-90">{message}</div>}
      </div>
      <button
        onClick={handleDismiss}
        className="flex-shrink-0 w-5 h-5 rounded flex items-center justify-center hover:bg-white/20 transition-colors"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
