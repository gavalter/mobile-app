import type {
  AiStructuredResponse,
  Lead,
  Order,
  OverviewSummary,
  Product,
} from '../types';

const DB_NAME = 'gavalter-offline-v1';
const DB_VERSION = 1;
const STORE_CACHE = 'cache';
const STORE_QUEUE = 'syncQueue';

export interface OfflineMutation {
  id: string;
  label: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  baseUpdatedAt?: string | null;
  entityType: 'lead' | 'customer' | 'warranty' | 'generic';
  entityId?: string;
  attempts: number;
  status: 'pending' | 'conflict' | 'failed';
  lastError: string;
  createdAt: string;
}

export interface OfflineCacheSnapshot {
  overview: OverviewSummary | null;
  leads: Lead[];
  products: Product[];
  orders: Order[];
  updatedAt: string | null;
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline store'));
  });
}

export async function cacheRecords<T>(key: string, data: T): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put({ data, savedAt: new Date().toISOString() }, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Best-effort offline cache
  }
}

export async function getCachedRecords<T>(key: string): Promise<{ data: T; savedAt: string } | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openDb();
    const res = await new Promise<{ data: T; savedAt: string } | null>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).get(key);
      req.onsuccess = () => resolve((req.result as { data: T; savedAt: string }) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function clearAllOfflineData(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_CACHE, STORE_QUEUE], 'readwrite');
      tx.objectStore(STORE_CACHE).clear();
      tx.objectStore(STORE_QUEUE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export async function enqueueOfflineMutation(
  op: Omit<OfflineMutation, 'id' | 'attempts' | 'status' | 'lastError' | 'createdAt'>
): Promise<OfflineMutation> {
  const item: OfflineMutation = {
    ...op,
    id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    attempts: 0,
    status: 'pending',
    lastError: '',
    createdAt: new Date().toISOString(),
  };
  if (!isIndexedDbAvailable()) return item;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return item;
}

export async function getSyncQueue(): Promise<OfflineMutation[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openDb();
    const items = await new Promise<OfflineMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineMutation[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function updateQueueItem(item: OfflineMutation): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function removeQueueItem(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export interface FlushResult {
  synced: number;
  conflicts: number;
  failed: number;
}

export async function flushSyncQueue(
  execute: (item: OfflineMutation) => Promise<{ ok: boolean; conflict?: boolean; error?: string }>
): Promise<FlushResult> {
  const queue = await getSyncQueue();
  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of queue) {
    if (item.status === 'conflict') {
      conflicts += 1;
      continue;
    }
    const res = await execute(item);
    if (res.ok) {
      await removeQueueItem(item.id);
      synced += 1;
    } else if (res.conflict) {
      await updateQueueItem({
        ...item,
        status: 'conflict',
        attempts: item.attempts + 1,
        lastError: res.error || 'Server record changed since you went offline.',
      });
      conflicts += 1;
    } else {
      await updateQueueItem({
        ...item,
        status: 'failed',
        attempts: item.attempts + 1,
        lastError: res.error || 'Sync failed; will retry when online.',
      });
      failed += 1;
    }
  }

  return { synced, conflicts, failed };
}

/**
 * Deterministic offline assistant grounded strictly in IndexedDB-cached records.
 * Never claims cloud Gemini ran offline.
 */
export async function runOfflineLocalAssistant(query: string): Promise<AiStructuredResponse> {
  const started = Date.now();
  const [ovCache, leadsCache, productsCache] = await Promise.all([
    getCachedRecords<OverviewSummary>('overview'),
    getCachedRecords<Lead[]>('leads'),
    getCachedRecords<Product[]>('products'),
  ]);

  const overview = ovCache?.data ?? null;
  const leads = leadsCache?.data ?? [];
  const products = productsCache?.data ?? overview?.products ?? [];
  const savedAt = ovCache?.savedAt || leadsCache?.savedAt || null;

  const q = query.toLowerCase();
  const activeLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const pipelineUgx = activeLeads.reduce((s, l) => s + (l.estimatedValueUgx || 0), 0);
  const nowStart = new Date();
  nowStart.setHours(0, 0, 0, 0);
  const overdueLeads = activeLeads.filter(
    (l) => l.nextFollowUpAt && new Date(l.nextFollowUpAt).getTime() < nowStart.getTime()
  );

  const keyPoints: string[] = [];
  let answer = '';

  if (q.includes('price') || q.includes('margin') || q.includes('product') || q.includes('cost')) {
    if (products.length === 0) {
      answer = 'No cached products are available offline yet. Reconnect once while signed in to cache your catalog.';
    } else {
      answer = `Offline catalog check across ${products.length} cached product${products.length === 1 ? '' : 's'}. Cloud Gemini is unavailable offline, so figures below are deterministic calculations from your local cache.`;
      for (const p of products) {
        const landed = p.supplierCostUgx + p.deliveryCostUgx;
        if (p.unitPriceUgx > 0 && landed > 0) {
          const profit = p.unitPriceUgx - landed;
          const pct = Math.round((profit / p.unitPriceUgx) * 1000) / 10;
          keyPoints.push(`${p.name} (${p.sku}): Price UGX ${p.unitPriceUgx.toLocaleString()} · Landed UGX ${landed.toLocaleString()} · Margin ${pct}%`);
        } else {
          keyPoints.push(`${p.name} (${p.sku}): Pricing incomplete (Price UGX ${p.unitPriceUgx.toLocaleString()}, Supplier UGX ${p.supplierCostUgx.toLocaleString()}, Delivery UGX ${p.deliveryCostUgx.toLocaleString()}).`);
        }
      }
    }
  } else {
    answer = `Offline local mode — cloud Gemini is unavailable. From your cached workspace${savedAt ? ` (saved ${new Date(savedAt).toLocaleString()})` : ''}, you have ${leads.length} lead${leads.length === 1 ? '' : 's'} (${activeLeads.length} active) with UGX ${pipelineUgx.toLocaleString()} in pipeline value and ${overdueLeads.length} overdue follow-up${overdueLeads.length === 1 ? '' : 's'}.`;
    keyPoints.push(`Orders recorded: ${overview?.ordersCount ?? 0} · Sales: UGX ${(overview?.totalSalesUgx ?? 0).toLocaleString()}`);
    keyPoints.push(`Overdue follow-ups: ${overdueLeads.length} · Due today: ${overview?.dueTodayCount ?? 0}`);
    if (overdueLeads.length > 0) {
      keyPoints.push(
        `Top overdue: ${overdueLeads
          .slice(0, 3)
          .map((l) => l.companyName)
          .join(', ')}`
      );
    }
    keyPoints.push(`Cached products: ${products.length}`);
  }

  return {
    mode: 'summary',
    answer,
    keyPoints,
    sourcesUsed: savedAt ? ['IndexedDB Offline Cache'] : ['Empty Offline Cache'],
    warnings: [
      'Offline local mode — cloud Gemini is unavailable. Reconnect for full AI briefings, outreach drafting, and live record updates.',
    ],
    suggestedFollowUps: [
      'Check product pricing and margin readiness',
      'Summarize our current business status from cached records',
    ],
    readOnlyNotice: true,
    meta: {
      model: 'offline-local-deterministic',
      storageMode: 'local_workspace',
      userRole: 'sales',
      latencyMs: Date.now() - started,
      generatedAt: new Date().toISOString(),
    },
  };
}
