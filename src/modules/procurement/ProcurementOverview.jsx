import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, Cell
} from 'recharts';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useSettings } from '../../hooks/useSettings.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { CENTER_CATEGORIES } from '../../constants/centerMapping.js';
import { fetchCachedJson } from '../../utils/jsonCache.js';
import { parseCenterTypeProcRows } from '../../utils/dashboardAnalytics.js';
import { quintalToMT, formatMT, formatPercent, parseNumber, formatCount } from '../../utils/unitUtils.js';
import { ProcurementUploader } from './ProcurementUploader.jsx';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const COLORS = ['#1e3a5f', '#f29010', '#3f6ba6', '#e0720a', '#5c82b4', '#ba540b'];

export function ProcurementOverview() {
  const exportRef = useRef(null);
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'active' | 'godown' | 'society'
  const [kmsReports, setKmsReports] = useState(null);
  const { settings } = useSettings();
  const { getProfile } = useCenterRegistry();
  const { data: procData, reload: refreshProc } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const { data: yoyData, reload: refreshYoy } = useReportData(REPORT_TYPES.DAILY_PROCUREMENT_YOY);
  const { data: centerTypeData, reload: refreshCenter } = useReportData(REPORT_TYPES.CENTER_TYPE_STATUS);

  useEffect(() => {
    let active = true;
    fetchCachedJson(`${BASE_PREFIX}/scraper/output/kms_reports.json`)
      .then((json) => {
        if (active && json) setKmsReports(json);
      });
    return () => { active = false; };
  }, []);

  const { ctMap, dailyTodayQtlMap } = useMemo(() => {
    const ct = parseCenterTypeProcRows(kmsReports);
    const todayMap = new Map();
    const dpRows = kmsReports?.reports?.daily_purchase?.rows;
    if (Array.isArray(dpRows)) {
      const seen = new Set();
      for (const r of dpRows) {
        if (!Array.isArray(r) || r.length < 6) continue;
        const m = String(r[1] || '').match(/\((\d{8})\)/);
        if (!m) continue;
        const pcId = m[1];
        if (seen.has(pcId)) continue;
        seen.add(pcId);
        todayMap.set(pcId, parseNumber(r[4]) || 0);
      }
    }
    return { ctMap: ct, dailyTodayQtlMap: todayMap };
  }, [kmsReports]);

  const refreshAll = () => {
    refreshProc();
    refreshYoy();
    refreshCenter();
  };

  const targetMT = parseNumber(settings.districtTargetMT);

  // Procurement totals
  const totals = useMemo(() => {
    if (!procData || procData.length === 0) return null;
    let totalQtl = 0;
    let todayQtl = 0;
    let totalFarmers = 0;
    let activeCenters = 0;
    procData.forEach((row) => {
      const code = String(row.center_code || '').trim();
      const tQtl = parseNumber(row.total_quantity_qtl) || 0;
      const dQtl = dailyTodayQtlMap.has(code)
        ? dailyTodayQtlMap.get(code)
        : (parseNumber(row.today_quantity_qtl) || 0);
      const farmers = ctMap.get(code)?.farmers ?? (parseNumber(row.total_farmers) || 0);
      totalQtl += tQtl;
      todayQtl += dQtl;
      totalFarmers += farmers;
      if (dQtl > 0 || tQtl > 0) activeCenters++;
    });
    const totalMT = quintalToMT(totalQtl);
    const todayMT = quintalToMT(todayQtl);
    return { totalMT, todayMT, totalFarmers, activeCenters, centers: procData.length };
  }, [procData, ctMap, dailyTodayQtlMap]);

  // YoY trend chart data (only shown if YoY data exists)
  const trendData = useMemo(() => {
    if (!yoyData || yoyData.length === 0) return [];
    return yoyData.map((row) => ({
      date: row.date,
      current: quintalToMT(parseNumber(row.current_year_qtl)) || 0,
      last: quintalToMT(parseNumber(row.last_year_qtl)) || 0,
      below: (quintalToMT(parseNumber(row.current_year_qtl)) || 0) < (quintalToMT(parseNumber(row.last_year_qtl)) || 0),
    }));
  }, [yoyData]);

  // Society table with clean names & categories
  const societyTableData = useMemo(() => {
    if (!procData) return [];
    return procData.map((row) => {
      let cleanName = row.society_name || '';
      let centerCode = String(row.center_code || '').trim();

      const codeMatch = cleanName.match(/\((\d+)\)\s*$/);
      if (codeMatch) {
        centerCode = centerCode || codeMatch[1];
        cleanName = cleanName.replace(/\(\d+\)\s*$/, '').trim();
      }

      const totalMT = quintalToMT(parseNumber(row.total_quantity_qtl));
      const todayQtl = dailyTodayQtlMap.has(centerCode)
        ? dailyTodayQtlMap.get(centerCode)
        : (parseNumber(row.today_quantity_qtl) || 0);
      const todayMT = quintalToMT(todayQtl);
      const totalFarmers = ctMap.get(centerCode)?.farmers ?? parseNumber(row.total_farmers);

      const mapped = CENTER_CATEGORIES[centerCode];
      const profile = getProfile(centerCode);
      const displayName =
        (profile.name !== centerCode ? profile.name : '') ||
        mapped?.name ||
        (cleanName.includes(',') ? cleanName.split(',')[0] : cleanName);
      const category = profile.category;

      return {
        ...row,
        society_name: displayName,
        center_code: centerCode,
        category,
        totalMT,
        todayMT,
        totalFarmers,
      };
    });
  }, [procData, getProfile, ctMap, dailyTodayQtlMap]);

  // Auto-computed Center Type chart (from CENTER_TYPE_STATUS if uploaded, otherwise computed live from societyTableData)
  const centerTypeChart = useMemo(() => {
    if (centerTypeData && centerTypeData.length > 0) {
      return centerTypeData.map((row) => ({
        name: row.center_type || 'अन्य',
        mt: quintalToMT(parseNumber(row.total_quantity_qtl)) || 0,
        farmers: parseNumber(row.total_farmers) || 0,
      }));
    }
    if (societyTableData.length === 0) return [];
    const grouped = new Map();
    for (const row of societyTableData) {
      const label = row.category === 'godown' ? 'गोदाम स्तरीय (Godown)' : row.category === 'mandi' ? 'मंडी (Mandi)' : 'समिति स्तरीय (Society)';
      const cur = grouped.get(label) || { name: label, mt: 0, centers: 0 };
      cur.mt += row.totalMT || 0;
      cur.centers += 1;
      grouped.set(label, cur);
    }
    return Array.from(grouped.values()).map((g) => ({ ...g, mt: Math.round(g.mt * 100) / 100 }));
  }, [centerTypeData, societyTableData]);

  const filteredTableData = useMemo(() => {
    if (filterMode === 'active') return societyTableData.filter((r) => r.totalMT > 0 || r.todayMT > 0);
    if (filterMode === 'godown') return societyTableData.filter((r) => r.category === 'godown');
    if (filterMode === 'society') return societyTableData.filter((r) => r.category === 'society');
    return societyTableData;
  }, [societyTableData, filterMode]);

  const societyColumns = [
    { key: 'center_code', header: 'Code', headerHindi: 'केंद्र कोड', searchable: true },
    { key: 'society_name', header: 'Center Name', headerHindi: 'उपार्जन केंद्र', searchable: true },
    {
      key: 'category',
      header: 'Type',
      headerHindi: 'स्तर',
      render: (v) => (
        <StatusBadge
          level={v === 'godown' ? 'ok' : 'info'}
          label={v === 'godown' ? 'Godown' : v === 'mandi' ? 'Mandi' : 'Society'}
        />
      ),
    },
    { key: 'totalFarmers', header: 'Farmers', headerHindi: 'किसान', align: 'right', render: (v) => formatCount(v) },
    { key: 'totalMT', header: 'Total (MT)', headerHindi: 'कुल खरीदी (MT)', align: 'right', render: (v) => formatMT(v) },
    {
      key: 'sharePct',
      header: 'Share %',
      headerHindi: 'हिस्सा %',
      align: 'right',
      render: (_, r) => (totals?.totalMT > 0 ? `${(((r.totalMT || 0) / totals.totalMT) * 100).toFixed(1)}%` : '—'),
    },
    { key: 'todayMT', header: 'Today (MT)', headerHindi: 'आज (MT)', align: 'right', render: (v) => formatMT(v) },
  ];

  if (!procData || procData.length === 0) {
    return (
      <div className="module-page fade-in p-6">
        <ProcurementUploader onRefresh={refreshAll} />
        <EmptyState
          titleHindi="खरीदी डेटा उपलब्ध नहीं"
          titleEnglish="No Procurement Data"
          messageHindi="scraper\run.bat चलाएं — डेटा स्वतः सिंक हो जाएगा"
          messageEnglish="Run scraper\\run.bat or click Sync Scraper in the top bar"
        />
      </div>
    );
  }

  return (
    <div className="module-page fade-in" id="module-procurement" ref={exportRef}>
      <ProcurementUploader onRefresh={refreshAll} />

      {/* KPI Row */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KPICard accent="blue" titleHindi="आज की खरीदी" titleEnglish="Today's Procurement" value={formatMT(totals?.todayMT)} />
        <KPICard
          accent="emerald"
          titleHindi="कुल खरीदी"
          titleEnglish="Season Total"
          value={formatMT(totals?.totalMT)}
          subValue={targetMT ? `${((totals?.totalMT / targetMT) * 100).toFixed(1)}% of Target` : undefined}
        />
        <KPICard
          accent="amber"
          titleHindi="सक्रिय केंद्र"
          titleEnglish="Active Centers"
          value={totals?.activeCenters}
          subValue={`/ ${totals?.centers} कुल (${totals?.centers > 0 ? ((totals.activeCenters / totals.centers) * 100).toFixed(0) : 0}%)`}
        />
        <KPICard
          accent="navy"
          titleHindi="लक्ष्य प्राप्ति"
          titleEnglish="Target Achievement"
          value={targetMT ? formatPercent((totals?.totalMT / targetMT) * 100) : '—'}
          subValue={targetMT ? `${formatMT(totals?.totalMT)} / ${formatMT(targetMT)}` : 'लक्ष्य सेट करें'}
        />
      </div>

      {/* Target Progress */}
      {targetMT > 0 && (
        <div className="section-card">
          <div className="flex items-center justify-between mb-2">
            <span className="section-title mb-0">जिला लक्ष्य प्रगति / District Target Progress</span>
            <span className="text-xs font-bold text-navy-900 tabular-nums">
              {formatMT(totals?.totalMT)} / {formatMT(targetMT)}
            </span>
          </div>
          <ProgressBar value={totals?.totalMT || 0} max={targetMT} color="wheat" />
        </div>
      )}

      {/* YoY Trend Chart (rendered only when YoY data is present) */}
      {trendData.length > 0 && (
        <div className="section-card">
          <div className="section-title">दिनांकवार खरीदी — वर्तमान बनाम विगत वर्ष</div>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={trendData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} unit=" MT" />
              <Tooltip formatter={(v, name) => [`${v?.toFixed(2)} MT`, name === 'current' ? 'वर्तमान वर्ष' : 'विगत वर्ष']} />
              <Legend formatter={(v) => (v === 'current' ? 'वर्तमान वर्ष (Current)' : 'विगत वर्ष (Last Year)')} />
              <Line
                type="monotone"
                dataKey="current"
                stroke="#1e3a5f"
                strokeWidth={2.5}
                isAnimationActive={false}
                dot={(props) => {
                  const { cx, cy, payload } = props;
                  return payload.below ? (
                    <circle key={`dot-${cx}`} cx={cx} cy={cy} r={5} fill="#ef4444" stroke="#fff" strokeWidth={1} />
                  ) : (
                    <circle key={`dot-${cx}`} cx={cx} cy={cy} r={3} fill="#1e3a5f" />
                  );
                }}
                name="current"
              />
              <Line type="monotone" dataKey="last" stroke="#f29010" strokeWidth={1.5} strokeDasharray="5 5" dot={{ r: 2 }} name="last" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Center Type Bar Chart (Auto-computed from live procurement + centerMapping) */}
      {centerTypeChart.length > 0 && (
        <div className="section-card">
          <div className="section-title">केंद्र प्रकार अनुसार उपार्जन / Procurement by Center Type</div>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={centerTypeChart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} unit=" MT" />
              <Tooltip formatter={(v) => [`${Number(v).toFixed(2)} MT`]} />
              <Bar dataKey="mt" name="खरीदी (MT)" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                {centerTypeChart.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Society Table with Category & Active Filters */}
      <div className="section-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="section-title mb-0">समिति-वार खरीदी / Society-wise Procurement</div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: `All (${societyTableData.length})` },
              { id: 'active', label: `Active (${totals?.activeCenters || 0})` },
              { id: 'godown', label: 'Godown' },
              { id: 'society', label: 'Society' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                  filterMode === tab.id
                    ? 'bg-navy-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <DataTable
          columns={societyColumns}
          data={filteredTableData}
          searchKeys={['society_name', 'center_code']}
          searchPlaceholder="समिति नाम या केंद्र कोड खोजें..."
          totalsRow={{
            center_code: '—',
            society_name: 'जिला कुल / District Total',
            category: '',
            totalFarmers: formatCount(totals?.totalFarmers),
            totalMT: formatMT(totals?.totalMT),
            todayMT: formatMT(totals?.todayMT),
          }}
        />
      </div>
    </div>
  );
}
