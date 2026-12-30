import { h, button, icon, dialog, attempt, pick, urls, phone, isApple, installed } from './dom.js';
import { lightPlot } from './plan.js';
import { listProjects, storageUse } from '../lib/store.js';
import { statusLine, lightsAreCurrent } from '../lib/project.js';
import { thumbnail } from '../lib/images.js';
import { importFiles, makeDemo } from './importing.js';
import { deleteScans } from './deleting.js';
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
  const pictures = urls();
  const open = (p) => p && go(`p/${p.id}`);
  const bring = (options) => attempt(async () => {
    const got = await importFiles(await pick(options));
    if (got.length === 1) open(got[0]); else if (got.length) go('', true);
  });
  const importMenu = async () => {
    const run = await dialog('Import', (close) => h('div', { cls: 'menu' },
      button('Photos', { icon: 'photos', onclick: () => close(() => bring({ accept: 'image/*', multiple: true })) }),
      button('RTI, project or photos in a .zip', { icon: 'cube', onclick: () => close(() => bring({ accept: '.zip,application/zip', multiple: true })) }),
      button('Photos with a .lp light file', { icon: 'file', onclick: () => close(() => bring({ multiple: true })) }),
      !phone() && button('A folder', { icon: 'import', onclick: () => close(() => bring({ folder: true })) }),
      button('Demo capture: silk textile', { icon: 'wand', onclick: () => close(async () => open(await makeDemo('textile'))) }),
      button('Demo capture: embossed tablet', { icon: 'wand', onclick: () => close(async () => open(await makeDemo('tablet'))) })));
    run?.();
  };

  let projects = await listProjects(), chosen = null; // chosen: the ids of the selected scans, null = not selecting
  const actions = [button('', { icon: 'help', title: 'How it works', onclick: () => go('help') }), button(projects.length ? 'Import' : '', { icon: 'import', title: 'Import', onclick: importMenu }),
    phone() && button('', { icon: 'camera', title: 'New capture', onclick: () => go('capture') }), projects.length > 0 && button('Select', { title: 'Select scans to delete', onclick: () => choose(new Set()) })].filter(Boolean);
  const bar = h('div', { cls: 'actions' }), page = { title: projects.length ? 'Your scans' : 'relightCam', over: projects.length ? 'relightCam' : '', actions: projects.length ? [bar] : actions, close: () => pictures.free() };

  if (!projects.length) {
    const start = await domeStart();
    return { ...page, close: () => { start.close(); pictures.free(); }, el: h('div', { cls: 'start' }, h('div', { cls: 'name' }, h('p', { cls: 'over' }, 'Textile scanner'), h('h1', null, 'relightCam')), start.el, h('div', { cls: 'words' },
      h('h2', null, 'Move the light over your textile'),
      h('p', null, 'Take one photo per light. relightCam turns them into an image you can relight, measure and drape in 3D.'),
      h('div', { cls: 'row' }, button('Import a scan', { kind: 'main', icon: 'import', onclick: importMenu }),
        phone() && button('New capture', { icon: 'camera', onclick: () => go('capture') }),
        button('Try the demo textile', { onclick: async () => open(await makeDemo('textile')) })),
      h('p', null, h('a', { href: '#/help' }, 'How it works')))) };
  }

  const list = h('ul'), foot = h('p', { cls: 'hint' }), plots = new Map(), images = new Map(projects.map((p) => {
    const img = h('img', { alt: '' });
    p.thumbnailSource().then((b) => b && thumbnail(b, 640)).then((b) => { if (b) img.src = pictures.of(b); }).catch(() => {});
    return [p.id, img];
  }));

  function card(p) {
    const m = p.meta, on = chosen?.has(p.id);
    if (!plots.has(p.id)) plots.set(p.id, lightsAreCurrent(m) && lightPlot(m.highlights.map((x) => (x.valid ? x.dir : null)), { grey: new Set(m.excluded), size: 52 }));
    const inside = [h('div', { cls: 'photo-box' }, images.get(p.id)), h('div', null, h('strong', null, m.name), h('small', null, statusLine(m))), plots.get(p.id)];
    if (!chosen) return h('li', null, h('a', { cls: 'scan', href: `#/p/${p.id}` }, inside), h('button', { type: 'button', cls: 'corner', title: 'Delete', 'aria-label': `Delete “${m.name}”`, onclick: () => remove([p]) }, icon('trash')));
    return h('li', null, h('button', { type: 'button', cls: 'scan', 'aria-pressed': String(on), 'data-id': p.id, onclick: () => { if (!chosen.delete(p.id)) chosen.add(p.id); choose(chosen); list.querySelector(`[data-id="${p.id}"]`)?.focus(); } }, inside), h('span', { cls: 'corner' }, on && icon('check')));
  }

  function choose(set) {
    chosen = set;
    list.replaceChildren(...projects.map(card));
    const n = chosen?.size;
    bar.replaceChildren(...(chosen ? [
      button(n === projects.length ? 'None' : 'All', { title: n === projects.length ? 'Select none' : 'Select all scans', onclick: () => choose(new Set(n === projects.length ? [] : projects.map((p) => p.id))) }),
      button(n ? `Delete ${n}` : 'Delete', { icon: 'trash', kind: n ? 'main' : '', disabled: !n, onclick: () => remove(projects.filter((p) => chosen.has(p.id))) }),
      button('Done', { onclick: () => choose(null) }),
    ] : actions));
  }

  async function remove(some) {
    if (!(await deleteScans(some, projects))) return;
    projects = await listProjects();
    if (!projects.length) { go('', true); return; }
    choose(null);
    await count();
  }

  async function count() {
    const use = await storageUse();
    foot.textContent = `${use?.used ? `${projects.length} ${projects.length === 1 ? 'scan' : 'scans'}, ${Math.max(1, Math.round(use.used / 1e6))} MB, stored in this browser only. ` : 'Scans are stored in this browser only. '}${
      isApple() && !installed() ? 'Safari deletes them after 7 days without a visit, unless you add relightCam to the Home Screen (Share › Add to Home Screen). ' : ''}Save a backup from the scan’s own page to keep it for good.`;
  }

  choose(null);
  await count();
  return { ...page, el: h('div', { cls: 'scans' }, list, foot) };
}
