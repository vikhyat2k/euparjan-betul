import React, { useMemo, useRef } from 'react';
import { Package, AlertTriangle } from 'lucide-react';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { StatusBadge, getRowClass } from '../../components/ui/StatusBadge.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useSettings } from '../../hooks/useSettings.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { POLICY, getGunnyAlertLevel, ALERT_LEVEL } from '../../constants/policyRules.js';
import { getSeasonProgress, formatDateTime } from '../../utils/dateUtils.js';
import { parseNumber, formatCount } from '../../utils/unitUtils.js';
import { exportToPDF } from '../../utils/exportUtils.js';

export function GunnyBagAlerts({ onNavigate }) {
  const exportRef = useRef(null);
  const { settings } = useSettings();
  const { data: gunnyData, uploadedAt } = useReportData(REPORT_TYPES.GUNNY_BAG_STATUS);
  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);

  const processedData = useMemo(() => {
    if (!gunnyData || gunnyData.length === 0) return [];
    return gunnyData.map((row) => {
      const balance = parseNumber(row.balance_bags) || 0;
      const consumed = parseNumber(row.consumed_bags) || 0;
      const todayConsump = parseNumber(row.today_consumption);
      const elapsed = seasonProgress?.elapsed || 1;
      const avgDaily = todayConsump !== null && todayConsump > 0
        ? todayConsump
        : consumed > 0 ? consumed / elapsed : null;
      const daysRemaining = avgDaily && avgDaily > 0 ? balance / avgDaily : null;
      const level = getGunnyAlertLevel(daysRemaining);
      return {
        ...row,
        balance,
        consumed,
        todayConsump: todayConsump || 0,
        avgDaily: avgDaily ? avgDaily.toFixed(1) : null,
        daysRemaining: daysRemaining !== null ? daysRemaining.toFixed(1) : null,
        level,
      };
    }).sort((a, b) => {
      // Sort by level severity, then by daysRemaining ascending
      const ord = { critical: 0, warning: 1, ok: 2, info: 3 };
      if (ord[a.level] !== ord[b.level]) return ord[a.level] - ord[b.level];
      return (parseFloat(a.daysRemaining) || 99) - (parseFloat(b.daysRemaining) || 99);
    });
  }, [gunnyData, seasonProgress]);

  const counts = useMemo(() => {
    const c = { critical: 0, warning: 0, ok: 0 };
    processedData.forEach((r) => {
      if (c[r.level] !== undefined) c[r.level]++;
      else c.ok++;
    });
    return c;
  }, [processedData]);

  const alertRows = useMemo(
    () => processedData.filter((r) => r.level === ALERT_LEVEL.CRITICAL || r.level === ALERT_LEVEL.WARNING),
    [processedData]
  );

  const handleExportAlerts = async () => {
    if (exportRef.current) {
      await exportToPDF(exportRef.current, 'gunny_alert', 'वारदाना अलर्ट — बैतूल जिला');
    }
  };

  const columns = [
    { key: 'society_name', header: 'Society', headerHindi: 'समिति नाम', sortable: true },
    { key: 'center_code', header: 'Code', headerHindi: 'कोड' },
    { key: 'balance', header: 'Balance Bags', headerHindi: 'शेष बोरे', align: 'right', render: (v) => formatCount(v) },
    { key: 'todayConsump', header: "Today's Use", headerHindi: 'आज उपयोग', align: 'right', render: (v) => formatCount(v) },
    { key: 'avgDaily', header: 'Avg/Day', headerHindi: 'औसत/दिन', align: 'right', render: (v) => v ? `${v} बोरे` : '—' },
    {
      key: 'daysRemaining',
      header: 'Days Left',
      headerHindi: 'शेष दिन',
      align: 'right',
      render: (v, row) => (
        <div className="flex items-center gap-2 justify-end">
          <span className="font-bold">{v !== null && v !== undefined ? `${v} दिन` : '—'}</span>
          <StatusBadge level={row.level} size="xs" />
        </div>
      ),
    },
  ];

  if (!gunnyData) {
    return (
      <EmptyState
        titleHindi="वारदाना डेटा उपलब्ध नहीं"
        titleEnglish="No Gunny Bag Data"
        messageHindi="'वारदाना स्थिति' रिपोर्ट अपलोड करें"
        messageEnglish="Upload 'Gunny Bag Status by Center' report"
        onUpload={() => onNavigate('upload')}
      />
    );
  }

  return (
    <div className="module-page fade-in" id="module-gunnybag">
      {/* KPI row */}
      <div className="grid grid-cols-3 gap-4">
        <KPICard
          titleHindi="CRITICAL — 2 दिन से कम"
          titleEnglish="Critical (<2 days)"
          value={counts.critical}
          icon={AlertTriangle}
          alert={counts.critical > 0 ? 'critical' : 'ok'}
        />
        <KPICard
          titleHindi="WARNING — 2-4 दिन"
          titleEnglish="Warning (2–4 days)"
          value={counts.warning}
          icon={Package}
          alert={counts.warning > 0 ? 'warning' : 'ok'}
        />
        <KPICard
          titleHindi="OK — 4 दिन से अधिक"
          titleEnglish="OK (>4 days)"
          value={counts.ok}
          icon={Package}
          alert="ok"
        />
      </div>

      {/* Last updated */}
      {uploadedAt && (
        <div className="text-xs text-gray-400 font-family-devanagari">
          अंतिम अपडेट: {formatDateTime(uploadedAt)}
        </div>
      )}

      {/* Alert export section */}
      {alertRows.length > 0 && (
        <div className="section-card border-red-100" ref={exportRef}>
          <div className="flex items-center justify-between mb-4">
            <div className="section-title text-red-600 mb-0">
              🚨 अलर्ट समितियाँ ({alertRows.length}) / Alert Societies
            </div>
            <button
              onClick={handleExportAlerts}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white text-xs rounded-lg hover:bg-red-700 transition-colors"
            >
              PDF Export (Critical + Warning)
            </button>
          </div>

          <div className="bg-white rounded-xl border border-red-100 overflow-hidden shadow-sm">
            <DataTable
              columns={columns}
              data={alertRows}
              searchKeys={['society_name', 'center_code']}
              searchPlaceholder="अलर्ट समिति खोजें..."
              rowClass={(row) => getRowClass(row.level)}
            />
          </div>
        </div>
      )}

      {/* Full table */}
      <div className="section-card">
        <div className="section-title">सभी केंद्रों की वारदाना स्थिति / All Centers Gunny Status</div>
        <DataTable
          columns={columns}
          data={processedData}
          searchKeys={['society_name', 'center_code']}
          searchPlaceholder="समिति खोजें..."
          rowClass={(row) => getRowClass(row.level)}
        />
      </div>

      {/* Policy note */}
      <div className="section-card bg-gray-50 border border-gray-200">
        <div className="text-xs text-gray-600">
          <div className="font-semibold mb-2 font-family-devanagari">वारदाना नीति (KMS 2026-27 SOP)</div>
          <ul className="list-disc list-inside space-y-1">
            <li>🔴 CRITICAL: शेष स्टॉक &lt; 2 दिन — तत्काल पुनः आपूर्ति आवश्यक</li>
            <li>🟠 WARNING: शेष स्टॉक 2-4 दिन — सप्ताहांत रिप्लेनिशमेंट प्राथमिकता से करें</li>
            <li>नवीन जूट बोरे अनिवार्य (50 kg + 580g बोरा भार)</li>
            <li>पुनः आपूर्ति: प्रत्येक शनिवार — अगले 7 दिनों की आवश्यकता</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
