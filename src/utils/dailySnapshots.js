import { parseNumber } from './unitUtils.js';
import { toLocalDateYmd } from './savedMessages.js';

const SNAPSHOT_STORAGE_KEY = 'euparjan_daily_snapshots';
const MAX_SNAPSHOT_DAYS = 60;

export function getOffsetYmd(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toLocalDateYmd(d);
}

export function ymdToDmy(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function loadDailySnapshots() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDailySnapshot(ymd, centers, source = 'live') {
  if (!ymd || !Array.isArray(centers) || centers.length === 0) return loadDailySnapshots();
  const all = loadDailySnapshots();
  all[ymd] = {
    ymd,
    updatedAt: new Date().toISOString(),
    source,
    centers: centers.map((c) => ({
      pcId: String(c.pcId || '').trim(),
      name: String(c.name || c.pcId || '').trim(),
      readyQtl: Number(c.readyQtl || 0),
      transportedQtl: Number(c.transportedQtl || 0),
      pendingQtl: Number(c.pendingQtl || 0),
    })).filter((c) => /^5\d{7}$/.test(c.pcId)),
  };
  // Keep latest MAX_SNAPSHOT_DAYS sorted by ymd
  const keys = Object.keys(all).sort().slice(-MAX_SNAPSHOT_DAYS);
  const trimmed = {};
  keys.forEach((k) => { trimmed[k] = all[k]; });
  try {
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return trimmed;
}

/**
 * Extracts Today & Yesterday ("कल तक") per-center transport metrics from kms_reports.json -> daily_purchase.
 */
export function buildDailyPurchaseSnapshots(kmsReports) {
  const rows = kmsReports?.reports?.daily_purchase?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { todayCenters: [], yesterdayCenters: [] };
  }

  const todayCenters = [];
  const yesterdayCenters = [];
  const seen = new Set();

  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 16) continue;
    const centerStr = String(r[1] || '').trim();
    const pcMatch = centerStr.match(/(5\d{7})/);
    if (!pcMatch) continue;
    const pcId = pcMatch[1];
    if (seen.has(pcId)) continue;
    seen.add(pcId);

    const name = centerStr.replace(/\(\d{8}\)/g, '').trim() || pcId;
    const todayProcQtl = parseNumber(r[4]) || 0;
    const r2tQtl = parseNumber(r[9]) || 0;
    const yestTransQtl = parseNumber(r[11]) || 0;
    const totalTransQtl = parseNumber(r[13]) || 0;
    const pendQtl = parseNumber(r[15]) || 0;

    // Live cumulative ready = transported + pending (or R2T)
    const todayReadyQtl = Math.max(r2tQtl, totalTransQtl + pendQtl);
    const todayPendQtl = Math.max(0, todayReadyQtl - totalTransQtl);
    todayCenters.push({
      pcId,
      name,
      readyQtl: todayReadyQtl,
      transportedQtl: totalTransQtl,
      pendingQtl: todayPendQtl,
    });

    const yestReadyQtl = Math.max(yestTransQtl, r2tQtl - todayProcQtl);
    const yestPendQtl = Math.max(0, yestReadyQtl - yestTransQtl);
    yesterdayCenters.push({
      pcId,
      name,
      readyQtl: yestReadyQtl,
      transportedQtl: yestTransQtl,
      pendingQtl: yestPendQtl,
    });
  }

  return { todayCenters, yesterdayCenters };
}

export function formatSnapshotMessage(centers, ymd, unit = 'Qtl') {
  const dateDmy = ymdToDmy(ymd) || ymd;
  const mult = unit === 'MT' ? 0.1 : 1;
  const unitLabel = unit === 'MT' ? 'MT' : 'Qtl';

  let text = `*📊 जिला बैतूल: दैनिक परिवहन एवं उठाव स्थिति 📊*\n`;
  text += `*दिनांक:* ${dateDmy} | *इकाई:* ${unitLabel}\n\n`;
  centers.forEach((c) => {
    const rVal = (Number(c.readyQtl || 0) * mult).toFixed(2);
    const tVal = (Number(c.transportedQtl || 0) * mult).toFixed(2);
    const pVal = (Number(c.pendingQtl || 0) * mult).toFixed(2);
    text += `🔹 *${c.name}* [${c.pcId}]\n`;
    text += `   🟢 Ready: ${rVal} ${unitLabel} | 🚛 परिवहन: ${tVal} ${unitLabel} | ⚠️ शेष: ${pVal} ${unitLabel}\n\n`;
  });
  return text.trim();
}

/**
 * Resolves comparison message text for a selected YYYY-MM-DD calendar date.
 * Priority: 1) Stored Daily Snapshot -> 2) Live Daily Purchase (Today / Yesterday) -> 3) Saved History.
 */
export function resolveComparisonDataForDate(ymd, { kmsReports, savedMessages = [], transportRows = [], unit = 'Qtl' } = {}) {
  if (!ymd) return { text: '', source: 'empty', found: false };

  const todayYmd = getOffsetYmd(0);
  const yestYmd = getOffsetYmd(-1);
  const { todayCenters, yesterdayCenters } = buildDailyPurchaseSnapshots(kmsReports);

  // 1. Live Daily Purchase for Today / Yesterday (freshest source for current & previous day)
  if (ymd === todayYmd) {
    if (todayCenters.length > 0) {
      return { text: formatSnapshotMessage(todayCenters, ymd, unit), source: 'Live Portal (आज)', found: true };
    }
    if (transportRows.length > 0) {
      const fromTrans = transportRows.map((r) => ({
        pcId: r.code,
        name: r.name,
        readyQtl: unit === 'MT' ? (r.readyVal || 0) * 10 : (r.readyVal || 0),
        transportedQtl: unit === 'MT' ? (r.transportedVal || 0) * 10 : (r.transportedVal || 0),
        pendingQtl: unit === 'MT' ? (r.pendingVal || 0) * 10 : (r.pendingVal || 0),
      }));
      return { text: formatSnapshotMessage(fromTrans, ymd, unit), source: 'Live Transport', found: true };
    }
  }
  if (ymd === yestYmd && yesterdayCenters.length > 0) {
    return { text: formatSnapshotMessage(yesterdayCenters, ymd, unit), source: 'Portal (कल तक)', found: true };
  }

  // 2. Stored Daily Snapshots in localStorage
  const snapshots = loadDailySnapshots();
  if (snapshots[ymd]?.centers?.length > 0) {
    return { text: formatSnapshotMessage(snapshots[ymd].centers, ymd, unit), source: 'Daily Snapshot', found: true };
  }

  // 3. Saved History (इतिहास / Saved) matching YYYY-MM-DD with 8-digit center codes
  const matchingSaved = (savedMessages || []).filter(
    (m) => m && toLocalDateYmd(m.date) === ymd && /\b5\d{7}\b/.test(String(m.content || ''))
  );
  if (matchingSaved.length > 0) {
    // Prefer transport or comparison summary over single-center alert
    const best = matchingSaved.find((m) => (m.content.match(/\b5\d{7}\b/g) || []).length > 1) || matchingSaved[0];
    return { text: best.content, source: 'Saved History', found: true };
  }

  return { text: '', source: 'No Data', found: false };
}
