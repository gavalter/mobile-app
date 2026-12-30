const DB_NAME = 'gavalter_api_config_v1';
const STORE_NAME = 'settings';
const KEY = 'api_base_url';

let cachedBaseUrl = '';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL starting with https://');
  }
  const isLocalhost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    throw new Error('Only HTTPS backend URLs are allowed (HTTP is restricted to localhost).');
  }
  return parsed.origin;
}

function openConfigDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function initApiBaseUrl(): Promise<string> {
  const envDefault =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL)
      : '';
  const db = await openConfigDb();
  if (db) {
    try {
      const stored = await new Promise<string>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const getReq = tx.objectStore(STORE_NAME).get(KEY);
        getReq.onsuccess = () => resolve(typeof getReq.result === 'string' ? getReq.result : '');
        getReq.onerror = () => resolve('');
      });
      if (stored) {
        cachedBaseUrl = normalizeBaseUrl(stored);
        return cachedBaseUrl;
      }
    } catch {
      // Fallback to env/same-origin
    }
  }
  if (envDefault) {
    try {
      cachedBaseUrl = normalizeBaseUrl(envDefault);
      return cachedBaseUrl;
    } catch {
      // Ignore invalid build-time default
    }
  }
  cachedBaseUrl = '';
  return cachedBaseUrl;
}

export function getApiBaseUrl(): string {
  return cachedBaseUrl;
}

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  return cachedBaseUrl ? `${cachedBaseUrl}${path}` : path;
}

export async function setApiBaseUrl(raw: string): Promise<string> {
  const normalized = normalizeBaseUrl(raw);
  cachedBaseUrl = normalized;
  const db = await openConfigDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      if (normalized) {
        tx.objectStore(STORE_NAME).put(normalized, KEY);
      } else {
        tx.objectStore(STORE_NAME).delete(KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  return normalized;
}
