// The two ways the cloth viewer uses the photo, edited while the cloth stays in view:
// - Outline: the shape of the piece, used when the sample is shown once.
// - Repeat: the rectangle that is tiled into a length of fabric.

import { h, svg, icon, button, segmented, slider, hint, attempt } from './dom.js';
import { Cutout } from '../lib/cloth/cutout.js';
import { encode } from '../lib/images.js';
import { runJob } from '../lib/jobs.js';

const SIDE = 512;

/** done(blob) with the new mask as PNG, or null when nothing changed */
export function cutoutEditor({ meta, image, mask, settings: s, apply, onmask, done }) {
  const W = meta.frameWidth || 4, H = meta.frameHeight || 3, k = Math.min(1, SIDE / Math.max(W, H));
  const w = Math.max(8, Math.round(W * k)), hh = Math.max(8, Math.round(H * k));
  const cut = new Cutout(w, hh);
  if (mask) for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) cut.px[y * w + x] = mask.px[Math.min(mask.h - 1, Math.floor(((y + 0.5) * mask.h) / hh)) * mask.w + Math.min(mask.w - 1, Math.floor(((x + 0.5) * mask.w) / w))] > 127 ? 255 : 0;
  const before = { mask, tiling: s.tiling, repeatRect: [...s.repeatRect] };
  let part = s.support !== 'board' && s.tiling !== 'off' ? 'repeat' : 'outline', brush = 0.04, add = true, changed = false, message = '', working = false;

  const url = URL.createObjectURL(image);
  const layer = h('canvas', { width: w, height: hh }), g = layer.getContext('2d');
  const shade = svg('path', { class: 'shade', 'fill-rule': 'evenodd' }), box = svg('rect', { class: 'repeat' });
  const over = svg('svg', { viewBox: '0 0 1 1', preserveAspectRatio: 'none' }, shade, box);
  const pic = h('div', { cls: 'cut-photo', style: { aspectRatio: `${W} / ${H}` } }, h('img', { src: url, alt: '', draggable: 'false' }), layer, over);
  const controls = h('div', { cls: 'cut-controls' });
  const el = h('div', { cls: 'panel cutout' }, h('div', { cls: 'cut-area' }, pic), controls);

  function draw() {
    layer.hidden = part !== 'outline';
    over.style.display = part === 'repeat' ? '' : 'none';
    g.putImageData(new ImageData(cut.rgba(true), w, hh), 0, 0);
    const [x, y, a, b] = s.repeatRect;
    shade.setAttribute('d', `M0 0H1V1H0ZM${x} ${y}h${a}v${b}h${-a}Z`);
    for (const [n, v] of Object.entries({ x, y, width: a, height: b })) box.setAttribute(n, v);
  }
  const share = () => { changed = true; onmask({ px: cut.px.slice(), w, h: hh }); };

  let last = null, from = null, queued = false;
  const at = (e) => { const r = pic.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const move = (e) => {
    const p = at(e);
    if (part === 'outline') {
      const q = [p[0] * w, p[1] * hh];
      cut.stroke(last ?? q, q, brush * Math.max(w, hh), add ? 255 : 0);
      last = q;
    } else {
      from ??= p;
      const x0 = Math.max(0, Math.min(from[0], p[0])), y0 = Math.max(0, Math.min(from[1], p[1])), x1 = Math.min(1, Math.max(from[0], p[0])), y1 = Math.min(1, Math.max(from[1], p[1]));
      if (x1 - x0 > 0.02 && y1 - y0 > 0.02) { s.repeatRect = [x0, y0, x1 - x0, y1 - y0]; apply(); } // shows on the cloth while dragging
    }
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); }
  };
  pic.addEventListener('pointerdown', (e) => { pic.setPointerCapture(e.pointerId); move(e); });
  pic.addEventListener('pointermove', (e) => { if (pic.hasPointerCapture(e.pointerId)) move(e); });
  const end = () => { if (last) share(); last = from = null; };
  pic.addEventListener('pointerup', end);
  pic.addEventListener('pointercancel', end);

  /** whether this part shows on the cloth now, and what would make it show */
  function status() {
    if (part === 'outline') {
      if (s.support === 'board') return [true, 'In use: the board shows the sample in this shape.'];
      return s.tiling === 'off' ? [true, 'In use: the cloth is cut to this shape.'] : [false, 'Not used now: the cloth repeats the pattern.', 'Use outline', 'off'];
    }
    if (s.support === 'board') return [false, 'Not used on the board, which shows the sample itself. The dress form and free cloth repeat it.'];
    return s.tiling === 'off' ? [false, 'Not used now: the cloth shows the sample once.', 'Repeat it', 'repeating'] : [true, 'In use: the cloth repeats this rectangle.'];
  }

  function render() {
    const [used, text, action, tiling] = status();
    controls.replaceChildren(...[
      h('div', { cls: 'row between' }, button('Cancel', { onclick: () => { cancel(); finish(null); } }), segmented('Edit', { outline: 'Outline', repeat: 'Repeat' }, part, (x) => { part = x; message = ''; render(); }),
        button('Save', { kind: 'primary', onclick: () => attempt(async () => finish(changed ? await encode(cut.rgba(false), w, hh, 'image/png') : null)) })),
      h('div', { cls: `row status ${used ? 'used' : ''}` }, icon(used ? 'check' : 'close'), h('span', null, text), action && button(action, { onclick: () => { s.tiling = tiling; apply(); render(); } })),
      message && hint(message),
      part === 'outline' ? [h('div', { cls: 'row' }, segmented('Brush', [[true, 'Add'], [false, 'Erase']], add, (x) => { add = x; }), slider('Brush size', { min: 0.01, max: 0.15, step: 0.005, value: brush, hideLabel: true, oninput: (x) => { brush = x; } })),
        h('div', { cls: 'row' }, button('Find it', { icon: 'wand', disabled: working, onclick: auto }), button('Keep all', { onclick: () => { cut.fill(255); share(); draw(); } }), meta.sphere && button('Remove sphere', { onclick: () => { cut.removeSphere(meta.sphere, W); share(); draw(); } }))]
        : h('div', { cls: 'row between' }, hint('Drag a rectangle around one pattern repeat.'), button('Whole image', { onclick: () => { s.repeatRect = [0, 0, 1, 1]; apply(); draw(); } })),
    ].flat().filter(Boolean));
    draw();
  }

  const auto = () => attempt(async () => {
    working = true; message = 'Finding the textile…';
    render();
    try {
      const f = await runJob('findTextile', { image, width: w, height: hh });
      if (f) { cut.px.set(f.px); if (meta.sphere) cut.removeSphere(meta.sphere, W); share(); }
      message = f ? 'Check the edges and touch up with Add and Erase.' : 'The textile doesn’t stand out from the background. Paint the outline by hand.';
    } finally { working = false; render(); }
  });

  function cancel() {
    s.tiling = before.tiling; s.repeatRect = before.repeatRect;
    if (changed) onmask(before.mask);
    apply();
  }
  const finish = (blob) => { URL.revokeObjectURL(url); done(blob); };
  render();
  return { el, cancel };
}
