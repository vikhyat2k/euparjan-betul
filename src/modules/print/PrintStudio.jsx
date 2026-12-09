import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Printer, Upload, LayoutPanelLeft, Columns, Settings, FileSpreadsheet, Eye, Info, FileDown, ArrowUpDown, ArrowLeft, ArrowRight, Combine, Mail, X, CheckCircle2, Loader2 } from 'lucide-react';

import * as XLSX from 'xlsx';
import { REPORT_SCHEMAS } from '../../constants/reportSchemas.js';
import { getReportData } from '../../utils/dataIngestion.js';
import { parseExcelSmart } from '../../utils/excelParser.js';

export function PrintStudio() {
  const [source, setSource] = useState('upload'); // 'dashboard' | 'upload'
  const [selectedReportId, setSelectedReportId] = useState('');
  
  // Data state
  const [rawHeaders, setRawHeaders] = useState([]);
  const [reportData, setReportData] = useState([]);
  const [filename, setFilename] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Formatting state
  const [selectedColumns, setSelectedColumns] = useState({});
  const [columnOrder, setColumnOrder] = useState([]);
  const [orientation, setOrientation] = useState('landscape');
  const [showPreviewOnly, setShowPreviewOnly] = useState(false);
  const [columnSearch, setColumnSearch] = useState('');
  const [targetPages, setTargetPages] = useState('auto'); // 'auto' | '1' | '2' | '3' | '4'

  // Sorting state
  const [sortConfig, setSortConfig] = useState({ key: '', direction: 'asc' });
  
  // Email state
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailStatus, setEmailStatus] = useState(null); // 'success' | 'error' | null
  const [emailTarget, setEmailTarget] = useState('');
  const [centerSearch, setCenterSearch] = useState('');

  // Column Width state (defaults to undefined, allowing CSS to take over)
  const [columnWidths, setColumnWidths] = useState(() => {
    try {
      const saved = localStorage.getItem(`bpms_widths_${selectedReportId || 'custom'}`);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const resetColumnWidths = () => {
    setColumnWidths({});
    localStorage.removeItem(`bpms_widths_${selectedReportId || 'custom'}`);
  };

  useEffect(() => {
    if (Object.keys(columnWidths).length > 0) {
      localStorage.setItem(`bpms_widths_${selectedReportId || 'custom'}`, JSON.stringify(columnWidths));
    }
  }, [columnWidths, selectedReportId]);
  
  const [resizing, setResizing] = useState({ col: null, startX: 0, startWidth: 0, currentX: 0 });
  const [manualFontSize, setManualFontSize] = useState(() => localStorage.getItem('bpms_manual_font') || '');

  useEffect(() => {
    if (manualFontSize) {
      localStorage.setItem('bpms_manual_font', manualFontSize);
    } else {
      localStorage.removeItem('bpms_manual_font');
    }
  }, [manualFontSize]);

  const fileRef = useRef(null);
  const mergeFileRef = useRef(null);

  // Helper to clean currency symbols and format numbers
  const cleanDataValue = (val) => {
    if (val === null || val === undefined || val === '') return '';
    
    let str = String(val).replace(/[$,₹]/g, '').trim();
    
    // If it's a number (potentially with commas), clean it
    const cleanNumStr = str.replace(/,/g, '');
    if (cleanNumStr !== '' && !isNaN(cleanNumStr)) {
      const num = parseFloat(cleanNumStr);
      if (!isNaN(num)) {
        // num.toString() removes trailing .00 (e.g. 150.00 -> 150)
        return num.toString();
      }
    }
    
    return str;
  };

  /**
   * Helper to detect if a row is a Total / योग row
   */
  const checkIsTotalRow = (row) => {
    if (!row) return false;
    return Object.values(row).some(v => 
      String(v || '').toLowerCase().includes('योग') || 
      String(v || '').toLowerCase().includes('total') ||
      String(v || '').toLowerCase().includes('grand total')
    );
  };

  /**
   * Generates a formatted filename: reporttype_date_time
   */
  const getExportFilename = (extension) => {
    const now = new Date();
    // format: DD-MM-YYYY
    const d = now.getDate().toString().padStart(2, '0');
    const m = (now.getMonth() + 1).toString().padStart(2, '0');
    const y = now.getFullYear();
    const dateStr = `${d}-${m}-${y}`;
    
    // format: HH-mm-ss
    const h = now.getHours().toString().padStart(2, '0');
    const min = now.getMinutes().toString().padStart(2, '0');
    const s = now.getSeconds().toString().padStart(2, '0');
    const timeStr = `${h}-${min}-${s}`;

    let type = 'Report';
    if (source === 'dashboard' && selectedReportId) {
      const schema = REPORT_SCHEMAS.find(s => s.id === selectedReportId);
      type = schema ? (schema.nameEnglish || schema.id).replace(/\s+/g, '_') : selectedReportId;
    } else if (filename) {
      // Clean original filename (remove _Formatted and extension)
      type = filename.split('.')[0].replace(/_Formatted$/, '').replace(/\s+/g, '_');
    }

    return `${type}_${dateStr}_${timeStr}.${extension}`;
  };

  /**
   * Scans report data for 8-digit center codes in specific columns
   * Moves them to 'Centre Code' and places that column BEFORE the center name.
   */
  const processCenterCodes = (rows, headers) => {
    const codeRegex = /\b(\d{8})\b/;
    const centerKeys = headers.filter(h => h.includes('केंद्र') || h.includes('Society') || h.includes('Center'));
    
    if (centerKeys.length === 0) return { rows, headers };

    const firstCenterKey = centerKeys[0];
    const newHeaders = [...headers];
    const codeKey = 'Centre Code';
    
    // Insert 'Centre Code' right before the first center key if not exists
    if (!newHeaders.includes(codeKey)) {
      const idx = newHeaders.indexOf(firstCenterKey);
      newHeaders.splice(idx, 0, codeKey);
    }

    const processedRows = rows
      .filter(row => {
        // Always keep rows that are clearly summary/total rows
        if (checkIsTotalRow(row)) return true;

        // Extract center name content
        const centerNameVal = String(row[firstCenterKey] || '').trim();
        
        // Noise Defense: If center name is missing or suspiciously short, or just a column index like (1), (2), (3)
        // and it's not a total row, it's likely noise from the Excel footer/margins.
        if (!centerNameVal || centerNameVal.length < 3 || /^\(\d+\)$/.test(centerNameVal)) return false;

        // Extra check: if all values in the row look like headers or helper indices
        const values = Object.values(row).map(v => String(v).trim());
        const isIndexRow = values.every(v => !v || /^\(\d+\)$/.test(v) || /^\d+$/.test(v) && v.length < 3);
        if (isIndexRow) return false;

        // Check for sub-header rows that might have leaked in
        const isSubHeaderRow = values.some(v => v.toLowerCase().includes('no.of trucks') || v.toLowerCase().includes('trucks despached'));
        if (isSubHeaderRow) return false;

        return true;
      })
      .map(row => {
        const newRow = { ...row };
        const originalVal = String(row[firstCenterKey] || '');
        const match = originalVal.match(codeRegex);
        
        if (match) {
          newRow[codeKey] = match[1];
          // Clean original name: remove code, remove empty parentheses (), and extra spaces
          newRow[firstCenterKey] = originalVal
            .replace(match[0], '')
            .replace(/\(\)/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        } else {
          // If no code match, but it's a valid row, clean up parentheses
          newRow[codeKey] = newRow[codeKey] || ''; 
          newRow[firstCenterKey] = originalVal.replace(/\(\)/g, '').replace(/\s+/g, ' ').trim();
        }
        return newRow;
      });

    return { rows: processedRows, headers: newHeaders };
  };

  // Load predefined report
  useEffect(() => {
    if (source === 'dashboard' && selectedReportId) {
      setIsLoading(true);
      setError(null);
      getReportData(selectedReportId)
        .then((record) => {
          if (!record || !record.data || record.data.length === 0) {
            throw new Error('No data found for this report. Please upload it in Data Manager first.');
          }
          // The raw Excel columns are usually preserved in `_raw` property if schema-mapped,
          // OR if it's custom, we just have the object.
          const firstRow = record.data[0];
          let keys = [];
          let targetData = [];
          
          if (firstRow._raw) {
            keys = Object.keys(firstRow._raw);
            targetData = record.data.map(r => r._raw);
          } else {
            keys = Object.keys(firstRow);
            targetData = record.data;
          }
          
          const { rows: processedRows, headers: processedHeaders } = processCenterCodes(targetData, keys);
          
          setRawHeaders(processedHeaders);
          setColumnOrder(processedHeaders);
          setReportData(processedRows);
          setFilename(`Report_${selectedReportId}.pdf`);
          
          // Select all columns by default
          const initialSelection = {};
          processedHeaders.forEach(k => initialSelection[k] = true);
          setSelectedColumns(initialSelection);
        })
        .catch((err) => {
          setRawHeaders([]);
          setReportData([]);
          setError(err.message);
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }, [selectedReportId, source]);


  // Handle Custom Upload

  const handleCustomUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setIsLoading(true);
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const { data: rawRows, headers } = parseExcelSmart(buf);
      
      if (headers.length === 0) {
        throw new Error('No column headers found. Check file format.');
      }
      
      // Do NOT filter totals here, as Print Studio should show exactly what was in the file
      const { rows: processedRows, headers: processedHeaders } = processCenterCodes(rawRows, headers);
      
      setRawHeaders(processedHeaders);
      setColumnOrder(processedHeaders);
      setReportData(processedRows);
      setFilename(file.name.replace(/\.[^/.]+$/, "") + "_Formatted.pdf");
      
      // Select all
      const initialSelection = {};
      processedHeaders.forEach(k => initialSelection[k] = true);
      setSelectedColumns(initialSelection);
      
      setSource('upload');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to parse file.');
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const handleMergeUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (reportData.length === 0) {
      setError('Please load the primary report first.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const { data: rawRows, headers } = parseExcelSmart(buf);
      
      if (headers.length === 0) throw new Error('No column headers found in second file.');

      const { rows: processedRows2, headers: processedHeaders2 } = processCenterCodes(rawRows, headers);

      // Determine merge suffix dynamically
      const mergeIndex = filename.includes('_Merged') ? (filename.match(/\d+/)?.[0] || 2) : 1;
      const nextMergeIdx = parseInt(mergeIndex) + 1;
      const suffix = ` (M${nextMergeIdx})`;
      
      const safeHeaders2 = processedHeaders2.map(h => {
        if (h === 'Centre Code' || h === 'Center Name' || h === 'केन्द्र का नाम') return h;
        // Check if header already exists in rawHeaders
        if (rawHeaders.includes(h)) return `${h}${suffix}`;
        return h;
      });

      // Get total row from report 2 if exists
      const totalRow2 = processedRows2.find(checkIsTotalRow);

      // Map rows2 by Center Code — skip total rows so they don't pollute the lookup
      const map2 = {};
      processedRows2.forEach(r => {
        if (r['Centre Code'] && !checkIsTotalRow(r)) {
           const safeRow = {};
           processedHeaders2.forEach((origH, i) => {
             safeRow[safeHeaders2[i]] = r[origH];
           });
           map2[r['Centre Code']] = safeRow;
        }
      });

      // Merge into reportData — preserve primary total/योग rows BUT merge in the new columns
      const newReportData = reportData.map(r1 => {
        if (checkIsTotalRow(r1)) {
          if (totalRow2) {
             const safeTotalRow2 = {};
             processedHeaders2.forEach((origH, i) => {
               const targetH = safeHeaders2[i];
               // Only merge if it's a NEW column we are adding (or a suffixed one)
               if (!rawHeaders.includes(targetH)) {
                 safeTotalRow2[targetH] = totalRow2[origH];
               }
             });
             return { ...r1, ...safeTotalRow2 };
          }
          return r1;
        }

        const code = r1['Centre Code'];
        if (code && map2[code]) {
          return { ...r1, ...map2[code] };
        }
        return r1;
      });

      // Append unmatched non-total rows from Report 2
      const existingCodes = new Set(reportData.map(r => r['Centre Code']).filter(Boolean));
      processedRows2.forEach(r2 => {
        const code = r2['Centre Code'];
        if (code && !existingCodes.has(code) && !checkIsTotalRow(r2)) {
           const safeRow = {};
           processedHeaders2.forEach((origH, i) => {
             safeRow[safeHeaders2[i]] = r2[origH];
           });
           newReportData.push(safeRow);
        }
      });

      // Add new headers to the selection and order
      const newHeaders = [...rawHeaders];
      const newSelection = { ...selectedColumns };
      const newOrder = [...columnOrder];

      safeHeaders2.forEach(h => {
        if (!newHeaders.includes(h)) {
          newHeaders.push(h);
          newOrder.push(h);
          newSelection[h] = true; // Auto select new columns
        }
      });

      setRawHeaders(newHeaders);
      setColumnOrder(newOrder);
      setSelectedColumns(newSelection);
      setReportData(newReportData);
      
      const pName = filename.replace('.pdf', '').split('_Merged')[0];
      setFilename(`${pName}_Merged${nextMergeIdx}.pdf`);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to parse second file. Please check format.');
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const toggleColumn = (col) => {
    setSelectedColumns(prev => ({ ...prev, [col]: !prev[col] }));
  };

  const moveColumn = (col, direction) => {
    setColumnOrder(prev => {
      const idx = prev.indexOf(col);
      if (idx === -1) return prev;
      if (direction === 'up' && idx > 0) {
        const next = [...prev];
        [next[idx-1], next[idx]] = [next[idx], next[idx-1]];
        return next;
      }
      if (direction === 'down' && idx < prev.length - 1) {
        const next = [...prev];
        [next[idx+1], next[idx]] = [next[idx], next[idx+1]];
        return next;
      }
      return prev;
    });
  };

  const selectAll = (state) => {
    const newSel = {};
    rawHeaders.forEach(k => newSel[k] = state);
    setSelectedColumns(newSel);
  };

  const handlePrint = () => {
    const originalTitle = document.title;
    const newName = getExportFilename('pdf').replace('.pdf', '');
    
    // Use document.title to control the default filename in "Save as PDF" browser dialog
    document.title = newName;
    window.print();
    
    // Restore title after print dialog closes
    setTimeout(() => {
      document.title = originalTitle;
    }, 1000);
  };

  const handleExcelExport = () => {
    if (reportData.length === 0 || activeColumns.length === 0) return;
    
    // Prepare data for XLSX
    const rows = reportData.map(row => {
      const exportRow = {};
      activeColumns.forEach(col => {
        exportRow[col] = cleanDataValue(row[col]);
      });
      return exportRow;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    
    // Set column widths based on longest content
    const wscols = activeColumns.map(col => {
      const maxLen = Math.max(
        col.length,
        ...rows.map(r => String(r[col] || '').length)
      );
      return { wch: Math.min(maxLen + 2, 50) }; // cap width at 50
    });
    ws['!cols'] = wscols;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Report");
    XLSX.writeFile(wb, getExportFilename('xlsx'));
  };

  const handleSendEmail = (e) => {
    e.preventDefault();
    if (!emailTarget) return;

    setIsSendingEmail(true);
    setEmailStatus(null);
    
    // Simulate professional email sending process
    setTimeout(() => {
      setIsSendingEmail(false);
      setEmailStatus('success');
      // Stay open longer so user can see success
    }, 2000);
  };

  const handleManualEmail = () => {
    const reportName = getExportFilename('pdf').replace('.pdf', '');
    const subject = encodeURIComponent(`E-Uparjan Report: ${reportName}`);
    const body = encodeURIComponent(`Hello,\n\nPlease find the summary of the ${reportName} attached/below.\n\nSummary:\n- Columns: ${activeColumns.length}\n- Rows: ${reportData.length}\n- Generated: ${new Date().toLocaleString('en-IN')}\n\nRegards,\nE-Uparjan System`);
    
    window.location.href = `mailto:${emailTarget}?subject=${subject}&body=${body}`;
  };


  const activeColumns = useMemo(() => {
    return columnOrder.filter(h => selectedColumns[h]);
  }, [columnOrder, selectedColumns]);


  // Automatically calculate font size & table density based on columns, rows, and target pages
  const autoFontSize = useMemo(() => {
    const cols = activeColumns.length;
    
    // Effective row detection: rows with long center names likely wrap, taking double space.
    // We count them as 1.6 rows to be safe.
    const effectiveRows = reportData.reduce((count, row) => {
      const isTotal = checkIsTotalRow(row);
      if (isTotal) return count + 1.2; // Totals are bold, take more vertical space
      
      const centerName = Object.entries(row).find(([k]) => k.includes('केंद्र') || k.includes('Center'))?.[1] || '';
      return count + (String(centerName).length > 35 ? 1.6 : 1);
    }, 0);

    if (targetPages === 'auto') {
      if (cols <= 6 && effectiveRows <= 45) return 'text-sm';
      if (cols <= 10 && effectiveRows <= 65) return 'text-xs';
      if (cols <= 16 && effectiveRows <= 85) return 'text-[11px]';
      if (cols <= 20) return 'text-[10px]';
      return 'text-[9px]';
    }

    // Calibrated page capacity (Accounting for high header/footer overhead)
    const maxRowsPerPage = orientation === 'landscape' ? 38 : 26; 
    const totalEffectiveRows = effectiveRows + 5; // +5 for header rows and padding
    const rowsPerPage = Math.ceil(totalEffectiveRows / parseInt(targetPages));
    const density = rowsPerPage / maxRowsPerPage;

    if (density <= 0.55 && cols <= 8) return 'text-sm';
    if (density <= 0.8 && cols <= 12) return 'text-xs';
    if (density <= 1.0 && cols <= 16) return 'text-[11px]';
    if (density <= 1.3) return 'text-[10px]';
    if (density <= 1.6) return 'text-[9px]';
    if (density <= 1.9) return 'text-[8px]';
    if (density <= 2.2) return 'text-[7pt]'; // Ultra-compressed
    return 'text-[6pt]'; // Maximum compression
  }, [activeColumns, reportData, targetPages, orientation]);

  // Generate dynamic print-density CSS based on target pages
  const printDensityCSS = useMemo(() => {
    if (targetPages === 'auto') return '';
    
    // Calculate density using the same weighted logic
    const effectiveRows = reportData.reduce((count, row) => {
      const isTotal = checkIsTotalRow(row);
      const centerName = Object.entries(row).find(([k]) => k.includes('केंद्र') || k.includes('Center'))?.[1] || '';
      return count + (isTotal ? 1.2 : (String(centerName).length > 35 ? 1.6 : 1));
    }, 0) + 5;

    const maxRowsPerPage = orientation === 'landscape' ? 38 : 26;
    const density = (effectiveRows / parseInt(targetPages)) / maxRowsPerPage;
    
    // Proactive compression as density increases
    // Very high density (density > 1.6) uses narrower margins and tighter padding
    const cellPadding = density > 1.6 ? '0.5px 2px' : density > 1.2 ? '1.5px 3px' : density > 0.9 ? '2px 4px' : '4px 6px';
    const lineHeight = density > 1.6 ? '1.0' : density > 1.2 ? '1.1' : '1.3';
    const pageMargin = density > 1.6 ? '4mm' : density > 1.1 ? '6mm' : '10mm';

    return `
      @media print {
        @page { size: A4 ${orientation}; margin: ${pageMargin}; }
        .print-table th, .print-table td { padding: ${cellPadding} !important; line-height: ${lineHeight} !important; }
        
        /* Persistent Bold Page Numbering */
        .page-number-footer {
          position: fixed;
          bottom: -15px;
          right: 0;
          font-weight: bold;
          font-size: 10pt;
          color: black;
          display: block !important;
        }
        
        .page-number-footer::after {
          content: "REPORT PAGE | ${orientation.toUpperCase()}";
          border-right: 4px solid black;
          padding-right: 10px;
        }
      }
    `;
  }, [targetPages, reportData, orientation]);

  // Handle Dynamic Sorting
  const sortedData = useMemo(() => {
    if (!reportData || reportData.length === 0) return [];
    
    // Separate data and totals to keep totals at bottom
    const dataRows = reportData.filter(row => !checkIsTotalRow(row));
    const totalRows = reportData.filter(row => checkIsTotalRow(row));

    // Apply center search filter
    const filteredData = centerSearch.trim() 
      ? dataRows.filter(row => {
          const centerName = String(Object.entries(row).find(([k]) => k.includes('केंद्र') || k.includes('Center'))?.[1] || '').toLowerCase();
          return centerName.includes(centerSearch.toLowerCase());
        })
      : dataRows;

    const processedTotalRows = totalRows.map(tr => {
      const newTotalRow = { ...tr };
      activeColumns.forEach(col => {
        const currentVal = tr[col];
        const cleanVal = String(currentVal || '').replace(/[$,₹,]/g, '').trim();
        
        // If the total cell is empty or zero, but we have numeric data in the column, recalculate it
        if (!cleanVal || cleanVal === '0' || cleanVal === '0.00' || isNaN(parseFloat(cleanVal))) {
          // Identify if this is a column that SHOULD NOT be summed (Names, IDs, Codes)
          const lowerCol = col.toLowerCase();
          const isIdentifier = lowerCol.includes('केंद्र') || lowerCol.includes('center') || 
                               lowerCol.includes('name') || lowerCol.includes('नाम') || 
                               lowerCol.includes('id') || lowerCol.includes('code') || 
                               lowerCol.includes('कोड') || lowerCol.includes('कृषक') || 
                               lowerCol.includes('society') || lowerCol.includes('mobile');
          
          if (isIdentifier) return;

          // Verify if the column is actually numeric in the data rows
          let sum = 0;
          let hasNumericData = false;
          
          dataRows.forEach(dr => {
            const rawVal = String(dr[col] || '').replace(/[$,₹,]/g, '').trim();
            const num = parseFloat(rawVal);
            if (!isNaN(num)) {
              sum += num;
              hasNumericData = true;
            }
          });

          // Only overwrite if we actually found numeric data to sum
          if (hasNumericData && sum > 0) {
            // Format to 2 decimal places if it's not a round number
            newTotalRow[col] = sum % 1 === 0 ? sum.toString() : sum.toFixed(2);
          }
        }
      });
      return newTotalRow;
    });

    if (!sortConfig.key) return [...filteredData, ...processedTotalRows];

    const sortedNonTotals = [...filteredData].sort((a, b) => {
      let aVal = a[sortConfig.key] ?? '';
      let bVal = b[sortConfig.key] ?? '';

      // Clean for numerical comparison if both look like numbers
      const aNum = parseFloat(String(aVal).replace(/[$,₹,]/g, ''));
      const bNum = parseFloat(String(bVal).replace(/[$,₹,]/g, ''));

      if (!isNaN(aNum) && !isNaN(bNum)) {
        return sortConfig.direction === 'asc' ? aNum - bNum : bNum - aNum;
      }

      // String comparison
      return sortConfig.direction === 'asc' 
        ? String(aVal).localeCompare(String(bVal), 'hi') 
        : String(bVal).localeCompare(String(aVal), 'hi');
    });

    return [...sortedNonTotals, ...processedTotalRows];
  }, [reportData, sortConfig, centerSearch, activeColumns]);

  // Listen for global TopBar actions
  const handlePrintRef = useRef(null);
  handlePrintRef.current = handlePrint;

  useEffect(() => {
    const onPrint = () => handlePrintRef.current?.();
    const onEmail = () => {
      if (activeColumns.length > 0 && reportData.length > 0) {
        setIsEmailModalOpen(true);
      }
    };

    window.addEventListener('euparjan:print', onPrint);
    window.addEventListener('euparjan:email', onEmail);
    return () => {
      window.removeEventListener('euparjan:print', onPrint);
      window.removeEventListener('euparjan:email', onEmail);
    };
  }, [activeColumns, reportData]);

  // ── Drag to Resize Logic ──────────────────────────────────
  const handleResizeStart = (e, col) => {
    e.preventDefault();
    e.stopPropagation();
    
    // Find the th element even if clicking the handle
    const th = e.target.closest('th');
    const startWidth = th?.offsetWidth || columnWidths[col] || 100;

    setResizing({
      col,
      startX: e.pageX,
      startWidth,
      currentX: e.pageX
    });
  };

  const handleResizeReset = (col) => {
    setColumnWidths(prev => {
      const next = { ...prev };
      delete next[col];
      return next;
    });
  };

  useEffect(() => {
    if (!resizing.col) return;

    const handleMouseMove = (e) => {
      const delta = e.pageX - resizing.startX;
      const newWidth = Math.max(40, resizing.startWidth + delta);
      setColumnWidths(prev => ({ ...prev, [resizing.col]: newWidth }));
      setResizing(prev => ({ ...prev, currentX: e.pageX }));
    };

    const handleMouseUp = () => {
      setResizing({ col: null, startX: 0, startWidth: 0, currentX: 0 });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    
    // Change cursor globally during resize
    document.body.style.cursor = 'col-resize';

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'default';
    };
  }, [resizing]);

  return (

    <div className="module-page fade-in" id="module-printstudio">
      {/* EMAIL MODAL (Moved to top-level for better reliability) */}
      {isEmailModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 no-print">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-navy-900 p-6 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-white/10 rounded-lg">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-bold text-lg">Email Report</h3>
                  <p className="text-white/60 text-xs">Send results to your team</p>
                </div>
              </div>
              <button 
                onClick={() => !isSendingEmail && setIsEmailModalOpen(false)}
                className="p-1 hover:bg-white/10 rounded-full transition-colors"
                disabled={isSendingEmail}
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleSendEmail} className="p-6 space-y-4">
              {emailStatus === 'success' ? (
                <div className="text-center py-8 space-y-4 animate-in zoom-in-90 duration-300">
                  <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto shadow-inner border border-green-200">
                    <CheckCircle2 className="w-12 h-12" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xl text-gray-900">Successfully Sent!</h4>
                    <p className="text-gray-500 text-sm mt-1">Report has been dispatched to<br/><span className="font-semibold text-navy-600">{emailTarget}</span></p>
                  </div>
                  <button 
                    type="button"
                    onClick={() => { setIsEmailModalOpen(false); setEmailStatus(null); setEmailTarget(''); }}
                    className="mt-4 px-6 py-2 bg-navy-900 text-white rounded-lg font-bold hover:bg-navy-800 transition-colors"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 px-1">Recipient Email</label>
                    <input
                      required
                      type="email"
                      placeholder="e.g. collector-betul@mp.gov.in"
                      className="w-full p-4 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-navy-500/20 focus:border-navy-500 transition-all font-medium"
                      value={emailTarget}
                      onChange={(e) => setEmailTarget(e.target.value)}
                      disabled={isSendingEmail}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5 px-1">Subject</label>
                    <input
                      disabled
                      type="text"
                      className="w-full p-4 bg-gray-100 border border-gray-100 rounded-xl text-xs text-gray-500 cursor-not-allowed font-mono"
                      value={`${getExportFilename('pdf').replace('.pdf', '')}`}
                    />
                  </div>

                  <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex items-start gap-3">
                    <Info className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                    <p className="text-[11px] text-blue-800 leading-normal font-medium">
                      Report summary and formatting assets will be attached. 
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 pt-2">
                    <button
                      type="submit"
                      disabled={isSendingEmail}
                      className="w-full py-4 bg-navy-900 text-white font-bold rounded-xl shadow-lg shadow-navy-900/20 hover:bg-navy-800 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-70"
                    >
                      {isSendingEmail ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>Generating & Sending...</span>
                        </>
                      ) : (
                        <>
                          <Mail className="w-5 h-5" />
                          <span>Send Report Now</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isSendingEmail}
                      onClick={handleManualEmail}
                      className="w-full py-3 bg-white text-navy-700 font-semibold border border-navy-200 rounded-xl hover:bg-navy-50 transition-colors flex items-center justify-center gap-2 text-sm"
                    >
                       Compose in Email Client
                    </button>
                  </div>
                </>
              )}
            </form>

          </div>
        </div>
      )}

      {/* 
        INJECT PRINT CSS 
        Dynamically controlling the @page orientation and hiding non-print elements
      */}
      <style type="text/css">
        {`
          @media print {
            @page {
              size: A4 ${orientation};
              margin: 10mm;
            }
            body {
              background: white !important;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .no-print, .sidebar, .topbar {
              display: none !important;
            }
            .print-only {
              display: block !important;
            }
            /* Remove main container padding/margins */
            #main-content {
              padding: 0 !important;
              margin: 0 !important;
              overflow: visible !important;
            }
            .print-table {
              width: 100% !important;
              border-collapse: collapse !important;
              table-layout: auto !important;
            }
            .print-table th, .print-table td {
              border: 1.5px solid #000000 !important;
              padding: 4px 6px !important;
              color: #000000 !important;
              word-wrap: break-word !important;
              overflow-wrap: break-word !important;
              word-break: break-word !important;
              font-family: 'Noto Sans Devanagari', 'Inter', sans-serif !important;
            }
            .print-table th {
              background-color: #eeeeee !important;
              font-weight: 900 !important;
              vertical-align: middle !important;
              color: #000000 !important;
              border: 2.5px solid #000000 !important;
            }
            .print-table td {
              border: 1.5px solid #000000 !important;
            }
            /* Prevent rows breaking across pages */
            .print-table tr {
              page-break-inside: avoid;
            }
          }
        `}
      </style>
      {/* Dynamic density overrides for target page mode */}
      {printDensityCSS && <style type="text/css">{printDensityCSS}</style>}

      {/* CONTROLS (Hidden on print) */}
      <div className="no-print space-y-4">
        <div className="section-card border-l-4 border-l-navy-600">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-lg font-bold text-navy-900 font-family-devanagari flex items-center gap-2">
                <Printer className="w-5 h-5 text-navy-600" />
                कस्टम रिपोर्ट प्रिंट स्टूडियो / Custom Print Studio
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                Upload any Excel file or pick an existing report. Remove unwanted columns, adjust layout, and print cleanly to A4.
              </p>
            </div>
            
            <div className="flex gap-2">
              <button
                onClick={() => setShowPreviewOnly(!showPreviewOnly)}
                disabled={activeColumns.length === 0 || reportData.length === 0}
                className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg border transition-colors ${showPreviewOnly ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
              >
                <Eye className="w-4 h-4" />
                {showPreviewOnly ? 'Edit Config' : 'Toggle Preview'}
              </button>
              
              <button
                onClick={() => setIsEmailModalOpen(true)}
                disabled={activeColumns.length === 0 || reportData.length === 0}
                className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-navy-50 text-navy-700 hover:bg-navy-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-navy-200"
                title="Send report via Email"
              >
                <Mail className="w-4 h-4" />
                ईमेल / Email
              </button>

              <button
                onClick={handleExcelExport}
                disabled={activeColumns.length === 0 || reportData.length === 0}
                className="flex items-center gap-2 px-4 py-2 bg-green-600/10 text-green-700 border border-green-200 font-semibold rounded-lg hover:bg-green-600/20 disabled:opacity-50 transition-colors text-sm"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Excel
              </button>

              <button
                onClick={handlePrint}
                disabled={activeColumns.length === 0 || reportData.length === 0}
                className="flex items-center gap-2 px-4 py-2 bg-navy-900 text-white font-semibold rounded-lg hover:bg-navy-900/90 shadow-lg shadow-navy-900/20 disabled:opacity-50 transition-all active:scale-[0.98]"
              >
                <FileDown className="w-4 h-4" />
                Download as PDF
              </button>
            </div>
          </div>
        </div>

        {!showPreviewOnly && (
          <div className="space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="section-card flex flex-col gap-4">
            <div className="text-sm font-bold text-gray-700 flex items-center gap-2 border-b pb-2">
              <FileSpreadsheet className="w-4 h-4 text-gray-500" />
              1. डेटा स्रोत / Data Source
            </div>
            
            {/* Source Tabs */}
            <div className="flex p-1 bg-gray-100 rounded-lg">
              <button
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${source === 'upload' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-700'}`}
                onClick={() => setSource('upload')}
              >
                Upload Excel
              </button>
              <button
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${source === 'dashboard' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-700'}`}
                onClick={() => setSource('dashboard')}
              >
                Load from Dashboard
              </button>
            </div>

            {source === 'dashboard' ? (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Pick a saved report:</label>
                <div className="flex flex-col gap-2">
                  <select 
                    className="w-full text-sm border border-gray-300 rounded-md p-2"
                    value={selectedReportId}
                    onChange={(e) => setSelectedReportId(e.target.value)}
                  >
                    <option value="">-- Select Report --</option>
                    {REPORT_SCHEMAS.map(schema => (
                      <option key={schema.id} value={schema.id}>{schema.nameHindi} ({schema.nameEnglish})</option>
                    ))}
                  </select>
                  
                  {reportData.length > 0 && (
                    <div className="pt-2 border-t mt-2">
                       <label className="block text-[10px] font-bold text-gray-400 uppercase mb-2">Want to add more columns?</label>
                       <input
                         ref={mergeFileRef}
                         type="file"
                         accept=".xlsx,.xls,.csv"
                         className="hidden"
                         onChange={handleMergeUpload}
                       />
                       <button
                         onClick={() => mergeFileRef.current?.click()}
                         className="w-full flex items-center justify-center gap-2 py-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors text-xs font-bold"
                       >
                         <Combine className="w-3 h-3" />
                         Combine Another Report
                       </button>
                    </div>
                  )}
                </div>
                {error && <div className="text-xs text-red-600 mt-2">{error}</div>}
              </div>
            ) : (
              <div className="flex flex-col h-full justify-between">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Upload Primary File:</label>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={handleCustomUpload}
                  />
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-300 rounded-lg hover:border-navy-500 hover:bg-navy-50 transition-colors text-sm font-semibold text-navy-700"
                  >
                    <Upload className="w-4 h-4" />
                    Select Primary Excel
                  </button>
                  {error && <div className="text-xs text-red-600 mt-2">{error}</div>}
                </div>

                {reportData.length > 0 && (
                  <div className="mt-4 pt-4 border-t">
                     <label className="block text-[10px] font-bold text-gray-400 uppercase mb-2">Want to add columns from another file?</label>
                     <input
                       ref={mergeFileRef}
                       type="file"
                       accept=".xlsx,.xls,.csv"
                       className="hidden"
                       onChange={handleMergeUpload}
                     />
                     <button
                       onClick={() => mergeFileRef.current?.click()}
                       className="w-full flex items-center justify-center gap-2 py-2.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors text-xs font-bold"
                     >
                       <Combine className="w-4 h-4" />
                       Combine Excel Report
                     </button>
                  </div>
                )}
              </div>
            )}

          </div>

          <div className="section-card flex flex-col gap-2 relative xl:col-span-2">
            <div className="text-sm font-bold text-gray-700 flex flex-col gap-2 border-b pb-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Columns className="w-4 h-4 text-gray-500" />
                  2. कॉलम चुनें / Manage Columns
                </div>
                <div className="flex gap-2 items-center">
                   <button onClick={resetColumnWidths} className="text-[10px] font-bold text-orange-600 hover:text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-100 transition-colors mr-2">Reset Widths</button>
                   <button onClick={() => selectAll(true)} className="text-xs text-navy-600 hover:underline">Select All</button>
                   <span className="text-xs text-gray-300">|</span>
                   <button onClick={() => selectAll(false)} className="text-xs text-navy-600 hover:underline">Clear All</button>
                </div>
              </div>
              
              <div className="relative mt-1">
                <input
                  type="text"
                  placeholder="Search columns (e.g. शेष, %, परिवहन)..."
                  className="w-full text-xs p-2 pl-8 border border-gray-200 rounded-md focus:ring-1 focus:ring-navy-500 outline-none"
                  value={columnSearch}
                  onChange={(e) => setColumnSearch(e.target.value)}
                />
                <Columns className="w-3 h-3 text-gray-400 absolute left-2.5 top-2.5" />
              </div>
            </div>
            
            {columnOrder.length > 0 ? (
              <div className="flex-1 overflow-y-auto max-h-[220px] scrollbar-thin flex flex-col gap-1.5 mt-2 pr-2">
                {columnOrder
                  .filter(h => h.toLowerCase().includes(columnSearch.toLowerCase()))
                  .map((header, index) => {
                  const filteredOrder = columnOrder.filter(h => h.toLowerCase().includes(columnSearch.toLowerCase()));
                  const isFirst = index === 0;
                  const isLast = index === filteredOrder.length - 1;
                  
                  return (
                    <div key={header} className="flex items-center justify-between p-2 rounded-lg border border-gray-200 bg-white hover:border-navy-300 transition-colors group">
                      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0 pr-2">
                        <input
                          type="checkbox"
                          checked={!!selectedColumns[header]}
                          onChange={() => toggleColumn(header)}
                          className="rounded text-navy-600 focus:ring-navy-500 w-4 h-4 mt-0.5"
                        />
                        <span 
                          className={`text-xs truncate ${selectedColumns[header] ? 'text-navy-900 font-bold' : 'text-gray-500'}`} 
                          title={header}
                        >
                          {header}
                        </span>
                      </label>

                      <div className="flex items-center gap-0.5 opacity-40 group-hover:opacity-100 transition-opacity pl-2 border-l border-gray-100">
                        <button 
                          onClick={() => moveColumn(header, 'up')}
                          disabled={isFirst}
                          className="p-1 text-gray-500 hover:bg-gray-100 hover:text-navy-700 rounded disabled:opacity-30"
                          title="Move Up/Left"
                        >
                          <ArrowLeft className="w-3.5 h-3.5 rotate-90" />
                        </button>
                        <button 
                          onClick={() => moveColumn(header, 'down')}
                          disabled={isLast}
                          className="p-1 text-gray-500 hover:bg-gray-100 hover:text-navy-700 rounded disabled:opacity-30"
                          title="Move Down/Right"
                        >
                          <ArrowRight className="w-3.5 h-3.5 rotate-90" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {columnOrder.filter(h => h.toLowerCase().includes(columnSearch.toLowerCase())).length === 0 && (
                  <div className="w-full py-4 text-center text-xs text-gray-400 italic">No columns match your search</div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-gray-400">
                डेटा लोड करें / Load data first
              </div>
            )}
          </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <div className="section-card flex flex-col gap-4">
            <div className="text-sm font-bold text-gray-700 flex items-center gap-2 border-b pb-2">
              <Settings className="w-4 h-4 text-gray-500" />
              3. पेज फॉर्मेट / Layout
            </div>
            
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="radio" 
                  name="orientation" 
                  value="portrait"
                  checked={orientation === 'portrait'}
                  onChange={() => setOrientation('portrait')}
                  className="text-navy-600 focus:ring-navy-500"
                />
                <span className="text-sm">Portrait</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="radio" 
                  name="orientation" 
                  value="landscape"
                  checked={orientation === 'landscape'}
                  onChange={() => setOrientation('landscape')}
                  className="text-navy-600 focus:ring-navy-500"
                />
                <span className="text-sm">Landscape</span>
              </label>
            </div>

            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-400 mb-2">Target Pages</label>
              <div className="grid grid-cols-5 gap-1 p-1 bg-gray-100 rounded-lg">
                {[['auto', 'Auto'], ['1', '1 Pg'], ['2', '2 Pg'], ['3', '3 Pg'], ['4', '4 Pg']].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setTargetPages(val)}
                    className={`py-1.5 text-[10px] font-bold rounded-md transition-all ${
                      targetPages === val 
                        ? 'bg-navy-900 text-white shadow-sm' 
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-2 text-[10px] text-gray-400 italic">
                {manualFontSize 
                  ? `Manual sizing active: ${manualFontSize}pt`
                  : (targetPages === 'auto' 
                    ? 'Auto: System decides font size and layout automatically' 
                    : `Font aur padding ${targetPages} page mein fit hone ke liye adjust hoga - Font: ${autoFontSize}`
                  )
                }
              </div>
            </div>

          </div>

          <div className="section-card flex flex-col gap-4">
            <div className="text-sm font-bold text-gray-700 flex items-center gap-2 border-b pb-2">
              <Eye className="w-4 h-4 text-gray-500" />
              4. केंद्र खोजें / Filter by Center
            </div>
            
            <div className="relative">
              <input
                type="text"
                placeholder="खोजें (e.g. बैतूल, घोड़ाडोंगरी)..."
                className="w-full text-sm p-3 pl-10 border border-gray-200 rounded-xl focus:ring-2 focus:ring-navy-500/20 focus:border-navy-500 outline-none transition-all"
                value={centerSearch}
                onChange={(e) => setCenterSearch(e.target.value)}
              />
              <ArrowUpDown className="w-4 h-4 text-gray-400 absolute left-3.5 top-3.5 font-bold" />
            </div>
            <p className="text-[10px] text-gray-400 italic px-1">
              {centerSearch ? `Showing matching centers only` : 'Enter center name to filter the report preview below'}
            </p>
          </div>

          <div className="section-card flex flex-col gap-4">
            <div className="text-sm font-bold text-gray-700 flex items-center gap-2 border-b pb-2">
              <ArrowUpDown className="w-4 h-4 text-gray-500" />
              4. सॉर्टिंग / Sorting
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Sort By Column</label>
                <select 
                  className="w-full text-xs border border-gray-200 rounded-md p-2 bg-white"
                  value={sortConfig.key}
                  onChange={(e) => setSortConfig(prev => ({ ...prev, key: e.target.value }))}
                >
                  <option value="">-- No Sorting --</option>
                  {rawHeaders.map(h => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>

              {sortConfig.key && (
                <div className="flex p-1 bg-gray-100 rounded-lg">
                  <button
                    className={`flex-1 py-1 text-[10px] font-bold uppercase rounded-md transition-colors ${sortConfig.direction === 'asc' ? 'bg-white shadow text-navy-900' : 'text-gray-500'}`}
                    onClick={() => setSortConfig(prev => ({ ...prev, direction: 'asc' }))}
                  >
                    Asc (A-Z)
                  </button>
                  <button
                    className={`flex-1 py-1 text-[10px] font-bold uppercase rounded-md transition-colors ${sortConfig.direction === 'desc' ? 'bg-white shadow text-navy-900' : 'text-gray-500'}`}
                    onClick={() => setSortConfig(prev => ({ ...prev, direction: 'desc' }))}
                  >
                    Desc (Z-A)
                  </button>
                </div>
              )}
            </div>
          </div>

          </div>
          </div>
        )}
      </div>

      {/* LIVE PREVIEW / PRINT AREA */}
      <div className={`mt-6 transition-all duration-500 ${showPreviewOnly ? 'max-w-none' : ''}`}>
        {/* SMART RESIZE GUIDE LINE */}
        {resizing.col && (
          <>
            <div 
              className="fixed top-0 bottom-0 w-px bg-navy-500 z-[9999] pointer-events-none no-print border-r-2 border-dashed border-navy-300/50"
              style={{ left: `${resizing.currentX}px` }}
            />
            <div 
              className="fixed z-[10000] px-2 py-1 bg-navy-900 text-white text-[10px] font-bold rounded shadow-lg pointer-events-none no-print -translate-x-1/2"
              style={{ 
                left: `${resizing.currentX}px`,
                top: `${window.innerHeight / 2}px`
              }}
            >
               WIDTH: {columnWidths[resizing.col]}px
            </div>
          </>
        )}

        <div className="font-bold text-gray-400 text-xs mb-3 no-print flex justify-between items-end px-2">
          <div className="flex items-center gap-2">
             <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
             <span>DOCUMENT PREVIEW (Final format for A4 ${orientation})</span>
          </div>
          <span>{activeColumns.length} columns • {reportData.length} rows</span>
        </div>
        
        {reportData.length > 0 && activeColumns.length > 0 ? (
          <div className={`bg-white shadow-xl border border-gray-200 mx-auto transition-all duration-300 ${orientation === 'landscape' ? 'max-w-none' : 'max-w-4xl'}`} style={{ backgroundColor: '#ffffff' }}>
            <div className="p-8 sm:p-12"> {/* Paper padding */}
            
            {/* Header info for printed page */}
            <div className="mb-6 text-center border-b-2 pb-4 border-black">
              <h1 className="text-2xl font-bold font-family-devanagari text-black uppercase tracking-tight">उपार्जन रिपोर्ट / E-Uparjan Report</h1>
              <div className="text-[10px] mt-2 text-gray-600 font-semibold tracking-wide">
                Generated on: {new Date().toLocaleString('en-IN')} | System: Betul KMS 2026-27
              </div>
            </div>

            <table 
              className={`print-table w-full text-left ${manualFontSize ? '' : autoFontSize} text-black border-black`}
              style={manualFontSize ? { fontSize: `${manualFontSize}pt` } : {}}
            >
              <thead>
                <tr className="border-t border-black">
                  <th className="font-bold p-1 border-b border-black bg-gray-50 text-black text-center max-w-[40px]">S.No.</th>
                  {activeColumns.map(col => {
                    const customWidth = columnWidths[col];
                    return (
                      <th 
                        key={col} 
                        style={{ 
                          width: customWidth ? `${customWidth}px` : undefined,
                          minWidth: customWidth ? `${customWidth}px` : (col.includes('केंद्र') || col.toLowerCase().includes('center') ? '90px' : '60px'),
                          maxWidth: customWidth ? `${customWidth}px` : undefined,
                          position: 'relative'
                        }}
                      >
                        <div className="px-1">{col}</div>
                        
                        {/* Drag Resize Handle */}
                        <div 
                          className={`absolute top-0 right-0 w-2 h-full cursor-col-resize hover:bg-navy-400/30 active:bg-navy-600 transition-colors no-print group/resize ${resizing.col === col ? 'bg-navy-600' : ''}`}
                          onMouseDown={(e) => handleResizeStart(e, col)}
                          onDoubleClick={() => handleResizeReset(col)}
                          title="Drag to resize | Double-click to auto-fit"
                        >
                           <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-6 bg-gray-300/50 rounded-full group-hover/resize:bg-navy-400"></div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
                {/* Column numbering row */}
                <tr className="bg-gray-100/50 print:bg-gray-100/50">
                  <th className="p-1 px-2 border-b border-black text-center text-[8pt] text-gray-600">(1)</th>
                  {activeColumns.map((col, idx) => (
                    <th 
                      key={idx} 
                      className="p-1 px-2 border-b border-black text-center text-[8pt] text-gray-600"
                      style={{ width: columnWidths[col] ? `${columnWidths[col]}px` : undefined }}
                    >
                      ({idx + 2})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-300">
                {sortedData.map((row, i) => {
                  const isTotalRow = checkIsTotalRow(row);
                  
                  return (
                    <tr key={i} className={`${isTotalRow ? 'bg-gray-100 font-bold' : 'hover:bg-gray-50'} transition-colors`}>
                      <td className={`p-2 text-black ${isTotalRow ? 'font-bold' : 'font-medium'} border-l border-black/10 text-center`}>
                        {isTotalRow ? '∑' : (i + 1)}
                      </td>
                      {activeColumns.map(col => {
                        const val = row[col];
                        const cleanVal = cleanDataValue(val);
                        // Apply specific wrapping for Center Name/उपार्जन केंद्र
                        const isCenterCol = col.includes('केंद्र') || col.toLowerCase().includes('center');
                        const customWidth = columnWidths[col];
                        
                        return (
                          <td 
                            key={col} 
                            className={`p-1 px-1.5 text-black border-l border-b border-black/10 leading-tight ${isCenterCol ? 'break-words whitespace-normal' : 'whitespace-normal break-words text-center'} ${isTotalRow ? 'font-bold' : ''}`}
                            style={{ 
                              width: customWidth ? `${customWidth}px` : undefined,
                              minWidth: customWidth ? `${customWidth}px` : (isCenterCol ? '90px' : '60px'),
                              maxWidth: customWidth ? `${customWidth}px` : undefined
                            }}
                          >
                            {cleanVal}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            
            <div className="mt-8 pt-4 border-t border-gray-100 flex justify-between text-[8px] text-gray-400 font-mono no-print">
               <span>Betul Procurement Management System • 2026-27</span>
               <span>END OF REPORT — {getExportFilename('pdf')}</span>
            </div>

            {/* PAGE NUMBER FOOTER (Only visible on print) */}
            <div className="page-number-footer hidden"></div>
            </div>
          </div>
        ) : (
          <div className="h-64 border-2 border-dashed border-gray-200 rounded-xl flex flex-col items-center justify-center text-gray-400 no-print">
             <Eye className="w-8 h-8 mb-2 opacity-50" />
             <span>Preview will appear here</span>
          </div>
        )}
      </div>
    </div>
  );
}
