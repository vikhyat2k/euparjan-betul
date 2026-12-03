import React, { useMemo } from 'react';
import { FileCheck, AlertTriangle } from 'lucide-react';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { StatusBadge, getRowClass } from '../../components/ui/StatusBadge.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY, getAcceptanceAlertLevel } from '../../constants/policyRules.js';
import { hoursElapsed, formatDate, parseDate } from '../../utils/dateUtils.js';
import { quintalToMT, formatMT, parseNumber, formatCount, formatPercent } from '../../utils/unitUtils.js';

export function AcceptanceTracker({ onNavigate }) {
  const { data: acceptanceData } = useReportData(REPORT_TYPES.TRANSPORT_ACCEPTANCE_DEPOSITOR);
  const { data: acceptanceOverdueData } = useReportData(REPORT_TYPES.ACCEPTANCE_OVERDUE);
  const { data: rejectedData } = useReportData(REPORT_TYPES.REJECTED_QUANTITY);

  // Process main acceptance data — challan-wise status
  const challanData = useMemo(() => {
    if (!acceptanceData) return [];
    return acceptanceData.map((row) => {
      const transportDate = row.transport_date ? parseDate(row.transport_date) : null;
      const acceptanceDate = row.acceptance_date ? parseDate(row.acceptance_date) : null;
      const acceptanceIssued = row.acceptance_note_issued === 'Y' || row.acceptance_note_issued === 'हाँ' || row.acceptance_note_issued === '1' || !!acceptanceDate;
      const hoursFromTransport = transportDate && !acceptanceIssued ? hoursElapsed(transportDate) : null;
      const level = !acceptanceIssued && hoursFromTransport ? getAcceptanceAlertLevel(hoursFromTransport) : 'ok';
      return {
        ...row,
        transportDate,
        acceptanceIssued,
        hoursFromTransport: hoursFromTransport !== null ? hoursFromTransport.toFixed(1) : null,
        quantityMT: quintalToMT(parseNumber(row.quantity_qtl)),
        level,
      };
    });
  }, [acceptanceData]);

  // KPI counts
  const kpis = useMemo(() => {
    const total = challanData.length;
    const issued = challanData.filter((r) => r.acceptanceIssued).length;
    const pending = total - issued;
    const overdue = challanData.filter((r) => r.level === 'critical').length;
    const totalPendingMT = challanData.filter((r) => !r.acceptanceIssued).reduce((s, r) => s + (r.quantityMT || 0), 0);
    return { total, issued, pending, overdue, totalPendingMT };
  }, [challanData]);

  // Overdue challans (from separate report or derived)
  const overdueRows = useMemo(() => {
    if (acceptanceOverdueData && acceptanceOverdueData.length > 0) {
      return acceptanceOverdueData.map((row) => ({
        ...row,
        quantityMT: quintalToMT(parseNumber(row.quantity_qtl)),
        daysPending: parseNumber(row.days_pending),
      }));
    }
    // Fall back to derived from main data
    return challanData
      .filter((r) => r.level === 'critical')
      .map((r) => ({ ...r, daysPending: r.hoursFromTransport ? (r.hoursFromTransport / 24).toFixed(1) : null }));
  }, [acceptanceOverdueData, challanData]);

  // Rejection analysis
  const rejectionData = useMemo(() => {
    if (!rejectedData || rejectedData.length === 0) return [];
    return rejectedData.map((row) => {
      const rejectedMT = quintalToMT(parseNumber(row.rejected_qtl)) || 0;
      const transportedMT = quintalToMT(parseNumber(row.transported_qtl)) || 0;
      const rejectionPct = transportedMT > 0 ? (rejectedMT / transportedMT) * 100 : null;
      return {
        ...row,
        rejectedMT,
        transportedMT,
        rejectionPct,
        isAnomaly: rejectionPct !== null && rejectionPct > POLICY.REJECTION_ANOMALY_PERCENT,
      };
    });
  }, [rejectedData]);

  const hasAnyData = acceptanceData || acceptanceOverdueData || rejectedData;

  if (!hasAnyData) {
    return (
      <EmptyState
        titleHindi="स्वीकृति डेटा उपलब्ध नहीं"
        titleEnglish="No Acceptance Data"
        messageHindi="स्वीकृति रिपोर्ट अपलोड करें (g, h, i)"
        onUpload={() => onNavigate('upload')}
      />
    );
  }

  return (
    <div className="module-page fade-in" id="module-acceptance">
      {/* KPI row */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KPICard titleHindi="कुल चालान" titleEnglish="Total Challans" value={formatCount(kpis.total)} icon={FileCheck} />
        <KPICard titleHindi="स्वीकृति जारी" titleEnglish="Issued" value={formatCount(kpis.issued)} alert="ok" icon={FileCheck} />
        <KPICard titleHindi="लंबित (सभी)" titleEnglish="Pending" value={formatCount(kpis.pending)} icon={AlertTriangle} />
        <KPICard
          titleHindi="अतिदेय >48 घंटे"
          titleEnglish="Overdue >48 hrs"
          value={formatCount(kpis.overdue)}
          icon={AlertTriangle}
          alert={kpis.overdue > 0 ? 'critical' : 'ok'}
          subValue={kpis.overdue > 0 ? `${formatMT(kpis.totalPendingMT)} MT लंबित` : ''}
        />
      </div>

      {/* Overdue alert table */}
      {overdueRows.length > 0 && (
        <div className="section-card border-red-100">
          <div className="section-title text-red-600">
            🔴 अतिदेय स्वीकृति पत्रक ({overdueRows.length}) — 48 घंटे से अधिक
          </div>
          <DataTable
            columns={[
              { key: 'tc_number', header: 'TC No.', headerHindi: 'TC नंबर' },
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'godown_name', header: 'Godown', headerHindi: 'गोदाम' },
              { key: 'quantityMT', header: 'Qty (MT)', headerHindi: 'मात्रा', align: 'right', render: (v) => formatMT(v) },
              { key: 'transport_date', header: 'Transport Date', headerHindi: 'परिवहन दिनांक', render: (v) => formatDate(v) },
              {
                key: 'daysPending', header: 'Days Overdue', headerHindi: 'अतिदेय दिन', align: 'right',
                render: (v) => <span className="text-red-600 font-bold">{v ? `${v} दिन` : '—'}</span>,
              },
            ]}
            data={overdueRows.sort((a, b) => (parseFloat(b.daysPending) || 0) - (parseFloat(a.daysPending) || 0))}
            searchKeys={['tc_number', 'society_name', 'godown_name']}
            rowClass={() => 'row-critical'}
          />
        </div>
      )}

      {/* Full challan status */}
      {challanData.length > 0 && (
        <div className="section-card">
          <div className="section-title">चालान-वार स्वीकृति स्थिति / Challan-wise Status</div>
          <DataTable
            columns={[
              { key: 'tc_number', header: 'TC No.', headerHindi: 'TC नंबर' },
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'godown_name', header: 'Godown', headerHindi: 'गोदाम' },
              { key: 'quantityMT', header: 'Qty (MT)', headerHindi: 'मात्रा', align: 'right', render: (v) => formatMT(v) },
              { key: 'transport_date', header: 'Transport Date', headerHindi: 'परिवहन दिनांक', render: (v) => formatDate(v) },
              {
                key: 'acceptanceIssued', header: 'Issued', headerHindi: 'स्वीकृति', sortable: false,
                render: (v) => v
                  ? <span className="text-green-600 font-semibold">✅ हाँ</span>
                  : <span className="text-red-600 font-semibold">❌ नहीं</span>,
              },
              {
                key: 'hoursFromTransport', header: 'Hours Elapsed', headerHindi: 'बीते घंटे', align: 'right',
                render: (v, row) => !row.acceptanceIssued && v
                  ? <span className={`font-bold ${row.level === 'critical' ? 'text-red-600' : 'text-gray-700'}`}>{v} घंटे</span>
                  : '—',
              },
              {
                key: 'level', header: 'Status', headerHindi: 'स्थिति', sortable: false,
                render: (v, row) => row.acceptanceIssued
                  ? <StatusBadge level="ok" label="ISSUED" size="xs" />
                  : <StatusBadge level={v} size="xs" />,
              },
            ]}
            data={challanData}
            searchKeys={['tc_number', 'society_name', 'godown_name']}
            rowClass={(row) => row.acceptanceIssued ? '' : getRowClass(row.level)}
          />
        </div>
      )}

      {/* Rejection Analysis */}
      {rejectionData.length > 0 && (
        <div className="section-card">
          <div className="section-title">अस्वीकृति विश्लेषण / Rejection Analysis</div>
          <div className="text-xs text-gray-500 mb-3">
            🔴 2% से अधिक अस्वीकृति = repeat-offender समिति
          </div>
          <DataTable
            columns={[
              { key: 'society_name', header: 'Society', headerHindi: 'समिति' },
              { key: 'rejectedMT', header: 'Rejected (MT)', headerHindi: 'अस्वीकृत', align: 'right', render: (v) => formatMT(v) },
              { key: 'transportedMT', header: 'Transported (MT)', headerHindi: 'परिवहन', align: 'right', render: (v) => formatMT(v) },
              {
                key: 'rejectionPct', header: '% Rejected', headerHindi: 'अस्वीकृति %', align: 'right',
                render: (v, row) => (
                  <div className="flex items-center gap-2 justify-end">
                    <span className={row.isAnomaly ? 'text-red-600 font-bold' : ''}>{formatPercent(v)}</span>
                    {row.isAnomaly && <StatusBadge level="critical" label=">2% FLAG" size="xs" />}
                  </div>
                ),
              },
              { key: 'rejection_reason', header: 'Reason', headerHindi: 'कारण', render: (v) => v || '—' },
            ]}
            data={rejectionData}
            searchKeys={['society_name']}
            rowClass={(row) => row.isAnomaly ? 'row-critical' : ''}
          />
        </div>
      )}

      {/* Policy note */}
      <div className="section-card bg-gray-50">
        <div className="text-xs text-gray-600">
          <div className="font-semibold mb-2 font-family-devanagari">स्वीकृति पत्रक नीति (KMS 2026-27 SOP, खंड 12.11)</div>
          <ul className="list-disc list-inside space-y-1">
            <li>परिवहन आदेश के 48 कैलेंडर घंटों के भीतर स्वीकृति पत्रक जारी होना चाहिए</li>
            <li>शनिवार-रविवार सहित सभी 7 दिन गिने जाते हैं</li>
            <li>WHR: स्वीकृति पत्रक + त्रुटिमुक्त डिपोजिटर फॉर्म के बाद अगले 48 घंटों में</li>
            <li>2% से अधिक अस्वीकृति: गुणवत्ता जांच आवश्यक</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
