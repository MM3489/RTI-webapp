import { h, icon, button, segmented, slider, hint, attempt, phone } from './dom.js';
import { lightDome } from './lightdome.js';
import { getProject } from '../lib/store.js';
import { RTIViewer, MODES } from '../lib/viewer.js';
import { Tilt } from '../lib/tilt.js';

/** The relightable image: drag to move the light, or tilt the phone. */
export async function view(_, id) {
  const p = await getProject(id), canvas = h('canvas', { 'aria-label': 'Relightable image. Drag to move the light.' }), tilt = new Tilt();
  let v = null, closed = false;
  const lamp = lightDome('Direction of the light', (x, y) => { if (tilt.up) tilt.recenter(); else { v?.setLight(x, y); show(); } });
  const show = () => lamp.show(v.light[0], v.light[1]);
  const tip = hint();
  const say = () => tip.replaceChildren(tilt.listener ? 'Tilt the phone to move the light. Tap the dome to re-center, pinch to zoom.' : phone() ? 'Drag to move the light. Pinch to zoom, two fingers to pan, double-tap to reset.' : 'Drag to move the light. Scroll to zoom, right button to pan, double-click to reset.');
  const tiltButton = button('Tilt', { icon: 'tilt', onclick: () => attempt(async () => {
    if (tilt.listener) { tilt.stop(); v.locked = false; } else {
      await tilt.start();
      v.locked = true;
      tilt.onchange = () => { const l = tilt.apply([0, 0, 1], 2, (85 * Math.PI) / 180); v?.setLight(l[0], l[1]); if (v) show(); };
    }
    tiltButton.classList.toggle('on', !!tilt.listener);
    say();
  }) });
  const gain = slider('Brightness', { min: 0.5, max: 3, step: 0.05, value: 1, hideLabel: true, oninput: (x) => { v.gain = x; v.draw(); } });
  const panel = h('div', { cls: 'panel' }, h('div', { cls: 'viewer-controls' }, h('div', { cls: 'lamp-column' }, lamp.el, Tilt.available && tiltButton),
    h('div', null, segmented('View', MODES.map((m, i) => [i, m]), 0, (m) => { v.mode = m; v.draw(); gain.querySelector('input').disabled = m > 1; }), h('div', { cls: 'gain' }, icon('sun'), gain))), tip);
  say();
  const note = h('p', { cls: 'loading' }, 'Loading…');
  const el = h('div', { cls: 'stage viewer' }, h('div', { cls: 'canvas' }, canvas, note), panel);
  RTIViewer.open(canvas, (n) => p.load(`rti/${n}`), () => show()).then((x) => { if (closed) { x.close(); return; } v = x; note.remove(); show(); el.viewer = v; }, (e) => { note.textContent = e.message; });
  return { title: p.meta.name, back: `p/${id}`, full: true, el, close: () => { closed = true; tilt.stop(); v?.close(); },
    actions: [button('', { icon: 'sliders', title: 'Show or hide the controls', onclick: () => { panel.hidden = !panel.hidden; } })] };
}
