// Projects on this device, in IndexedDB: one record per project (its metadata) and one per file, keyed by
// project id and path ("frames/frame_000.jpg", "rti/info.json", …), like the folders of the iPhone app.

const DB = 'relightcam', VERSION = 1;
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('projects', { keyPath: 'id' });
      r.result.createObjectStore('files', { keyPath: ['id', 'path'] });
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); resolve(r.result); };
    r.onerror = () => { opening = null; reject(new Error(`This browser can't store projects (${r.error?.message ?? 'IndexedDB is off'}). A private window may be the cause.`)); };
  });
  return opening;
}

/** Runs `work(tx)` in one transaction and resolves when it is really on disk. */
async function transact(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    const failed = () => reject(tx.error?.name === 'QuotaExceededError'
      ? new Error('There is no room left on this device for this project. Delete a project or free up storage.')
      : tx.error ?? new Error('Saving failed.'));
    tx.oncomplete = () => resolve(result);
    tx.onerror = failed;
    tx.onabort = failed;
    const req = work(tx);
    if (req) req.onsuccess = () => { result = req.result; };
  });
}

const range = (id) => IDBKeyRange.bound([id], [id, []]);

export class Project {
  constructor(id, meta) { this.id = id; this.meta = meta; }

  save() { return transact(['projects'], 'readwrite', (tx) => tx.objectStore('projects').put({ id: this.id, meta: this.meta })); }

  /** Blob, or null when there is no such file */
  async load(path) {
    const r = await transact(['files'], 'readonly', (tx) => tx.objectStore('files').get([this.id, path]));
    return r ? r.blob : null;
  }

  put(path, blob) { return transact(['files'], 'readwrite', (tx) => tx.objectStore('files').put({ id: this.id, path, blob })); }

  /** Writes several files and the metadata together. Files under the prefix `clear` and the paths in `gone` go first. */
  putAll(files, { clear, gone = [] } = {}) {
    return transact(['files', 'projects'], 'readwrite', (tx) => {
      const s = tx.objectStore('files');
      if (clear) s.delete(IDBKeyRange.bound([this.id, clear], [this.id, `${clear}\uffff`]));
      for (const path of gone) s.delete([this.id, path]);
      for (const [path, blob] of files) s.put({ id: this.id, path, blob });
      tx.objectStore('projects').put({ id: this.id, meta: this.meta });
    });
  }

  async paths() {
    const keys = await transact(['files'], 'readonly', (tx) => tx.objectStore('files').getAllKeys(range(this.id)));
    return keys.map((k) => k[1]);
  }

  frame(i) { return this.load(`frames/${this.meta.frames[i]}`); }

  /** first photo, or for an imported RTI its first plane (which looks like the plain image) */
  async thumbnailSource() {
    if (this.meta.frames.length) return this.frame(0);
    return (await this.load('preview.jpg')) ?? (await this.load('rti/plane_0.jpg')) ?? this.load('rti/plane_0.png');
  }

  remove() {
    return transact(['files', 'projects'], 'readwrite', (tx) => {
      tx.objectStore('files').delete(range(this.id));
      tx.objectStore('projects').delete(this.id);
    });
  }
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

/** Creates a project with its files in one go, so a failed import leaves nothing behind. */
export async function createProject(meta, files = new Map()) {
  const taken = new Set((await listProjects()).map((p) => p.meta.name));
  const wanted = meta.name;
  for (let n = 2; taken.has(meta.name); n++) meta.name = `${wanted} ${n}`;
  const p = new Project(newId(), meta);
  await p.putAll(files);
  // ask the browser not to clear projects when the device runs low on storage
  navigator.storage?.persist?.().catch(() => {});
  return p;
}

export async function listProjects() {
  const all = await transact(['projects'], 'readonly', (tx) => tx.objectStore('projects').getAll());
  return all.map((r) => new Project(r.id, r.meta)).sort((a, b) => (a.meta.created < b.meta.created ? 1 : -1));
}

export async function getProject(id) {
  const r = await transact(['projects'], 'readonly', (tx) => tx.objectStore('projects').get(id));
  return r ? new Project(r.id, r.meta) : null;
}

export async function storageUse() {
  try { const e = await navigator.storage.estimate(); return { used: e.usage ?? 0, quota: e.quota ?? 0, kept: await navigator.storage.persisted?.() }; } catch { return null; }
}

// ---------- settings kept for all scans ----------
export const settings = {
  get(key, fallback = null) { try { const v = localStorage.getItem(`relightcam.${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { if (value === null) localStorage.removeItem(`relightcam.${key}`); else localStorage.setItem(`relightcam.${key}`, JSON.stringify(value)); } catch { /* storage off */ } },
};
