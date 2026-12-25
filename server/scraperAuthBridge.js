/* global process */
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const portalCore = require('../scraper/lib/portal_core.js');
const { loadUrls, launchBrowser, inspectPortalPage, STATE_PATH } = portalCore;

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const LOGIN_URL_REGEX = /DistrictLogin\.aspx/i;

const EMPTY_FIELDS = Object.freeze({
  hasDistrict: false,
  hasUsername: false,
  hasPassword: false,
  hasOtp: false,
  hasGenerateOtp: false,
  hasCaptcha: false,
  hasCaptchaImage: false,
  hasSubmit: false,
  hasRefresh: false,
});

function resolveHeadless(env = process.env) {
  const raw = String(env.AUTH_BRIDGE_HEADLESS ?? '').trim().toLowerCase();
  if (raw === 'false' || raw === '0') return false;
  return true;
}

function scrubSecrets(text, secrets = []) {
  let out = String(text ?? '');
  const list = [...new Set(secrets.filter((s) => typeof s === 'string' && s.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  for (const secret of list) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

function toPublicFields(form) {
  if (!form || typeof form !== 'object') return { ...EMPTY_FIELDS };
  return {
    hasDistrict: Boolean(form.hasDistrict),
    hasUsername: Boolean(form.hasUsername),
    hasPassword: Boolean(form.hasPassword),
    hasOtp: Boolean(form.hasOtp),
    hasGenerateOtp: Boolean(form.hasGenerateOtp),
    hasCaptcha: Boolean(form.hasCaptcha),
    hasCaptchaImage: Boolean(form.hasCaptchaImage),
    hasSubmit: Boolean(form.hasSubmit),
    hasRefresh: Boolean(form.hasRefresh),
  };
}

async function discoverLoginForm(page) {
  return page.evaluate(
    () => {
      const escapeAttr = (val) => String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const metaOf = (el) =>
        [
          el.id || '',
          el.name || '',
          el.getAttribute('placeholder') || '',
          el.getAttribute('title') || '',
          el.getAttribute('aria-label') || '',
          el.getAttribute('alt') || '',
          el.getAttribute('src') || '',
          el.getAttribute('value') || '',
          el.textContent || '',
        ]
          .join(' ')
          .trim();

      const makeSelector = (el, role) => {
        if (!el) return null;
        if (el.id) return `[id="${escapeAttr(el.id)}"]`;
        if (el.name) return `${el.tagName.toLowerCase()}[name="${escapeAttr(el.name)}"]`;
        el.setAttribute('data-euparjan-auth', role);
        return `[data-euparjan-auth="${role}"]`;
      };

      const selects = Array.from(document.querySelectorAll('select')).filter(isVisible);
      const hasBetulOption = (sel) =>
        Array.from(sel.options || []).some((opt) => /betul|बैतूल/i.test(`${opt.textContent || ''} ${opt.value || ''}`));
      const exactDistrictEl = document.getElementById('ddl_District');
      const districtEl =
        (exactDistrictEl && isVisible(exactDistrictEl) ? exactDistrictEl : null) ||
        selects.find((sel) => /dist/i.test(`${sel.id || ''} ${sel.name || ''}`)) ||
        selects.find(hasBetulOption) ||
        null;

      const districts = [];
      let defaultDistrictValue = null;
      if (districtEl) {
        for (const opt of Array.from(districtEl.options || [])) {
          const value = String(opt.value ?? '');
          const label = String(opt.textContent || '').replace(/\s+/g, ' ').trim();
          if (!value && (!label || /^[-–\s]*select/i.test(label) || /चुन/.test(label))) continue;
          if (value === '0' && (/^[-–\s]*select/i.test(label) || /चुन/.test(label))) continue;
          if (/^[-–\s]*चुनें[-–\s]*$/i.test(value)) continue;
          districts.push({ value, label: label || value });
          if (defaultDistrictValue === null && /betul|बैतूल/i.test(`${label} ${value}`)) {
            defaultDistrictValue = value;
          }
        }
      }

      const exactOtpEl = document.getElementById('txtotp');
      const otpEl = exactOtpEl && isVisible(exactOtpEl) ? exactOtpEl : null;

      const exactGenerateOtpEl = document.getElementById('lbGenerateOTP');
      const generateOtpEl = exactGenerateOtpEl && isVisible(exactGenerateOtpEl) ? exactGenerateOtpEl : null;

      const exactPasswordEl = document.getElementById('txtpwd');
      const passwordEl =
        (exactPasswordEl && isVisible(exactPasswordEl) ? exactPasswordEl : null) ||
        Array.from(document.querySelectorAll('input[type="password"]')).find((el) => isVisible(el) && el !== otpEl) ||
        null;

      const textInputs = Array.from(document.querySelectorAll('input[type="text"], input:not([type])')).filter(
        (el) => isVisible(el) && !el.disabled && !el.readOnly && el !== passwordEl,
      );

      const exactCaptchaEl = document.getElementById('txtCaptcha');
      let captchaEl =
        (exactCaptchaEl && isVisible(exactCaptchaEl) ? exactCaptchaEl : null) ||
        textInputs.find((el) => /cap|code|verif/i.test(metaOf(el))) ||
        (textInputs.length > 0 ? textInputs[textInputs.length - 1] : null);

      const nonCaptchaTexts = textInputs.filter((el) => el !== captchaEl);
      let usernameEl =
        nonCaptchaTexts.find((el) => /user|login|id|name/i.test(metaOf(el))) ||
        (nonCaptchaTexts.length > 0 ? nonCaptchaTexts[0] : null);

      const imgs = Array.from(document.querySelectorAll('img')).filter(isVisible);
      const exactCaptchaImg = document.getElementById('imgCaptcha');
      let captchaImgEl =
        (exactCaptchaImg && isVisible(exactCaptchaImg) ? exactCaptchaImg : null) ||
        imgs.find((img) =>
          /generatecaptcha|captcha|cap|verif|code|handler/i.test(`${img.id || ''} ${img.src || ''} ${img.alt || ''} ${img.title || ''}`),
        );
      if (!captchaImgEl) {
        const candidates = imgs.filter((img) => {
          const meta = `${img.id || ''} ${img.src || ''} ${img.alt || ''} ${img.title || ''}`;
          return !/logo|emblem|banner|header|refresh|reload|arrow|icon|krishi|mandi|markfed|mpscsc|mpgov|backtomain|home64|nic/i.test(meta);
        });
        const scoped = candidates.filter((img) => img.closest('form'));
        const pool = scoped.length > 0 ? scoped : candidates;
        pool.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return rb.width * rb.height - ra.width * ra.height;
        });
        captchaImgEl = pool[0] || null;
      }

      const exactSubmitEl = document.getElementById('btnlogin');
      const submitCandidates = Array.from(
        document.querySelectorAll('input[type="submit"], button[type="submit"], a[id*="login" i], a[class*="btn"], input[type="image"], button'),
      ).filter((el) => isVisible(el) && !/refresh|reload/i.test(`${el.id || ''} ${el.src || ''}`));
      const submitEl =
        (exactSubmitEl && isVisible(exactSubmitEl) ? exactSubmitEl : null) ||
        submitCandidates.find((el) => /login|sign\s*in|submit|लॉगिन/i.test(metaOf(el))) ||
        submitCandidates.find((el) => el.type === 'submit') ||
        null;

      const exactRefreshEl = document.getElementById('btnRefresh');
      const refreshCandidates = Array.from(
        document.querySelectorAll(
          '[id*="refresh" i], [id*="reload" i], a[title*="refresh" i], img[src*="refresh" i], img[id*="refresh" i], input[type="image"][src*="refresh" i], button[title*="refresh" i]',
        ),
      ).filter((el) => isVisible(el) && el !== submitEl);
      const refreshEl =
        (exactRefreshEl && isVisible(exactRefreshEl) ? exactRefreshEl : null) ||
        refreshCandidates[0] ||
        null;

      return {
        hasDistrict: Boolean(districtEl),
        hasUsername: Boolean(usernameEl),
        hasPassword: Boolean(passwordEl),
        hasOtp: Boolean(otpEl),
        hasGenerateOtp: Boolean(generateOtpEl),
        hasCaptcha: Boolean(captchaEl),
        hasCaptchaImage: Boolean(captchaImgEl),
        hasSubmit: Boolean(submitEl),
        hasRefresh: Boolean(refreshEl),
        districtSelector: makeSelector(districtEl, 'district'),
        usernameSelector: makeSelector(usernameEl, 'username'),
        passwordSelector: makeSelector(passwordEl, 'password'),
        otpSelector: makeSelector(otpEl, 'otp'),
        generateOtpSelector: makeSelector(generateOtpEl, 'generate-otp'),
        captchaSelector: makeSelector(captchaEl, 'captcha'),
        captchaImageSelector: makeSelector(captchaImgEl, 'captcha-img'),
        submitSelector: makeSelector(submitEl, 'submit'),
        refreshSelector: makeSelector(refreshEl, 'refresh'),
        districts,
        defaultDistrictValue,
      };
    },
    { kind: 'discoverForm' },
  );
}

async function extractPortalError(page) {
  const raw = await page
    .evaluate(
      () => {
        const errRe = /invalid|wrong|incorrect|error|captcha|expired|try again|does not match|failed|अमान्य|गलत/i;
        const hintRe = /err|msg|lbl|alert|warn|danger/i;
        const candidates = Array.from(document.querySelectorAll('span, div, label, p'));
        const seen = new Set();
        const matches = [];

        for (const el of candidates) {
          const style = window.getComputedStyle(el);
          if (!style || style.display === 'none' || style.visibility === 'hidden') continue;
          const txt = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 260) continue;
          if (!errRe.test(txt)) continue;
          // Prefer leaf/alert nodes over large wrapper containers
          const childMatch = Array.from(el.children || []).some((ch) =>
            errRe.test(String(ch.innerText || ch.textContent || '')),
          );
          if (childMatch) continue;
          const score = hintRe.test(`${el.id || ''} ${el.className || ''}`) ? 0 : 1;
          const key = txt.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            matches.push({ score, txt });
          }
        }

        matches.sort((a, b) => a.score - b.score || a.txt.length - b.txt.length);
        return matches.length > 0 ? matches[0].txt.slice(0, 300) : '';
      },
      { kind: 'extractError' },
    )
    .catch(() => '');
  return String(raw || '').trim();
}

async function captureCaptchaImage(targetPage, form) {
  if (!targetPage || !form?.captchaImageSelector) return null;
  try {
    const buf = await targetPage.locator(form.captchaImageSelector).first().screenshot({ type: 'png' });
    if (!buf) return null;
    const nodeBuf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    if (nodeBuf.length === 0) return null;
    return `data:image/png;base64,${nodeBuf.toString('base64')}`;
  } catch {
    return null;
  }
}

export function createScraperAuthBridge({
  isJobBusy = () => false,
  onAuthenticated = null,
  onSecretTransient = null,
  ttlMs = DEFAULT_TTL_MS,
  browserLauncher = launchBrowser,
  urlsOverride = null,
  inspectPageFn = inspectPortalPage,
  statePath = STATE_PATH,
  env = process.env,
} = {}) {
  const effectiveTtlMs = Number.isFinite(Number(ttlMs)) && Number(ttlMs) > 0 ? Number(ttlMs) : DEFAULT_TTL_MS;

  let state = 'idle';
  let expiresAt = null;
  let lastError = null;
  let authenticatedAt = null;
  let fields = { ...EMPTY_FIELDS };
  let districts = [];
  let defaultDistrictValue = null;
  let pageUrl = null;
  let captchaImageDataUrl = null;

  let browser = null;
  let context = null;
  let page = null;
  let form = null;
  let ttlTimer = null;
  let starting = false;
  let operationInFlight = false;
  let sessionGen = 0;

  function resolveLoginUrl() {
    if (urlsOverride?.LOGIN_URL) return urlsOverride.LOGIN_URL;
    return loadUrls().LOGIN_URL;
  }

  function clearTtlTimer() {
    if (ttlTimer) {
      clearTimeout(ttlTimer);
      ttlTimer = null;
    }
  }

  function clearSessionSnapshot() {
    expiresAt = null;
    fields = { ...EMPTY_FIELDS };
    districts = [];
    defaultDistrictValue = null;
    pageUrl = null;
    captchaImageDataUrl = null;
    form = null;
  }

  async function closeResources() {
    clearTtlTimer();
    const activeContext = context;
    const activeBrowser = browser;
    context = null;
    browser = null;
    page = null;
    form = null;

    if (activeContext && typeof activeContext.close === 'function') {
      await activeContext.close().catch(() => {});
    }
    if (activeBrowser && typeof activeBrowser.close === 'function') {
      await activeBrowser.close().catch(() => {});
    }
  }

  function scheduleIdleExpiry() {
    clearTtlTimer();
    const gen = sessionGen;
    expiresAt = new Date(Date.now() + effectiveTtlMs).toISOString();
    ttlTimer = setTimeout(() => {
      ttlTimer = null;
      if (gen !== sessionGen) return;
      sessionGen += 1;
      clearSessionSnapshot();
      state = 'idle';
      lastError = 'Login session expired due to inactivity.';
      void closeResources();
    }, effectiveTtlMs);
    if (typeof ttlTimer.unref === 'function') {
      ttlTimer.unref();
    }
  }

  function isBusy() {
    return Boolean(browser || context || starting);
  }

  function getPublicState({ includeImage = false } = {}) {
    const out = {
      state,
      expiresAt,
      lastError,
      authenticatedAt,
      fields: { ...fields },
      districts: districts.map((d) => ({ value: d.value, label: d.label })),
      defaultDistrictValue,
      pageUrl,
    };
    if (includeImage) {
      out.captchaImageDataUrl = captchaImageDataUrl;
    }
    return out;
  }

  async function syncFormAndCaptcha(targetPage, gen) {
    const discovered = await discoverLoginForm(targetPage);
    if (gen !== sessionGen || !page) return null;
    const imgDataUrl = await captureCaptchaImage(targetPage, discovered);
    if (gen !== sessionGen || !page) return null;
    form = discovered;
    fields = toPublicFields(discovered);
    districts = Array.isArray(discovered?.districts)
      ? discovered.districts.map((d) => ({ value: String(d.value ?? ''), label: String(d.label ?? '') }))
      : [];
    defaultDistrictValue = discovered?.defaultDistrictValue ?? null;
    pageUrl = targetPage.url();
    captchaImageDataUrl = imgDataUrl;
    return discovered;
  }

  async function selectDistrictAndWait(targetPage, currentForm, targetDistrictValue) {
    if (!targetPage || !currentForm?.hasDistrict || !currentForm.districtSelector || !targetDistrictValue) {
      return false;
    }
    const districtLocator = targetPage.locator(currentForm.districtSelector).first();
    const currentVal = await districtLocator.inputValue().catch(() => '');
    if (String(currentVal) === String(targetDistrictValue)) return false;

    const navWait =
      typeof targetPage.waitForNavigation === 'function'
        ? targetPage.waitForNavigation({ waitUntil: 'networkidle', timeout: 15000 }).catch(() => null)
        : Promise.resolve(null);
    await districtLocator.selectOption(String(targetDistrictValue));
    await navWait;
    await targetPage.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    if (typeof targetPage.waitForSelector === 'function') {
      await targetPage.waitForSelector('#btnlogin, input[type="submit"], button[type="submit"]', {
        state: 'visible',
        timeout: 10000,
      }).catch(() => {});
    }
    await targetPage.waitForTimeout(400).catch(() => {});
    return true;
  }

  async function ensureOnDistrictLoginPage(targetPage) {
    if (!targetPage || typeof targetPage.locator !== 'function') return;
    const dmBtn = targetPage.locator('#btnLinkDMMPSCSC').first();
    const isDmBtnVisible = await dmBtn.isVisible().catch(() => false);
    if (!isDmBtnVisible) return;
    await Promise.all([
      typeof targetPage.waitForURL === 'function'
        ? targetPage.waitForURL(/DistrictLogin\.aspx/i, { timeout: 20000 }).catch(() => {})
        : Promise.resolve(),
      dmBtn.click(),
    ]);
    await targetPage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await targetPage.waitForTimeout(400).catch(() => {});
  }

  async function startSession() {
    if (isJobBusy?.()) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Cannot start portal login while a scraper job is running.',
        ...getPublicState(),
      };
    }

    if (operationInFlight) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Another auth operation is already in progress.',
        ...getPublicState(),
      };
    }

    operationInFlight = true;
    starting = true;
    sessionGen += 1;
    const gen = sessionGen;

    try {
      await closeResources();
      clearSessionSnapshot();
      lastError = null;

      const loginUrl = resolveLoginUrl();
      const headless = resolveHeadless(env);
      const launcherEnv = { ...env, HEADLESS: String(headless) };
      const launchedBrowser = await browserLauncher({ headless }, launcherEnv);
      if (gen !== sessionGen) {
        if (launchedBrowser && typeof launchedBrowser.close === 'function') {
          await launchedBrowser.close().catch(() => {});
        }
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was cancelled.',
          ...getPublicState(),
        };
      }
      browser = launchedBrowser;

      const createdContext = await browser.newContext({ ignoreHTTPSErrors: true });
      if (gen !== sessionGen) {
        await createdContext.close().catch(() => {});
        await closeResources();
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was cancelled.',
          ...getPublicState(),
        };
      }
      context = createdContext;

      const createdPage = await context.newPage();
      page = createdPage;

      await page.goto(loginUrl, { timeout: 45000, waitUntil: 'networkidle' });
      if (gen !== sessionGen) {
        await closeResources();
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was cancelled.',
          ...getPublicState(),
        };
      }

      await ensureOnDistrictLoginPage(page);
      if (gen !== sessionGen) {
        await closeResources();
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was cancelled.',
          ...getPublicState(),
        };
      }

      await syncFormAndCaptcha(page, gen);
      if (gen !== sessionGen || !page) {
        await closeResources();
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was cancelled.',
          ...getPublicState(),
        };
      }
      if (!form?.hasCaptchaImage && !form?.hasDistrict) {
        throw new Error('Could not reach District Manager login form (MainPage.aspx did not navigate to DistrictLogin.aspx).');
      }

      // Pre-select default district (e.g. Betul 2331) on the live page so any
      // district-gated fields like OTP (#txtotp / #lbGenerateOTP) appear immediately.
      if (form?.hasDistrict && form?.defaultDistrictValue) {
        const changed = await selectDistrictAndWait(page, form, form.defaultDistrictValue);
        if (gen !== sessionGen || !page) {
          await closeResources();
          return {
            ok: false,
            statusCode: 409,
            error: 'Login session was cancelled.',
            ...getPublicState(),
          };
        }
        if (changed) {
          await syncFormAndCaptcha(page, gen);
          if (gen !== sessionGen || !page) {
            await closeResources();
            return {
              ok: false,
              statusCode: 409,
              error: 'Login session was cancelled.',
              ...getPublicState(),
            };
          }
        }
      }
      state = 'awaiting_input';
      lastError = null;
      scheduleIdleExpiry();

      return {
        ok: true,
        ...getPublicState({ includeImage: true }),
      };
    } catch (err) {
      if (gen === sessionGen) {
        sessionGen += 1;
        await closeResources();
        clearSessionSnapshot();
        state = 'error';
        lastError = err?.message || 'Failed to open portal login page.';
        return {
          ok: false,
          statusCode: 502,
          error: lastError,
          ...getPublicState(),
        };
      }
      return {
        ok: false,
        statusCode: 409,
        error: 'Login session was cancelled.',
        ...getPublicState(),
      };
    } finally {
      starting = false;
      operationInFlight = false;
    }
  }

  async function refreshCaptcha() {
    if (!page || state !== 'awaiting_input') {
      return {
        ok: false,
        statusCode: 409,
        error: 'No active login session.',
        ...getPublicState(),
      };
    }

    if (operationInFlight) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Another auth operation is already in progress.',
        ...getPublicState(),
      };
    }

    operationInFlight = true;
    clearTtlTimer();
    const gen = sessionGen;
    const activePage = page;
    const activeForm = form;

    try {
      if (activeForm?.refreshSelector) {
        await activePage.locator(activeForm.refreshSelector).first().click();
        await activePage.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await activePage.waitForTimeout(300).catch(() => {});
      } else {
        await activePage.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await activePage.waitForTimeout(300).catch(() => {});
        await ensureOnDistrictLoginPage(activePage);
      }

      if (gen !== sessionGen || !page) {
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }

      await syncFormAndCaptcha(activePage, gen);
      if (gen !== sessionGen || !page) {
        return {
          ok: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }
      lastError = null;
      scheduleIdleExpiry();

      return {
        ok: true,
        ...getPublicState({ includeImage: true }),
      };
    } catch (err) {
      if (gen === sessionGen && page) {
        lastError = err?.message || 'Failed to refresh CAPTCHA image.';
        scheduleIdleExpiry();
      }
      return {
        ok: false,
        statusCode: 502,
        error: lastError || 'Failed to refresh CAPTCHA image.',
        ...getPublicState({ includeImage: true }),
      };
    } finally {
      operationInFlight = false;
    }
  }

  async function generateOtp({ districtValue } = {}) {
    if (!page || state !== 'awaiting_input') {
      return {
        ok: false,
        statusCode: 409,
        error: 'No active login session.',
        ...getPublicState(),
      };
    }

    if (operationInFlight) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Another auth operation is already in progress.',
        ...getPublicState(),
      };
    }

    operationInFlight = true;
    clearTtlTimer();
    const gen = sessionGen;
    const activePage = page;
    let activeForm = form;
    const cleanDistrict = typeof districtValue === 'string' ? districtValue.trim() : '';
    let dialogMessage = '';
    const onDialog = async (dialog) => {
      dialogMessage = String(dialog?.message?.() || '').trim();
      await dialog?.accept?.().catch(() => {});
    };

    try {
      if (cleanDistrict) {
        const changed = await selectDistrictAndWait(activePage, activeForm, cleanDistrict);
        if (gen !== sessionGen || !page) {
          return { ok: false, statusCode: 409, error: 'Login session was closed.', ...getPublicState() };
        }
        if (changed) {
          const synced = await syncFormAndCaptcha(activePage, gen);
          if (!synced || gen !== sessionGen || !page) {
            return { ok: false, statusCode: 409, error: 'Login session was closed.', ...getPublicState() };
          }
          activeForm = synced;
        }
      }

      if (!activeForm?.hasGenerateOtp || !activeForm.generateOtpSelector) {
        scheduleIdleExpiry();
        return {
          ok: false,
          statusCode: 400,
          error: 'Generate OTP button is not visible for the selected district.',
          ...getPublicState({ includeImage: true }),
        };
      }

      if (typeof activePage.once === 'function') {
        activePage.once('dialog', onDialog);
      }

      await activePage.locator(activeForm.generateOtpSelector).first().click();
      await activePage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await activePage.waitForTimeout(500).catch(() => {});

      if (gen !== sessionGen || !page) {
        return { ok: false, statusCode: 409, error: 'Login session was closed.', ...getPublicState() };
      }

      const portalMessage = dialogMessage || (await extractPortalError(activePage));
      await syncFormAndCaptcha(activePage, gen);
      if (gen !== sessionGen || !page) {
        return { ok: false, statusCode: 409, error: 'Login session was closed.', ...getPublicState() };
      }
      lastError = null;
      scheduleIdleExpiry();

      return {
        ok: true,
        message: portalMessage || 'OTP requested. Check your registered mobile number.',
        ...getPublicState({ includeImage: true }),
      };
    } catch (err) {
      if (gen === sessionGen && page) {
        lastError = err?.message || 'Failed to request OTP.';
        scheduleIdleExpiry();
      }
      return {
        ok: false,
        statusCode: 502,
        error: lastError || 'Failed to request OTP.',
        ...getPublicState({ includeImage: true }),
      };
    } finally {
      if (typeof activePage.off === 'function') {
        activePage.off('dialog', onDialog);
      } else if (typeof activePage.removeListener === 'function') {
        activePage.removeListener('dialog', onDialog);
      }
      operationInFlight = false;
    }
  }

  async function submitLogin({ districtValue, username, password, otp, captcha } = {}) {
    if (!page || !context || state !== 'awaiting_input') {
      return {
        ok: false,
        authenticated: false,
        statusCode: 409,
        error: 'No active login session. Start a login session first.',
        ...getPublicState(),
      };
    }

    if (operationInFlight) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 409,
        error: 'Another auth operation is already in progress.',
        ...getPublicState(),
      };
    }

    const cleanDistrict = typeof districtValue === 'string' ? districtValue.trim() : '';
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanOtp = typeof otp === 'string' ? otp.trim() : '';
    const cleanCaptcha = typeof captcha === 'string' ? captcha.trim() : '';

    if (fields.hasDistrict && !cleanDistrict) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 400,
        error: 'District is required.',
        ...getPublicState(),
      };
    }
    if (fields.hasUsername && !cleanUsername) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 400,
        error: 'Username is required.',
        ...getPublicState(),
      };
    }
    if (fields.hasOtp && !cleanOtp) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 400,
        error: 'OTP is required. Click Generate OTP first.',
        ...getPublicState(),
      };
    }
    if (fields.hasPassword && !cleanPassword) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 400,
        error: 'Password is required.',
        ...getPublicState(),
      };
    }
    if (fields.hasCaptcha && !cleanCaptcha) {
      return {
        ok: false,
        authenticated: false,
        statusCode: 400,
        error: 'CAPTCHA is required.',
        ...getPublicState(),
      };
    }

    operationInFlight = true;
    clearTtlTimer();
    const gen = sessionGen;
    const activePage = page;
    const activeContext = context;
    let activeForm = form;
    let postLoginVerified = false;
    const transientSecrets = [cleanPassword, cleanOtp, cleanCaptcha].filter((s) => s.length > 0);

    try {
      for (const secret of transientSecrets) {
        onSecretTransient?.register?.(secret);
      }

      const districtChanged = await selectDistrictAndWait(activePage, activeForm, cleanDistrict);
      if (districtChanged) {
        if (gen !== sessionGen || !page) {
          return {
            ok: false,
            authenticated: false,
            statusCode: 409,
            error: 'Login session was closed.',
            ...getPublicState(),
          };
        }
        activeForm = await discoverLoginForm(activePage);
        form = activeForm;
        fields = toPublicFields(activeForm);
      }

      if (activeForm?.hasUsername && activeForm.usernameSelector && cleanUsername) {
        await activePage.locator(activeForm.usernameSelector).first().fill(cleanUsername);
      }
      if (activeForm?.hasOtp && activeForm.otpSelector && cleanOtp) {
        await activePage.locator(activeForm.otpSelector).first().fill(cleanOtp);
      }
      if (activeForm?.hasPassword && activeForm.passwordSelector && cleanPassword) {
        await activePage.locator(activeForm.passwordSelector).first().fill(cleanPassword);
      }
      if (activeForm?.hasCaptcha && activeForm.captchaSelector && cleanCaptcha) {
        await activePage.locator(activeForm.captchaSelector).first().fill(cleanCaptcha);
      }

      if (!activeForm?.submitSelector) {
        throw new Error('Login submit button not found on portal page.');
      }

      await activePage.locator(activeForm.submitSelector).first().click();
      await activePage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await activePage.waitForTimeout(400).catch(() => {});

      if (gen !== sessionGen || !page) {
        return {
          ok: false,
          authenticated: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }

      const inspection = await inspectPageFn(activePage);
      const currentUrl = String(inspection?.url || activePage.url() || '');
      const authenticated = Boolean(inspection?.ok === true && !LOGIN_URL_REGEX.test(currentUrl));

      if (authenticated) {
        postLoginVerified = true;
        const outDir = path.dirname(statePath);
        if (!fs.existsSync(outDir)) {
          fs.mkdirSync(outDir, { recursive: true });
        }
        const tmpPath = `${statePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
        try {
          await activeContext.storageState({ path: tmpPath });
          if (gen !== sessionGen) {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
              // Ignore temp cleanup error
            }
            return {
              ok: false,
              authenticated: false,
              statusCode: 409,
              error: 'Login session was closed.',
              ...getPublicState(),
            };
          }
          if (!fs.existsSync(tmpPath)) {
            throw new Error('Saved portal session file was not created.');
          }
          const stat = fs.statSync(tmpPath);
          if (!stat.isFile() || stat.size <= 0) {
            throw new Error('Saved portal session file is empty.');
          }
          fs.renameSync(tmpPath, statePath);
        } catch (saveErr) {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch {
            // Ignore temp cleanup error
          }
          throw saveErr;
        }

        sessionGen += 1;
        await closeResources();
        clearSessionSnapshot();
        state = 'authenticated';
        lastError = null;
        authenticatedAt = new Date().toISOString();
        onAuthenticated?.();

        return {
          ok: true,
          authenticated: true,
          ...getPublicState(),
        };
      }

      const portalErrorRaw = await extractPortalError(activePage);
      if (gen !== sessionGen || !page) {
        return {
          ok: false,
          authenticated: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }
      const safePortalError = scrubSecrets(portalErrorRaw, transientSecrets);
      await syncFormAndCaptcha(activePage, gen);
      if (gen !== sessionGen || !page) {
        return {
          ok: false,
          authenticated: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }
      state = 'awaiting_input';
      lastError = safePortalError || 'Login failed. Please check credentials and CAPTCHA, then try again.';
      scheduleIdleExpiry();

      return {
        ok: false,
        authenticated: false,
        statusCode: 401,
        error: lastError,
        ...getPublicState({ includeImage: true }),
      };
    } catch (err) {
      const safeMessage = scrubSecrets(err?.message || 'Login submission failed.', transientSecrets);
      if (postLoginVerified) {
        if (gen === sessionGen) {
          sessionGen += 1;
          await closeResources();
          clearSessionSnapshot();
          state = 'error';
          lastError = safeMessage;
          return {
            ok: false,
            authenticated: false,
            statusCode: 502,
            error: lastError,
            ...getPublicState(),
          };
        }
        return {
          ok: false,
          authenticated: false,
          statusCode: 409,
          error: 'Login session was closed.',
          ...getPublicState(),
        };
      }
      if (gen === sessionGen && page) {
        const refreshedImg = await captureCaptchaImage(activePage, activeForm).catch(() => null);
        if (gen === sessionGen && page) {
          state = 'awaiting_input';
          lastError = safeMessage;
          if (refreshedImg !== null) {
            captchaImageDataUrl = refreshedImg;
          }
          scheduleIdleExpiry();
          return {
            ok: false,
            authenticated: false,
            statusCode: 502,
            error: lastError,
            ...getPublicState({ includeImage: true }),
          };
        }
      }
      return {
        ok: false,
        authenticated: false,
        statusCode: 409,
        error: 'Login session was closed.',
        ...getPublicState(),
      };
    } finally {
      onSecretTransient?.clear?.();
      operationInFlight = false;
    }
  }

  async function cancel() {
    sessionGen += 1;
    await closeResources();
    clearSessionSnapshot();
    lastError = null;
    state = 'idle';
    return { ok: true, state: 'idle' };
  }

  async function shutdown() {
    sessionGen += 1;
    await closeResources();
    clearSessionSnapshot();
    lastError = null;
    state = 'idle';
  }

  return {
    isBusy,
    getPublicState,
    startSession,
    refreshCaptcha,
    generateOtp,
    submitLogin,
    cancel,
    shutdown,
  };
}
