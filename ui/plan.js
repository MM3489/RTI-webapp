// The lights seen from above (x right, y up). The dome of 60 LEDs is drawn as in its assembly booklet, with its
// arms and joints; any other set of lights is a circle with rings at 30° and 60° above the cloth.

import { svg } from './dom.js';
import { NODES, ARMS, ledAt, turned, domeFit } from '../lib/domeplan.js';

const R = 45, at = ([x, y]) => [+(50 + x * R).toFixed(2), +(50 - y * R).toFixed(2)];

/**
 * dirs: light directions, null where there is none. `highlight`: the light that is on; `grey`: lights that are not
 * used; `free`: directions of LEDs without a photo; `label(i)`: number of light i. `numbers` writes them all.
 * `onpick(i)`: the user points at light i, with `hover` also without pressing.
 * The element has light(on, grey) to change what is on.
 */
export function lightPlot(dirs, { highlight, grey = new Set(), free = [], size = 92, label, numbers = false, onpick, hover = false } = {}) {
  const fit = domeFit(dirs), open = fit && free.length ? domeFit([...dirs, ...free])?.leds.slice(dirs.length) : null;
  const place = (d, led) => at(fit ? turned(ledAt(led), fit.quarters) : d), pos = dirs.map((d, i) => d && place(d, fit?.leds[i]));
  const tiny = size < 70, r = tiny ? 1.7 : numbers ? 2.35 : 2, name = label ?? ((i) => (fit ? fit.leds[i] : i) + 1);
  const line = (a, b, cls) => svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: cls });
  const joints = fit && NODES.map((p) => at(turned(p, fit.quarters)));
  const ground = fit ? [...ARMS.map(([a, b, kind]) => line(joints[a], joints[b], `arm ${kind.toLowerCase()}`)), ...(tiny ? [] : joints.map(([cx, cy]) => svg('circle', { cx, cy, r: 0.85, class: 'joint' })))]
    : [svg('circle', { cx: 50, cy: 50, r: R + 2.5, class: 'rim' }), ...(tiny ? [] : [Math.cos(Math.PI / 6), Math.cos(Math.PI / 3)].map((f) => svg('circle', { cx: 50, cy: 50, r: R * f, class: 'ring' })))];
  const led = (p, cls, text) => {
    const g = svg('g', { class: cls }, svg('circle', { cx: p[0], cy: p[1], r }));
    if (text !== undefined) g.append(svg('text', { x: p[0], y: p[1], dy: '.36em' }, `${text}`));
    return g;
  };
  const leds = pos.map((p, i) => p && led(p, 'led', tiny ? undefined : name(i)));
  const el = svg('svg', { viewBox: '0 0 100 100', width: size, height: size, class: `plot${numbers ? ' numbers' : ''}${tiny ? ' tiny' : ''}`, role: 'img', 'aria-label': `${dirs.filter(Boolean).length} light positions seen from above` },
    ...ground, ...free.map((d, i) => led(place(d, open?.[i]), 'led free')), ...leds.filter(Boolean));
  el.light = (on, off = grey) => leds.forEach((g, i) => {
    if (!g) return;
    const now = i === on;
    g.setAttribute('class', `led${now ? ' on' : off.has(i) ? ' off' : ''}`);
    g.firstChild.setAttribute('r', now ? (numbers ? 3.1 : 4.6) : r);
    if (now) el.append(g); // on top of its neighbours
  });
  el.light(highlight);
  if (onpick) {
    let last = null;
    const point = (e) => {
      const b = el.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 100, y = ((e.clientY - b.top) / b.height) * 100;
      let best = null, near = Infinity;
      pos.forEach((p, i) => { if (p) { const q = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (q < near) { near = q; best = i; } } });
      if (best !== null && best !== last) { last = best; onpick(best); }
    };
    el.addEventListener('pointerdown', (e) => { last = null; el.setPointerCapture(e.pointerId); point(e); });
    el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId) || (hover && e.pointerType === 'mouse')) point(e); });
  }
  return el;
}
