// Room for large intermediate results, in a file that only this site can see (OPFS), so they don't fill the memory.
// Where the browser has no such files (a private window), they are kept as blobs. Runs in a worker.

const NAME = 'join-', bytes = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

/** { write(key, Float32Array), read(key) → Float32Array, close() } */
export async function scratchFile() {
  try {
    const dir = await navigator.storage.getDirectory(), name = NAME + crypto.randomUUID();
    for await (const old of dir.keys()) if (old.startsWith(NAME)) await dir.removeEntry(old).catch(() => {}); // left by a join that was stopped; one in another tab is locked
    const file = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle(), at = new Map();
    let end = 0;
    return {
      write(key, v) {
        const b = bytes(v);
        if (file.write(b, { at: end }) < b.length) throw new DOMException('No room', 'QuotaExceededError');
        at.set(key, [end, v.length]);
        end += b.length;
      },
      read(key) { const [from, n] = at.get(key), v = new Float32Array(n); file.read(bytes(v), { at: from }); return v; },
      async close() { file.close(); await dir.removeEntry(name).catch(() => {}); },
    };
  } catch (e) {
    if (e.name === 'QuotaExceededError') throw e;
    const all = new Map();
    return { write: (key, v) => { all.set(key, new Blob([v])); }, read: async (key) => new Float32Array(await all.get(key).arrayBuffer()), close: async () => all.clear() };
  }
}
