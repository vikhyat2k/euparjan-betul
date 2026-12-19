import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReportData } from '../../hooks/useReportData.js';
import { useSettings } from '../../hooks/useSettings.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { useHistoricalSnapshot, shouldShowAsOnPicker } from '../../hooks/useHistoricalSnapshot.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { computeDashboardAnalytics } from '../../utils/dashboardAnalytics.js';
import { normalizeCategoryDateYmd } from '../../utils/centerCategoryRegistry.js';
import { getCenterDetails, extractQuantity } from '../../utils/dataExtraction.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY } from '../../constants/policyRules.js';
import { HISTORICAL_2025_26_META } from '../../constants/historical2025_26.js';
import { FARMER_REGISTRATION_2026 } from '../../constants/farmerRegistration2026.js';
import { useGunnySheet } from '../../hooks/useGunnySheet.js';
import { computeGunnyAnalytics } from '../../utils/gunnySheet.js';
import { getSeasonProgress } from '../../utils/dateUtils.js';
import { ExportActions } from '../../components/ui/ExportActions.jsx';
import { FileCheck, Database, ExternalLink } from 'lucide-react';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

export function MappingReport({ onNavigate }) {
  const { settings } = useSettings();
  const { registry: centerRegistry, resolveCategory } = useCenterRegistry();
  const [asOnDate, setAsOnDate] = useState(() => normalizeCategoryDateYmd(new Date()));
  const {
    todayYmd,
    availableDates: snapshotDates,
    isHistoricalView,
    snapshotProcData,
    snapshotKmsReports,
  } = useHistoricalSnapshot(asOnDate);
  const showAsOnPicker = shouldShowAsOnPicker(centerRegistry, snapshotDates, todayYmd);
  // Auto-fetched data from global report hooks
  const { data: autoSocData } = useReportData(REPORT_TYPES.SOCIETY_DETAILS);
  const { data: autoMandiData } = useReportData(REPORT_TYPES.MANDI_DETAILS);
  const { data: autoJitData } = useReportData(REPORT_TYPES.JIT_PAYMENT);
  const { data: autoAcData } = useReportData(REPORT_TYPES.ACCEPTANCE_DETAILS);
  const { data: autoProcData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: autoSlotData } = useReportData(REPORT_TYPES.SLOT_REPORT);
  const { sheetData: gunnySheetData } = useGunnySheet();
  const [kmsReports, setKmsReports] = useState(null);
  const [jitStatus, setJitStatus] = useState('');
  const reportRef = useRef(null);

  const handleLaunchJit = async () => {
    setJitStatus('');
    try {
      const res = await fetch(`${BASE_PREFIX}/api/launch-jit`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.launched) {
        setJitStatus('PowerShell & Chrome launched! Enter CAPTCHA + fresh OTP, open Paddy KMS 2026-27 Payment Dashboard, then press Enter in PowerShell.');
        return;
      }
    } catch {
      // Remote Render host or unavailable local bridge
    }
    window.open('https://jit.nic.in/PFMS_26K/Default.aspx', '_blank', 'noopener,noreferrer');
    setJitStatus('Opened JIT PFMS 26K in browser tab. For automated extraction, click this button on your local dashboard (127.0.0.1:5180) or run "npm run jit" in scraper/.');
  };
  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);

  useEffect(() => {
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/kms_reports.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setKmsReports(json);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const combinedProcRows = useMemo(() => {
    const all = [];
    if (Array.isArray(autoSocData)) all.push(...autoSocData);
    if (Array.isArray(autoMandiData)) all.push(...autoMandiData);
    if (Array.isArray(autoAcData)) all.push(...autoAcData);
    return all;
  }, [autoSocData, autoMandiData, autoAcData]);

  const report = useMemo(() => {
    const effectiveProcData = isHistoricalView && snapshotProcData ? snapshotProcData : autoProcData;
    const effectiveKmsReports = isHistoricalView && snapshotKmsReports ? snapshotKmsReports : kmsReports;
    const dash = computeDashboardAnalytics({
      procData: effectiveProcData,
      slotData: autoSlotData,
      kmsReports: effectiveKmsReports,
      acData: autoAcData,
      unit: 'MT',
      centerRegistry,
      referenceDate: asOnDate,
    });

    const knownIds = new Set([
      ...Object.keys(CENTER_CATEGORIES).filter((id) => !id.startsWith('PROV-')),
      ...Object.keys(centerRegistry?.centres || {}),
      ...dash.centers.map((c) => c.pcId),
    ]);
    let socCount = 0;
    let mandiCount = 0;
    let godownCount = 0;
    knownIds.forEach((id) => {
      const cat = dash.centers.find((c) => c.pcId === id)?.category || resolveCategory(id, asOnDate);
      if (cat === 'godown') godownCount += 1;
      else if (cat === 'mandi') mandiCount += 1;
      else socCount += 1;
    });

    const procQtlByCenter = new Map();
    dash.centers.forEach((c) => {
      if (c.procuredMT > 0) procQtlByCenter.set(c.pcId, c.procuredMT * 10);
    });
    const gunny = computeGunnyAnalytics({
      sheetData: gunnySheetData,
      procQtlByCenter,
      elapsedDays: seasonProgress?.elapsed || 1,
      centerRegistry,
      asOnDate,
    });

    const stats = {
      soc: { count: socCount, procured: 0, ready: 0, transported: 0, accepted: 0 },
      mandi: { count: mandiCount, procured: 0, ready: 0, transported: 0, accepted: 0 },
      godown: { count: godownCount, procured: 0, ready: 0, transported: 0, accepted: 0 },
      total: { count: knownIds.size, target: parseFloat(settings.districtTargetMT) || 0, procured: 0, ready: 0, transported: 0, accepted: 0 },
      farmers: { registered: FARMER_REGISTRATION_2026.totals.paddyReg, slots: 0, sold: 0 },
      payment: { payable: 0, epoSigned: 0, bankProcess: 0, success: 0, failed: 0, fromSheet: false },
      bardana: { req: 0, available: 0, distributed: 0, balance: 0, additionalReq: 0 },
    };

    const hasDashData = dash.summary.procuredMT > 0 || Boolean(kmsReports) || Boolean(autoProcData?.length);
    if (hasDashData) {
      const socCat = dash.categoryBreakdown.find((c) => c.category === 'society');
      const godownCat = dash.categoryBreakdown.find((c) => c.category === 'godown');
      if (socCat) {
        stats.soc.procured = socCat.procuredMT;
        stats.soc.ready = socCat.totalR2tMT || socCat.packedMT;
        stats.soc.transported = socCat.tcHcMT;
        stats.soc.accepted = socCat.acceptedMT;
      }
      if (godownCat) {
        stats.godown.procured = godownCat.procuredMT;
        stats.godown.ready = godownCat.totalR2tMT || godownCat.packedMT;
        stats.godown.transported = godownCat.tcHcMT;
        stats.godown.accepted = godownCat.acceptedMT;
      }
      stats.total.procured = dash.summary.procuredMT;
      stats.total.ready = dash.summary.totalR2tMT || dash.summary.packedMT;
      stats.total.transported = dash.summary.tcHcMT;
      stats.total.accepted = dash.summary.acceptedMT;
      stats.farmers.sold = dash.summary.farmersBilled;
      stats.farmers.slots = dash.summary.totalSlots;
    } else if (combinedProcRows.length > 0) {
      if (Array.isArray(autoSlotData)) {
        autoSlotData.forEach((c) => {
          if (c && Array.isArray(c.slots)) stats.farmers.slots += c.slots.length;
        });
      }
      const seen = new Set();
      combinedProcRows.forEach((r) => {
        const { code } = getCenterDetails(r);
        if (!code || seen.has(code)) return;
        seen.add(code);

        const category = resolveCategory(code, asOnDate);
        const procured = extractQuantity(r, ['procured quantity', 'proc. quatity', 'कुल खरीदी', 'खरीदी', 'purchase']) / 10;
        const ready = extractQuantity(r, ['ready to transport', 'r2t quatity', 'तैयार मात्रा', 'ready qty']) / 10;
        const transported = extractQuantity(r, ['total transported', 'tc/hc quantity', 'कुल परिवहन', 'परिवहन', 'transported']) / 10;
        const accepted = extractQuantity(r, ['accept qty', 'ac quantity', 'accepted quantity', 'स्वीकृत', 'स्वीकृति']) / 10;

        const targetKey = category === 'mandi' ? 'mandi' : (category === 'godown' ? 'godown' : 'soc');

        stats[targetKey].procured += procured;
        stats[targetKey].ready += ready;
        stats[targetKey].transported += transported;
        stats[targetKey].accepted += accepted;

        stats.total.procured += procured;
        stats.total.ready += ready;
        stats.total.transported += transported;
        stats.total.accepted += accepted;
      });
    }

    const dailyPurchaseReport = (isHistoricalView ? snapshotKmsReports : kmsReports)?.reports?.daily_purchase;
    const parseDailyPaymentFromReport = (dp) => {
      if (!dp) return null;
      const ps = dp.paymentSummary;
      if (ps && ((Number(ps.payableRs) || 0) > 0 || (Number(ps.paidRs) || 0) > 0)) {
        return {
          payableCr: Number(ps.payableCr ?? (Number(ps.payableRs) || 0) / 1e7) || 0,
          netPayableCr: Number(ps.netPayableCr ?? (Number(ps.netPayableRs) || 0) / 1e7) || 0,
          paidCr: Number(ps.paidCr ?? (Number(ps.paidRs) || 0) / 1e7) || 0,
        };
      }
      const dpRows = Array.isArray(dp.rows) ? dp.rows : [];
      if (dpRows.length < 3) return null;
      let pIdx = -1;
      let nIdx = -1;
      let paidIdx = -1;
      let hdrIdx = -1;
      for (let i = 0; i < Math.min(dpRows.length, 8); i++) {
        const r = dpRows[i];
        if (!Array.isArray(r)) continue;
        const pi = r.findIndex((c) => /खरीदी गई मात्रा के विरुद्ध.*देय राशि/i.test(String(c || '')));
        const ni = r.findIndex((c) => /ऋण वसूली के पश्चात.*देय राशि/i.test(String(c || '')));
        const pd = r.findIndex((c) => /भुगतान की गई राशि.*ऋण वसूली सहित/i.test(String(c || '')));
        if (pi !== -1 || pd !== -1) {
          pIdx = pi !== -1 ? pi : 6;
          nIdx = ni !== -1 ? ni : 7;
          paidIdx = pd !== -1 ? pd : 8;
          hdrIdx = i;
          break;
        }
      }
      if (hdrIdx === -1) return null;
      const toNum = (v) => parseFloat(String(v ?? '').replace(/,/g, '').trim()) || 0;
      for (let i = dpRows.length - 1; i > hdrIdx; i--) {
        const r = dpRows[i];
        if (!Array.isArray(r)) continue;
        const label = String(r[1] || r[0] || '').trim();
        if (/^(योग|कुल|कुल योग|total|grand total)$/i.test(label)) {
          const payableRs = toNum(r[pIdx]);
          const netPayableRs = toNum(r[nIdx]);
          const paidRs = toNum(r[paidIdx]);
          if (payableRs > 0 || paidRs > 0) {
            return { payableCr: payableRs / 1e7, netPayableCr: netPayableRs / 1e7, paidCr: paidRs / 1e7 };
          }
        }
      }
      return null;
    };

    const dailyPurchasePayment = parseDailyPaymentFromReport(dailyPurchaseReport);
    const jitRow = Array.isArray(autoJitData) && autoJitData.length > 0 ? autoJitData[0] : null;
    const hasValidJit = Boolean(jitRow && ((Number(jitRow.payable) || 0) > 0 || (Number(jitRow.epoSigned) || 0) > 0 || (Number(jitRow.success) || 0) > 0));
    if (dailyPurchasePayment) {
      stats.payment = {
        payable: dailyPurchasePayment.payableCr,
        epoSigned: hasValidJit ? (Number(jitRow.epoSigned) || dailyPurchasePayment.netPayableCr) : dailyPurchasePayment.netPayableCr,
        bankProcess: hasValidJit ? (Number(jitRow.bankProcess) || 0) : 0,
        success: dailyPurchasePayment.paidCr,
        failed: hasValidJit ? (Number(jitRow.failed) || 0) : 0,
        fromDailyPurchase: true,
        fromSheet: false,
      };
    } else if (hasValidJit) {
      stats.payment = {
        payable: Number(jitRow.payable) || 0,
        epoSigned: Number(jitRow.epoSigned) || 0,
        bankProcess: Number(jitRow.bankProcess) || 0,
        success: Number(jitRow.success) || 0,
        failed: Number(jitRow.failed) || 0,
        fromDailyPurchase: false,
        fromSheet: false,
      };
    } else if (gunny.totals.payableRs > 0) {
      stats.payment = {
        payable: gunny.totals.payableRs / 1e7,
        epoSigned: gunny.totals.netPayableRs / 1e7,
        bankProcess: 0,
        success: gunny.totals.paidRs / 1e7,
        failed: 0,
        fromDailyPurchase: false,
        fromSheet: true,
      };
    } else if (stats.total.procured > 0) {
      const msp = parseFloat(settings.mspPerQuintal) || POLICY.MSP_PER_QUINTAL;
      stats.payment.payable = (stats.total.procured * 10 * msp) / 1e7;
    }

    const reqBales = Math.round((stats.total.target * 25) / 500);
    const distributedBales = Math.round(gunny.totals.receivedBales);
    const balanceBales = Math.round(gunny.totals.balanceBales);
    stats.bardana = {
      req: reqBales,
      available: distributedBales,
      distributed: distributedBales,
      balance: balanceBales,
      additionalReq: Math.max(0, reqBales - distributedBales),
    };

    return stats;
  }, [combinedProcRows, autoJitData, autoProcData, autoSlotData, autoAcData, kmsReports, gunnySheetData, seasonProgress, settings.districtTargetMT, settings.mspPerQuintal, centerRegistry, asOnDate, resolveCategory, isHistoricalView, snapshotProcData, snapshotKmsReports]);

  const handleOpenManager = () => {
    if (onNavigate) onNavigate('procurement');
  };

  const getPercent = (val, total) => {
    if (!total || total === 0) return "0.00";
    return ((val / total) * 100).toFixed(2);
  };

  if (!report) return <div className="p-20 text-center font-bold text-navy-900 font-family-devanagari">लोड हो रहा है... (Loading Report Data)</div>;

  return (
    <div className="module-page fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6 print:hidden">
        <div>
          <h2 className="text-2xl font-black text-navy-900 font-family-devanagari tracking-tight">खरीफ उपार्जन वर्ष 2026-27 की जानकारी</h2>
          <p className="text-xs text-gray-500 font-bold tracking-wide mt-1">
            Consolidated Monitoring • 01 Dec 2026 – 20 Jan 2027 • MSP ₹{POLICY.MSP_PER_QUINTAL.toLocaleString('en-IN')}/Qtl • 2025-26 Ref: {HISTORICAL_2025_26_META.totalProcuredMT.toLocaleString('en-IN')} MT
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {showAsOnPicker && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-slate-700 shadow-sm">
              <span className="text-slate-500">As On:</span>
              <input
                type="date"
                value={asOnDate}
                onChange={(e) => setAsOnDate(e.target.value || todayYmd)}
                className="text-xs font-bold text-navy-900 bg-transparent outline-none"
              />
              {isHistoricalView && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                  Snapshot
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={handleLaunchJit}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold hover:bg-amber-100 transition-all shadow-sm"
            title="Launch PowerShell JIT PFMS 26K Scraper (local) or open portal"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            JIT PFMS 26K Sync
          </button>
          <button onClick={handleOpenManager} className="flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold hover:bg-gray-50 transition-all shadow-sm">
            <Database className="w-4 h-4 text-navy-700" />
            Manage Data &amp; Uploads
          </button>
          <ExportActions targetRef={reportRef} filename="kharif_2026_27_info" title="Kharif Procurement 2026-27 Consolidated Report" />
        </div>
      </div>
      {jitStatus && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 print:hidden">
          {jitStatus}
        </div>
      )}

      {/* Main Table */}
      <div ref={reportRef} className="section-card p-0 border-2 border-navy-900/10 shadow-2xl bg-white">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-20 bg-navy-900 text-white shadow-md">
            <tr className="bg-navy-900 text-white font-family-devanagari">
              <th className="p-3 border border-navy-800 w-12 text-center">विन्दु</th>
              <th className="p-3 border border-navy-800 text-left">विवरण</th>
              <th className="p-3 border border-navy-800 text-center" colSpan="4">विवरण</th>
              <th className="p-3 border border-navy-800 text-center w-24">इकाई</th>
            </tr>
          </thead>
          <tbody className="font-bold text-navy-900 font-family-devanagari">
            {/* General Center Info */}
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">1</td>
              <td className="p-2 border">धान खरीदी हेतु स्थापित कुल उपार्जन केन्द्र</td>
              <td className="p-2 border text-center text-lg" colSpan="4">{report.total.count}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">2</td>
              <td className="p-2 border">गोदाम स्तर पर स्थापित खरीदी केन्द्र</td>
              <td className="p-2 border text-center" colSpan="4">{report.godown.count}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">3</td>
              <td className="p-2 border">मण्डी स्तर पर स्थापित खरीदी केन्द्र</td>
              <td className="p-2 border text-center" colSpan="4">{report.mandi.count}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">4</td>
              <td className="p-2 border">समिति स्तर पर स्थापित खरीदी केन्द्र</td>
              <td className="p-2 border text-center" colSpan="4">{report.soc.count}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="bg-blue-50/20 hover:bg-blue-50/40">
              <td className="p-2 border text-center bg-blue-100/30">5</td>
              <td className="p-2 border">उपार्जन लक्ष्य</td>
              <td className="p-2 border text-center font-black text-blue-800" colSpan="4">{report.total.target.toLocaleString()}</td>
              <td className="p-2 border text-center bg-blue-100/30 text-[10px] text-gray-500">मे०टन</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">6</td>
              <td className="p-2 border">धान के पंजीकृत कृषकों की संख्या</td>
              <td className="p-2 border text-center" colSpan="4">{report.farmers.registered.toLocaleString()}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">7</td>
              <td className="p-2 border">किसानों के स्लाट बुक</td>
              <td className="p-2 border text-center" colSpan="4">{report.farmers.slots.toLocaleString()}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">8</td>
              <td className="p-2 border">धान विक्रय के कृषकों की संख्या</td>
              <td className="p-2 border text-center" colSpan="4">{report.farmers.sold.toLocaleString()}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-[10px] text-gray-500">संख्या</td>
            </tr>

            {/* Grid Metrics Header */}
            <tr className="bg-gray-900 text-white text-[11px] uppercase tracking-tighter">
              <td className="p-2 border border-gray-800 text-center">#</td>
              <td className="p-2 border border-gray-800">विवरण</td>
              <td className="p-2 border border-gray-800 text-center w-24 bg-green-900">समिति</td>
              <td className="p-2 border border-gray-800 text-center w-24 bg-orange-900">मण्डी</td>
              <td className="p-2 border border-gray-800 text-center w-24 bg-blue-900">गोदाम</td>
              <td className="p-2 border border-gray-800 text-center w-28 bg-gray-800">कुल खरीदी</td>
              <td className="p-2 border border-gray-800 text-center">प्रतिशत</td>
            </tr>

            {/* Row 9: Procured */}
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">9</td>
              <td className="p-2 border">उपार्जित धान (मे०टन)</td>
              <td className="p-2 border text-center text-green-700">{report.soc.procured.toFixed(2)}</td>
              <td className="p-2 border text-center text-orange-700">{report.mandi.procured.toFixed(2)}</td>
              <td className="p-2 border text-center text-blue-700">{report.godown.procured.toFixed(2)}</td>
              <td className="p-2 border text-center bg-gray-100 font-black">{report.total.procured.toFixed(2)}</td>
              <td className="p-2 border text-center bg-gray-50/50 text-gray-400">-</td>
            </tr>

            {/* Row 10: R2T */}
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">10</td>
              <td className="p-2 border text-[12px]">परिवहन हेतु तैयार (R2T) की मात्रा</td>
              <td className="p-2 border text-center">{report.soc.ready.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.mandi.ready.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.godown.ready.toFixed(2)}</td>
              <td className="p-2 border text-center bg-gray-100 font-black">{report.total.ready.toFixed(2)}</td>
              <td className="p-2 border p-0">
                 <div className="grid grid-cols-3 text-[9px] h-full">
                    <div className="border-r p-1 text-center bg-green-50/50">{getPercent(report.soc.ready, report.soc.procured)}%</div>
                    <div className="border-r p-1 text-center bg-orange-50/50">{getPercent(report.mandi.ready, report.mandi.procured)}%</div>
                    <div className="p-1 text-center bg-blue-50/50">{getPercent(report.godown.ready, report.godown.procured)}%</div>
                 </div>
                 <div className="text-[9px] text-center bg-slate-100 font-black py-0.5 border-t">कुल: {getPercent(report.total.ready, report.total.procured)}%</div>
              </td>
            </tr>

            {/* Row 11: Transported */}
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">11</td>
              <td className="p-2 border">परिवहनकर्ता द्वारा परिवहन / हैंडलिंग की गई मात्रा (TC/HC)</td>
              <td className="p-2 border text-center">{report.soc.transported.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.mandi.transported.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.godown.transported.toFixed(2)}</td>
              <td className="p-2 border text-center bg-gray-100 font-black">{report.total.transported.toFixed(2)}</td>
              <td className="p-2 border p-0">
                 <div className="grid grid-cols-3 text-[9px] h-full">
                    <div className="border-r p-1 text-center bg-green-50/50">{getPercent(report.soc.transported, report.soc.ready)}%</div>
                    <div className="border-r p-1 text-center bg-orange-50/50">{getPercent(report.mandi.transported, report.mandi.ready)}%</div>
                    <div className="p-1 text-center bg-blue-50/50">{getPercent(report.godown.transported, report.godown.ready)}%</div>
                 </div>
                 <div className="text-[9px] text-center bg-slate-100 font-black py-0.5 border-t">कुल: {getPercent(report.total.transported, report.total.ready)}%</div>
              </td>
            </tr>

            {/* Row 12: AC Notes */}
            <tr className="hover:bg-gray-50/50">
              <td className="p-2 border text-center bg-gray-50/50">12</td>
              <td className="p-2 border">जारी स्वीकृति पत्रक (AC Note) की मात्रा</td>
              <td className="p-2 border text-center">{report.soc.accepted.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.mandi.accepted.toFixed(2)}</td>
              <td className="p-2 border text-center">{report.godown.accepted.toFixed(2)}</td>
              <td className="p-2 border text-center bg-gray-100 font-black">{report.total.accepted.toFixed(2)}</td>
              <td className="p-2 border p-0">
                 <div className="grid grid-cols-3 text-[9px] h-full">
                    <div className="border-r p-1 text-center bg-green-50/50">{getPercent(report.soc.accepted, report.soc.transported)}%</div>
                    <div className="border-r p-1 text-center bg-orange-50/50">{getPercent(report.mandi.accepted, report.mandi.transported)}%</div>
                    <div className="p-1 text-center bg-blue-50/50">{getPercent(report.godown.accepted, report.godown.transported)}%</div>
                 </div>
                 <div className="text-[9px] text-center bg-slate-100 font-black py-0.5 border-t">कुल: {getPercent(report.total.accepted, report.total.transported)}%</div>
              </td>
            </tr>

            {/* Payments Section */}
            <tr className="bg-amber-50/30 hover:bg-amber-50/50">
              <td className="p-2 border text-center bg-amber-100/40">13</td>
              <td className="p-2 border">{report.payment.fromDailyPurchase ? 'खरीदी गई मात्रा के विरुद्ध किसानो को देय राशि' : 'कृषकों को भुगतान योग्य राशि'}</td>
              <td className="p-2 border text-center font-black text-amber-900" colSpan="4">{report.payment.payable.toFixed(2)}</td>
              <td className="p-2 border text-center bg-amber-100/40 text-[10px] text-amber-600">करोड़</td>
            </tr>
            <tr className="bg-amber-50/30 hover:bg-amber-50/50">
              <td className="p-2 border text-center bg-amber-100/40">14</td>
              <td className="p-2 border">{report.payment.fromDailyPurchase ? 'ऋण वसूली के पश्चात शुद्ध भुगतान हेतु देय राशि' : (report.payment.fromSheet ? 'शुद्ध देय राशि (ऋण कटौती पश्चात / Net Payable)' : 'कृषकों को भुगतान हेतु हस्ताक्षरित ई०पी०ओ० राशि')}</td>
              <td className="p-2 border text-center font-black" colSpan="4">{report.payment.epoSigned.toFixed(2)}</td>
              <td className="p-2 border text-center bg-amber-100/40 text-[10px] text-amber-600">करोड़</td>
            </tr>
            <tr className="bg-amber-50/30 hover:bg-amber-50/50">
              <td className="p-2 border text-center bg-amber-100/40">15</td>
              <td className="p-2 border text-[12px]">किसानों के साइन ई०पी०ओ०-बैंक प्रोसेस भुगतान राशि</td>
              <td className="p-2 border text-center font-black" colSpan="4">{report.payment.bankProcess.toFixed(2)}</td>
              <td className="p-2 border text-center bg-amber-100/40 text-[10px] text-amber-600">करोड़</td>
            </tr>
            <tr className="bg-amber-50/30 hover:bg-amber-50/50">
              <td className="p-2 border text-center bg-amber-100/40">16</td>
              <td className="p-2 border">{report.payment.fromDailyPurchase ? 'भुगतान की गई राशि (ऋण वसूली सहित)' : 'किसानों को सफल भुगतान राशि'}</td>
              <td className="p-2 border text-center font-black text-green-700" colSpan="4">{report.payment.success.toFixed(2)}</td>
              <td className="p-2 border text-center bg-amber-100/40 text-[10px] text-amber-600">करोड़</td>
            </tr>
            <tr className="bg-amber-50/30 hover:bg-amber-50/50">
              <td className="p-2 border text-center bg-amber-100/40">17</td>
              <td className="p-2 border">किसानों को असफल भुगतान राशि</td>
              <td className="p-2 border text-center font-black text-red-600" colSpan="4">{report.payment.failed.toFixed(2)}</td>
              <td className="p-2 border text-center bg-amber-100/40 text-[10px] text-amber-600">करोड़</td>
            </tr>

            {/* Bardana Section */}
            <tr className="bg-purple-50/20 hover:bg-purple-50/40">
              <td className="p-2 border text-center bg-purple-100/30">18</td>
              <td className="p-2 border">बारदाना आवश्यकता उपार्जन अनुमान अनुसार</td>
              <td className="p-2 border text-center font-black" colSpan="4">{report.bardana.req.toLocaleString()}</td>
              <td className="p-2 border text-center bg-purple-100/30 text-[10px] text-purple-600">गठान</td>
            </tr>
            <tr className="bg-purple-50/20 hover:bg-purple-50/40">
              <td className="p-2 border text-center bg-purple-100/30">19</td>
              <td className="p-2 border">बारदाना उपलब्धता</td>
              <td className="p-2 border text-center font-black" colSpan="4">{report.bardana.available.toLocaleString()}</td>
              <td className="p-2 border text-center bg-purple-100/30 text-[10px] text-purple-600">गठान</td>
            </tr>
            <tr className="bg-purple-50/20 hover:bg-purple-50/40">
              <td className="p-2 border text-center bg-purple-100/30">20</td>
              <td className="p-2 border">समिति को वितरित बारदाना</td>
              <td className="p-2 border text-center font-black" colSpan="4">{report.bardana.distributed.toLocaleString()}</td>
              <td className="p-2 border text-center bg-purple-100/30 text-[10px] text-purple-600">गठान</td>
            </tr>
            <tr className="bg-purple-50/20 hover:bg-purple-50/40">
              <td className="p-2 border text-center bg-purple-100/30">21</td>
              <td className="p-2 border">शेष बारदाना</td>
              <td className="p-2 border text-center font-black text-blue-700" colSpan="4">{report.bardana.balance.toLocaleString()}</td>
              <td className="p-2 border text-center bg-purple-100/30 text-[10px] text-purple-600">गठान</td>
            </tr>
            <tr className="bg-red-50/30 hover:bg-red-50/50">
              <td className="p-2 border text-center bg-red-100/40">22</td>
              <td className="p-2 border" colSpan="2">उपार्जन हेतु अतिरिक्त आवश्यकता</td>
              <td className="p-2 border text-center font-black text-red-700" colSpan="2">{report.bardana.additionalReq.toLocaleString()}</td>
              <td className="p-2 border text-center bg-red-100/40 text-[10px] text-red-600" colSpan="2">गठान</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Footer Info */}
      <div className="mt-8 grid grid-cols-2 text-navy-900 font-family-devanagari font-black">
        <div className="hidden print:block">
           <p className="mt-4">दिनांक: {new Date().toLocaleDateString('en-IN')}</p>
        </div>
        <div className="text-right hidden print:block">
          <p className="mt-16">जिला प्रबंधक</p>
          <p>बैतूल</p>
        </div>
      </div>

      {/* Status Bar */}
      <div className="mt-6 p-4 bg-navy-900 text-white rounded-2xl flex items-center justify-between print:hidden shadow-lg border-t-4 border-blue-500">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center">
            <FileCheck className="w-6 h-6 text-green-400" />
          </div>
          <div>
            <div className="text-sm font-bold">Smart Monitoring System Active</div>
            <div className="text-xs text-white/50">Combining manual uploads with auto-fetched portal data.</div>
          </div>
        </div>
        <div className="flex gap-4">
           <div className="text-right border-r border-white/10 pr-6">
              <div className="text-[10px] text-white/40 uppercase font-black">Transportation</div>
              <div className="text-lg font-black text-green-400">{getPercent(report.total.transported, report.total.procured)}%</div>
           </div>
           <div className="text-right">
              <div className="text-[10px] text-white/40 uppercase font-black">Acceptance (AC)</div>
              <div className="text-lg font-black text-blue-400">{getPercent(report.total.accepted, report.total.transported)}%</div>
           </div>
        </div>
      </div>
    </div>
  );
}
