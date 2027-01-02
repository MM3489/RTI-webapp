// The start screen: a cloth under the dome, a light to move over it, and the way to the scans.

import { h, button, link, attempt, phone } from './dom.js';
import { lightPlot } from './plan.js';
import { listProjects } from '../lib/store.js';
import { importMenu, makeDemo } from './importing.js';
import { builtInLights } from './domestate.js';
import { Damask } from './damask.js';

const RIM = 0.45; // the dome takes this part of its drawing on either side of the middle

/**
 * The cloth fills the page and the dome lies over it, seen from above. The lights go round once, as in a scan. After
 * that the light follows the mouse anywhere on the page, or a finger on the dome.
 */
async function hero(words) {
  const directions = (await builtInLights()).directions.map(([x, y, z]) => [-x, -y, z]); // LED 1 at the top, as in the booklet of the dome
  const cloth = h('canvas', { 'aria-hidden': 'true' }), plan = lightPlot(directions, { size: 400 }), dome = h('div', { cls: 'dome' }, plan), el = h('div', { cls: 'start' }, cloth, dome, words);
  const wide = matchMedia('(min-width: 860px)'), abort = new AbortController(), on = (what, run) => el.addEventListener(what, run, { signal: abort.signal });
  let damask = null, raf = 0, now = null, goal = null, box = null, lit = -1, pixels = 4e6, before = 0, slow = 0;
  try { damask = new Damask(cloth); } catch (e) { console.warn(e); cloth.hidden = true; } // the dome alone, on plain blue

  const nearest = (d) => directions.reduce((b, v, i) => (Math.hypot(v[0] - d[0], v[1] - d[1]) < Math.hypot(directions[b][0] - d[0], directions[b][1] - d[1]) ? i : b), 0);
  const rest = directions[nearest([-0.5, 0.55])]; // where the figure shows well

  function draw() {
    const i = nearest(now), n = Math.hypot(...now);
    if (i !== lit) plan.light(lit = i);
    damask?.light(now.map((v) => v / n));
  }
  function step(t) {
    raf = 0;
    slow = before && t - before > 40 ? slow + 1 : 0;
    before = t;
    if (slow > 5 && pixels > 6e5) { pixels /= 2; slow = 0; size(); } // fewer pixels on a slow computer
    if (!now) now = goal.slice();
    now = now.map((v, i) => v + (goal[i] - v) * 0.16);
    const there = Math.hypot(...now.map((v, i) => v - goal[i])) < 0.002;
    if (there) now = goal.slice();
    draw();
    if (there) before = 0; else raf = requestAnimationFrame(step);
  }
  const aim = (d) => { goal = d; if (box) raf ||= requestAnimationFrame(step); };

  function size() {
    const r = el.getBoundingClientRect(), d = dome.getBoundingClientRect(), [name, text] = [...words.children].map((c) => c.getBoundingClientRect()), far = 1e5;
    if (!r.width) return;
    box = { centre: [d.left - r.left + d.width / 2, d.top - r.top + d.height / 2], radius: d.width * RIM };
    damask?.place({ width: r.width, height: r.height, ...box, calm: wide.matches ? [[-far, name.top - r.top, name.right - r.left, name.bottom - r.top], [-far, text.top - r.top, text.right - r.left, text.bottom - r.top]] : [[-far, -far, far, name.bottom - r.top], [-far, text.top - r.top, far, far]], thread: wide.matches ? 3 : 2, pixels });
    now ??= goal?.slice() ?? rest.slice();
    goal ??= now;
    draw();
  }
  const seen = new ResizeObserver(size);
  seen.observe(el);

  // ---------- the light ----------
  let turn = 0;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) aim(rest); else {
    let i = 0;
    aim(directions[0]);
    turn = setInterval(() => { i++; if (i < directions.length) aim(directions[i]); else { clearInterval(turn); aim(rest); } }, 60);
  }
  function point(e) {
    if (!box) return;
    clearInterval(turn);
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left - box.centre[0]) / box.radius, y = (box.centre[1] - e.clientY + r.top) / box.radius, far = Math.hypot(x, y), k = far > 0.96 ? 0.96 / far : 1;
    aim([x * k, y * k, Math.sqrt(1 - Math.min(far, 0.96) ** 2)]);
  }
  on('pointermove', (e) => { if (e.pointerType === 'mouse' || dome.hasPointerCapture(e.pointerId)) point(e); });
  dome.addEventListener('pointerdown', (e) => { dome.setPointerCapture(e.pointerId); point(e); });

  return { el, close: () => { clearInterval(turn); cancelAnimationFrame(raf); abort.abort(); seen.disconnect(); damask?.free(); } };
}

export async function home({ go }) {
  const n = (await listProjects()).length, bring = () => importMenu(go);
  const start = await hero(h('div', { cls: 'words' }, h('h1', null, 'relightCam'), h('div', null,
    h('h2', null, 'Move the light over your textile'),
    h('p', null, 'Take one photo per light. relightCam turns them into an image you can relight, measure and drape in 3D.'),
    h('div', { cls: 'row' }, n > 0 && link(`Your scans (${n})`, { kind: 'main', icon: 'photos', href: '#/scans' }),
      button('Import a scan', { kind: n ? '' : 'main', icon: 'import', onclick: bring }),
      phone() ? button('New capture', { icon: 'camera', onclick: () => go('capture') }) : link('Control the dome', { icon: 'dome', href: '#/dome' }),
      !n && button('Try the demo textile', { onclick: () => attempt(async () => go(`p/${(await makeDemo('textile')).id}`)) })))));
  return { title: 'relightCam', cover: true, close: start.close, el: start.el, actions: [button('How it works', { onclick: () => go('help') })] };
}
