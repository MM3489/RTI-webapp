import { h, icon, button, dialog, attempt, pick, urls, phone, isApple, installed } from './dom.js';
import { listProjects, storageUse } from '../lib/store.js';
import { statusLine } from '../lib/project.js';
import { thumbnail } from '../lib/images.js';
import { importFiles, makeDemo } from './importing.js';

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

  const projects = await listProjects();
  const actions = [button('', { icon: 'help', title: 'How it works', onclick: () => go('help') }), button(projects.length ? 'Import' : '', { icon: 'import', title: 'Import', onclick: importMenu }),
    phone() && button('', { icon: 'camera', title: 'New capture', onclick: () => go('capture') })];
  const page = { title: 'relightCam', actions, close: () => pictures.free() };

  if (!projects.length) {
    return { ...page, el: h('div', { cls: 'page empty' }, icon('dome'), h('h2', null, 'No scans yet'),
      h('p', null, phone() ? 'Take a series of photos with a moving light, import a scan, or try the demo first.' : 'Import the photos of a scan, or try the demo first.'),
      button('Import a scan', { kind: 'primary', icon: 'import', onclick: importMenu }),
      phone() && button('New capture', { icon: 'camera', onclick: () => go('capture') }),
      button('Try the demo textile', { icon: 'wand', onclick: async () => open(await makeDemo('textile')) }),
      h('a', { href: '#/help' }, 'How it works')) };
  }

  const cards = projects.map((p) => {
    const img = h('img', { alt: '' });
    p.thumbnailSource().then((b) => b && thumbnail(b, 480)).then((b) => { if (b) img.src = pictures.of(b); }).catch(() => {});
    return h('a', { cls: 'card', href: `#/p/${p.id}` }, h('div', { cls: 'thumb' }, img), h('div', null, h('strong', null, p.meta.name), h('small', null, statusLine(p.meta))));
  });
  const use = await storageUse();
  const foot = h('p', { cls: 'hint' }, use?.used ? `${projects.length} ${projects.length === 1 ? 'scan' : 'scans'}, ${Math.max(1, Math.round(use.used / 1e6))} MB, stored in this browser only. ` : 'Scans are stored in this browser only. ',
    isApple() && !installed() ? 'Safari deletes them after 7 days without a visit, unless you add relightCam to the Home Screen (Share › Add to Home Screen). ' : '', 'Save a backup from the scan’s own page to keep it for good.');
  return { ...page, el: h('div', { cls: 'page wide' }, h('div', { cls: 'cards' }, cards), foot) };
}
