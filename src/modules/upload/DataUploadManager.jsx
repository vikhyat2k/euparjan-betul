import React, { useState, useEffect, useCallback } from 'react';
import { Settings, Trash2, Save, Info } from 'lucide-react';
import { REPORT_SCHEMAS } from '../../constants/reportSchemas.js';
import { UploadCard } from '../../components/upload/UploadCard.jsx';
import { ColumnMapper } from '../../components/upload/ColumnMapper.jsx';
import { ingestReportData, getReportData, clearAllData } from '../../utils/dataIngestion.js';
import { useSettings } from '../../hooks/useSettings.js';
import { REPORT_TYPES } from '../../constants/reportSchemas.js';
import { RefreshCw, Zap, Database } from 'lucide-react';

/**
 * Apply column mapping to raw data rows.
 * Returns an array of objects using app field names as keys.
 */
function applyMapping(rawData, mapping) {
  const cleanStr = (val) => {
    if (val === null || val === undefined) return null;
    return String(val).replace(/[$,₹]/g, '').trim();
  };

  const mappedArray = rawData.map((row) => {
    const mapped = { _raw: {} };
    // Clean all raw fields too
    Object.keys(row).forEach(k => mapped._raw[k] = cleanStr(row[k]));
    
    Object.entries(mapping).forEach(([appField, rawCol]) => {
      mapped[appField] = rawCol ? cleanStr(row[rawCol]) : null;
    });
    return mapped;
  });

  // Filter out portal 'Total' / 'योग' footer rows to prevent double-counting
  // We only check for these keywords in columns that are likely to be headers (Society/Center Name)
  return mappedArray.filter((mappedRow) => {
    // Look for fields that might contain the society/center name
    const centerFields = ['society_name', 'center_name', 'society_code'];
    
    for (const key of centerFields) {
      if (!mappedRow[key]) continue;
      const val = String(mappedRow[key]).trim().toLowerCase();
      if (
        val === 'योग' ||
        val === 'total' ||
        val === 'grand total' ||
        val === 'कुल योग' ||
        val === 'महायोग' ||
        val.includes('grand total') ||
        val.includes('कुल योग')
      ) {
        return false; // Skip this row
      }
    }
    return true;
  });
}

export function DataUploadManager() {
  const { settings, setSettings } = useSettings();
  const [reportMeta, setReportMeta] = useState({}); // { reportType: { uploadedAt, rowCount } }
  const [mapperState, setMapperState] = useState(null); // { schema, rawData, headers, filename }
  const [replaceConfirm, setReplaceConfirm] = useState(null); // { schema, rawData, headers, filename }
  const [clearConfirm, setClearConfirm] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [settingsDraft, setSettingsDraft] = useState({
    districtName: settings.districtName,
    seasonStart: settings.seasonStart,
    seasonEnd: settings.seasonEnd,
    districtTargetMT: settings.districtTargetMT,
  });
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Load all report metadata
  const loadMeta = useCallback(async () => {
    const meta = {};
    for (const schema of REPORT_SCHEMAS) {
      const record = await getReportData(schema.id);
      if (record) {
        meta[schema.id] = { uploadedAt: record.uploadedAt, rowCount: record.rowCount };
      }
    }
    setReportMeta(meta);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const meta = {};
      for (const schema of REPORT_SCHEMAS) {
        const record = await getReportData(schema.id);
        if (record) {
          meta[schema.id] = { uploadedAt: record.uploadedAt, rowCount: record.rowCount };
        }
      }
      if (active) setReportMeta(meta);
    })();
    return () => { active = false; };
  }, []);

  // Called when user picks a file in UploadCard
  const handleFileUploaded = async (schema, rawData, headers, filename) => {
    // If it's JSON or explicitly marked as JSON format, bypass mapper
    if (schema.format === 'json' || filename.toLowerCase().endsWith('.json')) {
      await ingestReportData(schema.id, rawData, {
        uploadedAt: new Date().toISOString(),
        filename,
      });
      await loadMeta();
      return;
    }

    const existing = reportMeta[schema.id];
    if (existing) {
      // Ask to replace
      setReplaceConfirm({ schema, rawData, headers, filename });
    } else {
      // Open mapper directly
      setMapperState({ schema, rawData, headers, filename });
    }
  };

  // User confirmed replacement
  const handleReplaceConfirm = () => {
    const { schema, rawData, headers, filename } = replaceConfirm;
    setReplaceConfirm(null);
    setMapperState({ schema, rawData, headers, filename });
  };

  // User confirmed column mapping
  const handleMapperConfirm = async (mapping) => {
    const { schema, rawData, filename } = mapperState;
    const mappedData = applyMapping(rawData, mapping);
    await ingestReportData(schema.id, mappedData, {
      uploadedAt: new Date().toISOString(),
      filename,
      columnMapping: mapping,
    });
    setMapperState(null);
    await loadMeta();
  };

  const handleSaveSettings = () => {
    setSettings(settingsDraft);
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2000);
  };

  const handleClearAll = async () => {
    await clearAllData();
    setReportMeta({});
    setClearConfirm(false);
  };

  const handleMasterSync = async () => {
    setSyncing(true);
    const syncFiles = [
      { id: REPORT_TYPES.SLOT_REPORT, path: '/scraper/output/slot_raw.json' },
      { id: REPORT_TYPES.SLOT_PND, path: '/scraper/output/pnd_live.json' },
      { id: REPORT_TYPES.PROCUREMENT_TO_DATE, path: '/scraper/output/procurement_live.json' },
      { id: REPORT_TYPES.BEG_ANALYSIS, path: '/scraper/output/beg_analysis_report.json' },
    ];

    let successCount = 0;
    for (const file of syncFiles) {
      try {
        const res = await fetch(file.path);
        if (res.ok) {
          const data = await res.json();
          const normalized = Array.isArray(data) ? data : [data];
          await ingestReportData(file.id, normalized, {
            uploadedAt: new Date().toISOString(),
            filename: file.path.split('/').pop() + ' (auto-sync)',
          });
          successCount++;
        }
      } catch (err) {
        console.error(`Sync failed for ${file.id}:`, err);
      }
    }
    
    await loadMeta();
    setSyncing(false);
    if (successCount > 0) {
      alert(`सफलता: ${successCount} फाइलें सिंक की गईं। (${successCount} files synced successfully.)`);
    } else {
      alert('कोई फाइल नहीं मिली। कृपया सुनिश्चित करें कि स्क्रैपर आउटपुट मौजूद है। (No files found. Ensure scraper output exists.)');
    }
  };

  return (
    <div className="module-page fade-in" id="module-upload">
      {/* Replace confirmation dialog */}
      {replaceConfirm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6">
            <h3 className="font-bold text-navy-900 font-family-devanagari text-base mb-2">
              डेटा बदलें?
            </h3>
            <p className="text-sm text-gray-600">
              <strong>{replaceConfirm.schema.nameHindi}</strong> के लिए पहले से डेटा मौजूद है।
              क्या आप इसे बदलना चाहते हैं?
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Existing data for {replaceConfirm.schema.nameEnglish} will be replaced.
            </p>
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => setReplaceConfirm(null)}
                className="flex-1 py-2 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
              >
                रद्द करें
              </button>
              <button
                onClick={handleReplaceConfirm}
                className="flex-1 py-2 text-sm bg-navy-900 text-white rounded-lg hover:bg-navy-800 transition-colors"
              >
                हाँ, बदलें
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Column mapper modal */}
      {mapperState && (
        <ColumnMapper
          schema={mapperState.schema}
          detectedHeaders={mapperState.headers}
          previewRows={mapperState.rawData.slice(0, 5)}
          filename={mapperState.filename}
          onConfirm={handleMapperConfirm}
          onCancel={() => setMapperState(null)}
        />
      )}

      {/* Clear all confirmation */}
      {clearConfirm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6">
            <h3 className="font-bold text-red-700 text-base mb-2">⚠️ सभी डेटा हटाएं?</h3>
            <p className="text-sm text-gray-600">
              सभी अपलोड किए गए रिपोर्ट का डेटा स्थायी रूप से हटाया जाएगा।
            </p>
            <p className="text-xs text-gray-400 mt-1">
              All uploaded report data will be permanently deleted. Season settings will be preserved.
            </p>
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => setClearConfirm(false)}
                className="flex-1 py-2 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
              >
                रद्द करें
              </button>
              <button
                onClick={handleClearAll}
                className="flex-1 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
              >
                हाँ, सभी हटाएं
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload cards grid */}
      <div className="section-card">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-navy-700" />
            <span className="section-title mb-0">रिपोर्ट अपलोड / Report Upload</span>
          </div>
          <button
            onClick={handleMasterSync}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 bg-wheat-500 text-white text-xs font-bold rounded-xl hover:bg-wheat-600 transition-all shadow-md active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'सिंक हो रहा है...' : 'स्क्रैपर से सिंक करें (Auto-Sync from Scraper)'}
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {REPORT_SCHEMAS.filter((s) => !s.internalOnly).map((schema) => (
            <UploadCard
              key={schema.id}
              schema={schema}
              uploadedAt={reportMeta[schema.id]?.uploadedAt || null}
              rowCount={reportMeta[schema.id]?.rowCount || 0}
              onUpload={(rawData, headers, filename) =>
                handleFileUploaded(schema, rawData, headers, filename)
              }
            />
          ))}
        </div>
      </div>

      {/* Season Settings */}
      <div className="section-card" id="season-settings">
        <div className="flex items-center gap-2 mb-4">
          <Settings className="w-4 h-4 text-navy-700" />
          <span className="section-title mb-0">सीजन सेटिंग्स / Season Settings</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1 font-family-devanagari">
              जिला नाम / District
            </label>
            <input
              type="text"
              value={settingsDraft.districtName}
              onChange={(e) =>
                setSettingsDraft((d) => ({ ...d, districtName: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1 font-family-devanagari">
              सीजन प्रारंभ / Season Start
            </label>
            <input
              type="date"
              value={settingsDraft.seasonStart}
              onChange={(e) =>
                setSettingsDraft((d) => ({ ...d, seasonStart: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1 font-family-devanagari">
              सीजन समाप्ति / Season End
            </label>
            <input
              type="date"
              value={settingsDraft.seasonEnd}
              onChange={(e) =>
                setSettingsDraft((d) => ({ ...d, seasonEnd: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-300"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1 font-family-devanagari">
              जिला लक्ष्य (MT) / District Target
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="MT में दर्ज करें"
              value={settingsDraft.districtTargetMT}
              onChange={(e) =>
                setSettingsDraft((d) => ({ ...d, districtTargetMT: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-300"
            />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={handleSaveSettings}
            className="flex items-center gap-2 px-4 py-2 bg-navy-900 text-white text-sm rounded-lg hover:bg-navy-800 transition-colors"
          >
            <Save className="w-4 h-4" />
            {settingsSaved ? '✓ सहेजा गया!' : 'सहेजें / Save'}
          </button>
          <div className="flex items-center gap-1 text-xs text-gray-400">
            <Info className="w-3 h-3" />
            Settings are saved in browser localStorage and persist across sessions.
          </div>
        </div>
      </div>

      {/* Danger zone */}
      <div className="section-card border-red-100">
        <div className="text-xs font-semibold text-red-600 uppercase tracking-wide mb-3">
          खतरा क्षेत्र / Danger Zone
        </div>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-gray-700 font-family-devanagari">
              सभी डेटा हटाएं
            </div>
            <div className="text-xs text-gray-400">
              Clear all uploaded report data from browser storage. Season settings will be preserved.
            </div>
          </div>
          <button
            onClick={() => setClearConfirm(true)}
            className="flex items-center gap-2 px-4 py-2 border border-red-200 text-red-600 text-sm rounded-lg hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            सभी हटाएं
          </button>
        </div>
      </div>
    </div>
  );
}
