import { h, icon, button, link, select, section, hint, warning, progress, dialog, confirmBox, promptBox, alertBox, attempt, busy, offer, pick, lightPlot, urls, phone } from './dom.js';
import { getProject, listProjects } from '../lib/store.js';
import * as P from '../lib/project.js';
import { rtiExport, captureExport, projectExport } from '../lib/exchange.js';
import { parseLP, matchLights } from '../lib/lp.js';
import { BASES } from '../lib/basis.js';
import { isoNow, median } from '../lib/pallet.js';
import { runJob, framesOf } from '../lib/jobs.js';
import { thumbnail, encode } from '../lib/images.js';
import { zipBlob } from '../lib/zip.js';
import { Cutout } from '../lib/cloth/cutout.js';
import { DOMES, builtInLights } from './domestate.js';

const VIEWER = ['index.html', 'openlime.min.js', 'skin.css', 'skin.svg'];

export async function project({ go, page }, id) {
  const p = await getProject(id);
  if (!p) return { title: 'Not found', back: '', el: h('div', { cls: 'page' }, h('p', null, 'This scan isn’t on this device any more.')) };
  const { meta } = p, pictures = urls(), root = h('div', { cls: 'page' });
  let basis = meta.rti?.basis ?? 'hsh', side = 1536, others = [], abort = null;
  const img = h('img', { alt: '' });
  p.thumbnailSource().then((b) => b && thumbnail(b, 320)).then((b) => { if (b) img.src = pictures.of(b); }).catch(() => {});
  others = (await listProjects()).filter((o) => o.id !== id && o.meta.pallet && !o.meta.pallet.takenFrom);

  // ---------- building ----------
  async function build(status) {
    const idx = P.usableIndices(meta), colour = meta.pallet?.fit;
    abort = new AbortController();
    try {
      const r = await runJob('build', { frames: await framesOf(p, idx), lights: idx.map((i) => meta.highlights[i].dir), basis, maxSide: side, frameMM: P.framePixelSizeMM(meta), colour }, status.set, abort.signal);
      const mask = (await p.load('rti/mask.png')) ?? (await demoMask()); // the cutout stays when the RTI is built again
      const files = new Map([['rti/info.json', new Blob([JSON.stringify(r.info, null, 2)], { type: 'application/json' })]]);
      for (const [n, b] of r.files) files.set(`rti/${n}`, b);
      if (mask) files.set('rti/mask.png', mask);
      meta.rti = { basis, width: r.info.width, height: r.info.height, lightsUsed: idx.length, date: isoNow(), seconds: r.seconds, ...(colour ? { colour: meta.pallet.reference?.name } : {}) };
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
  const summary = () => h('div', { cls: 'summary' }, h('div', { cls: 'thumb' }, img), h('div', null,
    h('strong', null, P.isImportedRTI(meta) ? 'Imported RTI' : `${meta.frames.length} photos`),
    h('small', null, P.isImportedRTI(meta) ? P.statusLine(meta).replace('Imported RTI · ', '') : `${meta.frameWidth}×${meta.frameHeight}`),
    h('small', null, new Date(meta.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))));

  const lights = () => {
    const ready = P.lightsAreCurrent(meta), usable = P.usableIndices(meta).length;
    return section('1 · Light directions',
      ready && h('div', { cls: 'summary' }, lightPlot(meta.highlights.map((x) => (x.valid ? x.dir : null)), { grey: new Set(meta.excluded) }),
        h('div', null, h('strong', null, `${usable} of ${meta.frames.length} usable`), hint(meta.lightsFrom ? `From the light file (${meta.lightsFrom}): each dot is one LED seen from above. No sphere needed.` : 'Each dot is one light position seen from above. Good coverage = dots all around, at several heights.'))),
      button(meta.lightsFrom ? 'Change the light file' : 'Use a light dome’s file', { icon: 'dome', kind: ready ? '' : meta.sphere ? '' : 'primary', onclick: useLightFile }),
      link(meta.lightsFrom ? 'Use the sphere instead' : ready ? 'Adjust sphere and detect again' : 'Mark sphere and detect lights', { icon: 'sphere', href: `#/p/${id}/sphere` }));
  };

  async function useLightFile() {
    let choice = 0, own = null, turn = 0;
    const view = h('div'), counts = { led: 'by LED number', name: 'by file name', order: 'in order: photo 1 = LED 1' };
    const done = await dialog('Light directions from a file', (close) => {
      const refresh = async () => {
        const lp = P.turnLights(choice === 'own' ? own : await builtInLights(choice), turn);
        const { dirs, how } = matchLights(meta.frames, lp, meta.leds ?? {}), n = dirs.filter(Boolean).length;
        view.replaceChildren(
          select('Light file', [...DOMES.map((d, i) => [i, d.name]), ...(own ? [['own', own.name]] : [])], choice, (v) => { choice = v; attempt(refresh); }),
          button('Import another .lp file', { icon: 'file', onclick: () => attempt(async () => { const [f] = await pick(); if (f) { own = parseLP(await f.text(), f.name.replace(/\.lp$/i, '')); choice = 'own'; await refresh(); } }) }),
          select('Camera on the dome', [[0, 'As in the light file'], [1, 'Lights turned 90°'], [2, 'Lights turned 180°'], [3, 'Lights turned 270°']], turn, (v) => { turn = v; attempt(refresh); }),
          h('div', { cls: 'summary' }, lightPlot(lp.directions, { highlight: 0 }), hint(n ? `${n} of ${meta.frames.length} photos get a direction, ${counts[how]}. The large dot is LED 1.` : `This file has ${lp.directions.length} lights and the scan has ${meta.frames.length} photos, so they can't be matched. Remove test photos, or choose the file of your dome.`)),
          hint('Check the direction once: photograph an upright pin with LED 1 on. Its shadow must fall away from the large dot.'),
          h('div', { cls: 'row end' }, button('Cancel', { onclick: () => close() }), button('Use these directions', { kind: 'primary', disabled: !n, onclick: () => close(lp) })));
      };
      attempt(refresh);
      return view;
    });
    if (!done) return;
    P.applyLights(meta, done);
    meta.excluded = [];
    await p.save();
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
    return section('Calibration pallet (optional)',
      c && h('div', null, h('strong', null, `${c.mmPerPixel.toFixed(4)} mm per pixel`), hint(text)),
      P.needsRebuild(meta) && warning('Rebuild the RTI to apply this.'),
      link(c ? 'Adjust the pallet' : 'Mark the pallet', { icon: 'ruler', href: `#/p/${id}/pallet` }),
      others.length > 0 && button('Use the calibration of another scan', { icon: 'copy', onclick: takeOver }),
      hint('Gives the RTI its real size and corrected colours. Scan once with the pallet in view, take it out, and use that calibration for the next scans with the same zoom and height.'));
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

  const rti = () => {
    const need = BASES[basis].nCoeffs + 2, n = P.usableIndices(meta).length, status = progress('Starting…');
    const go_ = button(meta.rti ? 'Rebuild RTI' : 'Build RTI', { icon: 'cube', kind: 'primary', disabled: n < need, onclick: () => attempt(async () => {
      go_.replaceWith(status.el);
      status.el.append(button('Cancel', { onclick: () => abort?.abort() }));
      try { await build(status); } finally { render(); }
    }) });
    return section('2 · Build RTI',
      select('Basis', [['hsh', 'HSH (9 coefficients)'], ['ptm', 'PTM (6 coefficients)']], basis, (v) => { basis = v; render(); }),
      select('Resolution', [[1024, '1024 px'], [1536, '1536 px'], [2048, '2048 px']], side, (v) => { side = v; }),
      go_, n < need && hint(n ? `This basis needs at least ${need} photos with a light direction; there are ${n}.` : 'Set the light directions first.'),
      hint('HSH handles shinier materials; PTM is the classic format. Both use relight’s math and open in relight’s OpenLIME viewer.'));
  };

  const view = () => {
    const r = meta.rti;
    return section(P.isImportedRTI(meta) ? 'View' : '3 · View',
      r ? [link('Open relightable image', { icon: 'sun', href: `#/p/${id}/view` }), link('Open in 3D cloth viewer', { icon: 'dress', href: `#/p/${id}/cloth` })] : hint('Build the RTI first.'),
      r && !P.isImportedRTI(meta) && hint(`${r.basis.toUpperCase()} · ${r.width}×${r.height} · ${r.lightsUsed} lights · built in ${r.seconds.toFixed(1)} s`));
  };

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

  const exports_ = () => section('Export',
    button('RTI (relight format + web viewer)', { icon: 'share', disabled: !meta.rti, onclick: () => share('Packing the RTI…', async () => rtiExport(meta, load, await viewerFiles())) }),
    !P.isImportedRTI(meta) && button('Photos + .lp file for RelightLab', { icon: 'photos', disabled: !meta.frames.length, onclick: () => share('Packing the photos…', () => captureExport(meta, load)) }),
    button('Backup of the whole scan', { icon: 'import', onclick: () => share('Packing the scan…', async () => projectExport(meta, load, await p.paths())) }),
    hint('A backup opens again with Import, here or on another device. In the iPhone app, unzip it into Files › On My iPhone › relightCam › Projects.'));

  function render() {
    page.setTitle(meta.name);
    const imported = P.isImportedRTI(meta);
    root.replaceChildren(section(null, summary(),
      !imported && link('Photos', { icon: 'photos', href: `#/p/${id}/photos` }),
      !imported && phone() && link('Add photos with the camera', { icon: 'camera', href: `#/p/${id}/capture` }),
      imported && hint('An RTI without its photos: it can be viewed, draped and shared, but not rebuilt.')),
    ...(imported ? [] : [lights(), pallet(), rti()]), view(), exports_(),
    section(null, button('Delete this scan', { icon: 'trash', kind: 'danger', onclick: async () => {
      if (await confirmBox(`Delete “${meta.name}”?`, 'The photos, the RTI and all settings are removed from this device. This can’t be undone.', 'Delete', 'danger')) await attempt(async () => { await p.remove(); go(''); });
    } })));
  }
  render();
  return {
    title: meta.name, back: '', el: root, close: () => { abort?.abort(); pictures.free(); },
    actions: [button('', { icon: 'edit', title: 'Rename', onclick: async () => { const n = await promptBox('Rename', meta.name); if (n) { meta.name = n; await attempt(() => p.save()); render(); } } })],
  };
}

export async function photos(_, id) {
  const p = await getProject(id), { meta } = p, pictures = urls(), current = P.lightsAreCurrent(meta);
  const queue = [];
  let running = 0, closed = false;
  const next = () => {
    while (running < 3 && queue.length && !closed) {
      const [i, img] = queue.shift();
      running++;
      p.frame(i).then((b) => thumbnail(b, 360)).then((b) => { if (!closed) img.src = pictures.of(b); }).catch(() => { img.alt = 'can’t be opened'; }).finally(() => { running--; next(); });
    }
  };
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); queue.push([+e.target.dataset.i, e.target.querySelector('img')]); } next(); }, { rootMargin: '300px' });
  const cell = (i) => {
    const x = current ? meta.highlights[i] : null, img = h('img', { alt: '' }), mark = h('span');
    const b = h('button', { type: 'button', cls: 'photo', 'data-i': i, disabled: !current, onclick: async () => { const k = meta.excluded.indexOf(i); if (k >= 0) meta.excluded.splice(k, 1); else meta.excluded.push(i); show(); await attempt(() => p.save()); } }, img, mark);
    const show = () => {
      const out = meta.excluded.includes(i);
      b.classList.toggle('out', out);
      if (current) b.setAttribute('aria-pressed', String(!out));
      b.title = `${meta.frames[i]}${!x ? '' : out ? ': excluded' : x.valid ? '' : ': no light direction'}`;
      mark.replaceChildren(`${i + 1}`, x ? icon(out ? 'close' : x.valid ? 'check' : 'warn') : '');
    };
    show();
    seen.observe(b);
    return b;
  };
  return { title: 'Photos', back: `p/${id}`, close: () => { closed = true; seen.disconnect(); pictures.free(); },
    el: h('div', { cls: 'page wide' }, current && hint('Tap a photo to exclude it from the RTI (e.g. a blurred shot or a wrong highlight).'), h('div', { cls: 'photos' }, meta.frames.map((_, i) => cell(i)))) };
}
