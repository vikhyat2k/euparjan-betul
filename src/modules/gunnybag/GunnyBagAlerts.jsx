import React, { useMemo, useRef, useState } from 'react';
import { Package, AlertTriangle, RefreshCw, MessageCircle, Copy, Check, ExternalLink } from 'lucide-react';
import { KPICard } from '../../components/ui/KPICard.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { StatusBadge, getRowClass } from '../../components/ui/StatusBadge.jsx';
import { useReportData } from '../../hooks/useReportData.js';
import { useGunnySheet } from '../../hooks/useGunnySheet.js';
import { useSettings } from '../../hooks/useSettings.js';
import { useCenterRegistry } from '../../hooks/useCenterRegistry.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { ALERT_LEVEL } from '../../constants/policyRules.js';
import { getSeasonProgress, formatDateTime } from '../../utils/dateUtils.js';
import { parseNumber } from '../../utils/unitUtils.js';
import { exportToPDF } from '../../utils/exportUtils.js';
import {
  computeGunnyAnalytics,
  buildGunnyWhatsAppAlert,
  GUNNY_SHEET_ID,
} from '../../utils/gunnySheet.js';

export function GunnyBagAlerts({ onNavigate }) {
  const exportRef = useRef(null);
  const { settings } = useSettings();
  const { sheetData, loading, error, refresh } = useGunnySheet();
  const { registry: centerRegistry } = useCenterRegistry();
  const { data: liveProcData } = useReportData(REPORT_TYPES.PROCUREMENT_TO_DATE);
  const seasonProgress = getSeasonProgress(settings.seasonStart, settings.seasonEnd);
  const [copiedAlert, setCopiedAlert] = useState(false);

  const procQtlByCenter = useMemo(() => {
    const map = new Map();
    if (Array.isArray(liveProcData)) {
      liveProcData.forEach((row) => {
        if (!row) return;
        const code = Array.isArray(row)
          ? String(row[0] || '').trim()
          : String(row.center_code || row.pc_id || '').trim();
        if (!code) return;
        const qtl = Array.isArray(row)
          ? parseNumber(row[2] || row[18] || 0) || 0
          : parseNumber(row.total_quantity_qtl || row.total_quantity || 0) || 0;
        map.set(code, (map.get(code) || 0) + qtl);
      });
    }
    return map;
  }, [liveProcData]);

  const gunny = useMemo(
    () =>
      computeGunnyAnalytics({
        sheetData,
        procQtlByCenter,
        elapsedDays: seasonProgress?.elapsed || 1,
        centerRegistry,
      }),
    [sheetData, procQtlByCenter, seasonProgress, centerRegistry]
  );

  const alertRows = useMemo(
    () => gunny.rows.filter((r) => r.level === ALERT_LEVEL.CRITICAL || r.level === ALERT_LEVEL.WARNING),
    [gunny.rows]
  );

  const broadcastText = useMemo(
    () =>
      buildGunnyWhatsAppAlert({
        rows: gunny.rows,
        asOfDate: gunny.asOfDate,
        totals: gunny.totals,
      }),
    [gunny]
  );

  const handleCopyBroadcast = async () => {
    try {
      await navigator.clipboard.writeText(broadcastText);
      setCopiedAlert(true);
      setTimeout(() => setCopiedAlert(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleOpenWhatsApp = (text, mobile = null) => {
    const cleanPhone = mobile ? String(mobile).replace(/\D/g, '') : '';
    const phoneParam = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const base = phoneParam ? `https://wa.me/${phoneParam}` : 'https://wa.me/';
    window.open(`${base}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleExportAlerts = async () => {
    if (exportRef.current) {
      await exportToPDF(exportRef.current, 'gunny_alert', 'वारदाना अलर्ट — बैतूल जिला');
    }
  };

  const fmtBales = (b) =>
    Math.round(Number(b) || 0).toLocaleString('en-IN');

  const columns = [
    { key: 'pcId', header: 'Code', headerHindi: 'कोड', sortable: true },
    { key: 'centerName', header: 'Center / Society', headerHindi: 'उपार्जन केंद्र', sortable: true },
    {
      key: 'receivedBales',
      header: 'Provided (Bales)',
      headerHindi: 'प्रदाय (गठान)',
      align: 'right',
      sortable: true,
      render: (v, row) => (
        <div>
          <div className="font-semibold tabular-nums">{fmtBales(v)}</div>
          <div className="text-[10px] text-slate-400 tabular-nums">{row.receivedBags.toLocaleString('en-IN')} नग</div>
        </div>
      ),
    },
    {
      key: 'procuredQtl',
      header: 'Procured (Qtl)',
      headerHindi: 'खरीदी (Qtl)',
      align: 'right',
      sortable: true,
      render: (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }),
    },
    {
      key: 'consumedBales',
      header: 'Consumed (Bales)',
      headerHindi: 'उपयोग (गठान)',
      align: 'right',
      sortable: true,
      render: (v, row) => (
        <div>
          <div className="font-semibold tabular-nums">{fmtBales(v)}</div>
          <div className="text-[10px] text-slate-400 tabular-nums">{row.consumedBags.toLocaleString('en-IN')} नग</div>
        </div>
      ),
    },
    {
      key: 'balanceBales',
      header: 'Balance (Bales)',
      headerHindi: 'शेष (गठान)',
      align: 'right',
      sortable: true,
      render: (v, row) => (
        <div>
          <div className={`font-bold tabular-nums ${v < 0 ? 'text-rose-700' : v === 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {fmtBales(v)} गठान
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">{row.balanceBags.toLocaleString('en-IN')} नग</div>
        </div>
      ),
    },
    {
      key: 'avgDailyBales',
      header: 'Avg/Day',
      headerHindi: 'औसत/दिन',
      align: 'right',
      sortable: true,
      render: (v) => (v > 0 ? `${fmtBales(v)} गठान` : '—'),
    },
    {
      key: 'daysRemaining',
      header: 'Days Left',
      headerHindi: 'शेष दिन',
      align: 'right',
      sortable: true,
      render: (v, row) => (
        <div className="flex items-center gap-2 justify-end">
          <span className="font-bold tabular-nums">{v !== null && v !== undefined ? `${v.toFixed(1)} दिन` : '—'}</span>
          <StatusBadge level={row.level} size="xs" />
        </div>
      ),
    },
    {
      key: 'whatsapp',
      header: 'Alert',
      headerHindi: 'WhatsApp',
      align: 'center',
      render: (_, row) => {
        const msg = buildGunnyWhatsAppAlert({ asOfDate: gunny.asOfDate, singleCenter: row });
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenWhatsApp(msg, row.staff?.manager_mobile);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-semibold transition-colors"
            title={row.staff?.manager_mobile ? `Send WhatsApp to ${row.staff.manager} (${row.staff.manager_mobile})` : 'Open WhatsApp Alert'}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        );
      },
    },
  ];

  if (!loading && gunny.rows.length === 0) {
    return (
      <EmptyState
        titleHindi="वारदाना डेटा उपलब्ध नहीं"
        titleEnglish={error ? 'Google Sheet Fetch Error' : 'No Gunny Bag Data'}
        messageHindi={error || 'Google Sheet से लाइव बारदाना डेटा लोड नहीं हो सका।'}
        messageEnglish="Ensure the Bardana Google Sheet is shared as 'Anyone with the link (Viewer)' and retry."
        onUpload={() => refresh({ force: true })}
      />
    );
  }

  return (
    <div className="space-y-5 fade-in" ref={exportRef}>
      {/* Live Sheet Sync Header */}
      <div className="section-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 font-family-devanagari">
            वारदाना / बारदाना लाइव स्टॉक (Google Sheet Sync)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Sheet Date: <span className="font-semibold text-slate-700">{gunny.asOfDate || '—'}</span>
            {gunny.fetchedAt && ` • Last Synced: ${formatDateTime(new Date(gunny.fetchedAt))}`}
            {' • 1 गठान (Bale) = 500 नग • Consumed = Qty Procured × 2.5 bags/Qtl'}
          </p>
          {error && (
            <p className="text-xs text-amber-700 mt-1 font-medium">
              Note: {error} (showing cached data)
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`https://docs.google.com/spreadsheets/d/${GUNNY_SHEET_ID}/edit#gid=0`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-outline text-xs inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Sheet
          </a>
          <button
            type="button"
            onClick={() => refresh({ force: true })}
            disabled={loading}
            className="btn-primary text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Syncing...' : 'Refresh Sheet'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('dashboard')}
            className="btn-outline text-xs"
          >
            Dashboard
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          accent="blue"
          titleHindi="उपार्जन समितियों को प्रदाय बारदाना गठान"
          titleEnglish="Total Provided Bales to Societies"
          value={`${fmtBales(gunny.totals.receivedBales)}`}
          unit="गठान"
          icon={Package}
          subValue={`${gunny.totals.receivedBags.toLocaleString('en-IN')} नग (${gunny.rows.length} centers)`}
        />
        <KPICard
          accent="indigo"
          titleHindi="उपयोग बारदाना (खरीदी अनुसार)"
          titleEnglish="Consumed Bales (Procured × 2.5)"
          value={`${fmtBales(gunny.totals.consumedBales)}`}
          unit="गठान"
          icon={Package}
          subValue={`${gunny.totals.consumedBags.toLocaleString('en-IN')} नग (${gunny.totals.receivedBales > 0 ? ((gunny.totals.consumedBales / gunny.totals.receivedBales) * 100).toFixed(1) : '0.0'}% used)`}
          subLabel={`~${fmtBales(gunny.totals.avgDailyBales)} गठान/दिन avg • ${gunny.totals.procuredQtl.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Qtl`}
        />
        <KPICard
          accent="emerald"
          titleHindi="कुल शेष बारदाना (गठान)"
          titleEnglish="Net Balance Bales"
          value={`${fmtBales(gunny.totals.balanceBales)}`}
          unit="गठान"
          icon={Package}
          trend={gunny.totals.daysRemaining !== null && gunny.totals.daysRemaining >= 4 ? 'up' : 'neutral'}
          trendValue={gunny.totals.daysRemaining !== null ? `${gunny.totals.daysRemaining.toFixed(1)} days stock` : undefined}
          subValue={`${gunny.totals.balanceBags.toLocaleString('en-IN')} नग (${gunny.totals.receivedBales > 0 ? ((gunny.totals.balanceBales / gunny.totals.receivedBales) * 100).toFixed(1) : '0.0'}% left) • OK: ${gunny.totals.okCount}`}
        />
        <KPICard
          accent="amber"
          titleHindi="कमी / अलर्ट केंद्र (< 4 दिन)"
          titleEnglish="Critical & Warning Centers"
          value={gunny.totals.criticalCount + gunny.totals.warningCount}
          icon={AlertTriangle}
          alert={gunny.totals.criticalCount > 0 ? 'critical' : gunny.totals.warningCount > 0 ? 'warning' : null}
          subValue={`Critical (<2d): ${gunny.totals.criticalCount} • Warning (2-4d): ${gunny.totals.warningCount}`}
        />
      </div>

      {/* WhatsApp Alert Action Card */}
      <div className="section-card border-l-4 border-l-emerald-500">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 font-family-devanagari">
              📢 बारदाना कमी WhatsApp अलर्ट ({alertRows.length} केंद्र चिन्हित)
            </h3>
            <p className="text-xs text-slate-500">
              {alertRows.length > 0
                ? 'तत्काल बारदाना आपूर्ति हेतु सभी कम स्टॉक वाले केंद्रों की सूची WhatsApp पर भेजें'
                : 'सभी केंद्रों में पर्याप्त बारदाना उपलब्ध है — फिर भी सारांश संदेश भेजा जा सकता है'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyBroadcast}
              className="btn-outline text-xs inline-flex items-center gap-1.5"
            >
              {copiedAlert ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedAlert ? 'Copied!' : 'Copy Alert'}
            </button>
            <button
              type="button"
              onClick={() => handleOpenWhatsApp(broadcastText)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              1-Click WhatsApp Alert
            </button>
            <button
              type="button"
              onClick={handleExportAlerts}
              className="btn-outline text-xs"
            >
              Export PDF
            </button>
          </div>
        </div>
      </div>

      {/* All Centers Table */}
      <div className="section-card">
        <DataTable
          columns={columns}
          data={gunny.rows}
          searchable={true}
          exportable={true}
          exportFileName="gunny_bag_status"
          rowClassName={(row) => getRowClass(row.level)}
        />
      </div>
    </div>
  );
}
