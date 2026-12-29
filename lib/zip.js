// Zip reading and writing without a library. Works in browsers, workers and Node.
// Writing stores without compression (photos and JPEG planes don't shrink anyway); reading handles stored
// and deflated entries, as made by this app, Finder, Windows Explorer and the iPhone's Files app.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();

/**
 * Zips entries [{ name, data: string|Uint8Array|Blob }] into a Blob. Blobs are read one at a time for their
 * checksum and then passed on as they are, so a project with hundreds of MB of photos fits in memory.
 * With align = 64 (USDZ), every file's data starts at a multiple of 64 bytes.
 */
export async function zipBlob(entries, { type = 'application/zip', align = 0, now = new Date(), progress } = {}) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0;
  for (const [i, e] of entries.entries()) {
    const name = enc.encode(e.name);
    const isBlob = typeof Blob !== 'undefined' && e.data instanceof Blob;
    const bytes = isBlob ? new Uint8Array(await e.data.arrayBuffer()) : typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const crc = crc32(bytes);
    const extra = align ? 4 + ((align - ((offset + 30 + name.length + 4) % align)) % align) : 0;
    const h = new DataView(new ArrayBuffer(30 + name.length + extra));
    const head = (v, o) => { // fields shared by the local and the central header
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x0800, true); // UTF-8 names
      v.setUint16(o + 6, time, true);
      v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, bytes.length, true);
      v.setUint32(o + 18, bytes.length, true);
      v.setUint16(o + 22, name.length, true);
    };
    h.setUint32(0, 0x04034b50, true);
    head(h, 4);
    h.setUint16(28, extra, true);
    new Uint8Array(h.buffer).set(name, 30);
    if (extra) { h.setUint16(30 + name.length, 0x1986, true); h.setUint16(32 + name.length, extra - 4, true); }
    parts.push(h.buffer, isBlob ? e.data : bytes);
    const c = new DataView(new ArrayBuffer(46 + name.length));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    head(c, 6);
    c.setUint32(42, offset, true);
    new Uint8Array(c.buffer).set(name, 46);
    central.push(c.buffer);
    offset += h.byteLength + bytes.length;
    if (offset > 0xfffffffe) throw new Error('This export is larger than 4 GB, which a plain zip file can\'t hold.');
    progress?.((i + 1) / entries.length);
  }
  const cdSize = central.reduce((s, a) => s + a.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type });
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', json: 'application/json' };
export const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] ?? '';

/**
 * Lists the files in a zip: [{ name, blob: () => Promise<Blob> }]. Contents are only read when asked for.
 * Skips folders and macOS resource forks, and refuses paths that point outside the zip.
 */
export async function readZip(file) {
  const read = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const damaged = (what) => new Error(`The zip file is damaged (${what}).`);
  const n = file.size;
  if (n < 22) throw new Error("This isn't a zip file.");
  // end of central directory record: the last signature within the final 64 KiB (+ 22 bytes)
  const tailAt = Math.max(0, n - 22 - 65535);
  const tail = await read(tailAt, n);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("This isn't a zip file.");
  const count = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdAt = tail.getUint32(e + 16, true);
  if (count === 0xffff || cdAt === 0xffffffff) throw new Error("This zip is larger than 4 GB (ZIP64), which this app can't unpack.");
  const cd = await read(cdAt, cdAt + cdSize);
  const out = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw damaged('central directory');
    const flags = cd.getUint16(p + 8, true), method = cd.getUint16(p + 10, true);
    const csize = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const local = cd.getUint32(p + 42, true);
    if (p + 46 + nameLen > cd.byteLength) throw damaged('file name');
    const raw = new Uint8Array(cd.buffer, p + 46, nameLen);
    // names without the UTF-8 flag are often UTF-8 anyway (Finder)
    let name;
    try { name = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { name = new TextDecoder('windows-1252').decode(raw); }
    name = name.normalize('NFC');
    p += 46 + nameLen + cd.getUint16(p + 30, true) + cd.getUint16(p + 32, true);
    const comps = name.split('/').filter(Boolean);
    if (name.endsWith('/') || !comps.length || comps[0] === '__MACOSX' || comps.at(-1).startsWith('._')) continue;
    if (name.startsWith('/') || comps.includes('..') || name.includes('\\')) throw damaged(`unsafe path ${name}`);
    if (flags & 1) throw new Error("This zip is encrypted, which this app can't unpack.");
    if (method !== 0 && method !== 8) throw new Error(`This zip uses compression method ${method}, which this app can't unpack.`);
    out.push({
      name: comps.join('/'),
      size: usize,
      blob: async () => {
        const h = await read(local, local + 30);
        if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw damaged(name);
        const start = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        if (start + csize > n) throw damaged(name);
        const type = mimeOf(name);
        const part = file.slice(start, start + csize, type);
        if (method === 0) return part;
        const b = await new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        if (b.size !== usize) throw damaged(name);
        return b.slice(0, b.size, type);
      },
    });
  }
  return out;
}
