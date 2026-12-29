// The two screens where marks go on a photo: the shiny sphere and the calibration pallet.

import { h, svg, button, hint, warning, progress, dialog, attempt, pick, urls } from './dom.js';
import { lightPlot } from './plan.js';
import { Stage } from './stage.js';
import { getProject, settings } from '../lib/store.js';
import * as P from '../lib/project.js';
import * as K from '../lib/pallet.js';
import { MAX_ANGLE } from '../lib/detect.js';
import { runJob, framesOf } from '../lib/jobs.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const line = (a, b, cls = 'thin') => svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: cls });
const same = (a, b) => !!a && a.cx === b.cx && a.cy === b.cy && a.r === b.r;

/** Place a circle on the reflective sphere, then find the highlight in every photo. */
export async function sphere(_, id) {
  const p = await getProject(id), { meta } = p, pictures = urls();
  const W = meta.frameWidth, H = meta.frameHeight, abort = new AbortController();
  const c = { ...(meta.sphere ?? { cx: W * 0.15, cy: H * 0.18, r: Math.min(W, H) * 0.08 }) };
  const panel = h('div', { cls: 'panel' }), shown = () => !meta.lightsFrom && meta.highlights?.length === meta.frames.length && same(meta.sphere, c);
  const disc = svg('circle', { class: 'disc' }), grip = svg('circle', { r: 14, class: 'grip' });
  let wasShown = shown();
  const stage = new Stage(W, H, (s) => {
    const m = s.at([c.cx, c.cy]), r = c.r * s.scale;
    for (const [k, v] of Object.entries({ cx: m[0], cy: m[1], r })) disc.setAttribute(k, v);
    grip.setAttribute('cx', m[0] + r); grip.setAttribute('cy', m[1]);
    if (shown() !== wasShown) { wasShown = shown(); render(); }
    const ex = new Set(meta.excluded);
    return [svg('circle', { cx: m[0], cy: m[1], r: r * Math.sin(MAX_ANGLE), class: 'search' }),
      ...(shown() ? meta.highlights.flatMap((x, i) => { const q = s.at([x.x, x.y]); return x.valid ? [svg('circle', { cx: q[0], cy: q[1], r: 4.5, class: ex.has(i) ? 'found off' : 'found' })] : []; }) : [])];
  });
  stage.mark(disc, 'Circle on the sphere: drag to move', () => { const o = { ...c }; return (d) => { c.cx = o.cx + d[0]; c.cy = o.cy + d[1]; }; });
  stage.mark(grip, 'Size of the circle: drag to match the edge of the sphere', () => { const o = c.r; return (d) => { c.r = Math.max(4, o + d[0]); }; });

  const wait = progress('Combining photos…'), working = progress('Finding highlights…');
  let detecting = false;
  const diameter = h('input', { type: 'number', min: 0, step: 0.1, inputmode: 'decimal', value: meta.sphereDiameterMM ?? '', placeholder: 'mm', onchange: () => { const v = parseFloat(diameter.value); if (v > 0) meta.sphereDiameterMM = v; else delete meta.sphereDiameterMM; attempt(() => p.save()); } });
  function render() {
    panel.replaceChildren(
      detecting ? working.el : !stage.ready ? wait.el : shown() ? h('div', { cls: 'summary' }, lightPlot(meta.highlights.map((x) => (x.valid ? x.dir : null)), { grey: new Set(meta.excluded) }),
        h('div', null, h('strong', null, `${P.usableIndices(meta).length} of ${meta.frames.length} photos have a usable highlight`), hint('Blue rings mark highlights. If any sit off the sphere’s reflection, refine the circle and detect again, or leave photos out in Photos.')))
        : hint('Drag the circle onto the shiny sphere and drag the handle to match its edge. Zoom in for precision.'),
      h('label', { cls: 'field' }, h('span', null, 'Sphere diameter in mm (gives real size)'), diameter),
      h('div', { cls: 'row' }, button('Zoom to sphere', { icon: 'target', disabled: !stage.ready, onclick: () => stage.zoomTo([c.cx, c.cy], 2 * c.r) }), button('Detect lights', { icon: 'sun', kind: 'main', disabled: !stage.ready || detecting, onclick: detect })));
  }
  const detect = () => attempt(async () => {
    detecting = true;
    render();
    const circle = { ...c };
    try {
      const found = await runJob('detect', { frames: await framesOf(p), sphere: circle, frameWidth: W, frameHeight: H }, (f) => working.set(f), abort.signal);
      Object.assign(meta, { sphere: circle, highlights: found, excluded: [] });
      delete meta.lightsFrom;
      if (meta.ledsGuessed) { delete meta.leds; delete meta.ledsGuessed; }
      if (meta.rti) meta.rti.photos = []; // made with other directions
      await p.save();
    } finally { detecting = false; wasShown = shown(); render(); stage.render(); }
  });
  render();
  attempt(async () => {
    let blob = meta.compositeCount === meta.frames.length ? await p.load('composite.jpg') : null;
    if (!blob) {
      blob = await runJob('composite', { frames: await framesOf(p), maxSide: 3072 }, (f) => wait.set(f), abort.signal);
      meta.compositeCount = meta.frames.length;
      await p.putAll(new Map([['composite.jpg', blob]]));
    }
    stage.setImage(pictures.of(blob));
    render();
  });
  return { title: 'Sphere & lights', back: `p/${id}`, full: true, el: h('div', { cls: 'stage' }, stage.el, panel), close: () => { abort.abort(); stage.close(); pictures.free(); } };
}

/** Scale and colour from the calibration pallet: two marks on its checkered corners, 50 mm apart. */
export async function pallet(_, id) {
  const p = await getProject(id), { meta } = p, pictures = urls(), abort = new AbortController();
  const W = meta.frameWidth, H = meta.frameHeight;
  let reference = settings.get('reference'), message = null, reading = false;
  const start = meta.pallet && !meta.pallet.takenFrom ? meta.pallet : null;
  const pose = { left: [...(start?.left ?? [W * 0.4, H * 0.45])], right: [...(start?.right ?? [W * 0.6, H * 0.45])] };
  const own = () => (meta.pallet && !meta.pallet.takenFrom ? meta.pallet : null);
  const current = () => !!own() && K.samePose(own(), pose);
  const isReference = () => !!reference && !reference.measured && reference.name === meta.name;
  const panel = h('div', { cls: 'panel' }), working = progress('Reading the colour card…');
  let wasCurrent = current();

  const target = (letter) => svg('g', { class: 'target' }, svg('circle', { r: 28 }), svg('path', { d: 'M-13 0H13M0 -13V13' }), svg('rect', { x: -10, y: -49, width: 20, height: 18, rx: 9 }), Object.assign(svg('text', { y: -35.5 }), { textContent: letter }));
  const marks = { left: target('L'), right: target('R') };
  const stage = new Stage(W, H, (s) => {
    for (const k of ['left', 'right']) marks[k].setAttribute('transform', `translate(${s.at(pose[k]).join(' ')})`);
    if (current() !== wasCurrent) { wasCurrent = current(); render(); }
    if (!K.poseIsValid(pose)) return [];
    return [line(s.at(pose.left), s.at(pose.right)), ...Array.from({ length: K.PATCHES }, (_, i) => svg('polygon', { points: K.patchCorners(pose, i).map((q) => s.at(q).join(',')).join(' '), class: i ? 'patch' : 'patch first' }))];
  });
  for (const k of ['left', 'right']) stage.mark(marks[k], k === 'left' ? 'Left mark, on the hook side' : 'Right mark', () => { const o = [...pose[k]]; return (d) => { pose[k] = [clamp(o[0] + d[0], 0, W), clamp(o[1] + d[1], 0, H)]; }; });

  const swatch = (rgb) => { const v = rgb.map((x) => Math.round(255 * K.encodeSRGB(clamp(x, 0, 1)))); return h('i', { style: { background: `rgb(${v.join(' ')})` } }); };
  function result(c) {
    const { fit: f, reference: r, observed: o } = c, px = K.markDistancePX(c);
    const text = f && r ? `Colour difference ΔE00: median ${K.median(f.deltaE).toFixed(1)}, worst ${Math.max(...f.deltaE).toFixed(1)} (${K.median(f.deltaEBefore).toFixed(1)} before). Top to bottom: photo, corrected, reference. Each patch was tested with a correction made from the other 11. ${r.measured ? `Reference: ${r.name}.` : `Compared with your scan ${r.name}, so not absolute colour.`}`
      : isReference() ? 'This scan is the reference for later scans. That makes scans comparable, but it isn’t absolute colour.'
        : `Colours read from ${c.photosUsed} photos. To correct them, import the card’s measured values or use this scan as the reference (Reference colours).`;
    const k = r && o.length ? K.luminance(o[0]) / Math.max(K.luminance(K.linearFromLab(r.lab[0])), 1e-6) : 1; // the reference at the photo's exposure
    return [h('strong', null, `50 mm = ${px.toFixed(0)} px, so ${c.mmPerPixel.toFixed(4)} mm per pixel. The photo is ${(c.mmPerPixel * W).toFixed(0)} mm wide`),
      o.length > 0 && h('div', { cls: 'swatches' }, o.map((rgb, i) => h('span', { title: K.LAYOUT.names[i] }, swatch(rgb), f && r && swatch(K.applyFit(f, rgb)), f && r && swatch(K.linearFromLab(r.lab[i]).map((v) => v * k))))),
      o.length > 0 && hint(text)];
  }

  function render() {
    panel.replaceChildren(...[reading ? working.el : current() ? result(own()) : hint('Drag L and R onto the two checkered corners at the tip of the pallet, L on the side of the hook. The 12 squares should then cover the colour patches. Zoom in for precision.'),
      message && !reading && warning(message),
      h('div', { cls: 'row' }, button('Zoom to marks', { icon: 'target', disabled: !stage.ready, onclick: () => stage.zoomTo([(pose.left[0] + pose.right[0]) / 2, (pose.left[1] + pose.right[1]) / 2], K.markDistancePX(pose), 0.6) }),
        button('Reference colours', { icon: 'palette', disabled: reading, onclick: referenceMenu }),
        button('Read pallet', { icon: 'target', kind: 'main', disabled: !stage.ready || reading || !K.poseIsValid(pose), onclick: read }))].flat().filter(Boolean));
  }

  const read = () => attempt(async () => {
    const choice = K.framesForColour(P.usableIndices(meta).map((index) => ({ index, dir: meta.highlights[index].dir })));
    reading = true; message = null;
    render();
    try {
      const r = await runJob('pallet', { frames: await framesOf(p, choice.indices), frameWidth: W, pose: { left: [...pose.left], right: [...pose.right] }, reference: isReference() ? null : reference }, (f) => working.set(f), abort.signal);
      meta.pallet = r.calibration;
      pose.left = [...r.calibration.left]; pose.right = [...r.calibration.right];
      await p.save();
      // the dome's LEDs are the same in every scan; a hand-held lamp may not be
      if (r.calibration.observed.length && meta.leds && meta.setup?.colorTemperature) settings.set('whiteBalance', meta.setup.colorTemperature);
      message = r.problem ?? (!choice.indices.length ? 'Only the scale was read. Do step 1 (light directions) first to read the colours too.' : !choice.highOnly ? 'Fewer than 4 photos are lit from above 40°, so the shadow of the handle may fall on the card.' : null);
    } finally { reading = false; wasCurrent = current(); render(); stage.render(); }
  });

  async function setReference(r) {
    settings.set('reference', r);
    reference = r;
    message = null;
    const c = own();
    if (c?.observed.length) {
      delete c.fit; delete c.reference;
      c.date = K.isoNow();
      if (r && !isReference()) { c.reference = r; try { c.fit = K.fitColour(c.observed, r); } catch (e) { message = e.message; } }
      await p.save();
    }
    render();
  }

  async function referenceMenu() {
    const run = await dialog('Reference colours', (close) => [hint(reference ? `Reference: ${reference.name}` : 'No reference colours yet.'), h('div', { cls: 'menu' },
      button('Import measured values (.csv)', { icon: 'file', onclick: () => close(async () => {
        const [f] = await pick({ accept: '.csv,.txt,text/csv,text/plain' });
        if (!f) return;
        const bytes = await f.arrayBuffer();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
        await setReference(K.parseReferenceCSV(text, f.name.replace(/\.[^.]+$/, '')));
      }) }),
      button('Use this scan as the reference', { icon: 'pin', disabled: !current() || !own().observed.length, onclick: () => close(() => setReference(K.referenceFromScan(own().observed, meta.name))) }),
      reference && button('Forget the reference', { icon: 'close', onclick: () => close(async () => { settings.set('whiteBalance', null); await setReference(null); }) }),
      meta.pallet && button('Remove this scan’s calibration', { icon: 'trash', onclick: () => close(async () => { delete meta.pallet; message = null; await p.save(); render(); stage.render(); }) }))]);
    if (run) await attempt(run);
  }

  render();
  attempt(async () => {
    // the photo lit from the highest lamp shows the pallet with the least shadow
    const best = P.usableIndices(meta).sort((a, b) => meta.highlights[b].dir[2] - meta.highlights[a].dir[2])[0] ?? 0;
    stage.setImage(pictures.of(await p.frame(best)));
    render();
  });
  return { title: 'Calibration pallet', back: `p/${id}`, full: true, el: h('div', { cls: 'stage' }, stage.el, panel), close: () => { abort.abort(); stage.close(); pictures.free(); } };
}
