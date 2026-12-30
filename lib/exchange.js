// Files in and out: RTIs in relight's web format, photos with a .lp light file, and whole projects.
// Everything works on lists of files [{ name, blob: () => Promise<Blob> }], so zips, folders and loose
// files are handled the same way. Follows RTIImport.swift and Exporter.swift of the iPhone app.

import { BASES } from './basis.js';
import { parseLP, writeLP } from './lp.js';
import { calibrationCSV } from './pallet.js';
import { usableIndices, safeName } from './project.js';

const dirOf = (n) => n.slice(0, n.lastIndexOf('/') + 1);
const leaf = (n) => n.slice(n.lastIndexOf('/') + 1);
const IMAGE = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif|tiff?)$/i;
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Works out what a set of files holds.
 * @returns {{ projects: string[] } | { rti: string } | { photos: object[], lp: object|null }}
 *          projects and rti are folder prefixes ('' or ending in '/').
 */
export function classify(files) {
  const projects = files.filter((f) => leaf(f.name) === 'project.json').map((f) => dirOf(f.name));
  if (projects.length) return { projects };
  const infos = files.filter((f) => leaf(f.name) === 'info.json').map((f) => dirOf(f.name));
  if (infos.length) return { rti: infos.sort((a, b) => a.split('/').length - b.split('/').length)[0] };
  const photos = files.filter((f) => IMAGE.test(f.name)).sort((a, b) => natural.compare(a.name, b.name));
  return { photos, lp: files.find((f) => /\.lp$/i.test(f.name)) ?? null };
}

/** Checks info.json of a relight folder; throws a message a user can act on. */
export function checkInfo(info) {
  const k = BASES[info?.type]?.nCoeffs;
  const m = info?.materials?.[0];
  if (!info || !info.width || !info.height || !info.materials) throw new Error(NO_RTI);
  if (info.colorspace !== 'rgb' || !k || info.nplanes !== 3 * k || m?.scale?.length !== info.nplanes || m?.bias?.length !== info.nplanes) {
    throw new Error(`This RTI is type “${info.type}”, colorspace “${info.colorspace}”. relightCam opens PTM and HSH RTIs in the rgb colorspace, such as its own exports or relight-cli with -b ptm -p 18 or -b hsh -p 27.`);
  }
  return info;
}
const NO_RTI = "No info.json found: this isn't an RTI in relight's web format (a zip or folder with info.json and plane_0, plane_1, …).";

/** Files of the RTI in folder `prefix`: { info, files: Map<name, Blob> } with only what the viewers need. */
export async function readRTI(files, prefix) {
  const get = (n) => files.find((f) => f.name === prefix + n);
  const file = get('info.json');
  if (!file) throw new Error(NO_RTI);
  let info;
  try { info = JSON.parse(await (await file.blob()).text()); } catch { throw new Error(NO_RTI); }
  checkInfo(info);
  const out = new Map();
  for (let j = 0; j < info.nplanes / 3; j++) {
    const n = `plane_${j}.${info.format}`;
    const f = get(n);
    if (!f) throw new Error(`The RTI is incomplete: ${n} is missing.`);
    out.set(n, await f.blob());
  }
  for (const n of ['normals.png', 'mask.png']) { const f = get(n); if (f) out.set(n, await f.blob()); }
  return { info, files: out };
}

/** A project folder saved by the iPhone app or by a backup of this one: { meta, files: Map<path, Blob> }. */
export async function readProject(files, prefix) {
  const get = (n) => files.find((f) => f.name.normalize('NFC') === (prefix + n).normalize('NFC'));
  let meta;
  try { meta = JSON.parse(await (await get('project.json').blob()).text()); } catch { throw new Error(`${prefix}project.json can't be read.`); }
  if (!Array.isArray(meta.frames) || typeof meta.name !== 'string') throw new Error(`${prefix}project.json isn't a relightCam project.`);
  meta.excluded ??= [];
  if (prefix) meta.folder = prefix.split('/').at(-2); // the app links the pieces of a large cloth by the names of their folders
  const out = new Map();
  for (const f of meta.frames) {
    const e = get(`frames/${f}`);
    if (!e) throw new Error(`The project “${meta.name}” is incomplete: frames/${f} is missing.`);
    out.set(`frames/${f}`, await e.blob());
  }
  if (meta.rti) {
    try {
      const r = await readRTI(files, `${prefix}rti/`);
      out.set('rti/info.json', new Blob([JSON.stringify(r.info, null, 2)], { type: 'application/json' }));
      for (const [n, b] of r.files) out.set(`rti/${n}`, b);
    } catch { delete meta.rti; }
  }
  const lights = get('lights.lp');
  if (lights) out.set('lights.lp', await lights.blob());
  const comp = get('composite.jpg');
  if (comp) out.set('composite.jpg', await comp.blob()); else delete meta.compositeCount;
  return { meta, files: out };
}

export const readLP = async (file) => parseLP(await (await file.blob()).text(), leaf(file.name).replace(/\.lp$/i, ''));

// ---------- exports: lists for zipBlob ----------
/** relight web format + the OpenLIME viewer page; `extra` holds the viewer's files */
export async function rtiExport(meta, load, extra) {
  const name = safeName(`${meta.name} RTI`);
  const info = JSON.parse(await (await load('rti/info.json')).text());
  const entries = [{ name: `${name}/info.json`, data: JSON.stringify(info, null, 2) }];
  for (let j = 0; j < info.nplanes / 3; j++) entries.push({ name: `${name}/plane_${j}.${info.format}`, data: await load(`rti/plane_${j}.${info.format}`) });
  for (const n of ['normals.png', 'mask.png']) { const b = await load(`rti/${n}`); if (b) entries.push({ name: `${name}/${n}`, data: b }); }
  for (const e of extra) entries.push({ name: `${name}/${e.name}`, data: e.data });
  const c = meta.pallet, r = meta.rti;
  let notes = '';
  if (c) {
    if (c.observed.length) {
      entries.push({ name: `${name}/calibration.csv`, data: calibrationCSV(c) });
      notes += 'calibration.csv           the 12 patches of the colour card: photo, reference and colour difference (ΔE00).\n';
    }
    notes += `Scale: ${c.mmPerPixel.toFixed(5)} mm per photo pixel, from the 50 mm marks on the calibration pallet.\n`;
    if (c.takenFrom) notes += `The pallet was scanned in: ${c.takenFrom}\n`;
  }
  if (r?.colour) notes += `Colours corrected with: ${r.colour}\n`;
  entries.push({ name: `${name}/README.txt`, data: `relightCam web export — ${meta.name}

info.json + plane_*.jpg   relight web format (type "${r?.basis ?? info.type}", colorspace "rgb"),
                          ${info.width}×${info.height}, fitted from ${r?.lightsUsed ?? 0} photos.
normals.png               photometric-stereo normal map (x right, y up, z towards the camera).
index.html                OpenLIME viewer (from cnr-isti-vclab/relight/demo).
${notes}
Browsers block local files, so serve the folder instead of double-clicking index.html:
    cd "<this folder>" && python3 -m http.server 8000
then open http://localhost:8000. Any static web host works too.
The zip also opens in relightCam on the web and on the iPhone (Import an RTI).
` });
  return { name, entries };
}

/** Photos + a relight .lp file (light directions), ready for RelightLab / relight-cli on a desktop. */
export async function captureExport(meta, load) {
  const name = safeName(`${meta.name} photos`);
  const usable = usableIndices(meta);
  const idx = usable.length ? usable : meta.frames.map((_, i) => i);
  const entries = [];
  for (const i of idx) entries.push({ name: `${name}/${meta.frames[i]}`, data: await load(`frames/${meta.frames[i]}`) });
  if (usable.length) entries.push({ name: `${name}/${safeName(meta.name)}.lp`, data: writeLP(idx.map((i) => meta.frames[i]), idx.map((i) => meta.highlights[i].dir)) });
  return { name, entries };
}

/** The whole project, in the folder layout of the iPhone app. before: name of the scan that this piece of a cloth was laid against */
export async function projectExport(meta, load, paths, before) {
  const name = safeName(meta.name), { folder, whiteFrom, follows, ...rest } = meta;
  if (follows && before) rest.follows = { scan: safeName(before), moved: follows.moved ?? 'left' };
  const entries = [{ name: `${name}/project.json`, data: JSON.stringify(rest, null, 2) }];
  for (const p of paths) entries.push({ name: `${name}/${p}`, data: await load(p) });
  return { name, entries };
}
