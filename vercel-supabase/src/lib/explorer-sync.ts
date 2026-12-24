export interface SavedExplorerFolder {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAt: string;
  isDefault: boolean;
}

const DB_NAME = 'safeshare_explorer_db';
const STORE_NAME = 'folders';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function supportsFileExplorerPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export async function listExplorerFolders(): Promise<SavedExplorerFolder[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result || []) as SavedExplorerFolder[];
      items.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function pickAndSaveExplorerFolder(): Promise<SavedExplorerFolder> {
  const picker = (window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  if (!picker) {
    throw new Error('Your browser does not support native File Explorer folder picking. Use Chrome or Edge.');
  }
  const handle = await picker({ mode: 'readwrite' });
  const existing = await listExplorerFolders();
  const entry: SavedExplorerFolder = {
    id: crypto.randomUUID(),
    name: handle.name,
    handle,
    addedAt: new Date().toISOString(),
    isDefault: existing.length === 0,
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return entry;
}

export async function setDefaultExplorerFolder(id: string): Promise<void> {
  const all = await listExplorerFolders();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of all) {
      store.put({ ...item, isDefault: item.id === id });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeExplorerFolder(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function ensureReadWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const h = handle as unknown as {
    queryPermission?: (opts: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (opts: { mode: string }) => Promise<PermissionState>;
  };
  if (h.queryPermission) {
    const state = await h.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (h.requestPermission) {
    const state = await h.requestPermission({ mode: 'readwrite' });
    return state === 'granted';
  }
  return true;
}

export async function syncMediaListToExplorerFolder(
  rootHandle: FileSystemDirectoryHandle,
  eventFolderName: string,
  items: { id: string; stored_filename: string; file_url: string; status: string }[],
  onProgress?: (done: number, total: number, skipped: number) => void,
): Promise<{ written: number; skipped: number }> {
  const granted = await ensureReadWritePermission(rootHandle);
  if (!granted) {
    throw new Error('Folder permission denied. Please grant access in File Explorer prompt.');
  }
  const safeFolder = eventFolderName.replace(/[<>:"/\\|?*]/g, '_').trim() || 'Event_Folder';
  const eventDir = await rootHandle.getDirectoryHandle(safeFolder, { create: true });

  const approved = items.filter((m) => m.status === 'approved');
  let written = 0;
  let skipped = 0;

  for (let i = 0; i < approved.length; i++) {
    const m = approved[i];
    const safeName = m.stored_filename.replace(/[<>:"/\\|?*]/g, '_');
    let exists = false;
    try {
      await eventDir.getFileHandle(safeName, { create: false });
      exists = true;
    } catch {
      exists = false;
    }
    if (exists) {
      skipped++;
      onProgress?.(written, approved.length, skipped);
      continue;
    }

    const res = await fetch(m.file_url, { credentials: 'include' });
    if (!res.ok) continue;
    const blob = await res.blob();
    const fileHandle = await eventDir.getFileHandle(safeName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    written++;
    onProgress?.(written, approved.length, skipped);
  }

  return { written, skipped };
}
