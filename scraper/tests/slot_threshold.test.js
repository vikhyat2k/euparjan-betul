const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  MIN_SLOT_INCREASE,
  getBaselineSlotCount,
  sumPortalSlotCounts,
  evaluateSlotScrapeDecision,
  formatSlotThresholdLog,
} = require('../lib/slot_threshold');

describe('slot_threshold', () => {
  it('defaults MIN_SLOT_INCREASE to 50', () => {
    assert.equal(MIN_SLOT_INCREASE, 50);
  });

  it('skips scraping when slot increase is less than 50 (e.g. 0, 12, 49)', () => {
    for (const delta of [0, 12, 49, -3]) {
      const res = evaluateSlotScrapeDecision({
        currentSlots: 5493 + delta,
        baselineSlots: 5493,
        hasBaseline: true,
      });
      assert.equal(res.shouldScrape, false);
      assert.equal(res.decision, 'SKIP');
      assert.equal(res.reason, 'below_threshold');
      assert.equal(res.delta, delta);
    }
  });

  it('executes scraping when slot increase is 50 or more', () => {
    for (const delta of [50, 51, 200]) {
      const res = evaluateSlotScrapeDecision({
        currentSlots: 5493 + delta,
        baselineSlots: 5493,
        hasBaseline: true,
      });
      assert.equal(res.shouldScrape, true);
      assert.equal(res.decision, 'EXECUTE');
      assert.equal(res.reason, 'threshold_met');
      assert.equal(res.delta, delta);
    }
  });

  it('executes scraping when no valid baseline exists', () => {
    const res = evaluateSlotScrapeDecision({
      currentSlots: 25,
      baselineSlots: 0,
      hasBaseline: false,
    });
    assert.equal(res.shouldScrape, true);
    assert.equal(res.decision, 'EXECUTE');
    assert.equal(res.reason, 'no_baseline');
  });

  it('executes scraping when force override is enabled even if delta < 50', () => {
    const res = evaluateSlotScrapeDecision({
      currentSlots: 5500,
      baselineSlots: 5493,
      hasBaseline: true,
      force: true,
    });
    assert.equal(res.shouldScrape, true);
    assert.equal(res.decision, 'EXECUTE');
    assert.equal(res.reason, 'forced_override');
    assert.equal(res.delta, 7);
  });

  it('reads baseline slot count from slot_raw.json and handles missing/corrupt files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slot-threshold-'));
    try {
      const missingPath = path.join(tmpDir, 'missing.json');
      assert.deepEqual(getBaselineSlotCount(missingPath), {
        exists: false,
        valid: false,
        totalSlots: 0,
        centerCount: 0,
      });

      const corruptPath = path.join(tmpDir, 'corrupt.json');
      fs.writeFileSync(corruptPath, '{bad json', 'utf8');
      assert.deepEqual(getBaselineSlotCount(corruptPath), {
        exists: true,
        valid: false,
        totalSlots: 0,
        centerCount: 0,
      });

      const validPath = path.join(tmpDir, 'slot_raw.json');
      fs.writeFileSync(
        validPath,
        JSON.stringify([
          { pc_id: '59431056', slots: [{ id: 1 }, { id: 2 }] },
          { pc_id: '59431057', slots: [{ id: 3 }] },
        ]),
        'utf8'
      );
      assert.deepEqual(getBaselineSlotCount(validPath), {
        exists: true,
        valid: true,
        totalSlots: 3,
        centerCount: 2,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('sums portal counts using max(smsTotal, verifyTotal) when verify counts are present', () => {
    const centres = [
      { pc_id: '59431056', expected_count: 100 },
      { pc_id: '59431057', expected_count: 200 },
    ];
    const verifyMap = new Map([
      ['59431056', 105],
      ['59431057', 202],
    ]);
    assert.deepEqual(sumPortalSlotCounts(centres, verifyMap), {
      currentSlots: 307,
      smsTotal: 300,
      verifyTotal: 307,
    });
    assert.deepEqual(sumPortalSlotCounts(centres, new Map()), {
      currentSlots: 300,
      smsTotal: 300,
      verifyTotal: 0,
    });
  });

  it('formats comparison log clearly', () => {
    const line = formatSlotThresholdLog({
      decision: 'SKIP',
      reason: 'below_threshold',
      baselineSlots: 5493,
      currentSlots: 5510,
      delta: 17,
      minIncrease: 50,
    });
    assert.match(line, /Baseline: 5493/);
    assert.match(line, /Current: 5510/);
    assert.match(line, /Increase: \+17/);
    assert.match(line, /Threshold: 50/);
    assert.match(line, /Decision: SKIP/);
  });
});
