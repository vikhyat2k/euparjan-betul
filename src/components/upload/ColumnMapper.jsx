import React, { useState, useMemo } from 'react';
import { Check, X, ArrowRight, Sparkles, AlertTriangle } from 'lucide-react';

/**
 * Smart Column Mapper
 * Auto-detects the best matching Excel column for each expected app field
 * by scoring keyword overlap between detected headers and field labels (Hindi + English).
 * User can review and override any pre-selected match.
 *
 * Props:
 * - schema: report schema object
 * - detectedHeaders: string[] — column names from the uploaded file
 * - previewRows: Array<Object> — first 5 rows for preview
 * - filename: string
 * - onConfirm: (mapping: { [appField]: rawColumn | null }) => void
 * - onCancel: () => void
 */

// ---------------------------------------------------------------------------
// Smart matching engine
// ---------------------------------------------------------------------------

/**
 * Tokenise a string into lowercase, non-empty word fragments.
 * Works for both Devanagari and Latin characters.
 */
function tokenise(str) {
  return String(str)
    .toLowerCase()
    .replace(/[()\/\-_.,।]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Score how well a detected header matches an expected field.
 * Higher = better match.
 */
function scoreMatch(header, col) {
  const headerTokens = tokenise(header);
  const candidateTokens = [
    ...tokenise(col.labelHindi),
    ...tokenise(col.labelEnglish),
    // Also include the field key words (e.g. "society_name" → "society", "name")
    ...tokenise(col.field.replace(/_/g, ' ')),
  ];

  let score = 0;

  for (const ht of headerTokens) {
    for (const ct of candidateTokens) {
      if (ht === ct) {
        score += 10; // exact token match
      } else if (ht.length > 2 && ct.includes(ht)) {
        score += 4; // header token is substring of candidate token
      } else if (ct.length > 2 && ht.includes(ct)) {
        score += 4; // candidate token is substring of header token
      }
    }
  }

  // Bonus: if the entire labelHindi or labelEnglish is contained in the header
  const headerLower = header.toLowerCase();
  if (headerLower.includes(col.labelEnglish.toLowerCase())) score += 20;

  return score;
}

/**
 * Given the schema's expected columns and detected headers,
 * return the best-guess mapping { field → header | '' }.
 * Each header is used at most once (greedy, highest-score first).
 */
function buildSmartMapping(expectedCols, detectedHeaders) {
  // Build score matrix
  const scores = expectedCols.map((col) =>
    detectedHeaders.map((h) => ({ header: h, score: scoreMatch(h, col) }))
  );

  const mapping = {};
  const usedHeaders = new Set();

  // Greedy assignment: pick best score per field, mark header as used
  // Sort fields by their best available score desc so high-confidence fields get first pick
  const fieldOrder = expectedCols
    .map((col, i) => ({
      col,
      best: Math.max(...scores[i].map((s) => s.score)),
      idx: i,
    }))
    .sort((a, b) => b.best - a.best);

  for (const { col, idx } of fieldOrder) {
    const sorted = [...scores[idx]].sort((a, b) => b.score - a.score);
    const pick = sorted.find((s) => s.score > 0 && !usedHeaders.has(s.header));
    if (pick) {
      mapping[col.field] = pick.header;
      usedHeaders.add(pick.header);
    } else {
      mapping[col.field] = '';
    }
  }

  return mapping;
}

/**
 * Return the match confidence label for a given score.
 */
function confidenceLabel(header, col) {
  if (!header) return null;
  const s = scoreMatch(header, col);
  if (s >= 20) return { label: 'Strong match', color: 'text-green-600 bg-green-50 border-green-200' };
  if (s >= 8)  return { label: 'Likely match', color: 'text-blue-600 bg-blue-50 border-blue-200' };
  if (s >= 1)  return { label: 'Weak match',   color: 'text-orange-500 bg-orange-50 border-orange-200' };
  return null;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ColumnMapper({
  schema,
  detectedHeaders,
  previewRows,
  filename,
  onConfirm,
  onCancel,
}) {
  const initialMapping = useMemo(
    () => buildSmartMapping(schema.expectedColumns || [], detectedHeaders),
    [schema, detectedHeaders]
  );

  const [mapping, setMapping] = useState(initialMapping);

  const handleChange = (field, value) => {
    setMapping((m) => ({ ...m, [field]: value }));
  };

  const handleConfirm = () => onConfirm(mapping);

  const mappedCount = (schema.expectedColumns || []).filter((c) => mapping[c.field]).length;
  const totalCount = (schema.expectedColumns || []).length;
  const allMapped = mappedCount === totalCount;

  // Stats for header
  const strongCount = (schema.expectedColumns || []).filter((col) => {
    const h = mapping[col.field];
    return h && scoreMatch(h, col) >= 20;
  }).length;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col">

        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex items-start justify-between p-5 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-navy-900 font-family-devanagari flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-wheat-500" />
              स्मार्ट कॉलम मैपिंग — {schema.nameHindi}
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Smart Column Mapping •{' '}
              <span className="font-medium text-gray-700">{filename}</span>
            </p>
            <div className="flex items-center gap-3 mt-1.5 text-xs">
              <span className="text-gray-400">
                {detectedHeaders.length} columns detected in file
              </span>
              <span className="px-2 py-0.5 rounded-full bg-green-50 border border-green-200 text-green-700 font-semibold">
                ✓ {strongCount} auto-matched
              </span>
              <span className="text-gray-400">
                Review and adjust below
              </span>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center transition-colors flex-shrink-0"
          >
            <X className="w-4 h-4 text-gray-500" />
          </button>
        </div>

        {/* ── Mapping table ───────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-500 border-b pb-2">
                <th className="text-left py-2 w-[38%]">
                  <span className="font-family-devanagari">अपेक्षित फील्ड</span>
                  <span className="ml-1 text-gray-400 font-normal">(Expected)</span>
                </th>
                <th className="w-6" />
                <th className="text-left py-2">
                  फ़ाइल का कॉलम
                  <span className="ml-1 text-gray-400 font-normal">(File Column)</span>
                </th>
                <th className="text-left py-2 w-28">मिलान / Match</th>
              </tr>
            </thead>
            <tbody>
              {(schema.expectedColumns || []).map((col) => {
                const selectedHeader = mapping[col.field] || '';
                const conf = confidenceLabel(selectedHeader, col);
                const isUnmapped = !selectedHeader;

                return (
                  <tr key={col.field} className="border-b border-gray-50 hover:bg-gray-50/50">
                    {/* Expected field */}
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-gray-800 font-family-devanagari text-xs leading-tight">
                        {col.labelHindi}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5">{col.labelEnglish}</div>
                    </td>

                    {/* Arrow */}
                    <td className="py-3 px-1">
                      <ArrowRight className="w-4 h-4 text-gray-300" />
                    </td>

                    {/* Dropdown */}
                    <td className="py-3 pr-3">
                      <select
                        value={selectedHeader}
                        onChange={(e) => handleChange(col.field, e.target.value)}
                        className={`w-full text-sm border rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-navy-300 focus:border-navy-400 transition-colors ${
                          isUnmapped
                            ? 'border-gray-200 text-gray-400'
                            : conf?.color?.includes('green')
                            ? 'border-green-300 text-gray-800'
                            : conf?.color?.includes('blue')
                            ? 'border-blue-300 text-gray-800'
                            : conf?.color?.includes('orange')
                            ? 'border-orange-300 text-gray-800'
                            : 'border-gray-200 text-gray-800'
                        }`}
                      >
                        <option value="">— मैप नहीं करें (Skip) —</option>
                        {detectedHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Confidence badge */}
                    <td className="py-3">
                      {conf ? (
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full border font-medium ${conf.color}`}
                        >
                          {conf.label}
                        </span>
                      ) : isUnmapped ? (
                        <span className="text-xs text-gray-300 italic">Skipped</span>
                      ) : (
                        <span className="text-xs text-gray-400">Manual</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* File preview */}
          {previewRows && previewRows.length > 0 && (
            <div className="mt-5">
              <div className="text-xs font-semibold text-gray-500 mb-2 uppercase tracking-wide">
                फ़ाइल पूर्वावलोकन — पहली 5 पंक्तियाँ (File Preview)
              </div>
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="text-xs w-max min-w-full">
                  <thead className="bg-gray-50">
                    <tr>
                      {detectedHeaders.slice(0, 10).map((h) => (
                        <th
                          key={h}
                          className="px-3 py-2 text-left font-semibold text-gray-600 whitespace-nowrap border-b"
                        >
                          {h}
                        </th>
                      ))}
                      {detectedHeaders.length > 10 && (
                        <th className="px-3 py-2 text-gray-400">
                          +{detectedHeaders.length - 10} more…
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.slice(0, 5).map((row, i) => (
                      <tr key={i} className="border-b border-gray-100">
                        {detectedHeaders.slice(0, 10).map((h) => (
                          <td
                            key={h}
                            className="px-3 py-1.5 text-gray-700 whitespace-nowrap max-w-xs truncate"
                          >
                            {String(row[h] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* ── Footer ─────────────────────────────────────────────── */}
        <div className="flex items-center justify-between p-5 border-t border-gray-100 bg-gray-50 rounded-b-2xl">
          <div className="flex items-center gap-2 text-xs text-gray-500">
            {!allMapped && (
              <AlertTriangle className="w-3.5 h-3.5 text-orange-400 flex-shrink-0" />
            )}
            <span>
              <strong>{mappedCount}</strong> / {totalCount} fields mapped
              {!allMapped && (
                <span className="ml-1 text-orange-500">
                  — unmapped fields will be empty
                </span>
              )}
            </span>
          </div>
          <div className="flex gap-3">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-100 transition-colors"
            >
              रद्द करें
            </button>
            <button
              onClick={handleConfirm}
              className="flex items-center gap-2 px-5 py-2 bg-navy-900 text-white text-sm rounded-lg hover:bg-navy-800 transition-colors font-semibold"
            >
              <Check className="w-4 h-4" />
              पुष्टि करें — Import Data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
