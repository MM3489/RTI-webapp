// Scans of a cloth that is larger than the dome: put the pieces in a row, and join them into one RTI.

import { h, button, select, hint, warning, progress, dialog, attempt, pick, urls, phone } from './dom.js';
import { getProject, listProjects, createProject } from '../lib/store.js';
import * as P from '../lib/project.js';
import { BASES } from '../lib/basis.js';
import { shift } from '../lib/join.js';
import { runJob, framesOf } from '../lib/jobs.js';
import { thumbnail, rtiPreview } from '../lib/images.js';
import { lightsFile } from '../lib/lp.js';
import { isoNow } from '../lib/pallet.js';
import { importFiles } from './importing.js';
import { lightsOf } from './domestate.js';

const MOVED = [[undefined, 'Find it for me'], ['left', 'To the left'], ['right', 'To the right'], ['up', 'Up'], ['down', 'Down']];
const DOUBT = {
  weak: (a, b) => `“${b}” fits on “${a}”, but not clearly. Look closely at the border between them.`,
  repeats: (a, b) => `The pattern repeats, so “${b}” fits on “${a}” in more than one way. If the border is wrong, join them again and choose which way the cloth moved.`,
};

/** Imported photos without light directions get those of `from`, when both have the same number of photos. */
export async function sameLights(p, from) {
  if (P.lightsAreCurrent(p.meta) || p.meta.sphere) return;
  const lp = await lightsOf(from).catch(() => null);
  if (lp && P.applyLights(p.meta, lp).count) await p.putAll(new Map([['lights.lp', lightsFile(lp)]]));
}

/** Photos of the white sheet for this scan, in the order of the photos its RTI uses; undefined without one */
export async function whiteFrames(p, all) {
  const sheet = P.whiteSheetFor(p, all);
  return sheet ? framesOf(sheet, P.whitePhotos(p.meta, sheet.meta)) : undefined;
}

export async function join({ go }, id) {
  const p = await getProject(id);
  if (!p) return { title: 'Not found', over: 'Scan', back: 'scans', el: h('div', { cls: 'page' }, hint('This scan isn’t on this device any more.')) };
  const pictures = urls(), small = new Map(), root = h('div', { cls: 'page joining' });
  let all = await listProjects(), basis = 'hsh', part = 80, side = phone() ? 1024 : 1536, abort = null, problem = null;
  const start = P.piecesOf(p, all)[0].scan.id;
  const pieces = () => P.piecesOf(all.find((q) => q.id === start), all);
  const need = () => BASES[basis].nCoeffs + 2;

  const picture = (scan) => {
    const img = h('img', { alt: '' });
    if (!small.has(scan.id)) small.set(scan.id, scan.thumbnailSource().then((b) => thumbnail(b, 480)).then((b) => pictures.of(b)));
    small.get(scan.id).then((u) => { img.src = u; }).catch(() => {});
    return img;
  };

  /** the pieces about where they will lie; a side that is still to be found is dashed */
  function plan(list) {
    const { frameWidth, frameHeight } = list[0].scan.meta, ratio = frameHeight / frameWidth, at = [];
    list.forEach(({ scan, previous }, i) => {
      const [x, y] = i ? shift(scan.meta.follows.moved ?? 'left', ratio) : [0, 0], b = at[previous] ?? [0, 0];
      at.push([b[0] + x, b[1] + y]);
    });
    const xs = at.map((a) => a[0]), ys = at.map((a) => a[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, hh = Math.max(...ys) - y0 + ratio, pc = (v) => `${v * 100}%`;
    return h('div', { cls: 'cloth-plan', style: { aspectRatio: `${w} / ${hh}`, maxWidth: `${Math.min(100, (w / hh) * 62)}dvh` }, 'aria-hidden': 'true' }, list.map(({ scan }, i) => h('i', { cls: i && !scan.meta.follows.moved ? 'open' : '', style: { left: pc((at[i][0] - x0) / w), top: pc((at[i][1] - y0) / hh), width: pc(1 / w), height: pc(ratio / hh) } }, picture(scan), h('b', null, `${i + 1}`))));
  }

  const change = (work) => attempt(async () => { problem = null; await work(); all = await listProjects(); render(); });

  function row({ scan, previous }, i, list) {
    const m = scan.meta, first = list[0].scan.meta, why = P.pieceProblem(m, first, need()), f = m.follows;
    const link = (set) => change(async () => { Object.assign(f, set); await scan.save(); });
    return h('li', null, h('div', { cls: 'photo-box' }, picture(scan)), h('div', { cls: 'piece' },
      h('div', { cls: 'row between' }, h('strong', null, h('a', { href: `#/p/${scan.id}` }, m.name)), i > 0 && button('', { icon: 'close', title: 'Take this piece out', kind: 'bare', onclick: () => change(async () => {
        for (const q of list) if (q.previous === i) { q.scan.meta.follows = { scan: list[previous].scan.id }; await q.scan.save(); }
        delete m.follows;
        await scan.save();
      }) })),
      h('small', null, P.photoCount(m.frames.length)),
      i > 1 && select('Next to', list.slice(0, i).map((q, k) => [q.scan.id, `${k + 1}. ${q.scan.meta.name}`]), list[previous].scan.id, (v) => link({ scan: v })),
      i > 0 && select('The cloth moved', MOVED, f.moved, (v) => link({ moved: v })),
      why && warning(why, ' ', h('a', { href: `#/p/${scan.id}` }, 'Open this scan'))));
  }

  async function add() {
    const list = pieces(), last = list.at(-1).scan, taken = new Set(list.map((q) => q.scan.id)), { frameWidth, frameHeight } = list[0].scan.meta;
    const others = all.filter((q) => !taken.has(q.id) && !q.meta.white && q.meta.frames.length && q.meta.frameWidth === frameWidth && q.meta.frameHeight === frameHeight);
    const choice = await dialog('Add a piece', (close) => h('div', { cls: 'menu' },
      phone() && button('Take photos now', { icon: 'camera', onclick: () => close('camera') }),
      button('Import photos or a .zip', { icon: 'import', onclick: () => close('files') }),
      others.map((q) => button(q.meta.name, { icon: 'photos', onclick: () => close(q) }))));
    if (!choice) return;
    if (choice === 'camera') { go(`capture/next/${last.id}`); return; }
    const files = choice === 'files' ? await pick({ multiple: true }) : null;
    await change(async () => {
      const got = files ? (await importFiles(files)).filter((q) => q.meta.frames.length) : [choice];
      all = await listProjects();
      for (const q of got) {
        if (pieces().some((o) => o.scan.id === q.id)) continue; // scans from the app that already belong here
        const now = pieces();
        if (files && !q.meta.folder) q.meta.name = P.pieceName(now[0].scan.meta.name, now.length + 1);
        await sameLights(q, now[0].scan);
        q.meta.follows = { scan: now.at(-1).scan.id };
        await q.save();
        all = await listProjects();
      }
    });
  }

  async function run(list, status) {
    const colours = list.every((q) => q.scan.meta.pallet?.fit), first = list[0].scan.meta, mm = P.framePixelSizeMM(first), scans = [];
    for (const { scan, previous } of list) {
      const m = scan.meta, idx = P.usableIndices(m);
      scans.push({ name: m.name, frames: await framesOf(scan, idx), white: await whiteFrames(scan, all), lights: idx.map((i) => m.highlights[i].dir), colour: colours ? m.pallet.fit : undefined, previous, moved: m.follows?.moved });
    }
    abort = new AbortController();
    const r = await runJob('join', { scans, basis, used: part / 100, pieceSide: side, maxPixels: phone() ? 4e6 : 7e6, photoMM: mm ? mm * first.frameWidth : undefined }, status.set, abort.signal);
    const unsure = new Set(r.doubts.map((d) => d.scan));
    for (const [i, { scan }] of list.entries()) if (i && !unsure.has(i) && !scan.meta.follows.moved) { scan.meta.follows = { scan: list[r.previous[i]].scan.id, moved: r.moved[i] }; await scan.save(); }
    const meta = Object.assign(P.newMeta(`${first.name.replace(/, piece \d+$/, '')}, joined`, 'joined'), { frameWidth: r.info.width, frameHeight: r.info.height, joined: list.map((q) => q.scan.meta.name),
      rti: { basis, width: r.info.width, height: r.info.height, lightsUsed: Math.min(...scans.map((s) => s.lights.length)), date: isoNow(), seconds: r.seconds, light: r.note, doubts: r.doubts.map((d) => DOUBT[d.why](list[r.previous[d.scan]].scan.meta.name, list[d.scan].scan.meta.name)), ...(colours ? { colour: first.pallet.reference?.name } : {}) } });
    if (r.info.pixelSizeInMM) meta.pixelSizeMM = r.info.pixelSizeInMM;
    const files = new Map([['rti/info.json', new Blob([JSON.stringify(r.info, null, 2)], { type: 'application/json' })]]);
    for (const [n, b] of r.files) files.set(`rti/${n}`, b);
    files.set('preview.jpg', await rtiPreview(r.info, r.info.materials[0].scale.filter((_, i) => i % 3 === 0).map((_, i) => r.files.get(`plane_${i}.jpg`))));
    return createProject(meta, files);
  }

  function render() {
    const list = pieces(), ready = list.length > 1 && !list.some((q) => P.pieceProblem(q.scan.meta, list[0].scan.meta, need())), status = progress('Starting…');
    const go_ = button(list.length > 1 ? `Join ${list.length} scans` : 'Join scans', { icon: 'join', kind: ready ? 'main' : '', disabled: !ready, onclick: async () => {
      status.el.append(hint('Keep this page open. This can take a few minutes.'), button('Cancel', { onclick: () => abort?.abort() }));
      root.replaceChildren(plan(list), status.el);
      let made = null;
      try { made = await run(list, status); } catch (e) { if (e.name !== 'AbortError') { console.error(e); problem = e.message; } } finally { abort = null; }
      if (made && !closed) go(`p/${made.id}`); else if (!closed) { all = await listProjects(); render(); }
    } });
    root.replaceChildren(...[
      list.length > 1 && plan(list),
      h('ol', { cls: 'pieces' }, list.map(row)),
      h('div', { cls: 'row' }, button('Add a piece', { icon: 'plus', kind: list.length > 1 ? '' : 'main', onclick: add })),
      list.length > 1 && h('div', { cls: 'choices' },
        select('Part of each photo', [95, 90, 80, 70, 60].map((v) => [v, `Middle ${v} %`]), part, (v) => { part = v; }),
        select('Basis', [['hsh', 'HSH (9 coefficients)'], ['ptm', 'PTM (6 coefficients)']], basis, (v) => { basis = v; render(); }),
        select('Resolution', [[1024, '1024 px per scan'], [1536, '1536 px per scan'], [2048, '2048 px per scan']], side, (v) => { side = v; })),
      list.length > 1 && hint('Neighbouring pieces must share about a third of the photo. Choose a smaller part when the inside of the dome is visible at the edge of the photos.'),
      problem && warning(problem),
      list.length > 1 && h('div', { cls: 'row' }, go_),
    ].filter(Boolean));
  }
  let closed = false;
  render();
  return { title: 'Join scans', over: pieces()[0].scan.meta.name, sub: 'For a cloth larger than the dome. relightCam looks for the edge of each scan in the one before it, bends the cloth back where it stretched, and makes one RTI.', back: `p/${id}`, el: root,
    close: () => { closed = true; abort?.abort(); pictures.free(); } };
}
