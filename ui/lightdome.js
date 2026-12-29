// A round control: the light dome seen from above, with the lamp as a yellow dot.

import { svg } from './dom.js';

const R = 44;

/** onmove(x, y) in −1…1 (x right, y up) while the user drags; null = only an indicator */
export function lightDome(label, onmove) {
  const dot = svg('circle', { r: 7, class: 'lamp' }), ray = svg('line', { x1: 50, y1: 50, class: 'ray' }), orbit = svg('circle', { cx: 50, cy: 50, class: 'orbit' });
  const el = svg('svg', { viewBox: '0 0 100 100', class: `lightdome${onmove ? ' live' : ''}`, role: 'img', 'aria-label': label },
    svg('circle', { cx: 50, cy: 50, r: R, class: 'rim' }), svg('circle', { cx: 50, cy: 50, r: R / 2, class: 'ring' }), orbit, ray, dot);
  let here = [0, 0];
  const show = (x, y, orbiting = false) => {
    here = [x, y];
    const p = [50 + x * R, 50 - y * R];
    dot.setAttribute('cx', p[0]); dot.setAttribute('cy', p[1]);
    ray.setAttribute('x2', p[0]); ray.setAttribute('y2', p[1]);
    orbit.setAttribute('r', Math.hypot(x, y) * R);
    el.classList.toggle('orbiting', orbiting);
  };
  if (onmove) {
    el.setAttribute('tabindex', '0');
    const move = (x, y) => { const r = Math.max(1, Math.hypot(x, y)); onmove(x / r, y / r); };
    const at = (e) => { const b = el.getBoundingClientRect(); move((((e.clientX - b.left) / b.width) * 100 - 50) / R, -(((e.clientY - b.top) / b.height) * 100 - 50) / R); };
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); at(e); });
    el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) at(e); });
    el.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]; if (d) { e.preventDefault(); move(here[0] + d[0], here[1] + d[1]); } });
  }
  show(0, 0);
  return { el, show };
}
