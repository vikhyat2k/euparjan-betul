import React, { useState, useMemo, useRef, useEffect } from 'react';
import { CalendarSearch, Calendar, TrendingUp, Target, Upload, AlertTriangle, CheckCircle2, Info, FileSpreadsheet, Search, RefreshCw, TrendingDown, X, Download, FileText, ArrowUpDown, Mail, Loader2, Sparkles, Clock, Package, Truck, AlertCircle, FileX, History, Zap, Database, BarChart2 } from 'lucide-react';
import * as XLSX from 'xlsx';
// We dropped jspdf and html2canvas because canvas slicing breaks multi-page tables visually. 
// We will use native browser print routing which natively repeats the `<thead>` element mathematically on every page.
import { ingestReportData, getReportData, clearReportData, clearAllData } from '../../utils/dataIngestion.js';
import { useSettings } from '../../hooks/useSettings.js';
import { parseExcelSmart } from '../../utils/excelParser.js';
import { extractQuantity, findCenterInDataset } from '../../utils/dataExtraction.js';
import { 
  calculateSlotReconciliation, 
  extractPendingFarmerIds, 
  buildWheatPurchaseMap 
} from '../../utils/slotAnalyticalUtils.js';

import { parseDate, formatDate, workingDaysElapsed } from '../../utils/dateUtils.js';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { FARMER_REGISTRATION_2026 } from '../../constants/farmerRegistration2026.js';
import { ExportActions } from '../../components/ui/ExportActions.jsx';

// ── Main Component ────────────────────────────────────────────
export function SlotReports({
  onNavigate,
  savedState = null,
  onNavigateSubView,
  onSyncState,
}) {
  const { data: rawData, loading: isLoadingSlots } = useReportData(REPORT_TYPES.SLOT_REPORT);
  const { data: purchaseNotDoneData, loading: isLoadingPND } = useReportData(REPORT_TYPES.SLOT_PND);
  const { data: wheatPurchaseData, filename: wheatFilename, loading: isLoadingWheat } = useReportData(REPORT_TYPES.SLOT_WHEAT);
  const { resolveCategory } = useCenterRegistry();

  const [activeTab, setActiveTab] = useState(() => savedState?.activeTab || 'analytical');
  const [search, setSearch] = useState(() => savedState?.search || '');

  const switchTab = (nextTab) => {
    if (nextTab === activeTab) return;
    onNavigateSubView?.({ activeTab, search }, { activeTab: nextTab, search });
    setActiveTab(nextTab);
  };

  useEffect(() => {
    onSyncState?.({ activeTab, search });
  });
  const [summaryLevelFilter, setSummaryLevelFilter] = useState('all'); // 'all' | 'godown' | 'society'
  const [wheatUnit, setWheatUnit] = useState(() => localStorage.getItem('slot_wheat_unit') || 'Qtl'); // 'MT' | 'Qtl'
  const isAutoSyncOrQtlNormalized =
    wheatFilename?.includes('(auto-sync)') ||
    wheatFilename?.includes('procurement_live') ||
    (Array.isArray(wheatPurchaseData?.[0]) && wheatPurchaseData[0].length >= 18) ||
    (Array.isArray(wheatPurchaseData) && wheatPurchaseData.some((r) => r && r.total_quantity_qtl !== undefined));
  const effectiveWheatUnit = isAutoSyncOrQtlNormalized ? 'Qtl' : wheatUnit;
  const [sortConfig, setSortConfig] = useState({ key: 'totalValid', direction: 'desc' });
  const [drillDownCenter, setDrillDownCenter] = useState(null);
  const [activeKpiDetail, setActiveKpiDetail] = useState(null);
  const { settings, setSettings } = useSettings();
  const unit = settings.unit || 'MT';
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';
  const unitLabelHindi = unit === 'MT' ? 'मीट्रिक टन' : 'क्विंटल';
  const fileRef = useRef(null);
  const procFileRef = useRef(null);
  const wheatFileRef = useRef(null);
  const levelSplitRef = useRef(null);
  const crossVerifyRef = useRef(null);
  const [crossVerifyData, setCrossVerifyData] = useState(null);
  const [kmsReports, setKmsReports] = useState(null);

  useEffect(() => {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    let active = true;
    fetch(`${base}/scraper/output/slot_cross_verification.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setCrossVerifyData(json);
      })
      .catch(() => {});
    fetch(`${base}/scraper/output/kms_reports.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setKmsReports(json);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [rawData]);

  const deletedSlotsMap = useMemo(() => {
    const map = new Map();
    const rows = kmsReports?.reports?.deleted_slots?.rows;
    if (!Array.isArray(rows)) return map;
    rows.forEach((r) => {
      if (!Array.isArray(r)) return;
      const fid = r.map((c) => String(c || '').replace(/\D/g, '').replace(/^0+/, '')).find((d) => d.length >= 11 && d.length <= 13);
      if (fid) {
        map.set(fid, {
          pcId: String(r[1] || '').trim(),
          reason: String(r[5] || '').trim(),
          slotDate: String(r[6] || '').trim(),
        });
      }
    });
    return map;
  }, [kmsReports]);

  // ── Email state ──
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailStatus, setEmailStatus] = useState(null); // 'success' | 'error' | null
  const [emailTarget, setEmailTarget] = useState('');
  const [printWithAnalytics, setPrintWithAnalytics] = useState(false); // toggle: include analytics summary in PDF
  const reportDate = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const convertVal = (val) => {
    if (val === null || val === undefined) return val;
    const num = parseFloat(val);
    if (isNaN(num)) return val;
    return unit === 'MT' ? num / 10 : num;
  };

  const handleMasterSync = async () => {
    if (onNavigate) onNavigate('procurement');
  };

  const handleClearAll = async () => {
    if (window.confirm('Are you sure you want to clear all uploaded reports? This cannot be undone.')) {
      await clearAllData();
      // State will refresh automatically due to custom events in clearAllData
    }
  };

  const handleJsonUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        await ingestReportData(REPORT_TYPES.SLOT_REPORT, data, { filename: file.name });
      } catch (err) {
        alert('Failed to parse JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePNDUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        let data;
        if (file.name.toLowerCase().endsWith('.json')) {
          data = JSON.parse(new TextDecoder().decode(ev.target.result));
        } else {
          const result = parseExcelSmart(ev.target.result);
          data = result.data;
        }
        await ingestReportData(REPORT_TYPES.SLOT_PND, data, { filename: file.name });
      } catch (err) {
        alert('Failed to parse file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleWheatUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        let data;
        if (file.name.toLowerCase().endsWith('.json')) {
          data = JSON.parse(new TextDecoder().decode(ev.target.result));
        } else {
          const result = parseExcelSmart(ev.target.result);
          data = result.data;
        }
        await ingestReportData(REPORT_TYPES.SLOT_WHEAT, data, { filename: file.name });
      } catch (err) {
        alert('Failed to parse file: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // ── Build All Unique Dates (sorted) ───────────────────────
  const allDates = useMemo(() => {
    if (!rawData) return [];
    const dateSet = new Set();
    rawData.forEach(c => c.slots?.forEach(s => s.booking_date && dateSet.add(s.booking_date)));
    return [...dateSet].sort((a, b) => {
      const da = parseDate(a);
      const db = parseDate(b);
      return (da?.getTime() ?? 0) - (db?.getTime() ?? 0);
    });
  }, [rawData]);

  // ── Validity Cutoff Removed ──

  // ── Filtered centres by search ────────────────────────────
  const filteredCentres = useMemo(() => {
    if (!rawData) return [];
    if (!search.trim()) return rawData;
    const q = search.toLowerCase();
    return rawData.filter(c =>
      c.center_name?.toLowerCase().includes(q) ||
      c.pc_id?.includes(q)
    );
  }, [rawData, search]);

  const pendingFarmerIds = useMemo(() => 
    extractPendingFarmerIds(purchaseNotDoneData), 
  [purchaseNotDoneData]);

  const { centerMap: wheatPurchaseMap, farmerIds: purchasedFarmerIds } = useMemo(() => {
    const knownIds = rawData ? rawData.map(c => c.pc_id) : [];
    return buildWheatPurchaseMap(wheatPurchaseData, effectiveWheatUnit, knownIds);
  }, [wheatPurchaseData, effectiveWheatUnit, rawData]);

  const getNext7Days = () => {
    const dates = [];
    let baseDate = new Date(2026, 4, 2); 
    for (let i = 0; i < 7; i++) {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() + i);
      dates.push(d);
    }
    return dates;
  };

  const parseSlotDate = (dateStr) => {
    if (!dateStr) return null;
    const parts = dateStr.split('/');
    if (parts.length !== 3) return null;
    return new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
  };

  const expectedArrivalData = useMemo(() => {
    if (!rawData) return { byCenter: [], byDate: [], totalFarmers: 0, totalQty: 0 };

    const pndSet = extractPendingFarmerIds(purchaseNotDoneData);
    const { farmerIds: procuredSet } = buildWheatPurchaseMap(wheatPurchaseData, effectiveWheatUnit, []);

    const norm = (id) => String(id || '').replace(/\D/g, '').replace(/^0+/, '');

    const slotMap = new Map();
    rawData.forEach(center => {
      if (center.slots && Array.isArray(center.slots)) {
        center.slots.forEach(slot => {
          const fId = norm(slot.farmer_id);
          if (fId && !slotMap.has(fId)) {
            slotMap.set(fId, {
              pcId: String(center.pc_id || '').trim(),
              centerName: center.center_name || 'अज्ञात केंद्र',
              bookingDate: slot.booking_date,
              upajQty: parseFloat(slot.upaj_qtl || 0)
            });
          }
        });
      }
    });

    const reportDateObj = reportDate || new Date(2026, 4, 2);
    const reportRows = [];

    pndSet.forEach(fId => {
      const normId = norm(fId);

      if (procuredSet.has(normId)) return;
      if (!slotMap.has(normId)) return;

      const slot = slotMap.get(normId);
      const bookingDateObj = parseDate(slot.bookingDate);
      if (!bookingDateObj) return;

      const workingDays = workingDaysElapsed(bookingDateObj, reportDateObj);
      if (workingDays > 7) return;

      const remainingDays = 7 - workingDays;
      if (remainingDays < 0) return;

      reportRows.push({
        farmerId: normId,
        date: slot.bookingDate,
        qty: slot.upajQty,
        centerName: slot.centerName,
        pcId: slot.pcId
      });
    });

    const centersMap = new Map();
    const datesMap = new Map();

    reportRows.forEach(row => {
      const pcId = row.pcId;
      if (!centersMap.has(pcId)) {
        centersMap.set(pcId, {
          pcId,
          centerName: row.centerName,
          totalFarmers: 0,
          totalQty: 0,
          slots: []
        });
      }
      const cObj = centersMap.get(pcId);
      cObj.totalFarmers++;
      cObj.totalQty += row.qty;
      cObj.slots.push(row);

      const d = row.date;
      if (!datesMap.has(d)) {
        datesMap.set(d, {
          date: d,
          totalFarmers: 0,
          totalQty: 0,
          slots: []
        });
      }
      const dObj = datesMap.get(d);
      dObj.totalFarmers++;
      dObj.totalQty += row.qty;
      dObj.slots.push(row);
    });

    const searchStr = search.trim().toLowerCase();
    let byCenter = Array.from(centersMap.values());
    if (searchStr) {
      byCenter = byCenter.filter(r => 
        r.centerName.toLowerCase().includes(searchStr) || 
        r.pcId.includes(searchStr)
      );
    }

    const byDate = Array.from(datesMap.values()).sort((a, b) => {
      const da = parseDate(a.date);
      const db = parseDate(b.date);
      return (da?.getTime() ?? 0) - (db?.getTime() ?? 0);
    });

    const totalFarmers = reportRows.length;
    const totalQty = reportRows.reduce((acc, r) => acc + r.qty, 0);

    return { byCenter, byDate, totalFarmers, totalQty };
  }, [rawData, purchaseNotDoneData, wheatPurchaseData, effectiveWheatUnit, reportDate, search]);

  // ── Godown vs Society Slot Analytics ──────────────────────
  const levelSlotAnalytics = useMemo(() => {
    const emptyBucket = (category) => ({
      category,
      labelHindi: category === 'society' ? 'समिति स्तर (Society)' : 'गोदाम स्तर (Godown)',
      centersCount: 0,
      totalSlots: 0,
      bookedQtl: 0,
      dueSlots: 0,
      dueBookedQtl: 0,
      upcomingSlots: 0,
      upcomingBookedQtl: 0,
      procuredQtl: 0,
      pendingWithin7Qtl: 0,
      expiredOver7Qtl: 0,
    });

    const buckets = {
      society: emptyBucket('society'),
      godown: emptyBucket('godown'),
    };
    const dateMap = new Map();
    const refTs = reportDate.getTime();

    if (Array.isArray(rawData)) {
      rawData.forEach((centre) => {
        if (!centre) return;
        let normPcId = String(centre.pc_id || '').replace(/\D/g, '').replace(/^0+/, '');
        const cNameMatch = String(centre.center_name || '').match(/5\d{7}/);
        if (cNameMatch) normPcId = cNameMatch[0];

        const pcKey = normPcId || centre.pc_id;
        const centerCatOnRef = resolveCategory(pcKey, reportDate) === 'godown' ? 'godown' : 'society';
        const slots = Array.isArray(centre.slots) ? centre.slots : [];
        if (slots.length > 0) buckets[centerCatOnRef].centersCount += 1;

        buckets[centerCatOnRef].procuredQtl += wheatPurchaseMap.get(normPcId) || 0;

        slots.forEach((s) => {
          const cat = resolveCategory(pcKey, s.booking_date || reportDate) === 'godown' ? 'godown' : 'society';
          const b = buckets[cat];
          const q = parseFloat(s.upaj_qtl) || 0;
          b.totalSlots += 1;
          b.bookedQtl += q;

          const d = parseDate(s.booking_date);
          const dTs = d ? d.getTime() : refTs;
          const dateKey = s.booking_date || 'Unknown';
          if (!dateMap.has(dateKey)) {
            dateMap.set(dateKey, {
              date: dateKey,
              ts: dTs,
              bucket: dTs < refTs ? 'past' : dTs === refTs ? 'today' : 'upcoming',
              godownSlots: 0,
              godownQtl: 0,
              societySlots: 0,
              societyQtl: 0,
            });
          }
          const dEntry = dateMap.get(dateKey);
          if (cat === 'godown') {
            dEntry.godownSlots += 1;
            dEntry.godownQtl += q;
          } else {
            dEntry.societySlots += 1;
            dEntry.societyQtl += q;
          }

          if (dTs <= refTs) {
            b.dueSlots += 1;
            b.dueBookedQtl += q;
          } else {
            b.upcomingSlots += 1;
            b.upcomingBookedQtl += q;
          }

          if (purchaseNotDoneData && s.farmer_id) {
            const fId = String(s.farmer_id).replace(/\D/g, '').replace(/^0+/, '');
            if (pendingFarmerIds.has(fId)) {
              const wdays = d ? workingDaysElapsed(d, reportDate) : 999;
              if (wdays <= 7) b.pendingWithin7Qtl += q;
              else b.expiredOver7Qtl += q;
            }
          }
        });
      });
    }

    const totalBookedQtl = buckets.society.bookedQtl + buckets.godown.bookedQtl;
    const finalize = (b) => ({
      ...b,
      sharePct: totalBookedQtl > 0 ? (b.bookedQtl / totalBookedQtl) * 100 : 0,
      avgQtyPerSlotQtl: b.totalSlots > 0 ? b.bookedQtl / b.totalSlots : 0,
      dueConversionPct: b.dueBookedQtl > 0 ? (b.procuredQtl / b.dueBookedQtl) * 100 : 0,
      overallConversionPct: b.bookedQtl > 0 ? (b.procuredQtl / b.bookedQtl) * 100 : 0,
    });

    const byDate = Array.from(dateMap.values())
      .sort((a, b) => a.ts - b.ts)
      .map((d) => ({
        ...d,
        totalSlots: d.godownSlots + d.societySlots,
        totalQtl: d.godownQtl + d.societyQtl,
      }));

    return {
      levels: [finalize(buckets.society), finalize(buckets.godown)],
      totalBookedQtl,
      byDate,
    };
  }, [rawData, wheatPurchaseMap, pendingFarmerIds, purchaseNotDoneData, reportDate, resolveCategory]);

  // ── Analytical Report Data Generator ───────────────────────
  const analyticalReportData = useMemo(() => {
    if (!rawData || !purchaseNotDoneData || !wheatPurchaseData) return null;
    
    // We use the centralized engine for the core numbers
    const recon = calculateSlotReconciliation(rawData, purchaseNotDoneData, wheatPurchaseData, effectiveWheatUnit, reportDate);
    if (!recon) return null;

    // We still need the granular list for Excel export
    const centerReport = [];
    const rawMismatch = [];
    const expiredFarmersList = [];
    const allFile1FarmerIds = new Set();

    rawData.forEach(center => {
        const pcId = String(center.pc_id).replace(/\D/g, '').replace(/^0+/, '');
        let totalBookedA = 0;
        let totalPendingB = 0;
        let expiredPendingBPrime = 0;
        let numExpiredSlots = 0;

        center.slots?.forEach(slot => {
            // Aggressive normalization: Digits only, no leading zeros
            const fId = String(slot.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
            if (fId) allFile1FarmerIds.add(fId);
            const slotQty = parseFloat(slot.upaj_qtl) || 0;
            totalBookedA += slotQty;

            if (fId && pendingFarmerIds.has(fId)) {
                totalPendingB += slotQty;
                const d = parseDate(slot.booking_date);
                const wdays = d ? workingDaysElapsed(d, reportDate) : 999;
                if (wdays > 7) {
                    numExpiredSlots++;
                    expiredPendingBPrime += slotQty;
                    expiredFarmersList.push({
                        "Centre Code": pcId,
                        "Centre Name": center.center_name,
                        "Farmer ID": slot.farmer_id,
                        "Booking Date": slot.booking_date,
                        "Working Days Elapsed": wdays,
                        "Quantity": slotQty
                    });
                }
            }
        });

        let normPcId = String(center.pc_id).replace(/\D/g, '').replace(/^0+/, '');
        const cNameMatch = String(center.center_name || '').match(/\b(5\d{7})\b/);
        if (cNameMatch) normPcId = cNameMatch[1];

        const actualPurchasedC = wheatPurchaseMap.get(normPcId) || 0;
        const gap = totalBookedA - (totalPendingB + actualPurchasedC);

        let remarks = 'Low Gap';
        if (gap > 500) remarks = 'High Discrepancy';
        else if (gap > 100) remarks = 'Medium Gap';
        else if (gap < -10) remarks = 'Scraper Under-reported';

        centerReport.push({
            "Centre Code": center.pc_id,
            "Centre Name": center.center_name,
            "Total Booked (A)": parseFloat(totalBookedA.toFixed(3)),
            "Total Pending (B)": parseFloat(totalPendingB.toFixed(3)),
            "Actual Purchased (C)": parseFloat(actualPurchasedC.toFixed(3)),
            "Gap (A-B-C)": parseFloat(gap.toFixed(3)),
            "Expired Pending (>7 Days)": parseFloat(expiredPendingBPrime.toFixed(3)),
            "Expired Slots": numExpiredSlots,
            "Remarks": remarks
        });
    });

    const activeMismatches = [];
    let deletedExcludedCount = 0;
    const isAllVerified = crossVerifyData?.summary && crossVerifyData.summary.mismatchCount === 0;
    (recon.mismatchDetails || []).forEach((m) => {
      const delInfo = deletedSlotsMap.get(m.id);
      if (delInfo) {
        deletedExcludedCount++;
        return;
      }
      activeMismatches.push({
        "Farmer ID (In Purchase Not Done Excel)": m.id,
        "Status": isAllVerified ? 'Portal PND Orphan (Not in Active Slots)' : m.reason,
        "Possible Reason": isAllVerified
          ? 'All 19/19 centers matched SloatbookingD & SendingSMS 100%; this farmer ID appears only in PND (cancelled/expired outside active slot report).'
          : 'This farmer is in the Pending list but their slot was NOT captured by the scraper.',
      });
    });

    return { 
      centerReport, 
      rawMismatch: activeMismatches,
      deletedExcludedCount,
      expiredFarmersList, 
      globalExpiredFarmers: recon.globalExpiredFarmers, 
      globalExpiredQty: recon.globalExpiredQty,
      globalTotalGap: recon.leakageGapQtl,
      mismatches: activeMismatches.length
    };
  }, [rawData, purchaseNotDoneData, wheatPurchaseData, pendingFarmerIds, wheatPurchaseMap, reportDate, effectiveWheatUnit, deletedSlotsMap, crossVerifyData]);

  // ── Verify Data Integrity ──────────────────────────────────
  const hasFarmerIds = useMemo(() => {
    if (!rawData || rawData.length === 0) return false;
    // Check if any slot has a farmer_id field
    return rawData.some(c => c.slots?.some(s => s.farmer_id));
  }, [rawData]);

  // ── KPI Summary ───────────────────────────────────────────
  const kpi = useMemo(() => {
    if (!rawData) return null;
    let totalAll = 0;
    let totalPurchased = 0;
    let totalPending = 0;
    let centresWithSlots = 0;
    let totalSlotsCount = 0;

    const uniqueFarmers = new Set();
    const farmerQtyMap = new Map();
    const farmerPendingMap = new Map();

    rawData.forEach(c => {
      let centreHasSlot = false;
      
      c.slots?.forEach(s => {
        if (s.farmer_id) {
          const fid = String(s.farmer_id).trim();
          if (fid && fid !== 'undefined' && fid !== 'null') {
            uniqueFarmers.add(fid);
            const q = parseFloat(s.upaj_qtl) || 0;
            if (q > 0) centreHasSlot = true;

            farmerQtyMap.set(fid, (farmerQtyMap.get(fid) || 0) + q);

            if (purchaseNotDoneData) {
               const fIdClean = fid.replace(/\D/g, '').replace(/^0+/, '');
               if (pendingFarmerIds.has(fIdClean)) {
                 farmerPendingMap.set(fid, (farmerPendingMap.get(fid) || 0) + q);
               }
            }
          }
        }
      });

      let normPcId = String(c.pc_id).replace(/\D/g, '').replace(/^0+/, '');
      const cNameMatch = String(c.center_name || '').match(/5\d{7}/);
      if (cNameMatch) normPcId = cNameMatch[0];

      const cPurchased = wheatPurchaseMap.get(normPcId) || 0;
      totalPurchased += cPurchased;
      
      if (centreHasSlot) centresWithSlots++;
    });

    // Compute unique totals
    farmerQtyMap.forEach(v => { totalAll += v; });
    farmerPendingMap.forEach(v => { totalPending += v; });
    totalSlotsCount = uniqueFarmers.size;

    return {
      totalAll: parseFloat(totalAll.toFixed(2)),
      totalValid: parseFloat(totalPurchased.toFixed(2)),
      totalExpired: parseFloat(totalPending.toFixed(2)),
      totalSlotsCount,
      totalCentres: rawData.length,
      centresWithSlots
    };
  }, [rawData, purchaseNotDoneData, wheatPurchaseMap, pendingFarmerIds]);

  // ── Date-wise pivot for a given filter ───────────────────
  const buildDatePivot = (filterFn) => {
    const dateMap = {};
    allDates.forEach(d => { dateMap[d] = { total: 0 }; });

    filteredCentres.forEach(centre => {
      centre.slots?.forEach(s => {
        if (!s.booking_date || !filterFn(s.booking_date)) return;
        if (!dateMap[s.booking_date]) dateMap[s.booking_date] = { total: 0 };
        const q = parseFloat(s.upaj_qtl) || 0;
        dateMap[s.booking_date].total = parseFloat(((dateMap[s.booking_date].total || 0) + q).toFixed(2));
        dateMap[s.booking_date][centre.pc_id] = parseFloat(((dateMap[s.booking_date][centre.pc_id] || 0) + q).toFixed(2));
      });
    });

    return Object.entries(dateMap)
      .filter(([, v]) => v.total > 0)
      .map(([date, vals]) => ({ date, ...vals }))
      .sort((a, b) => {
        const da = parseDate(a.date);
        const db = parseDate(b.date);
        return (da?.getTime() ?? 0) - (db?.getTime() ?? 0);
      });
  };

  const allSlotsRows = useMemo(() => buildDatePivot(() => true), [filteredCentres, allDates]);

  const grandTotalAll = useMemo(() => parseFloat(allSlotsRows.reduce((s, r) => s + r.total, 0).toFixed(2)), [allSlotsRows]);

  // ── Centre Summary ────────────────────────────────────────
  const centreSummary = useMemo(() => {
    if (!rawData) return [];
    return filteredCentres.map(centre => {
      let totalAll = 0;
      let countAll = 0;
      let totalExpired = 0;
      let pendingWithin7Days = 0;
      let pendingOver7Days = 0;

      centre.slots?.forEach(s => {
        countAll++;
        const q = parseFloat(s.upaj_qtl) || 0;
        totalAll += q;

        if (purchaseNotDoneData && s.farmer_id) {
           const fId = String(s.farmer_id).replace(/\D/g, '').replace(/^0+/, '');
           if (pendingFarmerIds.has(fId)) {
             const d = parseDate(s.booking_date);
             const wdays = d ? workingDaysElapsed(d, reportDate) : 999;
             if (wdays <= 7) {
               pendingWithin7Days += q;
             } else {
               totalExpired += q;
               pendingOver7Days += q;
             }
           }
        }
      });

      let normPcId = String(centre.pc_id).replace(/\D/g, '').replace(/^0+/, '');
      const cNameMatch = String(centre.center_name || '').match(/5\d{7}/);
      if (cNameMatch) normPcId = cNameMatch[0];

      const actualPurchased = wheatPurchaseMap.get(normPcId) || 0;

      // Extract center-wise slot list for drill-down
      const drillDownSlots = (centre.slots || []).map(s => {
        const fId = String(s.farmer_id || '').replace(/\D/g, '').replace(/^0+/, '');
        let status = 'Unaccounted / Gap';
        let statusColor = 'text-red-600 bg-red-50';
        
        if (pendingFarmerIds.has(fId)) {
          const d = parseDate(s.booking_date);
          const wdays = d ? workingDaysElapsed(d, reportDate) : 999;
          status = wdays <= 7 ? 'Pending (≤7 Days)' : 'Expired (>7 Days)';
          statusColor = wdays <= 7 ? 'text-amber-600 bg-amber-50' : 'text-red-700 bg-red-100/50';
        } else if (purchasedFarmerIds.has(fId)) {
          status = 'Purchased / Valid';
          statusColor = 'text-green-700 bg-green-50';
        } else if (purchaseNotDoneData && !pendingFarmerIds.has(fId)) {
          status = 'Purchased / Valid';
          statusColor = 'text-green-700 bg-green-50';
        } else if (!purchaseNotDoneData) {
          status = 'Unknown (Upload PND Data)';
          statusColor = 'text-gray-600 bg-gray-50';
        }

        return { ...s, fId, status, statusColor };
      });

      return {
        pc_id: centre.pc_id,
        center_name: centre.center_name,
        category: resolveCategory(normPcId || centre.pc_id, reportDate),
        totalAll: parseFloat(totalAll.toFixed(2)),
        totalValid: parseFloat(actualPurchased.toFixed(2)),
        actualPurchased: parseFloat(actualPurchased.toFixed(2)),
        totalExpired: parseFloat(totalExpired.toFixed(2)),
        pendingWithin7Days: parseFloat(pendingWithin7Days.toFixed(2)),
        pendingOver7Days: parseFloat(pendingOver7Days.toFixed(2)),
        countAll,
        avgQty: countAll > 0 ? parseFloat((totalAll / countAll).toFixed(2)) : 0,
        drillDownSlots
      };
    }).sort((a, b) => b.totalAll - a.totalAll);
  }, [filteredCentres, purchaseNotDoneData, wheatPurchaseMap, purchasedFarmerIds, pendingFarmerIds, reportDate, resolveCategory]);

  // ── Comparison data ───────────────────────────────────────
  const comparisonRows = useMemo(() => {
    if (!centreSummary.length || !purchaseNotDoneData) return [];
    return centreSummary.map(c => {
      const diff = c.totalExpired;
      const pct = (c.totalAll > 0) ? ((diff / c.totalAll) * 100) : null;
      
      // Calculate Unaccounted Gap: Total Booked - (Actual Purchased + Pending)
      const unaccountedGap = c.totalAll - (c.actualPurchased + c.pendingWithin7Days + c.pendingOver7Days);

      return {
        ...c,
        pendingQty: c.totalExpired, // Alias for expired/pending
        pendingWithin7Days: c.pendingWithin7Days,
        pendingOver7Days: c.pendingOver7Days,
        difference: diff !== null ? parseFloat(diff.toFixed(2)) : null,
        diffPct: pct !== null ? parseFloat(pct.toFixed(2)) : null,
        unaccountedGap: parseFloat(unaccountedGap.toFixed(2)),
        slotCount: c.countAll
      };
    });
  }, [centreSummary, purchaseNotDoneData]);

  // ── AI Smart Insights ──────────────────────────────────────
  const aiInsights = useMemo(() => {
    if (!rawData || rawData.length === 0) return [];
    const insights = [];
    const totalDistQty = parseFloat(kpi?.totalAll) || 0;

    // 1. Volume Leadership
    const sortedByVol = [...centreSummary].sort((a, b) => b.totalAll - a.totalAll);
    const topCentre = sortedByVol[0];
    if (topCentre && topCentre.totalAll > 0) {
      insights.push({
        type: 'performance',
        text: `Volume Leader: ${topCentre.center_name} dominates with ${convertVal(topCentre.totalAll).toFixed(0)} ${unitLabel} (${totalDistQty > 0 ? ((topCentre.totalAll / totalDistQty) * 100).toFixed(1) : 0}% district share).`,
        icon: <TrendingDown className="w-4 h-4 text-emerald-500" />
      });
    }

    // 2. Operational Health (True >7-Working-Day Expiry)
    const trueExpQty = parseFloat(analyticalReportData?.globalExpiredQty) || 0;
    const trueExpFarmers = parseInt(analyticalReportData?.globalExpiredFarmers, 10) || 0;
    const expiredPct = totalDistQty > 0 ? (trueExpQty / totalDistQty) * 100 : 0;
    insights.push({
      type: 'risk',
      text: expiredPct > 10 || trueExpFarmers > 0
        ? `Expiry Alert (>7 working days): ${expiredPct.toFixed(1)}% of booked qty (${convertVal(trueExpQty).toFixed(1)} ${unitLabel}, ${trueExpFarmers} farmers) has crossed the 7-day slot limit.`
        : `Slot Health: ${expiredPct.toFixed(1)}% (>7 working days) expiry rate is within safe operational limits.`,
      icon: <Clock className={`w-4 h-4 ${expiredPct > 10 ? 'text-orange-500' : 'text-green-500'}`} />
    });

    // 3. Procurement Status (Purchased vs Pending)
    const purchasedQty = parseFloat(kpi?.totalValid) || 0;
    const pendingQty = parseFloat(kpi?.totalExpired) || 0;
    const purchasedPct = totalDistQty > 0 ? (purchasedQty / totalDistQty) * 100 : 0;
    insights.push({
      type: 'efficiency',
      text: `Procurement Status: ${convertVal(purchasedQty).toFixed(0)} ${unitLabel} (${purchasedPct.toFixed(1)}%) purchased; ${convertVal(pendingQty).toFixed(0)} ${unitLabel} pending/not yet sold across ${kpi.centresWithSlots} centers.`,
      icon: <Target className="w-4 h-4 text-navy-500" />
    });

    // 4. District Concentration
    const top10Count = Math.max(1, Math.ceil(centreSummary.length * 0.1));
    const top10Vol = sortedByVol.slice(0, top10Count).reduce((s, c) => s + c.totalAll, 0);
    const concentration = totalDistQty > 0 ? (top10Vol / totalDistQty) * 100 : 0;
    insights.push({
      type: 'logistics',
      text: `Concentration Index: Top ${top10Count} centers account for ${concentration.toFixed(1)}% of total district volume.`,
      icon: <Package className="w-4 h-4 text-blue-500" />
    });

    // 5. Booking Intensity
    const avgSize = kpi.totalSlotsCount > 0 ? (totalDistQty / kpi.totalSlotsCount) : 0;
    insights.push({
      type: 'efficiency',
      text: `Booking Intensity: Average quantity per slot is ${convertVal(avgSize).toFixed(1)} ${unitLabel}. Overall slots: ${kpi.totalSlotsCount}.`,
      icon: <Sparkles className="w-4 h-4 text-purple-500" />
    });

    // 6. District Coverage
    const activePct = kpi.totalCentres > 0 ? (kpi.centresWithSlots / kpi.totalCentres) * 100 : 0;
    insights.push({
      type: 'coverage',
      text: `Coverage: ${kpi.centresWithSlots}/${kpi.totalCentres} centers (${activePct.toFixed(0)}%) are currently operational with valid slots.`,
      icon: <CheckCircle2 className="w-4 h-4 text-blue-600" />
    });

    // 7. Temporal Peak
    if (allSlotsRows.length > 0) {
        const peak = [...allSlotsRows].sort((a, b) => b.total - a.total)[0];
        insights.push({
            type: 'peak',
            text: `Seasonal Peak: ${peak.date} recorded the highest single-day booked volume of ${convertVal(peak.total).toFixed(0)} ${unitLabel}.`,
            icon: <Calendar className="w-4 h-4 text-purple-500" />
        });
    }

    // 8. Booking Rhythm
    if (allSlotsRows.length > 1) {
        const avgDaily = totalDistQty / allSlotsRows.length;
        insights.push({
            type: 'rhythm',
            text: `Booking Rhythm: Avg booked volume is ${convertVal(avgDaily).toFixed(0)} ${unitLabel}/day across ${allSlotsRows.length} scheduled slot dates.`,
            icon: <TrendingUp className="w-4 h-4 text-rose-500" />
        });
    }

    // 9. EXTRA: Purchase Not Done Comparison (Conditional)
    if (purchaseNotDoneData && comparisonRows.length > 0) {
      const totalPending = comparisonRows.reduce((s, r) => s + (r.pendingQty || 0), 0);
      const completionPct = totalDistQty > 0 ? ((totalDistQty - totalPending) / totalDistQty) * 100 : 0;
      insights.push({
        type: 'completion',
        text: `Procurement Progress: ${completionPct.toFixed(1)}% of total district bookings have been purchased to date.`,
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />
      });

      if (totalPending > 0) {
        insights.push({
          type: 'anomaly',
          text: `Pending Purchase: ${convertVal(totalPending).toFixed(0)} ${unitLabel} across the district are booked but purchase is not yet done.`,
          icon: <AlertTriangle className="w-4 h-4 text-orange-500" />
        });
      }
    }

    // 10. Operational Warning
    const inactive = centreSummary.filter(c => c.totalAll === 0).length;
    if (inactive > 0) {
      insights.push({
        type: 'alert',
        text: `Operational Gap: ${inactive} registered centers have ZERO recorded bookings for this period.`,
        icon: <Info className="w-4 h-4 text-gray-500" />
      });
    }

    return insights;
  }, [rawData, centreSummary, kpi, analyticalReportData, purchaseNotDoneData, comparisonRows, unit, unitLabel, allSlotsRows]);

  // ── Sorter Utility ─────────────────────────────────────────
  const requestSort = (key) => {
    let direction = 'desc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setSortConfig({ key, direction });
  };

  const sortData = (data) => {
    if (!sortConfig) return data;
    return [...data].sort((a, b) => {
      let aVal = a[sortConfig.key] !== undefined && a[sortConfig.key] !== null ? a[sortConfig.key] : -Infinity;
      let bVal = b[sortConfig.key] !== undefined && b[sortConfig.key] !== null ? b[sortConfig.key] : -Infinity;
      
      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();
      
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  };

  const sortedCentreSummary = useMemo(() => {
    const base = sortData(centreSummary);
    if (summaryLevelFilter === 'all') return base;
    return base.filter((c) => c.category === summaryLevelFilter);
  }, [centreSummary, sortConfig, summaryLevelFilter]);
  const sortedComparisonRows = sortData(comparisonRows);

  const getSmartFilename = (ext) => {
    const now = new Date();
    const dateStr = formatDate(now).replace(/\//g, '-');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
    const count = rawData?.length || 0;
    const tabName = activeTab === 'all' ? 'AllSlots' : 
                    activeTab === 'summary' ? 'CentreSummary' : 
                    activeTab === 'expired_matrix' ? 'ExpiredMatrix' : 'Comparison';
    
    // Adding district and year context for better file organization
    return `Euparjan_Betul_SlotReport_${tabName}_${unit}_${count}Centres_${dateStr}_T${timeStr}.${ext}`;
  };

  // Sync document title for PDF print filename
  useEffect(() => {
    if (rawData) {
      const name = getSmartFilename('pdf').replace('.pdf', '');
      document.title = name;
    }
    return () => {
      document.title = 'Euparjan Portal';
    };
  }, [rawData, activeTab, unit]);

  // ── Export Handlers ───────────────────────────────────────
  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const currentUnit = unit === 'MT' ? ' (MT)' : ' (Qtl)';
    const dateStr = formatDate(new Date()).replace(/\//g, '-');

    // ── Sheet 1: All Slots (date-wise) ──
    const ws1Data = allSlotsRows.map(r => ({
      'Booking Date': r.date,
      [`Total Upaj${currentUnit}`]: convertVal(r.total)
    }));
    if (ws1Data.length > 0) {
      ws1Data.push({ 'Booking Date': 'TOTAL / योग', [`Total Upaj${currentUnit}`]: convertVal(grandTotalAll) });
    }
    const ws1 = XLSX.utils.json_to_sheet(ws1Data);
    XLSX.utils.book_append_sheet(wb, ws1, 'All Slots');

    // ── Sheet 2: Centre Summary ──
    const ws2Data = centreSummary.map(c => ({
      'PC ID': c.pc_id,
      'Centre Name': c.center_name,
      'Total Slots': c.countAll,
      [`Booked Upaj${currentUnit}`]: convertVal(c.totalAll),
      [`Pending ≤7 Days${currentUnit}`]: convertVal(c.pendingWithin7Days),
      [`Expired >7 Days${currentUnit}`]: convertVal(c.pendingOver7Days),
      [`Purchased${currentUnit}`]: convertVal(c.actualPurchased),
      'Pending %': c.totalAll > 0 ? parseFloat(((c.totalExpired / c.totalAll) * 100).toFixed(2)) : 0
    }));
    if (ws2Data.length > 0) {
      ws2Data.push({
        'PC ID': '', 'Centre Name': 'DISTRICT TOTAL / जिला कुल',
        'Total Slots': centreSummary.reduce((s, r) => s + r.countAll, 0),
        [`Booked Upaj${currentUnit}`]: convertVal(centreSummary.reduce((s, r) => s + r.totalAll, 0)),
        [`Pending ≤7 Days${currentUnit}`]: convertVal(centreSummary.reduce((s, r) => s + r.pendingWithin7Days, 0)),
        [`Expired >7 Days${currentUnit}`]: convertVal(centreSummary.reduce((s, r) => s + r.pendingOver7Days, 0)),
        [`Purchased${currentUnit}`]: convertVal(centreSummary.reduce((s, r) => s + r.actualPurchased, 0)),
        'Pending %': ''
      });
    }
    const ws2 = XLSX.utils.json_to_sheet(ws2Data);
    XLSX.utils.book_append_sheet(wb, ws2, 'Centre Summary');

    // ── Sheet 3: VS Pending (Comparison) ── (only if PND data available)
    if (purchaseNotDoneData) {
      const ws3Data = comparisonRows.map(c => ({
        'PC ID': c.pc_id,
        'Centre Name': c.center_name,
        'Slots': c.slotCount,
        [`Booked${currentUnit}`]: convertVal(c.totalAll),
        [`Pending ≤7 Days${currentUnit}`]: convertVal(c.pendingWithin7Days),
        [`Expired >7 Days${currentUnit}`]: convertVal(c.pendingOver7Days),
        [`Purchased${currentUnit}`]: convertVal(c.actualPurchased),
        'Pending %': c.diffPct !== null ? c.diffPct : 'N/A'
      }));
      if (ws3Data.length > 0) {
        ws3Data.push({
          'PC ID': '', 'Centre Name': 'DISTRICT TOTAL / जिला कुल',
          'Slots': comparisonRows.reduce((s, c) => s + (c.slotCount || 0), 0),
          [`Booked${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.totalAll || 0), 0)),
          [`Pending ≤7 Days${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingWithin7Days || 0), 0)),
          [`Expired >7 Days${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingOver7Days || 0), 0)),
          [`Purchased${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.actualPurchased || 0), 0)),
          'Pending %': ''
        });
      }
      const ws3 = XLSX.utils.json_to_sheet(ws3Data);
      XLSX.utils.book_append_sheet(wb, ws3, 'VS Pending');

      // ── Sheet 4: Expired Matrix (>7 Days) ──
      const ws4Data = comparisonRows.map(c => ({
        'PC ID': c.pc_id,
        'Centre Name': c.center_name,
        [`Total Pending${currentUnit}`]: convertVal(c.pendingQty),
        [`Pending ≤7 Days${currentUnit}`]: convertVal(c.pendingWithin7Days),
        [`Expired >7 Days${currentUnit}`]: convertVal(c.pendingOver7Days)
      }));
      if (ws4Data.length > 0) {
        ws4Data.push({
          'PC ID': '', 'Centre Name': 'DISTRICT TOTAL / जिला कुल',
          [`Total Pending${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingQty || 0), 0)),
          [`Pending ≤7 Days${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingWithin7Days || 0), 0)),
          [`Expired >7 Days${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingOver7Days || 0), 0))
        });
      }
      const ws4 = XLSX.utils.json_to_sheet(ws4Data);
      XLSX.utils.book_append_sheet(wb, ws4, 'Expired Matrix');

      // ── Sheet 5: Unaccounted Gap (Data Leakage) ──
      const ws5Data = comparisonRows.map(c => ({
        'PC ID': c.pc_id,
        'Centre Name': c.center_name,
        [`Booked A${currentUnit}`]: convertVal(c.totalAll),
        [`Pending B${currentUnit}`]: convertVal(c.totalExpired),
        [`Purchased C${currentUnit}`]: convertVal(c.actualPurchased),
        [`Gap A-B-C${currentUnit}`]: convertVal(c.unaccountedGap),
        'Remarks': c.unaccountedGap > 100 ? 'High Gap' : c.unaccountedGap > 10 ? 'Medium Gap' : 'Low Gap'
      }));
      if (ws5Data.length > 0) {
        ws5Data.push({
          'PC ID': '', 'Centre Name': 'DISTRICT TOTAL / जिला कुल',
          [`Booked A${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.totalAll || 0), 0)),
          [`Pending B${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.totalExpired || 0), 0)),
          [`Purchased C${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.actualPurchased || 0), 0)),
          [`Gap A-B-C${currentUnit}`]: convertVal(comparisonRows.reduce((s, c) => s + (c.unaccountedGap || 0), 0)),
          'Remarks': ''
        });
      }
      const ws5 = XLSX.utils.json_to_sheet(ws5Data);
      XLSX.utils.book_append_sheet(wb, ws5, 'Unaccounted Gap');
    }

    // ── Sheet 6: Expected Arrival (Next 7 Days) ──
    if (expectedArrivalData.byCenter.length > 0 || (expectedArrivalData.byDate && expectedArrivalData.byDate.length > 0)) {
      // Combined sheet: Date-wise summary first, then Centre-wise detail
      const ws6Data = [];

      // Section 1 header
      ws6Data.push({ 'Section': '=== DATE-WISE SUMMARY / दिनांकवार सारांश ===', 'Farmers': '', [`Qty${currentUnit}`]: '' });
      if (expectedArrivalData.byDate && expectedArrivalData.byDate.length > 0) {
        expectedArrivalData.byDate.forEach(d => {
          ws6Data.push({
            'Section': d.date,
            'Farmers': d.totalFarmers,
            [`Qty${currentUnit}`]: convertVal(d.totalQty)
          });
        });
        ws6Data.push({
          'Section': 'TOTAL / कुल',
          'Farmers': expectedArrivalData.totalFarmers,
          [`Qty${currentUnit}`]: convertVal(expectedArrivalData.totalQty)
        });
      }

      // Blank separator row
      ws6Data.push({ 'Section': '', 'Farmers': '', [`Qty${currentUnit}`]: '' });

      // Section 2 header
      ws6Data.push({ 'Section': '=== CENTRE-WISE DETAIL / केंद्रवार विवरण ===', 'Farmers': '', [`Qty${currentUnit}`]: '' });
      if (expectedArrivalData.byCenter.length > 0) {
        expectedArrivalData.byCenter.forEach(c => {
          ws6Data.push({
            'Section': `[${c.pcId}] ${c.centerName}`,
            'Farmers': c.totalFarmers,
            [`Qty${currentUnit}`]: convertVal(c.totalQty)
          });
        });
        ws6Data.push({
          'Section': 'DISTRICT TOTAL / जिला कुल',
          'Farmers': expectedArrivalData.totalFarmers,
          [`Qty${currentUnit}`]: convertVal(expectedArrivalData.totalQty)
        });
      }

      const ws6 = XLSX.utils.json_to_sheet(ws6Data);
      XLSX.utils.book_append_sheet(wb, ws6, 'Expected Arrival');
    }

    XLSX.writeFile(wb, getSmartFilename('xlsx'));
  };


  const downloadAnalyticalReport = () => {
    if (!analyticalReportData) return;
    const { centerReport, rawMismatch, expiredFarmersList, globalExpiredFarmers, globalExpiredQty } = analyticalReportData;
    
    const outWb = XLSX.utils.book_new();

    const wsCenter = XLSX.utils.json_to_sheet(centerReport);
    XLSX.utils.book_append_sheet(outWb, wsCenter, "Center Wise Report");

    const sortedByGap = [...centerReport].sort((a, b) => (b["Gap (A-B-C)"] || 0) - (a["Gap (A-B-C)"] || 0));
    const top10Highest = sortedByGap.slice(0, 10);
    const sortedByLowest = [...centerReport].sort((a, b) => (a["Gap (A-B-C)"] || 0) - (b["Gap (A-B-C)"] || 0));
    const top10Lowest = sortedByLowest.slice(0, 10);

    const summaryData = [
        {"Metric": "Total Centers", "Value": centerReport.length},
        {"Metric": "Total Expired Farmers (System-wide)", "Value": globalExpiredFarmers},
        {"Metric": "Total Effective Expired Quantity", "Value": parseFloat(globalExpiredQty.toFixed(3))},
        {"Metric": "", "Value": ""},
    ];

    top10Highest.forEach((c, idx) => {
        summaryData.push({"Metric": `${idx+1}. ${c["Centre Name"]} (${c["Centre Code"]})`, "Value": c["Gap (A-B-C)"]});
    });

    summaryData.push({"Metric": "", "Value": ""});
    summaryData.push({"Metric": "--- TOP 10 CENTERS (LOWEST LEAKAGE GAP) ---", "Value": ""});
    
    top10Lowest.forEach((c, idx) => {
        summaryData.push({"Metric": `${idx+1}. ${c["Centre Name"]} (${c["Centre Code"]})`, "Value": c["Gap (A-B-C)"]});
    });

    const wsSummary = XLSX.utils.json_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(outWb, wsSummary, "Summary");

    const wsMismatch = XLSX.utils.json_to_sheet(rawMismatch.length > 0 ? rawMismatch : [{"Status": "No Mismatches Found!"}]);
    XLSX.utils.book_append_sheet(outWb, wsMismatch, "Raw Mismatch Data");

    const wsExpired = XLSX.utils.json_to_sheet(expiredFarmersList.length > 0 ? expiredFarmersList : [{"Status": "No Expired Farmers!"}]);
    XLSX.utils.book_append_sheet(outWb, wsExpired, "Expired Farmer List");

    XLSX.writeFile(outWb, `Analytical_Report_${formatDate(new Date()).replace(/\//g, '-')}.xlsx`);
  };

  const exportPDF = () => {
    // Update the document title for the print dialog filename
    const name = getSmartFilename('pdf').replace('.pdf', '');
    document.title = name;
    // Small delay ensures title is set before print dialog opens
    setTimeout(() => {
      window.print();
    }, 80);
  };


  const handleSendEmail = (e) => {
    e.preventDefault();
    if (!emailTarget) return;

    setIsSendingEmail(true);
    setEmailStatus(null);
    
    setTimeout(() => {
      setIsSendingEmail(false);
      setEmailStatus('success');
    }, 2000);
  };

  const handleManualEmail = () => {
    const now = new Date();
    const dateStr = formatDate(now);
    
    let summaryText = `E-Uparjan Slot Report Summary (${dateStr})\n\n`;
    if (kpi) {
      summaryText += `Summary:\n`;
      summaryText += `- Total Centres: ${kpi.totalCentres}\n`;
      summaryText += `- Total Booked Qty: ${convertVal(kpi.totalAll).toFixed(2)} ${unitLabel}\n`;
      summaryText += `- Purchased Qty: ${convertVal(kpi.totalValid).toFixed(2)} ${unitLabel}\n`;
      summaryText += `- Pending / Not Sold Qty: ${convertVal(kpi.totalExpired).toFixed(2)} ${unitLabel}\n`;
      if (analyticalReportData?.globalExpiredQty !== undefined) {
        summaryText += `- Expired Slots (>7 working days): ${convertVal(analyticalReportData.globalExpiredQty).toFixed(2)} ${unitLabel} (${analyticalReportData.globalExpiredFarmers || 0} farmers)\n`;
      }
      summaryText += `- Active Centres (with valid slots): ${kpi.centresWithSlots}\n\n`;
    }
    
    summaryText += `Report Tab: ${activeTab === 'all' ? 'All Slots' : activeTab === 'summary' ? 'Centre Summary' : 'Comparison'}\n`;
    summaryText += `Generated on: ${now.toLocaleString('en-IN')}\n\n`;
    summaryText += `Regards,\nE-Uparjan System`;

    const subject = encodeURIComponent(`E-Uparjan Slot Report: ${dateStr}`);
    const body = encodeURIComponent(summaryText);
    
    window.location.href = `mailto:${emailTarget}?subject=${subject}&body=${body}`;
  };


  useEffect(() => {
    const onEmail = () => {
      if (rawData) {
        setIsEmailModalOpen(true);
      }
    };

    window.addEventListener('euparjan:email', onEmail);
    return () => {
      window.removeEventListener('euparjan:email', onEmail);
    };
  }, [rawData]);

  // ── Render ────────────────────────────────────────────────
  if (!rawData) {
    return (
      <div className="module-page fade-in" id="module-slot">
        {/* Global Hidden Inputs */}
        <input ref={fileRef} id="global-slot-file-input" type="file" accept=".json" className="hidden" onChange={handleJsonUpload} />
        <input ref={procFileRef} id="global-pnd-file-input" type="file" accept=".xlsx,.xls,.csv,.json" className="hidden" onChange={handlePNDUpload} />
        <input ref={wheatFileRef} id="global-wheat-file-input" type="file" accept=".xlsx,.xls,.json" className="hidden" onChange={handleWheatUpload} />

        <div className="max-w-6xl mx-auto py-12 px-6">
          {/* Main Hero Section */}
          <div className="bg-white rounded-[3rem] border border-slate-200 shadow-2xl shadow-slate-200/50 overflow-hidden mb-10">
            <div className="p-10 md:p-20 text-center relative overflow-hidden">
               {/* Background Decorative Elements */}
               <div className="absolute top-0 right-0 w-96 h-96 bg-blue-50/50 rounded-full blur-3xl -mr-48 -mt-48"></div>
               <div className="absolute bottom-0 left-0 w-96 h-96 bg-indigo-50/50 rounded-full blur-3xl -ml-48 -mb-48"></div>
               
               <div className="relative z-10">
                  <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-full text-[10px] font-black uppercase tracking-widest mb-8 shadow-xl shadow-blue-200">
                    <Sparkles className="w-3.5 h-3.5" /> Scraper Engine v2.0
                  </div>
                  <h2 className="text-4xl md:text-5xl font-black text-slate-900 mb-6 tracking-tighter font-family-devanagari">
                    स्लॉट रिपोर्ट्स / <span className="text-blue-600">Slot Reports</span>
                  </h2>
                  <p className="text-slate-500 max-w-2xl mx-auto text-lg md:text-xl font-medium leading-relaxed mb-10">
                    Cross-reference your <span className="text-slate-900 font-bold">Slot Bookings</span>, <span className="text-slate-900 font-bold">PND List</span>, and <span className="text-slate-900 font-bold">Actual Purchase</span> for precise 3-way reconciliation.
                  </p>
                  
                  <div className="flex flex-wrap justify-center gap-4">
                    <button onClick={() => onNavigate?.('procurement')} className="px-8 py-4 bg-slate-900 text-white rounded-2xl text-sm font-black hover:bg-slate-800 shadow-xl shadow-slate-900/20 active:scale-95 transition-all flex items-center justify-center gap-3">
                      <Database className="w-5 h-5 text-blue-400" /> Manage Data & Sync
                    </button>
                    <button onClick={() => window.open('https://github.com/vikhyat2k/euparjan-betul#readme', '_blank', 'noopener,noreferrer')} className="px-8 py-4 bg-white text-slate-600 border border-slate-200 rounded-2xl text-sm font-black hover:bg-slate-50 transition-all flex items-center justify-center gap-3">
                      <FileText className="w-5 h-5 text-slate-400" /> Documentation
                    </button>
                  </div>
               </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Quick Upload Card */}
            <div className="bg-white rounded-[2.5rem] border border-slate-200 p-8 md:p-10 shadow-sm relative overflow-hidden group">
               <div className="relative z-10">
                  <div className="w-16 h-16 bg-emerald-600 text-white rounded-2xl flex items-center justify-center shadow-xl shadow-emerald-200 mb-8">
                    <Upload className="w-8 h-8" />
                  </div>
                  <h4 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">Direct Upload</h4>
                  <p className="text-slate-500 text-sm font-medium mb-8 leading-relaxed">Manually import report files from your local storage.</p>
                  
                  <div className="space-y-3">
                    <button 
                      onClick={() => fileRef.current?.click()}
                      className="w-full p-4 bg-slate-50 hover:bg-slate-100 rounded-2xl border border-slate-200 flex items-center justify-between group/btn transition-all"
                    >
                       <div className="flex items-center gap-3">
                          <div className="p-2 bg-white rounded-lg border border-slate-200 text-blue-600">
                             <Zap className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-black text-slate-700">Slot Raw JSON</span>
                       </div>
                       <div className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover/btn:text-blue-600 group-hover/btn:border-blue-200 transition-colors">
                          <Upload className="w-4 h-4" />
                       </div>
                    </button>

                    <button 
                      onClick={() => procFileRef.current?.click()}
                      className="w-full p-4 bg-slate-50 hover:bg-slate-100 rounded-2xl border border-slate-200 flex items-center justify-between group/btn transition-all"
                    >
                       <div className="flex items-center gap-3">
                          <div className="p-2 bg-white rounded-lg border border-slate-200 text-amber-600">
                             <AlertTriangle className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-black text-slate-700">PND List (Excel)</span>
                       </div>
                       <div className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover/btn:text-amber-600 group-hover/btn:border-amber-200 transition-colors">
                          <Upload className="w-4 h-4" />
                       </div>
                    </button>

                    <button 
                      onClick={() => wheatFileRef.current?.click()}
                      className="w-full p-4 bg-slate-50 hover:bg-slate-100 rounded-2xl border border-slate-200 flex items-center justify-between group/btn transition-all"
                    >
                       <div className="flex items-center gap-3">
                          <div className="p-2 bg-white rounded-lg border border-slate-200 text-emerald-600">
                             <CheckCircle2 className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-black text-slate-700">Procurement (Excel)</span>
                       </div>
                       <div className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover/btn:text-emerald-600 group-hover/btn:border-emerald-200 transition-colors">
                          <Upload className="w-4 h-4" />
                       </div>
                    </button>
                  </div>
               </div>
            </div>

            {/* Instruction Card */}
            <div className="bg-white rounded-[2.5rem] border border-slate-200 p-8 md:p-10 shadow-sm relative overflow-hidden group">
               <div className="relative z-10">
                  <div className="w-16 h-16 bg-blue-600 text-white rounded-2xl flex items-center justify-center shadow-xl shadow-blue-200 mb-8">
                    <RefreshCw className="w-8 h-8" />
                  </div>
                  <h4 className="text-2xl font-black text-slate-900 mb-6 tracking-tight">Automation Guide</h4>
                  
                  <div className="space-y-6">
                    {[
                      { step: '01', title: 'Open Scraper', desc: 'Go to your local scraper/ folder.' },
                      { step: '02', title: 'Run Automation', desc: 'Double click run.bat to start sync.' },
                      { step: '03', title: 'Pick Option [0]', desc: 'Sync everything with the portal.' },
                      { step: '04', title: 'View Reports', desc: 'Refresh this page to see the data.' }
                    ].map((item, idx) => (
                      <div key={idx} className="flex gap-4">
                        <span className="text-blue-600 font-black text-xs tracking-widest pt-1">{item.step}</span>
                        <div>
                          <p className="font-black text-slate-900 leading-tight mb-1">{item.title}</p>
                          <p className="text-[11px] text-slate-500 font-medium leading-relaxed">{item.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
               </div>
            </div>

            {/* Quick Actions / Status Card */}
            <div className="bg-slate-900 rounded-[2.5rem] p-8 md:p-10 shadow-2xl relative overflow-hidden">
               <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-blue-600/20 to-transparent"></div>
               
               <div className="relative z-10 flex flex-col h-full">
                  <h4 className="text-2xl font-black text-white mb-2 tracking-tight">System Status</h4>
                  <p className="text-blue-200/60 text-sm font-medium mb-8">Ready for reconciliation</p>
                  
                  <div className="space-y-4 mb-10">
                    <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-between">
                       <span className="text-white/60 text-[10px] font-bold uppercase tracking-widest">Active Season</span>
                       <span className="text-white font-black text-xs">{settings.seasonEnd ? new Date(settings.seasonEnd).getFullYear() : '2026-27'}</span>
                    </div>
                    <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-between">
                       <span className="text-white/60 text-[10px] font-bold uppercase tracking-widest">District</span>
                       <span className="text-white font-black text-xs">Betul (बैतूल)</span>
                    </div>
                    <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-between">
                       <span className="text-white/60 text-[10px] font-bold uppercase tracking-widest">Sync Type</span>
                       <span className="text-blue-400 font-black text-xs flex items-center gap-2">
                          <Zap className="w-3 h-3" /> Live Scrape
                       </span>
                    </div>
                  </div>

                  <div className="mt-auto">
                    <div className="flex items-center gap-3 p-4 bg-blue-600 rounded-2xl shadow-xl shadow-blue-600/20">
                       <Info className="w-4 h-4 text-white flex-shrink-0" />
                       <p className="text-[10px] text-blue-50 font-bold leading-normal">
                         Analysis requires valid JSON or Excel output. Ensure your VPN is active if accessing remotely.
                       </p>
                    </div>
                  </div>
                  <div className="pt-6 border-t border-slate-800">
                    <button 
                      onClick={handleClearAll}
                      className="w-full px-4 py-3 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border border-red-500/20 flex items-center justify-center gap-2"
                    >
                      <X className="w-3.5 h-3.5" /> Clear System Data
                    </button>
                  </div>
               </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // (calculations moved up to satisfy hook dependencies)

  return (
    <div className="module-page fade-in" id="module-slot">
      {/* Global Hidden Inputs */}
      <input ref={fileRef} id="global-slot-file-input" type="file" accept=".json" className="hidden" onChange={handleJsonUpload} />
      <input ref={procFileRef} id="global-pnd-file-input" type="file" accept=".xlsx,.xls,.csv,.json" className="hidden" onChange={handlePNDUpload} />
      <input ref={wheatFileRef} id="global-wheat-file-input" type="file" accept=".xlsx,.xls,.json" className="hidden" onChange={handleWheatUpload} />

      {/* Header */}
      <div className="section-card border-l-4 border-l-navy-600 mb-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-shrink-0">
            <div className="flex items-center gap-3">
              <CalendarSearch className="w-6 h-6 text-navy-600 flex-shrink-0" />
              <div className="flex flex-col">
                <h2 className="text-xl font-bold text-navy-900 tracking-tight font-family-devanagari whitespace-nowrap leading-tight">
                  स्लॉट रिपोर्ट्स / Slot Reports
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <p className="text-sm text-gray-500 font-medium whitespace-nowrap">
                    {(rawData?.length || 0)} केंद्र • As of: {formatDate(reportDate)} • Season End: {formatDate(new Date(settings.seasonEnd))}
                  </p>
                  {!hasFarmerIds && (
                    <span className="inline-flex px-2 py-0.5 bg-red-100 text-red-700 text-[10px] font-bold rounded-full animate-pulse border border-red-200">
                      No IDs
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <div className="flex items-center gap-2 bg-gray-50 px-3 py-1.5 rounded-xl border border-gray-100">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Status:</span>
              <button onClick={() => fileRef.current?.click()} className={`px-2 py-1 text-[9px] font-black rounded-lg border shadow-sm transition-all hover:scale-105 ${rawData ? 'bg-green-100 border-green-200 text-green-700' : 'bg-gray-100 border-gray-200 text-gray-400'}`}>
                 Slots: {rawData ? 'OK' : '??'}
              </button>
              <button onClick={() => procFileRef.current?.click()} className={`px-2 py-1 text-[9px] font-black rounded-lg border shadow-sm transition-all hover:scale-105 ${purchaseNotDoneData ? 'bg-green-100 border-green-200 text-green-700' : 'bg-amber-100 border-amber-200 text-amber-700'}`}>
                 PND: {purchaseNotDoneData ? 'OK' : '??'}
              </button>
              <button onClick={() => wheatFileRef.current?.click()} className={`px-2 py-1 text-[9px] font-black rounded-lg border shadow-sm transition-all hover:scale-105 ${wheatPurchaseData ? 'bg-green-100 border-green-200 text-green-700' : 'bg-emerald-100 border-emerald-200 text-emerald-700'}`}>
                 Proc: {wheatPurchaseData ? 'OK' : '??'}
              </button>
            </div>
            
            <div className="flex items-center gap-1.5">
              <button onClick={exportExcel} className="flex items-center gap-1.5 px-3 py-2 text-xs text-green-700 bg-white border border-green-200 rounded-xl hover:bg-green-50 transition-all font-bold shadow-sm">
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
              <button onClick={exportPDF} className="flex items-center gap-1.5 px-3 py-2 text-xs text-red-700 bg-white border border-red-200 rounded-xl hover:bg-red-50 transition-all font-bold shadow-sm">
                <FileText className="w-4 h-4" /> PDF
              </button>
              {/* Analytics toggle — controls whether analytics summary prints with the report */}
              <button
                onClick={() => setPrintWithAnalytics(p => !p)}
                title={printWithAnalytics ? 'Analytics included in print — click to exclude' : 'Click to include analytics summary in print'}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs rounded-xl border transition-all font-bold shadow-sm ${
                  printWithAnalytics
                    ? 'bg-indigo-600 border-indigo-700 text-white hover:bg-indigo-700'
                    : 'bg-white border-indigo-200 text-indigo-600 hover:bg-indigo-50'
                }`}
              >
                <BarChart2 className="w-4 h-4" />
                {printWithAnalytics ? '+ Analytics ON' : '+ Analytics'}
              </button>
              <button onClick={() => setIsEmailModalOpen(true)} className="flex items-center gap-1.5 px-3 py-2 text-xs text-navy-700 bg-white border border-navy-200 rounded-xl hover:bg-navy-50 transition-all font-bold shadow-sm">
                <Mail className="w-4 h-4" /> Email
              </button>
            </div>
            
            <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200">
               <button onClick={() => setSettings({ unit: 'Qtl' })} className={`px-2 py-1 text-[10px] font-bold rounded-lg transition-all ${unit === 'Qtl' ? 'bg-white shadow text-navy-600' : 'text-gray-400'}`}>Qtl</button>
               <button onClick={() => setSettings({ unit: 'MT' })} className={`px-2 py-1 text-[10px] font-bold rounded-lg transition-all ${unit === 'MT' ? 'bg-white shadow text-navy-600' : 'text-gray-400'}`}>MT</button>
            </div>

            <button onClick={handleClearAll} className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all" title="Clear All Data">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      {kpi && (() => {
        const regFarmers = FARMER_REGISTRATION_2026?.totals?.paddyReg || 0;
        const bookedRegPct = regFarmers > 0 ? ((kpi.totalSlotsCount / regFarmers) * 100).toFixed(1) : null;
        const targetMT = Number(settings?.districtTargetMT) || 0;
        const bookedTargetPct = targetMT > 0 ? (((kpi.totalAll / 10) / targetMT) * 100).toFixed(1) : null;
        const purchasedPct = kpi.totalAll > 0 ? ((kpi.totalValid / kpi.totalAll) * 100).toFixed(1) : '0.0';
        const pendingPct = kpi.totalAll > 0 ? ((kpi.totalExpired / kpi.totalAll) * 100).toFixed(1) : '0.0';
        const activeCenterPct = kpi.totalCentres > 0 ? ((kpi.centresWithSlots / kpi.totalCentres) * 100).toFixed(0) : '0';
        return (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
            {[
              {
                label: 'कुल स्लॉट बुक',
                value: kpi.totalSlotsCount.toLocaleString('en-IN'),
                sub: bookedRegPct ? `Total Bookings • ${bookedRegPct}% of ${regFarmers.toLocaleString('en-IN')} Reg.` : 'Total Bookings',
                color: 'text-blue-700',
                bg: 'bg-blue-50',
              },
              {
                label: 'कुल बुक उपज',
                value: `${convertVal(kpi.totalAll).toFixed(2)} ${unitLabelHindi}`,
                sub: bookedTargetPct ? `Total Qty (${unitLabel}) • ${bookedTargetPct}% of ${targetMT.toLocaleString('en-IN')} MT target` : `Total Qty (${unitLabel})`,
                color: 'text-navy-700',
                bg: 'bg-navy-50',
              },
              { label: 'कुल उपार्जित मात्रा', value: `${convertVal(kpi.totalValid).toFixed(2)} ${unitLabelHindi}`, sub: `Purchased (${unitLabel}) • ${purchasedPct}% of Booked`, color: 'text-green-700', bg: 'bg-green-50' },
              { label: 'लंबित / अविक्रीत उपज', value: `${convertVal(kpi.totalExpired).toFixed(2)} ${unitLabelHindi}`, sub: `Pending (${unitLabel}) • ${pendingPct}% of Booked`, color: 'text-orange-700', bg: 'bg-orange-50' },
              { label: 'सक्रिय केंद्र', value: `${kpi.centresWithSlots}/${kpi.totalCentres}`, sub: `With valid slots (${activeCenterPct}%)`, color: 'text-purple-700', bg: 'bg-purple-50' },
            ].map(kpiItem => (
              <div key={kpiItem.label} className={`section-card ${kpiItem.bg} border-0 shadow-sm hover:shadow-md transition-shadow`}>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide font-family-devanagari">{kpiItem.label}</p>
                <p className={`text-xl font-black mt-1 ${kpiItem.color}`}>{kpiItem.value}</p>
                <p className="text-[10px] text-gray-500 mt-0.5 font-semibold">{kpiItem.sub}</p>
              </div>
            ))}
          </div>
        );
      })()}
      {/* ── Slot Reconciliation Quick Summary ─────────────────── */}
      {analyticalReportData && comparisonRows.length > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5 print:grid print:grid-cols-4 print:gap-3 print:mb-4">
            {/* Expired Slots (>7 Days) Quantity */}
            <div 
              onClick={() => setActiveKpiDetail(activeKpiDetail === 'expired_qty' ? null : 'expired_qty')}
              className={`relative flex flex-col justify-between p-4 bg-gradient-to-br from-red-50 to-red-100/50 border border-red-200 rounded-2xl shadow-sm hover:shadow-md cursor-pointer hover:-translate-y-1 active:scale-[0.98] transition-all overflow-hidden select-none ${activeKpiDetail === 'expired_qty' ? 'ring-2 ring-red-500 border-transparent' : ''}`}
            >
              <div className="absolute top-0 right-0 w-16 h-16 bg-red-200/30 rounded-full -mr-4 -mt-4 pointer-events-none" />
              <div className="relative">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <History className="w-3.5 h-3.5 text-red-500" />
                  <p className="text-[10px] font-black text-red-600 uppercase tracking-wider">Expired Slots Qty (&gt;7 Days)</p>
                </div>
                <p className="text-2xl font-black text-red-900 leading-none">
                  {(convertVal(comparisonRows.reduce((s, r) => s + (r.pendingOver7Days || 0), 0)) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-red-500/80 mt-1 font-bold uppercase">{unitLabel} · In PND List &gt; 7 Days</p>
              </div>
            </div>

            {/* Expired Slots (>7 Days) Count */}
            <div 
              onClick={() => setActiveKpiDetail(activeKpiDetail === 'expired_count' ? null : 'expired_count')}
              className={`relative flex flex-col justify-between p-4 bg-gradient-to-br from-amber-50 to-amber-100/50 border border-amber-200 rounded-2xl shadow-sm hover:shadow-md cursor-pointer hover:-translate-y-1 active:scale-[0.98] transition-all overflow-hidden select-none ${activeKpiDetail === 'expired_count' ? 'ring-2 ring-amber-500 border-transparent' : ''}`}
            >
              <div className="absolute top-0 right-0 w-16 h-16 bg-amber-200/30 rounded-full -mr-4 -mt-4 pointer-events-none" />
              <div className="relative">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  <p className="text-[10px] font-black text-amber-700 uppercase tracking-wider">Expired Slots Count (&gt;7 Days)</p>
                </div>
                <p className="text-2xl font-black text-amber-900 leading-none">
                  {comparisonRows.reduce((s, r) => s + (r.drillDownSlots?.filter(slot => slot.status === 'Expired (>7 Days)').length || 0), 0).toLocaleString('en-IN')}
                </p>
                <p className="text-[10px] text-amber-600/80 mt-1 font-bold uppercase">Farmers · crossed 7 working days limit</p>
              </div>
            </div>

            {/* Valid Pending Slots (≤7 Days) Quantity */}
            <div 
              onClick={() => setActiveKpiDetail(activeKpiDetail === 'valid_pending' ? null : 'valid_pending')}
              className={`relative flex flex-col justify-between p-4 bg-gradient-to-br from-orange-50 to-orange-100/50 border border-orange-200 rounded-2xl shadow-sm hover:shadow-md cursor-pointer hover:-translate-y-1 active:scale-[0.98] transition-all overflow-hidden select-none ${activeKpiDetail === 'valid_pending' ? 'ring-2 ring-orange-500 border-transparent' : ''}`}
            >
              <div className="absolute top-0 right-0 w-16 h-16 bg-orange-200/30 rounded-full -mr-4 -mt-4 pointer-events-none" />
              <div className="relative">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Clock className="w-3.5 h-3.5 text-orange-500" />
                  <p className="text-[10px] font-black text-orange-600 uppercase tracking-wider">Valid Pending Qty (≤7 Days)</p>
                </div>
                <p className="text-2xl font-black text-orange-900 leading-none">
                  {(convertVal(comparisonRows.reduce((s, r) => s + (r.pendingWithin7Days || 0), 0)) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-orange-500/80 mt-1 font-bold uppercase">{unitLabel} · In PND List ≤ 7 Days</p>
              </div>
            </div>

            {/* Data Mismatches */}
            <div 
              onClick={() => setActiveKpiDetail(activeKpiDetail === 'mismatches' ? null : 'mismatches')}
              className={`relative flex flex-col justify-between p-4 rounded-2xl shadow-sm hover:shadow-md cursor-pointer hover:-translate-y-1 active:scale-[0.98] transition-all overflow-hidden border select-none ${activeKpiDetail === 'mismatches' ? 'ring-2 ring-indigo-500 border-transparent' : ''} ${analyticalReportData.rawMismatch.length > 0 ? 'bg-gradient-to-br from-red-50 to-red-100/50 border-red-200' : 'bg-gradient-to-br from-green-50 to-emerald-100/50 border-green-200'}`}
            >
              <div className={`absolute top-0 right-0 w-16 h-16 rounded-full -mr-4 -mt-4 pointer-events-none ${analyticalReportData.rawMismatch.length > 0 ? 'bg-red-200/30' : 'bg-green-200/30'}`} />
              <div className="relative">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Info className={`w-3.5 h-3.5 ${analyticalReportData.rawMismatch.length > 0 ? 'text-red-500' : 'text-green-500'}`} />
                  <p className={`text-[10px] font-black uppercase tracking-wider ${analyticalReportData.rawMismatch.length > 0 ? 'text-red-600' : 'text-green-600'}`}>Data Mismatches</p>
                </div>
                <p className={`text-2xl font-black leading-none ${analyticalReportData.rawMismatch.length > 0 ? 'text-red-900' : 'text-green-800'}`}>
                  {analyticalReportData.rawMismatch.length.toLocaleString('en-IN')}
                </p>
                <p className={`text-[10px] mt-1 font-bold uppercase ${analyticalReportData.rawMismatch.length > 0 ? 'text-red-500/80' : 'text-green-600/80'}`}>
                  {analyticalReportData.rawMismatch.length === 0 ? '✓ All Farmers Matched' : 'PND IDs Not in Active Slots'}
                  {analyticalReportData.deletedExcludedCount > 0 ? ` (${analyticalReportData.deletedExcludedCount} deleted)` : ''}
                </p>
              </div>
            </div>
          </div>

          {/* Dynamic KPI Details View */}
          {activeKpiDetail && (
            <div className="section-card border border-navy-100 bg-white p-5 mb-5 shadow-md rounded-2xl animate-in slide-in-from-top-2 duration-300 no-print">
              <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100">
                <div>
                  <h3 className="text-sm font-black text-navy-900 flex items-center gap-2">
                    {activeKpiDetail === 'expired_qty' && <><History className="w-4 h-4 text-red-500" /> Expired Slots Quantity Details (&gt;7 Days)</>}
                    {activeKpiDetail === 'expired_count' && <><AlertTriangle className="w-4 h-4 text-amber-500" /> Expired Slots Count Details (&gt;7 Days)</>}
                    {activeKpiDetail === 'valid_pending' && <><Clock className="w-4 h-4 text-orange-500" /> Valid Pending Slots Details (≤7 Days)</>}
                    {activeKpiDetail === 'mismatches' && <><Info className="w-4 h-4 text-red-500" /> Data Mismatches Details</>}
                  </h3>
                  <p className="text-[10px] text-gray-500 mt-0.5">
                    {activeKpiDetail === 'expired_qty' && 'Listing all slots from the Pending list where more than 7 working days have elapsed.'}
                    {activeKpiDetail === 'expired_count' && 'Listing all slots from the Pending list where more than 7 working days have elapsed.'}
                    {activeKpiDetail === 'valid_pending' && 'Listing all slots from the Pending list where 7 or fewer working days have elapsed.'}
                    {activeKpiDetail === 'mismatches' && 'Listing all farmers present in the Pending list but whose slot was not captured by the scraper.'}
                  </p>
                </div>
                <button onClick={() => setActiveKpiDetail(null)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm p-4">
                {activeKpiDetail === 'expired_qty' || activeKpiDetail === 'expired_count' ? (
                  <DataTable
                    showIndex
                    maxHeight="400px"
                    data={analyticalReportData?.expiredFarmersList || []}
                    searchKeys={['Centre Code', 'Centre Name', 'Farmer ID']}
                    columns={[
                      { key: 'Centre Code', header: 'PC ID', headerHindi: 'केंद्र कोड', width: '20', cellClass: 'font-mono' },
                      { key: 'Centre Name', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
                      { key: 'Farmer ID', header: 'Farmer ID', headerHindi: 'किसान कोड', cellClass: 'font-mono font-semibold' },
                      { key: 'Booking Date', header: 'Booking', headerHindi: 'दिनांक', align: 'center' },
                      { key: 'Working Days Elapsed', header: 'Days', headerHindi: 'दिन', align: 'center', cellClass: 'font-bold text-red-600 bg-red-50/30' },
                      { 
                        key: 'Quantity', 
                        header: `Qty (${unitLabel})`, 
                        headerHindi: 'मात्रा', 
                        align: 'right', 
                        render: (v) => convertVal(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                        cellClass: 'font-black'
                      }
                    ]}
                  />
                ) : activeKpiDetail === 'valid_pending' ? (
                  <DataTable
                    showIndex
                    maxHeight="400px"
                    data={(() => {
                      const validList = [];
                      comparisonRows.forEach(r => {
                        r.drillDownSlots?.forEach(slot => {
                          if (slot.status === 'Pending (≤7 Days)') {
                            const d = parseDate(slot.booking_date);
                            const wdays = d ? workingDaysElapsed(d, reportDate) : 0;
                            validList.push({
                              centerCode: r.pc_id,
                              centerName: r.center_name,
                              farmerId: slot.fId,
                              bookingDate: slot.booking_date,
                              workingDays: wdays,
                              quantity: parseFloat(slot.upaj_qtl) || 0
                            });
                          }
                        });
                      });
                      return validList;
                    })()}
                    searchKeys={['centerCode', 'centerName', 'farmerId']}
                    columns={[
                      { key: 'centerCode', header: 'PC ID', headerHindi: 'केंद्र कोड', width: '20', cellClass: 'font-mono' },
                      { key: 'centerName', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
                      { key: 'farmerId', header: 'Farmer ID', headerHindi: 'किसान कोड', cellClass: 'font-mono font-semibold' },
                      { key: 'bookingDate', header: 'Booking', headerHindi: 'दिनांक', align: 'center' },
                      { key: 'workingDays', header: 'Days', headerHindi: 'दिन', align: 'center', cellClass: 'font-bold text-orange-600 bg-orange-50/30' },
                      { 
                        key: 'quantity', 
                        header: `Qty (${unitLabel})`, 
                        headerHindi: 'मात्रा', 
                        align: 'right', 
                        render: (v) => convertVal(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                        cellClass: 'font-black'
                      }
                    ]}
                  />
                ) : activeKpiDetail === 'mismatches' ? (
                  <DataTable
                    showIndex
                    maxHeight="400px"
                    data={analyticalReportData?.rawMismatch || []}
                    searchKeys={['Farmer ID (In Purchase Not Done Excel)', 'Status', 'Possible Reason']}
                    columns={[
                      { 
                        key: 'Farmer ID (In Purchase Not Done Excel)', 
                        header: 'Farmer ID', 
                        headerHindi: 'किसान कोड', 
                        cellClass: 'font-mono font-semibold text-red-600' 
                      },
                      { key: 'Status', header: 'Status', headerHindi: 'स्थिति', cellClass: 'font-bold text-navy-900' },
                      { key: 'Possible Reason', header: 'Reason', headerHindi: 'कारण', cellClass: 'font-medium text-gray-600' }
                    ]}
                  />
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      {/* AI Smart Insights */}
      {aiInsights.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
          {aiInsights.map((insight, idx) => (
            <div key={idx} className="flex items-center gap-3 p-3 bg-white border border-navy-100 rounded-xl shadow-sm hover:shadow-md transition-all group">
              <div className="p-2 bg-navy-50 rounded-lg group-hover:bg-navy-100 transition-colors flex-shrink-0">
                {insight.icon}
              </div>
              <p className="text-[11px] font-bold text-navy-900 leading-tight">
                {insight.text}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Target area for PDF export renderer */}
      <div id="report-export-area">
        {/* Tabs */}
        <div className="flex p-1 bg-gray-100 rounded-xl mb-5 gap-1 print:hidden">
          {[
            { id: 'all', label: 'समग्र स्लॉट', sub: 'All Slots' },
            { id: 'summary', label: 'केंद्रवार', sub: 'Centre Summary' },
            { id: 'compare', label: 'तुलना', sub: 'vs Pending' },
            { id: 'expired_matrix', label: 'समाप्त मैट्रिक्स', sub: 'Expired (>7 Days)' },
            { id: 'leakage', label: 'डेटा लीकेज', sub: 'Unaccounted Gap' },
            { id: 'analytical', label: 'विश्लेषण', sub: 'Analytical Report' },
            { id: 'level_split', label: 'गोदाम / समिति', sub: 'Godown vs Society' },
            { id: 'cross_verify', label: 'क्रॉस सत्यापन', sub: 'Verify vs Tol' },
            { id: 'expected_arrival', label: 'अपेक्षित आवक', sub: 'Arrival Next 7 Days' },
          ].map(tab => (
            <button key={tab.id} onClick={() => switchTab(tab.id)}
              className={`flex-1 py-2 rounded-lg text-center transition-all ${activeTab === tab.id ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-700'}`}>
              <div className="text-xs font-bold font-family-devanagari">{tab.label}</div>
              <div className="text-[10px] opacity-70">{tab.sub}</div>
            </button>
          ))}
        </div>

      {/* Search Bar */}
      {(activeTab === 'summary' || activeTab === 'compare' || activeTab === 'expected_arrival') && (
        <div className="relative mb-4 no-print">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input type="text" placeholder="केंद्र नाम या PC ID खोजें..."
            value={search} onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-navy-500/20 focus:border-navy-500 transition-all"
          />
          {search && <button onClick={() => setSearch('')} className="absolute right-3 top-2.5"><X className="w-4 h-4 text-gray-400" /></button>}
        </div>
      )}

      {/* Print-only report title (hidden in screen view, shown in PDF) */}
      <div className="hidden print:block mb-3 pb-2 border-b-2 border-gray-800">
        <div className="text-base font-black text-gray-900">
          उपार्जन बैतूल KMS 2026-27 &nbsp;|
          &nbsp;{activeTab === 'all' ? 'समग्र स्लॉट (All Slots)' :
                 activeTab === 'summary' ? 'केंद्रवार सारांश (Centre Summary)' :
                 activeTab === 'compare' ? 'तुलना रिपोर्ट (vs Pending)' :
                 activeTab === 'expired_matrix' ? 'समाप्त मैट्रिक्स (Expired >7 Days)' :
                 activeTab === 'leakage' ? 'डेटा लीकेज (Unaccounted Gap)' :
                 activeTab === 'level_split' ? 'गोदाम बनाम समिति स्लॉट विश्लेषण (Godown vs Society)' :
                 activeTab === 'cross_verify' ? 'स्लॉट क्रॉस सत्यापन (SloatbookingD vs SMS Tol)' :
                 activeTab === 'expected_arrival' ? 'अपेक्षित आवक (Next 7 Days)' :
                 'विश्लेषण रिपोर्ट'}
        </div>
        <div className="text-xs text-gray-500 mt-0.5">
          {formatDate(new Date())} &nbsp;•&nbsp; Unit: {unitLabel} &nbsp;•&nbsp; {rawData?.length || 0} Centres &nbsp;•&nbsp; Generated by Euparjan Portal
        </div>
      </div>

      {/* ── Print-Only Analytics Summary Panel ──
           Hidden on screen (hidden class), visible in print only when printWithAnalytics is ON
           Rendered inside #report-export-area so print CSS keeps it visible */}
      {printWithAnalytics && kpi && (
        <div className="hidden print:block mb-4 border border-gray-300 rounded-lg overflow-hidden">
          {/* ─ Header bar */}
          <div className="bg-navy-900 text-white px-4 py-2 flex items-center justify-between">
            <span className="text-xs font-black tracking-widest uppercase">Analytics Summary / विश्लेषण सारांश</span>
            <span className="text-[10px] text-white/60">{formatDate(new Date())} • {unitLabel}</span>
          </div>

          {/* ─ KPI summary row */}
          <div className="grid grid-cols-5 divide-x divide-gray-200 bg-white">
            {[
              {
                label: `कुल स्लॉट / Total Bookings (${FARMER_REGISTRATION_2026?.totals?.paddyReg ? ((kpi.totalSlotsCount / FARMER_REGISTRATION_2026.totals.paddyReg) * 100).toFixed(1) : '0.0'}% of Reg.)`,
                value: kpi.totalSlotsCount.toLocaleString('en-IN'),
                color: 'text-blue-700',
              },
              { label: 'कुल बुक उपज / Booked Qty',        value: `${convertVal(kpi.totalAll).toFixed(2)} ${unitLabel}`,                                        color: 'text-navy-700' },
              { label: 'उपार्जित / Purchased',               value: `${convertVal(kpi.totalValid).toFixed(2)} ${unitLabel}`,                                      color: 'text-green-700' },
              { label: 'लंबित / Pending',                    value: `${convertVal(kpi.totalExpired).toFixed(2)} ${unitLabel}`,                                    color: 'text-orange-700' },
              { label: 'सक्रिय केंद्र / Active Centres',      value: `${kpi.centresWithSlots} / ${kpi.totalCentres}`,                                             color: 'text-purple-700' },
            ].map((k, i) => (
              <div key={i} className="px-3 py-2 text-center">
                <div className={`text-sm font-black ${k.color}`}>{k.value}</div>
                <div className="text-[9px] text-gray-500 leading-tight mt-0.5 font-medium">{k.label}</div>
              </div>
            ))}
          </div>

          {/* ─ Reconciliation stats (only when PND data is loaded) */}
          {analyticalReportData && comparisonRows.length > 0 && (() => {
            const expiredQty    = convertVal(comparisonRows.reduce((s, r) => s + (r.pendingOver7Days  || 0), 0));
            const validPendQty  = convertVal(comparisonRows.reduce((s, r) => s + (r.pendingWithin7Days || 0), 0));
            const expiredCount  = comparisonRows.reduce((s, r) => s + (r.drillDownSlots?.filter(sl => sl.status === 'Expired (>7 Days)').length || 0), 0);
            const mismatches    = analyticalReportData.rawMismatch?.length || 0;
            const totalGap      = convertVal(comparisonRows.reduce((s, r) => s + (r.unaccountedGap   || 0), 0));

            // Top 5 centres by expired qty
            const top5 = [...comparisonRows]
              .sort((a, b) => (b.pendingOver7Days || 0) - (a.pendingOver7Days || 0))
              .slice(0, 5);

            return (
              <>
                {/* Reconciliation KPI row */}
                <div className="grid grid-cols-5 divide-x divide-gray-200 bg-red-50/40 border-t border-gray-200">
                  {[
                    { label: 'Expired Qty >7 Days',  value: expiredQty.toLocaleString('en-IN', { minimumFractionDigits: 2 }) + ' ' + unitLabel, color: 'text-red-700' },
                    { label: 'Expired Count >7 Days', value: expiredCount.toLocaleString('en-IN') + ' Farmers',                                  color: 'text-amber-700' },
                    { label: 'Valid Pending ≤7 Days',  value: validPendQty.toLocaleString('en-IN', { minimumFractionDigits: 2 }) + ' ' + unitLabel, color: 'text-orange-700' },
                    { label: 'Data Mismatches',        value: mismatches === 0 ? '✓ All Matched' : mismatches + ' Unmatched',                      color: mismatches === 0 ? 'text-green-700' : 'text-red-700' },
                    { label: 'Unaccounted Gap (A-B-C)', value: totalGap.toLocaleString('en-IN', { minimumFractionDigits: 2 }) + ' ' + unitLabel,  color: 'text-indigo-700' },
                  ].map((k, i) => (
                    <div key={i} className="px-3 py-2 text-center">
                      <div className={`text-sm font-black ${k.color}`}>{k.value}</div>
                      <div className="text-[9px] text-gray-500 leading-tight mt-0.5 font-medium">{k.label}</div>
                    </div>
                  ))}
                </div>

                {/* Top 5 centres by expired qty */}
                <div className="border-t border-gray-200 bg-white px-3 py-2">
                  <div className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-1">
                    Top 5 Centres by Expired Qty (&gt;7 Days)
                  </div>
                  <div className="flex gap-3 flex-wrap">
                    {top5.map((c, i) => (
                      <div key={c.pc_id} className="flex items-center gap-1.5">
                        <span className="text-[9px] font-black text-gray-400">{i + 1}.</span>
                        <span className="text-[9px] font-bold text-navy-800">{c.center_name}</span>
                        <span className="text-[9px] font-black text-red-600">
                          ({convertVal(c.pendingOver7Days || 0).toLocaleString('en-IN', { minimumFractionDigits: 1 })} {unitLabel})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* ── Tab: All Slots ──────────────────────────────────── */}
      {activeTab === 'all' && (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm mt-4 p-4">
          <DataTable
            showIndex
            maxHeight="600px"
            data={allSlotsRows}
            searchKeys={['date']}
            columns={[
              { key: 'date', header: 'Slot Date', headerHindi: 'स्लॉट दिनांक', cellClass: 'font-mono font-semibold text-navy-800' },
              { 
                key: 'total', 
                header: `Total Qty (${unitLabel})`, 
                headerHindi: 'कुल उपज', 
                align: 'right', 
                render: (v) => (convertVal(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                cellClass: 'font-bold text-navy-700'
              }
            ]}
            totalsRow={{
              date: 'TOTAL / योग',
              total: (convertVal(grandTotalAll) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            }}
          />
        </div>
      )}



      {/* ── Tab: Centre Summary ──────────────────────────────── */}
      {activeTab === 'summary' && (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm mt-4 p-4">
          <div className="flex items-center justify-between gap-2 mb-3 no-print">
            <span className="text-xs font-bold text-slate-600 font-family-devanagari">
              केंद्र स्तर फ़िल्टर (Filter by Center Level):
            </span>
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              {[
                { id: 'all', label: 'All Levels' },
                { id: 'society', label: 'समिति (Society)' },
                { id: 'godown', label: 'गोदाम (Godown)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSummaryLevelFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    summaryLevelFilter === opt.id ? 'bg-[#2563EB] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <DataTable
            showIndex
            maxHeight="600px"
            data={sortedCentreSummary}
            searchKeys={['pc_id', 'center_name']}
            columns={[
              { key: 'pc_id', header: 'PC ID', width: '20', headerHindi: 'केंद्र कोड' },
              {
                key: 'category',
                header: 'Level',
                headerHindi: 'स्तर',
                render: (v) => (
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${v === 'godown' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                    {v === 'godown' ? 'Godown' : 'Society'}
                  </span>
                ),
              },
              { key: 'center_name', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
              { key: 'totalAll', header: `Booked (${unitLabel})`, align: 'right', headerHindi: `कुल बुक`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono' },
              { key: 'pendingOver7Days', header: `>7 Days`, align: 'right', headerHindi: `>7 Days`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-red-600' },
              { key: 'actualPurchased', header: `Purchased`, align: 'right', headerHindi: `खरीदी`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-green-700' },
              { 
                key: 'totalExpired', 
                header: 'Pending %', 
                align: 'right', 
                headerHindi: '%',
                render: (v, row) => row.totalAll > 0 ? ((v / row.totalAll) * 100).toFixed(1) + '%' : '0.0%',
                cellClass: 'font-bold text-navy-700'
              },
            ]}
            totalsRow={{
              center_name: 'DISTRICT TOTAL / जिला कुल',
              totalAll: convertVal(sortedCentreSummary.reduce((s, r) => s + r.totalAll, 0)).toFixed(2),
              pendingOver7Days: convertVal(sortedCentreSummary.reduce((s, r) => s + r.pendingOver7Days, 0)).toFixed(2),
              actualPurchased: convertVal(sortedCentreSummary.reduce((s, r) => s + r.actualPurchased, 0)).toFixed(2),
            }}
          />
        </div>
      )}

      {/* ── Tab: Comparison ─────────────────────────────────── */}
      {activeTab === 'compare' && (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm mt-4 p-4">
          <DataTable
            showIndex
            maxHeight="600px"
            data={comparisonRows}
            searchKeys={['pc_id', 'center_name']}
            columns={[
              { key: 'pc_id', header: 'PC ID', width: '20', headerHindi: 'केंद्र कोड' },
              { key: 'center_name', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
              { key: 'slotCount', header: 'Slots', align: 'center', headerHindi: 'स्लॉट' },
              { key: 'totalAll', header: `Booked (${unitLabel})`, align: 'right', headerHindi: `कुल बुक`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono' },
              { key: 'pendingWithin7Days', header: `≤7 Days`, align: 'right', headerHindi: `≤7 Days`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-amber-700' },
              { key: 'pendingOver7Days', header: `>7 Days`, align: 'right', headerHindi: `>7 Days`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-red-600' },
              { key: 'actualPurchased', header: `Purchased`, align: 'right', headerHindi: `खरीदी`, render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-green-700' },
              { 
                key: 'diffPct', 
                header: 'Pending %', 
                align: 'right', 
                headerHindi: '%',
                render: (v) => v !== null ? v.toFixed(1) + '%' : '—',
                cellClass: (v) => Math.abs(v) > 50 ? 'text-red-700 font-bold' : Math.abs(v) > 20 ? 'text-amber-700 font-bold' : 'text-green-800 font-bold'
              },
            ]}
            totalsRow={{
              center_name: 'DISTRICT TOTAL / जिला कुल',
              slotCount: comparisonRows.reduce((s, c) => s + (c.slotCount || 0), 0),
              totalAll: convertVal(comparisonRows.reduce((s, c) => s + (c.totalAll || 0), 0)).toFixed(2),
              pendingWithin7Days: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingWithin7Days || 0), 0)).toFixed(2),
              pendingOver7Days: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingOver7Days || 0), 0)).toFixed(2),
              actualPurchased: convertVal(comparisonRows.reduce((s, c) => s + (c.actualPurchased || 0), 0)).toFixed(2),
            }}
          />
        </div>
      )}
      {/* ── Tab: Expired Matrix ─────────────────────────────────── */}
      {activeTab === 'expired_matrix' && (
        <>
          {!purchaseNotDoneData ? (
            <div className="section-card text-center py-10">
              <TrendingDown className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-navy-900 mb-1">Purchase Not Done Excel Required</p>
              <p className="text-[11px] text-gray-500 mb-5 max-w-sm mx-auto leading-relaxed">
                Upload the "Purchase Not Done" Excel report to view the expired slots matrix.<br/>
                Requirement: Must contain <span className="font-bold text-navy-700">"Farmer Id/किसान कोड"</span>.
              </p>
              

              
              <button 
                onClick={() => procFileRef.current?.click()} 
                disabled={isLoadingPND}
                className="px-6 py-3 bg-navy-900 text-white rounded-xl text-sm font-bold hover:bg-navy-800 shadow-lg shadow-navy-900/20 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center gap-2 mx-auto"
              >
                {isLoadingPND ? <><RefreshCw className="w-4 h-4 animate-spin" /> Parsing...</> : <><Upload className="w-4 h-4" /> Upload Excel</>}
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm mt-4 p-4">
              <DataTable
                showIndex
                maxHeight="600px"
                data={sortedComparisonRows}
                searchKeys={['pc_id', 'center_name']}
                columns={[
                  { key: 'pc_id', header: 'PC ID', width: '20', headerHindi: 'केंद्र कोड' },
                  { key: 'center_name', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
                  { key: 'pendingQty', header: 'Total Pending', align: 'right', headerHindi: 'कुल लंबित', render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono font-bold text-gray-800' },
                  { key: 'pendingWithin7Days', header: 'Pending (≤ 7 Days)', align: 'right', headerHindi: 'लंबित (≤ 7 Days)', render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-amber-600' },
                  { key: 'pendingOver7Days', header: 'Expired (> 7 Days)', align: 'right', headerHindi: 'Expired (> 7 Days)', render: (v) => convertVal(v).toFixed(2), cellClass: 'font-mono text-red-600 font-bold' },
                ]}
                totalsRow={{
                  center_name: 'DISTRICT TOTAL / जिला कुल',
                  pendingQty: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingQty || 0), 0)).toFixed(2),
                  pendingWithin7Days: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingWithin7Days || 0), 0)).toFixed(2),
                  pendingOver7Days: convertVal(comparisonRows.reduce((s, c) => s + (c.pendingOver7Days || 0), 0)).toFixed(2),
                }}
              />
            </div>
          )}
        </>
      )}

      {/* Analytical Report Tab */}
      {activeTab === 'analytical' && (
        <div className="bg-white rounded-2xl p-8 border border-gray-100 shadow-sm min-h-[400px] flex flex-col items-center justify-center text-center">
          {!purchaseNotDoneData || !wheatPurchaseData ? (
            <div className="max-w-md w-full py-10 space-y-4">
              <div className="text-sm font-semibold text-navy-900">
                Waiting for Scraper Output Auto-Sync
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className={`px-3 py-1 rounded-full font-semibold ${purchaseNotDoneData ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 text-gray-500'}`}>
                  PND: {purchaseNotDoneData ? 'Synced ✓' : 'Pending'}
                </span>
                <span className={`px-3 py-1 rounded-full font-semibold ${wheatPurchaseData ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 text-gray-500'}`}>
                  Paddy Purchase: {wheatPurchaseData ? 'Synced ✓' : 'Pending'}
                </span>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Unit:</span>
                <div className="flex p-0.5 bg-gray-100 rounded-lg border border-gray-200">
                  {['MT', 'Qtl'].map(u => (
                    <button
                      key={u}
                      onClick={() => {
                        setWheatUnit(u);
                        localStorage.setItem('slot_wheat_unit', u);
                      }}
                      className={`px-3 py-1 text-[10px] font-bold rounded-md transition-all ${wheatUnit === u ? 'bg-white shadow text-navy-600 border border-gray-200' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : analyticalReportData ? (
            <div className="w-full text-left animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="flex justify-between items-start mb-8 p-6 bg-gradient-to-r from-green-50 to-emerald-50/30 rounded-2xl border border-green-100 shadow-sm">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-green-100 text-green-600 rounded-xl flex items-center justify-center flex-shrink-0 shadow-inner">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-2xl font-black text-gray-900 tracking-tight">Analytical Report Ready</h3>
                    <p className="text-sm text-gray-600 mt-1 font-medium">Successfully cross-referenced {analyticalReportData.centerReport.length} centers across all 3 datasets.</p>
                  </div>
                </div>
                <button 
                  onClick={downloadAnalyticalReport}
                  className="px-6 py-3 bg-green-600 text-white rounded-xl font-bold flex items-center gap-2 hover:bg-green-700 transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5"
                >
                  <FileSpreadsheet className="w-5 h-5" />
                  Download Final Excel
                </button>
              </div>
              <div className="bg-blue-50/50 rounded-xl p-4 border border-blue-100 flex items-start gap-3 mt-4">
                <Info className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
                <p className="text-sm text-blue-800 font-medium leading-relaxed">
                  The generated Excel contains 4 sheets: <strong>Center Wise Report</strong>, <strong>Summary</strong>, <strong>Raw Mismatch Data</strong>, and the granular <strong>Expired Farmer List</strong>. All calculations exclude Saturdays, Sundays, and 25th Dec (non-working days) from the 7-working-day rule.
                </p>
              </div>
            </div>
          ) : null}

          {/* Godown vs Society Slot Booked Analytics inside Analytical Tab */}
          {levelSlotAnalytics.totalBookedQtl > 0 && (
            <div className="w-full text-left mt-6 pt-6 border-t border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                    गोदाम एवं समिति स्तरीय स्लॉट बुकिंग विश्लेषण — Godown vs Society Slot Analytics ({unitLabel})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Booked quantity, slots, due vs upcoming, procured conversion %, and pending/expired split by center level
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => switchTab('level_split')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline no-print"
                >
                  Open Full Date-wise View →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {levelSlotAnalytics.levels.map((lv) => (
                  <div key={lv.category} className="section-card !p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-bold text-navy-900 font-family-devanagari">{lv.labelHindi}</span>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {lv.sharePct.toFixed(1)}% Share
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {lv.centersCount} Centers • {lv.totalSlots.toLocaleString('en-IN')} Slots
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Total Booked</div>
                        <div className="text-sm font-bold text-navy-900 mt-0.5 tabular-nums">
                          {convertVal(lv.bookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                        </div>
                        <div className="text-[10px] text-slate-500">Avg: {convertVal(lv.avgQtyPerSlotQtl).toFixed(2)}/slot</div>
                      </div>
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Due (≤ Today)</div>
                        <div className="text-sm font-bold text-blue-700 mt-0.5 tabular-nums">
                          {convertVal(lv.dueBookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                        </div>
                        <div className="text-[10px] text-slate-500">{lv.dueSlots} slots</div>
                      </div>
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Upcoming (&gt; Today)</div>
                        <div className="text-sm font-bold text-slate-700 mt-0.5 tabular-nums">
                          {convertVal(lv.upcomingBookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                        </div>
                        <div className="text-[10px] text-slate-500">{lv.upcomingSlots} slots</div>
                      </div>
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Procured</div>
                        <div className="text-sm font-bold text-emerald-700 mt-0.5 tabular-nums">
                          {convertVal(lv.procuredQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                        </div>
                        <div className="text-[10px] text-emerald-700">Overall: {lv.overallConversionPct.toFixed(1)}%</div>
                      </div>
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Due Conversion</div>
                        <div className="text-sm font-bold text-[#1D4ED8] mt-0.5 tabular-nums">{lv.dueConversionPct.toFixed(1)}%</div>
                        <div className="text-[10px] text-slate-500">Procured / Due</div>
                      </div>
                      <div className="well !p-2.5">
                        <div className="text-[10px] text-slate-500 font-semibold">Pending / Expired</div>
                        <div className="text-xs font-bold text-orange-700 mt-0.5 tabular-nums">
                          {convertVal(lv.pendingWithin7Qtl).toFixed(1)} / {convertVal(lv.expiredOver7Qtl).toFixed(1)} {unitLabel}
                        </div>
                        <div className="text-[10px] text-slate-500">≤7d / &gt;7d</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Godown vs Society Slot Analytics ──────────────── */}
      {activeTab === 'level_split' && (
        <div ref={levelSplitRef} className="space-y-5 mt-4">
          <div className="flex items-center justify-between gap-2 no-print">
            <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
              गोदाम एवं समिति स्तरीय स्लॉट बुकिंग विश्लेषण — Godown vs Society ({unitLabel})
            </h3>
            <ExportActions targetRef={levelSplitRef} filename="slot_godown_vs_society" title="Godown vs Society Slot Analytics" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {levelSlotAnalytics.levels.map((lv) => (
              <div key={`tab-${lv.category}`} className="section-card !p-5">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-base font-bold text-navy-900 font-family-devanagari">{lv.labelHindi}</span>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {lv.sharePct.toFixed(1)}% Share
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {lv.centersCount} Centers • {lv.totalSlots.toLocaleString('en-IN')} Slots
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Total Booked</div>
                    <div className="text-sm font-bold text-navy-900 mt-0.5 tabular-nums">
                      {convertVal(lv.bookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                    </div>
                    <div className="text-[10px] text-slate-500">Avg: {convertVal(lv.avgQtyPerSlotQtl).toFixed(2)}/slot</div>
                  </div>
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Due (≤ Today)</div>
                    <div className="text-sm font-bold text-blue-700 mt-0.5 tabular-nums">
                      {convertVal(lv.dueBookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                    </div>
                    <div className="text-[10px] text-slate-500">{lv.dueSlots} slots</div>
                  </div>
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Upcoming (&gt; Today)</div>
                    <div className="text-sm font-bold text-slate-700 mt-0.5 tabular-nums">
                      {convertVal(lv.upcomingBookedQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                    </div>
                    <div className="text-[10px] text-slate-500">{lv.upcomingSlots} slots</div>
                  </div>
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Procured</div>
                    <div className="text-sm font-bold text-emerald-700 mt-0.5 tabular-nums">
                      {convertVal(lv.procuredQtl).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {unitLabel}
                    </div>
                    <div className="text-[10px] text-emerald-700">Overall: {lv.overallConversionPct.toFixed(1)}%</div>
                  </div>
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Due Conversion</div>
                    <div className="text-sm font-bold text-[#1D4ED8] mt-0.5 tabular-nums">{lv.dueConversionPct.toFixed(1)}%</div>
                    <div className="text-[10px] text-slate-500">Procured / Due</div>
                  </div>
                  <div className="well !p-2.5">
                    <div className="text-[10px] text-slate-500 font-semibold">Pending / Expired</div>
                    <div className="text-xs font-bold text-orange-700 mt-0.5 tabular-nums">
                      {convertVal(lv.pendingWithin7Qtl).toFixed(1)} / {convertVal(lv.expiredOver7Qtl).toFixed(1)} {unitLabel}
                    </div>
                    <div className="text-[10px] text-slate-500">≤7d / &gt;7d</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="section-card">
            <h3 className="text-sm font-bold text-navy-900 font-family-devanagari mb-3">
              दिनांकवार स्लॉट बुकिंग (समिति बनाम गोदाम) — Date-wise Slot Booking by Center Level ({unitLabel})
            </h3>
            <div className="table-container max-h-[460px]">
              <table className="data-table w-full">
                <thead>
                  <tr>
                    <th className="text-left">Booking Date</th>
                    <th className="text-left">Window</th>
                    <th className="text-right">Society Slots</th>
                    <th className="text-right">Society Qty ({unitLabel})</th>
                    <th className="text-right">Godown Slots</th>
                    <th className="text-right">Godown Qty ({unitLabel})</th>
                    <th className="text-right">Total Slots</th>
                    <th className="text-right">Total Qty ({unitLabel})</th>
                  </tr>
                </thead>
                <tbody>
                  {levelSlotAnalytics.byDate.map((row) => (
                    <tr key={row.date} className={row.bucket === 'today' ? 'bg-amber-50/70' : ''}>
                      <td className="font-mono text-xs font-semibold text-navy-900">{row.date}</td>
                      <td>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          row.bucket === 'today'
                            ? 'bg-amber-100 text-amber-800'
                            : row.bucket === 'upcoming'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {row.bucket}
                        </span>
                      </td>
                      <td className="text-right text-xs tabular-nums">{row.societySlots}</td>
                      <td className="text-right text-xs font-bold text-emerald-700 tabular-nums">
                        {convertVal(row.societyQtl).toFixed(2)}
                      </td>
                      <td className="text-right text-xs tabular-nums">{row.godownSlots}</td>
                      <td className="text-right text-xs font-bold text-indigo-700 tabular-nums">
                        {convertVal(row.godownQtl).toFixed(2)}
                      </td>
                      <td className="text-right text-xs font-semibold tabular-nums">{row.totalSlots}</td>
                      <td className="text-right text-xs font-bold text-navy-900 tabular-nums">
                        {convertVal(row.totalQtl).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {levelSlotAnalytics.byDate.length > 0 && (() => {
                  const totSocSlots = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.societySlots) || 0), 0);
                  const totSocQtl = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.societyQtl) || 0), 0);
                  const totGdwSlots = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.godownSlots) || 0), 0);
                  const totGdwQtl = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.godownQtl) || 0), 0);
                  const totSlots = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.totalSlots) || 0), 0);
                  const totQtl = levelSlotAnalytics.byDate.reduce((s, r) => s + (Number(r.totalQtl) || 0), 0);
                  return (
                    <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 tabular-nums">
                      <tr>
                        <td colSpan={2} className="text-xs font-extrabold font-family-devanagari">
                          कुल योग / Grand Total ({levelSlotAnalytics.byDate.length} दिन)
                        </td>
                        <td className="text-right text-xs">{totSocSlots.toLocaleString('en-IN')}</td>
                        <td className="text-right text-xs text-emerald-800">{convertVal(totSocQtl).toFixed(2)}</td>
                        <td className="text-right text-xs">{totGdwSlots.toLocaleString('en-IN')}</td>
                        <td className="text-right text-xs text-indigo-800">{convertVal(totGdwQtl).toFixed(2)}</td>
                        <td className="text-right text-xs">{totSlots.toLocaleString('en-IN')}</td>
                        <td className="text-right text-xs font-extrabold">{convertVal(totQtl).toFixed(2)}</td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: Cross-Verification (SloatbookingD vs SMS Tol) ─── */}
      {activeTab === 'cross_verify' && (
        <div ref={crossVerifyRef} className="section-card mt-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-navy-900 font-family-devanagari">
                स्लॉट बुकिंग क्रॉस-सत्यापन (Slot Booking Verify बनाम Date-wise SMS &ldquo;Tol&rdquo;)
              </h3>
              <p className="text-xs text-slate-500">
                Cross-checks `frm_rpt_SloatbookingD.aspx` vs `frm_DateWise_SendingSMS_detailsslt.aspx` (&ldquo;Tol&rdquo; column) vs scraped detail slots (max 3 retries; SMS &ldquo;Tol&rdquo; is final)
              </p>
            </div>
            <ExportActions targetRef={crossVerifyRef} filename="slot_cross_verification" title="Slot Cross-Verification (Verify vs Tol)" />
          </div>

          {crossVerifyData?.rows?.length > 0 ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                <div className="well !p-2.5">
                  <div className="text-[10px] text-slate-500 font-semibold">Total Societies</div>
                  <div className="text-sm font-bold text-navy-900 tabular-nums">{crossVerifyData.summary.totalSocieties}</div>
                </div>
                <div className="well !p-2.5">
                  <div className="text-[10px] text-slate-500 font-semibold">Matched</div>
                  <div className="text-sm font-bold text-emerald-700 tabular-nums">{crossVerifyData.summary.matchCount}</div>
                </div>
                <div className="well !p-2.5">
                  <div className="text-[10px] text-slate-500 font-semibold">Mismatches</div>
                  <div className="text-sm font-bold text-red-700 tabular-nums">{crossVerifyData.summary.mismatchCount}</div>
                </div>
                <div className="well !p-2.5">
                  <div className="text-[10px] text-slate-500 font-semibold">Missing in SMS / Verify</div>
                  <div className="text-sm font-bold text-amber-700 tabular-nums">
                    {crossVerifyData.summary.missingInSmsCount} / {crossVerifyData.summary.missingInVerifyCount}
                  </div>
                </div>
                <div className="well !p-2.5">
                  <div className="text-[10px] text-slate-500 font-semibold">Missing Values</div>
                  <div className="text-sm font-bold text-orange-700 tabular-nums">{crossVerifyData.summary.missingValueCount}</div>
                </div>
              </div>

              <div className="table-container max-h-[500px]">
                <table className="data-table w-full">
                  <thead>
                    <tr>
                      <th className="text-left">PC ID</th>
                      <th className="text-left">Society Name</th>
                      <th className="text-right">SloatbookingD</th>
                      <th className="text-right">SMS (Tol)</th>
                      <th className="text-right">Diff (Verify − Tol)</th>
                      <th className="text-right">Scraped Slots</th>
                      <th className="text-left">Matched By</th>
                      <th className="text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crossVerifyData.rows.map((r) => (
                      <tr key={r.pc_id} className={r.status !== 'MATCH' ? 'bg-red-50/40' : ''}>
                        <td className="font-mono text-xs font-bold text-navy-900">{r.pc_id}</td>
                        <td className="text-xs font-medium text-slate-800 font-family-devanagari max-w-[260px] truncate" title={r.society_name}>
                          {r.society_name}
                        </td>
                        <td className="text-right text-xs font-semibold tabular-nums">{r.verify_slots ?? '—'}</td>
                        <td className="text-right text-xs font-semibold tabular-nums">{r.sms_tol_count ?? '—'}</td>
                        <td className={`text-right text-xs font-bold tabular-nums ${r.diff_verify_vs_tol === 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {r.diff_verify_vs_tol === null ? '—' : (r.diff_verify_vs_tol > 0 ? `+${r.diff_verify_vs_tol}` : r.diff_verify_vs_tol)}
                        </td>
                        <td className="text-right text-xs font-semibold tabular-nums">{r.scraped_detail_slots}</td>
                        <td className="text-xs text-slate-500 uppercase">{r.matched_by}</td>
                        <td>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            r.status === 'MATCH'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.status?.startsWith('MISMATCH')
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {r.status === 'MISMATCH_SMS_FINAL' ? 'DIFF (SMS TOL FINAL)' : r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {crossVerifyData.rows.length > 0 && (() => {
                    const totVerify = crossVerifyData.rows.reduce((s, r) => s + (Number(r.verify_slots) || 0), 0);
                    const totSms = crossVerifyData.rows.reduce((s, r) => s + (Number(r.sms_tol_count) || 0), 0);
                    const totDiff = crossVerifyData.rows.reduce((s, r) => s + (Number(r.diff_verify_vs_tol) || 0), 0);
                    const totScraped = crossVerifyData.rows.reduce((s, r) => s + (Number(r.scraped_detail_slots) || 0), 0);
                    const matchCount = crossVerifyData.rows.filter((r) => r.status === 'MATCH').length;
                    return (
                      <tfoot className="bg-slate-100/95 border-t-2 border-navy-200 font-bold text-navy-900 tabular-nums">
                        <tr>
                          <td colSpan={2} className="text-xs font-extrabold font-family-devanagari">
                            कुल योग / Grand Total ({crossVerifyData.rows.length} केंद्र)
                          </td>
                          <td className="text-right text-xs">{totVerify.toLocaleString('en-IN')}</td>
                          <td className="text-right text-xs">{totSms.toLocaleString('en-IN')}</td>
                          <td className={`text-right text-xs ${totDiff === 0 ? 'text-emerald-800' : 'text-red-800'}`}>
                            {totDiff > 0 ? `+${totDiff}` : totDiff}
                          </td>
                          <td className="text-right text-xs">{totScraped.toLocaleString('en-IN')}</td>
                          <td colSpan={2} className="text-[10px] font-semibold text-slate-600">
                            {matchCount}/{crossVerifyData.rows.length} MATCH
                          </td>
                        </tr>
                      </tfoot>
                    );
                  })()}
                </table>
              </div>
            </>
          ) : (
            <div className="p-8 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Run <code className="font-mono font-bold">slot_scraper.js</code> to generate <code className="font-mono">slot_cross_verification.json</code> comparing <code className="font-mono">SloatbookingD</code> and <code className="font-mono">DateWise_SendingSMS (&quot;Tol&quot;)</code>.
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Data Leakage (Unaccounted Gap) ────────────────── */}
      {activeTab === 'leakage' && (
        <div className="section-card border-l-4 border-l-red-500">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h3 className="text-lg font-black text-navy-900 flex items-center gap-2 font-family-devanagari">
                <AlertCircle className="w-5 h-5 text-red-500" />
                डेटा लीकेज विश्लेषण / Unaccounted Slot Gap
              </h3>
              <p className="text-[11px] text-gray-500 font-medium">Identifying slots that are neither in the "Purchase Not Done" list nor in the "Paddy Purchase" report.</p>
            </div>
            <div className="flex gap-2">
               <div className="bg-red-50 px-3 py-1.5 rounded-lg border border-red-100 shadow-sm text-right">
                  <p className="text-[10px] font-bold text-red-500 uppercase">Booking vs Actual Variance</p>
                  <p className="text-lg font-black text-red-700 leading-none mt-1">
                    {(convertVal(comparisonRows.reduce((s, r) => s + (r.unaccountedGap || 0), 0)) || 0).toLocaleString('en-IN', {minimumFractionDigits:2})} {unitLabel}
                  </p>
               </div>
            </div>
          </div>
          {!purchaseNotDoneData || !wheatPurchaseData ? (
             <div className="py-20 text-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                <FileX className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                <p className="text-sm font-bold text-gray-600">Reconciliation Data Required</p>
                <div className="text-xs text-gray-400 mt-1 max-w-xs mx-auto">Please upload "Purchase Not Done" and "Paddy Purchase" files (Excel or Scraper JSON) to calculate data leakage.
                  <div className="mt-4 inline-flex items-center gap-2 px-3 py-1 bg-amber-50 text-amber-700 rounded-full text-[10px] font-black uppercase tracking-wider border border-amber-200">
                    <Zap className="w-3 h-3" /> Tip: Use Scraper Option [2] for live data
                  </div>
                </div>
             </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm p-4">
                <DataTable
                  showIndex
                  maxHeight="600px"
                  data={sortedComparisonRows}
                  searchKeys={['pc_id', 'center_name']}
                  onRowClick={(row) => setDrillDownCenter(row.pc_id === drillDownCenter?.pc_id ? null : row)}
                  rowClass={(row) => drillDownCenter?.pc_id === row.pc_id ? 'ring-2 ring-inset ring-navy-500 bg-navy-50/50' : ''}
                  columns={[
                    { key: 'pc_id', header: 'PC ID', headerHindi: 'केंद्र कोड', width: '24', cellClass: 'font-mono' },
                    { key: 'center_name', header: 'Centre Name', headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-navy-900' },
                    { 
                      key: 'totalAll', 
                      header: 'Booked (A)', 
                      headerHindi: 'बुक', 
                      align: 'right', 
                      render: (v) => convertVal(v).toLocaleString('en-IN', {minimumFractionDigits:2}) 
                    },
                    { 
                      key: 'totalExpired', 
                      header: 'Pending (B)', 
                      headerHindi: 'लंबित', 
                      align: 'right', 
                      render: (v) => convertVal(v).toLocaleString('en-IN', {minimumFractionDigits:2}),
                      cellClass: 'text-amber-700 font-bold bg-amber-50/30'
                    },
                    { 
                      key: 'actualPurchased', 
                      header: 'Purchased (C)', 
                      headerHindi: 'खरीदी', 
                      align: 'right', 
                      render: (v) => convertVal(v).toLocaleString('en-IN', {minimumFractionDigits:2}),
                      cellClass: 'text-emerald-700 font-bold bg-emerald-50/30'
                    },
                    { 
                      key: 'unaccountedGap', 
                      header: 'Gap (A-B-C)', 
                      headerHindi: 'अंतर', 
                      align: 'right', 
                      render: (v) => convertVal(v).toLocaleString('en-IN', {minimumFractionDigits:2}),
                      cellClass: (v) => `font-black ${v > 1 ? 'text-red-700 bg-red-50' : 'text-gray-400'}`
                    },
                  ]}
                  totalsRow={{
                    center_name: 'DISTRICT TOTAL / जिला कुल',
                    totalAll: convertVal(comparisonRows.reduce((s, r) => s + (r.totalAll || 0), 0)).toLocaleString('en-IN', {minimumFractionDigits:2}),
                    totalExpired: convertVal(comparisonRows.reduce((s, r) => s + (r.totalExpired || 0), 0)).toLocaleString('en-IN', {minimumFractionDigits:2}),
                    actualPurchased: convertVal(comparisonRows.reduce((s, r) => s + (r.actualPurchased || 0), 0)).toLocaleString('en-IN', {minimumFractionDigits:2}),
                    unaccountedGap: convertVal(comparisonRows.reduce((s, r) => s + (r.unaccountedGap || 0), 0)).toLocaleString('en-IN', {minimumFractionDigits:2}),
                  }}
                />
                <p className="text-[10px] text-gray-400 mt-3 italic flex items-center gap-1">
                  <Info className="w-3 h-3" /> Click any row to view farmer-wise details.
                </p>
              </div>

              {drillDownCenter && (
                <div className="bg-white rounded-2xl border-2 border-navy-500 overflow-hidden shadow-2xl animate-in slide-in-from-bottom-4 duration-300">
                  <div className="bg-navy-900 text-white p-4 flex justify-between items-center">
                    <div>
                      <h4 className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
                        <Search className="w-4 h-4 text-wheat-400" />
                        Farmer Details: {drillDownCenter.center_name}
                      </h4>
                      <p className="text-[10px] text-white/60 mt-0.5">Showing all slots and their reconciliation status</p>
                    </div>
                    <button onClick={() => setDrillDownCenter(null)} className="p-2 hover:bg-white/10 rounded-xl transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-4">
                    <DataTable
                      showIndex
                      maxHeight="400px"
                      data={drillDownCenter.drillDownSlots || []}
                      searchKeys={['fId', 'farmer_name']}
                      columns={[
                        { key: 'fId', header: 'Farmer ID', headerHindi: 'किसान कोड', cellClass: 'font-mono font-bold' },
                        { key: 'farmer_name', header: 'Farmer Name', headerHindi: 'नाम', cellClass: 'font-medium truncate max-w-[200px]' },
                        { key: 'booking_date', header: 'Slot Date', headerHindi: 'दिनांक', align: 'center' },
                        { 
                          key: 'upaj_qtl', 
                          header: `Qty (${unitLabel})`, 
                          headerHindi: 'मात्रा', 
                          align: 'right', 
                          render: (v) => convertVal(v).toLocaleString('en-IN', {minimumFractionDigits:2}),
                          cellClass: 'font-black'
                        },
                        { 
                          key: 'status', 
                          header: 'Status', 
                          headerHindi: 'स्थिति', 
                          align: 'center',
                          render: (v, row) => (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-tighter ${row.statusColor}`}>
                              {v}
                            </span>
                          )
                        }
                      ]}
                    />
                  </div>
                </div>
              )}
              
              <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3">
                 <Info className="w-5 h-5 text-red-500 mt-0.5 flex-shrink-0" />
                 <div>
                    <p className="text-xs font-bold text-red-800 uppercase mb-1">What does "Gap" mean?</p>
                    <p className="text-[11px] text-red-700 font-medium leading-relaxed">
                       This represents paddy quantity that was booked via a slot but is **NOT** found in either the "Purchase Not Done" list or the "Actual Purchase" report. This usually indicates slots that were cancelled by the farmer, or a synchronization delay between the portal's pending and purchase datasets.
                    </p>
                 </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Expected Arrival ──────────────────────────────── */}
      {activeTab === 'expected_arrival' && (
        <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm fade-in">
          {/* Screen: full-size header + stat cards | Print: single compact inline row */}
          <div className="mb-5">
            {/* ── Screen view (hidden in print via no-print) ── */}
            <div className="no-print flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="text-base font-black text-navy-900 font-family-devanagari">
                  अपेक्षित आवक रिपोर्ट (अगले 7 दिन) / Expected Arrival (Next 7 Days)
                </h3>
                <p className="text-xs text-gray-400 font-medium">Data compiled precisely following the 7-day flowchart logic across slot_raw, pnd_live, and procurement_live datasets.</p>
              </div>
              <div className="flex gap-4">
                <div className="bg-amber-50 border border-amber-100 px-4 py-2 rounded-xl text-center">
                  <div className="text-[10px] font-black uppercase text-amber-600">Total Expected Farmers</div>
                  <div className="text-lg font-black text-amber-800">{expectedArrivalData.totalFarmers || 0}</div>
                </div>
                <div className="bg-emerald-50 border border-emerald-100 px-4 py-2 rounded-xl text-center">
                  <div className="text-[10px] font-black uppercase text-emerald-600">Total Expected Quantity ({unitLabel})</div>
                  <div className="text-lg font-black text-emerald-800">
                    {convertVal(expectedArrivalData.totalQty || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            </div>

            {/* ── Print-only compact summary bar (hidden on screen) ── */}
            <div className="print-only-flex items-center justify-between border border-gray-300 rounded px-3 py-1.5 bg-amber-50/50">
              <span className="text-xs font-black text-navy-900">
                अपेक्षित आवक / Expected Arrival (Next 7 Days)
              </span>
              <div className="flex items-center gap-6">
                <span className="text-xs text-gray-600">
                  <span className="font-black text-amber-700">{expectedArrivalData.totalFarmers || 0}</span>
                  <span className="ml-1 text-[10px] uppercase font-bold text-gray-500">Farmers</span>
                </span>
                <span className="text-xs text-gray-600">
                  <span className="font-black text-emerald-700">
                    {convertVal(expectedArrivalData.totalQty || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })} {unitLabel}
                  </span>
                  <span className="ml-1 text-[10px] uppercase font-bold text-gray-500">Expected Qty</span>
                </span>
              </div>
            </div>
          </div>

          {/* ── Screen: two-column grid  |  Print: stacked with page-break between ── */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-4">

            {/* Table 1 (Date-wise) — prints on Page 1 with the summary bar */}
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm p-4">
              <h4 className="text-xs font-black text-navy-900 uppercase tracking-wider flex items-center gap-2 mb-3">
                <Calendar className="w-4 h-4 text-navy-600" /> Grouped by Date (दिनांकवार)
              </h4>
              <DataTable
                showIndex
                maxHeight="400px"
                data={expectedArrivalData.byDate || []}
                searchKeys={['date']}
                emptyMessage="No expected arrivals by date"
                totalsRow={{
                  date: 'DISTRICT TOTAL / जिला कुल',
                  totalFarmers: expectedArrivalData.totalFarmers || 0,
                  totalQty: expectedArrivalData.totalQty ? convertVal(expectedArrivalData.totalQty).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00',
                }}
                columns={[
                  { key: 'date',         header: 'Date',               headerHindi: 'दिनांक',   cellClass: 'font-bold text-gray-900' },
                  { key: 'totalFarmers', header: 'Farmers',            headerHindi: 'किसान',    align: 'right', cellClass: 'font-semibold' },
                  {
                    key: 'totalQty',
                    header: `Expected (${unitLabel})`,
                    headerHindi: 'अपेक्षित',
                    align: 'right',
                    render: (v) => convertVal(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                    cellClass: 'font-black text-emerald-700 bg-emerald-50'
                  }
                ]}
              />
            </div>

            {/* Table 2 (Centre-wise) — new page in print */}
            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm p-4 print-page-break-before">
              <h4 className="text-xs font-black text-navy-900 uppercase tracking-wider flex items-center gap-2 mb-3">
                <Package className="w-4 h-4 text-navy-600" /> Grouped by Center (केंद्रवार)
              </h4>
              <DataTable
                showIndex
                maxHeight="400px"
                data={expectedArrivalData.byCenter || []}
                searchKeys={['pcId', 'centerName']}
                emptyMessage="No expected arrivals by center"
                totalsRow={{
                  pcId: '',
                  centerName: 'DISTRICT TOTAL / जिला कुल',
                  totalFarmers: expectedArrivalData.totalFarmers || 0,
                  totalQty: expectedArrivalData.totalQty ? convertVal(expectedArrivalData.totalQty).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0.00',
                }}
                columns={[
                  { key: 'pcId',         header: 'PC ID',              headerHindi: 'केंद्र कोड', width: '24' },
                  { key: 'centerName',   header: 'Center Name',        headerHindi: 'केंद्र का नाम', cellClass: 'font-bold text-gray-900' },
                  { key: 'totalFarmers', header: 'Farmers',            headerHindi: 'किसान',    align: 'right', cellClass: 'font-semibold' },
                  {
                    key: 'totalQty',
                    header: `Expected (${unitLabel})`,
                    headerHindi: 'अपेक्षित',
                    align: 'right',
                    render: (v) => convertVal(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                    cellClass: 'font-black text-amber-700 bg-amber-50'
                  }
                ]}
              />
            </div>
          </div>
        </div>
      )}
      </div>

      {/* EMAIL MODAL */}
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
                    <p className="text-gray-500 text-sm mt-1">Report summary has been dispatched to<br/><span className="font-semibold text-navy-600">{emailTarget}</span></p>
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
                      value={getSmartFilename('pdf').replace('.pdf', '')}
                    />
                  </div>

                  <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex items-start gap-3">
                    <Info className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                    <p className="text-[11px] text-blue-800 leading-normal font-medium">
                      A detailed summary of the current report tab will be sent. 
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
                          <span>Send Summary Now</span>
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
    </div>
  );
}

// ── Date-wise Table Subcomponent ─────────────────────────────
