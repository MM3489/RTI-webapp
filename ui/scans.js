// All scans on this device: open them, or delete one or several.

import { h, button, icon, urls, phone, isApple, installed } from './dom.js';
import { lightPlot } from './plan.js';
import { listProjects, storageUse } from '../lib/store.js';
import { statusLine, lightsAreCurrent } from '../lib/project.js';
import { thumbnail } from '../lib/images.js';
import { importMenu } from './importing.js';
import { deleteScans } from './deleting.js';

export async function scans({ go }) {
  let projects = await listProjects(), chosen = null; // chosen: the ids of the selected scans, null = not selecting
  if (!projects.length) return null; // the start screen says what to do
  const pictures = urls(), bar = h('div', { cls: 'actions' }), actions = [
    button('Import', { icon: 'import', onclick: () => importMenu(go) }),
    phone() && button('', { icon: 'camera', title: 'New capture', onclick: () => go('capture') }),
    button('Select', { title: 'Select scans to delete', onclick: () => choose(new Set()) })].filter(Boolean);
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
    if (!projects.length) { go(''); return; }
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
  return { title: 'Your scans', over: 'relightCam', back: '', actions: [bar], close: () => pictures.free(), el: h('div', { cls: 'scans' }, list, foot) };
}
