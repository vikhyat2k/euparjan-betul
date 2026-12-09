import React, { useState, useEffect, useCallback } from 'react';
import { UploadCard } from '../../components/upload/UploadCard.jsx';
import { ColumnMapper } from '../../components/upload/ColumnMapper.jsx';
import { ingestReportData, getReportData } from '../../utils/dataIngestion.js';
import { REPORT_SCHEMAS, REPORT_TYPES } from '../../constants/reportSchemas.js';
import { ChevronDown, ChevronUp, Database } from 'lucide-react';

function applyMapping(rawData, mapping) {
  const cleanStr = (val) => {
    if (val === null || val === undefined) return null;
    return String(val).replace(/[$,₹]/g, '').trim();
  };

  const mappedArray = rawData.map((row) => {
    const mapped = { _raw: {} };
    Object.keys(row).forEach(k => mapped._raw[k] = cleanStr(row[k]));
    Object.entries(mapping).forEach(([appField, rawCol]) => {
      mapped[appField] = rawCol ? cleanStr(row[rawCol]) : null;
    });
    return mapped;
  });

  return mappedArray.filter((mappedRow) => {
    const centerFields = ['society_name', 'center_name', 'society_code'];
    for (const key of centerFields) {
      if (!mappedRow[key]) continue;
      const val = String(mappedRow[key]).trim().toLowerCase();
      if (['योग', 'total', 'grand total', 'कुल योग', 'महायोग'].some(k => val.includes(k))) return false;
    }
    return true;
  });
}

export function ProcurementUploader({ onRefresh }) {
  const [isOpen, setIsOpen] = useState(false);
  const [reportMeta, setReportMeta] = useState({});
  const [mapperState, setMapperState] = useState(null);
  const [replaceConfirm, setReplaceConfirm] = useState(null);

  const loadMeta = useCallback(async () => {
    const meta = {};
    const relevantSchemas = REPORT_SCHEMAS.filter(s => 
      [REPORT_TYPES.PROCUREMENT_TO_DATE, REPORT_TYPES.DAILY_PROCUREMENT_YOY, REPORT_TYPES.CENTER_TYPE_STATUS].includes(s.id)
    );
    for (const schema of relevantSchemas) {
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
      const relevantSchemas = REPORT_SCHEMAS.filter(s =>
        [REPORT_TYPES.PROCUREMENT_TO_DATE, REPORT_TYPES.DAILY_PROCUREMENT_YOY, REPORT_TYPES.CENTER_TYPE_STATUS].includes(s.id)
      );
      for (const schema of relevantSchemas) {
        const record = await getReportData(schema.id);
        if (record) {
          meta[schema.id] = { uploadedAt: record.uploadedAt, rowCount: record.rowCount };
        }
      }
      if (active) setReportMeta(meta);
    })();
    return () => { active = false; };
  }, []);

  const handleFileUploaded = (schema, rawData, headers, filename) => {
    if (reportMeta[schema.id]) {
      setReplaceConfirm({ schema, rawData, headers, filename });
    } else {
      setMapperState({ schema, rawData, headers, filename });
    }
  };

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
    if (onRefresh) onRefresh();
  };

  return (
    <div className="section-card border-navy-100 bg-navy-50/10 mb-6">
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between py-1"
      >
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-navy-700" />
          <span className="font-bold text-navy-900 font-family-devanagari text-sm">डेटा प्रबंधन / Data Management</span>
        </div>
        {isOpen ? <ChevronUp className="w-4 h-4 text-navy-400" /> : <ChevronDown className="w-4 h-4 text-navy-400" />}
      </button>

      {isOpen && (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 animate-in slide-in-from-top-2 duration-200">
          {REPORT_SCHEMAS.filter(s => 
            [REPORT_TYPES.PROCUREMENT_TO_DATE, REPORT_TYPES.DAILY_PROCUREMENT_YOY, REPORT_TYPES.CENTER_TYPE_STATUS].includes(s.id)
          ).map(schema => (
            <UploadCard
              key={schema.id}
              schema={schema}
              uploadedAt={reportMeta[schema.id]?.uploadedAt || null}
              rowCount={reportMeta[schema.id]?.rowCount || 0}
              onUpload={(rawData, headers, filename) => handleFileUploaded(schema, rawData, headers, filename)}
            />
          ))}
        </div>
      )}

      {/* Confirmation Modals */}
      {replaceConfirm && (
        <div className="fixed inset-0 bg-black/50 z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6">
            <h3 className="font-bold text-navy-900 font-family-devanagari text-base mb-2">डेटा बदलें? / Replace Data?</h3>
            <p className="text-sm text-gray-600">Existing data for {replaceConfirm.schema.nameEnglish} will be replaced.</p>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setReplaceConfirm(null)} className="flex-1 py-2 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">रद्द करें</button>
              <button onClick={() => { setMapperState(replaceConfirm); setReplaceConfirm(null); }} className="flex-1 py-2 text-sm bg-navy-900 text-white rounded-lg hover:bg-navy-800 transition-colors">हाँ, बदलें</button>
            </div>
          </div>
        </div>
      )}

      {mapperState && (
        <div className="z-[200] fixed inset-0 flex items-center justify-center">
          <ColumnMapper
            schema={mapperState.schema}
            detectedHeaders={mapperState.headers}
            previewRows={mapperState.rawData.slice(0, 5)}
            filename={mapperState.filename}
            onConfirm={handleMapperConfirm}
            onCancel={() => setMapperState(null)}
          />
        </div>
      )}
    </div>
  );
}
