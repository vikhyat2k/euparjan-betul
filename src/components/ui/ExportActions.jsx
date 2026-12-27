import React, { useState } from 'react';
import { FileText, Image as ImageIcon, FileSpreadsheet, Printer, Loader2 } from 'lucide-react';
import { exportToPDF, exportToImage, exportElementToExcel, printElement } from '../../utils/exportUtils.js';

/**
 * Compact per-section export toolbar: A4 PDF, lossless PNG Image, Excel (.xlsx), and A4 Print.
 */
export function ExportActions({
  targetRef,
  filename = 'analytics',
  title = 'Analytics Report',
  orientation = 'landscape',
  onExportExcel = null,
}) {
  const [busy, setBusy] = useState(null); // 'pdf' | 'png' | 'xlsx' | null

  const handlePDF = async (e) => {
    e.stopPropagation();
    const el = targetRef?.current;
    if (!el || busy) return;
    setBusy('pdf');
    try {
      await exportToPDF(el, filename, title, { orientation });
    } finally {
      setBusy(null);
    }
  };

  const handleImage = async (e) => {
    e.stopPropagation();
    const el = targetRef?.current;
    if (!el || busy) return;
    setBusy('png');
    try {
      await exportToImage(el, filename, title);
    } finally {
      setBusy(null);
    }
  };

  const handleExcel = async (e) => {
    e.stopPropagation();
    if (busy) return;
    setBusy('xlsx');
    try {
      if (typeof onExportExcel === 'function') {
        await onExportExcel();
      } else {
        const el = targetRef?.current;
        if (!el) return;
        await exportElementToExcel(el, filename, title);
      }
    } finally {
      setBusy(null);
    }
  };

  const handlePrint = (e) => {
    e.stopPropagation();
    printElement(targetRef?.current);
  };

  return (
    <div className="no-pdf print:hidden inline-flex items-center gap-1 rounded-lg bg-slate-100/90 p-0.5 border border-slate-200">
      <button
        type="button"
        onClick={handlePDF}
        disabled={Boolean(busy)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-[#1D4ED8] hover:bg-white transition-colors disabled:opacity-60"
        title="Export this section as A4 PDF"
        aria-label={`Export ${title} as PDF`}
      >
        {busy === 'pdf' ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
        <span>PDF</span>
      </button>
      <button
        type="button"
        onClick={handleImage}
        disabled={Boolean(busy)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-[#15803D] hover:bg-white transition-colors disabled:opacity-60"
        title="Export this section as PNG Image"
        aria-label={`Export ${title} as Image`}
      >
        {busy === 'png' ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImageIcon className="w-3 h-3" />}
        <span>PNG</span>
      </button>
      <button
        type="button"
        onClick={handleExcel}
        disabled={Boolean(busy)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-[#166534] hover:bg-white transition-colors disabled:opacity-60"
        title="Export this section as Excel (.xlsx)"
        aria-label={`Export ${title} as Excel`}
      >
        {busy === 'xlsx' ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileSpreadsheet className="w-3 h-3" />}
        <span>Excel</span>
      </button>
      <button
        type="button"
        onClick={handlePrint}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-700 hover:bg-white transition-colors"
        title="Print this section (A4)"
        aria-label={`Print ${title}`}
      >
        <Printer className="w-3 h-3" />
      </button>
    </div>
  );
}
