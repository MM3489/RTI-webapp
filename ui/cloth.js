import { h, icon, button, segmented, select, slider, toggle, hint, dialog, dialogsIn, alertBox, attempt, busy, offer, phone, isApple } from './dom.js';
import { lightDome } from './lightdome.js';
import { cutoutEditor } from './cutout.js';
import { getProject, listProjects } from '../lib/store.js';
import { clothSampleSize, defaultRepeatRect, safeName } from '../lib/project.js';
import * as S from '../lib/cloth/settings.js';
import { ClothView } from '../lib/cloth/view.js';
import { MODES } from '../lib/viewer.js';
import { Tilt } from '../lib/tilt.js';
import { pixels, imageSize } from '../lib/images.js';
import { runJob } from '../lib/jobs.js';

const RAD = Math.PI / 180;
const TOOLS = [['move', { icon: 'move', title: 'Move the cloth' }], ['pin', { icon: 'pin', title: 'Pin the cloth' }], ['smooth', { icon: 'smooth', title: 'Smooth the cloth' }]];

/** First settings of a scan: a small sample is repeated into a length of fabric. */
export function firstSettings(meta) {
  const s = S.defaultCloth();
  if (meta.source === 'demo-textile') Object.assign(s, { material: 'silk', support: 'dressForm', tiling: 'repeating', repeatRect: [0.3, 0.3, 0.4875, 0.6667], lightAzimuth: S.defaultAzimuth('dressForm') });
  else if (clothSampleSize(meta).size[0] < 0.5) Object.assign(s, { tiling: 'repeating', repeatRect: defaultRepeatRect(meta) });
  return s;
}

export async function maskOf(p) {
  const b = await p.load('rti/mask.png');
  if (!b) return null;
  const [w, h_] = await imageSize(b), { data } = await pixels(b, w, h_), px = new Uint8Array(w * h_);
  for (let i = 0; i < px.length; i++) px[i] = data[i * 4];
  return { px, w, h: h_ };
}

export async function cloth(_, id) {
  const p = await getProject(id), { meta } = p, tilt = new Tilt();
  const s = { ...S.defaultCloth(), ...(meta.cloth ?? firstSettings(meta)) };
  if (!phone()) s.tiltMode = 'off';
  const others = (await listProjects()).filter((o) => o.id !== id && o.meta.rti), canAR = await ClothView.arAvailable();
  const quickLook = isApple() && h('a').relList?.supports?.('ar');
  let v = null, closed = false, opening = 0, tool = 'move', mode = 0, gain = 1, mask = await maskOf(p), editor = null;
  const canvas = () => h('canvas', { 'aria-label': 'The textile in 3D. Drag the cloth, or drag beside it to turn.' });
  const wrap = h('div', { cls: 'canvas' }), panel = h('div', { cls: 'panel' }), arHint = h('p', { cls: 'ar-hint', hidden: true });
  const el = h('div', { cls: 'stage cloth' }, wrap, panel, arHint);
  const stats = h('span', { cls: 'stats' }), lampOf = () => { const r = Math.cos(s.lightElevation * RAD); lamp.show(r * Math.cos(s.lightAzimuth * RAD), r * Math.sin(s.lightAzimuth * RAD), s.lightMode === 'orbit'); };
  const lamp = lightDome('Lamp, seen from above', (x, y) => {
    const r = Math.min(1, Math.hypot(x, y));
    if (s.lightMode !== 'orbit' || r > 0.05) s.lightAzimuth = Math.atan2(y, x) / RAD;
    s.lightElevation = Math.max(4, Math.acos(r) / RAD);
    apply();
  });

  const sample = () => clothSampleSize(meta, s.sampleWidthOverride);
  const apply = () => { v?.apply(s); lampOf(); };
  const frame = () => { // keeps the cloth in the part of the screen that the controls leave free
    if (!v) return;
    const beside = matchMedia('(min-width: 900px)').matches;
    v.setInsets(0.05, beside || panel.hidden ? 0.05 : Math.min(0.62, (panel.offsetHeight + 12) / Math.max(1, wrap.clientHeight)));
  };
  const watch = new ResizeObserver(frame);
  watch.observe(wrap); watch.observe(panel);

  /** Opens the 3D view, again when the real size or the reverse side changes */
  async function start() {
    const mine = ++opening, c = canvas(), note = h('p', { cls: 'loading' }, 'Loading…');
    v?.close();
    v = null;
    wrap.replaceChildren(c, note);
    const back = s.verso && others.find((o) => o.id === s.verso || o.meta.name === s.verso);
    try {
      const n = await ClothView.open(c, { load: (f) => p.load(`rti/${f}`), loadVerso: back ? (f) => back.load(`rti/${f}`) : null, mask, settings: s, sampleSize: sample().size, tilt,
        on: { stats: (t) => { stats.textContent = t; }, hint: (t) => { arHint.hidden = !t; if (t && arHint.textContent !== t) arHint.textContent = t; }, error: (t) => { note.textContent = t; wrap.append(note); } } });
      if (closed || mine !== opening) { n.close(); return; }
      v = n;
      Object.assign(v, { tool, mode, gain });
      note.remove();
      el.view = v;
      frame();
    } catch (e) { if (mine === opening) note.textContent = e.message; }
  }

  const tip = () => {
    if (v?.ar) return s.lightMode === 'headlamp' ? 'Headlamp: the light comes from your phone. Walk around the textile to relight it.' : 'Drag the cloth to move it · hold to pin · drag beside it to turn it.';
    if (s.support === 'board') return 'Drag to turn the board · pinch or scroll to zoom · drag the light dome to move the lamp.';
    return { move: 'Drag the cloth to move it · hold to pin · tap a pin to remove it · drag beside it to turn around.', pin: 'Tap the cloth to pin it · drag a point and let go on the form to pin it there · tap a pin to remove it.', smooth: 'Stroke over the cloth to smooth it onto the form, like pressing it flat by hand.' }[tool];
  };

  async function setTilt(m) {
    if (m === 'off') tilt.stop(); else await tilt.start();
    s.tiltMode = m;
  }

  function render() {
    lampOf();
    panel.replaceChildren(...[
      segmented('Support', Object.entries(S.SUPPORTS).map(([k, t]) => [k, { icon: { board: 'board', dressForm: 'dress', free: 'free' }[k], title: t, text: t }]), s.support, (x) => {
        if (S.defaultAzimuth(s.support) !== S.defaultAzimuth(x)) s.lightAzimuth = S.defaultAzimuth(x);
        s.support = x; apply(); render();
      }),
      h('div', { cls: 'row' }, select('Fabric', Object.entries(S.MATERIALS).map(([k, m]) => [k, m.title]), s.material, (x) => { s.material = x; apply(); }, { hideLabel: true }),
        s.support === 'dressForm' && select('Form', S.FORMS, s.form, (x) => { s.form = x; apply(); }, { hideLabel: true, icon: 'dress' }),
        s.support !== 'board' && segmented('Tool', TOOLS, tool, (x) => { tool = x; if (v) v.tool = x; render(); })),
      h('div', { cls: 'viewer-controls' }, lamp.el, h('div', null,
        segmented('Light', S.LIGHT_MODES, s.lightMode, (x) => { s.lightMode = x; apply(); }),
        h('div', { cls: 'row' },
          Tilt.available && !v?.ar && select('Tilt', Object.entries(S.TILT_MODES).map(([k, t]) => [k, k === 'off' ? 'Tilt off' : `Tilt: ${t}`]), s.tiltMode, (x) => attempt(async () => { try { await setTilt(x); } catch (e) { s.tiltMode = 'off'; throw e; } finally { apply(); render(); } }), { hideLabel: true, icon: 'tilt' }),
          tilt.listener && button('', { icon: 'target', title: 'Re-center the tilt', onclick: () => { tilt.recenter(); if (v) v.walk = null; } }),
          select('View', MODES.map((m, i) => [i, m]), mode, (x) => { mode = x; if (v) v.mode = x; }, { hideLabel: true, icon: 'eye' })))),
      h('div', { cls: 'row' }, s.support !== 'board' && button('', { icon: 'reset', title: 'Reset the cloth', onclick: () => { s.pins = []; s.pinsKey = ''; v?.resetCloth(); } }),
        s.support !== 'board' && pauseButton(), h('div', { cls: 'gain range' }, icon('sun'), slider('Brightness', { min: 0.5, max: 2.5, step: 0.05, value: gain, hideLabel: true, oninput: (x) => { gain = x; if (v) v.gain = x; } })), v?.ar && button('Leave AR', { icon: 'close', onclick: () => v.stopAR() })),
      stats,
      hint(tip()),
    ].filter(Boolean));
    frame();
  }
  const pauseButton = () => { const b = button('', { icon: v?.paused ? 'play' : 'pause', title: v?.paused ? 'Let the cloth move' : 'Freeze the cloth', onclick: () => { if (v) v.paused = !v.paused; b.replaceWith(pauseButton()); } }); return b; };

  // ---------- settings ----------
  function openSettings() {
    v?.suspend();
    const list = h('div'), size = sample(), before = `${s.verso ?? ''}|${size.size}`;
    const show = () => {
      const { size: z, note } = sample(), width = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Width in cm', 'aria-label': 'Width in cm' });
      list.replaceChildren(
        h('section', null, h('h3', null, 'Fabric'),
          slider('Grain angle', { min: 0, max: 90, step: 1, value: s.grainAngle, format: (x) => `${x}°${Math.abs(x - 45) < 1 ? ' · bias' : ''}`, oninput: (x) => { s.grainAngle = x; } }),
          hint('0° = warp vertical (straight grain). 45° = cut on the bias: the fabric stretches and clings more.'),
          select('Tiling', S.TILINGS, s.tiling, (x) => { s.tiling = x; show(); }),
          s.tiling !== 'off' && [slider('Panel width', { min: 0.2, max: 1.6, step: 0.05, value: s.panelWidth, format: (x) => `${Math.round(x * 100)} cm`, oninput: (x) => { s.panelWidth = x; } }),
            slider('Panel height', { min: 0.2, max: 1.6, step: 0.05, value: s.panelHeight, format: (x) => `${Math.round(x * 100)} cm`, oninput: (x) => { s.panelHeight = x; } }),
            hint('The textile repeats over the panel (on the dress form and free cloth; the board always shows the sample itself). Mark the pattern repeat with the scissors.')]),
        h('section', null, h('h3', null, 'Look'),
          toggle('Sheen (silk, metal threads)', S.sheenEnabled(s), (x) => { s.sheen = x; }),
          toggle('Show warp grainline', s.showGrainline, (x) => { s.showGrainline = x; }),
          toggle('Cloth-on-cloth collisions', s.selfCollision, (x) => { s.selfCollision = x; }),
          select('Reverse side', [[null, 'None (plain back)'], ...others.map((o) => [o.id, o.meta.name])], s.verso ?? null, (x) => { if (x) s.verso = x; else delete s.verso; }),
          hint('Sheen keeps highlights where they belong when a fold is seen at an angle. It’s an approximation: the RTI was captured from straight above.')),
        h('section', null, h('h3', null, 'Real scale'), h('p', null, `Sample size: ${(z[0] * 100).toFixed(1)} × ${(z[1] * 100).toFixed(1)} cm (${note})`),
          h('div', { cls: 'row' }, width, button('Set', { onclick: () => { const x = parseFloat(width.value.replace(',', '.')); if (x > 0) { s.sampleWidthOverride = x / 100; show(); } } }), s.sampleWidthOverride && button('Automatic', { onclick: () => { delete s.sampleWidthOverride; show(); } }))),
        hint('This is a visual study, not a prediction: the drape uses fabric presets, and views at an angle are approximated from a capture taken from above.'));
    };
    show();
    dialog('Cloth settings', () => list, { cls: 'side' }).then(() => {
      if (closed) return;
      if (`${s.verso ?? ''}|${sample().size}` !== before) start(); else { v?.start(); apply(); }
      render();
    });
  }

  // ---------- cutout ----------
  async function openCutout() {
    if (editor) return;
    await attempt(async () => {
      if (tilt.listener) { await setTilt('off'); apply(); }
      const image = await runJob('flat', await rtiFiles());
      if (closed) return;
      editor = cutoutEditor({ meta, image, mask, settings: s, apply,
        onmask: (m) => { mask = m; v?.setMask(m); },
        done: (blob) => { editor.el.remove(); editor = null; panel.hidden = false; render(); if (blob) attempt(() => p.put('rti/mask.png', blob)); } });
      panel.hidden = true;
      el.append(editor.el);
      watch.observe(editor.el);
      const beside = matchMedia('(min-width: 900px)').matches;
      v?.setInsets(0.05, beside ? 0.05 : Math.min(0.62, editor.el.offsetHeight / Math.max(1, wrap.clientHeight)));
    });
  }
  async function rtiFiles() {
    const info = JSON.parse(await (await p.load('rti/info.json')).text()), planes = [];
    for (let j = 0; j < info.nplanes / 3; j++) planes.push(await p.load(`rti/plane_${j}.${info.format}`));
    return { info, planes, normals: await p.load('rti/normals.png') };
  }

  // ---------- AR and sharing ----------
  async function model() {
    const b = busy('Preparing 3D model…'), was = v.paused;
    v.paused = true; // the drape stays as it is while it is written
    try { return await runJob('usdz', { rti: await rtiFiles(), shape: v.shape() }, (f) => b.set(f)); } finally { v.paused = was; b.close(); }
  }
  const name = `${safeName(meta.name)} cloth.usdz`;
  async function ar() {
    if (v?.ar) { v.stopAR(); return; }
    if (canAR) {
      el.classList.add('in-ar');
      dialogsIn(el);
      const left = () => { el.classList.remove('in-ar'); dialogsIn(null); if (!closed) render(); };
      try { if (tilt.listener) await setTilt('off'); await v.startAR(el, left); render(); } catch (e) { left(); throw new Error(`AR could not start: ${e.message}`); }
      return;
    }
    if (!quickLook) { alertBox('No AR on this device', 'Live AR works in Chrome on Android phones with Google Play Services for AR. On an iPhone or iPad, this button opens the draped cloth in AR Quick Look. You can also save the 3D model with the share button.'); return; }
    const url = URL.createObjectURL(new Blob([await model()], { type: 'model/vnd.usdz+zip' }));
    // Quick Look only opens from a tap on a link that holds a picture
    await dialog('The model is ready', (close) => [hint('In AR the textile keeps its shape and colours, but the light no longer follows the scan: AR Quick Look can’t relight an RTI.'),
      h('a', { rel: 'ar', href: url, cls: 'btn primary ar-link', onclick: () => setTimeout(close, 1500) }, h('img', { src: 'assets/icon-192.png', alt: 'Open in AR', width: 48, height: 48 }))]);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function save() {
    const pins = v?.currentPins();
    if (pins) Object.assign(s, pins);
    if (editor) editor.cancel();
    const now = await getProject(id); // other screens may have saved since
    if (now) { now.meta.cloth = structuredClone(s); await now.save(); }
  }

  render();
  start();
  if (s.tiltMode !== 'off') s.tiltMode = 'off'; // the sensor only starts from a tap
  const hidden = () => { if (document.hidden) v?.suspend(); else v?.start(); };
  document.addEventListener('visibilitychange', hidden);
  return { title: '3D cloth', back: `p/${id}`, full: true, el,
    close: () => { closed = true; document.removeEventListener('visibilitychange', hidden); watch.disconnect(); tilt.stop(); save().catch(console.error); v?.close(); dialogsIn(null); },
    actions: [button('', { icon: 'scissors', title: 'Outline and pattern repeat', onclick: openCutout }), button('', { icon: 'sliders', title: 'Cloth settings', onclick: () => !editor && openSettings() }),
      button('', { icon: 'panel', title: 'Show or hide the controls', onclick: () => { if (!editor) { panel.hidden = !panel.hidden; frame(); } } }),
      button('', { icon: 'ar', title: 'View in AR', onclick: () => v && attempt(ar) }),
      button('', { icon: 'share', title: 'Save the 3D model (USDZ)', onclick: () => v && attempt(async () => offer(await model(), name)) })] };
}
