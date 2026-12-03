// Export utilities — html2canvas + jsPDF for PDF snapshots

import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

/**
 * Export a DOM element as a PDF file.
 * @param {HTMLElement} element - The element to capture
 * @param {string} filename - PDF filename (without .pdf)
 * @param {string} title - Optional title to add at top of PDF
 * @param {boolean} forceSinglePage - If true, scales content to fit one page
 */
export async function exportToPDF(element, filename = 'report', title = '', forceSinglePage = false) {
  if (!element) return;

  try {
    const canvas = await html2canvas(element, {
      scale: 2, // Scale 2 is sufficient for high-quality A4 printing
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
    });

    // Use JPEG with 0.8 quality for significantly smaller file size compared to PNG
    const imgData = canvas.toDataURL('image/jpeg', 0.8);
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true, // Enable internal PDF compression
    });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = canvas.width;
    const imgHeight = canvas.height;

    // Scale to fit page width
    const ratio = pdfWidth / imgWidth;
    const scaledHeight = imgHeight * ratio;

    let yOffset = 0;
    if (title) {
      pdf.setFontSize(14);
      pdf.setTextColor(0, 0, 0); // Pure black
      pdf.text(title, 10, 15);
      yOffset = 20;
    }

    const availableHeight = pdfHeight - yOffset - 10; // 10mm margin for footer

    if (forceSinglePage || scaledHeight <= availableHeight) {
      // If forcing single page, we might need to adjust the ratio to fit height too
      const hRatio = availableHeight / imgHeight;
      const finalRatio = forceSinglePage ? Math.min(ratio, hRatio) : ratio;
      const finalWidth = imgWidth * finalRatio;
      const finalHeight = imgHeight * finalRatio;
      
      // Center horizontally
      const xOffset = (pdfWidth - finalWidth) / 2;
      
      pdf.addImage(imgData, 'JPEG', xOffset, yOffset, finalWidth, finalHeight, undefined, 'FAST');
    } else {
      // Multi-page logic
      let sourceY = 0;
      while (sourceY < imgHeight) {
        const sliceHeight = Math.min((availableHeight / ratio), imgHeight - sourceY);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = imgWidth;
        sliceCanvas.height = sliceHeight;
        const ctx = sliceCanvas.getContext('2d');
        ctx.drawImage(canvas, 0, sourceY, imgWidth, sliceHeight, 0, 0, imgWidth, sliceHeight);
        const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.8);
        if (sourceY > 0) {
          pdf.addPage();
          yOffset = 10;
        }
        pdf.addImage(sliceData, 'JPEG', 0, yOffset, pdfWidth, sliceHeight * ratio, undefined, 'FAST');
        sourceY += sliceHeight;
      }
    }

    // Add footer
    const pageCount = pdf.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      pdf.setPage(i);
      pdf.setFontSize(8);
      pdf.setTextColor(0); // Pure black
      pdf.text(
        `Euparjan Betul KMS 2026-27 | ${new Date().toLocaleString('en-IN')} | Page ${i} of ${pageCount}`,
        10,
        pdfHeight - 5
      );
    }

    pdf.save(`${filename}_${new Date().toISOString().slice(0, 10)}.pdf`);
    return true;
  } catch (err) {
    console.error('PDF export error:', err);
    return false;
  }
}

/**
 * Remove emojis and special symbols for professional reports.
 */
export function cleanText(text) {
  if (typeof text !== 'string') return text;
  // Remove emojis and common symbols used in the app templates
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '') // Emojis
    .replace(/[📊🔹🚚📦⚠️✅🚨🏗️🚛📌📌📍]/g, '') // Specific app symbols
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

  const title = "दैनिक परिवहन एवं उठाव तुलनात्मक रिपोर्ट (DAILY PROGRESS REPORT)";
  const subtitle = `District: Betul (KMS 2026-27) | Unit: ${unitLabel} | Report Date: ${d2}`;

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
          <th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #1a1a1a;">Ready/Procured (खरीदी)</th>
          <th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #222222;">Transported (परिवहन)</th>
          <th colspan="3" style="border: 1px solid #000000; padding: 8px; text-align: center; background-color: #1a1a1a;">Pending (शेष)</th>
        </tr>
        <tr style="background-color: #333333; color: #ffffff; font-size: 9px;">
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d1}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">${d2}</th>
          <th style="border: 1px solid #000000; padding: 6px; text-align: center; width: 80px;">Diff</th>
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

  rows.forEach((r, idx) => {
    const p1_d1 = r.metricsByDate[d1]?.p1 || 0;
    const p1_d2 = r.metricsByDate[d2]?.p1 || 0;
    const p1_diff = p1_d2 - p1_d1;

    const p2_d1 = r.metricsByDate[d1]?.p2 || 0;
    const p2_d2 = r.metricsByDate[d2]?.p2 || 0;
    const p2_diff = p2_d2 - p2_d1;

    const p3_d1 = r.metricsByDate[d1]?.p3 || 0;
    const p3_d2 = r.metricsByDate[d2]?.p3 || 0;
    const p3_diff = p3_d2 - p3_d1;

    html += `
      <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f9f9f9'};">
        <td style="border: 1px solid #000000; padding: 8px 4px; text-align: center; font-family: monospace; font-weight: bold;">${idx + 1}</td>
        <td style="border: 1px solid #000000; padding: 8px; font-weight: 700;">
          <div style="font-size: 11px;">${cleanText(r.name)}</div>
          <div style="font-size: 8px; color: #666666; font-weight: normal; margin-top: 2px;">Code: ${r.pcId}</div>
        </td>
        
        <!-- Ready/Procured -->
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p1_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p1_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p1_diff, 'ready')}">${p1_diff >= 0 ? '+' : ''}${p1_diff.toFixed(2)}</td>
        
        <!-- Transported -->
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p2_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p2_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p2_diff, 'trans')}">${p2_diff >= 0 ? '+' : ''}${p2_diff.toFixed(2)}</td>
        
        <!-- Pending -->
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p3_d1.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${p3_d2.toFixed(2)}</td>
        <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; font-weight: bold; background-color: ${getDiffColor(p3_diff, 'pending')}">${p3_diff >= 0 ? '+' : ''}${p3_diff.toFixed(2)}</td>
      </tr>
    `;
  });

  // Totals
  const t_p1_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p1 || 0), 0);
  const t_p1_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p1 || 0), 0);
  const t_p2_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p2 || 0), 0);
  const t_p2_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p2 || 0), 0);
  const t_p3_d1 = rows.reduce((s, r) => s + (r.metricsByDate[d1]?.p3 || 0), 0);
  const t_p3_d2 = rows.reduce((s, r) => s + (r.metricsByDate[d2]?.p3 || 0), 0);

  html += `
      </tbody>
      <tfoot style="background-color: #f0f0f0; font-weight: 900;">
        <tr>
          <td colspan="2" style="border: 1px solid #000000; padding: 12px 8px; text-align: right; text-transform: uppercase;">District Total:</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p1_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p1_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p1_d2 - t_p1_d1, 'ready')}">${(t_p1_d2 - t_p1_d1).toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p2_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p2_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p2_d2 - t_p2_d1, 'trans')}">${(t_p2_d2 - t_p2_d1).toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p3_d1.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace;">${t_p3_d2.toFixed(2)}</td>
          <td style="border: 1px solid #000000; padding: 8px; text-align: right; font-family: monospace; background-color: ${getDiffColor(t_p3_d2 - t_p3_d1, 'pending')}">${(t_p3_d2 - t_p3_d1).toFixed(2)}</td>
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
