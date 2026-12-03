// Unit conversion utilities

const QUINTALS_PER_MT = 10;

/**
 * Convert Quintals to Metric Tonnes.
 * Returns a number rounded to 2 decimal places.
 */
export function quintalToMT(quintals) {
  if (quintals === null || quintals === undefined || quintals === '') return null;
  const q = parseFloat(quintals);
  if (isNaN(q)) return null;
  return Math.round((q / QUINTALS_PER_MT) * 100) / 100;
}

/**
 * Convert Metric Tonnes to Quintals.
 */
export function mtToQuintal(mt) {
  if (mt === null || mt === undefined || mt === '') return null;
  const m = parseFloat(mt);
  if (isNaN(m)) return null;
  return Math.round(m * QUINTALS_PER_MT * 100) / 100;
}

/**
 * Format MT value for display.
 * Returns string like "1234.56 MT"
 */
export function formatMT(mt, decimals = 2) {
  if (mt === null || mt === undefined) return '—';
  return `${Number(mt).toFixed(decimals)} MT`;
}

/**
 * Format MT with minimum visible decimals for shortage display.
 * Per spec: show 0.01 MT not 0.00 MT if actual shortage exists.
 */
export function formatShortage(mt) {
  if (mt === null || mt === undefined) return '—';
  const val = Number(mt);
  if (val === 0) return '0.00 MT';
  // Ensure at least one significant digit after decimal
  if (Math.abs(val) < 0.01) return `${val > 0 ? '' : '-'}0.01 MT`;
  return `${val.toFixed(2)} MT`;
}

/**
 * Tooltip content for MT values — shows both MT and Quintals.
 */
export function mtTooltip(mt) {
  if (mt === null || mt === undefined) return '';
  const val = Number(mt);
  return `${val.toFixed(2)} MT (${(val * QUINTALS_PER_MT).toFixed(2)} क्विंटल)`;
}

/**
 * Format an integer count (farmers, bags etc) — no decimals.
 */
export function formatCount(n) {
  if (n === null || n === undefined) return '—';
  return Math.round(Number(n)).toLocaleString('en-IN');
}

/**
 * Parse a raw value from Excel (may be string with commas, spaces etc).
 */
export function parseNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  // Strip commas, spaces, currency symbols ($ or ₹) that the portal might generate
  const str = String(val).replace(/[$,₹\s]/g, '').trim();
  const n = parseFloat(str);
  return isNaN(n) ? null : n;
}

/**
 * Calculate percentage, returns null if denominator is 0.
 */
export function percent(numerator, denominator) {
  if (!denominator || denominator === 0) return null;
  return (numerator / denominator) * 100;
}

/**
 * Format a percentage for display.
 */
export function formatPercent(pct, decimals = 1) {
  if (pct === null || pct === undefined) return '—';
  return `${Number(pct).toFixed(decimals)}%`;
}

/**
 * Format currency in Indian format.
 */
export function formatCurrency(amount) {
  if (amount === null || amount === undefined) return '—';
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}
