// useSettings — season settings persisted in localStorage
import { useState, useCallback } from 'react';
import { POLICY } from '../constants/policyRules.js';

const STORAGE_KEY = 'euparjan_settings';

const DEFAULT_SETTINGS = {
  seasonCode: 'KMS_2026_27',
  districtName: POLICY.DISTRICT_NAME_DEFAULT,
  seasonStart: POLICY.SEASON_START_DEFAULT,
  seasonEnd: POLICY.SEASON_END_DEFAULT,
  districtTargetMT: '45000',
  unit: 'Qtl', // 'MT' or 'Qtl'
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const saved = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    
    // ── Migrations ──
    let changed = false;

    // Migrate from RMS 2026-27 to KMS 2026-27 defaults
    if (saved.seasonCode !== 'KMS_2026_27') {
      saved.seasonCode = 'KMS_2026_27';
      saved.seasonStart = POLICY.SEASON_START_DEFAULT;
      saved.seasonEnd = POLICY.SEASON_END_DEFAULT;
      if (!saved.districtTargetMT) saved.districtTargetMT = '45000';
      changed = true;
    }

    // Ensure unit exists
    if (!saved.unit) {
      saved.unit = 'Qtl';
      changed = true;
    }

    if (changed) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }
    return saved;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettingsState] = useState(loadSettings);

  const setSettings = useCallback((updates) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...updates };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setSettingsState(DEFAULT_SETTINGS);
  }, []);

  return { settings, setSettings, resetSettings };
}
