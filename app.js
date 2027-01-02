// Routes the address (#/…) to a screen. A screen is a function (app, ...parts) that returns
// { title, el, over?, sub?, back?, actions?, full?, cover?, close?, leave? }.

import { h, button, attempt } from './ui/dom.js';
import { home } from './ui/home.js';
import { scans } from './ui/scans.js';
import { project } from './ui/project.js';
import { photos } from './ui/photos.js';
import { join } from './ui/join.js';
import { sphere, pallet } from './ui/marking.js';
import { view } from './ui/view.js';
import { cloth } from './ui/cloth.js';
import { capture } from './ui/capture.js';
import { control } from './ui/control.js';
import { help, credits } from './ui/about.js';

const inProject = { '': project, photos, join, sphere, pallet, view, cloth, capture };
const bar = document.querySelector('#bar'), main = document.querySelector('#main');
let current = null, turn = 0, address = null;

function route(path) {
  const [a = '', id, b = ''] = path.split('/');
  if (a === 'p' && id && inProject[b]) return [inProject[b], id];
  if (a === 'capture' && b) return [capture, null, { [id]: b }]; // capture/next/… and capture/white/…: a new scan that belongs to another one
  return [{ scans, help, credits, capture, dome: control }[a] ?? home];
}

const go = (path, again = false) => { if (again && location.hash.replace(/^#\/?/, '') === path) show(); else location.hash = `#/${path}`; };
const page = { setTitle(t) { document.title = t === 'relightCam' ? t : `${t} · relightCam`; const e = document.querySelector('h1'); if (e) e.textContent = t; } };

async function show() {
  const path = location.hash.replace(/^#\/?/, '');
  if (current?.leave && path !== address && !(await current.leave())) { history.replaceState(null, '', `#/${address}`); return; }
  const mine = ++turn, [screen, ...args] = route(path);
  address = path;
  current?.close?.();
  current = null;
  const s = await attempt(() => screen({ go, page }, ...args));
  if (mine !== turn) { s?.close?.(); return; }
  if (!s) { if (path) go(''); return; }
  current = s;
  bar.replaceChildren(...[s.back !== undefined && button('', { icon: 'back', title: 'Back', onclick: () => go(s.back) }), s.full && h('h1', null, s.title), h('div', { cls: 'actions' }, s.actions ?? [])].filter(Boolean));
  document.body.classList.toggle('full', !!s.full);
  document.body.classList.toggle('cover', !!s.cover);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).backgroundColor;
  // a page opens like a page of the dome's booklet: where you are, a thin title, one line of explanation
  main.replaceChildren(s.full || s.cover ? s.el : h('div', { cls: 'sheet' }, !!s.over && h('header', { cls: 'head' }, h('p', { cls: 'over' }, s.over), h('h1', null, s.title), s.sub && h('p', { cls: 'sub' }, s.sub)), s.el));
  page.setTitle(s.title);
  scrollTo(0, 0);
}

addEventListener('hashchange', show);
addEventListener('pagehide', () => { if (address?.endsWith('/cloth')) current?.close?.(); });
addEventListener('pageshow', (e) => { if (e.persisted) show(); });
show();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
