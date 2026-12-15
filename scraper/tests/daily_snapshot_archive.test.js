const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { archiveDailySnapshot, getIstDateYmd } = require('../lib/dailySnapshotArchive');

test('archiveDailySnapshot writes dated snapshot and updates index.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'euparjan-snap-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'procurement_live.json'), JSON.stringify([['59431056', 'Satpura', '100.00']]));
    fs.writeFileSync(path.join(tmpDir, 'kms_reports.json'), JSON.stringify({ scrapedAt: '2026-12-15T10:00:00Z', reports: {} }));
    fs.writeFileSync(path.join(tmpDir, 'scraper_metadata.json'), JSON.stringify({ scraped_at: '15/12/2026, 15:30:00' }));

    const d1 = new Date('2026-12-14T10:00:00+05:30');
    const r1 = archiveDailySnapshot({ outputDir: tmpDir, nowDate: d1 });
    assert.equal(r1.skipped, false);
    assert.equal(r1.date, '2026-12-14');
    assert.equal(fs.existsSync(path.join(tmpDir, 'history', '2026-12-14.json')), true);

    const d2 = new Date('2026-12-15T10:00:00+05:30');
    const r2 = archiveDailySnapshot({ outputDir: tmpDir, nowDate: d2 });
    assert.deepEqual(r2.dates, ['2026-12-15', '2026-12-14']);

    const idx = JSON.parse(fs.readFileSync(path.join(tmpDir, 'history', 'index.json'), 'utf8'));
    assert.deepEqual(idx.dates, ['2026-12-15', '2026-12-14']);
    assert.equal(getIstDateYmd(new Date('2026-12-15T19:00:00Z')), '2026-12-16');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
