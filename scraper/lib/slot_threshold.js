const fs = require('fs');

const MIN_SLOT_INCREASE = 50;

/**
 * Reads the latest successful slot_raw.json and returns its total slot count.
 * Never throws on missing or corrupt files.
 */
function getBaselineSlotCount(rawJsonPath) {
  if (!rawJsonPath || !fs.existsSync(rawJsonPath)) {
    return { exists: false, valid: false, totalSlots: 0, centerCount: 0 };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(rawJsonPath, 'utf8'));
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { exists: true, valid: false, totalSlots: 0, centerCount: 0 };
    }
    let totalSlots = 0;
    for (const centre of parsed) {
      if (centre && Array.isArray(centre.slots)) {
        totalSlots += centre.slots.length;
      }
    }
    return {
      exists: true,
      valid: totalSlots > 0,
      totalSlots,
      centerCount: parsed.length,
    };
  } catch (_) {
    return { exists: true, valid: false, totalSlots: 0, centerCount: 0 };
  }
}

/**
 * Computes current available portal slot count from SendingSMS summary
 * and SloatbookingD verification counts (which include unsent-SMS slots).
 */
function sumPortalSlotCounts(centres = [], verifyCounts = null) {
  let smsTotal = 0;
  for (const c of centres) {
    smsTotal += Number(c?.expected_count || 0) || 0;
  }

  let verifyTotal = 0;
  if (verifyCounts instanceof Map) {
    for (const val of verifyCounts.values()) {
      verifyTotal += Number(val || 0) || 0;
    }
  } else if (verifyCounts && typeof verifyCounts === 'object') {
    for (const val of Object.values(verifyCounts)) {
      verifyTotal += Number(val || 0) || 0;
    }
  }

  const currentSlots = verifyTotal > 0 ? Math.max(smsTotal, verifyTotal) : smsTotal;
  return { currentSlots, smsTotal, verifyTotal };
}

/**
 * Evaluates whether a fresh slot scrape should execute or be skipped.
 */
function evaluateSlotScrapeDecision({
  currentSlots,
  baselineSlots,
  hasBaseline = true,
  minIncrease = MIN_SLOT_INCREASE,
  force = false,
}) {
  const current = Number(currentSlots || 0) || 0;
  const baseline = Number(baselineSlots || 0) || 0;
  const delta = current - baseline;

  if (force) {
    return {
      shouldScrape: true,
      decision: 'EXECUTE',
      reason: 'forced_override',
      delta,
      currentSlots: current,
      baselineSlots: baseline,
      minIncrease,
    };
  }

  if (!hasBaseline || baseline <= 0) {
    return {
      shouldScrape: true,
      decision: 'EXECUTE',
      reason: 'no_baseline',
      delta,
      currentSlots: current,
      baselineSlots: baseline,
      minIncrease,
    };
  }

  if (delta >= minIncrease) {
    return {
      shouldScrape: true,
      decision: 'EXECUTE',
      reason: 'threshold_met',
      delta,
      currentSlots: current,
      baselineSlots: baseline,
      minIncrease,
    };
  }

  return {
    shouldScrape: false,
    decision: 'SKIP',
    reason: 'below_threshold',
    delta,
    currentSlots: current,
    baselineSlots: baseline,
    minIncrease,
  };
}

function formatSlotThresholdLog(result) {
  const deltaStr = result.delta >= 0 ? `+${result.delta}` : `${result.delta}`;
  return `[Slot Threshold] Baseline: ${result.baselineSlots} | Current: ${result.currentSlots} | Increase: ${deltaStr} | Threshold: ${result.minIncrease} -> Decision: ${result.decision} (${result.reason})`;
}

module.exports = {
  MIN_SLOT_INCREASE,
  getBaselineSlotCount,
  sumPortalSlotCounts,
  evaluateSlotScrapeDecision,
  formatSlotThresholdLog,
};
