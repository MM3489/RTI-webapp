// The start screen: the dome with a cloth under it, and the way to the scans.

import { h, button, link, attempt, phone } from './dom.js';
import { lightPlot } from './plan.js';
import { listProjects } from '../lib/store.js';
import { importMenu, makeDemo } from './importing.js';
import { builtInLights } from './domestate.js';
import { Damask } from './damask.js';

/** The dome from above with a cloth under it. Its lights go round once, then the light follows the pointer. */
async function domeStart() {
  const wide = matchMedia('(min-width: 860px)').matches, directions = (await builtInLights()).directions.map(([x, y, z]) => [-x, -y, z]), // LED 1 at the top, as in the booklet of the dome
    cloth = h('canvas', { 'aria-hidden': 'true' }), damask = new Damask(cloth);
  let at = -1, raf = 0, stop = false;
  const show = (i) => { if (i === at) return; at = i; plan.light(i); damask.light(directions[i]); };
  const plan = lightPlot(directions, { size: 400, numbers: wide, hover: true, onpick: (i) => { stop = true; show(i); } }), el = h('div', { cls: 'dome dome-start' }, cloth, plan);
  const off = (d) => Math.hypot(d[0] + 0.25, d[1] - 0.68, d[2] - 0.69), rest = directions.reduce((b, d, i) => (off(d) < off(directions[b]) ? i : b), 0); // where the figure shows well
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) show(rest); else {
    const t0 = performance.now(), run = (t) => { if (stop) return; const n = Math.floor((t - t0) / 55); if (n >= directions.length) { show(rest); return; } show(Math.max(0, n)); raf = requestAnimationFrame(run); };
    show(0);
    raf = requestAnimationFrame(run);
  }
  return { el, close: () => { stop = true; cancelAnimationFrame(raf); } };
}

export async function home({ go }) {
  const n = (await listProjects()).length, start = await domeStart(), bring = () => importMenu(go);
  return { title: 'relightCam', close: start.close,
    actions: [button('', { icon: 'help', title: 'How it works', onclick: () => go('help') }), button('', { icon: 'import', title: 'Import', onclick: bring }), phone() && button('', { icon: 'camera', title: 'New capture', onclick: () => go('capture') })].filter(Boolean),
    el: h('div', { cls: 'start' }, h('div', { cls: 'name' }, h('p', { cls: 'over' }, 'Textile scanner'), h('h1', null, 'relightCam')), start.el, h('div', { cls: 'words' },
      h('h2', null, 'Move the light over your textile'),
      h('p', null, 'Take one photo per light. relightCam turns them into an image you can relight, measure and drape in 3D.'),
      h('div', { cls: 'row' }, n > 0 && link(`Your scans (${n})`, { kind: 'main', icon: 'photos', href: '#/scans' }),
        button('Import a scan', { kind: n ? '' : 'main', icon: 'import', onclick: bring }),
        phone() && button('New capture', { icon: 'camera', onclick: () => go('capture') }),
        !n && button('Try the demo textile', { onclick: () => attempt(async () => go(`p/${(await makeDemo('textile')).id}`)) })),
      h('p', null, h('a', { href: '#/help' }, 'How it works')))) };
}
