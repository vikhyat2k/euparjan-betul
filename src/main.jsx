import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

const KMS_DB_RESET_KEY = 'kms_2026_27_db_cleared';

function clearLegacySeasonDataOnce() {
  if (localStorage.getItem(KMS_DB_RESET_KEY)) {
    return Promise.resolve();
  }
  localStorage.setItem(KMS_DB_RESET_KEY, '1');
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase('euparjan_db');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

clearLegacySeasonDataOnce().then(() => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
