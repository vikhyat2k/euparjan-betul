import React, { useRef, useState } from 'react';
import { Upload, Check, Clock, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';
import Papa from 'papaparse';
import { timeAgo, hoursElapsed } from '../../utils/dateUtils.js';
import { parseExcelSmart } from '../../utils/excelParser.js';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function UploadCard({ schema, uploadedAt, rowCount, onUpload }) {
  const [hintsOpen, setHintsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState(null);
  const fileRef = useRef(null);

  const hours = uploadedAt ? hoursElapsed(new Date(uploadedAt)) : null;
  const freshnessClass =
    hours === null
      ? 'text-gray-400'
      : hours > 48
      ? 'text-red-500 font-semibold'
      : hours > 24
      ? 'text-orange-500 font-semibold'
      : 'text-green-600';

  const hasData = !!uploadedAt && rowCount > 0;

  const parseFile = async (file) => {
    setParsing(true);
    setParseError(null);
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      if (ext === 'json') {
        const text = await file.text();
        const json = JSON.parse(text);
        // Standardize: If it's a single object, wrap in array
        const data = Array.isArray(json) ? json : [json];
        onUpload(data, [], file.name);
        setParsing(false);
      } else if (ext === 'csv') {
        Papa.parse(file, {
          header: true,
          skipEmptyLines: true,
          complete: (result) => {
            const headers = (result.meta.fields || []).filter(
              (h) => h && !h.startsWith('__EMPTY')
            );
            onUpload(result.data, headers, file.name);
            setParsing(false);
          },
          error: (err) => {
            setParseError(err.message || 'CSV parse failed');
            setParsing(false);
          },
        });
      } else {
        // Excel — smart header-row detection
        const buf = await file.arrayBuffer();
        const { data, headers } = parseExcelSmart(buf);
        if (headers.length === 0) {
          setParseError(
            'कोई कॉलम हेडर नहीं मिला। फ़ाइल फॉर्मेट जांचें। (No column headers found — check file format.)'
          );
          setParsing(false);
          return;
        }
        onUpload(data, headers, file.name);
        setParsing(false);
      }
    } catch (err) {
      console.error('Parse error:', err);
      setParseError(err.message || 'Failed to parse file');
      setParsing(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setParseError('फ़ाइल बहुत बड़ी है (10MB से अधिक)। / File too large (over 10MB).');
        return;
      }
      parseFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        setParseError('फ़ाइल बहुत बड़ी है (10MB से अधिक)। / File too large (over 10MB).');
        return;
      }
      parseFile(file);
    }
  };

  return (
    <div
      className={`bg-white rounded-xl border transition-all ${
        dragging ? 'border-navy-500 shadow-lg' : 'border-gray-200 shadow-sm'
      }`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <div className="p-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
              hasData ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
            }`}>
              {schema.cardLabel.toUpperCase()}
            </div>
            <div>
              <div className="font-semibold text-sm text-gray-900 font-family-devanagari">
                {schema.nameHindi}
              </div>
              <div className="text-xs text-gray-500">{schema.nameEnglish}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {hasData ? (
              <Check className="w-5 h-5 text-green-500" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-gray-300" />
            )}
          </div>
        </div>

        {/* Status */}
        <div className={`mt-3 text-xs flex items-center gap-1 ${freshnessClass}`}>
          <Clock className="w-3 h-3 flex-shrink-0" />
          {uploadedAt ? (
            <span>
              अपलोड: {timeAgo(uploadedAt)} • {rowCount} पंक्तियाँ
            </span>
          ) : (
            <span className="text-gray-400">अपलोड नहीं हुआ</span>
          )}
        </div>

        {/* Parse error */}
        {parseError && (
          <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Actions */}
        <div className="mt-3 flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv,.json"
            className="hidden"
            onChange={handleFileChange}
            id={`upload-${schema.id}`}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={parsing}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-navy-900 text-white text-xs rounded-lg hover:bg-navy-800 transition-colors disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            {parsing ? 'पार्स हो रहा है...' : hasData ? 'पुनः अपलोड करें' : 'अपलोड करें'}
          </button>
          <button
            onClick={() => setHintsOpen((h) => !h)}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 transition-colors"
          >
            {hintsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            अपेक्षित कॉलम
          </button>
        </div>

        {/* Expected columns hint */}
        {hintsOpen && (
          <div className="mt-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
            <div className="text-xs font-semibold text-gray-600 mb-2">
              अपेक्षित कॉलम (Expected Columns):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(schema.expectedColumns || []).map((col) => (
                <span
                  key={col.field}
                  className="text-xs bg-white border border-gray-200 text-gray-700 px-2 py-0.5 rounded-full"
                  title={col.labelEnglish}
                >
                  <span className="font-family-devanagari">{col.labelHindi}</span>
                </span>
              ))}
            </div>
            <div className="mt-2 text-xs text-gray-400">
              {schema.descriptionEnglish}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
