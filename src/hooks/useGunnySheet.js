import { useState, useEffect, useCallback } from 'react';
import { fetchLiveGunnySheet, loadCachedGunnySheet } from '../utils/gunnySheet.js';

export function useGunnySheet() {
  const [sheetData, setSheetData] = useState(() => loadCachedGunnySheet());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async ({ force = false } = {}) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchLiveGunnySheet({ force });
      setSheetData(data);
    } catch (err) {
      setError(err?.message || 'Failed to load Bardana Google Sheet');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh({ force: false });
    const onSynced = () => refresh({ force: true });
    window.addEventListener('euparjan:data-synced', onSynced);
    return () => window.removeEventListener('euparjan:data-synced', onSynced);
  }, [refresh]);

  return { sheetData, loading, error, refresh };
}
