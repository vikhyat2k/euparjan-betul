import React, { useState, useEffect } from 'react';
import { Download, Printer, Mail, Loader2, RefreshCw, Search, CheckCircle2, Image as ImageIcon, ArrowLeft } from 'lucide-react';

import { exportToPDF, exportToImage } from '../../utils/exportUtils.js';
import { fetchScraperStatus, syncScraperOutputs } from '../../utils/scraperSync.js';

export function TopBar({ title, titleHindi, subtitle, exportRef, moduleName, onOpenCommandPalette, canGoBack = false, onBack }) {
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingImage, setIsExportingImage] = useState(false);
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
      await exportToPDF(el, moduleName || 'report', title || 'Euparjan Betul Report', { orientation: 'landscape' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportImage = async () => {
    const el = exportRef?.current;
    if (!el) return;

    setIsExportingImage(true);
    try {
      await exportToImage(el, moduleName || 'report', title || 'Euparjan Betul Report');
    } finally {
      setIsExportingImage(false);
    }
  };

  const handlePrint = () => {
    if (moduleName === 'printstudio') {
      window.dispatchEvent(new CustomEvent('euparjan:print'));
    } else {
      window.print();
    }
  };

  const handleEmail = () => {
    window.dispatchEvent(new CustomEvent('euparjan:email'));
  };

  return (
    <header className="topbar flex items-center justify-between px-6 py-3.5 bg-[var(--soft-bg)]/95 backdrop-blur border-b border-[var(--soft-shadow)]/70 shadow-[0_4px_12px_rgba(209,217,230,0.55)] no-print">
      <div className="flex items-center gap-3 min-w-0">
        {canGoBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            title="Go back to previous view"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--soft-bg)] text-[var(--soft-text)] hover:text-[#2563EB] text-xs font-semibold border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] transition-all duration-200 flex-shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back</span>
          </button>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-[var(--soft-text)] font-family-devanagari truncate">
              {titleHindi}
            </h1>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100/80 text-[#C2410C] border border-amber-300/60 flex-shrink-0">
              KMS 2026-27
            </span>
          </div>
          {subtitle && <p className="text-xs text-[var(--soft-muted)] mt-0.5 truncate">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {/* Command Palette Trigger */}
        {onOpenCommandPalette && (
          <button
            onClick={onOpenCommandPalette}
            className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--soft-bg)] text-[var(--soft-muted)] text-xs border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:text-[var(--soft-text)] transition-all duration-200"
            title="Quick Search (Ctrl+K)"
            aria-label="Quick Search"
          >
            <Search className="w-3.5 h-3.5 text-[var(--soft-blue)]" />
            <span>Search centers...</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-[var(--soft-bg)] border border-[var(--soft-shadow)] rounded text-[var(--soft-muted)]">
              Ctrl+K
            </kbd>
          </button>
        )}

        {/* One-Click Scraper Sync */}
        <button
          onClick={handleSync}
          disabled={isSyncing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--soft-bg)] text-[var(--soft-green-text)] text-xs font-semibold border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:shadow-[-4px_-4px_10px_var(--soft-light),4px_4px_10px_var(--soft-shadow)] transition-all duration-200 disabled:opacity-60"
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
            className="p-2 rounded-xl bg-[var(--soft-bg)] text-[var(--soft-blue)] border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:-translate-y-0.5 transition-all duration-200"
            title="Email report"
            aria-label="Email report"
          >
            <Mail className="w-4 h-4" />
          </button>
        )}

        {/* Print - Generic */}
        <button
          onClick={handlePrint}
          className="p-2 rounded-xl bg-[var(--soft-bg)] text-[var(--soft-text)] border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:-translate-y-0.5 transition-all duration-200"
          title="Print page (Ctrl+P)"
          aria-label="Print page"
        >
          <Printer className="w-4 h-4" />
        </button>

        <button
          onClick={handleExportImage}
          disabled={isExportingImage}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--soft-bg)] text-[#15803D] text-xs font-semibold border border-[rgba(209,217,230,0.65)] shadow-[-3px_-3px_7px_var(--soft-light),3px_3px_7px_var(--soft-shadow)] hover:-translate-y-0.5 transition-all duration-200 disabled:opacity-60"
          title="Export page as high-res PNG image"
          aria-label="Export PNG image"
        >
          {isExportingImage ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImageIcon className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">{isExportingImage ? 'Saving...' : 'PNG'}</span>
        </button>

        <button
          onClick={handleExport}
          disabled={isExporting}
          className="button flex items-center gap-2 !px-3.5 !py-1.5 text-xs disabled:opacity-70 disabled:cursor-not-allowed"
          title="Export page to A4 PDF"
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
