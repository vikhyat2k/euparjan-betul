// Date utility functions
// Handles portal date formats: DD/MM/YYYY, DD-MM-YYYY, ISO

/**
 * Parse a date string from any portal format to a JS Date object.
 * Returns null if unparseable.
 */
export function parseDate(dateStr) {
  if (!dateStr) return null;
  if (dateStr instanceof Date) return isNaN(dateStr.getTime()) ? null : dateStr;

  const str = String(dateStr).trim();

  // 1. Try ISO/JSON strings first
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }

  // 2. DD/MM/YYYY HH:MM (DateTime) - Try this BEFORE simple date to capture time
  const dtMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s+(\d{1,2}):(\d{2})/);
  if (dtMatch) {
    const [, dd, mm, yyyy, hh, min] = dtMatch;
    const d = new Date(parseInt(yyyy), parseInt(mm) - 1, parseInt(dd), parseInt(hh), parseInt(min));
    // Validation: Ensure JS didn't roll over (e.g., 31/02 -> 03/03)
    if (d.getDate() !== parseInt(dd) || d.getMonth() !== parseInt(mm) - 1) return null;
    return d;
  }

  // 3. DD/MM/YYYY or DD-MM-YYYY (Simple Date)
  const match = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (match) {
    const [, dd, mm, yyyy] = match;
    const d = new Date(parseInt(yyyy), parseInt(mm) - 1, parseInt(dd));
    // Validation
    if (d.getDate() !== parseInt(dd) || d.getMonth() !== parseInt(mm) - 1) return null;
    return d;
  }

  // 4. Fallback native parse
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Format a Date to DD/MM/YYYY string (display format).
 */
export function formatDate(date) {
  if (!date || isNaN(date)) return '—';
  const d = new Date(date);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/**
 * Format a Date to DD/MM/YYYY HH:MM string.
 */
export function formatDateTime(date) {
  if (!date || isNaN(date)) return '—';
  const d = new Date(date);
  return `${formatDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Calculate hours elapsed between two Date objects (or from a date to now).
 * Returns decimal hours.
 */
export function hoursElapsed(fromDate, toDate = new Date()) {
  if (!fromDate) return null;
  const from = new Date(fromDate);
  const to = new Date(toDate);
  return (to - from) / (1000 * 60 * 60);
}

/**
 * Calculate days elapsed between two Date objects (or from a date to now).
 * Returns decimal days.
 */
export function daysElapsed(fromDate, toDate = new Date()) {
  const h = hoursElapsed(fromDate, toDate);
  return h !== null ? h / 24 : null;
}

/**
 * Calculate days remaining from today to a future date.
 * Returns decimal days (can be negative if date is in the past).
 */
export function daysRemaining(toDate, fromDate = new Date()) {
  return daysElapsed(fromDate, toDate);
}

/**
 * Format hours into a human-readable string.
 * e.g., 73.5 → "73.5 hrs (3 days 1 hr)"
 */
export function formatHours(hours) {
  if (hours === null || hours === undefined) return '—';
  const h = Math.floor(hours);
  const days = Math.floor(h / 24);
  const remHours = h % 24;
  if (days > 0) {
    return `${h} घंटे (${days}d ${remHours}h)`;
  }
  return `${h} घंटे`;
}

/**
 * Get "time ago" string for data freshness display.
 */
export function timeAgo(date) {
  if (!date) return 'कभी नहीं';
  const hours = hoursElapsed(new Date(date));
  if (hours < 1) return 'अभी कुछ देर पहले';
  if (hours < 24) return `${Math.floor(hours)} घंटे पहले`;
  const days = Math.floor(hours / 24);
  return `${days} दिन पहले`;
}

/**
 * Normalize date to YYYY-MM-DD string for storage/comparison.
 */
export function toISODate(date) {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d)) return null;
  return d.toISOString().split('T')[0];
}

/**
 * Get today's date as YYYY-MM-DD string.
 */
export function todayISO() {
  return toISODate(new Date());
}

/**
 * Returns true if the given Date is a working day (Mon–Fri, excluding 25th Dec).
 */
export function isWorkingDay(dateObj) {
  const dow = dateObj.getDay(); // 0=Sun, 6=Sat
  if (dow === 0 || dow === 6) return false;
  if (dateObj.getMonth() === 11 && dateObj.getDate() === 25) return false; // 25th Dec
  return true;
}

/**
 * Calculate working days elapsed (Mon-Fri only, excluding Sat, Sun & 25th Dec).
 * NOTE: For acceptance note timer, this is NOT used —
 * acceptance notes use calendar days (all 7 days per CORRECTION 2).
 */
const WORKING_DAYS_CACHE = new Map();

export function workingDaysElapsed(fromDate, toDate = new Date()) {
  if (!fromDate) return null;
  const current = new Date(fromDate);
  current.setHours(0, 0, 0, 0);
  const end = new Date(toDate);
  end.setHours(0, 0, 0, 0);
  const fromTs = current.getTime();
  const endTs = end.getTime();
  if (!Number.isFinite(fromTs) || !Number.isFinite(endTs)) return null;
  const key = `${fromTs}|${endTs}`;
  if (WORKING_DAYS_CACHE.has(key)) return WORKING_DAYS_CACHE.get(key);
  let count = 0;
  while (current < end) {
    if (isWorkingDay(current)) count++;
    current.setDate(current.getDate() + 1);
  }
  if (WORKING_DAYS_CACHE.size > 500) WORKING_DAYS_CACHE.clear();
  WORKING_DAYS_CACHE.set(key, count);
  return count;
}

/**
 * Season progress calculations.
 */
export function getSeasonProgress(startDateStr, endDateStr) {
  const start = parseDate(startDateStr);
  const end = parseDate(endDateStr);
  if (!start || !end) return null;

  const toLocalDay = (d) => {
    const str = typeof d === 'string' ? d.trim() : '';
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));
    const parsed = parseDate(d);
    return parsed ? new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()) : null;
  };

  const startDay = toLocalDay(startDateStr) || new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const endDay = toLocalDay(endDateStr) || new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const now = new Date();
  const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const MS_PER_DAY = 1000 * 60 * 60 * 24;
  const totalDays = Math.max(1, Math.round((endDay - startDay) / MS_PER_DAY) + 1);

  let elapsed = 0;
  if (todayDay >= startDay) {
    elapsed = Math.min(totalDays, Math.round((todayDay - startDay) / MS_PER_DAY) + 1);
  }
  const remaining = Math.max(0, totalDays - elapsed);
  const progressPct = totalDays > 0 ? Math.min(100, (elapsed / totalDays) * 100) : 0;

  return { totalDays, elapsed, remaining, progressPct, start: startDay, end: endDay };
}
