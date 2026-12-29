// Bringing photos, RTIs and projects in, and the demo captures.

import { attempt, busy } from './dom.js';
import { createProject } from '../lib/store.js';
import { newMeta, timestampName, applyLights } from '../lib/project.js';
import { classify, readProject, readRTI, readLP } from '../lib/exchange.js';
import { readZip } from '../lib/zip.js';
import { imageSize } from '../lib/images.js';
import { runJob } from '../lib/jobs.js';

const leaf = (n) => n.split(/[\\/]/).pop();

/** Photo names as they were when they are usable and unique, else frame_000.jpg, … */
export function frameNames(names, taken = []) {
  const clean = names.map((n) => leaf(n).normalize('NFC').replace(/[^\p{L}\p{N}._ -]/gu, '_'));
  const all = new Set([...taken, ...clean].map((n) => n.toLowerCase()));
  if (all.size === taken.length + clean.length) return clean;
  let k = taken.length;
  return clean.map((n) => `frame_${String(k++).padStart(3, '0')}.${n.split('.').pop().toLowerCase()}`);
}

/** Imports a list of File objects: loose photos with or without a .lp, zips, or a folder. Returns projects. */
export async function importFiles(list) {
  if (!list.length) return [];
  const b = busy(`Reading ${list.length === 1 ? list[0].name : `${list.length} files`}…`);
  try {
    const loose = [], out = [];
    for (const f of list) {
      if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') out.push(...(await importSet(await readZip(f), f.name.replace(/\.zip$/i, ''), b)));
      else loose.push({ name: f.webkitRelativePath || f.name, size: f.size, blob: async () => f });
    }
    if (loose.length) {
      const folder = list[0].webkitRelativePath?.split('/')[0];
      out.push(...(await importSet(loose, folder || null, b)));
    }
    return out;
  } finally { b.close(); }
}

async function importSet(files, name, b) {
  const what = classify(files);
  if (what.projects) {
    const out = [];
    for (const [i, prefix] of what.projects.entries()) {
      b.set(i / what.projects.length, `Importing project ${i + 1} of ${what.projects.length}…`);
      const { meta, files: f } = await readProject(files, prefix);
      out.push(await createProject(meta, f));
    }
    return out;
  }
  if (what.rti !== undefined) {
    b.set(0.3, 'Importing RTI…');
    const { info, files: f } = await readRTI(files, what.rti);
    const meta = newMeta((leaf(what.rti.replace(/\/$/, '')) || name || 'Imported RTI').replace(/ RTI$/, ''), 'rti-import');
    Object.assign(meta, { frameWidth: info.width, frameHeight: info.height, rti: { basis: info.type, width: info.width, height: info.height, lightsUsed: Math.floor((info.lights?.length ?? 0) / 3), date: meta.created, seconds: 0 } });
    if (info.pixelSizeInMM > 0) meta.pixelSizeMM = info.pixelSizeInMM;
    const all = new Map([['rti/info.json', new Blob([JSON.stringify(info)], { type: 'application/json' })]]);
    for (const [n, blob] of f) all.set(`rti/${n}`, blob);
    return [await createProject(meta, all)];
  }
  if (!what.photos.length) throw new Error(what.lp ? 'Choose the photos together with the .lp file, or open a project and use the light file there.' : 'No photos, RTI or project found in these files.');
  const names = frameNames(what.photos.map((p) => p.name));
  const all = new Map();
  for (const [i, p] of what.photos.entries()) { b.set(i / what.photos.length, `Importing photo ${i + 1} of ${what.photos.length}…`); all.set(`frames/${names[i]}`, await p.blob()); }
  const meta = newMeta(name || timestampName('Import'), 'files');
  meta.frames = names;
  [meta.frameWidth, meta.frameHeight] = await imageSize(all.get(`frames/${names[0]}`), names[0]);
  if (what.lp) applyLights(meta, await readLP(what.lp));
  return [await createProject(meta, all)];
}

export async function makeDemo(kind) {
  return attempt(async () => {
    const b = busy('Rendering demo capture…', { cancel: true });
    try {
      const r = await runJob('demo', { kind }, (f) => b.set(f), b.signal);
      const meta = newMeta(kind === 'tablet' ? 'Demo tablet' : 'Demo silk lampas', kind === 'tablet' ? 'demo' : 'demo-textile');
      // the circle starts slightly off so there is something to adjust
      Object.assign(meta, { frames: r.files.map((f) => f.name), frameWidth: r.width, frameHeight: r.height, sphere: { cx: r.sphere.cx + 6, cy: r.sphere.cy - 4, r: r.sphere.r * 0.97 } });
      if (kind !== 'tablet') meta.sphereDiameterMM = 40;
      return await createProject(meta, new Map(r.files.map((f) => [`frames/${f.name}`, f.blob])));
    } finally { b.close(); }
  });
}
