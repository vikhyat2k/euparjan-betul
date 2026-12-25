const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const API_BASE = `${BASE_PREFIX}/api/scraper`;
const PIN_STORAGE_KEY = 'euparjan_scraper_pin';

export function getStoredPin() {
  try {
    return sessionStorage.getItem(PIN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredPin(pin) {
  const cleaned = String(pin || '').trim();
  try {
    if (cleaned) {
      sessionStorage.setItem(PIN_STORAGE_KEY, cleaned);
    } else {
      sessionStorage.removeItem(PIN_STORAGE_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return cleaned;
}

export function clearStoredPin() {
  try {
    sessionStorage.removeItem(PIN_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}

async function request(path, { method = 'GET', body, pin } = {}) {
  const resolvedPin = pin !== undefined ? String(pin || '').trim() : getStoredPin();
  const headers = {};
  if (resolvedPin) {
    headers['X-Admin-Pin'] = resolvedPin;
  }

  const options = {
    method,
    headers,
    cache: 'no-store',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export function fetchScraperControlStatus(opts = {}) {
  return request('/status', opts);
}

export function fetchScraperLogs(afterSeq = 0) {
  const seq = Number.isFinite(Number(afterSeq)) ? Math.max(0, Math.floor(Number(afterSeq))) : 0;
  return request(`/logs?after=${seq}`);
}

export function startScraperJob(jobId, opts = {}) {
  const body = { jobId };
  if (opts.mode !== undefined) body.mode = opts.mode;
  if (opts.forceSlot !== undefined) body.forceSlot = Boolean(opts.forceSlot);
  return request('/start', { method: 'POST', body });
}

export function stopScraperJob() {
  return request('/stop', { method: 'POST' });
}

export function skipCurrentPhase() {
  return request('/skip', { method: 'POST' });
}

export function checkPortalSession() {
  return request('/session/check', { method: 'POST' });
}

export function resumeScraperJob() {
  return request('/resume', { method: 'POST' });
}

export function triggerPushRender() {
  return request('/push-render', { method: 'POST' });
}

export function saveSchedulerConfig(patch) {
  return request('/scheduler', { method: 'POST', body: patch || {} });
}

export function fetchAuthState() {
  return request('/auth/state');
}

export function startAuthSession() {
  return request('/auth/start', { method: 'POST' });
}

export function refreshAuthCaptcha() {
  return request('/auth/refresh', { method: 'POST' });
}

export function generateAuthOtp(districtValue = '') {
  return request('/auth/generate-otp', {
    method: 'POST',
    body: { districtValue: districtValue ?? '' },
  });
}

export function submitAuthLogin(payload = {}) {
  return request('/auth/submit', {
    method: 'POST',
    body: {
      districtValue: payload.districtValue ?? '',
      username: payload.username ?? '',
      password: payload.password ?? '',
      otp: payload.otp ?? '',
      captcha: payload.captcha ?? '',
    },
  });
}

export function cancelAuthSession() {
  return request('/auth/cancel', { method: 'POST' });
}
