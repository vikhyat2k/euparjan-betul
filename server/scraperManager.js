/* global process */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { loadSecretConfig } from './centerRegistryApi.js';

export const JOB_SCRIPTS = Object.freeze({
  slot: 'slot_scraper.js',
  recon: 'recon_scraper.js',
  kms_reports: 'kms_reports_scraper.js',
  transport: 'society_transport_scraper.js',
  push_render: 'push_to_render.js',
});

export const CYCLE_QUEUES = Object.freeze({
  full_cycle: Object.freeze(['recon', 'kms_reports', 'slot', 'transport']),
  fast_cycle: Object.freeze(['recon', 'kms_reports']),
});

export const VALID_TRANSPORT_MODES = new Set(['auto', 'date_filter', 'cumulative']);
export const VALID_CYCLE_TYPES = new Set(['fast_cycle', 'full_cycle']);
export const AUTH_REQUIRED_EXIT_CODE = 42;
export const MAX_LOG_LINES = 500;
export const MAX_LOG_LINE_LENGTH = 1000;
export const SCHEDULER_TICK_MS = 60 * 1000;
export const STOP_GRACE_MS = 5000;
export const DEFAULT_SCHEDULER = Object.freeze({
  enabled: false,
  intervalMinutes: 60,
  cycleType: 'fast_cycle',
  autoPushRender: true,
  quietHoursEnabled: false,
  quietStart: '23:30',
  quietEnd: '06:30',
});

export const CORE_OUTPUT_FILES = Object.freeze([
  'slot_raw.json',
  'pnd_live.json',
  'procurement_live.json',
  'kms_reports.json',
  'society_transport_db.json',
]);

const DASHBOARD_CHECK_URL = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/DistrictWelcomeReg.aspx';
const LEADING_TIME_PREFIX_REGEX = /^\[\d{1,2}:\d{2}:\d{2}\]\s+/;
const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseHhMmToMinutes(value, fallback) {
  const s = String(value || '').trim();
  const m = s.match(HH_MM_REGEX);
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

function normalizeHhMm(value, fallback) {
  const s = String(value || '').trim();
  return HH_MM_REGEX.test(s) ? s : fallback;
}

function getIstMinutesOfDay(timestampMs) {
  // IST is fixed UTC+05:30 (330 minutes, no DST)
  const istDate = new Date(timestampMs + 330 * 60 * 1000);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

export function isInQuietHours(schedulerCfg, timestampMs) {
  if (!schedulerCfg?.quietHoursEnabled) return false;
  const startMin = parseHhMmToMinutes(schedulerCfg.quietStart, null);
  const endMin = parseHhMmToMinutes(schedulerCfg.quietEnd, null);
  if (startMin === null || endMin === null || startMin === endMin) return false;
  const curMin = getIstMinutesOfDay(timestampMs);
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Overnight wraparound (e.g. 23:30 -> 06:30)
  return curMin >= startMin || curMin < endMin;
}

function computeQuietHoursExitMs(schedulerCfg, timestampMs) {
  if (!isInQuietHours(schedulerCfg, timestampMs)) return timestampMs;
  const endMin = parseHhMmToMinutes(schedulerCfg.quietEnd, 390);
  const curMin = getIstMinutesOfDay(timestampMs);
  let deltaMin = endMin - curMin;
  if (deltaMin <= 0) deltaMin += 24 * 60;
  return timestampMs + deltaMin * 60 * 1000;
}

export function parseProgressFromLine(line, currentProgress = null) {
  const text = String(line || '').trim();
  if (!text) return null;

  // Match e.g. "[3/13] [SloatbookingD Recovery] 59431074 (397/408)" or "Center 3/20"
  const bracketMatch = text.match(/^\[(\d{1,4})\/(\d{1,4})\]\s*(.*)$/);
  if (bracketMatch) {
    const current = Number(bracketMatch[1]);
    const total = Number(bracketMatch[2]);
    if (total > 0 && current >= 0 && current <= total) {
      return {
        current,
        total,
        label: bracketMatch[3].slice(0, 80) || `${current}/${total}`,
        percent: Math.min(100, Math.round((current / total) * 100)),
      };
    }
  }

  const centerMatch = text.match(/\b(?:center|society|phase)\s+(\d{1,4})\s*(?:\/|of)\s*(\d{1,4})\b/i);
  if (centerMatch) {
    const current = Number(centerMatch[1]);
    const total = Number(centerMatch[2]);
    if (total > 0 && current >= 0 && current <= total) {
      return {
        current,
        total,
        label: text.slice(0, 80),
        percent: Math.min(100, Math.round((current / total) * 100)),
      };
    }
  }

  const pageMatch = text.match(/\bpage\s+(\d{1,4})\s+of\s+(\d{1,4})\b/i);
  if (pageMatch && (!currentProgress || currentProgress.total <= 1)) {
    const current = Number(pageMatch[1]);
    const total = Number(pageMatch[2]);
    if (total > 0 && current >= 0 && current <= total) {
      return {
        current,
        total,
        label: `Page ${current} of ${total}`,
        percent: Math.min(100, Math.round((current / total) * 100)),
      };
    }
  }

  return null;
}

const BEARER_REGEX = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;

function isOwnKey(obj, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function clampIntervalMinutes(value, fallback = DEFAULT_SCHEDULER.intervalMinutes) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(15, Math.min(720, Math.round(num)));
}

function sanitizeScheduler(raw, base = DEFAULT_SCHEDULER) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : base.enabled,
    intervalMinutes: src.intervalMinutes !== undefined ? clampIntervalMinutes(src.intervalMinutes, base.intervalMinutes) : base.intervalMinutes,
    cycleType: VALID_CYCLE_TYPES.has(src.cycleType) ? src.cycleType : base.cycleType,
    autoPushRender: typeof src.autoPushRender === 'boolean' ? src.autoPushRender : base.autoPushRender,
    quietHoursEnabled: typeof src.quietHoursEnabled === 'boolean' ? src.quietHoursEnabled : base.quietHoursEnabled,
    quietStart: src.quietStart !== undefined ? normalizeHhMm(src.quietStart, base.quietStart) : base.quietStart,
    quietEnd: src.quietEnd !== undefined ? normalizeHhMm(src.quietEnd, base.quietEnd) : base.quietEnd,
  };
}

function writeJsonAtomic(filePath, payload) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp file cleanup error
    }
    throw err;
  }
}

export function createScraperManager({
  rootDir = process.cwd(),
  scraperDir = path.join(rootDir, 'scraper'),
  statePath = path.join(scraperDir, '.remote_state.json'),
  env = process.env,
  spawnFn = spawn,
  killTreeFn = null,
  fetchFn = globalThis.fetch,
  isAuthBridgeBusy = () => false,
  nowFn = () => Date.now(),
  hostnameFn = () => os.hostname(),
  platform = process.platform,
  nodeVersion = process.version,
  existsFn = fs.existsSync,
} = {}) {
  const outputDir = path.join(scraperDir, 'output');
  const sessionStatePath = path.join(outputDir, 'state.json');

  let state = 'idle';
  let currentJob = null;
  let activeRunId = null;
  let activeTrigger = null;
  let activeMode = null;
  let activeForceSlot = false;
  let isCycle = false;
  let startedAt = null;
  let remainingQueue = [];
  let pausedJob = null;
  let failedJobs = [];
  let succeededJobs = [];
  let notification = null;
  let scheduler = { ...DEFAULT_SCHEDULER };
  let lastRun = null;
  let lastPush = null;
  let lastScheduledRunAt = null;
  let progress = null;
  let lastSessionCheck = null;
  let resourceHistory = [];
  let activeResourceStats = null;
  let resourceSamplerTimer = null;

  const MAX_RESOURCE_HISTORY = 30;
  const RESOURCE_SAMPLE_MS = 5000;

  function sampleResources() {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const totalMemMb = Math.round(totalBytes / (1024 * 1024));
    const usedMemMb = Math.round(usedBytes / (1024 * 1024));
    const freeMemMb = Math.round(freeBytes / (1024 * 1024));
    const memUsedPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
    const load1Raw = Number(os.loadavg()?.[0] || 0);
    const load1 = Number.isFinite(load1Raw) ? Math.round(load1Raw * 100) / 100 : 0;
    const cpuCount = Math.max(1, os.cpus()?.length || 1);
    const serverRssMb = Math.round((process.memoryUsage?.().rss || 0) / (1024 * 1024));
    return {
      ts: new Date(nowFn()).toISOString(),
      load1,
      cpuCount,
      totalMemMb,
      usedMemMb,
      freeMemMb,
      memUsedPct,
      serverRssMb,
    };
  }

  function recordResourceSample() {
    const snap = sampleResources();
    if (activeResourceStats) {
      activeResourceStats.samples += 1;
      activeResourceStats.sumLoad1 += snap.load1;
      if (snap.usedMemMb > activeResourceStats.peakUsedMemMb) {
        activeResourceStats.peakUsedMemMb = snap.usedMemMb;
        activeResourceStats.peakMemUsedPct = snap.memUsedPct;
      }
      if (snap.load1 > activeResourceStats.peakLoad1) {
        activeResourceStats.peakLoad1 = snap.load1;
      }
      if (snap.serverRssMb > activeResourceStats.peakServerRssMb) {
        activeResourceStats.peakServerRssMb = snap.serverRssMb;
      }
    }
    return snap;
  }

  function stopResourceSampler() {
    if (resourceSamplerTimer) {
      clearInterval(resourceSamplerTimer);
      resourceSamplerTimer = null;
    }
  }

  function startResourceSampler() {
    stopResourceSampler();
    activeResourceStats = {
      samples: 0,
      sumLoad1: 0,
      peakUsedMemMb: 0,
      peakMemUsedPct: 0,
      peakLoad1: 0,
      peakServerRssMb: 0,
    };
    recordResourceSample();
    resourceSamplerTimer = setInterval(() => {
      if (isBusy()) recordResourceSample();
    }, RESOURCE_SAMPLE_MS);
    if (typeof resourceSamplerTimer.unref === 'function') {
      resourceSamplerTimer.unref();
    }
  }

  let activeChild = null;
  let stopRequested = false;
  let skipRequested = false;
  let authRequiredDetected = false;
  let killGraceTimer = null;
  let stopResolvers = [];

  const logBuffer = [];
  let lastSeq = 0;
  const extraSecrets = new Set();

  function loadPersistedState() {
    if (!statePath || !fs.existsSync(statePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return;
      scheduler = sanitizeScheduler(parsed.scheduler, DEFAULT_SCHEDULER);
      if (parsed.lastRun && typeof parsed.lastRun === 'object') {
        lastRun = parsed.lastRun;
      }
      if (parsed.lastPush && typeof parsed.lastPush === 'object') {
        lastPush = parsed.lastPush;
      }
      if (parsed.lastScheduledRunAt !== null && Number.isFinite(Number(parsed.lastScheduledRunAt))) {
        lastScheduledRunAt = Number(parsed.lastScheduledRunAt);
      }
      if (Array.isArray(parsed.resourceHistory)) {
        resourceHistory = parsed.resourceHistory.slice(-MAX_RESOURCE_HISTORY);
      }
    } catch {
      // Ignore malformed persisted state safely and fall back to defaults
    }
  }

  function persistState() {
    if (!statePath) return;
    try {
      writeJsonAtomic(statePath, {
        scheduler: { ...scheduler },
        lastRun,
        lastPush,
        lastScheduledRunAt,
        resourceHistory: resourceHistory.slice(-MAX_RESOURCE_HISTORY),
      });
    } catch (err) {
      pushLog('system', `Failed to persist remote state: ${err?.message || String(err)}`);
    }
  }

  function getSecretValues() {
    const secrets = loadSecretConfig({ rootDir, env });
    const list = [secrets.adminPin, secrets.syncSecret, ...extraSecrets].filter(
      (s) => typeof s === 'string' && s.length > 0,
    );
    // Deduplicate and mask longest strings first to avoid partial masking leaks
    return [...new Set(list)].sort((a, b) => b.length - a.length);
  }

  function redactWithSecrets(text, secretList) {
    let out = String(text ?? '').replace(BEARER_REGEX, '$1 [REDACTED]');
    for (const secret of secretList) {
      if (out.includes(secret)) {
        out = out.split(secret).join('[REDACTED]');
      }
    }
    return out;
  }

  function redactText(text) {
    return redactWithSecrets(text, getSecretValues());
  }

  function registerExtraSecret(secret) {
    if (typeof secret === 'string' && secret.length > 0) {
      extraSecrets.add(secret);
    }
  }

  function clearExtraSecrets() {
    extraSecrets.clear();
  }

  function pushLog(stream, rawText, secretList = null) {
    const secretsToScrub = secretList || getSecretValues();
    let cleaned = String(rawText ?? '');
    if (stream === 'stdout' || stream === 'stderr') {
      cleaned = cleaned.replace(LEADING_TIME_PREFIX_REGEX, '');
    }
    const redacted = redactWithSecrets(cleaned, secretsToScrub);
    const text = redacted.length > MAX_LOG_LINE_LENGTH
      ? `${redacted.slice(0, MAX_LOG_LINE_LENGTH)}...`
      : redacted;
    lastSeq += 1;
    logBuffer.push({
      seq: lastSeq,
      ts: new Date(nowFn()).toISOString(),
      stream,
      text,
    });
    if (logBuffer.length > MAX_LOG_LINES) {
      logBuffer.splice(0, logBuffer.length - MAX_LOG_LINES);
    }
  }

  function getCapabilities() {
    const secrets = loadSecretConfig({ rootDir, env });
    const remoteFlag = String(env.REMOTE_SCRAPER_ENABLED ?? '').trim().toLowerCase();
    const disabledExplicitly = remoteFlag === '0' || remoteFlag === 'false';
    const disabledOnRender = String(env.RENDER ?? '').trim().toLowerCase() === 'true' && remoteFlag !== '1';
    const enabled = !disabledExplicitly && !disabledOnRender;

    let disabledReason = null;
    if (disabledExplicitly) {
      disabledReason = 'Remote scraper disabled via REMOTE_SCRAPER_ENABLED=0.';
    } else if (disabledOnRender) {
      disabledReason = 'Scraper runs on your local/K20 Pro host — not on Render.';
    }

    const chromePath = String(env.CHROME_PATH || '').trim();
    const chromePathConfigured = Boolean(chromePath);
    let chromePathExists = false;
    if (chromePathConfigured) {
      try {
        chromePathExists = Boolean(existsFn(chromePath));
      } catch {
        chromePathExists = false;
      }
    }

    const isTermux = Boolean(
      env.TERMUX_VERSION ||
      (env.PREFIX && String(env.PREFIX).includes('com.termux')),
    );

    return {
      enabled,
      disabledReason,
      chromePathConfigured,
      chromePathExists,
      isTermux,
      platform,
      nodeVersion,
      renderSyncConfigured: Boolean(secrets.renderSyncConfigured),
    };
  }

  function getSessionMetadata() {
    try {
      const stat = fs.statSync(sessionStatePath);
      if (stat.isFile() && stat.size > 0) {
        return {
          hasStateFile: true,
          stateUpdatedAt: stat.mtime.toISOString(),
        };
      }
    } catch {
      // Missing or unreadable state.json
    }
    return {
      hasStateFile: false,
      stateUpdatedAt: null,
    };
  }

  function getOutputHealth() {
    let totalBytes = 0;
    let totalFiles = 0;
    let historyBytes = 0;
    let historyFiles = 0;
    const now = nowFn();

    try {
      if (fs.existsSync(outputDir)) {
        for (const name of fs.readdirSync(outputDir)) {
          if (name === 'state.json') continue;
          const full = path.join(outputDir, name);
          try {
            const st = fs.statSync(full);
            if (st.isFile()) {
              totalBytes += st.size;
              totalFiles += 1;
            }
          } catch {
            // Ignore unreadable file
          }
        }
        const historyDir = path.join(outputDir, 'history');
        if (fs.existsSync(historyDir)) {
          for (const name of fs.readdirSync(historyDir)) {
            if (name === 'state.json') continue;
            const full = path.join(historyDir, name);
            try {
              const st = fs.statSync(full);
              if (st.isFile()) {
                historyBytes += st.size;
                historyFiles += 1;
                totalBytes += st.size;
                totalFiles += 1;
              }
            } catch {
              // Ignore unreadable file
            }
          }
        }
      }
    } catch {
      // Ignore output directory inspection errors
    }

    const coreFiles = CORE_OUTPUT_FILES.map((name) => {
      const full = path.join(outputDir, name);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) {
          return {
            name,
            exists: true,
            sizeBytes: st.size,
            updatedAt: st.mtime.toISOString(),
            ageMinutes: Math.max(0, Math.round((now - st.mtimeMs) / 60000)),
          };
        }
      } catch {
        // File missing
      }
      return {
        name,
        exists: false,
        sizeBytes: 0,
        updatedAt: null,
        ageMinutes: null,
      };
    });

    return {
      totalBytes,
      totalFiles,
      historyBytes,
      historyFiles,
      coreFiles,
    };
  }

  function computeNextRunAt() {
    if (!scheduler.enabled || !getCapabilities().enabled) return null;
    if (state === 'paused_auth_required') return null;
    const now = nowFn();
    const intervalMs = scheduler.intervalMinutes * 60 * 1000;
    const baseDue = lastScheduledRunAt === null ? now : Math.max(now, lastScheduledRunAt + intervalMs);
    const adjusted = computeQuietHoursExitMs(scheduler, baseDue);
    return new Date(adjusted).toISOString();
  }

  function isBusy() {
    return state === 'running' || state === 'stopping';
  }

  function getStatus() {
    return {
      capabilities: getCapabilities(),
      state,
      currentJob,
      trigger: activeTrigger,
      startedAt,
      remainingQueue: [...remainingQueue],
      pausedJob,
      failedJobs: [...failedJobs],
      notification: notification ? { ...notification } : null,
      scheduler: { ...scheduler },
      nextRunAt: computeNextRunAt(),
      inQuietHours: isInQuietHours(scheduler, nowFn()),
      progress: progress ? { ...progress } : null,
      session: {
        ...getSessionMetadata(),
        lastCheck: lastSessionCheck ? { ...lastSessionCheck } : null,
      },
      outputHealth: getOutputHealth(),
      resources: {
        current: sampleResources(),
        history: resourceHistory.slice(-10).reverse(),
      },
      lastRun: lastRun ? { ...lastRun, failedJobs: [...(lastRun.failedJobs || [])] } : null,
      lastPush: lastPush ? { ...lastPush } : null,
      logCount: logBuffer.length,
    };
  }

  function getLogs(afterSeq = 0) {
    const parsedAfter = Number(afterSeq);
    const cursor = Number.isFinite(parsedAfter) ? parsedAfter : 0;
    const lines = cursor <= 0
      ? logBuffer.map((entry) => ({ ...entry }))
      : logBuffer.filter((entry) => entry.seq > cursor).map((entry) => ({ ...entry }));
    return {
      lines,
      nextSeq: lastSeq,
    };
  }

  function clearKillGraceTimer() {
    if (killGraceTimer) {
      clearTimeout(killGraceTimer);
      killGraceTimer = null;
    }
  }

  function flushStopResolvers() {
    if (stopResolvers.length === 0) return;
    const resolvers = stopResolvers;
    stopResolvers = [];
    for (const resolve of resolvers) {
      resolve({ ok: true, state });
    }
  }

  function buildJobArgs(jobId) {
    const args = [];
    if (jobId === 'transport') {
      if (activeMode) args.push(`--mode=${activeMode}`);
      if (activeTrigger === 'scheduled') args.push('--scheduled');
    } else if (jobId === 'slot') {
      if (activeTrigger !== 'scheduled' && activeForceSlot) args.push('--force');
    }
    return args;
  }

  function finalizeRun(finalState, errorMessage = null) {
    const finishedAt = new Date(nowFn()).toISOString();
    stopResourceSampler();
    if (activeResourceStats && activeRunId) {
      recordResourceSample();
      const startMs = startedAt ? new Date(startedAt).getTime() : nowFn();
      const endMs = new Date(finishedAt).getTime();
      const durationSec = Math.max(0, Math.round((endMs - startMs) / 1000));
      const avgLoad1 = activeResourceStats.samples > 0
        ? Math.round((activeResourceStats.sumLoad1 / activeResourceStats.samples) * 100) / 100
        : 0;
      resourceHistory.push({
        jobId: activeRunId,
        trigger: activeTrigger,
        state: finalState,
        startedAt,
        finishedAt,
        durationSec,
        peakUsedMemMb: activeResourceStats.peakUsedMemMb,
        peakMemUsedPct: activeResourceStats.peakMemUsedPct,
        peakServerRssMb: activeResourceStats.peakServerRssMb,
        peakLoad1: activeResourceStats.peakLoad1,
        avgLoad1,
        samples: activeResourceStats.samples,
      });
      if (resourceHistory.length > MAX_RESOURCE_HISTORY) {
        resourceHistory.splice(0, resourceHistory.length - MAX_RESOURCE_HISTORY);
      }
      activeResourceStats = null;
    }
    state = finalState;
    currentJob = null;
    progress = null;
    lastRun = {
      jobId: activeRunId,
      trigger: activeTrigger,
      state: finalState,
      startedAt,
      finishedAt,
      failedJobs: [...failedJobs],
      error: errorMessage,
    };
    persistState();
  }

  function spawnJob(jobId, { isAutoPush = false } = {}) {
    const scriptFile = JOB_SCRIPTS[jobId];
    const scriptPath = path.join(scraperDir, scriptFile);
    const args = isAutoPush ? [] : buildJobArgs(jobId);
    const childEnv = {
      ...env,
      TZ: env.TZ ? String(env.TZ) : 'Asia/Kolkata',
      EUPARJAN_NON_INTERACTIVE: '1',
      HEADLESS: env.HEADLESS ? String(env.HEADLESS) : 'true',
    };

    currentJob = jobId;
    progress = null;
    skipRequested = false;
    authRequiredDetected = false;

    pushLog('system', `Starting ${jobId} (${scriptFile}${args.length ? ` ${args.join(' ')}` : ''})`);

    let child;
    try {
      child = spawnFn(process.execPath, [scriptPath, ...args], {
        cwd: scraperDir,
        shell: false,
        env: childEnv,
      });
    } catch (err) {
      pushLog('system', `Failed to spawn ${jobId}: ${err?.message || String(err)}`);
      handleChildClose(jobId, 1, null, isAutoPush);
      return;
    }

    activeChild = child;
    let settled = false;
    let stdoutBuf = '';
    let stderrBuf = '';

    const processLines = (stream, chunk, isFinal = false) => {
      const secretsToScrub = getSecretValues();
      const prev = stream === 'stdout' ? stdoutBuf : stderrBuf;
      const combined = prev + (chunk ? chunk.toString('utf8') : '');
      const parts = combined.split(/\r?\n/);
      const tail = isFinal ? '' : parts.pop() || '';
      if (stream === 'stdout') {
        stdoutBuf = tail;
      } else {
        stderrBuf = tail;
      }
      for (const line of parts) {
        if (isFinal && line === '') continue;
        if (!isAutoPush && jobId !== 'push_render' && line.includes('[AUTH_REQUIRED]')) {
          authRequiredDetected = true;
        }
        if (stream === 'stdout') {
          const stripped = line.replace(LEADING_TIME_PREFIX_REGEX, '');
          const parsedProgress = parseProgressFromLine(stripped, progress);
          if (parsedProgress) {
            progress = {
              ...parsedProgress,
              updatedAt: new Date(nowFn()).toISOString(),
            };
          }
        }
        pushLog(stream, line, secretsToScrub);
      }
    };

    if (child.stdout) {
      child.stdout.on('data', (chunk) => processLines('stdout', chunk, false));
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => processLines('stderr', chunk, false));
    }

    const settle = (code, signal) => {
      if (settled) return;
      settled = true;
      clearKillGraceTimer();
      processLines('stdout', null, true);
      processLines('stderr', null, true);
      activeChild = null;
      handleChildClose(jobId, code, signal, isAutoPush);
    };

    child.on('error', (err) => {
      pushLog('system', `Process error in ${jobId}: ${err?.message || String(err)}`);
      settle(1, null);
    });

    child.on('close', (code, signal) => {
      settle(code, signal);
    });
  }

  function handleChildClose(jobId, code, signal, isAutoPush) {
    if (stopRequested) {
      stopRequested = false;
      skipRequested = false;
      remainingQueue = [];
      pausedJob = null;
      failedJobs = [];
      succeededJobs = [];
      notification = null;
      pushLog('system', `Job stopped (${jobId}, signal=${signal || 'none'}, code=${code ?? 'null'}).`);
      finalizeRun('idle', 'Stopped by user');
      flushStopResolvers();
      return;
    }

    if (skipRequested) {
      skipRequested = false;
      remainingQueue.shift();
      progress = null;
      pushLog('system', `Skipped phase ${jobId} by user.`);
      if (remainingQueue.length > 0) {
        state = 'running';
        spawnJob(remainingQueue[0]);
        return;
      }
      if (succeededJobs.length > 0 && scheduler.autoPushRender && getCapabilities().renderSyncConfigured) {
        pushLog('system', 'Auto-pushing outputs to Render...');
        spawnJob('push_render', { isAutoPush: true });
        return;
      }
      finalizeRun(failedJobs.length > 0 ? 'completed_with_warnings' : 'completed', null);
      return;
    }

    const exitCode = typeof code === 'number' ? code : 1;

    if (isAutoPush || jobId === 'push_render') {
      const pushAt = new Date(nowFn()).toISOString();
      if (exitCode === 0) {
        lastPush = { status: 'ok', at: pushAt, trigger: activeTrigger, error: null, sourceHost: hostnameFn() };
        pushLog('system', 'Render sync push completed successfully.');
      } else {
        lastPush = {
          status: 'error',
          at: pushAt,
          trigger: activeTrigger,
          error: `push_to_render.js exited with code ${exitCode}`,
          sourceHost: hostnameFn(),
        };
        pushLog('system', `WARNING: Render sync push failed (exit code ${exitCode}).`);
      }

      if (isAutoPush) {
        const finalState = (failedJobs.length > 0 || exitCode !== 0) ? 'completed_with_warnings' : 'completed';
        const parts = [];
        if (failedJobs.length > 0) parts.push(`Failed phase(s): ${failedJobs.join(', ')}`);
        if (exitCode !== 0) parts.push(lastPush.error);
        finalizeRun(finalState, parts.length > 0 ? parts.join('; ') : null);
        return;
      }

      remainingQueue.shift();
      finalizeRun(exitCode === 0 ? 'completed' : 'error', exitCode === 0 ? null : lastPush.error);
      return;
    }

    // Auth expiry halts the queue immediately, keeping the failed job at the head of remainingQueue.
    if (exitCode === AUTH_REQUIRED_EXIT_CODE || authRequiredDetected) {
      const msg = `Portal login/CAPTCHA required during ${jobId}. Re-authenticate and click Resume.`;
      pausedJob = jobId;
      notification = {
        type: 'auth_required',
        message: msg,
        at: new Date(nowFn()).toISOString(),
      };
      pushLog('system', `[AUTH_REQUIRED] ${msg}`);
      finalizeRun('paused_auth_required', msg);
      return;
    }

    // Non-auth completion: advance queue past this job.
    remainingQueue.shift();
    if (exitCode === 0) {
      succeededJobs.push(jobId);
      pushLog('system', `Phase ${jobId} completed.`);
    } else {
      failedJobs.push(jobId);
      pushLog('system', `WARNING: Phase ${jobId} failed (exit code ${exitCode}). Continuing remaining queue.`);
    }

    if (remainingQueue.length > 0) {
      spawnJob(remainingQueue[0]);
      return;
    }

    // All queued phases finished.
    if (succeededJobs.length > 0 && scheduler.autoPushRender && getCapabilities().renderSyncConfigured) {
      pushLog('system', 'Auto-pushing outputs to Render...');
      spawnJob('push_render', { isAutoPush: true });
      return;
    }

    if (failedJobs.length > 0) {
      const finalState = (isCycle && succeededJobs.length > 0) ? 'completed_with_warnings' : 'error';
      finalizeRun(finalState, `Failed phase(s): ${failedJobs.join(', ')}`);
      return;
    }

    finalizeRun('completed', null);
  }

  function start(jobId, opts = {}) {
    const caps = getCapabilities();
    if (!caps.enabled) {
      return {
        ok: false,
        statusCode: 503,
        error: caps.disabledReason || 'Remote scraper disabled on this host.',
        state,
      };
    }

    const isSingleJob = isOwnKey(JOB_SCRIPTS, jobId);
    const isCycleJob = isOwnKey(CYCLE_QUEUES, jobId);
    if (!isSingleJob && !isCycleJob) {
      return {
        ok: false,
        statusCode: 400,
        error: `Unknown jobId: ${String(jobId)}`,
        state,
      };
    }

    let normalizedMode = null;
    if (opts.mode !== undefined && opts.mode !== null && opts.mode !== '') {
      const candidate = typeof opts.mode === 'string' ? opts.mode.trim().toLowerCase() : '';
      if (!VALID_TRANSPORT_MODES.has(candidate)) {
        return {
          ok: false,
          statusCode: 400,
          error: `Invalid transport mode: ${String(opts.mode)}`,
          state,
        };
      }
      normalizedMode = candidate;
    }

    if (isBusy()) {
      return {
        ok: false,
        statusCode: 409,
        error: 'A scraper job is already running.',
        state,
      };
    }

    if (isAuthBridgeBusy()) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Auth bridge is currently active. Complete or cancel login first.',
        state,
      };
    }

    activeRunId = jobId;
    activeTrigger = opts.trigger === 'scheduled' ? 'scheduled' : 'manual';
    activeMode = normalizedMode;
    activeForceSlot = Boolean(opts.forceSlot);
    isCycle = isCycleJob;
    startedAt = new Date(nowFn()).toISOString();
    remainingQueue = isCycleJob ? [...CYCLE_QUEUES[jobId]] : [jobId];
    pausedJob = null;
    failedJobs = [];
    succeededJobs = [];
    notification = null;
    stopRequested = false;
    state = 'running';
    startResourceSampler();

    spawnJob(remainingQueue[0]);
    return { ok: true, state };
  }

  function resume() {
    const caps = getCapabilities();
    if (!caps.enabled) {
      return {
        ok: false,
        statusCode: 503,
        error: caps.disabledReason || 'Remote scraper disabled on this host.',
        state,
      };
    }

    if (isBusy()) {
      return {
        ok: false,
        statusCode: 409,
        error: 'A scraper job is already running.',
        state,
      };
    }

    if (isAuthBridgeBusy()) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Auth bridge is currently active. Complete or cancel login first.',
        state,
      };
    }

    if (state === 'paused_auth_required' && (remainingQueue.length > 0 || pausedJob)) {
      const queue = remainingQueue.length > 0 ? [...remainingQueue] : [pausedJob];
      remainingQueue = queue;
      pausedJob = null;
      notification = null;
      stopRequested = false;
      state = 'running';
      spawnJob(remainingQueue[0]);
      return { ok: true, state };
    }

    if (failedJobs.length > 0) {
      const retryQueue = [...failedJobs];
      failedJobs = [];
      succeededJobs = [];
      remainingQueue = retryQueue;
      pausedJob = null;
      notification = null;
      stopRequested = false;
      isCycle = retryQueue.length > 1;
      startedAt = new Date(nowFn()).toISOString();
      state = 'running';
      spawnJob(remainingQueue[0]);
      return { ok: true, state };
    }

    return {
      ok: false,
      statusCode: 409,
      error: 'No paused queue or failed jobs to resume.',
      state,
    };
  }

  function terminateChild(child) {
    const pid = child?.pid;
    if (killTreeFn) {
      try {
        killTreeFn(pid, child);
      } catch {
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore kill error on already-exited child
        }
      }
      return;
    }

    if (platform === 'win32' && spawnFn === spawn && Number.isInteger(pid) && pid > 0) {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err) => {
        if (err) {
          try {
            child.kill();
          } catch {
            // Ignore fallback kill error
          }
        }
      });
      return;
    }

    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore kill error on already-exited child
    }

    clearKillGraceTimer();
    killGraceTimer = setTimeout(() => {
      killGraceTimer = null;
      if (activeChild === child) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore SIGKILL error on already-exited child
        }
      }
    }, STOP_GRACE_MS);
    if (typeof killGraceTimer.unref === 'function') {
      killGraceTimer.unref();
    }
  }

  function stop() {
    if (!activeChild) {
      remainingQueue = [];
      pausedJob = null;
      stopRequested = false;
      if (state === 'paused_auth_required') {
        notification = null;
        failedJobs = [];
        succeededJobs = [];
        pushLog('system', 'Paused queue cleared by user.');
        finalizeRun('idle', 'Stopped by user');
      }
      return Promise.resolve({ ok: true, state });
    }

    if (stopRequested) {
      return new Promise((resolve) => {
        stopResolvers.push(resolve);
      });
    }

    stopRequested = true;
    state = 'stopping';
    remainingQueue = [];
    pausedJob = null;
    pushLog('system', `Stopping active job (${currentJob || 'unknown'})...`);

    const childToStop = activeChild;
    const promise = new Promise((resolve) => {
      stopResolvers.push(resolve);
    });
    terminateChild(childToStop);
    return promise;
  }

  function skipCurrent() {
    if (!activeChild || state !== 'running') {
      return {
        ok: false,
        statusCode: 409,
        error: 'No active running job to skip.',
        state,
      };
    }
    if (remainingQueue.length <= 1) {
      return {
        ok: false,
        statusCode: 409,
        error: 'No next phase in queue to skip to. Use Stop instead.',
        state,
      };
    }
    if (skipRequested || stopRequested) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Skip or stop is already in progress.',
        state,
      };
    }

    skipRequested = true;
    pushLog('system', `Skipping active phase (${currentJob})...`);
    terminateChild(activeChild);
    return { ok: true, state, skippedJob: currentJob, nextJob: remainingQueue[1] };
  }

  async function checkSession() {
    const checkedAt = new Date(nowFn()).toISOString();
    const meta = getSessionMetadata();
    if (!meta.hasStateFile) {
      lastSessionCheck = {
        status: 'missing',
        checkedAt,
        message: 'No saved session (state.json) found. Please log in.',
      };
      return { ok: true, ...lastSessionCheck };
    }

    let cookieHeader = '';
    try {
      const storage = JSON.parse(fs.readFileSync(sessionStatePath, 'utf8'));
      const cookies = Array.isArray(storage?.cookies) ? storage.cookies : [];
      const matching = cookies.filter((c) => {
        if (!c || typeof c.name !== 'string' || typeof c.value !== 'string') return false;
        const domain = String(c.domain || '').replace(/^\./, '').toLowerCase();
        return !domain || domain === 'mpeuparjan.mp.gov.in' || domain.endsWith('.mpeuparjan.mp.gov.in');
      });
      if (matching.length === 0) {
        lastSessionCheck = {
          status: 'expired',
          checkedAt,
          message: 'Saved session contains no portal cookies. Please log in again.',
        };
        return { ok: true, ...lastSessionCheck };
      }
      cookieHeader = matching.map((c) => `${c.name}=${c.value}`).join('; ');
    } catch {
      lastSessionCheck = {
        status: 'expired',
        checkedAt,
        message: 'Saved session file could not be read. Please log in again.',
      };
      return { ok: true, ...lastSessionCheck };
    }

    try {
      const res = await fetchFn(DASHBOARD_CHECK_URL, {
        method: 'GET',
        redirect: 'manual',
        headers: { Cookie: cookieHeader },
        signal: AbortSignal.timeout(10000),
      });
      const location = String(res.headers?.get?.('location') || '');
      const isLoginRedirect =
        (res.status >= 300 && res.status < 400 && /DistrictLogin\.aspx|MainPage\.aspx/i.test(location)) ||
        res.status === 401 ||
        res.status === 403;
      if (isLoginRedirect) {
        lastSessionCheck = {
          status: 'expired',
          checkedAt,
          message: 'Portal session expired. Open Login & CAPTCHA to re-authenticate.',
        };
      } else if (res.status >= 200 && res.status < 400) {
        lastSessionCheck = {
          status: 'active',
          checkedAt,
          message: 'Portal session is active.',
        };
      } else {
        lastSessionCheck = {
          status: 'unreachable',
          checkedAt,
          message: `Portal returned HTTP ${res.status}.`,
        };
      }
    } catch {
      lastSessionCheck = {
        status: 'unreachable',
        checkedAt,
        message: 'Portal unreachable right now (timeout or network error).',
      };
    }

    return { ok: true, ...lastSessionCheck };
  }

  function updateScheduler(patch = {}) {
    scheduler = sanitizeScheduler({ ...scheduler, ...patch }, scheduler);
    persistState();
    return { ok: true, scheduler: { ...scheduler } };
  }

  function onAuthenticated() {
    if (notification?.type === 'auth_required') {
      notification = null;
      pushLog('system', 'Portal session authenticated. Ready to resume paused tasks.');
    }
  }

  function tickScheduler() {
    if (!scheduler.enabled) return { started: false, reason: 'disabled' };
    if (!getCapabilities().enabled) return { started: false, reason: 'host_disabled' };
    if (isBusy()) return { started: false, reason: 'busy' };
    if (state === 'paused_auth_required') return { started: false, reason: 'paused_auth_required' };
    if (isAuthBridgeBusy()) return { started: false, reason: 'auth_bridge_busy' };

    const now = nowFn();
    if (isInQuietHours(scheduler, now)) return { started: false, reason: 'quiet_hours' };
    const intervalMs = scheduler.intervalMinutes * 60 * 1000;
    if (lastScheduledRunAt !== null && now - lastScheduledRunAt < intervalMs) {
      return { started: false, reason: 'not_due' };
    }

    lastScheduledRunAt = now;
    persistState();
    const res = start(scheduler.cycleType, { trigger: 'scheduled' });
    return { started: res.ok, ...res };
  }

  loadPersistedState();

  const schedulerTimer = setInterval(() => {
    tickScheduler();
  }, SCHEDULER_TICK_MS);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }

  async function shutdown() {
    clearInterval(schedulerTimer);
    stopResourceSampler();
    clearKillGraceTimer();
    if (activeChild) {
      await stop();
    }
  }

  return {
    getCapabilities,
    getStatus,
    getLogs,
    start,
    stop,
    skipCurrent,
    resume,
    checkSession,
    updateScheduler,
    onAuthenticated,
    isBusy,
    redactText,
    registerExtraSecret,
    clearExtraSecrets,
    tickScheduler,
    shutdown,
  };
}
