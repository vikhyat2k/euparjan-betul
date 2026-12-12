import React, { useEffect, useMemo, useState } from 'react';
import { Truck, Search, MapPin, Scale, Warehouse, Download, UserCheck, ArrowRight } from 'lucide-react';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { STAFF_DIRECTORY, SPECIAL_SURVEYORS } from '../../constants/staffDirectory.js';
import { useReportData } from '../../hooks/useReportData.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function findDepositSurveyor(godownName) {
  const n = String(godownName || '');
  if (n.includes('पूर्वी')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-1');
  if (n.includes('ओम सतीश')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-2');
  if (n.includes('गुप्ता') || n.includes('गुप्‍ता')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-3');
  if (n.includes('बालाजी एग्रो') || n.includes('रातामाटी')) return SPECIAL_SURVEYORS.find((s) => s.id === 'tr-4');
  return null;
}

export function TransportMapping() {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('society');
  const { data: procData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const [kmsReports, setKmsReports] = useState(null);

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
      const entry = { pcId, ...info, live, staff };
      if (info.category === 'society') {
        soc.push(entry);
        routes += (info.mappedGodowns || []).length;
        socR2T += live.readyMT;
      } else {
        gdn.push(entry);
      }
    });

    return { societyCenters: soc, godownCenters: gdn, totalRoutes: routes, societyR2T: socR2T };
  }, [liveByCode, staffByCode]);

  const q = search.trim().toLowerCase();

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

  const handleExportCsv = () => {
    const headers = ['PC_ID', 'Type', 'Center_Name', 'Mapped_Godown_ID', 'Mapped_Godown', 'Distance_KM', 'Weighbridge', 'Procured_MT', 'R2T_MT'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [];
    societyCenters.forEach((c) => {
      if (c.mappedGodowns && c.mappedGodowns.length > 0) {
        c.mappedGodowns.forEach((g) => {
          rows.push([c.pcId, 'Society', c.name, g.godownId, g.name, g.distanceKm, g.weighbridge, c.live.procuredMT.toFixed(2), c.live.readyMT.toFixed(2)].map(esc).join(','));
        });
      } else {
        rows.push([c.pcId, 'Society', c.name, '', 'Pending Mapping', '', '', c.live.procuredMT.toFixed(2), c.live.readyMT.toFixed(2)].map(esc).join(','));
      }
    });
    godownCenters.forEach((c) => {
      rows.push([c.pcId, 'Godown', c.name, '', c.godown || '', 0, 'Self', c.live.procuredMT.toFixed(2), c.live.readyMT.toFixed(2)].map(esc).join(','));
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'KMS_2026_27_Transport_Mapping_Betul.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 bg-slate-50/70 min-h-screen space-y-5">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-navy-900 via-navy-800 to-slate-900 text-white rounded-xl px-5 py-4 shadow-md">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-white/10 border border-white/15">
              <Truck className="w-4 h-4 text-amber-300" />
            </div>
            <h1 className="text-lg font-bold tracking-tight font-family-devanagari">
              परिवहन मेपिंग प्लान — Transport Mapping Plan
            </h1>
            <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-400/15 text-amber-300 border border-amber-400/30 rounded-md">
              प्रथम चक्र • KMS 2026-27
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1">
            Society-to-Godown Tagging, Distance (KM), Weighbridges &amp; Live Ready-to-Transport (R2T) Status
          </p>
        </div>

        <button
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-bold transition-colors shadow-xs self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Export Mapping CSV
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 border-t-2 border-t-navy-800 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Society Centers</div>
          <div className="text-xl font-bold text-navy-900 mt-0.5 tabular-nums">{societyCenters.length}</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-blue-600 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Mapped Godown Routes</div>
          <div className="text-xl font-bold text-blue-700 mt-0.5 tabular-nums">{totalRoutes}</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-amber-500 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Society Pending for Transport</div>
          <div className="text-xl font-bold text-amber-700 mt-0.5 tabular-nums">{societyR2T.toFixed(2)} MT</div>
        </div>
        <div className="bg-white border border-slate-200 border-t-2 border-t-emerald-600 rounded-xl px-4 py-3 shadow-xs">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Godown-Level Centers</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">{godownCenters.length}</div>
        </div>
      </div>

      {/* Filter & View Tabs */}
      <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 w-full sm:w-auto">
          <button
            onClick={() => setTab('society')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              tab === 'society' ? 'bg-navy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Society → Godown ({filteredSociety.length})
          </button>
          <button
            onClick={() => setTab('godown')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              tab === 'godown' ? 'bg-navy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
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
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:ring-2 focus:ring-navy-500/20 focus:border-navy-600 outline-none bg-slate-50/50"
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
              className="bg-white border border-slate-200 border-l-4 border-l-navy-800 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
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

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right px-3 py-1 rounded-lg bg-white border border-slate-200">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase">Procured</div>
                    <div className="text-xs font-bold text-slate-900 tabular-nums">{center.live.procuredMT.toFixed(2)} MT</div>
                  </div>
                  <div className={`text-right px-3 py-1 rounded-lg border ${center.live.readyMT > 0 ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Pending for Transport</div>
                    <div className={`text-xs font-bold tabular-nums ${center.live.readyMT > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                      {center.live.readyMT.toFixed(2)} MT
                    </div>
                  </div>
                </div>
              </div>

              {center.mappedGodowns && center.mappedGodowns.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/40 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-4 w-12">Priority</th>
                        <th className="py-2 px-4">Tagged Destination Godown</th>
                        <th className="py-2 px-4 w-28">Distance</th>
                        <th className="py-2 px-4">Weighbridge (धर्मकांटा)</th>
                        <th className="py-2 px-4">Deposit Surveyor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {center.mappedGodowns.map((g, idx) => {
                        const depSurv = findDepositSurveyor(g.name);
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
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-navy-900 text-white text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4 w-28">PC ID</th>
                  <th className="py-3 px-4">Society / Procurement Center</th>
                  <th className="py-3 px-4">Tagged Godown (गोदाम)</th>
                  <th className="py-3 px-4 text-right">Procured (MT)</th>
                  <th className="py-3 px-4 text-right">Pending Transport (MT)</th>
                  <th className="py-3 px-4">Godown Surveyor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredGodown.map((c) => (
                  <tr key={c.pcId} className="even:bg-slate-50/60 hover:bg-blue-50/40 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-bold text-navy-900 whitespace-nowrap">{c.pcId}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 font-family-devanagari">{c.name}</td>
                    <td className="py-2.5 px-4 text-slate-700 font-family-devanagari">
                      <span className="inline-flex items-center gap-1.5">
                        <Warehouse className="w-3.5 h-3.5 text-navy-600 shrink-0" />
                        {c.godown || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums">{c.live.procuredMT.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-amber-700">{c.live.readyMT.toFixed(2)}</td>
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
