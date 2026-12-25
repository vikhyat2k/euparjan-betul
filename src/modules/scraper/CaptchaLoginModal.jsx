import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Loader2,
  KeyRound,
} from 'lucide-react';
import {
  refreshAuthCaptcha,
  generateAuthOtp,
  submitAuthLogin,
  cancelAuthSession,
} from './scraperApiClient.js';

function formatCountdown(expiresAt, nowMs) {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return null;
  const remainingSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return {
    remainingSec,
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
  };
}

function getInitialDistrict(state) {
  if (!state) return '';
  if (state.defaultDistrictValue !== undefined && state.defaultDistrictValue !== null && state.defaultDistrictValue !== '') {
    return String(state.defaultDistrictValue);
  }
  if (Array.isArray(state.districts) && state.districts.length > 0) {
    return String(state.districts[0].value ?? '');
  }
  return '';
}

export function CaptchaLoginModal({
  isOpen,
  initialState,
  onClose,
  onAuthenticated,
  onUnauthorized,
}) {
  const [authState, setAuthState] = useState(initialState || null);
  const [districtValue, setDistrictValue] = useState(() => getInitialDistrict(initialState));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [localError, setLocalError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const authenticatedRef = useRef(false);
  const closingRef = useRef(false);
  const captchaInputRef = useRef(null);

  const clearSecrets = useCallback(() => {
    setPassword('');
    setOtp('');
    setCaptcha('');
  }, []);

  // Reset transient inputs when modal opens with a new initialState
  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setOtp('');
      setCaptcha('');
      setOtpNotice('');
      return;
    }
    authenticatedRef.current = false;
    closingRef.current = false;
    setAuthState(initialState || null);
    setDistrictValue(getInitialDistrict(initialState));
    setUsername('');
    setPassword('');
    setOtp('');
    setCaptcha('');
    setOtpNotice('');
    setLocalError(initialState?.lastError || '');
    setNowMs(Date.now());
  }, [isOpen, initialState]);

  // Clear password, OTP & captcha on unmount
  useEffect(() => {
    return () => {
      setPassword('');
      setOtp('');
      setCaptcha('');
    };
  }, []);

  // Countdown timer toward idle session expiry
  useEffect(() => {
    if (!isOpen || !authState?.expiresAt) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, authState?.expiresAt]);

  const handleCancelAndClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const wasAuthenticated = authenticatedRef.current;
    clearSecrets();
    if (!wasAuthenticated) {
      cancelAuthSession().catch(() => {});
    }
    onClose?.();
  }, [clearSecrets, onClose]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancelAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleCancelAndClose]);

  if (!isOpen) return null;

  const countdown = formatCountdown(authState?.expiresAt, nowMs);
  const isExpired = countdown !== null && countdown.remainingSec <= 0;
  const fields = authState?.fields || {};
  const districts = Array.isArray(authState?.districts) ? authState.districts : [];
  const hasCaptchaImage = Boolean(authState?.captchaImageDataUrl);
  const errorBanner = localError || authState?.lastError || '';
  const busy = submitting || refreshing || sendingOtp;

  const handleGenerateOtp = async () => {
    if (busy || isExpired) return;
    setSendingOtp(true);
    setLocalError('');
    setOtpNotice('');
    try {
      const next = await generateAuthOtp(districtValue);
      setAuthState(next);
      setOtpNotice(next?.message || 'OTP requested. Check your registered mobile number.');
      setNowMs(Date.now());
    } catch (err) {
      if (err?.status === 401 && err?.data?.authenticated !== false) {
        clearSecrets();
        onUnauthorized?.(err.message);
        return;
      }
      if (err?.data && (err.data.state || err.data.captchaImageDataUrl !== undefined)) {
        setAuthState(err.data);
      }
      setLocalError(err?.message || 'Failed to generate OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleRefresh = async () => {
    if (busy) return;
    setRefreshing(true);
    setLocalError('');
    setCaptcha('');
    try {
      const next = await refreshAuthCaptcha();
      setAuthState(next);
      if (next?.defaultDistrictValue && !districtValue) {
        setDistrictValue(String(next.defaultDistrictValue));
      }
      setNowMs(Date.now());
      setTimeout(() => captchaInputRef.current?.focus(), 50);
    } catch (err) {
      if (err?.status === 401 && err?.data?.authenticated !== false) {
        clearSecrets();
        onUnauthorized?.(err.message);
        return;
      }
      if (err?.data && (err.data.state || err.data.captchaImageDataUrl !== undefined)) {
        setAuthState(err.data);
      }
      setLocalError(err?.message || 'Failed to refresh CAPTCHA.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || isExpired) return;

    const payload = {
      districtValue,
      username: username.trim(),
      password,
      otp: otp.trim(),
      captcha: captcha.trim(),
    };

    // Clear password, OTP & captcha immediately on submit
    clearSecrets();
    setSubmitting(true);
    setLocalError('');

    try {
      const data = await submitAuthLogin(payload);
      if (data?.authenticated) {
        authenticatedRef.current = true;
        clearSecrets();
        setUsername('');
        onAuthenticated?.(data);
        return;
      }
      setAuthState(data || null);
      setLocalError(data?.lastError || data?.error || 'Login failed. Please try again.');
      setNowMs(Date.now());
      setTimeout(() => captchaInputRef.current?.focus(), 50);
    } catch (err) {
      // Distinguish Admin PIN 401 from portal login 401 (which carries authenticated: false)
      if (err?.status === 401 && err?.data?.authenticated !== false) {
        clearSecrets();
        onUnauthorized?.(err.message);
        return;
      }
      if (err?.data && (err.data.authenticated === false || err.data.captchaImageDataUrl !== undefined || err.data.state)) {
        setAuthState(err.data);
        setLocalError(err.data.lastError || err.data.error || err.message || 'Login failed. Please try again.');
        setNowMs(Date.now());
        setTimeout(() => captchaInputRef.current?.focus(), 50);
      } else {
        setLocalError(err?.message || 'Login submission failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="captcha-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancelAndClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/70 p-6 text-[var(--soft-text)]"
        style={{
          background: 'var(--soft-bg)',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35), inset 0 1px 0 rgba(255,255,255,0.8)',
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="captcha-modal-title" className="text-base font-bold font-family-devanagari truncate">
                पोर्टल लॉगिन एवं CAPTCHA
              </h2>
              <p className="text-xs text-[var(--soft-muted)] truncate">
                Manual eUparjan Portal Authentication
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelAndClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white/70 transition-colors"
            aria-label="Close login modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Countdown */}
        {countdown && (
          <div
            className={`mb-3 flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium border ${
              isExpired
                ? 'bg-red-50 border-red-200 text-red-700'
                : countdown.remainingSec <= 60
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-white/60 border-white/80 text-[var(--soft-muted)]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {isExpired ? 'Session expired — cancel and reopen.' : 'Browser session idle timeout'}
            </span>
            <span className="font-mono font-bold tabular-nums">{countdown.label}</span>
          </div>
        )}

        {/* Error banner */}
        {errorBanner && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-700">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{errorBanner}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
          {/* District select */}
          {(districts.length > 0 || fields.hasDistrict) && (
            <div>
              <label htmlFor="portal-district" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
                District / जिला
              </label>
              <select
                id="portal-district"
                value={districtValue}
                onChange={(e) => setDistrictValue(e.target.value)}
                disabled={busy || isExpired}
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
              >
                {districts.length === 0 && <option value="">No districts detected</option>}
                {districts.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Username input (conditional) */}
          {fields.hasUsername && (
            <div>
              <label htmlFor="portal-username" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
                Username / यूज़रनेम
              </label>
              <input
                id="portal-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy || isExpired}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                placeholder="Enter portal username"
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
              />
            </div>
          )}

          {/* OTP input + Generate OTP button (shown when district requires OTP) */}
          {(fields.hasOtp || fields.hasGenerateOtp) && (
            <div>
              <label htmlFor="portal-otp" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
                OTP / ओटीपी
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="portal-otp"
                  type="password"
                  inputMode="numeric"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  disabled={busy || isExpired}
                  autoComplete="one-time-code"
                  placeholder="Enter OTP"
                  className="flex-1 min-w-0 rounded-xl px-3 py-2.5 text-sm bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                  required={Boolean(fields.hasOtp)}
                />
                {fields.hasGenerateOtp && (
                  <button
                    type="button"
                    onClick={handleGenerateOtp}
                    disabled={busy || isExpired}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-sm transition-colors"
                  >
                    {sendingOtp ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      'Generate OTP'
                    )}
                  </button>
                )}
              </div>
              {otpNotice && (
                <p className="mt-1.5 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 break-words">
                  {otpNotice}
                </p>
              )}
            </div>
          )}

          {/* Password input */}
          <div>
            <label htmlFor="portal-password" className="block text-xs font-semibold text-[var(--soft-muted)] mb-1">
              Password / पासवर्ड
            </label>
            <input
              id="portal-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy || isExpired}
              autoComplete="off"
              placeholder="Enter portal password"
              className="w-full rounded-xl px-3 py-2.5 text-sm bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
              required
            />
          </div>

          {/* CAPTCHA preview + refresh */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-[var(--soft-muted)]">
                CAPTCHA / कैप्चा
              </span>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={busy || isExpired}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh CAPTCHA
              </button>
            </div>
            <div className="well flex items-center justify-center min-h-[68px] p-2 mb-2 bg-white/80">
              {hasCaptchaImage ? (
                <img
                  src={authState.captchaImageDataUrl}
                  alt="Portal CAPTCHA"
                  className="max-h-16 w-auto rounded-lg select-none"
                />
              ) : (
                <span className="text-xs text-[var(--soft-muted)]">
                  CAPTCHA image unavailable — click Refresh CAPTCHA.
                </span>
              )}
            </div>
            <input
              ref={captchaInputRef}
              id="portal-captcha"
              type="text"
              value={captcha}
              onChange={(e) => setCaptcha(e.target.value)}
              disabled={busy || isExpired}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Type characters shown above"
              className="w-full rounded-xl px-3 py-2.5 text-sm font-mono tracking-wider bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
              required={Boolean(fields.hasCaptcha)}
            />
          </div>

          <p className="text-[11px] text-[var(--soft-muted)] leading-relaxed">
            Password and CAPTCHA are sent directly to your host browser over this session and are never stored.
          </p>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                isExpired ||
                !password ||
                (fields.hasOtp && !otp.trim()) ||
                (fields.hasCaptcha && !captcha.trim())
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-sm transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Submit Login
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default CaptchaLoginModal;
