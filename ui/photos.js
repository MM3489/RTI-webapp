// The photos of a scan as a contact sheet: look at one under its own light, leave photos out, delete them,
// and add photos at any place. The plan of the dome and the sheet show the same selection.

import { h, icon, button, dialog, attempt, busy, pick, hint, warning, toast, urls } from './dom.js';
import { lightPlot } from './plan.js';
import { getProject } from '../lib/store.js';
import * as P from '../lib/project.js';
import * as S from '../lib/photoset.js';
import { runJob } from '../lib/jobs.js';
import { thumbnail, imageSize } from '../lib/images.js';
import { lightsOf } from './domestate.js';

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const many = (n) => `${n} ${n === 1 ? 'photo' : 'photos'}`;
const path = (name) => `frames/${name}`;

export async function photos({ page }, id) {
  const p = await getProject(id), { meta } = p, pictures = urls(), small = new Map();
  if (!meta.frames.length && P.isRTIOnly(meta)) return { title: 'Photos', over: meta.name, back: `p/${id}`, el: h('div', { cls: 'page' }, hint(P.isJoined(meta) ? 'The photos are in the scans that were joined.' : 'An imported RTI has no photos.')) };
  const lp = await lightsOf(p).catch(() => null); // directions of the LEDs, for the photos that are added
  let at = 0, chosen = null, cells = [], plan = null, closed = false, said = () => {}; // chosen = places while selecting several photos

  // ---------- thumbnails: the ones in view first ----------
  const queue = [];
  let running = 0;
  const next = () => {
    while (running < 3 && queue.length && !closed) {
      const name = queue.shift();
      if (small.has(name) || !meta.frames.includes(name)) continue;
      running++;
      p.load(path(name)).then((b) => thumbnail(b, 360)).then((b) => { if (!closed) { small.set(name, pictures.of(b)); paint(name); } }).catch(() => {}).finally(() => { running--; next(); });
    }
  };
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); queue.push(e.target.dataset.name); } next(); }, { rootMargin: '300px' });
  const paint = (name) => {
    const i = meta.frames.indexOf(name), u = small.get(name);
    if (cells[i] && u) cells[i].querySelector('img').src = u;
    if (i === at && u && big.dataset.name !== name) big.src = u;
  };

  const big = h('img', { alt: '' }), what = h('div', { cls: 'what' }), pair = h('div', { cls: 'pair' }), look = h('div', { cls: 'look' }, pair, what), grid = h('ul', { cls: 'grid' });
  const el = h('div', { cls: 'contact' }, look, grid);
  let large = null;
  /** the photo itself instead of its thumbnail, as soon as the user rests on it */
  let resting = 0;
  const enlarge = () => {
    clearTimeout(resting);
    const name = meta.frames[at];
    delete big.dataset.name;
    if (!name) return;
    if (small.has(name)) big.src = small.get(name); else { queue.unshift(name); next(); }
    resting = setTimeout(async () => {
      const b = await p.load(path(name)).catch(() => null);
      if (!b || closed || meta.frames[at] !== name) return;
      const old = large;
      large = URL.createObjectURL(b);
      big.dataset.name = name;
      big.src = large;
      if (old) setTimeout(() => URL.revokeObjectURL(old), 500);
    }, 250);
  };

  const lit = () => P.lightsAreCurrent(meta), ledOf = (i) => (meta.lightsFrom ? meta.leds?.[meta.frames[i]] : undefined);
  const label = (i) => (ledOf(i) === undefined ? `${i + 1}` : `LED ${ledOf(i) + 1}`);
  const picked = () => (chosen ? [...chosen].sort((a, b) => a - b) : meta.frames.length ? [at] : []);

  // ---------- what is selected ----------
  function describe() {
    const list = picked(), out = new Set(meta.excluded), allOut = list.length > 0 && list.every((i) => out.has(i));
    let title, more;
    if (chosen) { title = list.length ? `${many(list.length)} selected` : 'Tap the photos to select'; more = `of ${meta.frames.length}`; } else if (!meta.frames.length) { title = 'No photos'; more = 'Add photos to go on with this scan.'; } else {
      title = `Photo ${at + 1} of ${meta.frames.length}`;
      more = [ledOf(at) !== undefined && label(at), out.has(at) ? 'left out of the RTI' : lit() && !meta.highlights[at].valid ? 'no light direction' : null, meta.frames[at]].filter(Boolean).join(', ');
    }
    what.replaceChildren(h('div', null, h('strong', null, title), h('small', null, more)), h('div', { cls: 'row' },
      lit() && button(allOut ? 'Use' : 'Leave out', { icon: allOut ? 'check' : 'eyeOff', disabled: !list.length, title: allOut ? 'Use in the RTI' : 'Keep the photo, but don’t use it in the RTI', onclick: () => leaveOut(list, !allOut) }),
      button('Delete', { icon: 'trash', disabled: !list.length, onclick: () => remove(list) })));
  }

  function mark(focus = false) {
    const out = new Set(meta.excluded);
    cells.forEach((b, i) => {
      const on = chosen ? chosen.has(i) : i === at, bad = lit() && !meta.highlights[i].valid;
      b.classList.toggle('out', out.has(i));
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `Photo ${i + 1}${ledOf(i) === undefined ? '' : `, ${label(i)}`}${out.has(i) ? ', left out' : bad ? ', no light direction' : ''}`);
      b.lastChild.replaceChildren(label(i), bad && !out.has(i) ? icon('warn') : '');
      b.parentNode.querySelectorAll('.add-here').forEach((x) => x.remove());
      if (on && !chosen) b.after(plus(i, 'before', `Add photos before photo ${i + 1}`), plus(i + 1, 'after', `Add photos after photo ${i + 1}`));
    });
    plan?.light(chosen ? null : at, out);
    if (focus) cells[at]?.focus({ preventScroll: true });
    describe();
  }
  const plus = (place, side, title) => h('button', { type: 'button', cls: `add-here ${side}`, title, 'aria-label': title, onclick: () => add(place) }, icon('plus'));

  function select(i, e) {
    const from = at;
    at = i;
    if (e && !chosen && (e.shiftKey || e.ctrlKey || e.metaKey)) choose([from]);
    if (chosen && e?.shiftKey) for (let k = Math.min(from, i); k <= Math.max(from, i); k++) chosen.add(k);
    else if (chosen && e && !chosen.delete(i)) chosen.add(i);
    mark();
    enlarge();
  }

  // ---------- the sheet ----------
  function render(focus) {
    at = Math.max(0, Math.min(at, meta.frames.length - 1));
    const rows = [], taken = new Set(meta.frames.map((_, i) => ledOf(i)));
    seen.disconnect();
    const gap = (place) => { // LEDs without a photo: an open place to fill
      if (!meta.lightsFrom || !lit() || (place && ledOf(place - 1) === undefined)) return;
      const free = S.freeLeds(meta, place, lp?.directions.length);
      const tile = (led, text) => rows.push(h('li', null, h('button', { type: 'button', cls: 'open-place', 'aria-label': `Add the photo of ${text}`, onclick: () => add(place, led) }, h('i', null, icon('plus')), h('span', null, text))));
      if (free.length > 4) tile(free[0], `LED ${free[0] + 1} to ${free.at(-1) + 1}`); else free.forEach((n) => tile(n, `LED ${n + 1}`));
    };
    cells = meta.frames.map((name, i) => {
      gap(i);
      const b = h('button', { type: 'button', cls: 'photo', 'data-name': name, onclick: (e) => select(i, e) }, h('i', null, h('img', { alt: '', src: small.get(name), draggable: 'false' })), h('span'));
      rows.push(h('li', null, b));
      if (!small.has(name)) seen.observe(b);
      return b;
    });
    gap(meta.frames.length);
    rows.push(h('li', null, h('button', { type: 'button', cls: 'open-place', onclick: () => add(meta.frames.length) }, h('i', null, icon('plus')), h('span', null, 'Add photos'))));
    grid.replaceChildren(...rows);
    const free = lp && meta.lightsFrom ? lp.directions.filter((_, n) => !taken.has(n)) : [];
    plan = lit() ? lightPlot(meta.highlights.map((x) => (x.valid ? x.dir : null)), { free, size: 200, label: (i) => (ledOf(i) ?? i) + 1, onpick: (i) => { if (chosen) return; select(i); cells[i].scrollIntoView({ block: 'nearest' }); } }) : null;
    pair.classList.toggle('alone', !plan);
    pair.hidden = !meta.frames.length;
    pair.replaceChildren(...[h('div', { cls: 'photo-box', style: { aspectRatio: `${meta.frameWidth || 4} / ${meta.frameHeight || 3}` } }, big), plan].filter(Boolean));
    several.disabled = !meta.frames.length;
    mark(focus);
    enlarge();
  }

  grid.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step && !chosen && meta.frames[at + step]) { e.preventDefault(); select(at + step); cells[at].focus(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && picked().length) { e.preventDefault(); remove(picked()); }
  });

  const several = button('Select', { onclick: () => { choose(chosen ? null : []); mark(); } });
  /** null = one photo at a time */
  function choose(places) {
    chosen = places && new Set(places);
    several.setAttribute('aria-pressed', String(!!chosen));
    several.lastChild.textContent = chosen ? 'Done' : 'Select';
  }

  // ---------- changes, each with a way back ----------
  /** Puts the scan back as it was: its settings, the files that were taken out, without the files that were added */
  const back = (was, files, gone) => () => attempt(async () => {
    for (const k of Object.keys(meta)) delete meta[k];
    Object.assign(meta, structuredClone(was.meta));
    await p.putAll(files, { gone });
    at = was.at;
    if (!closed) render();
  });

  /** Saves a change of the meta, or takes it back when saving fails */
  async function keep(was, files = new Map(), gone = []) {
    try { await p.putAll(files, { gone }); } catch (e) { for (const k of Object.keys(meta)) delete meta[k]; Object.assign(meta, was.meta); throw e; }
  }
  const now = () => ({ meta: structuredClone(meta), at });

  const leaveOut = (list, out) => attempt(async () => {
    const was = now(), all = new Set(meta.excluded);
    S.rememberRTI(meta);
    for (const i of list) if (out) all.add(i); else all.delete(i);
    meta.excluded = [...all].sort((a, b) => a - b);
    await keep(was);
    mark();
  });

  const remove = (list) => attempt(async () => {
    const was = now(), files = new Map();
    for (const i of list) { const b = await p.frame(i); if (b) files.set(path(meta.frames[i]), b); }
    S.removePhotos(meta, list);
    await keep(was, new Map(), [...files.keys()]);
    choose(null);
    at = list[0];
    render(true);
    said = toast(`${many(list.length)} deleted.`, 'Undo', back(was, files, []));
  });

  /** Adds photos before the one at `place`; led = the open place the user tapped */
  const add = (place, led) => attempt(async () => {
    const list = (await pick({ accept: 'image/*', multiple: true })).sort((a, b) => natural.compare(a.name, b.name));
    if (!list.length) return;
    const was = now(), first = !meta.frames.length;
    const b = busy(`Reading ${many(list.length)}…`);
    let added, note = '';
    try {
      const size = first ? await imageSize(list[0], list[0].name) : [meta.frameWidth, meta.frameHeight];
      for (const [k, f] of list.entries()) {
        b.set(k / list.length);
        const [w, hh] = await imageSize(f, f.name);
        if (Math.abs((w / hh) / (size[0] / size[1]) - 1) > 0.005) throw new Error(`${f.name} is ${w} × ${hh} and the photos of this scan are ${size[0]} × ${size[1]}. A photo only fits when the camera, its zoom and its position were the same.`);
      }
      const names = S.frameNames(list.map((f) => f.name), meta.frames);
      added = names.map((name) => ({ name }));
      if (first) startAgain(size);
      else if (lit() && meta.lightsFrom) {
        const free = S.freeLeds(meta, place, lp?.directions.length), from = led ?? free[0];
        let start = led !== undefined ? (list.length <= free.length - free.indexOf(led) ? led : null) : free.length === list.length ? from : null;
        if (start === null) { b.close(); start = await askLed(list.length, from ?? ledOf(Math.max(0, place - 1)) ?? 0); if (start === undefined) return; }
        if (start !== null) added.forEach((x, k) => { const d = lp?.directions[start + k]; if (lp && !d) return; x.led = start + k; if (d) x.highlight = { x: 0, y: 0, valid: true, dir: d }; });
        if (!lp) note = 'Choose the light file again to give them a direction.';
      } else if (lit()) {
        b.set(0, 'Finding highlights…');
        const found = await runJob('detect', { frames: list.map((f, k) => ({ name: names[k], blob: f })), sphere: meta.sphere, frameWidth: meta.frameWidth, frameHeight: meta.frameHeight }, (f) => b.set(f));
        found.forEach((x, k) => { added[k].highlight = x; });
        const without = found.filter((x) => !x.valid).length;
        if (without) note = `No highlight found on the sphere in ${without === 1 ? 'one of them' : `${without} of them`}.`;
      }
      S.insertPhotos(meta, place, added);
      await keep(was, new Map(list.map((f, k) => [path(names[k]), f])));
    } finally { b.close(); }
    choose(null);
    at = place;
    render(true);
    cells[at].scrollIntoView({ block: 'nearest' });
    said = toast(`${many(list.length)} added. ${note}`.trim(), 'Undo', back(was, new Map(), added.map((x) => path(x.name))));
  });

  /** All photos are gone, so the next ones may come from another camera position */
  function startAgain([w, hh]) {
    if (w !== meta.frameWidth || hh !== meta.frameHeight) { delete meta.sphere; delete meta.pallet; }
    delete meta.lightsFrom;
    delete meta.highlights;
    Object.assign(meta, { frameWidth: w, frameHeight: hh });
  }

  /** LED (from 0) of the first new photo; null = none of them gets a direction, undefined = cancelled */
  const askLed = (n, start) => dialog(n === 1 ? 'Which LED lit this photo?' : 'Which LED lit the first photo?', (close) => {
    const total = lp?.directions.length ?? 128;
    let v = Math.min(start, total - 1);
    const rest = h('p', { cls: 'hint' }), input = h('input', { type: 'number', min: 1, max: total, step: 1, inputmode: 'numeric', value: v + 1, oninput: () => { const x = Math.round(+input.value) - 1; if (x >= 0 && x < total) { v = x; show(); } } });
    const map = lp && lightPlot(lp.directions, { size: 220, onpick: (i) => { v = i; input.value = i + 1; show(); } });
    const taken = new Set(meta.frames.map((_, i) => ledOf(i)));
    const show = () => {
      map?.light(v, new Set());
      rest.textContent = n > 1 ? `The next ones follow: LED ${v + 2}${n > 2 ? ` to ${v + n}` : ''}.` : taken.has(v) ? 'This LED has a photo already. Leave out or delete the one you don’t want.' : 'Point at the LED on the plan, or type its number.';
    };
    show();
    return h('form', { onsubmit: (e) => { e.preventDefault(); close(v); } }, map, h('label', { cls: 'field' }, h('span', null, 'LED number'), input), rest,
      n > 1 && lp && v + n > total && warning('Photos past the last LED get no direction.'),
      h('div', { cls: 'row end' }, button('Add without direction', { onclick: () => close(null) }), h('button', { cls: 'btn main' }, n === 1 ? 'Add photo' : 'Add photos')));
  });

  render();
  return { title: 'Photos', over: meta.name, sub: 'Look at each photo with its light, leave photos out, delete them or add new ones.', back: `p/${id}`, el, actions: [several], close: () => { closed = true; said(); // undo belongs to this screen
    clearTimeout(resting); seen.disconnect(); pictures.free(); if (large) URL.revokeObjectURL(large); } };
}
