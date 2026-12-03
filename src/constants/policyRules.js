// Policy rules and alert thresholds — KMS 2026-27 (Paddy Common)
// Updated for Kharif Marketing Season 2026-27 (Betul — Narmadapuram Division)

export const POLICY = {
  // Season defaults (Betul — Narmadapuram Division)
  SEASON_START_DEFAULT: '2026-12-01', // ISO format
  SEASON_END_DEFAULT: '2027-01-20',
  DISTRICT_NAME_DEFAULT: 'Betul',
  TOTAL_CENTERS: 20,
  MSP_PER_QUINTAL: 2441, // ₹ per quintal Paddy Common FAQ grade

  // R2T Alert thresholds (from R2T marking — calendar hours)
  R2T_OVERDUE_HOURS: 72,    // > 72 hrs → OVERDUE 🔴
  R2T_WARNING_HOURS: 48,    // 48–72 hrs → WARNING 🟠
  // < 48 hrs → OK 🟢

  // Gunny bag alert thresholds (days of stock remaining)
  GUNNY_CRITICAL_DAYS: 2,   // < 2 days → CRITICAL 🔴
  GUNNY_WARNING_DAYS: 4,    // 2–4 days → WARNING 🟠
  // > 4 days → OK 🟢

  // Acceptance note overdue threshold (calendar hours — ALL 7 days)
  // CORRECTION 2: Saturday & Sunday count for acceptance note timer
  ACCEPTANCE_OVERDUE_HOURS: 48,  // > 48 calendar hrs → OVERDUE 🔴

  // Transit loss/gain — ZERO TOLERANCE (CORRECTION 1)
  // Any shortage > 0 MT → 🔴 DEDUCTION ALERT
  // Any gain → 🟡 GAIN ANOMALY
  TRANSIT_LOSS_TOLERANCE_MT: 0,  // Zero tolerance

  // Rejection flag threshold
  REJECTION_ANOMALY_PERCENT: 2,  // > 2% of transported qty → flag 🔴

  // Slot utilization alert
  SLOT_LOW_UTIL_PERCENT: 50,     // < 50% actual vs booked → 🔴 LOW UTIL
  SLOT_LOW_UTIL_SEASON_ELAPSED: 25, // alert only if season > 25% elapsed

  // Transport pending alert
  TRANSPORT_ZERO_DAYS: 7,        // > 7 days zero transport
  TRANSPORT_PARTIAL_DAYS: 7,     // > 7 days partial transport

  // Data freshness indicators
  FRESHNESS_WARNING_HOURS: 24,   // > 24 hrs → orange indicator
  FRESHNESS_CRITICAL_HOURS: 48,  // > 48 hrs → red indicator

  // Season context note
  ORIGINAL_SEASON_START: '2026-12-01',
  ORIGINAL_SEASON_END: '2027-01-20',
  REVISED_SEASON_NOTE: 'KMS 2026-27 (Paddy Common): 01 Dec 2026–20 Jan 2027 (51 days). MSP ₹2441/Qtl. District target: 50,000 MT.',

  // Unit conversion
  QUINTALS_PER_MT: 10,

  // Working hours constraint (portal-side — display only)
  TRANSPORT_ORDER_CUTOFF_HOUR: 20, // 8 PM — transport orders cannot be issued after this
};

// Alert level identifiers
export const ALERT_LEVEL = {
  CRITICAL: 'critical',
  WARNING: 'warning',
  OK: 'ok',
  INFO: 'info',
  ANOMALY: 'anomaly',
};

// Get alert level for R2T hours elapsed
export const getR2TAlertLevel = (hoursElapsed) => {
  if (hoursElapsed > POLICY.R2T_OVERDUE_HOURS) return ALERT_LEVEL.CRITICAL;
  if (hoursElapsed > POLICY.R2T_WARNING_HOURS) return ALERT_LEVEL.WARNING;
  return ALERT_LEVEL.OK;
};

// Get alert level for gunny bag days remaining
export const getGunnyAlertLevel = (daysRemaining) => {
  if (daysRemaining === null || daysRemaining === undefined) return ALERT_LEVEL.INFO;
  if (daysRemaining < POLICY.GUNNY_CRITICAL_DAYS) return ALERT_LEVEL.CRITICAL;
  if (daysRemaining < POLICY.GUNNY_WARNING_DAYS) return ALERT_LEVEL.WARNING;
  return ALERT_LEVEL.OK;
};

// Get alert level for acceptance note hours elapsed
export const getAcceptanceAlertLevel = (hoursElapsed) => {
  if (hoursElapsed > POLICY.ACCEPTANCE_OVERDUE_HOURS) return ALERT_LEVEL.CRITICAL;
  return ALERT_LEVEL.OK;
};

// Get transit loss/gain alert level
// diff = dispatched - received (positive = loss, negative = gain)
export const getTransitAlertLevel = (diffMT) => {
  if (diffMT === 0) return ALERT_LEVEL.OK;
  if (diffMT > 0) return ALERT_LEVEL.CRITICAL;   // shortage → deduction alert
  return ALERT_LEVEL.ANOMALY;                      // excess → gain anomaly
};
