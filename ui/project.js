import { h, icon, button, link, select, hint, warning, progress, dialog, confirmBox, promptBox, alertBox, attempt, busy, offer, pick, urls, phone } from './dom.js';
import { lightPlot } from './plan.js';
import { getProject, listProjects } from '../lib/store.js';
import * as P from '../lib/project.js';
import { rtiExport, captureExport, projectExport } from '../lib/exchange.js';
import { parseLP, matchLights, lightsFile } from '../lib/lp.js';
import { BASES } from '../lib/basis.js';
import { isoNow, median } from '../lib/pallet.js';
import { runJob, framesOf } from '../lib/jobs.js';
import { thumbnail, encode } from '../lib/images.js';
import { zipBlob } from '../lib/zip.js';
import { Cutout } from '../lib/cloth/cutout.js';
import { DOMES, dome, builtInLights } from './domestate.js';
import { importFiles } from './importing.js';
import { sameLights, whiteFrames } from './join.js';

const STALE = {
  photos: 'The photos or their light directions changed after this RTI was built. Rebuild it to apply that.',
  pallet: 'The calibration changed after this RTI was built. Rebuild it to apply that.',
  light: 'This RTI was built without even light, or with another white sheet. Rebuild it to even out the light.',
  white: 'A white sheet was scanned after this RTI was built. Rebuild it to use that.',
};
const VIEWER = ['index.html', 'openlime.min.js', 'skin.css', 'skin.svg'];

export async function project({ go, page }, id) {
  const p = await getProject(id);
  if (!p) return { title: 'Not found', over: 'Scan', back: '', el: h('div', { cls: 'page' }, h('p', null, 'This scan isn’t on this device any more.')) };
  const { meta } = p, pictures = urls(), root = h('div', { cls: 'scan-page' });
  let basis = meta.rti?.basis ?? 'hsh', side = [1024, 1536, 2048].find((v) => v >= Math.max(meta.rti?.width ?? 1536, meta.rti?.height ?? 0)) ?? 2048, others = [], all = [], abort = null;
  const img = h('img', { alt: '' });
  p.thumbnailSource().then((b) => b && thumbnail(b, 800)).then((b) => { if (b) img.src = pictures.of(b); }).catch(() => {});
  all = await listProjects();
  others = all.filter((o) => o.id !== id && o.meta.pallet && !o.meta.pallet.takenFrom);

  // ---------- building ----------
  async function build(status) {
    const idx = P.usableIndices(meta), colour = meta.pallet?.fit;
    abort = new AbortController();
    try {
      const r = await runJob('build', { frames: await framesOf(p, idx), lights: idx.map((i) => meta.highlights[i].dir), basis, maxSide: side, frameMM: P.framePixelSizeMM(meta), colour, white: await whiteFrames(p, all) }, status.set, abort.signal);
      const mask = (await p.load('rti/mask.png')) ?? (await demoMask()); // the cutout stays when the RTI is built again
      const files = new Map([['rti/info.json', new Blob([JSON.stringify(r.info, null, 2)], { type: 'application/json' })]]);
      for (const [n, b] of r.files) files.set(`rti/${n}`, b);
      if (mask) files.set('rti/mask.png', mask);
      meta.rti = { basis, width: r.info.width, height: r.info.height, lightsUsed: idx.length, photos: idx.map((i) => meta.frames[i]), date: isoNow(), seconds: r.seconds, light: r.note, ...(colour ? { colour: meta.pallet.reference?.name } : {}) };
      await p.putAll(files, { clear: 'rti/' });
    } finally { abort = null; }
  }

  /** the demo textile fills the photo, so its cutout only has to remove the sphere */
  async function demoMask() {
    if (meta.source !== 'demo-textile' || !meta.sphere) return null;
    const c = new Cutout(512, Math.max(8, Math.round((512 * meta.frameHeight) / meta.frameWidth)));
    c.removeSphere(meta.sphere, meta.frameWidth);
    return encode(c.rgba(false), c.w, c.h, 'image/png');
  }

  // ---------- parts of the page ----------
  const imported = P.isRTIOnly(meta), rows = (list) => h('dl', { cls: 'facts' }, list.filter(Boolean).map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))));
  const made = new Date(meta.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  function about() {
    const mm = P.framePixelSizeMM(meta), plan = P.lightsAreCurrent(meta) && lightPlot(meta.highlights.map((x) => (x.valid ? x.dir : null)), { grey: new Set(meta.excluded), size: 200 });
    const out = meta.excluded.length;
    return h('section', { cls: 'about-scan' },
      h('div', { cls: `pair ${plan ? '' : 'alone'}` }, imported ? h('div', { cls: 'photo-box' }, img) : h('a', { cls: 'photo-box', href: `#/p/${id}/photos`, 'aria-label': 'See all photos' }, img), plan && h('figure', null, plan, h('figcaption', null, 'Seen from above'))),
      imported ? rows([['RTI', `${meta.rti.basis.toUpperCase()}, ${meta.rti.width} × ${meta.rti.height}`], meta.pixelSizeMM && ['Size', `${((meta.pixelSizeMM * meta.rti.width) / 10).toFixed(1)} × ${((meta.pixelSizeMM * meta.rti.height) / 10).toFixed(1)} cm`], meta.joined && ['Joined from', `${meta.joined.length} scans`]])
        : rows([['Photos', out ? `${meta.frames.length}, ${out} left out` : `${meta.frames.length}`], ['Photo size', `${meta.frameWidth} × ${meta.frameHeight}`], mm && ['Scale', `${mm.toFixed(4)} mm per pixel`]]),
      meta.rti?.doubts?.map((t) => warning(t)),
      P.isJoined(meta) ? hint(`Made from ${meta.joined.map((n) => `“${n}”`).join(', ')}. To change it, join those scans again. ${meta.rti.light ?? ''}`)
        : imported ? hint('An RTI without its photos: it can be viewed, draped and shared, but not rebuilt.')
        : h('div', { cls: 'row' }, link('View and edit photos', { icon: 'photos', href: `#/p/${id}/photos` }), phone() && link('Take photos', { icon: 'camera', href: `#/p/${id}/capture` })));
  }

  /** state: done, now (the next thing to do), later, or extra (may be skipped) */
  const step = (title, state, ...children) => h('li', { cls: state }, h('h2', null, title, state === 'done' && icon('check')), ...children);

  const lights = (ready) => {
    const n = P.usableIndices(meta).length, all = meta.frames.length;
    return step('Light directions', ready ? 'done' : 'now',
      hint(!ready ? 'For each photo, relightCam needs to know where its light was: from the light file of a dome, or from the reflection on a shiny sphere.'
        : `${n === all ? `All ${all} photos` : `${n} of ${all} photos`} can be used. ${meta.lightsFrom ? `The directions come from the light file: ${meta.lightsFrom}.` : 'The directions were found on the sphere.'}`),
      h('div', { cls: 'row' },
        button(meta.lightsFrom ? 'Change the light file' : 'Use a light dome’s file', { icon: 'dome', kind: ready || meta.sphere ? '' : 'main', onclick: useLightFile }),
        link(meta.lightsFrom ? 'Use the sphere instead' : ready ? 'Adjust sphere and detect again' : 'Mark sphere and detect lights', { icon: 'sphere', kind: !ready && meta.sphere ? 'main' : '', href: `#/p/${id}/sphere` })));
  };

  async function useLightFile() {
    let choice = 0, own = null, turn = 0;
    const view = h('div'), counts = { led: 'by LED number', name: 'by file name', order: 'in order: photo 1 = LED 1' };
    const done = await dialog('Light directions from a file', (close) => {
      const refresh = async () => {
        const lp = P.turnLights(choice === 'own' ? own : await builtInLights(choice), turn);
        const { dirs, how } = matchLights(meta.frames, lp, meta.leds ?? {}, meta.ledsGuessed), n = dirs.filter(Boolean).length;
        view.replaceChildren(
          select('Light file', [...DOMES.map((d, i) => [i, d.name]), ...(own ? [['own', own.name]] : [])], choice, (v) => { choice = v; attempt(refresh); }),
          button('Import another .lp file', { icon: 'file', onclick: () => attempt(async () => { const [f] = await pick(); if (f) { own = parseLP(await f.text(), f.name.replace(/\.lp$/i, '')); choice = 'own'; await refresh(); } }) }),
          select('Camera on the dome', [[0, 'As in the light file'], [1, 'Lights turned 90°'], [2, 'Lights turned 180°'], [3, 'Lights turned 270°']], turn, (v) => { turn = v; attempt(refresh); }),
          h('div', { cls: 'summary' }, lightPlot(lp.directions, { highlight: 0, size: 140 }), hint(n ? `${n} of ${meta.frames.length} photos get a direction, ${counts[how]}. The blue one is LED 1.` : `This file has ${lp.directions.length} lights and the scan has ${meta.frames.length} photos, so they can't be matched. Remove test photos, or choose the file of your dome.`)),
          hint('Check the direction once: photograph an upright pin with LED 1 on. Its shadow must fall away from that LED.'),
          h('div', { cls: 'row end' }, button('Cancel', { onclick: () => close() }), button('Use these directions', { kind: 'main', disabled: !n, onclick: () => close(lp) })));
      };
      attempt(refresh);
      return view;
    });
    if (!done) return;
    P.applyLights(meta, done);
    meta.excluded = [];
    if (meta.rti) meta.rti.photos = []; // made with other directions
    await p.putAll(new Map([['lights.lp', lightsFile(done)]]));
    render();
  }

  const pallet = () => {
    const c = meta.pallet;
    let text = null;
    if (c) {
      text = c.takenFrom ? `Scale from ${c.takenFrom}. ` : 'Scale from the 50 mm marks. ';
      if (c.fit && c.reference) text += `Colours corrected, median ΔE00 ${median(c.fit.deltaE).toFixed(1)}${c.reference.measured ? '.' : ` compared with ${c.reference.name}.`}`;
      else text += c.takenFrom ? 'Colours not corrected: that scan has no correction, or its white balance was different.' : 'Colours not corrected.';
    }
    return step('Calibration pallet', c ? 'done' : 'extra',
      hint(c ? text : 'Optional. Gives the RTI its real size and corrected colours. Scan once with the pallet in view, take it out, and use that calibration for the next scans with the same zoom and height.'),
      h('div', { cls: 'row' }, link(c ? 'Adjust the pallet' : 'Mark the pallet', { icon: 'ruler', href: `#/p/${id}/pallet` }),
        others.length > 0 && button('Use the calibration of another scan', { icon: 'copy', onclick: takeOver })));
  };

  async function takeOver() {
    const from = await dialog('Use the calibration of', (close) => h('div', { cls: 'menu' }, others.map((o) => button(o.meta.name, { onclick: () => close(o) }))));
    if (!from) return;
    let ok = P.takePallet(meta, from.meta);
    if (!ok && P.canConfirmPallet(meta, from.meta)) {
      const same = await confirmBox('Same camera settings?', 'These photos were imported, so relightCam can’t check the camera. Only go on if the zoom, the height above the cloth and the white balance were the same in both scans.', 'They were the same');
      if (!same) return;
      ok = P.takePallet(meta, from.meta, true);
    }
    if (!ok) { alertBox('Can’t use that calibration', 'The zoom or the photo size of that scan is different. Scan the pallet again with the settings of this scan.'); return; }
    await p.save();
    render();
  }

  const rti = (ready, stale) => {
    const need = BASES[basis].nCoeffs + 2, n = P.usableIndices(meta).length, r = meta.rti, status = progress('Starting…'), next = ready && (!r || stale);
    const go_ = button(r ? 'Rebuild RTI' : 'Build RTI', { icon: 'cube', kind: next ? 'main' : '', disabled: n < need, onclick: () => attempt(async () => {
      go_.replaceWith(status.el);
      status.el.append(button('Cancel', { onclick: () => abort?.abort() }));
      try { await build(status); } finally { render(); }
    }) });
    return step(r ? 'RTI' : 'Build the RTI', next ? 'now' : r ? 'done' : 'later',
      r && hint(`${r.basis.toUpperCase()}, ${r.width} × ${r.height}, from ${r.lightsUsed} photos, built in ${r.seconds.toFixed(1)} s.`),
      stale ? warning(STALE[stale]) : r?.light && hint(r.light),
      ready && h('div', { cls: 'choices' }, select('Basis', [['hsh', 'HSH (9 coefficients)'], ['ptm', 'PTM (6 coefficients)']], basis, (v) => { basis = v; render(); }),
        select('Resolution', [[1024, '1024 px'], [1536, '1536 px'], [2048, '2048 px']], side, (v) => { side = v; })),
      ready && h('div', { cls: 'row' }, go_, P.canUseWhite(meta) && button('Use a white sheet', { icon: 'sheet', onclick: () => attempt(useWhite) })),
      n < need && hint(ready ? `This basis needs at least ${need} photos with a light direction; there are ${n}.` : 'Set the light directions first.'),
      ready && !r && hint('The light of the dome is evened out by itself. That is most precise with a scan of a plain white sheet. HSH handles shinier materials; PTM is the classic format.'));
  };

  async function useWhite() {
    const sheets = all.filter((w) => w.id !== id && P.whitePhotos(meta, w.meta) && (w.meta.white || !w.meta.rti)), now = P.whiteSheetFor(p, all);
    const choice = await dialog('White sheet', (close) => [
      hint('Photos of plain, matt white paper under the same LEDs and with the same zoom show how each LED lights the picture. The sheet must fill the photo and look light grey, not glaring white.'),
      h('div', { cls: 'menu' },
        phone() && dome.midi.supported && button('Scan it now', { icon: 'camera', onclick: () => close('camera') }),
        button('Import its photos', { icon: 'import', onclick: () => close('files') }),
        sheets.map((w) => button(`${w.meta.name}${w.id === now?.id ? ', used now' : ''}`, { icon: w.id === now?.id ? 'check' : 'photos', onclick: () => close(w) })))]);
    if (!choice) return;
    if (choice === 'camera') { go(`capture/white/${id}`); return; }
    const [sheet] = choice === 'files' ? await importFiles(await pick({ multiple: true })) : [choice];
    if (!sheet) return;
    await sameLights(sheet, p);
    if (!P.whitePhotos(meta, sheet.meta)) throw new Error(`These photos can’t be used: they need the same size as this scan (${meta.frameWidth} × ${meta.frameHeight}) and one photo for each LED, in the same order.`);
    if (!sheet.meta.white) {
      if (choice === 'files') sheet.meta.name = P.timestampName('White sheet');
      sheet.meta.white = true;
      await sheet.save();
    }
    meta.whiteFrom = sheet.id;
    if (meta.rti) meta.rti.light = ''; // built without this sheet
    await p.save();
    all = await listProjects();
    render();
  }

  const larger = () => {
    const n = P.piecesOf(p, all).length;
    return h('section', { cls: 'more' }, h('h2', null, 'Larger than the dome'),
      hint(n > 1 ? `This is one of ${n} scans of the same cloth.` : 'Slide the cloth along and scan the next piece. relightCam finds the edge of this scan by itself and joins the pieces into one RTI.'),
      h('div', { cls: 'row' }, phone() && link(n > 1 ? 'Scan another piece' : 'Scan the next piece', { icon: 'camera', href: `#/capture/next/${id}` }), link(n > 1 ? `Join ${n} scans` : 'Join with other scans', { icon: 'join', kind: n > 1 ? 'main' : '', href: `#/p/${id}/join` })));
  };

  const whiteInfo = () => h('section', { cls: 'more' }, h('h2', null, 'What this is for'),
    hint('This scan shows how each LED lights the picture. Scans with the same camera and zoom use it by themselves to even out their light. For other scans, choose it there under Use a white sheet.'),
    hint('Scan the sheet again when you change the zoom or the height of the camera.'),
    button('This isn’t a white sheet', { onclick: () => attempt(async () => { delete meta.white; await p.save(); all = await listProjects(); render(); }) }));

  const view = (ready) => step('View', ready ? 'now' : meta.rti ? 'done' : 'later',
    meta.rti ? h('div', { cls: 'row' }, link('Open relightable image', { icon: 'sun', kind: ready ? 'main' : '', href: `#/p/${id}/view` }), link('Open in 3D cloth viewer', { icon: 'dress', href: `#/p/${id}/cloth` })) : hint('Move the light over the textile, or drape it in 3D.'));

  const share = (label, make) => attempt(async () => {
    const b = busy(label);
    try {
      const { name, entries } = await make();
      const blob = await zipBlob(entries, { progress: (f) => b.set(f) });
      b.close();
      await offer(blob, `${name}.zip`);
    } finally { b.close(); }
  });
  const viewerFiles = () => Promise.all(VIEWER.map(async (n) => ({ name: n, data: await (await fetch(new URL(`../openlime/${n}`, import.meta.url))).blob() })));
  const load = (path) => p.load(path);

  const more = () => h('section', { cls: 'more' }, h('h2', null, 'Save and share'),
    button('RTI (relight format and web viewer)', { icon: 'share', kind: 'bare', disabled: !meta.rti, onclick: () => share('Packing the RTI…', async () => rtiExport(meta, load, await viewerFiles())) }),
    !imported && button('Photos and .lp file for RelightLab', { icon: 'photos', kind: 'bare', disabled: !meta.frames.length, onclick: () => share('Packing the photos…', () => captureExport(meta, load)) }),
    button('Backup of the whole scan', { icon: 'import', kind: 'bare', onclick: () => share('Packing the scan…', async () => projectExport(meta, load, await p.paths(), all.find((q) => q.id === meta.follows?.scan)?.meta.name)) }),
    hint('A backup opens again with Import, here or on another device. In the iPhone app, unzip it into Files › On My iPhone › relightCam › Projects.'),
    button('Delete this scan', { icon: 'trash', onclick: async () => {
      if (await confirmBox(`Delete “${meta.name}”?`, 'The photos, the RTI and all settings are removed from this device. This can’t be undone.', 'Delete')) await attempt(async () => { await p.remove(); go(''); });
    } }));

  function render() {
    page.setTitle(meta.name);
    const ready = P.lightsAreCurrent(meta), stale = P.rebuildReason(meta, P.whiteSheetFor(p, all)?.meta);
    root.replaceChildren(about(), h('div', null, h('ol', { cls: `steps${imported || meta.white ? ' one' : ''}` }, ...(meta.white ? [lights(ready)] : [...(imported ? [] : [lights(ready), pallet(), rti(ready, stale)]), view(!!meta.rti && !stale && (imported || ready))])), meta.white ? whiteInfo() : !imported && larger(), more()));
  }
  render();
  return {
    title: meta.name, over: P.isJoined(meta) ? 'Joined scans' : imported ? 'Imported RTI' : meta.white ? 'White sheet' : 'Scan', sub: `Made ${made}`, back: '', el: root, close: () => { abort?.abort(); pictures.free(); },
    actions: [button('', { icon: 'edit', title: 'Rename', onclick: async () => { const n = await promptBox('Rename', meta.name); if (n) { meta.name = n; await attempt(() => p.save()); render(); } } })],
  };
}
