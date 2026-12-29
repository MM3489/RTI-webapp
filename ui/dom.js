// Small building blocks of the screens: elements, icons, fields, dialogs.

export function h(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(e.style, v);
    else if (k === 'value' || k === 'checked' || k === 'srcObject' || k === 'muted') e[k] = v; // muted: Safari only plays silent video by itself
    else e.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  e.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

export function svg(tag, props = {}, ...children) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

const ICONS = {
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7', plus: 'M12 5v14M5 12h14',
  help: 'M9.2 9a2.9 2.9 0 1 1 4.3 2.6c-1 .6-1.5 1.1-1.5 2.2M12 17.2v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  camera: 'M4 8h3l1.6-2.5h6.8L17 8h3v11H4zM12 10a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z',
  import: 'M12 4v10M8 10.5l4 4 4-4M5 15v4.5h14V15', share: 'M12 15V4M8 7.5l4-4 4 4M7 11H5v9h14v-9h-2',
  photos: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9a.5.5 0 1 0 0-.1', trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6',
  sphere: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.6 9.2a4 4 0 0 1 2.6-2', ruler: 'M3 15.5L15.5 3 21 8.5 8.5 21zM7 11.5l2 2M10 8.5l2.6 2.6M13 5.5l2 2',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  dress: 'M9 3v3.5L7 9l2.5 3L6 21h12l-3.5-9L17 9l-2-2.500V3M9 5.500c1.500 2 4.500 2 6 0', board: 'M4 5h16v11H4zM8 20l1.500-4M16 20l-1.500-4', free: 'M3 5h18M5 5c0 6 1 11 0 15 4-2 10 1 14-1-1-4 0-9 0-14',
  move: 'M8.500 12V6a1.500 1.500 0 0 1 3 0v4.500V4.700a1.500 1.500 0 0 1 3 0V11 6.500a1.500 1.500 0 0 1 3 0V15c0 3.500-2 6-5.500 6-3 0-4-1.500-6.500-6 1-1.500 2-1 3 .5', pin: 'M12 13.500V21M8 4h8l-1.500 5 3 4.500h-11l3-4.500z', smooth: 'M3 9c4-4 6 4 9 0s5 0 9 0M3 15h18',
  scissors: 'M6 5.500a2.200 2.200 0 1 0 .1 0zM6 14.100a2.200 2.200 0 1 0 .1 0zM8 8.700L20 17M8 15.300L20 7', sliders: 'M4 7h9M17 7h3M15 4.800v4.400M4 17h3M11 17h9M9 14.800v4.400',
  ar: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 7l4.500 2.500v5L12 17l-4.500-2.500v-5zM7.500 9.500L12 12l4.500-2.500M12 12v5', reset: 'M5 12a7 7 0 1 0 2.200-5M5 4v4h4',
  play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  eyeOff: 'M4 20L20 4M9.800 18.100c.700.300 1.400.400 2.200.400 6 0 9.500-6.500 9.500-6.500a16 16 0 0 0-3.200-4M14.500 6a9 9 0 0 0-2.500-.500C6 5.500 2.500 12 2.500 12a16 16 0 0 0 3.400 4.200',
  tilt: 'M9 4h6v16H9zM4 8v8M20 8v8', target: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 2v5M12 17v5M2 12h5M17 12h5', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', unlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.800-1.200',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200', warn: 'M12 4l9 16H3zM12 10v4.500M12 17.300v.1',
  panel: 'M4 5h16v14H4zM4 13.500h16', wand: 'M5 19L16 8M14 4v3M19 9h-3M18.500 4.500l-1.600 1.600', palette: 'M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 1.800-1 1.300-2-.8-1.500.2-2.500 1.700-2.500h2c2 0 3.500-1.500 3.500-4 0-4.700-3.800-8.500-8.500-8.500zM8 11v.1M12 7.500v.1M16 10v.1', dome: 'M4 17a8 8 0 0 1 16 0zM12 9v2.500M8 12.500l1.200 1.200M16 12.500l-1.200 1.200', file: 'M7 3h7l4 4v14H7zM14 3v4h4', edit: 'M4 20l1-4L16 5l3 3L8 19z',
};
export const icon = (name) => svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));

export function button(label, { icon: i, kind = '', onclick, disabled, title } = {}) {
  return h('button', { type: 'button', cls: `btn ${kind} ${label ? '' : 'only'}`, onclick, disabled, title, 'aria-label': label ? undefined : title }, i && icon(i), label && h('span', null, label));
}

export function link(label, { icon: i, href, note, kind = '' }) {
  return h('a', { cls: `btn ${kind}`, href }, i && icon(i), h('span', null, label, note && h('small', null, note)));
}

/** options: [[value, label], …] or { value: label } */
const pairs = (o) => (Array.isArray(o) ? o : Object.entries(o));

export function select(label, options, value, onchange, { disabled, hideLabel, icon: i } = {}) {
  const s = h('select', { disabled, 'aria-label': hideLabel ? label : undefined, onchange: () => onchange(pairs(options)[s.selectedIndex][0]) },
    pairs(options).map(([v, t]) => h('option', { value: String(v ?? '') }, t)));
  s.selectedIndex = Math.max(0, pairs(options).findIndex(([v]) => v === value));
  return h('label', { cls: hideLabel ? 'chip' : 'field' }, i && icon(i), !hideLabel && h('span', null, label), s);
}

let groups = 0;
/** A row of choices; content may be an icon with its name as title */
export function segmented(label, options, value, onchange) {
  const name = `g${++groups}`;
  return h('div', { cls: 'seg', role: 'radiogroup', 'aria-label': label }, pairs(options).map(([v, t]) => {
    const isIcon = typeof t === 'object';
    return h('label', { title: isIcon ? t.title : undefined }, h('input', { type: 'radio', name, checked: v === value, onchange: () => onchange(v), 'aria-label': isIcon ? t.title : undefined }), h('span', null, isIcon ? icon(t.icon) : t, isIcon && t.text));
  }));
}

export function slider(label, { min, max, step = 'any', value, oninput, onchange, format, hideLabel, disabled }) {
  const out = format && h('output', null, format(value));
  const i = h('input', { type: 'range', min, max, step, disabled, 'aria-label': hideLabel ? label : undefined, oninput: () => { if (out) out.textContent = format(+i.value); oninput?.(+i.value); }, onchange: () => onchange?.(+i.value) });
  i.value = value;
  return h('label', { cls: hideLabel ? 'range' : 'field range' }, !hideLabel && h('span', null, label, out), i, hideLabel && out);
}

export const toggle = (label, checked, onchange, { disabled } = {}) => {
  const i = h('input', { type: 'checkbox', role: 'switch', checked, disabled, onchange: () => onchange(i.checked) });
  return h('label', { cls: 'toggle' }, h('span', null, label), i);
};

export const hint = (...t) => h('p', { cls: 'hint' }, ...t);
export const warning = (...t) => h('p', { cls: 'hint warn' }, icon('warn'), h('span', null, ...t));
export const section = (title, ...children) => h('section', null, title && h('h2', null, title), ...children);

export function progress(text = '') {
  const bar = h('progress', { max: 1, value: 0 }), t = h('span', null, text);
  const el = h('div', { cls: 'progress', role: 'status' }, t, bar);
  return { el, set(f, msg) { bar.value = f; if (msg) t.textContent = msg; } };
}

// ---------- dialogs ----------
let host = null;
/** Dialogs open inside this element (in AR only the overlay is visible); null = the page */
export const dialogsIn = (el) => { host = el; };

/** Opens a dialog; resolves with the value given to close(), or undefined when it is dismissed. */
export function dialog(title, build, { cls = '', dismiss = true } = {}) {
  return new Promise((resolve) => {
    let result;
    const d = h('dialog', { cls, 'aria-label': title, onclose: () => { d.remove(); resolve(result); }, oncancel: (e) => { if (!dismiss) e.preventDefault(); } });
    const close = (v) => { result = v; d.close(); };
    d.append(h('header', null, h('h2', null, title), dismiss && button('', { icon: 'close', title: 'Close', onclick: () => close() })), h('div', { cls: 'body' }, build(close)));
    d.addEventListener('pointerdown', (e) => { if (dismiss && e.target === d) close(); });
    (host ?? document.body).append(d);
    d.showModal();
  });
}

export const alertBox = (title, text) => dialog(title, (close) => [h('p', null, text), h('div', { cls: 'row end' }, button('OK', { kind: 'main', onclick: () => close() }))]);
export const confirmBox = (title, text, action, kind = 'main') => dialog(title, (close) => [h('p', null, text), h('div', { cls: 'row end' }, button('Cancel', { onclick: () => close(false) }), button(action, { kind, onclick: () => close(true) }))]);
export const promptBox = (title, value, action = 'Save') => dialog(title, (close) => {
  const i = h('input', { type: 'text', value, 'aria-label': title });
  return h('form', { onsubmit: (e) => { e.preventDefault(); close(i.value.trim() || undefined); } }, i, h('div', { cls: 'row end' }, button('Cancel', { onclick: () => close() }), h('button', { cls: 'btn main' }, action)));
});

/** A blocking progress card: { set(fraction, text), close(), signal } */
export function busy(text, { cancel = false } = {}) {
  const p = progress(text), abort = new AbortController();
  const el = h('div', { cls: 'busy' }, h('div', null, p.el, cancel && button('Cancel', { onclick: () => abort.abort() })));
  (host ?? document.body).append(el);
  return { set: p.set, close: () => el.remove(), signal: abort.signal };
}

/** Runs something that may fail; the user reads why. Returns undefined after a failure. */
export async function attempt(work) {
  try { return await work(); } catch (e) {
    if (e.name !== 'AbortError') { console.error(e); alertBox('Something went wrong', e.message || String(e)); }
    return undefined;
  }
}

const size = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(b > 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1000))} kB`);

/** Hands a finished file to the user: a tap to save it, or to share it where the browser can. */
export function offer(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  const url = URL.createObjectURL(blob);
  let can = false;
  try { can = !!navigator.canShare?.({ files: [file] }); } catch { /* no sharing here */ }
  return dialog('Ready', (close) => [
    h('p', null, h('strong', null, name), h('br'), size(blob.size)),
    h('div', { cls: 'row end' },
      can && button('Share', { icon: 'share', onclick: async () => { try { await navigator.share({ files: [file] }); close(); } catch (e) { if (e.name !== 'AbortError') alertBox('Sharing failed', 'Save the file instead.'); } } }),
      h('a', { cls: 'btn main', href: url, download: name, onclick: () => setTimeout(close, 300) }, icon('import'), h('span', null, 'Save file'))),
  ]).finally(() => setTimeout(() => URL.revokeObjectURL(url), 60000));
}

/** Lets the user pick files. Resolves with a (possibly empty) array. */
export function pick({ accept, multiple = false, folder = false } = {}) {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept, multiple, webkitdirectory: folder });
    i.onchange = () => resolve([...i.files]);
    i.oncancel = () => resolve([]);
    i.click();
  });
}

const TICKS = Array.from({ length: 72 }, (_, i) => { const a = (i * Math.PI) / 36, r = i % 9 ? (i % 3 ? 45.2 : 46.2) : 48; return `M${(50 + 44 * Math.cos(a)).toFixed(2)} ${(50 + 44 * Math.sin(a)).toFixed(2)}L${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; }).join('');

/**
 * The dome seen from above (x right, y up): one dot per light, rings at 30° and 60° above the cloth, ticks
 * every 5° when there is room. `free`: directions of lights without a photo. `onpick(i)`: the user points at light i, with `hover` also without pressing.
 */
export function lightPlot(dirs, { highlight, grey = new Set(), free = [], size: s = 92, dot = s < 110 ? 2.2 : 1.7, onpick, hover = false } = {}) {
  const r = 44, at = (d) => ({ cx: (50 + d[0] * r).toFixed(2), cy: (50 - d[1] * r).toFixed(2) });
  const dots = dirs.map((d, i) => d && svg('circle', { ...at(d), r: dot }));
  const el = svg('svg', { viewBox: '0 0 100 100', width: s, height: s, class: 'plot', role: 'img', 'aria-label': `${dirs.filter(Boolean).length} light positions seen from above` },
    svg('path', { d: 'M6 50H94M50 6V94', class: 'axis' }), ...[Math.cos(Math.PI / 6), Math.cos(Math.PI / 3)].map((f) => svg('circle', { cx: 50, cy: 50, r: r * f, class: 'ring' })),
    svg('path', { d: s < 110 ? 'M94 50h3M50 6v-3M6 50h-3M50 94v3' : TICKS, class: 'tick' }), svg('circle', { cx: 50, cy: 50, r, class: 'rim' }), ...free.map((d) => svg('circle', { ...at(d), r: dot * 1.2, class: 'dot free' })), ...dots.filter(Boolean));
  el.light = (on, off = grey) => dots.forEach((e, i) => { if (!e) return; const now = i === on; e.setAttribute('class', `dot${now ? ' on' : off.has(i) ? ' off' : ''}`); e.setAttribute('r', now ? dot * 2 : dot); if (now) el.append(e); });
  el.light(highlight);
  if (onpick) {
    let last = null;
    const point = (e) => {
      const b = el.getBoundingClientRect(), x = (((e.clientX - b.left) / b.width) * 100 - 50) / r, y = -(((e.clientY - b.top) / b.height) * 100 - 50) / r;
      let best = null, near = Infinity;
      dirs.forEach((d, i) => { if (d) { const q = (d[0] - x) ** 2 + (d[1] - y) ** 2; if (q < near) { near = q; best = i; } } });
      if (best !== null && best !== last) { last = best; onpick(best); }
    };
    el.addEventListener('pointerdown', (e) => { last = null; el.setPointerCapture(e.pointerId); point(e); });
    el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId) || (hover && e.pointerType === 'mouse')) point(e); });
  }
  return el;
}

let shownToast = null;
/** Says what was just done, with a way back. Goes away by itself; returns a function that closes it. */
export function toast(text, action, onaction, seconds = 10) {
  shownToast?.();
  const close = () => { clearTimeout(timer); el.remove(); if (shownToast === close) shownToast = null; };
  const el = h('div', { cls: 'toast', role: 'status' }, h('span', null, text), action && h('button', { type: 'button', onclick: () => { close(); onaction(); } }, action));
  const timer = setTimeout(close, seconds * 1000);
  document.body.append(el);
  shownToast = close;
  return close;
}

/** Object URLs that are freed together */
export function urls() {
  const all = new Set();
  return { of(blob) { const u = URL.createObjectURL(blob); all.add(u); return u; }, free() { all.forEach((u) => URL.revokeObjectURL(u)); all.clear(); } };
}

export const phone = () => matchMedia('(pointer: coarse)').matches;
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
