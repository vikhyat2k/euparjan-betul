import React, { useEffect, useMemo, useState } from 'react';
import { Truck, Search, MapPin, Scale, Warehouse, Download, UserCheck, ArrowRight, FileCheck } from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { STAFF_DIRECTORY, SPECIAL_SURVEYORS } from '../../constants/staffDirectory.js';
import { useReportData } from '../../hooks/useReportData.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { KPICard } from '../../components/ui/KPICard.jsx';
import {
  extractTransportDb,
  buildGodownDepositMetrics,
  resolveCanonicalGodownKey,
  formatQuantityValue,
} from '../../utils/societyTransportAnalytics.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function findDepositSurveyor(godownName) {
  const n = String(godownName || '').replace(/[\u200c\u200d]/g, '');
  const lower = n.toLowerCase();
  if (n.includes('पूर्वी') || lower.includes('purvi')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-1');
  if (n.includes('ओम सतीश') || lower.includes('shatish') || lower.includes('satish')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-2');
  }
  if (n.includes('गुप्ता') || lower.includes('gupta')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-3');
  if (n.includes('बालाजी एग्रो') || n.includes('रातामाटी') || lower.includes('balaji agro')) {
    return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-4');
  }
  return null;
}

export function TransportMapping() {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('society');
  const [unit, setUnit] = useState('MT');
  const { data: procData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: syncedTransportRaw } = useReportData(REPORT_TYPES.SOCIETY_TRANSPORT);
  const [kmsReports, setKmsReports] = useState(null);
  const [fallbackTransportRaw, setFallbackTransportRaw] = useState(null);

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

  useEffect(() => {
    if (syncedTransportRaw) return;
    let active = true;
    fetch(`${BASE_PREFIX}/scraper/output/society_transport_db.json?t=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setFallbackTransportRaw(json);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [syncedTransportRaw]);

  const transportDb = useMemo(
    () => extractTransportDb(syncedTransportRaw || fallbackTransportRaw),
    [syncedTransportRaw, fallbackTransportRaw]
  );

  const godownDeposits = useMemo(
    () => buildGodownDepositMetrics(transportDb.challans),
    [transportDb.challans]
  );

  const liveByCode = useMemo(() => {
    const map = new Map();
    const r2tRows = kmsReports?.reports?.ready_to_transport?.rows;
    if (Array.isArray(r2tRows)) {
      r2tRows.forEach((r) => {
        if (!Array.isArray(r) || r.length < 8) return;
        const m = String(r[0] || '').trim().match(/(\d{8})$/);
        if (!m) return;
        const code = m[1];
        if (map.has(code)) return;
        map.set(code, {
          procuredMT: parseFloat(String(r[1] || '0').replace(/,/g, '')) || 0,
          bags: parseInt(String(r[3] || '0').replace(/,/g, ''), 10) || 0,
          farmers: parseInt(String(r[4] || '0').replace(/,/g, ''), 10) || 0,
          readyMT: parseFloat(String(r[7] || '0').replace(/,/g, '')) || 0,
        });
      });
    }
    if (Array.isArray(procData)) {
      procData.forEach((row) => {
        if (!row) return;
        const code = Array.isArray(row) ? String(row[0] || '').trim() : String(row.center_code || '').trim();
        if (!code || map.has(code)) return;
        const qtl = Array.isArray(row)
          ? parseFloat(String(row[2] || '0').replace(/,/g, '')) || 0
          : parseFloat(row.total_quantity_qtl || 0) || 0;
        map.set(code, { procuredMT: qtl / 10, bags: 0, farmers: 0, readyMT: 0 });
      });
    }
    return map;
  }, [kmsReports, procData]);

  const staffByCode = useMemo(() => {
    const map = new Map();
    STAFF_DIRECTORY.forEach((s) => map.set(s.pc_id, s));
    return map;
  }, []);

  const { societyCenters, godownCenters, totalRoutes, societyR2T } = useMemo(() => {
    const soc = [];
    const gdn = [];
    let routes = 0;
    let socR2T = 0;

    Object.entries(CENTER_CATEGORIES).forEach(([pcId, info]) => {
      const live = liveByCode.get(pcId) || { procuredMT: 0, bags: 0, farmers: 0, readyMT: 0 };
      const staff = staffByCode.get(pcId) || null;
      let totalSocAcceptedQtl = 0;
      let totalSocTcHcQtl = 0;
      (info.mappedGodowns || []).forEach((mg) => {
        const gKey = resolveCanonicalGodownKey(mg.name);
        const sg = godownDeposits.bySocietyGodown.get(`${pcId}|${gKey}`);
        if (sg) {
          totalSocAcceptedQtl += sg.acceptedQtl;
          totalSocTcHcQtl += sg.tcHcQtl;
        }
      });
      const entry = {
        pcId,
        ...info,
        live,
        staff,
        totalSocAcceptedQtl,
        totalSocTcHcQtl,
      };
      if (info.category === 'society') {
        soc.push(entry);
        routes += (info.mappedGodowns || []).length;
        socR2T += live.readyMT;
      } else {
        gdn.push(entry);
      }
    });

    return { societyCenters: soc, godownCenters: gdn, totalRoutes: routes, societyR2T: socR2T };
  }, [liveByCode, staffByCode, godownDeposits.bySocietyGodown]);

  const q = search.trim().toLowerCase();

  const filteredGodownDeposits = useMemo(() => {
    if (!q) return godownDeposits.byGodown;
    return godownDeposits.byGodown.filter(
      (g) =>
        g.godownName.toLowerCase().includes(q) ||
        g.portalGodownNames.some((n) => n.toLowerCase().includes(q)) ||
        g.societies.some((s) => s.toLowerCase().includes(q))
    );
  }, [godownDeposits.byGodown, q]);

  const filteredSociety = useMemo(() => {
    if (!q) return societyCenters;
    return societyCenters.filter(
      (c) =>
        c.pcId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.mappedGodowns || []).some(
          (g) => g.name.toLowerCase().includes(q) || g.godownId.includes(q) || g.weighbridge.toLowerCase().includes(q)
        )
    );
  }, [societyCenters, q]);

  const filteredGodown = useMemo(() => {
    if (!q) return godownCenters;
    return godownCenters.filter(
      (c) =>
        c.pcId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.godown || '').toLowerCase().includes(q)
    );
  }, [godownCenters, q]);

  const uLabel = unit;
  const qtyFactor = unit === 'MT' ? 1 : 10;

  const handleExportCsv = () => {
    const headers = [
      'PC_ID',
      'Type',
      'Center_Name',
      'Mapped_Godown_ID',
      'Mapped_Godown',
      'Distance_KM',
      'Weighbridge',
      `Procured_${uLabel}`,
      `R2T_${uLabel}`,
      `TC_HC_Sent_${uLabel}`,
      `Deposited_Accepted_${uLabel}`,
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [];
    societyCenters.forEach((c) => {
      if (c.mappedGodowns && c.mappedGodowns.length > 0) {
        c.mappedGodowns.forEach((g) => {
          const gKey = resolveCanonicalGodownKey(g.name);
          const sg = godownDeposits.bySocietyGodown.get(`${c.pcId}|${gKey}`);
          rows.push([
            c.pcId,
            'Society',
            c.name,
            g.godownId,
            g.name,
            g.distanceKm,
            g.weighbridge,
            (c.live.procuredMT * qtyFactor).toFixed(2),
            (c.live.readyMT * qtyFactor).toFixed(2),
            sg ? formatQuantityValue(sg.tcHcQtl, unit).toFixed(2) : '0.00',
            sg ? formatQuantityValue(sg.acceptedQtl, unit).toFixed(2) : '0.00',
          ].map(esc).join(','));
        });
      } else {
        rows.push([
          c.pcId,
          'Society',
          c.name,
          '',
          'Pending Mapping',
          '',
          '',
          (c.live.procuredMT * qtyFactor).toFixed(2),
          (c.live.readyMT * qtyFactor).toFixed(2),
          '0.00',
          '0.00',
        ].map(esc).join(','));
      }
    });
    godownCenters.forEach((c) => {
      rows.push([
        c.pcId,
        'Godown',
        c.name,
        '',
        c.godown || '',
        0,
        'Self',
        (c.live.procuredMT * qtyFactor).toFixed(2),
        (c.live.readyMT * qtyFactor).toFixed(2),
        '0.00',
        '0.00',
      ].map(esc).join(','));
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KMS_2026_27_Transport_Mapping_Betul_${unit}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="module-page fade-in space-y-5">
      {/* Executive Header (Soft-UI Portal Theme) */}
      <div className="section-card border-l-4 border-l-navy-600 !p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-9 h-9 rounded-xl bg-navy-50 text-navy-700 border border-navy-100 flex items-center justify-center flex-shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-bold text-navy-900 tracking-tight font-family-devanagari">
                परिवहन मेपिंग प्लान — Transport Mapping Plan
              </h1>
              <span className="px-2.5 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-full">
                प्रथम चक्र • KMS 2026-27
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Society-to-Godown Tagging, Distance (KM), Weighbridges, Live R2T &amp; Godown-Wise स्वीकृत मात्रा (Deposited Quantity)
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200">
              {['MT', 'Qtl'].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all ${
                    unit === u ? 'bg-white shadow text-navy-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Export Mapping CSV
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip (Portal KPICard Theme) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KPICard
          accent="navy"
          titleHindi="समिति स्तरीय केंद्र"
          titleEnglish="Society Centers"
          value={societyCenters.length}
          icon={Warehouse}
          subValue={`${totalRoutes} Mapped Godown Routes`}
        />
        <KPICard
          accent="emerald"
          titleHindi="कुल स्वीकृत जमा (गोदाम)"
          titleEnglish="Godown Deposited (AC)"
          value={`${formatQuantityValue(godownDeposits.totalAcceptedQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          icon={FileCheck}
          trendValue={`${godownDeposits.byGodown.length} Godowns`}
          subValue={`Sent (TC/HC): ${formatQuantityValue(godownDeposits.totalTcHcQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
          subLabel={`Pending AC: ${formatQuantityValue(godownDeposits.totalPendingAcQtl, unit).toLocaleString('en-IN')} ${uLabel}`}
        />
        <KPICard
          accent="amber"
          titleHindi="परिवहन हेतु लंबित स्टॉक"
          titleEnglish="Society Pending R2T"
          value={`${(societyR2T * qtyFactor).toFixed(2)} ${uLabel}`}
          icon={Truck}
          alert={societyR2T > 0 ? 'warning' : 'ok'}
          subValue="Ready at society waiting lift"
        />
        <KPICard
          accent="blue"
          titleHindi="टैग किए गोदाम मार्ग"
          titleEnglish="Mapped Routes"
          value={totalRoutes}
          icon={MapPin}
          subValue="Priority 1, 2 & 3 routes"
        />
        <KPICard
          accent="indigo"
          titleHindi="गोदाम स्तरीय केंद्र"
          titleEnglish="Godown-Level Centers"
          value={godownCenters.length}
          icon={Warehouse}
          subValue="Direct godown procurement"
        />
      </div>

      {/* Godown-Wise Deposited Quantity Summary (As per अनाज परिवहन एवं परिवहनकर्ता की जानकारी) */}
      <div className="section-card !p-0 overflow-hidden">
        <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-navy-900 font-family-devanagari flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-emerald-600" />
              गोदामवार धान जमा विवरण — कुल स्वीकृत मात्रा ({uLabel})
            </h2>
            <p className="text-[11px] text-slate-600">
              Source: अनाज परिवहन एवं परिवहनकर्ता की जानकारी • Uses portal &quot;गोदाम&quot; (right of अस्वीकृत मात्रा) for deposited paddy &amp; स्वीकृत मात्रा
            </p>
          </div>
          <div className="text-xs font-bold text-emerald-800 bg-white px-3 py-1 rounded-lg border border-emerald-200 tabular-nums self-start sm:self-auto">
            Total Deposited: {formatQuantityValue(godownDeposits.totalAcceptedQtl, unit).toLocaleString('en-IN')} {uLabel}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table text-xs text-left border-collapse">
            <thead className="font-family-devanagari">
              <tr>
                <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                <th className="!px-3 !py-2.5">गोदाम का नाम (Godown)</th>
                <th className="!px-3 !py-2.5">Depositing Societies (समिति वार जमा)</th>
                <th className="!px-2.5 !py-2.5 text-right">Challans</th>
                <th className="!px-2.5 !py-2.5 text-right">TC/HC Sent ({uLabel})</th>
                <th className="!px-3 !py-2.5 text-right">स्वीकृत मात्रा / Deposited ({uLabel})</th>
                <th className="!px-2.5 !py-2.5 text-right">Pending AC ({uLabel})</th>
                <th className="!px-2.5 !py-2.5 text-right">AC %</th>
                <th className="!px-3 !py-2.5">Deposit Surveyor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGodownDeposits.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-400">
                    No godown deposit data synced yet. Click &quot;Sync Scraper&quot; in the top bar.
                  </td>
                </tr>
              ) : (
                <>
                  {filteredGodownDeposits.map((g, idx) => {
                    const depSurv = findDepositSurveyor(g.godownName) || findDepositSurveyor(g.portalGodownNames[0]);
                    return (
                      <tr key={g.godownKey} className="hover:bg-blue-50/40 transition-colors">
                        <td className="!px-2.5 !py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="!px-3 !py-2.5">
                          <div className="font-bold text-navy-950 font-family-devanagari">{g.godownName}</div>
                          {g.portalGodownNames.length > 0 && (
                            <div className="text-[10px] font-mono text-slate-400">{g.portalGodownNames.join(', ')}</div>
                          )}
                        </td>
                        <td className="!px-3 !py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {g.societyBreakdown.map((sb) => (
                              <span
                                key={sb.pcId}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono"
                              >
                                <strong className="text-navy-900">{sb.pcId}</strong>:
                                <span className="text-emerald-700 font-bold">
                                  {formatQuantityValue(sb.acceptedQtl, unit).toFixed(2)} {uLabel}
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums text-slate-700">{g.challans}</td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-semibold text-navy-900">
                          {formatQuantityValue(g.tcHcQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-3 !py-2.5 text-right tabular-nums font-extrabold text-emerald-700 bg-emerald-50/30">
                          {formatQuantityValue(g.acceptedQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-semibold text-amber-700">
                          {formatQuantityValue(g.pendingAcQtl, unit).toFixed(2)}
                        </td>
                        <td className="!px-2.5 !py-2.5 text-right tabular-nums font-bold">{g.acPercent}%</td>
                        <td className="!px-3 !py-2.5 whitespace-nowrap">
                          {depSurv ? (
                            <div className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-family-devanagari">
                              <UserCheck className="w-3 h-3 text-emerald-600" />
                              <span>{depSurv.name}</span>
                              <span className="font-mono font-bold">({depSurv.mobile})</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[11px]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!q && godownDeposits.unreceivedChallans > 0 && (
                    <tr className="bg-amber-50/40 text-amber-900">
                      <td className="!px-2.5 !py-2 text-center font-mono text-amber-600">—</td>
                      <td className="!px-3 !py-2">
                        <div className="font-semibold font-family-devanagari">अनागमित / Pending Godown Receipt</div>
                        <div className="text-[10px] text-amber-700">गोदाम (right of अस्वीकृत मात्रा) blank — awaiting unloading / AC Note</div>
                      </td>
                      <td className="!px-3 !py-2 text-[11px] text-amber-800">In-transit / Unverified challans</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums">{godownDeposits.unreceivedChallans}</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold">
                        {formatQuantityValue(godownDeposits.unreceivedQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-3 !py-2 text-right tabular-nums">0.00</td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums font-semibold">
                        {formatQuantityValue(godownDeposits.unreceivedQtl, unit).toFixed(2)}
                      </td>
                      <td className="!px-2.5 !py-2 text-right tabular-nums">0%</td>
                      <td className="!px-3 !py-2" />
                    </tr>
                  )}
                  <tr className="bg-slate-100/90 font-bold text-navy-950 border-t-2 border-slate-300">
                    <td className="!px-2.5 !py-2.5 text-center">—</td>
                    <td className="!px-3 !py-2.5 font-family-devanagari">कुल योग / Total ({filteredGodownDeposits.length} Godowns)</td>
                    <td className="!px-3 !py-2.5 text-xs text-slate-600">
                      {!q && godownDeposits.unreceivedChallans > 0 ? 'All received + pending-receipt dispatches' : 'Filtered godown receipts'}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {filteredGodownDeposits.reduce((s, r) => s + r.challans, 0) + (!q ? godownDeposits.unreceivedChallans : 0)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {formatQuantityValue(
                        filteredGodownDeposits.reduce((s, r) => s + r.tcHcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0),
                        unit
                      ).toFixed(2)}
                    </td>
                    <td className="!px-3 !py-2.5 text-right tabular-nums text-emerald-800">
                      {formatQuantityValue(filteredGodownDeposits.reduce((s, r) => s + r.acceptedQtl, 0), unit).toFixed(2)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums text-amber-800">
                      {formatQuantityValue(
                        filteredGodownDeposits.reduce((s, r) => s + r.pendingAcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0),
                        unit
                      ).toFixed(2)}
                    </td>
                    <td className="!px-2.5 !py-2.5 text-right tabular-nums">
                      {(() => {
                        const totSent =
                          filteredGodownDeposits.reduce((s, r) => s + r.tcHcQtl, 0) + (!q ? godownDeposits.unreceivedQtl : 0);
                        const totAcc = filteredGodownDeposits.reduce((s, r) => s + r.acceptedQtl, 0);
                        return totSent > 0 ? `${((totAcc / totSent) * 100).toFixed(2)}%` : '0%';
                      })()}
                    </td>
                    <td className="!px-3 !py-2.5" />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filter & View Tabs */}
      <div className="section-card !p-3 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200/80 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setTab('society')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              tab === 'society' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Society → Godown ({filteredSociety.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('godown')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              tab === 'godown' ? 'bg-white shadow text-navy-900' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Godown-Level Centers ({filteredGodown.length})
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search PC ID, center, godown or weighbridge..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:ring-2 focus:ring-navy-500/20 focus:border-navy-600 outline-none bg-white"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Society -> Godown Mapping Cards */}
      {tab === 'society' ? (
        <div className="space-y-4">
          {filteredSociety.map((center) => (
            <div
              key={center.pcId}
              className="section-card !p-0 border-l-4 border-l-navy-800 overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-white/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-navy-900 text-white font-mono text-xs font-bold">
                      {center.pcId}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 font-family-devanagari">{center.name}</h3>
                  </div>
                  {center.staff && (
                    <div className="text-xs text-slate-600 mt-1 flex items-center gap-3 flex-wrap">
                      <span>Manager: <strong className="text-slate-800">{center.staff.manager}</strong> (<span className="font-mono font-semibold">{center.staff.manager_mobile}</span>)</span>
                      <span>Operator: <strong className="text-slate-800">{center.staff.operator}</strong> (<span className="font-mono font-semibold">{center.staff.operator_mobile}</span>)</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                  <div className="text-right px-3 py-1 rounded-lg bg-white border border-slate-200">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase">Procured</div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums">{(center.live.procuredMT * qtyFactor).toFixed(2)} {uLabel}</div>
                  </div>
                  <div className="text-right px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] font-semibold text-emerald-700 uppercase">स्वीकृत जमा (AC)</div>
                    <div className="text-xs font-bold text-emerald-800 tabular-nums">
                      {formatQuantityValue(center.totalSocAcceptedQtl, unit).toFixed(2)} {uLabel}
                    </div>
                  </div>
                  <div className={`text-right px-3 py-1 rounded-lg border ${center.live.readyMT > 0 ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Pending Transport</div>
                    <div className={`text-xs font-bold tabular-nums ${center.live.readyMT > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                      {(center.live.readyMT * qtyFactor).toFixed(2)} {uLabel}
                    </div>
                  </div>
                </div>
              </div>

              {center.mappedGodowns && center.mappedGodowns.length > 0 ? (
                <div className="overflow-x-auto bg-white">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-4 w-12">Priority</th>
                        <th className="py-2 px-4">Tagged Destination Godown</th>
                        <th className="py-2 px-4 w-24">Distance</th>
                        <th className="py-2 px-4">Weighbridge (धर्मकांटा)</th>
                        <th className="py-2 px-4 text-right">TC/HC Sent ({uLabel})</th>
                        <th className="py-2 px-4 text-right">स्वीकृत मात्रा / Deposited ({uLabel})</th>
                        <th className="py-2 px-4">Deposit Surveyor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {center.mappedGodowns.map((g, idx) => {
                        const depSurv = findDepositSurveyor(g.name);
                        const gKey = resolveCanonicalGodownKey(g.name);
                        const sg = godownDeposits.bySocietyGodown.get(`${center.pcId}|${gKey}`);
                        return (
                          <tr key={g.godownId} className="hover:bg-blue-50/30 transition-colors">
                            <td className="py-2.5 px-4">
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-navy-50 text-navy-800 font-bold text-[11px] border border-navy-200">
                                {idx + 1}
                              </span>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900 font-family-devanagari flex items-center gap-1.5">
                                <ArrowRight className="w-3 h-3 text-navy-600 shrink-0" />
                                {g.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 pl-4.5">ID: {g.godownId}</div>
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] tabular-nums">
                                <MapPin className="w-3 h-3" />
                                {g.distanceKm} km
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-family-devanagari text-slate-700">
                              <span className="inline-flex items-center gap-1.5">
                                <Scale className="w-3.5 h-3.5 text-slate-400" />
                                {g.weighbridge}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-700">
                              {sg && sg.tcHcQtl > 0 ? formatQuantityValue(sg.tcHcQtl, unit).toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums">
                              {sg && sg.acceptedQtl > 0 ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-extrabold text-emerald-700">
                                  {formatQuantityValue(sg.acceptedQtl, unit).toFixed(2)} {uLabel}
                                </span>
                              ) : sg && sg.tcHcQtl > 0 ? (
                                <span className="text-amber-700 font-semibold">0.00 (Pending AC)</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {depSurv ? (
                                <div className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-family-devanagari">
                                  <UserCheck className="w-3 h-3 text-emerald-600" />
                                  <span>{depSurv.name}</span>
                                  <span className="font-mono font-bold">({depSurv.mobile})</span>
                                </div>
                              ) : (
                                <span className="text-slate-400 text-[11px]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-5 py-3 text-xs text-amber-700 bg-amber-50/40 font-family-devanagari">
                  मैपिंग प्लान में गोदाम टैगिंग लंबित (Awaiting godown mapping in next cycle)
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="section-card !p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table text-left border-collapse">
              <thead>
                <tr>
                  <th className="!px-2.5 !py-2.5 w-10 text-center">क्र.</th>
                  <th className="py-3 px-4 w-28">PC ID</th>
                  <th className="py-3 px-4">Society / Procurement Center</th>
                  <th className="py-3 px-4">Tagged Godown (गोदाम)</th>
                  <th className="py-3 px-4 text-right">Procured ({uLabel})</th>
                  <th className="py-3 px-4 text-right">Pending Transport ({uLabel})</th>
                  <th className="py-3 px-4">Godown Surveyor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredGodown.map((c, idx) => (
                  <tr key={c.pcId} className="even:bg-slate-50/60 hover:bg-blue-50/40 transition-colors">
                    <td className="!px-2.5 !py-2.5 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-navy-900 whitespace-nowrap">{c.pcId}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 font-family-devanagari">{c.name}</td>
                    <td className="py-2.5 px-4 text-slate-700 font-family-devanagari">
                      <span className="inline-flex items-center gap-1.5">
                        <Warehouse className="w-3.5 h-3.5 text-navy-600 shrink-0" />
                        {c.godown || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums">{(c.live.procuredMT * qtyFactor).toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-amber-700">{(c.live.readyMT * qtyFactor).toFixed(2)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-family-devanagari">
                      {c.staff?.godown_surveyor ? (
                        <span>
                          {c.staff.godown_surveyor}{' '}
                          <span className="font-mono font-bold text-slate-800">({c.staff.godown_surveyor_mobile})</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
