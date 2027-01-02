// The light dome worked from this computer, for photos with a phone or camera that can't be connected to it: each LED
// by hand or all of them by the clock, and then the photos brought in, in the order of the LEDs.

import { h, button, icon, select, toggle, hint, warning, dialog, alertBox, confirmBox, attempt, pick } from './dom.js';
import { lightPlot } from './plan.js';
import { domeSettings } from './dome.js';
import { dome } from './domestate.js';
import { importFiles } from './importing.js';
import { applyLights, turnLights } from '../lib/project.js';
import { removePhotos } from '../lib/photoset.js';
import { domeFit } from '../lib/domeplan.js';
import { lightsFile } from '../lib/lp.js';

const SECONDS = [2, 3, 5, 10].map((s) => [s, `${s} s`]), DELAYS = [5, 10, 15, 20].map((s) => [s, `${s} s`]); // both also in the iPhone app (Manual)
const long = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

const steps = () => dialog('Photos with any phone', () => h('ol', null,
  h('li', null, 'Connect the dome to this computer with a USB data cable. Darken the room and turn this screen away from the dome.'),
  h('li', null, 'Put the phone upright on the dome. Choose an LED here, so you can see the cloth, and lock the focus and exposure. In the iPhone’s Camera app: hold your finger on the cloth until AE/AF Lock appears.'),
  h('li', null, 'Take one photo per LED, starting with LED 1. Use a watch, a remote or the volume button of wired earphones, so the phone doesn’t move.'),
  h('li', null, 'By hand: press Space for the next LED. By itself: take a photo at every beep. Or let the relightCam app do it: choose Manual there, with the same time between photos and the same start timer as here, and start both at the same moment.'),
  h('li', null, 'Bring the photos to this computer as JPEG and choose Import the photos. Photo 1 gets the light direction of LED 1, photo 2 that of LED 2, and so on.')));

export async function control({ go }) {
  await dome.load();
  const { midi } = dome, done = new Set(); // done: LEDs that had their photo
  let led = null, running = null, ended = false, closed = false, sound = null, plot = null, awake = null;
  const wired = h('div', { cls: 'wired' }), stand = h('div', { cls: 'plan' }), number = h('strong'), of = h('span'), now = h('div', { cls: 'now', role: 'status' }, number, of);
  const back = button('Previous', { icon: 'left', onclick: (e) => { step(-1); if (e.detail) next.focus(); } }), next = button('Next LED', { icon: 'right', kind: 'main', onclick: () => step(1) }), off = button('Off', { onclick: (e) => { dark(); if (e.detail) next.focus(); } });
  const clock = h('div', { cls: 'by-clock' }), bring = h('div', { cls: 'bring' });
  const el = h('div', { cls: 'stage control' }, h('div', { cls: 'canvas' }, stand), h('div', { cls: 'panel' }, wired, now,
    h('div', { cls: 'row by-hand' }, back, next, off), hint('Keys: Space or → for the next LED, ← for the previous, Esc for off. Or click an LED in the drawing.'), clock, bring));

  const beep = (f, len = 0.08, at = 0) => { if (!sound || !dome.beep) return; const o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime + at; o.frequency.value = f; g.gain.value = 0.12; o.connect(g).connect(sound.destination); o.start(t); o.stop(t + len); };

  /** The dome as in its booklet, LED 1 at the top; another set of lights as in its file */
  function draw() {
    const l = dome.lights, fit = domeFit(l.directions), dirs = (fit ? turnLights(l, (4 - fit.quarters) % 4) : l).directions.slice(0, dome.ledCount);
    plot = lightPlot(dirs, { numbers: true, label: (i) => i + 1, onpick: (i) => { if (!running) light(i); next.focus({ preventScroll: true }); } });
    stand.replaceChildren(plot);
  }

  function show() {
    const on = dome.connected, busy = !!running;
    plot.light(led ?? undefined, done);
    number.textContent = ended ? 'Done' : led === null ? 'Off' : `LED ${led + 1}`;
    of.textContent = ended ? `${dome.ledCount} LEDs` : `of ${dome.ledCount}`;
    back.disabled = !on || busy || led === null || led === 0;
    next.disabled = !on || busy;
    off.disabled = !on || busy || led === null;
    next.querySelector('span').textContent = led === null ? 'LED 1' : led >= dome.ledCount - 1 ? 'Finish' : 'Next LED';
    stand.classList.toggle('idle', !on || busy);
  }

  /** Where the clock starts: at LED 1, or where a series was stopped */
  function first() {
    if (led === null || !done.size) return 0;
    const i = done.has(led) ? led + 1 : led;
    return i < dome.ledCount ? i : 0;
  }

  function render() {
    const from = first(), n = dome.ledCount - from;
    wired.replaceChildren(...[].concat(
      !midi.supported ? warning('This browser can’t control the dome. Open this page in Chrome or Edge on a laptop.')
        : !midi.access ? [button('Connect the dome', { icon: 'dome', kind: 'main', onclick: connect }), hint('Plug in the USB cable of the dome first. When the browser asks about MIDI devices, choose Allow.')]
          : !midi.outputs.length ? [warning('No dome found.'), hint('Plug it in with a USB data cable: many charging cables don’t work. It appears here by itself.')]
            : midi.outputs.length === 1 ? h('p', { cls: 'row used' }, icon('check'), `${midi.outputs[0].name} is connected`)
              : select('Dome', [[null, 'All devices'], ...midi.outputs.map((o) => [o.id, o.name])], midi.selectedId, (v) => midi.select(v))));
    clock.replaceChildren(h('h2', null, 'By itself'), h('div', { cls: 'times' },
      select('Time per LED', SECONDS, dome.seconds, (v) => { dome.set('seconds', v); render(); }, { disabled: !!running }),
      select('Start timer', DELAYS, dome.delay, (v) => dome.set('delay', v), { disabled: !!running })),
      toggle('Beep for every photo', dome.beep, (v) => dome.set('beep', v)),
      h('div', { cls: 'row' }, button(running ? 'Stop' : `Start at LED ${from + 1}`, { icon: running ? 'pause' : 'play', kind: running ? 'on' : '', disabled: !dome.connected, onclick: run }), h('small', null, `${n} ${n === 1 ? 'LED' : 'LEDs'}, ${long(n * dome.seconds)}`)));
    bring.replaceChildren(h('h2', null, 'Photos'), h('div', { cls: 'row' }, button('Import the photos', { icon: 'import', kind: ended ? 'main' : '', disabled: !!running, onclick: () => attempt(photos) }), button('How to take them', { kind: 'bare', onclick: steps })));
    show();
  }

  const connect = () => attempt(async () => { await midi.connect(); render(); if (dome.connected) next.focus(); });

  // ---------- by hand ----------
  function light(i) {
    if (!dome.connected) { if (!midi.access && midi.supported) connect(); return; }
    if (ended) done.clear();
    ended = false;
    led = i;
    midi.ledOn(i, dome.velocity);
    render();
  }
  function dark() { led = null; midi.allOff(dome.ledCount); render(); }
  function step(by) {
    if (running || !dome.connected) return;
    if (led === null) { if (by > 0) { done.clear(); light(0); } return; }
    if (by > 0) done.add(led); else if (led > 0) done.delete(led - 1); else return;
    if (led + by < dome.ledCount) light(led + by); else { ended = true; dark(); }
  }
  const keys = (e) => {
    if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('select, input')) return;
    const by = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1, Escape: 0 }[e.key] ?? (e.key === ' ' && !e.target.closest?.('button') ? 1 : null); // on a button, Space presses that button
    if (by === null) return;
    e.preventDefault();
    if (e.repeat) return;
    if (by) step(by); else if (running) running.abort(); else if (led !== null) dark();
  };

  // ---------- by the clock ----------
  const run = () => attempt(async () => {
    if (running) { running.abort(); return; }
    sound ??= new AudioContext();
    sound.resume();
    const from = first(), stop = running = new AbortController();
    if (!from) done.clear();
    ended = false;
    if (led === null) { led = from; midi.ledOn(from, dome.velocity); } // light to see by, and for a camera that locks its exposure at the start
    render();
    let said = null;
    try {
      const how = await midi.runClock({ from, count: dome.ledCount, velocity: dome.velocity, seconds: dome.seconds, delay: dome.delay, signal: stop.signal,
        waiting: (s) => { if (s === said) return; said = s; number.textContent = `${s}`; of.textContent = s === 1 ? 'second to the first photo' : 'seconds to the first photo'; beep(620, 0.04); },
        lit: (n) => { led = n; show(); },
        photo: (n) => { done.add(n); beep(1250); stand.classList.remove('go'); void stand.offsetWidth; stand.classList.add('go'); } });
      if (how === 'finished') { led = null; ended = true; beep(880, 0.15); beep(1320, 0.3, 0.18); }
    } finally { running = null; if (!closed) render(); }
  });

  // ---------- the photos ----------
  async function photos() {
    const files = await pick({ accept: 'image/*,.zip', multiple: true });
    if (!files.length) return;
    const got = await importFiles(files), n = dome.ledCount, [p] = got;
    if (!p) return;
    const m = p.meta, fresh = got.length === 1 && m.frames.length && !m.lightsFrom && !m.leds;
    if (fresh) {
      const more = m.frames.length - n;
      let names = [];
      if (more > 0 && (await confirmBox(`${m.frames.length} photos for ${n} LEDs`, `Use the first ${n} photos? The last ${more === 1 ? 'one goes' : `${more} go`} out of this scan. Your own files stay as they are.`, `Use the first ${n}`))) names = removePhotos(m, Array.from({ length: more }, (_, i) => n + i));
      if (m.frames.length === n) {
        m.leds = Object.fromEntries(m.frames.map((f, i) => [f, i]));
        const files = new Map();
        if (dome.ready && dome.lights.directions.length >= n && applyLights(m, dome.lights).count) files.set('lights.lp', lightsFile(dome.lights));
        await p.putAll(files, { gone: names.map((f) => `frames/${f}`) });
        if (m.frameWidth > m.frameHeight) await alertBox('The photos lie on their side', 'The light directions are for a phone held upright. In the scan, choose Change the light file and turn the lights by 90° or 270°. Check it in the RTI: a bump must look like a bump.');
      } else if (more < 0) await alertBox(`${m.frames.length} photos for ${n} LEDs`, `${-more === 1 ? 'One photo is' : `${-more} photos are`} missing, so relightCam can’t tell which LED lit which photo. Look for the missing photos and import them all again.`);
    }
    go(got.length === 1 ? `p/${p.id}` : 'scans');
  }

  const changed = () => { if (closed) return; if (dome.connected && led !== null && !running) midi.ledOn(led, dome.velocity); render(); };
  const leaving = () => { if (dome.connected) midi.allOff(dome.ledCount); };
  const stayAwake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((w) => { if (closed) w.release(); else awake = w; }).catch(() => {}); };
  midi.addEventListener('change', changed);
  document.addEventListener('keydown', keys);
  document.addEventListener('visibilitychange', stayAwake);
  addEventListener('pagehide', leaving);
  stayAwake();
  draw();
  render();
  if (midi.supported && !midi.access) navigator.permissions?.query({ name: 'midi' }).then((s) => { if (s.state === 'granted' && !closed) connect(); }).catch(() => {});

  return { title: 'Control the dome', back: '', full: true, el,
    actions: [button('Settings', { icon: 'gear', onclick: async () => { if (running) return; await domeSettings({ camera: false }); if (led !== null && led >= dome.ledCount) dark(); draw(); render(); } })],
    leave: async () => !running || confirmBox('Stop the dome?', 'The LEDs go off.', 'Stop'),
    close: () => { closed = true; running?.abort(); leaving(); midi.removeEventListener('change', changed); document.removeEventListener('keydown', keys); document.removeEventListener('visibilitychange', stayAwake); removeEventListener('pagehide', leaving); awake?.release().catch(() => {}); sound?.close(); } };
}
