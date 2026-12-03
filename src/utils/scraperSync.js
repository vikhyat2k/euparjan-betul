import { ingestReportData, getReportData, clearReportData } from './dataIngestion.js';
import { REPORT_TYPES } from '../constants/reportSchemas.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const SYNC_TS_KEY = 'euparjan_scraper_timestamps';

const SYNC_TARGETS = [
  { id: REPORT_TYPES.PROCUREMENT_TO_DATE, file: 'procurement_live.json' },
  { id: REPORT_TYPES.SLOT_WHEAT, file: 'procurement_live.json' },
  { id: REPORT_TYPES.SLOT_REPORT, file: 'slot_raw.json' },
  { id: REPORT_TYPES.SLOT_PND, file: 'pnd_live.json' },
  { id: REPORT_TYPES.BEG_ANALYSIS, file: 'beg_analysis_raw.json' },
];

function normalizeProcurementRows(raw) {
  if (!Array.isArray(raw)) return [raw];
  const parseNum = (v) => parseFloat(String(v || '0').replace(/,/g, '')) || 0;
  return raw.map((row) => {
    if (!Array.isArray(row)) return row;
    return {
      center_code: String(row[0] || '').trim(),
      society_name: String(row[1] || '').trim(),
      total_quantity_qtl: parseNum(row[2]),
      packed_qtl: parseNum(row[3]),
      today_quantity_qtl: parseNum(row[6] || row[8]),
      yesterday_quantity_qtl: 0,
      total_farmers: parseInt(String(row[7] || '0').replace(/,/g, ''), 10) || 0,
    };
  });
}

function loadSavedTimestamps() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_TS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveTimestamps(map) {
  try {
    localStorage.setItem(SYNC_TS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export async function fetchScraperStatus() {
  try {
    const res = await fetch(`${BASE_PREFIX}/api/scraper-status`);
    if (!res.ok) return { files: [], registrySummary: null };
    return await res.json();
  } catch {
    return { files: [], registrySummary: null };
  }
}

/**
 * Automatically syncs latest JSON outputs from scraper/output/ into IndexedDB.
 * - Replaces older IndexedDB data whenever a scraper file has a newer updatedAt timestamp.
 * - Deletes older auto-synced IndexedDB entries if the source file was removed from scraper/output/.
 */
export async function syncScraperOutputs({ force = false } = {}) {
  const synced = [];
  const cleared = [];
  const missing = [];

  const status = await fetchScraperStatus();
  const fileMap = new Map((status.files || []).map((f) => [f.name, f]));
  const prevTs = loadSavedTimestamps();
  const nextTs = { ...prevTs };

  for (const target of SYNC_TARGETS) {
    const fileInfo = fileMap.get(target.file);

    if (!fileInfo) {
      missing.push(target.file);
      // If an older auto-synced record exists in IndexedDB for a removed file, clear it
      try {
        const existing = await getReportData(target.id);
        if (existing && String(existing.filename || '').includes('(auto-sync)')) {
          await clearReportData(target.id);
          delete nextTs[target.file];
          cleared.push(target.file);
        }
      } catch {
        // Ignore IndexedDB read/clear errors
      }
      continue;
    }

    const isNewer = force || prevTs[target.file] !== fileInfo.updatedAt;
    let needsShapeUpgrade = false;
    if (!isNewer && target.id === REPORT_TYPES.PROCUREMENT_TO_DATE) {
      try {
        const existing = await getReportData(target.id);
        if (existing?.data?.[0] && Array.isArray(existing.data[0])) {
          needsShapeUpgrade = true;
        }
      } catch {
        // Ignore
      }
    }
    if (!isNewer && !needsShapeUpgrade) {
      continue;
    }

    try {
      const res = await fetch(`${BASE_PREFIX}/scraper/output/${target.file}?t=${Date.now()}`);
      if (!res.ok) {
        missing.push(target.file);
        continue;
      }
      const data = await res.json();
      if (data && (!Array.isArray(data) || data.length > 0)) {
        const payload =
          target.id === REPORT_TYPES.PROCUREMENT_TO_DATE
            ? normalizeProcurementRows(data)
            : Array.isArray(data)
              ? data
              : [data];
        await ingestReportData(target.id, payload, {
          uploadedAt: fileInfo.updatedAt || new Date().toISOString(),
          filename: `${target.file} (auto-sync)`,
        });
        if (target.id === REPORT_TYPES.SLOT_WHEAT) {
          try { localStorage.setItem('slot_wheat_unit', 'Qtl'); } catch { /* ignore */ }
        }
        nextTs[target.file] = fileInfo.updatedAt;
        synced.push(target.file);
      } else {
        missing.push(target.file);
      }
    } catch {
      missing.push(target.file);
    }
  }

  saveTimestamps(nextTs);
  return { synced, cleared, missing };
}
