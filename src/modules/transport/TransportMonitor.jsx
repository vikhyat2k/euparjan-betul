import React, { useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { StatusBadge, getRowClass } from '../../components/ui/StatusBadge.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY, getR2TAlertLevel, getTransitAlertLevel } from '../../constants/policyRules.js';
import { hoursElapsed, formatDateTime, parseDate } from '../../utils/dateUtils.js';
import { quintalToMT, formatMT, parseNumber, formatCount, mtTooltip } from '../../utils/unitUtils.js';

const PIE_COLORS = ['#1e3a5f', '#f29010'];

function TooltipShortage({ value }) {
  return (
    <span title={mtTooltip(value)} className="cursor-help border-b border-dotted border-gray-400">
      {formatMT(value, 2)}
    </span>
  );
}

export function TransportMonitor({ onNavigate }) {
  const { data: zeroData } = useReportData(REPORT_TYPES.TRANSPORT_ZERO);
  const { data: partialData } = useReportData(REPORT_TYPES.TRANSPORT_PARTIAL);
  const { data: acceptanceData } = useReportData(REPORT_TYPES.TRANSPORT_ACCEPTANCE_DEPOSITOR);
  const { data: transitData } = useReportData(REPORT_TYPES.TRANSIT_LOSS_GAIN);

  // R2T Aging from acceptance data
  const r2tData = useMemo(() => {
    if (!acceptanceData) return [];
    return acceptanceData
      .map((row) => {
        const r2tDate = row.r2t_datetime ? parseDate(row.r2t_datetime) : null;
        const hours = r2tDate ? hoursElapsed(r2tDate) : null;
        const level = hours !== null ? getR2TAlertLevel(hours) : 'info';
        return {
          ...row,
          r2tDate,
          hoursElapsed: hours !== null ? hours.toFixed(1) : null,
          quantityMT: quintalToMT(parseNumber(row.quantity_qtl)),
          level,
        };
      })
      .sort((a, b) => (parseFloat(b.hoursElapsed) || 0) - (parseFloat(a.hoursElapsed) || 0));
  }, [acceptanceData]);

  // Zero transport totals
  const zeroTotals = useMemo(() => {
    if (!zeroData) return null;
    const farmers = zeroData.length;
    const totalMT = zeroData.reduce((s, r) => s + (quintalToMT(parseNumber(r.quantity_qtl)) || 0), 0);
    // Society breakdown
    const bySociety = {};
    zeroData.forEach((r) => {
      const soc = r.society_name || 'अज्ञात';
      if (!bySociety[soc]) bySociety[soc] = { society_name: soc, farmers: 0, totalMT: 0 };
      bySociety[soc].farmers++;
      bySociety[soc].totalMT += quintalToMT(parseNumber(r.quantity_qtl)) || 0;
    });
    return { farmers, totalMT, bySociety: Object.values(bySociety) };
  }, [zeroData]);

  // Partial transport totals
  const partialTotals = useMemo(() => {
    if (!partialData) return null;
    const farmers = partialData.length;
    let procuredMT = 0, transportedMT = 0, pendingMT = 0;
    const rows = partialData.map((r) => {
      const proc = quintalToMT(parseNumber(r.procured_qtl)) || 0;
      const trans = quintalToMT(parseNumber(r.transported_qtl)) || 0;
      const pend = quintalToMT(parseNumber(r.pending_qtl)) || 0;
      procuredMT += proc;
      transportedMT += trans;
      pendingMT += pend;
      return { ...r, procuredMT: proc, transportedMT: trans, pendingMT: pend };
    });
    return { farmers, procuredMT, transportedMT, pendingMT, rows };
  }, [partialData]);

  // Transit loss/gain
  const transitRows = useMemo(() => {
    if (!transitData) return [];
    return transitData.map((row) => {
      const dispatched = quintalToMT(parseNumber(row.dispatched_qtl)) || 0;
      const received = quintalToMT(parseNumber(row.received_qtl)) || 0;
      const diff = Math.round((dispatched - received) * 100) / 100;
      const level = getTransitAlertLevel(diff);
      return { ...row, dispatchedMT: dispatched, receivedMT: received, diffMT: diff, level };
    });
  }, [transitData]);

  const transitTotals = useMemo(() => {
    if (!transitRows.length) return null;
    const totalShortage = transitRows.filter((r) => r.diffMT > 0).reduce((s, r) => s + r.diffMT, 0);
    const totalExcess = transitRows.filter((r) => r.diffMT < 0).reduce((s, r) => s + Math.abs(r.diffMT), 0);
    const net = totalShortage - totalExcess;
    return { totalShortage, totalExcess, net };
  }, [transitRows]);

  // Transport bar chart data
  const transportChartData = useMemo(() => {
    if (!partialTotals?.rows) return [];
    const bySociety = {};
    partialTotals.rows.forEach((r) => {
      const soc = r.society_name || 'अज्ञात';
      if (!bySociety[soc]) bySociety[soc] = { name: soc, transported: 0, pending: 0 };
      bySociety[soc].transported += r.transportedMT;
      bySociety[soc].pending += r.pendingMT;
    });
    return Object.values(bySociety).slice(0, 15);
  }, [partialTotals]);

  const pieData = partialTotals
    ? [
        { name: 'परिवहन हो गया', value: partialTotals.transportedMT },
        { name: 'परिवहन बाकी', value: partialTotals.pendingMT },
      ]
    : [];

  const hasAnyData = zeroData || partialData || acceptanceData || transitData;

  if (!hasAnyData) {
    return (
      <EmptyState
        titleHindi="परिवहन डेटा उपलब्ध नहीं"
        titleEnglish="No Transport Data"
        messageHindi="परिवहन रिपोर्ट अपलोड करें (c, d, f, g)"
        onUpload={() => onNavigate('upload')}
      />
    );
  }

  return (
    <div className="module-page fade-in" id="module-transport">
      {/* R2T Aging Table */}
      {r2tData.length > 0 && (
        <div className="section-card">
          <div className="section-title">R2T एजिंग — परिवहन हेतु तैयार / R2T Aging Table</div>
          <div className="mb-2 text-xs text-gray-500">
            🔴 {'>'} 72 घंटे OVERDUE | 🟠 48–72 घंटे WARNING | 🟢 {'<'} 48 घंटे OK
          </div>
          <DataTable
            columns={[
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'farmer_name', header: 'Farmer', headerHindi: 'किसान' },
              { key: 'quantityMT', header: 'Qty (MT)', headerHindi: 'मात्रा', align: 'right', render: (v) => formatMT(v) },
              { key: 'r2t_datetime', header: 'R2T Date-Time', headerHindi: 'R2T दिनांक', render: (v) => formatDateTime(v) },
              {
                key: 'hoursElapsed',
                header: 'Hours Elapsed',
                headerHindi: 'बीते घंटे',
                align: 'right',
                render: (v, row) => (
                  <div className="flex items-center gap-2 justify-end">
                    <span className="font-bold">{v !== null ? `${v} घंटे` : '—'}</span>
                    <StatusBadge level={row.level} size="xs" />
                  </div>
                ),
              },
            ]}
            data={r2tData}
            searchKeys={['society_name', 'farmer_name']}
            rowClass={(row) => getRowClass(row.level)}
          />
        </div>
      )}

      {/* Zero Transport */}
      {zeroTotals && (
        <div className="section-card">
          <div className="section-title">परिवहन नहीं — 7 दिन से अधिक / Zero Transport {'>'}7 Days</div>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <KPICard titleHindi="किसान संख्या" titleEnglish="Farmers Affected" value={formatCount(zeroTotals.farmers)} alert="warning" />
            <KPICard titleHindi="अटकी मात्रा" titleEnglish="Quantity Stuck" value={formatMT(zeroTotals.totalMT)} alert="warning" />
          </div>
          <DataTable
            columns={[
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'farmers', header: 'Farmers', headerHindi: 'किसान', align: 'right' },
              { key: 'totalMT', header: 'Qty (MT)', headerHindi: 'मात्रा', align: 'right', render: (v) => formatMT(v) },
            ]}
            data={zeroTotals.bySociety}
            searchKeys={['society_name']}
          />
        </div>
      )}

      {/* Partial Transport */}
      {partialTotals && (
        <div className="section-card">
          <div className="section-title">आंशिक परिवहन — 7 दिन से अधिक / Partial Transport {'>'}7 Days</div>
          <div className="grid grid-cols-3 gap-4 mb-4">
            <KPICard titleHindi="किसान संख्या" titleEnglish="Farmers" value={formatCount(partialTotals.farmers)} />
            <KPICard titleHindi="परिवहन शेष" titleEnglish="Pending (MT)" value={formatMT(partialTotals.pendingMT)} alert="warning" />
            <KPICard titleHindi="परिवहन हुआ" titleEnglish="Transported" value={formatMT(partialTotals.transportedMT)} />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-4">
            <div className="xl:col-span-2">
              <div className="text-xs font-semibold text-gray-500 mb-2">समिति-वार परिवहन स्थिति</div>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={transportChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                  <YAxis tick={{ fontSize: 9 }} unit=" MT" />
                  <Tooltip formatter={(v) => [`${v?.toFixed(2)} MT`]} />
                  <Legend />
                  <Bar dataKey="transported" name="परिवहन हुआ" fill="#1e3a5f" stackId="a" radius={[0, 0, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="pending" name="शेष" fill="#f29010" stackId="a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div>
              <div className="text-xs font-semibold text-gray-500 mb-2">जिला स्तर</div>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" isAnimationActive={false} label={({ name, percent }) => `${(percent * 100).toFixed(0)}%`}>
                    {pieData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i]} />)}
                  </Pie>
                  <Tooltip formatter={(v) => [`${v?.toFixed(2)} MT`]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <DataTable
            columns={[
              { key: 'farmer_name', header: 'Farmer', headerHindi: 'किसान' },
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'procuredMT', header: 'Procured', headerHindi: 'खरीदी', align: 'right', render: (v) => formatMT(v) },
              { key: 'transportedMT', header: 'Transported', headerHindi: 'परिवहन', align: 'right', render: (v) => formatMT(v) },
              { key: 'pendingMT', header: 'Pending', headerHindi: 'शेष', align: 'right', render: (v) => <span className="text-orange-600 font-semibold">{formatMT(v)}</span> },
            ]}
            data={partialTotals.rows}
            searchKeys={['farmer_name', 'society_name']}
          />
        </div>
      )}

      {/* Transit Loss/Gain */}
      {transitRows.length > 0 && (
        <div className="section-card">
          <div className="section-title">परिवहन हानि/लाभ / Transit Loss/Gain</div>
          <div className="mb-2 text-xs text-gray-500">
            🔴 कोई भी कमी = कटौती अलर्ट | 🟡 अधिक प्राप्ति = तौल विसंगति | ✅ शून्य अंतर = ठीक
          </div>

          <DataTable
            columns={[
              { key: 'tc_number', header: 'TC No.', headerHindi: 'TC नंबर' },
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'dispatchedMT', header: 'Dispatched (MT)', headerHindi: 'प्रेषित', align: 'right', render: (v) => formatMT(v) },
              { key: 'receivedMT', header: 'Received (MT)', headerHindi: 'प्राप्त', align: 'right', render: (v) => formatMT(v) },
              {
                key: 'diffMT',
                header: 'Difference (MT)',
                headerHindi: 'अंतर',
                align: 'right',
                render: (v, row) => {
                  if (v === 0) return <span className="text-green-600">✅ 0.00 MT</span>;
                  if (v > 0) return (
                    <div className="flex items-center gap-1 justify-end">
                      <span className="text-red-600 font-bold">🔴 <TooltipShortage value={v} /></span>
                      <span className="text-xs text-red-500">कमी</span>
                    </div>
                  );
                  return (
                    <div className="flex items-center gap-1 justify-end">
                      <span className="text-yellow-600 font-bold">🟡 {formatMT(Math.abs(v))}</span>
                      <span className="text-xs text-yellow-500">अधिक</span>
                    </div>
                  );
                },
              },
              {
                key: 'level', header: 'Status', headerHindi: 'स्थिति',
                sortable: false,
                render: (v, row) => {
                  if (row.diffMT === 0) return <span className="text-xs text-green-600">✅ ठीक</span>;
                  if (row.diffMT > 0) return <StatusBadge level="critical" label="DEDUCTION" size="xs" />;
                  return <StatusBadge level="anomaly" label="GAIN ANOMALY" size="xs" />;
                },
              },
            ]}
            data={transitRows}
            searchKeys={['tc_number', 'society_name']}
            rowClass={(row) => getRowClass(row.level)}
            totalsRow={transitTotals ? {
              society_name: 'जिला कुल',
              dispatchedMT: '',
              diffMT: (
                <span className={transitTotals.net > 0 ? 'text-red-600 font-bold' : 'text-green-600 font-bold'}>
                  {transitTotals.net > 0 ? `🔴 ${formatMT(transitTotals.net)} कमी` :
                   transitTotals.net < 0 ? `🟡 ${formatMT(Math.abs(transitTotals.net))} अधिक` : '✅ शून्य'}
                </span>
              ),
            } : undefined}
          />

          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-family-devanagari">
            ⚠️ शून्य सहिष्णुता नीति: कोई भी कमी (1 kg भी) कटौती योग्य है। परिवहनकर्ता/समिति की जिम्मेदारी यथास्थिति लागू।
          </div>
        </div>
      )}
    </div>
  );
}
