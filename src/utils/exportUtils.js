// Export utilities — html2canvas + jsPDF for PDF snapshots

import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

/**
 * Capture a DOM element onto a high-DPI canvas with clean print/export styling.
 */
async function captureElementCanvas(element, { scale = 2, captureWidth = 1320, largerText = false } = {}) {
  const CAPTURE_WIDTH = Math.max(element.scrollWidth, element.offsetWidth, captureWidth);
  let breakPointsPx = [];
  let avoidRangesPx = [];
  let tableHeadersPx = [];

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
    scrollX: 0,
    scrollY: 0,
    width: CAPTURE_WIDTH,
    windowWidth: CAPTURE_WIDTH,
    onclone: (clonedDoc) => {
      const pdfStyle = clonedDoc.createElement('style');
      pdfStyle.textContent = `
        *, *::before, *::after {
          animation: none !important;
          transition: none !important;
        }
        svg {
          flex-shrink: 0 !important;
        }
        .fade-in { opacity: 1 !important; transform: none !important; }
        .pdf-show { display: block !important; }
        .pdf-grid-5 { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; }
        .section-card, .kpi-card {
          background: #ffffff !important;
          border: 1px solid #cbd5e1 !important;
          box-shadow: none !important;
        }
        .well {
          background: #f8fafc !important;
          border: 1px solid #e2e8f0 !important;
          box-shadow: none !important;
        }
        ${largerText ? `
        table th {
          font-size: 14px !important;
          line-height: 1.4 !important;
          padding: 9px 10px !important;
        }
        table td, table td * {
          font-size: 15px !important;
          line-height: 1.45 !important;
        }
        table td {
          padding: 8px 10px !important;
        }
        ` : ''}
      `;
      clonedDoc.head.appendChild(pdfStyle);

      const clonedEl = element.id
        ? clonedDoc.getElementById(element.id)
        : clonedDoc.querySelector('[data-export-target="true"]') || clonedDoc.body;
      if (clonedEl) {
        let ancestor = clonedEl.parentElement;
        while (ancestor && ancestor !== clonedDoc.documentElement) {
          ancestor.style.transform = 'none';
          ancestor.style.overflow = 'visible';
          ancestor.style.height = 'auto';
          ancestor.style.maxHeight = 'none';
          ancestor = ancestor.parentElement;
        }
        clonedEl.style.width = `${CAPTURE_WIDTH}px`;
        clonedEl.style.maxWidth = `${CAPTURE_WIDTH}px`;
        clonedEl.style.height = 'auto';
        clonedEl.style.maxHeight = 'none';
        clonedEl.style.overflow = 'visible';
        if (!clonedEl.classList.contains('smart-print-doc')) {
          clonedEl.style.padding = '12px';
        } else {
          clonedEl.style.padding = '18px 20px';
        }
        clonedEl.style.backgroundColor = '#ffffff';
        clonedEl.style.opacity = '1';
      }

      clonedDoc.querySelectorAll('.pdf-show').forEach((node) => {
        node.classList.remove('hidden');
        node.style.display = 'block';
      });

      clonedDoc.querySelectorAll('.no-pdf, .print\\:hidden').forEach((node) => {
        if (clonedEl && node.contains(clonedEl)) return;
        node.style.display = 'none';
      });

      clonedDoc.querySelectorAll('.overflow-x-auto, .overflow-y-auto, [class*="max-h-"]').forEach((node) => {
        node.style.maxHeight = 'none';
        node.style.height = 'auto';
        node.style.overflow = 'visible';
      });

      clonedDoc.querySelectorAll('.truncate').forEach((node) => {
        node.style.overflow = 'visible';
        node.style.whiteSpace = 'normal';
        node.style.lineHeight = '1.45';
      });

      if (clonedEl) {
        clonedEl.style.color = '#0f172a';
        clonedEl.querySelectorAll('button:not(.no-pdf)').forEach((btn) => {
          btn.style.appearance = 'none';
          btn.style.webkitAppearance = 'none';
          btn.style.overflow = 'visible';
        });
      }

      if (clonedEl) {
        const baseTop = clonedEl.getBoundingClientRect().top;
        const pts = new Set();
        clonedEl
          .querySelectorAll('.section-card, .kpi-card, .pdf-block, .smart-print-avoid-break, table tbody tr, table tfoot')
          .forEach((el) => {
            if (el.classList?.contains('smart-print-screen-only')) return;
            const rect = el.getBoundingClientRect();
            if (rect.height > 0) {
              const topPx = Math.round((rect.top - baseTop) * scale);
              const bottomPx = Math.round((rect.bottom - baseTop) * scale);
              pts.add(bottomPx);
              if (
                el.classList?.contains('smart-print-avoid-break') ||
                el.tagName === 'TFOOT' ||
                el.tagName === 'TR'
              ) {
                avoidRangesPx.push({ topPx, bottomPx });
              }
            }
          });
        breakPointsPx = Array.from(pts).sort((a, b) => a - b);

        // Sort widest ranges first so outer avoid-break cards win over inner rows
        avoidRangesPx.sort((a, b) => (b.bottomPx - b.topPx) - (a.bottomPx - a.topPx));

        tableHeadersPx = [];
        clonedEl.querySelectorAll('table').forEach((table) => {
          const thead = table.querySelector('thead');
          if (!thead) return;
          const tRect = table.getBoundingClientRect();
          const hRect = thead.getBoundingClientRect();
          if (hRect.height > 0 && tRect.height > hRect.height) {
            tableHeadersPx.push({
              topPx: Math.round((hRect.top - baseTop) * scale),
              heightPx: Math.round(hRect.height * scale),
              tableBottomPx: Math.round((tRect.bottom - baseTop) * scale),
            });
          }
        });
      }
    },
  });

  return { canvas, breakPointsPx, avoidRangesPx, tableHeadersPx };
}

/**
 * Resolve PDF layout & chrome options with backward-compatible defaults.
 * @param {boolean|object} options
 */
export function resolvePdfExportOptions(options = false) {
  const opts = typeof options === 'boolean' ? { forceSinglePage: options } : (options || {});
  const rawMargin = opts.marginMm;
  const parsedMargin =
    typeof rawMargin === 'boolean' || rawMargin === null || rawMargin === ''
      ? NaN
      : Number(rawMargin);
  const marginX = Number.isFinite(parsedMargin) && parsedMargin > 0 ? parsedMargin : 8;
  const showFooter = opts.showFooter !== false;
  const rawFooterLabel =
    opts.footerLabel !== undefined && opts.footerLabel !== null
      ? opts.footerLabel
      : 'Euparjan Betul KMS 2026-27';

  return {
    forceSinglePage: Boolean(opts.forceSinglePage),
    orientation: opts.orientation || 'landscape',
    captureWidth: opts.captureWidth || 1320,
    largerText: Boolean(opts.largerText),
    marginX,
    topMargin: marginX,
    skipDefaultHeader: Boolean(opts.skipDefaultHeader),
    showFooter,
    showPageNumbers: opts.showPageNumbers !== false,
    hideTimestamp: Boolean(opts.hideTimestamp),
    safeFooterLabel: String(rawFooterLabel).replace(/[^\x20-\x7E]/g, '').trim(),
    footerMargin: showFooter ? 10 : marginX,
  };
}

/**
 * Build ASCII-safe PDF footer text from enabled segments.
 */
export function buildPdfFooterText({
  safeFooterLabel,
  hideTimestamp,
  showPageNumbers,
  timestampStr,
  pageNumber,
  pageCount,
}) {
  return [
    safeFooterLabel,
    !hideTimestamp ? `Generated: ${timestampStr}` : '',
    showPageNumbers ? `Page ${pageNumber} of ${pageCount}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
}

/**
 * Export a DOM element as an A4 PDF file.
 * @param {HTMLElement} element - The element to capture
 * @param {string} filename - PDF filename (without .pdf)
 * @param {string} title - Optional title to add at top of PDF
 * @param {boolean|object} options - forceSinglePage boolean or layout/chrome options object
 */
export async function exportToPDF(element, filename = 'report', title = '', options = false) {
  if (!element) return;

  const {
    forceSinglePage,
    orientation,
    captureWidth,
    largerText,
    marginX,
    topMargin,
    skipDefaultHeader,
    showFooter,
    showPageNumbers,
    hideTimestamp,
    safeFooterLabel,
    footerMargin,
  } = resolvePdfExportOptions(options);

  const prevScrollTop = element.scrollTop;
  const prevWinX = window.scrollX;
  const prevWinY = window.scrollY;
  const hadAttr = element.hasAttribute('data-export-target');
  if (!element.id && !hadAttr) element.setAttribute('data-export-target', 'true');

  try {
    element.scrollTop = 0;
    window.scrollTo(0, 0);

    const SCALE = 2;
    const { canvas, breakPointsPx, avoidRangesPx = [], tableHeadersPx } = await captureElementCanvas(element, {
      scale: SCALE,
      captureWidth,
      largerText,
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.95);
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const printableWidth = pdfWidth - marginX * 2;
    const imgWidth = canvas.width;
    const imgHeight = canvas.height;
    const ratio = printableWidth / imgWidth;
    const scaledHeight = imgHeight * ratio;

    const generatedAtStr = new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    let yOffset = topMargin;
    const safeTitle = String(title || '').replace(/[^\x20-\x7E]/g, '').trim();
    if (!skipDefaultHeader && safeTitle) {
      const headerY = Math.max(2, topMargin - 2);
      pdf.setFillColor(15, 23, 42);
      pdf.rect(marginX, headerY, printableWidth, 10, 'F');
      pdf.setFontSize(11);
      pdf.setTextColor(255, 255, 255);
      pdf.text(`Euparjan Betul (KMS 2026-27)  |  ${safeTitle}`, marginX + 3, headerY + 6.5);
      pdf.setFontSize(9.5);
      pdf.text(`Date & Time: ${generatedAtStr}`, marginX + printableWidth - 3, headerY + 6.5, { align: 'right' });
      yOffset = headerY + 13;
    }

    const firstPageAvailH = pdfHeight - yOffset - footerMargin;
    const nextPageAvailH = pdfHeight - topMargin - footerMargin;

    if (forceSinglePage || scaledHeight <= firstPageAvailH) {
      const hRatio = firstPageAvailH / imgHeight;
      const finalRatio = forceSinglePage ? Math.min(ratio, hRatio) : ratio;
      const finalWidth = imgWidth * finalRatio;
      const finalHeight = imgHeight * finalRatio;
      const xOffset = (pdfWidth - finalWidth) / 2;
      pdf.addImage(imgData, 'JPEG', xOffset, yOffset, finalWidth, finalHeight, undefined, 'FAST');
    } else {
      let sourceY = 0;
      let pageIndex = 0;

      while (sourceY < imgHeight) {
        const availH = pageIndex === 0 ? firstPageAvailH : nextPageAvailH;
        const activeHeader = pageIndex > 0
          ? tableHeadersPx.find(
              (h) => sourceY >= h.topPx + h.heightPx && sourceY < h.tableBottomPx - 4
            )
          : null;
        const repeatH = activeHeader ? activeHeader.heightPx : 0;
        const maxSlicePx = Math.max(40, Math.floor(availH / ratio) - repeatH);
        const targetEndPx = Math.min(sourceY + maxSlicePx, imgHeight);

        let cutPx = targetEndPx;
        if (targetEndPx < imgHeight) {
          // 1. Snap page break to the last complete section/row boundary within the page
          const minAcceptable = sourceY + Math.floor(maxSlicePx * 0.35);
          const candidate = [...breakPointsPx]
            .reverse()
            .find((pt) => pt <= targetEndPx && pt >= minAcceptable);
          if (candidate) cutPx = candidate;

          // 2. Never cut strictly inside an avoid-break card, tfoot, or table row that fits on one page
          const spanningRange = avoidRangesPx.find(
            (r) =>
              r.topPx > sourceY + 24 &&
              r.topPx < cutPx &&
              r.bottomPx > cutPx &&
              r.bottomPx - r.topPx <= maxSlicePx
          );
          if (spanningRange) {
            cutPx = spanningRange.topPx;
          }
        }

        const sliceHeight = Math.max(1, cutPx - sourceY);
        const totalSliceHeight = repeatH + sliceHeight;
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = imgWidth;
        sliceCanvas.height = totalSliceHeight;
        const ctx = sliceCanvas.getContext('2d');
        if (activeHeader) {
          ctx.drawImage(
            canvas,
            0,
            activeHeader.topPx,
            imgWidth,
            repeatH,
            0,
            0,
            imgWidth,
            repeatH
          );
        }
        ctx.drawImage(canvas, 0, sourceY, imgWidth, sliceHeight, 0, repeatH, imgWidth, sliceHeight);
        const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.95);

        if (pageIndex > 0) {
          pdf.addPage();
        }
        const curY = pageIndex === 0 ? yOffset : topMargin;
        pdf.addImage(sliceData, 'JPEG', marginX, curY, printableWidth, totalSliceHeight * ratio, undefined, 'FAST');

        sourceY = cutPx;
        pageIndex += 1;
      }
    }

    // Add clean footer
    if (showFooter) {
      const pageCount = pdf.internal.getNumberOfPages();
      const footerTimestamp = new Date().toLocaleString('en-IN');
      for (let i = 1; i <= pageCount; i++) {
        pdf.setPage(i);
        pdf.setDrawColor(226, 232, 240);
        pdf.line(marginX, pdfHeight - 8, pdfWidth - marginX, pdfHeight - 8);
        pdf.setFontSize(8);
        pdf.setTextColor(71, 85, 105);
        const footerText = buildPdfFooterText({
          safeFooterLabel,
          hideTimestamp,
          showPageNumbers,
          timestampStr: footerTimestamp,
          pageNumber: i,
          pageCount,
        });
        if (footerText) {
          pdf.text(footerText, marginX, pdfHeight - 4);
        }
      }
    }

    pdf.save(`${filename}_${new Date().toISOString().slice(0, 10)}.pdf`);
    return true;
  } catch (err) {
    console.error('PDF export error:', err);
    return false;
  } finally {
    if (!hadAttr) element.removeAttribute('data-export-target');
    element.scrollTop = prevScrollTop;
    window.scrollTo(prevWinX, prevWinY);
  }
}

/**
 * Export a DOM element as a high-DPI lossless PNG image with header & timestamp footer.
 */
export async function exportToImage(element, filename = 'report', title = '') {
  if (!element) return false;

  const prevScrollTop = element.scrollTop;
  const prevWinX = window.scrollX;
  const prevWinY = window.scrollY;
  const hadAttr = element.hasAttribute('data-export-target');
  if (!element.id && !hadAttr) element.setAttribute('data-export-target', 'true');

  try {
    element.scrollTop = 0;
    window.scrollTo(0, 0);

    const { canvas } = await captureElementCanvas(element, { scale: 2 });
    const headerH = title ? 56 : 0;
    const footerH = 44;
    const pad = 24;

    const out = document.createElement('canvas');
    out.width = canvas.width + pad * 2;
    out.height = canvas.height + headerH + footerH + pad * 2;
    const ctx = out.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);

    if (title) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(pad, pad, canvas.width, headerH - 8);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px Inter, sans-serif';
      const safeTitle = String(title || '').replace(/[^\x20-\x7E]/g, '').trim() || 'Report';
      ctx.fillText(`Euparjan Betul (KMS 2026-27)  |  ${safeTitle}`, pad + 18, pad + 32);
    }

    ctx.drawImage(canvas, pad, pad + headerH);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, out.height - footerH);
    ctx.lineTo(out.width - pad, out.height - footerH);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '18px Inter, sans-serif';
    ctx.fillText(
      `Euparjan Betul KMS 2026-27  |  Generated: ${new Date().toLocaleString('en-IN')}`,
      pad,
      out.height - 14
    );

    const link = document.createElement('a');
    link.download = `${filename}_${new Date().toISOString().slice(0, 10)}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    return true;
  } catch (err) {
    console.error('Image export error:', err);
    return false;
  } finally {
    if (!hadAttr) element.removeAttribute('data-export-target');
    element.scrollTop = prevScrollTop;
    window.scrollTo(prevWinX, prevWinY);
  }
}

/**
 * Print only a specific analytics section using A4 print CSS.
 */
export function printElement(element) {
  if (!element) {
    window.print();
    return;
  }
  element.classList.add('print-target-active');
  document.body.classList.add('printing-single-section');
  const cleanup = () => {
    element.classList.remove('print-target-active');
    document.body.classList.remove('printing-single-section');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1500);
}

/**
 * Remove emojis and special symbols for professional reports.
 */
export function cleanText(text) {
  if (typeof text !== 'string') return text;
  // Remove emojis and common symbols used in the app templates
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '') // Emojis
    .replace(/(?:📊|🔹|🚚|📦|⚠️|✅|🚨|🏗️|🚛|📌|📍|\uFE0F)/gu, '') // Specific multi-codepoint app symbols
    .replace(/\s+/g, ' ') // Normalize spaces
    .trim();
}

/**
 * Specialized PDF export for Comparison Results (Comparative Analysis).
 * Matches the requested "दैनिक परिवहन एवं उठाव तुलनात्मक रिपोर्ट" format.
 */
export async function exportComparisonToPDF(comparisonData, unitLabel = 'Qtl', selectedMetric = 'all') {
  if (!comparisonData || !comparisonData.rows || comparisonData.rows.length === 0) return;

  const { rows, dates } = comparisonData;
  if (dates.length < 2) {
    alert("At least two dates are required for a comparative report.");
    return;
  }

  // We compare the first and the last date in the selection
  const d1 = dates[0];
  const d2 = dates[dates.length - 1];

  // Create a hidden container for the professional table
  const container = document.createElement('div');
  container.style.position = 'absolute';
  container.style.left = '-9999px';
  container.style.top = '-9999px';
  container.style.width = '1400px'; 
  container.style.padding = '40px';
  container.style.backgroundColor = '#ffffff';
  container.style.fontFamily = "'Inter', 'Roboto', 'Arial', sans-serif";

  const showReady = selectedMetric === 'all' || selectedMetric === 'p1';
  const showTrans = selectedMetric === 'all' || selectedMetric === 'p2';
  const showPending = selectedMetric === 'all';
  const metricTag = selectedMetric === 'p1' ? 'Ready/Procured' : selectedMetric === 'p2' ? 'Transported' : 'All Metrics';

  const title = "दैनिक परिवहन एवं उठाव तुलनात्मक रिपोर्ट (DAILY PROGRESS REPORT)";
  const subtitle = `District: Betul (KMS 2026-27) | Unit: ${unitLabel} | View: ${metricTag} | Report Date: ${d2}`;

  let html = `
    <div style="margin-bottom: 25px; text-align: center; border-bottom: 3px solid #000000; padding-bottom: 15px;">
      <h1 style="margin: 0; color: #000000; font-size: 24px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">${title}</h1>
      <p style="margin: 8px 0 0; color: #000000; font-size: 15px; font-weight: 700;">${subtitle}</p>
    </div>
    <table style="width: 100%; border-collapse: collapse; font-size: 10px; color: #000000; border: 2px solid #000000;">
      <thead>
        <tr style="background-color: #000000; color: #ffffff;">
          <th rowspan="2" style="border: 1px solid #000000; padding: 12px 5px; text-align: center; width: 40px;">S.No.</th>
          <th rowspan="2" style="border: 1px solid #000000; padding: 12px 8px; text-align: left; min-width: 180px;">Center Name (ID)</th>
          ${showReady ? '<th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #1a1a1a;">Ready/Procured (खरीदी)</th>' : ''}
          ${showTrans ? '<th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #222222;">Transported (परिवहन)</th>' : ''}
          ${showPending ? '<th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #1a1a1a;">Pending (शेष)</th>' : ''}
        </tr>
        <tr style="background-color: #333333; color: #ffffff; font-size: 9px;">
          ${showReady ? `<th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>` : ''}
          ${showTrans ? `<th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>` : ''}
          ${showPending ? `<th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th><th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>` : ''}
        </tr>
      </thead>
      <tbody>
  `;

  const getDiffColor = (val, type) => {
    if (val === 0) return 'transparent';
    if (type === 'pending') {
      return val < 0 ? '#dcfce7' : '#fee2e2'; // Green if pending decreased, Red if increased
    }
    return val > 0 ? '#dcfce7' : '#fee2e2'; // Green if ready/trans increased, Red if decreased
  };

  const unitScale = unitLabel === 'MT' ? 0.1 : 1;

  rows.forEach((r, idx) => {
    const p1_d1 = (r.metricsByDate[d1]?.p1 || 0) * unitScale;
    const p1_d2 = (r.metricsByDate[d2]?.p1 || 0) * unitScale;
    const p1_diff = p1_d2 - p1_d1;

    const p2_d1 = (r.metricsByDate[d1]?.p2 || 0) * unitScale;
    const p2_d2 = (r.metricsByDate[d2]?.p2 || 0) * unitScale;
    const p2_diff = p2_d2 - p2_d1;

    const p3_d1 = (r.metricsByDate[d1]?.p3 || 0) * unitScale;
    const p3_d2 = (r.metricsByDate[d2]?.p3 || 0) * unitScale;
    const p3_diff = p3_d2 - p3_d1;

    html += `
      <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f9f9f9'};">
        <td style="border: 1px solid #000000; padding: 8px 4px; text-align: center; font-family: monospace; font-weight: bold;">${idx + 1}</td>
        <td style="border: 1px solid #000000; padding: 8px; font-weight: 700;">
          <div style="font-size: 11px;">${cleanText(r.name)}</div>
          <div style="font-size: 8px; color: #666666; font-weight: normal; margin-top: 2px;">Code: ${r.pcId}</div>
        </td>
        
        ${showReady ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p1_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p1_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p1_diff, 'ready')}">${p1_diff >= 0 ? '+' : ''}${p1_diff.toFixed(2)}</td>` : ''}
        ${showTrans ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p2_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p2_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p2_diff, 'trans')}">${p2_diff >= 0 ? '+' : ''}${p2_diff.toFixed(2)}</td>` : ''}
        ${showPending ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p3_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p3_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p3_diff, 'pending')}">${p3_diff >= 0 ? '+' : ''}${p3_diff.toFixed(2)}</td>` : ''}
      </tr>
    `;
  });

  // Totals
  const t_p1_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p1 || 0) * unitScale, 0);
  const t_p1_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p1 || 0) * unitScale, 0);
  const t_p2_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p2 || 0) * unitScale, 0);
  const t_p2_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p2 || 0) * unitScale, 0);
  const t_p3_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p3 || 0) * unitScale, 0);
  const t_p3_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p3 || 0) * unitScale, 0);

  html += `
      </tbody>
      <tfoot style="background-color: #f0f0f0; font-weight: 900;">
        <tr>
          <td colspan="2" style="border: 1px solid #000000; padding: 12px 8px; text-align: right; text-transform: uppercase;">District Total:</td>
          ${showReady ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p1_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p1_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p1_d2 - t_p1_d1, 'ready')}">${(t_p1_d2 - t_p1_d1).toFixed(2)}</td>` : ''}
          ${showTrans ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p2_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p2_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p2_d2 - t_p2_d1, 'trans')}">${(t_p2_d2 - t_p2_d1).toFixed(2)}</td>` : ''}
          ${showPending ? `<td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p3_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p3_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p3_d2 - t_p3_d1, 'pending')}">${(t_p3_d2 - t_p3_d1).toFixed(2)}</td>` : ''}
        </tr>
      </tfoot>
    </table>
    <div style="margin-top: 25px; font-size: 11px; color: #000000; border-top: 2px solid #000000; padding-top: 15px; display: flex; justify-content: space-between; font-weight: 600;">
      <div>This is an electronically generated progress comparison report for Betul District. Difference values indicate daily growth.</div>
      <div style="text-align: right; border-top: 1px solid #000; padding-top: 5px; min-width: 150px;">Verified Official Report</div>
    </div>
  `;

  container.innerHTML = html;
  document.body.appendChild(container);

  try {
    const success = await exportToPDF(container, `Comparative_Report_${d2.replace(/\//g, '-')}`, '', true);
    return success;
  } finally {
    document.body.removeChild(container);
  }
}

/**
 * Export a DOM element as a PNG image.
 */
export async function exportToPNG(element, filename = 'report') {
  if (!element) return;
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
    });
    const link = document.createElement('a');
    link.download = `${filename}_${new Date().toISOString().slice(0, 10)}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    return true;
  } catch (err) {
    console.error('PNG export error:', err);
    return false;
  }
}

function sanitizeExcelText(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function extractCellValue(cell) {
  const text = (cell?.innerText ?? cell?.textContent ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' | ');
  if (!text) return '';
  // Convert clean single-value numeric strings (e.g. "2,863.72", "409", "-15.92") to Excel numbers
  const stripped = text.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?$/.test(stripped)) {
    const n = Number(stripped);
    if (Number.isFinite(n)) return n;
  }
  return sanitizeExcelText(text);
}

function tableToSheetMatrix(table) {
  const rows = [];
  const sectionOrder = [
    ...table.querySelectorAll('thead > tr'),
    ...table.querySelectorAll('tbody > tr'),
    ...table.querySelectorAll('tfoot > tr'),
  ];
  for (const tr of sectionOrder) {
    const rowVals = [];
    for (const cell of tr.children) {
      if (cell.tagName !== 'TH' && cell.tagName !== 'TD') continue;
      const val = extractCellValue(cell);
      const span = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1);
      rowVals.push(val);
      for (let i = 1; i < span; i++) rowVals.push('');
    }
    if (rowVals.some((v) => v !== '')) rows.push(rowVals);
  }
  if (rows.length === 0) return [];
  // Normalize width and drop completely empty trailing/spacer columns (e.g. chevron icon col)
  const maxCols = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    const copy = r.slice();
    while (copy.length < maxCols) copy.push('');
    return copy;
  });
  const keepCols = [];
  for (let c = 0; c < maxCols; c++) {
    if (padded.some((r) => r[c] !== '')) keepCols.push(c);
  }
  return padded.map((r) => keepCols.map((c) => r[c]));
}

/**
 * Export table(s) inside a DOM element to an .xlsx workbook via SheetJS.
 */
export async function exportElementToExcel(element, filename = 'report', title = '') {
  if (!element) return false;
  try {
    const tables = element.tagName === 'TABLE'
      ? [element]
      : Array.from(element.querySelectorAll('table')).filter(
          (t) => !t.closest('.no-pdf') && t.offsetParent !== null
        );
    const activeTables = tables.length > 0
      ? tables
      : Array.from(element.querySelectorAll('table')).filter((t) => !t.closest('.no-pdf'));

    if (activeTables.length === 0) {
      alert('No table found to export as Excel.');
      return false;
    }

    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const baseSheetName = String(title || filename || 'Report')
      .replace(/[:\\/?*[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28) || 'Report';

    let sheetCount = 0;
    activeTables.forEach((table, idx) => {
      const matrix = tableToSheetMatrix(table);
      if (matrix.length === 0) return;
      const ws = XLSX.utils.aoa_to_sheet(matrix);
      const colCount = matrix[0]?.length || 0;
      ws['!cols'] = Array.from({ length: colCount }, (_, c) => {
        let maxLen = 8;
        for (let r = 0; r < matrix.length; r++) {
          const len = String(matrix[r][c] ?? '').length;
          if (len > maxLen) maxLen = len;
        }
        return { wch: Math.min(44, maxLen + 2) };
      });
      const sheetName = (activeTables.length === 1 ? baseSheetName : `${baseSheetName} ${idx + 1}`).slice(0, 31);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      sheetCount++;
    });

    if (sheetCount === 0) {
      alert('No rows found to export as Excel.');
      return false;
    }

    const safeFile = String(filename || 'report').replace(/[^a-z0-9_-]/gi, '_');
    XLSX.writeFile(wb, `${safeFile}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    return true;
  } catch (err) {
    console.error('Excel export error:', err);
    return false;
  }
}
