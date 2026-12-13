/**
 * Twice-daily IST Scheduler, Atomic PID Lockfile Manager, State Bootstrapper,
 * and Incremental Target-Date Planner for Society Transport Scraper.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;

const DEFAULT_SYNC_CONFIG = {
  schemaVersion: 1,
  enabled: true,
  schedule: {
    timezone: 'Asia/Kolkata',
    windows: [
      { id: 'morning', label: 'Morning Window (8 AM - 10 AM)', start: '08:00', end: '10:00' },
      { id: 'night', label: 'Night Window (10 PM - 12 AM)', start: '22:00', end: '24:00' },
    ],
    minIntervalHours: 6,
    catchUpMissedWindowOnStart: true,
    waitNextSlotOnPartialFailure: true,
  },
  reverification: {
    trailingDays: 3,
    reverifyPendingAcDates: true,
    maxReverifyAgeDays: null,
    periodicFullVerifyDays: 7,
  },
  execution: {
    preferredMode: 'auto',
    maxRetriesPerTask: 3,
    retryBackoffMs: [1500, 4000, 8000],
    lockStaleMinutes: 45,
    maxDetailPages: 50,
  },
};

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function deepMerge(base, override) {
  const result = isPlainObject(base) ? structuredClone(base) : {};
  if (!isPlainObject(override)) return result;

  for (const [key, val] of Object.entries(override)) {
    if (val === undefined) continue;
    if (isPlainObject(val) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], val);
    } else {
      result[key] = Array.isArray(val) || isPlainObject(val) ? structuredClone(val) : val;
    }
  }
  return result;
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {
      // Ignore cleanup error on failed atomic write
    }
    throw err;
  }
}

/**
 * Loads transport_sync_config.json or creates it with defaults if missing.
 * Applies deep-merged overrides in memory without mutating disk config.
 */
function loadOrCreateSyncConfig(configPath, overrides = {}) {
  let diskConfig = {};
  const exists = Boolean(configPath && fs.existsSync(configPath));
  if (exists) {
    try {
      diskConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (_) {
      diskConfig = {};
    }
  }

  const baseConfig = deepMerge(DEFAULT_SYNC_CONFIG, diskConfig);
  if (!exists && configPath) {
    writeJsonAtomic(configPath, baseConfig);
  }
  return deepMerge(baseConfig, overrides);
}

function createEmptyScrapeState(district = 'बैतूल (Betul)') {
  return {
    schemaVersion: 1,
    district,
    attemptedSlots: {},
    lastScheduledRunAt: null,
    lastFullReverifyAt: null,
    portalCapabilities: {
      mode1Supported: null,
      lastCheckedAt: null,
      fallbackReason: null,
    },
    activeCheckpoint: {
      status: 'idle',
      runId: null,
      mode: null,
      scopeKey: null,
      currentDateIso: null,
      currentPcId: null,
      lastCompletedPage: 0,
      updatedAt: null,
    },
    stagedPages: {},
    cumulativeSocieties: {},
    dates: {},
    runHistory: [],
  };
}

function isChallanPendingAc(challan) {
  const acNoteNo = String(challan?.acNoteNo || '').trim();
  const acceptedQty = Number(challan?.acceptedQtyQtl) || 0;
  return !acNoteNo && acceptedQty <= 0;
}

function bootstrapStateFromLegacyDb(state, existingDb) {
  if (!existingDb || typeof existingDb !== 'object') return state;

  if (Object.keys(state.dates).length === 0 && Array.isArray(existingDb.challans)) {
    const byDate = new Map();
    for (const ch of existingDb.challans) {
      const dateIso = String(ch?.transportDateIso || '').trim();
      if (!ISO_DATE_RE.test(dateIso)) continue;
      if (!byDate.has(dateIso)) {
        byDate.set(dateIso, {
          dateIso,
          status: 'STALE_REVERIFY',
          sourceMode: 'bootstrapped_legacy',
          hasPendingAc: false,
          pendingAcChallans: 0,
          lastRunId: null,
          lastVerifiedAt: null,
          societies: {},
        });
      }
      const entry = byDate.get(dateIso);
      if (isChallanPendingAc(ch)) {
        entry.hasPendingAc = true;
        entry.pendingAcChallans += 1;
      }

      const pcId = String(ch?.pcId || '').trim();
      if (pcId) {
        if (!entry.societies[pcId]) {
          entry.societies[pcId] = {
            pcId,
            status: 'STALE_REVERIFY',
            extractedQtyQtl: 0,
            extractedAcQtl: 0,
            challanCount: 0,
          };
        }
        entry.societies[pcId].extractedQtyQtl = Math.round((entry.societies[pcId].extractedQtyQtl + (Number(ch.quantityQtl) || 0)) * 100) / 100;
        entry.societies[pcId].extractedAcQtl = Math.round((entry.societies[pcId].extractedAcQtl + (Number(ch.acceptedQtyQtl) || 0)) * 100) / 100;
        entry.societies[pcId].challanCount += 1;
      }
    }
    for (const [dateIso, dateEntry] of byDate.entries()) {
      state.dates[dateIso] = dateEntry;
    }
  }

  if (Object.keys(state.cumulativeSocieties).length === 0 && isPlainObject(existingDb.societies)) {
    for (const [pcId, soc] of Object.entries(existingDb.societies)) {
      if (!soc || typeof soc !== 'object') continue;
      state.cumulativeSocieties[pcId] = {
        pcId,
        societyName: soc.societyName || '',
        status: 'STALE_REVERIFY',
        expectedQtyQtl: Number(soc.parentExpectedQtyQtl) || 0,
        expectedAcQtl: Number(soc.parentExpectedAcQtl) || 0,
        extractedQtyQtl: Number(soc.extractedQtyQtl) || 0,
        extractedAcQtl: Number(soc.extractedAcQtl) || 0,
        reconciled: Boolean(soc.reconciled),
        totalPages: Number(soc.pagesScraped) || 0,
        pagesCompleted: 0,
        lastCheckpointPage: 0,
        retryCount: 0,
        lastError: null,
        lastVerifiedAt: soc.lastExtractedAt || null,
        pages: {},
      };
    }
  }

  return state;
}

/**
 * Loads persistent scrape state or bootstraps STALE_REVERIFY baselines from legacy DB.
 */
function loadOrBootstrapScrapeState(statePath, existingDb = null) {
  const base = createEmptyScrapeState(existingDb?.metadata?.district || 'बैतूल (Betul)');
  let diskState = null;

  if (statePath && fs.existsSync(statePath)) {
    try {
      diskState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } catch (_) {
      diskState = null;
    }
  }

  const state = diskState ? deepMerge(base, diskState) : base;
  return bootstrapStateFromLegacyDb(state, existingDb);
}

/**
 * Atomically writes transport_scrape_state.json via temp file + rename.
 */
function saveScrapeStateAtomic(statePath, state) {
  writeJsonAtomic(statePath, state);
}

function defaultIsPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function parseExistingLock(lockPath) {
  try {
    const raw = fs.readFileSync(lockPath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { missing: true };
    return null;
  }
}

/**
 * Acquires an exclusive atomic PID lockfile, reclaiming dead-PID or stale locks.
 */
function acquireScrapeLock(
  lockPath,
  { runId = crypto.randomUUID(), staleMinutes = 45, nowMs = Date.now(), isPidAlive = defaultIsPidAlive } = {}
) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const payload = JSON.stringify(
    {
      pid: process.pid,
      runId,
      startedAt: new Date(nowMs).toISOString(),
      startedAtMs: nowMs,
    },
    null,
    2
  );

  const staleThresholdMs = (Number(staleMinutes) || 45) * MS_PER_MINUTE;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.writeFileSync(lockPath, payload, { flag: 'wx', encoding: 'utf8' });
      return { acquired: true };
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;

      const existing = parseExistingLock(lockPath);
      if (existing && existing.missing) continue;

      const existingPid = Number(existing?.pid);
      const startedMs = Number.isFinite(existing?.startedAtMs)
        ? existing.startedAtMs
        : existing?.startedAt
          ? Date.parse(existing.startedAt)
          : NaN;

      const pidAlive = Number.isInteger(existingPid) && existingPid > 0 ? Boolean(isPidAlive(existingPid)) : false;
      const isStale = !Number.isFinite(startedMs) || nowMs - startedMs >= staleThresholdMs;

      if (pidAlive && !isStale) {
        return {
          acquired: false,
          reason: 'skipped_locked',
          existingLock: existing,
        };
      }

      try {
        fs.unlinkSync(lockPath);
      } catch (unlinkErr) {
        if (!unlinkErr || unlinkErr.code !== 'ENOENT') {
          return {
            acquired: false,
            reason: 'skipped_locked',
            existingLock: existing,
          };
        }
      }
    }
  }

  return {
    acquired: false,
    reason: 'skipped_locked',
    existingLock: parseExistingLock(lockPath),
  };
}

/**
 * Releases the scrape lockfile only if owned by the given runId.
 */
function releaseScrapeLock(lockPath, runId) {
  if (!lockPath || !fs.existsSync(lockPath)) return false;
  if (runId) {
    const existing = parseExistingLock(lockPath);
    if (!existing || existing.missing || existing.runId !== runId) {
      return false;
    }
  }
  try {
    fs.unlinkSync(lockPath);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Formats a Date into IST (or configured timezone) calendar date & minutes from midnight,
 * normalizing Intl hour "24" midnight edge cases to "00".
 */
function getIstClockParts(date = new Date(), timeZone = 'Asia/Kolkata') {
  const d = date instanceof Date ? date : new Date(date);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const part of formatter.formatToParts(d)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }

  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const minute = Number(parts.minute);
  const hhStr = String(hour).padStart(2, '0');
  const mmStr = String(minute).padStart(2, '0');

  return {
    dateIso: `${parts.year}-${parts.month}-${parts.day}`,
    minutesFromMidnight: hour * 60 + minute,
    hhmm: `${hhStr}:${mmStr}`,
  };
}

function parseWindowMinutes(hhmm) {
  const [hStr, mStr] = String(hhmm || '00:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (h === 24 && m === 0) return 1440;
  return h * 60 + m;
}

function isSlotConsumed(slotEntry, waitNextSlotOnPartialFailure) {
  if (!slotEntry) return false;
  if (waitNextSlotOnPartialFailure) return true;
  return slotEntry.status === 'ok';
}

/**
 * Evaluates whether the scheduled scraper should run now in the configured IST windows.
 */
function evaluateScheduledWindow(
  config,
  state,
  nowDate = new Date(),
  { isStartup = false, forceTransport = false } = {}
) {
  const cfg = deepMerge(DEFAULT_SYNC_CONFIG, config || {});
  const timeZone = cfg.schedule.timezone || 'Asia/Kolkata';
  const clock = getIstClockParts(nowDate, timeZone);
  const windows = (cfg.schedule.windows || []).map((win) => ({
    ...win,
    startMin: parseWindowMinutes(win.start),
    endMin: parseWindowMinutes(win.end),
  }));

  const activeWindow = windows.find(
    (win) => clock.minutesFromMidnight >= win.startMin && clock.minutesFromMidnight <= win.endMin
  );

  if (forceTransport) {
    return {
      shouldRun: true,
      reason: 'forced',
      slotKey: activeWindow ? `${clock.dateIso}#${activeWindow.id}` : null,
      windowId: activeWindow ? activeWindow.id : null,
      isCatchUp: false,
    };
  }

  if (cfg.enabled === false) {
    return {
      shouldRun: false,
      reason: 'schedule_disabled',
      slotKey: null,
      windowId: null,
      isCatchUp: false,
    };
  }

  const attemptedSlots = state?.attemptedSlots || {};
  const waitNext = cfg.schedule.waitNextSlotOnPartialFailure !== false;
  const minIntervalMs = (Number(cfg.schedule.minIntervalHours) || 0) * MS_PER_HOUR;
  const nowMs = (nowDate instanceof Date ? nowDate : new Date(nowDate)).getTime();
  const lastRunMs = state?.lastScheduledRunAt ? Date.parse(state.lastScheduledRunAt) : NaN;
  const tooSoon = Number.isFinite(lastRunMs) && minIntervalMs > 0 && nowMs - lastRunMs < minIntervalMs;

  if (activeWindow) {
    const slotKey = `${clock.dateIso}#${activeWindow.id}`;
    if (isSlotConsumed(attemptedSlots[slotKey], waitNext)) {
      return {
        shouldRun: false,
        reason: 'slot_already_attempted',
        slotKey,
        windowId: activeWindow.id,
        isCatchUp: false,
      };
    }
    if (tooSoon) {
      return {
        shouldRun: false,
        reason: 'min_interval_not_elapsed',
        slotKey,
        windowId: activeWindow.id,
        isCatchUp: false,
      };
    }
    return {
      shouldRun: true,
      reason: 'active_window',
      slotKey,
      windowId: activeWindow.id,
      isCatchUp: false,
    };
  }

  if (isStartup && cfg.schedule.catchUpMissedWindowOnStart !== false) {
    const missedWindows = windows
      .filter((win) => win.endMin < clock.minutesFromMidnight)
      .sort((a, b) => b.endMin - a.endMin);

    for (const win of missedWindows) {
      const slotKey = `${clock.dateIso}#${win.id}`;
      if (isSlotConsumed(attemptedSlots[slotKey], waitNext)) continue;
      if (tooSoon) {
        return {
          shouldRun: false,
          reason: 'min_interval_not_elapsed',
          slotKey,
          windowId: win.id,
          isCatchUp: true,
        };
      }
      return {
        shouldRun: true,
        reason: 'startup_catchup',
        slotKey,
        windowId: win.id,
        isCatchUp: true,
      };
    }
  }

  return {
    shouldRun: false,
    reason: 'outside_window',
    slotKey: null,
    windowId: null,
    isCatchUp: false,
  };
}

/**
 * Records a slot execution attempt and updates lastScheduledRunAt for minIntervalHours spacing.
 */
function markSlotAttempted(state, slotKey, { status = 'ok', runId = null, finishedAt = new Date().toISOString() } = {}) {
  const base = isPlainObject(state) ? state : {};
  const nextAttempted = { ...(base.attemptedSlots || {}) };
  if (slotKey) {
    nextAttempted[slotKey] = {
      status,
      runId,
      finishedAt,
    };
  }
  return {
    ...base,
    attemptedSlots: nextAttempted,
    lastScheduledRunAt: finishedAt,
  };
}

function parseIsoUtcMs(dateIso) {
  const [y, m, d] = dateIso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function daysBetweenIso(earlierIso, laterIso) {
  return Math.round((parseIsoUtcMs(laterIso) - parseIsoUtcMs(earlierIso)) / MS_PER_DAY);
}

function expandIsoDateRange(fromIso, toIso) {
  if (!ISO_DATE_RE.test(fromIso) || !ISO_DATE_RE.test(toIso) || fromIso > toIso) return [];
  const dates = [];
  let cursor = parseIsoUtcMs(fromIso);
  const end = parseIsoUtcMs(toIso);
  while (cursor <= end) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += MS_PER_DAY;
  }
  return dates;
}

/**
 * Selects target dates to scrape/re-verify based on completeness status, trailing days
 * (always seeding `todayIst - trailingDays` through `todayIst` when no explicit CLI range
 * is supplied), uncapped pending-AC dates, periodic full verify interval (treating
 * `lastFullReverifyAt == null` as due whenever historical dates exist in `state.dates`),
 * and explicit CLI overrides.
 */
function selectTargetDates(config, state, existingDb = null, nowDate = new Date(), cliOptions = {}) {
  const cfg = deepMerge(DEFAULT_SYNC_CONFIG, config || {});
  const timeZone = cfg.schedule.timezone || 'Asia/Kolkata';
  const todayIst = getIstClockParts(nowDate, timeZone).dateIso;
  const nowMs = (nowDate instanceof Date ? nowDate : new Date(nowDate)).getTime();

  const candidateSet = new Set([todayIst]);
  const stateDates = state?.dates || {};
  for (const d of Object.keys(stateDates)) {
    if (ISO_DATE_RE.test(d)) candidateSet.add(d);
  }

  const challansByDate = new Map();
  if (Array.isArray(existingDb?.challans)) {
    for (const ch of existingDb.challans) {
      const d = String(ch?.transportDateIso || '').trim();
      if (!ISO_DATE_RE.test(d)) continue;
      candidateSet.add(d);
      if (!challansByDate.has(d)) challansByDate.set(d, []);
      challansByDate.get(d).push(ch);
    }
  }

  const explicitCliDates = new Set();
  const hasExplicitCliRange = Boolean(cliOptions.date || cliOptions.from || cliOptions.to);
  if (cliOptions.date && ISO_DATE_RE.test(cliOptions.date)) {
    explicitCliDates.add(cliOptions.date);
    candidateSet.add(cliOptions.date);
  }
  if (cliOptions.from || cliOptions.to) {
    const fromIso = cliOptions.from || cliOptions.to;
    const toIso = cliOptions.to || cliOptions.from;
    for (const d of expandIsoDateRange(fromIso, toIso)) {
      explicitCliDates.add(d);
      candidateSet.add(d);
    }
  }

  const trailingDays = Number(cfg.reverification.trailingDays) || 0;
  if (!hasExplicitCliRange && trailingDays >= 0) {
    const todayMs = parseIsoUtcMs(todayIst);
    for (let offset = trailingDays; offset >= 0; offset--) {
      candidateSet.add(new Date(todayMs - offset * MS_PER_DAY).toISOString().slice(0, 10));
    }
  }

  const reverifyPendingAc = cfg.reverification.reverifyPendingAcDates !== false;
  const maxReverifyAgeDays = cfg.reverification.maxReverifyAgeDays;
  const periodicDays = Number(cfg.reverification.periodicFullVerifyDays);
  const hasHistoricalDates = Object.keys(stateDates).length > 0;
  const lastFullMs = state?.lastFullReverifyAt ? Date.parse(state.lastFullReverifyAt) : NaN;
  const periodicFullDue =
    hasHistoricalDates &&
    Number.isFinite(periodicDays) &&
    periodicDays > 0 &&
    (!state?.lastFullReverifyAt ||
      (Number.isFinite(lastFullMs) && nowMs - lastFullMs >= periodicDays * MS_PER_DAY));

  const queuedDates = [];
  const skippedDates = [];
  const reasonsByDate = {};

  const sortedCandidates = Array.from(candidateSet).sort();
  for (const dateIso of sortedCandidates) {
    const reasons = [];

    if (hasExplicitCliRange) {
      if (explicitCliDates.has(dateIso)) {
        reasons.push('cli_explicit');
      }
    } else {
      if (dateIso > todayIst) {
        reasonsByDate[dateIso] = ['future_date'];
        skippedDates.push(dateIso);
        continue;
      }

      const dateEntry = stateDates[dateIso];
      const ageDays = daysBetweenIso(dateIso, todayIst);

      if (!dateEntry) {
        reasons.push('new_date');
      } else if (dateEntry.status !== 'COMPLETE') {
        reasons.push('incomplete_status');
      }

      if (ageDays >= 0 && ageDays <= trailingDays) {
        reasons.push('trailing_window');
      }

      if (reverifyPendingAc) {
        const dayChallans = challansByDate.get(dateIso);
        const hasPendingAc = dayChallans
          ? dayChallans.some(isChallanPendingAc)
          : Boolean(dateEntry?.hasPendingAc);
        const withinAgeCap = maxReverifyAgeDays == null || ageDays <= Number(maxReverifyAgeDays);
        if (hasPendingAc && withinAgeCap) {
          reasons.push('pending_ac');
        }
      }

      if (periodicFullDue) {
        reasons.push('periodic_full_reverify');
      }

      if (cliOptions.full) {
        reasons.push('cli_full');
      } else if (cliOptions.reverify) {
        reasons.push('cli_reverify');
      }
    }

    if (reasons.length > 0) {
      queuedDates.push(dateIso);
      reasonsByDate[dateIso] = reasons;
    } else {
      skippedDates.push(dateIso);
      reasonsByDate[dateIso] = hasExplicitCliRange ? ['outside_cli_scope'] : ['complete_verified'];
    }
  }

  return { queuedDates, skippedDates, reasonsByDate };
}

module.exports = {
  DEFAULT_SYNC_CONFIG,
  loadOrCreateSyncConfig,
  loadOrBootstrapScrapeState,
  saveScrapeStateAtomic,
  acquireScrapeLock,
  releaseScrapeLock,
  getIstClockParts,
  evaluateScheduledWindow,
  markSlotAttempted,
  selectTargetDates,
};
