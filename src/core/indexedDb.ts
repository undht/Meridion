import type { DriveSyncMeta, RollbackSnapshot, WorkspaceState } from './types';

const DB_NAME = 'meridian-execution-os-v1';
const DB_VERSION = 1;

const STORE_WORKSPACE = 'workspace';
const STORE_MEDIA = 'media';
const STORE_SETTINGS = 'settings';

export interface StoredMediaRecord {
  id: string;
  blob: Blob;
  mimeType: 'image/webp';
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKSPACE)) {
        db.createObjectStore(STORE_WORKSPACE);
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB.'));
    };
  });

  return dbPromise;
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  try {
    const db = await openDatabase();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbPut<T>(
  storeName: string,
  value: T,
  key?: IDBValidKey
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDatabase();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function loadWorkspaceState(): Promise<WorkspaceState | null> {
  return idbGet<WorkspaceState>(STORE_WORKSPACE, 'current');
}

export async function saveWorkspaceStateImmediate(state: WorkspaceState): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await idbPut(STORE_WORKSPACE, state, 'current');
}

// Debounced persistence scheduler to minimize IndexedDB write amplification and RAM churn
let pendingState: WorkspaceState | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleWorkspaceSave(state: WorkspaceState, delayMs = 220): void {
  pendingState = state;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const toWrite = pendingState;
    pendingState = null;
    if (toWrite) {
      void saveWorkspaceStateImmediate(toWrite);
    }
  }, delayMs);
}

export async function flushPendingWorkspaceSave(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingState) {
    const toWrite = pendingState;
    pendingState = null;
    await saveWorkspaceStateImmediate(toWrite);
  }
}

export async function saveRollbackSnapshot(snapshot: RollbackSnapshot): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await idbPut(STORE_WORKSPACE, snapshot, 'rollback');
}

export async function loadRollbackSnapshot(): Promise<RollbackSnapshot | null> {
  return idbGet<RollbackSnapshot>(STORE_WORKSPACE, 'rollback');
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const record: StoredMediaRecord = {
    id,
    blob,
    mimeType: 'image/webp',
    updatedAt: new Date().toISOString(),
  };
  await idbPut(STORE_MEDIA, record);
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  const record = await idbGet<StoredMediaRecord>(STORE_MEDIA, id);
  return record?.blob ?? null;
}

export async function loadAllMediaRecords(): Promise<StoredMediaRecord[]> {
  return idbGetAll<StoredMediaRecord>(STORE_MEDIA);
}

export async function deleteMediaBlob(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await idbDelete(STORE_MEDIA, id);
}

export async function saveGoogleClientId(clientId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const trimmed = clientId.trim();
  if (!trimmed) {
    await idbDelete(STORE_SETTINGS, 'google_client_id');
    return;
  }
  await idbPut(STORE_SETTINGS, trimmed, 'google_client_id');
}

export async function loadGoogleClientId(): Promise<string> {
  const stored = await idbGet<string>(STORE_SETTINGS, 'google_client_id');
  return typeof stored === 'string' ? stored : '';
}

export async function saveDriveSyncMeta(meta: DriveSyncMeta): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await idbPut(STORE_SETTINGS, meta, 'drive_sync_meta');
}

export async function loadDriveSyncMeta(): Promise<DriveSyncMeta> {
  const stored = await idbGet<DriveSyncMeta>(STORE_SETTINGS, 'drive_sync_meta');
  if (stored && typeof stored === 'object') {
    return {
      lastSyncedAt: typeof stored.lastSyncedAt === 'string' ? stored.lastSyncedAt : null,
      fileId: typeof stored.fileId === 'string' ? stored.fileId : null,
      fileName: typeof stored.fileName === 'string' ? stored.fileName : null,
    };
  }
  return { lastSyncedAt: null, fileId: null, fileName: null };
}
