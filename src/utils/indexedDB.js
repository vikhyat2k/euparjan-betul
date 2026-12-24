// Thin IndexedDB wrapper (replaces idb package with native API)
// Compatible with the idb-style API used in dataIngestion.js

/**
 * Open (or create) an IndexedDB database.
 * @param {string} name - DB name
 * @param {number} version - DB version
 * @param {Function} upgradeCallback - Called with db object on version upgrade
 * @returns {Promise<IDBDatabase-like>}
 */
const DB_PROMISES = new Map();

export function openDB(name, version, upgradeCallback) {
  const key = `${name}:${version}`;
  if (DB_PROMISES.has(key)) {
    return DB_PROMISES.get(key);
  }
  const promise = new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (upgradeCallback) {
        upgradeCallback(db);
      }
    };

    request.onsuccess = (event) => {
      const db = event.target.result;
      db.onversionchange = () => {
        db.close();
        DB_PROMISES.delete(key);
      };
      resolve(wrapDB(db));
    };

    request.onerror = (event) => {
      DB_PROMISES.delete(key);
      reject(event.target.error);
    };
  });
  DB_PROMISES.set(key, promise);
  return promise;
}

function wrapDB(db) {
  return {
    transaction(storeNames, mode = 'readonly') {
      const tx = db.transaction(storeNames, mode);
      return wrapTransaction(tx);
    },
    close() {
      db.close();
    },
  };
}

function wrapTransaction(tx) {
  const txDone = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  return {
    done: txDone,
    objectStore(storeName) {
      return wrapStore(tx.objectStore(storeName));
    },
  };
}

function wrapStore(store) {
  return {
    put(value) {
      return idbRequest(store.put(value));
    },
    get(key) {
      return idbRequest(store.get(key));
    },
    getAll() {
      return idbRequest(store.getAll());
    },
    delete(key) {
      return idbRequest(store.delete(key));
    },
    clear() {
      return idbRequest(store.clear());
    },
  };
}

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
