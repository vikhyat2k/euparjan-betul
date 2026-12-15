const fs = require('fs');
const path = require('path');

function getIstDateYmd(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return y && m && day ? `${y}-${m}-${day}` : '';
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Archives today's procurement_live + kms_reports + scraper_metadata under
 * outputDir/history/YYYY-MM-DD.json and updates outputDir/history/index.json.
 */
function archiveDailySnapshot({ outputDir, nowDate = new Date() } = {}) {
  if (!outputDir) throw new Error('outputDir is required');
  const ymd = getIstDateYmd(nowDate);
  if (!ymd) throw new Error('Invalid date for snapshot archive');

  const procurementLive = readJsonIfExists(path.join(outputDir, 'procurement_live.json'));
  const kmsReports = readJsonIfExists(path.join(outputDir, 'kms_reports.json'));
  const scraperMetadata = readJsonIfExists(path.join(outputDir, 'scraper_metadata.json'));

  if (!procurementLive && !kmsReports) {
    return { skipped: true, reason: 'no_source_data', date: ymd, dates: [] };
  }

  const historyDir = path.join(outputDir, 'history');
  if (!fs.existsSync(historyDir)) fs.mkdirSync(historyDir, { recursive: true });

  const snapshotPath = path.join(historyDir, `${ymd}.json`);
  writeJsonAtomic(snapshotPath, {
    date: ymd,
    savedAt: new Date(nowDate).toISOString(),
    scraper_metadata: scraperMetadata,
    procurement_live: procurementLive,
    kms_reports: kmsReports,
  });

  const dates = fs
    .readdirSync(historyDir)
    .map((name) => name.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1] || null)
    .filter(Boolean)
    .sort((a, b) => b.localeCompare(a));

  writeJsonAtomic(path.join(historyDir, 'index.json'), {
    updatedAt: new Date(nowDate).toISOString(),
    dates,
  });

  return { skipped: false, date: ymd, filePath: snapshotPath, dates };
}

module.exports = {
  getIstDateYmd,
  archiveDailySnapshot,
};
