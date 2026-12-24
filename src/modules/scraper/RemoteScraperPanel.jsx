import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Cpu,
  Lock,
  Unlock,
  Play,
  Square,
  RotateCcw,
  RefreshCw,
  UploadCloud,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Terminal,
  Copy,
  Check,
  CalendarClock,
  ShieldAlert,
  Info,
  Loader2,
  Zap,
  Layers,
} from 'lucide-react';
import {
  getStoredPin,
  setStoredPin,
  clearStoredPin,
  fetchScraperControlStatus,
  fetchScraperLogs,
  startScraperJob,
  stopScraperJob,
  resumeScraperJob,
  triggerPushRender,
  saveSchedulerConfig,
  fetchAuthState,
  startAuthSession,
} from './scraperApiClient.js';
import { CaptchaLoginModal } from './CaptchaLoginModal.jsx';

const STATE_META = {
  idle: { label: 'Idle', badge: 'bg-slate-200/80 text-slate-700 border-slate-300' },
  running: { label: 'Running', badge: 'bg-blue-100 text-blue-800 border-blue-300' },
  stopping: { label: 'Stopping', badge: 'bg-amber-100 text-amber-800 border-amber-300' },
  paused_auth_required: { label: 'Paused — Login Required', badge: 'bg-amber-100 text-amber-900 border-amber-400' },
  completed: { label: 'Completed', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  completed_with_warnings: { label: 'Completed w/ Warnings', badge: 'bg-orange-100 text-orange-800 border-orange-300' },
  error: { label: 'Error', badge: 'bg-red-100 text-red-800 border-red-300' },
};

const INTERVAL_OPTIONS = [30, 60, 90, 120, 240];

const INDIVIDUAL_JOBS = [
  {
    id: 'slot',
    titleHindi: 'स्लॉट बुकिंग',
    titleEnglish: 'Slot Booking',
    description: 'Slot threshold & daily booking summary scraper',
  },
  {
    id: 'recon',
    titleHindi: 'PND एवं खरीदी',
    titleEnglish: 'PND & Procurement',
    description: 'Live procurement & PND reconciliation report scraper',
  },
  {
    id: 'kms_reports',
    titleHindi: 'KMS रिपोर्ट्स',
    titleEnglish: 'KMS Reports',
    description: 'KMS summary, bag analysis & JIT payment scraper',
  },
  {
    id: 'transport',
    titleHindi: 'समिति परिवहन',
    titleEnglish: 'Society Transport',
    description: 'Society transport, truck challan & AC note scraper',
  },
];

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatElapsed(startedAt, nowMs) {
  if (!startedAt) return '00:00';
  const start = new Date(startedAt).getTime();
  if (!Number.isFinite(start)) return '00:00';
  const secs = Math.max(0, Math.floor((nowMs - start) / 1000));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function RemoteScraperPanel() {
  const [pin, setPin] = useState(() => getStoredPin());
  const [pinInput, setPinInput] = useState('');
  const [gateError, setGateError] = useState('');
  const [serverError, setServerError] = useState('');
  const [actionMessage, setActionMessage] = useState(null);

  const [status, setStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const [forceSlot, setForceSlot] = useState(false);
  const [transportMode, setTransportMode] = useState('auto');

  const [schedulerDraft, setSchedulerDraft] = useState({
    enabled: false,
    intervalMinutes: 60,
    cycleType: 'fast_cycle',
    autoPushRender: true,
  });
  const schedulerHydratedRef = useRef(false);
  const [savingScheduler, setSavingScheduler] = useState(false);

  const [logs, setLogs] = useState([]);
  const logSeqRef = useRef(0);
  const logContainerRef = useRef(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copiedLogs, setCopiedLogs] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalState, setAuthModalState] = useState(null);
  const [openingAuth, setOpeningAuth] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const handleUnauthorized = useCallback((msg) => {
    clearStoredPin();
    setPin('');
    setStatus(null);
    setLogs([]);
    logSeqRef.current = 0;
    schedulerHydratedRef.current = false;
    setAuthModalOpen(false);
    setAuthModalState(null);
    setServerError('');
    setActionMessage(null);
    setGateError(msg || 'Invalid or expired Admin PIN.');
  }, []);

  const handleLock = useCallback(() => {
    clearStoredPin();
    setPin('');
    setPinInput('');
    setStatus(null);
    setLogs([]);
    logSeqRef.current = 0;
    schedulerHydratedRef.current = false;
    setAuthModalOpen(false);
    setAuthModalState(null);
    setGateError('');
    setServerError('');
    setActionMessage(null);
  }, []);

  const loadStatus = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingStatus(true);
    try {
      const data = await fetchScraperControlStatus();
      setStatus(data);
      setServerError('');
      setGateError('');
      if (data?.scheduler && !schedulerHydratedRef.current) {
        schedulerHydratedRef.current = true;
        setSchedulerDraft({
          enabled: Boolean(data.scheduler.enabled),
          intervalMinutes: Number(data.scheduler.intervalMinutes) || 60,
          cycleType: data.scheduler.cycleType || 'fast_cycle',
          autoPushRender: data.scheduler.autoPushRender !== false,
        });
      }
      return data;
    } catch (err) {
      if (err?.status === 401) {
        handleUnauthorized(err.message);
      } else if (err?.status === 503) {
        setServerError(err.message || 'Authorization secret not configured on server.');
      } else {
        setServerError(err?.message || 'Unable to reach scraper control API.');
      }
      return null;
    } finally {
      if (!silent) setLoadingStatus(false);
    }
  }, [handleUnauthorized]);

  const loadLogs = useCallback(async () => {
    try {
      const data = await fetchScraperLogs(logSeqRef.current);
      const incoming = Array.isArray(data?.lines) ? data.lines : [];
      if (typeof data?.nextSeq === 'number' && data.nextSeq < logSeqRef.current) {
        // Server buffer restarted; replace from 0 next tick
        logSeqRef.current = 0;
        setLogs(incoming);
        return;
      }
      if (incoming.length > 0) {
        setLogs((prev) => {
          const merged = [...prev, ...incoming];
          return merged.length > 500 ? merged.slice(merged.length - 500) : merged;
        });
      }
      if (typeof data?.nextSeq === 'number') {
        logSeqRef.current = Math.max(logSeqRef.current, data.nextSeq);
      }
    } catch (err) {
      if (err?.status === 401) {
        handleUnauthorized(err.message);
      }
    }
  }, [handleUnauthorized]);

  // Initial fetch only when unlocked PIN is present (zero unauthenticated calls on mount)
  useEffect(() => {
    if (!pin) return;
    loadStatus({ silent: false });
    loadLogs();
  }, [pin, loadStatus, loadLogs]);

  const currentState = status?.state || 'idle';
  const isActiveRun = currentState === 'running' || currentState === 'stopping';
  const pollIntervalMs = isActiveRun ? 2000 : 10000;

  // Poll status & logs while unlocked and tab visible
  useEffect(() => {
    if (!pin) return;
    const poll = () => {
      if (document.visibilityState !== 'visible') return;
      loadStatus({ silent: true });
      loadLogs();
    };
    const timer = setInterval(poll, pollIntervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pin, pollIntervalMs, loadStatus, loadLogs]);

  // Elapsed timer while a run is active
  useEffect(() => {
    if (!isActiveRun || !status?.startedAt) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isActiveRun, status?.startedAt]);

  // Auto-scroll log viewer
  useEffect(() => {
    if (!autoScroll || !logContainerRef.current) return;
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [logs, autoScroll]);

  const handleUnlockSubmit = async (e) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!cleaned) {
      setGateError('Please enter the Admin PIN.');
      return;
    }
    setGateError('');
    setServerError('');
    setStoredPin(cleaned);
    setPinInput('');
    setPin(cleaned);
  };

  const runAction = async (fn, successMsg) => {
    setActionBusy(true);
    setActionMessage(null);
    try {
      await fn();
      if (successMsg) {
        setActionMessage({ type: 'ok', text: successMsg });
      }
      await loadStatus({ silent: true });
      await loadLogs();
    } catch (err) {
      if (err?.status === 401) {
        handleUnauthorized(err.message);
        return;
      }
      setActionMessage({ type: 'error', text: err?.message || 'Action failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartJob = (jobId) => {
    const opts = {};
    if (jobId === 'slot' || jobId === 'full_cycle') {
      opts.forceSlot = forceSlot;
    }
    if (jobId === 'transport') {
      opts.mode = transportMode;
    }
    return runAction(() => startScraperJob(jobId, opts), `Started ${jobId}.`);
  };

  const handleStop = () => runAction(() => stopScraperJob(), 'Stop signal sent.');
  const handleResume = () => runAction(() => resumeScraperJob(), 'Resuming paused / failed queue.');
  const handlePushRender = () => runAction(() => triggerPushRender(), 'Started Render sync push.');

  const handleSaveScheduler = async () => {
    setSavingScheduler(true);
    setActionMessage(null);
    try {
      const res = await saveSchedulerConfig(schedulerDraft);
      if (res?.scheduler) {
        setSchedulerDraft({
          enabled: Boolean(res.scheduler.enabled),
          intervalMinutes: Number(res.scheduler.intervalMinutes) || 60,
          cycleType: res.scheduler.cycleType || 'fast_cycle',
          autoPushRender: res.scheduler.autoPushRender !== false,
        });
      }
      setActionMessage({ type: 'ok', text: 'Scheduler settings saved.' });
      await loadStatus({ silent: true });
    } catch (err) {
      if (err?.status === 401) {
        handleUnauthorized(err.message);
        return;
      }
      setActionMessage({ type: 'error', text: err?.message || 'Failed to save scheduler settings.' });
    } finally {
      setSavingScheduler(false);
    }
  };

  const handleOpenAuthModal = async () => {
    setOpeningAuth(true);
    setActionMessage(null);
    try {
      let stateData = null;
      if (status?.authBridge?.state === 'awaiting_input') {
        stateData = await fetchAuthState();
      }
      if (!stateData || stateData.state !== 'awaiting_input' || !stateData.captchaImageDataUrl) {
        stateData = await startAuthSession();
      }
      setAuthModalState(stateData);
      setAuthModalOpen(true);
    } catch (err) {
      if (err?.status === 401) {
        handleUnauthorized(err.message);
        return;
      }
      setActionMessage({ type: 'error', text: err?.message || 'Failed to open portal login session.' });
    } finally {
      setOpeningAuth(false);
    }
  };

  const handleAuthenticated = async () => {
    setAuthModalOpen(false);
    setAuthModalState(null);
    setActionMessage({
      type: 'ok',
      text: 'Portal session authenticated and saved. You can now run or resume scraper jobs.',
    });
    await loadStatus({ silent: true });
    await loadLogs();
  };

  const handleCopyLogs = async () => {
    const text = logs.map((l) => `[${l.ts}] [${l.stream}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1800);
    } catch {
      setActionMessage({ type: 'error', text: 'Clipboard write failed.' });
    }
  };

  // PIN Unlock Gate (zero API calls when !pin)
  if (!pin) {
    return (
      <div className="max-w-md mx-auto mt-10">
        <div className="surface p-7 text-center">
          <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-navy-800 to-navy-950 text-wheat-400 flex items-center justify-center shadow-lg">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold font-family-devanagari text-[var(--soft-text)]">
            रिमोट स्क्रैपर नियंत्रण
          </h2>
          <p className="text-xs text-[var(--soft-muted)] mt-1 mb-5">
            Remote Scraper Control — Enter Admin PIN to unlock
          </p>

          {gateError && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-left text-xs text-red-700">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{gateError}</span>
            </div>
          )}

          <form onSubmit={handleUnlockSubmit} className="space-y-3 text-left" autoComplete="off">
            <div>
              <label htmlFor="admin-pin-input" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
                Admin PIN / एडमिन पिन
              </label>
              <input
                id="admin-pin-input"
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                autoComplete="off"
                placeholder="Enter ADMIN_PIN"
                className="w-full rounded-xl px-3.5 py-2.5 text-sm bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 transition-colors shadow-sm"
            >
              <Unlock className="w-4 h-4" />
              Unlock Control Panel
            </button>
          </form>

          <p className="text-[11px] text-[var(--soft-muted)] mt-4">
            PIN is kept in <code className="font-mono">sessionStorage</code> only and clears when you lock or close this tab.
          </p>
        </div>
      </div>
    );
  }

  const caps = status?.capabilities || null;
  const scraperEnabled = caps ? Boolean(caps.enabled) : true;
  const renderSyncConfigured = Boolean(caps?.renderSyncConfigured);
  const stateMeta = STATE_META[currentState] || STATE_META.idle;
  const showAuthBanner =
    currentState === 'paused_auth_required' || status?.notification?.type === 'auth_required';
  const failedJobs = Array.isArray(status?.failedJobs) ? status.failedJobs : [];
  const remainingQueue = Array.isArray(status?.remainingQueue) ? status.remainingQueue : [];
  const canRetryFailed =
    scraperEnabled &&
    !isActiveRun &&
    currentState !== 'paused_auth_required' &&
    failedJobs.length > 0;
  const canResume = scraperEnabled && !isActiveRun && currentState === 'paused_auth_required';
  const sessionInfo = status?.session || {};
  const lastPush = status?.lastPush || null;
  const lastRun = status?.lastRun || null;

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-8">
      {/* Server 503 / Error banner */}
      {serverError && (
        <div className="rounded-2xl border border-red-300 bg-red-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-800">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <span className="break-words">{serverError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadStatus({ silent: false })}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-red-200 hover:bg-red-100"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-700 text-white hover:bg-red-800"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock
            </button>
          </div>
        </div>
      )}

      {/* Host disabled info card (e.g. Render public host) */}
      {caps && !caps.enabled && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 px-5 py-4 flex items-start gap-3 text-blue-900">
          <Info className="w-5 h-5 shrink-0 mt-0.5 text-blue-600" />
          <div className="space-y-1 text-xs leading-relaxed">
            <div className="font-bold text-sm font-family-devanagari">
              स्क्रैपिंग केवल K20 Pro / लोकल लैपटॉप होस्ट पर उपलब्ध है
            </div>
            <p>
              {caps.disabledReason || 'Scraper runs on your K20 Pro / local laptop host — not on Render.'}
            </p>
            <p className="text-blue-700">
              Use your K20 Pro or local server URL to start jobs, open portal CAPTCHA login, or schedule auto-sync.
            </p>
          </div>
        </div>
      )}

      {/* Prominent auth_required banner */}
      {showAuthBanner && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-amber-950 font-family-devanagari">
                पोर्टल लॉगिन / CAPTCHA आवश्यक है (Queue Paused)
              </div>
              <p className="text-xs text-amber-900 mt-0.5 break-words">
                {status?.notification?.message ||
                  `Session expired${status?.pausedJob ? ` during ${status.pausedJob}` : ''}. Authenticate manually and resume the queue.`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenAuthModal}
              disabled={!scraperEnabled || isActiveRun || openingAuth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 shadow-sm"
            >
              {openingAuth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              Open Login & CAPTCHA
            </button>
            <button
              type="button"
              onClick={handleResume}
              disabled={!canResume || actionBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-amber-950 bg-white border border-amber-400 hover:bg-amber-100 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Resume Queue
            </button>
          </div>
        </div>
      )}

      {/* Action feedback toast */}
      {actionMessage && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 border ${
            actionMessage.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span className="flex items-center gap-2">
            {actionMessage.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {actionMessage.text}
          </span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-xs underline opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status Banner */}
      <section className="surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <Cpu className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-bold font-family-devanagari">
                स्क्रैपर नियंत्रण स्थिति
              </h2>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${stateMeta.badge}`}>
                {isActiveRun && <span className="w-2 h-2 rounded-full bg-current animate-pulse" />}
                {stateMeta.label}
              </span>
              {loadingStatus && <Loader2 className="w-4 h-4 animate-spin text-[var(--soft-muted)]" />}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--soft-muted)]">
              <span>
                Active job:{' '}
                <strong className="text-[var(--soft-text)] font-mono">
                  {status?.currentJob || 'none'}
                </strong>
              </span>
              {status?.trigger && (
                <span>
                  Trigger:{' '}
                  <strong className="text-[var(--soft-text)]">{status.trigger}</strong>
                </span>
              )}
              {(isActiveRun || status?.startedAt) && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Elapsed:{' '}
                  <strong className="text-[var(--soft-text)] font-mono tabular-nums">
                    {formatElapsed(status?.startedAt, nowMs)}
                  </strong>
                </span>
              )}
              {remainingQueue.length > 0 && (
                <span>
                  Queue:{' '}
                  <strong className="text-[var(--soft-text)] font-mono">
                    {remainingQueue.join(' → ')}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Primary Top Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {isActiveRun && (
              <button
                type="button"
                onClick={handleStop}
                disabled={actionBusy || currentState === 'stopping'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 shadow-sm"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </button>
            )}
            {canResume && (
              <button
                type="button"
                onClick={handleResume}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                Resume
              </button>
            )}
            {canRetryFailed && (
              <button
                type="button"
                onClick={handleResume}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 shadow-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Failed ({failedJobs.length})
              </button>
            )}
            <button
              type="button"
              onClick={handlePushRender}
              disabled={!scraperEnabled || !renderSyncConfigured || isActiveRun || actionBusy}
              title={!renderSyncConfigured ? 'RENDER_URL / SYNC_SECRET not configured' : 'Push latest scraper outputs to Render'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-sm"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Push to Render
            </button>
            <button
              type="button"
              onClick={handleOpenAuthModal}
              disabled={!scraperEnabled || isActiveRun || openingAuth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-sm"
            >
              {openingAuth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              Open Login & CAPTCHA
            </button>
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock
            </button>
          </div>
        </div>

        {/* Metadata Wells */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          <div className="well p-3 text-xs">
            <div className="font-semibold text-[var(--soft-muted)] mb-1">Portal Session (state.json)</div>
            <div className="flex items-center gap-1.5 font-semibold">
              <span
                className={`w-2 h-2 rounded-full ${
                  sessionInfo.hasStateFile ? 'bg-emerald-500' : 'bg-red-400'
                }`}
              />
              <span>{sessionInfo.hasStateFile ? 'Session file present' : 'No saved session'}</span>
            </div>
            <div className="text-[11px] text-[var(--soft-muted)] mt-0.5">
              Updated: {formatDateTime(sessionInfo.stateUpdatedAt)}
            </div>
          </div>

          <div className="well p-3 text-xs">
            <div className="font-semibold text-[var(--soft-muted)] mb-1">Last Render Push</div>
            {lastPush ? (
              <>
                <div className="font-semibold flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      lastPush.status === 'ok' ? 'bg-emerald-500' : 'bg-red-500'
                    }`}
                  />
                  <span className="uppercase">{lastPush.status}</span>
                  {lastPush.sourceHost && (
                    <span className="text-[11px] font-normal text-[var(--soft-muted)]">
                      ({lastPush.sourceHost})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[var(--soft-muted)] mt-0.5">
                  {formatDateTime(lastPush.at)}
                </div>
                {lastPush.error && (
                  <div className="text-[11px] text-red-600 mt-0.5 break-words">{lastPush.error}</div>
                )}
              </>
            ) : (
              <div className="text-[var(--soft-muted)]">No Render push recorded yet</div>
            )}
          </div>

          <div className="well p-3 text-xs">
            <div className="font-semibold text-[var(--soft-muted)] mb-1">Last Run Summary</div>
            {lastRun ? (
              <>
                <div className="font-semibold truncate">
                  {lastRun.jobId || lastRun.state || lastRun.status || '—'}{' '}
                  <span className="text-[11px] font-normal text-[var(--soft-muted)]">
                    ({lastRun.state || lastRun.status || '—'})
                  </span>
                </div>
                <div className="text-[11px] text-[var(--soft-muted)] mt-0.5">
                  {formatDateTime(lastRun.finishedAt || lastRun.endedAt || lastRun.startedAt)}
                </div>
                {lastRun.error && (
                  <div className="text-[11px] text-red-600 mt-0.5 break-words" title={lastRun.error}>
                    {lastRun.error}
                  </div>
                )}
              </>
            ) : (
              <div className="text-[var(--soft-muted)]">No runs completed yet</div>
            )}
          </div>
        </div>
      </section>

      {/* Task Cards */}
      <section className="space-y-3">
        {/* Cycle Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="surface p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Layers className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold">Run Full Cycle</h3>
              </div>
              <p className="text-xs text-[var(--soft-muted)] font-mono">
                recon → kms_reports → slot → transport
              </p>
              <label className="mt-3 inline-flex items-center gap-2 text-xs text-[var(--soft-text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={forceSlot}
                  onChange={(e) => setForceSlot(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Force Slot Scrape (<code className="font-mono">forceSlot</code>)</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStartJob('full_cycle')}
                disabled={!scraperEnabled || isActiveRun || actionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 disabled:opacity-50 shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                Run Full Cycle
              </button>
              {isActiveRun && (
                <button
                  type="button"
                  onClick={handleStop}
                  disabled={actionBusy || currentState === 'stopping'}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-50"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              )}
            </div>
          </div>

          <div className="surface p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Zap className="w-4 h-4 text-wheat-600" />
                <h3 className="text-sm font-bold">Run Fast Cycle</h3>
              </div>
              <p className="text-xs text-[var(--soft-muted)] font-mono">
                recon → kms_reports
              </p>
              <p className="text-xs text-[var(--soft-muted)] mt-2">
                Quick refresh for live procurement, PND & KMS reports without heavy slot/transport scraping.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStartJob('fast_cycle')}
                disabled={!scraperEnabled || isActiveRun || actionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                Run Fast Cycle
              </button>
            </div>
          </div>
        </div>

        {/* Individual Job Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {INDIVIDUAL_JOBS.map((job) => {
            const isThisRunning = isActiveRun && status?.currentJob === job.id;
            const isThisFailed = failedJobs.includes(job.id);
            const isThisPaused = currentState === 'paused_auth_required' && status?.pausedJob === job.id;

            return (
              <div key={job.id} className="surface p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold font-family-devanagari">{job.titleHindi}</h4>
                      <div className="text-[11px] font-semibold text-[var(--soft-muted)]">{job.titleEnglish}</div>
                    </div>
                    {isThisRunning && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                        Running
                      </span>
                    )}
                    {isThisPaused && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                        Paused
                      </span>
                    )}
                    {!isThisRunning && !isThisPaused && isThisFailed && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">
                        Failed
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--soft-muted)] mt-2 leading-relaxed">
                    {job.description}
                  </p>

                  {job.id === 'slot' && (
                    <div className="mt-2 text-[11px] text-[var(--soft-muted)]">
                      Force Scrape: <strong className="text-[var(--soft-text)]">{forceSlot ? 'ON' : 'OFF'}</strong>
                    </div>
                  )}

                  {job.id === 'transport' && (
                    <div className="mt-2.5">
                      <label htmlFor="transport-mode-select" className="block text-[11px] font-semibold text-[var(--soft-muted)] mb-1">
                        Mode
                      </label>
                      <select
                        id="transport-mode-select"
                        value={transportMode}
                        onChange={(e) => setTransportMode(e.target.value)}
                        className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="auto">auto</option>
                        <option value="date_filter">date_filter</option>
                        <option value="cumulative">cumulative</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {isThisRunning ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      disabled={actionBusy || currentState === 'stopping'}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      Stop
                    </button>
                  ) : isThisPaused ? (
                    <button
                      type="button"
                      onClick={handleResume}
                      disabled={!canResume || actionBusy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      Resume
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStartJob(job.id)}
                      disabled={!scraperEnabled || isActiveRun || actionBusy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      Start
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Scheduler Card */}
      <section className="surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold font-family-devanagari">ऑटो-सिंक शेड्यूलर (Scheduler)</h3>
              <p className="text-[11px] text-[var(--soft-muted)]">
                Off by default. Automatically runs cycles while the host server stays alive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveScheduler}
            disabled={savingScheduler || !scraperEnabled}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-sm"
          >
            {savingScheduler ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Save Schedule
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <label className="well p-3 flex items-center justify-between gap-3 cursor-pointer select-none">
            <div>
              <div className="text-xs font-bold">Auto-Sync</div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                {schedulerDraft.enabled ? 'Enabled' : 'Disabled'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={schedulerDraft.enabled}
              onChange={(e) => setSchedulerDraft((d) => ({ ...d, enabled: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </label>

          <div>
            <label htmlFor="scheduler-interval" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
              Interval
            </label>
            <select
              id="scheduler-interval"
              value={schedulerDraft.intervalMinutes}
              onChange={(e) =>
                setSchedulerDraft((d) => ({ ...d, intervalMinutes: Number(e.target.value) }))
              }
              className="w-full rounded-xl px-3 py-2.5 text-xs bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {INTERVAL_OPTIONS.map((mins) => (
                <option key={mins} value={mins}>
                  Every {mins} min
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="scheduler-cycle" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
              Cycle Type
            </label>
            <select
              id="scheduler-cycle"
              value={schedulerDraft.cycleType}
              onChange={(e) => setSchedulerDraft((d) => ({ ...d, cycleType: e.target.value }))}
              className="w-full rounded-xl px-3 py-2.5 text-xs bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="fast_cycle">fast_cycle (recon → kms_reports)</option>
              <option value="full_cycle">full_cycle (all 4 scrapers)</option>
            </select>
          </div>

          <label className="well p-3 flex items-center justify-between gap-3 cursor-pointer select-none">
            <div>
              <div className="text-xs font-bold">Auto-push to Render</div>
              <div className="text-[11px] text-[var(--soft-muted)]">
                {schedulerDraft.autoPushRender ? 'ON' : 'OFF'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={schedulerDraft.autoPushRender}
              onChange={(e) =>
                setSchedulerDraft((d) => ({ ...d, autoPushRender: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </label>
        </div>
      </section>

      {/* Live Log Viewer */}
      <section className="surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-bold">Live Logs</h3>
            <span className="text-[11px] text-[var(--soft-muted)] font-mono">
              ({logs.length} lines • polling {isActiveRun ? '2s' : '10s'})
            </span>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--soft-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Auto-scroll
            </label>
            <button
              type="button"
              onClick={handleCopyLogs}
              disabled={logs.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
            >
              {copiedLogs ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLogs ? 'Copied' : 'Copy Logs'}
            </button>
          </div>
        </div>

        <div
          ref={logContainerRef}
          className="h-72 overflow-y-auto rounded-xl bg-slate-950 text-slate-100 p-3.5 font-mono text-[11px] leading-relaxed border border-slate-800 shadow-inner"
        >
          {logs.length === 0 ? (
            <div className="text-slate-500 italic">No log output yet.</div>
          ) : (
            logs.map((entry) => {
              const streamColor =
                entry.stream === 'stderr'
                  ? 'text-red-400'
                  : entry.stream === 'system'
                    ? 'text-amber-300'
                    : 'text-emerald-300';
              return (
                <div key={entry.seq} className="whitespace-pre-wrap break-all">
                  <span className="text-slate-500 mr-2">
                    {entry.ts ? new Date(entry.ts).toLocaleTimeString('en-IN', { hour12: false }) : ''}
                  </span>
                  <span className={`mr-2 uppercase text-[10px] ${streamColor}`}>
                    [{entry.stream}]
                  </span>
                  <span>{entry.text}</span>
                </div>
              );
            })
          )}
        </div>
      </section>

      <CaptchaLoginModal
        isOpen={authModalOpen}
        initialState={authModalState}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalState(null);
        }}
        onAuthenticated={handleAuthenticated}
        onUnauthorized={handleUnauthorized}
      />
    </div>
  );
}

export default RemoteScraperPanel;
