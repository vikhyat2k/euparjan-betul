import React, { useState, useEffect } from 'react';
import { Download, Printer, Mail, Loader2, RefreshCw, Search, CheckCircle2 } from 'lucide-react';

import { exportToPDF } from '../../utils/exportUtils.js';
import { fetchScraperStatus, syncScraperOutputs } from '../../utils/scraperSync.js';

export function TopBar({ title, titleHindi, subtitle, exportRef, moduleName, onOpenCommandPalette }) {
  const [isExporting, setIsExporting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [availableCount, setAvailableCount] = useState(0);
  const [syncMessage, setSyncMessage] = useState('');

  useEffect(() => {
    fetchScraperStatus().then((st) => {
      if (Array.isArray(st?.files)) {
        setAvailableCount(st.files.length);
      }
    });
  }, []);

  const handleSync = async () => {
    setIsSyncing(true);
    setSyncMessage('');
    try {
      const { synced } = await syncScraperOutputs({ force: true });
      setSyncMessage(synced.length > 0 ? `Synced ${synced.length}` : 'Up to date');
      if (synced.length > 0) {
        window.dispatchEvent(new CustomEvent('euparjan:data-synced', { detail: { synced } }));
      }
      setTimeout(() => setSyncMessage(''), 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExport = async () => {
    const el = exportRef?.current;
    if (!el) return;

    setIsExporting(true);
    try {
      await exportToPDF(el, moduleName || 'report', title || 'Euparjan Betul Report');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.dispatchEvent(new CustomEvent('euparjan:print'));
  };

  const handleEmail = () => {
    window.dispatchEvent(new CustomEvent('euparjan:email'));
  };

  return (
    <header className="topbar flex items-center justify-between px-6 py-3.5 bg-white/95 backdrop-blur border-b border-gray-200/80 shadow-xs no-print">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-lg font-bold text-navy-900 font-family-devanagari">
            {titleHindi}
          </h1>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            KMS 2026-27
          </span>
        </div>
        {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
      </div>

      <div className="flex items-center gap-2">
        {/* Command Palette Trigger */}
        {onOpenCommandPalette && (
          <button
            onClick={onOpenCommandPalette}
            className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-600 text-xs border border-gray-200 transition-colors"
            title="Quick Search (Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <span>Search centers...</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-gray-200 rounded text-gray-500">
              Ctrl+K
            </kbd>
          </button>
        )}

        {/* One-Click Scraper Sync */}
        <button
          onClick={handleSync}
          disabled={isSyncing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold border border-emerald-200 transition-all disabled:opacity-60"
          title="Auto-ingest latest JSON files from scraper/output/"
        >
          {isSyncing ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : syncMessage ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">
            {isSyncing ? 'Syncing...' : syncMessage || 'Sync Scraper'}
          </span>
          {!syncMessage && availableCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
              {availableCount}
            </span>
          )}
        </button>

        {/* Email - Print Studio & Slot Reports only */}
        {(moduleName === 'printstudio' || moduleName === 'slot') && (
          <button
            onClick={handleEmail}
            className="p-2 rounded-lg bg-navy-50 text-navy-700 hover:bg-navy-100 transition-all border border-navy-100"
            title="Email report"
          >
            <Mail className="w-4 h-4" />
          </button>
        )}

        {/* Print - Generic */}
        <button
          onClick={handlePrint}
          className="p-2 rounded-lg bg-gray-50 text-gray-700 hover:bg-gray-100 transition-all border border-gray-200"
          title="Print page (Ctrl+P)"
        >
          <Printer className="w-4 h-4" />
        </button>

        <button
          onClick={handleExport}
          disabled={isExporting}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-semibold hover:bg-navy-800 transition-all disabled:opacity-70 disabled:cursor-not-allowed shadow-sm"
          title="Export page to PDF"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Processing...</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>PDF Export</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
