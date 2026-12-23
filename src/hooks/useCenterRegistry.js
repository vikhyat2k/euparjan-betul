import { useState, useEffect, useCallback } from 'react';
import { REPORT_TYPES } from '../constants/reportSchemas.js';
import { CENTER_CATEGORIES } from '../constants/centerMapping.js';
import { getReportData, ingestReportData } from '../utils/dataIngestion.js';
import {
  createBaselineRegistry,
  normalizeRegistry,
  resolveCenterCategoryAtDate,
} from '../utils/centerCategoryRegistry.js';

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

let sharedRegistryState = {
  registry: createBaselineRegistry(CENTER_CATEGORIES),
  authConfigured: false,
  authModes: [],
  renderSyncConfigured: false,
};
let hasLoadedOnce = false;
let lastIngestedSig = '';
let isSelfIngesting = false;
let inFlightLoad = null;

function getRegistrySignature(reg) {
  const tr = Array.isArray(reg?.transitions) ? reg.transitions : [];
  const last = tr[tr.length - 1];
  return `${reg?.updatedAt || ''}|${tr.length}|${last?.id || ''}|${last?.status || ''}`;
}

async function fetchOrLoadRegistry({ force = false } = {}) {
  if (!force && hasLoadedOnce) return sharedRegistryState;
  if (!force && inFlightLoad) return inFlightLoad;

  inFlightLoad = (async () => {
    try {
      const res = await fetch(`${BASE_PREFIX}/api/center-registry?t=${Date.now()}`);
      if (res.ok) {
        const body = await res.json();
        const registry = normalizeRegistry(body?.registry || body, CENTER_CATEGORIES);
        sharedRegistryState = {
          registry,
          authConfigured: Boolean(body?.authConfigured),
          authModes: Array.isArray(body?.authModes) ? body.authModes : [],
          renderSyncConfigured: Boolean(body?.renderSyncConfigured),
        };
        hasLoadedOnce = true;
        const sig = getRegistrySignature(registry);
        if (registry.transitions.length > 0 && sig !== lastIngestedSig) {
          lastIngestedSig = sig;
          isSelfIngesting = true;
          try {
            await ingestReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY, [registry], {
              filename: 'center_category_history.json (api-sync)',
            }).catch(() => {});
          } finally {
            isSelfIngesting = false;
          }
        }
        return sharedRegistryState;
      }
    } catch {
      // Fallback to IndexedDB cache when offline or API unavailable
    }

    try {
      const cached = await getReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY);
      if (cached?.data) {
        sharedRegistryState = {
          ...sharedRegistryState,
          registry: normalizeRegistry(cached.data, CENTER_CATEGORIES),
        };
        hasLoadedOnce = true;
        return sharedRegistryState;
      }
    } catch {
      // Fallback cleanly to baseline
    }

    sharedRegistryState = {
      ...sharedRegistryState,
      registry: createBaselineRegistry(CENTER_CATEGORIES),
    };
    hasLoadedOnce = true;
    return sharedRegistryState;
  })().finally(() => {
    inFlightLoad = null;
  });

  return inFlightLoad;
}

function dispatchRegistryUpdate(nextRegistry) {
  if (nextRegistry) {
    sharedRegistryState = {
      ...sharedRegistryState,
      registry: normalizeRegistry(nextRegistry, CENTER_CATEGORIES),
    };
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('euparjan:center-registry-updated'));
  }
}

export function useCenterRegistry() {
  const [state, setState] = useState(() => ({
    ...sharedRegistryState,
    loading: true,
    error: null,
  }));

  const reload = useCallback(async (opts = { force: true }) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const loaded = await fetchOrLoadRegistry(opts);
      setState({
        ...loaded,
        loading: false,
        error: null,
      });
      return loaded;
    } catch (err) {
      setState((s) => ({
        ...s,
        loading: false,
        error: err?.message || 'Failed to load center category registry',
      }));
      return null;
    }
  }, []);

  useEffect(() => {
    reload({ force: false });
  }, [reload]);

  useEffect(() => {
    const syncLocal = () => {
      setState((s) => ({
        ...s,
        ...sharedRegistryState,
        loading: false,
      }));
    };
    const onDataUpdated = (ev) => {
      if (isSelfIngesting) return;
      const rType = ev?.detail?.reportType;
      if (rType === REPORT_TYPES.CENTER_CATEGORY_REGISTRY) {
        reload({ force: true });
      }
    };
    const onDataSynced = () => reload({ force: true });
    window.addEventListener('euparjan:center-registry-updated', syncLocal);
    window.addEventListener('euparjan:data-updated', onDataUpdated);
    window.addEventListener('euparjan:data-synced', onDataSynced);
    return () => {
      window.removeEventListener('euparjan:center-registry-updated', syncLocal);
      window.removeEventListener('euparjan:data-updated', onDataUpdated);
      window.removeEventListener('euparjan:data-synced', onDataSynced);
    };
  }, [reload]);

  const getProfile = useCallback(
    (pcId, dateInput = null) =>
      resolveCenterCategoryAtDate(pcId, dateInput, state.registry, CENTER_CATEGORIES),
    [state.registry]
  );

  const resolveCategory = useCallback(
    (pcId, dateInput = null) =>
      resolveCenterCategoryAtDate(pcId, dateInput, state.registry, CENTER_CATEGORIES).category,
    [state.registry]
  );

  const submitConversion = useCallback(async (payload, adminPin) => {
    const res = await fetch(`${BASE_PREFIX}/api/center-transitions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Pin': String(adminPin || '').trim(),
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.error || `Failed to save conversion (${res.status})`);
    }
    const normalized = normalizeRegistry(body.registry, CENTER_CATEGORIES);
    lastIngestedSig = getRegistrySignature(normalized);
    isSelfIngesting = true;
    try {
      await ingestReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY, [normalized], {
        filename: 'center_category_history.json (admin)',
      }).catch(() => {});
    } finally {
      isSelfIngesting = false;
    }
    dispatchRegistryUpdate(normalized);
    return body;
  }, []);

  const voidTransition = useCallback(async (id, payload, adminPin) => {
    const res = await fetch(`${BASE_PREFIX}/api/center-transitions/${encodeURIComponent(id)}/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Pin': String(adminPin || '').trim(),
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.error || `Failed to void transition (${res.status})`);
    }
    const normalized = normalizeRegistry(body.registry, CENTER_CATEGORIES);
    lastIngestedSig = getRegistrySignature(normalized);
    isSelfIngesting = true;
    try {
      await ingestReportData(REPORT_TYPES.CENTER_CATEGORY_REGISTRY, [normalized], {
        filename: 'center_category_history.json (admin)',
      }).catch(() => {});
    } finally {
      isSelfIngesting = false;
    }
    dispatchRegistryUpdate(normalized);
    return body;
  }, []);

  const pushRegistryToRender = useCallback(async (adminPin) => {
    const res = await fetch(`${BASE_PREFIX}/api/center-registry/push-render`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Pin': String(adminPin || '').trim(),
      },
      body: JSON.stringify({}),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.error || `Render sync failed (${res.status})`);
    }
    return body;
  }, []);

  return {
    registry: state.registry,
    authConfigured: state.authConfigured,
    authModes: state.authModes,
    renderSyncConfigured: state.renderSyncConfigured,
    loading: state.loading,
    error: state.error,
    reload,
    getProfile,
    resolveCategory,
    submitConversion,
    voidTransition,
    pushRegistryToRender,
  };
}
