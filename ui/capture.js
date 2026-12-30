import { h, icon, button, segmented, select, slider, dialog, confirmBox, hint, attempt, isApple, urls } from './dom.js';
import { dome } from './domestate.js';
import { domeSettings } from './dome.js';
import { Camera } from '../lib/camera.js';
import { sleep } from '../lib/midi.js';
import { createProject, getProject, listProjects, settings } from '../lib/store.js';
import { newMeta, timestampName, applyLights, photoCount, piecesOf, pieceName } from '../lib/project.js';
import { shift, MOVES } from '../lib/join.js';
import { rememberRTI } from '../lib/photoset.js';
import { lightsFile } from '../lib/lp.js';
import { thumbnail } from '../lib/images.js';

const INTERVALS = [[0, 'Manual'], [1, 'Every 1 s'], [2, 'Every 2 s'], [3, 'Every 3 s'], [5, 'Every 5 s'], ['dome', 'Light dome']];

/**
 * Photos with the camera of this device: by hand, at an interval, or one per LED of the light dome.
 * For a new scan that belongs to another one: next = the scan that this piece of the cloth is laid against, white = the
 * scan that this white sheet is for.
 */
export async function capture({ go }, id, { next, white } = {}) {
  const like = next || white ? await getProject(next ?? white) : null, zoomed = like?.meta.setup?.zoom;
  let moved = like?.meta.follows?.moved ?? 'left', ghostOn = true;
  let p = id ? await getProject(id) : null, mode = settings.get('capture.mode', 2), running = null, closed = false, saving = Promise.resolve(), sound = null;
  if (mode === 'dome' && !dome.midi.supported) mode = 2;
  const video = h('video', { playsinline: true, muted: true, autoplay: true }), camera = new Camera(video), pictures = urls();
  const count = h('strong'), info = h('small'), note = h('p', { cls: 'note' }), big = h('div', { cls: 'count', hidden: true }), flash = h('div', { cls: 'flash' }), ghost = h('img', { cls: 'ghost', alt: '', hidden: true }), last = h('div', { cls: 'last' }), controls = h('div', { cls: 'panel' });
  const el = h('div', { cls: 'stage capture' }, h('div', { cls: 'canvas' }, video, ghost, flash, big, h('div', { cls: 'cam-info' }, count, info), note), controls);
  const photos = () => p?.meta.frames.length ?? 0;
  const domeMode = () => mode === 'dome';
  const say = (t) => { note.textContent = t ?? ''; note.hidden = !t; };
  const range = (k) => { const c = camera.capabilities[k]; return c && c.max > c.min ? c : null; };

  const beep = (f, len = 0.06) => { if (!sound) return; const o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = f; g.gain.value = 0.08; o.connect(g).connect(sound.destination); o.start(); o.stop(sound.currentTime + len); };

  // ---------- the piece before, faintly, where the cloth should go ----------
  const laying = () => !!(next && like && !photos() && !running);
  let shown = null;
  async function showGhost() {
    if (!laying() || !ghostOn) { ghost.hidden = true; return; }
    const { meta } = like, frame = meta.frames.find((f) => meta.leds?.[f] === (domeMode() ? dome.previewLED : 0)) ?? meta.frames[0]; // under the LED that is on now it looks most like the camera's picture
    if (frame !== shown) { shown = frame; ghost.src = pictures.of(await thumbnail(await like.load(`frames/${frame}`), 1400)); }
    const box = ghost.parentElement.getBoundingClientRect(), ratio = meta.frameHeight / meta.frameWidth, w = Math.min(box.width, box.height / ratio), [x, y] = shift(moved, ratio);
    Object.assign(ghost.style, { width: `${w}px`, height: `${w * ratio}px`, left: `${box.width / 2 - (x + 0.5) * w}px`, top: `${box.height / 2 - (y + ratio / 2) * w}px` });
    ghost.hidden = false;
  }
  const resized = new ResizeObserver(() => showGhost().catch(() => {}));
  resized.observe(el);

  function hintText() {
    if (laying()) return `Next piece: slide the cloth ${{ left: 'to the left', right: 'to the right' }[moved] ?? moved} until it covers the faint picture of “${like.meta.name}”. Close is enough. Keep the cloth flat${zoomed ? '' : ', and use the same zoom and height'}.`;
    if (white && !photos()) return `White sheet: lay plain, matt white paper under the dome, as flat as the cloth. It must fill the picture and look light grey, not glaring white.${domeMode() ? '' : ' Choose Light dome below.'}`;
    if (domeMode()) {
      if (!dome.connected) return 'Light dome: not connected yet. Connect the dome with a USB data cable, then tap the dome row below.';
      return `Light dome: frame ${dome.ready ? 'the object (no sphere needed: the light file gives the directions)' : 'the object and the sphere'}${dome.previewOn ? ` with LED ${dome.previewLED + 1} on` : ''}, then Lock. Hold the phone upright. The red button lights each LED in turn and takes one photo per LED.`;
    }
    return `Use a tripod and a dark room, with a glossy black sphere in view. Lock, then move a hand-held light around the object between shots: low and high, all directions, same distance.${isApple() ? ' Safari can’t lock the focus and exposure of an iPhone, so the relightCam app gives better scans.' : ''}`;
  }

  function lockText() {
    const r = camera.locked;
    if (!r) return null;
    const names = { focus: 'focus', exposure: 'exposure', whiteBalance: 'white balance' }, bad = Object.keys(names).filter((k) => r[k] !== 'locked').map((k) => names[k]);
    return bad.length ? `This browser can’t lock ${bad.join(', ')}. Photos may differ in brightness or colour: check them before you build the RTI.` : null;
  }

  function show() {
    count.textContent = photoCount(photos());
    const s = camera.settings, ms = camera.exposureMS;
    info.textContent = [video.videoWidth && `${video.videoWidth} × ${video.videoHeight}`, ms && `${ms.toFixed(ms < 10 ? 1 : 0)} ms`, s.iso && `ISO ${Math.round(s.iso)}`].filter(Boolean).join(', ');
  }

  function render() {
    const locked = !!camera.locked, on = !!camera.track, zoom = range('zoom'), ev = range('exposureCompensation'), focus = range('focusDistance');
    showGhost().catch(() => {});
    controls.replaceChildren(...[
      laying() && h('div', { cls: 'row laying' }, segmented('The cloth moves', MOVES.map((m) => [m, { icon: m, title: `The cloth moves ${m}` }]), moved, (v) => { moved = v; say(hintText()); showGhost(); }),
        button('', { icon: ghostOn ? 'eye' : 'eyeOff', title: ghostOn ? 'Hide the faint picture' : 'Show the faint picture', onclick: () => { ghostOn = !ghostOn; render(); } })),
      domeMode() && h('button', { type: 'button', cls: 'btn dome-row', disabled: !!running, onclick: async () => { if (!dome.midi.access) await attempt(() => dome.midi.connect()); await domeSettings(); dome.showPreview(); say(hintText()); render(); } }, icon('dome'), h('span', null, dome.connected ? `${dome.ledCount} LEDs, ${dome.midi.summary}` : 'Light dome: tap to connect'), icon('gear')),
      zoom && slider('Zoom', { min: zoom.min, max: zoom.max, step: zoom.step || 0.1, value: camera.settings.zoom ?? 1, format: (v) => `${v.toFixed(1)}×`, disabled: locked || !!running || photos() > 0 || !!zoomed, oninput: (v) => camera.tryApply({ zoom: v }) }),
      ev && slider('Brightness', { min: ev.min, max: ev.max, step: ev.step || 0.1, value: camera.settings.exposureCompensation ?? 0, format: (v) => v.toFixed(1), disabled: locked || !!running, oninput: (v) => camera.tryApply({ exposureCompensation: v }) }),
      focus && slider('Focus', { min: focus.min, max: Math.min(focus.max, 2), step: focus.step || 0.01, value: Math.min(camera.settings.focusDistance ?? focus.min, 2), format: (v) => `${(v * 100).toFixed(0)} cm`, disabled: locked || !!running, oninput: (v) => camera.tryApply({ focusMode: 'manual', focusDistance: v }) }),
      h('div', { cls: 'cam-row' },
        select('Photos', INTERVALS, mode, (v) => setMode(v), { hideLabel: true, disabled: !!running }),
        h('button', { type: 'button', cls: `shutter ${running ? 'busy' : ''} ${mode === 0 ? 'white' : ''}`, 'aria-label': running ? 'Stop' : 'Take photos', disabled: !on, onclick: shutter }),
        button(locked ? 'Locked' : 'Lock', { icon: locked ? 'lock' : 'unlock', kind: locked ? 'on' : '', disabled: !on || !!running, onclick: () => attempt(async () => { if (locked) await camera.unlock(); else await lock(); render(); }) }), last),
    ].filter(Boolean));
    show();
  }

  async function lock() {
    await camera.lock(domeMode() ? { colorTemperature: settings.get('whiteBalance') } : {});
    say(lockText());
  }

  async function setMode(v) {
    if (v === 'dome' && !dome.midi.supported) {
      await dialog('The light dome needs another app here', () => hint(isApple() ? 'Safari can’t send MIDI to the dome. Scan with the relightCam app on the iPhone, then bring the scan here with Import.' : 'This browser can’t send MIDI to the dome. Use Chrome on Android, or the relightCam app on an iPhone.'));
      render();
      return;
    }
    if (domeMode()) dome.midi.allOff(dome.ledCount);
    mode = v;
    settings.set('capture.mode', v);
    if (domeMode()) await attempt(async () => { await dome.load(); await dome.midi.connect(); dome.showPreview(); });
    say(hintText());
    render();
  }

  async function fresh() {
    if (white) return { ...newMeta(timestampName('White sheet'), 'camera'), white: true };
    if (!next || !like) return newMeta(timestampName('Capture'), 'camera');
    const all = await listProjects(), list = piecesOf(like, all);
    return { ...newMeta(pieceName(list[0].scan.meta.name, list.length + 1), 'camera'), follows: { scan: like.id, moved } };
  }

  /** Takes one photo and saves it in order; led = LED number for the dome */
  async function shoot(led) {
    const blob = await camera.grabJPEG();
    if (!blob) throw new Error('The camera gave no picture.');
    const w = video.videoWidth, hh = video.videoHeight;
    beep(1200, 0.03);
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    saving = saving.catch(() => {}).then(async () => { // one refused photo must not stop the next
      p ??= await createProject(await fresh());
      const { meta } = p, n = meta.frames.reduce((a, f) => Math.max(a, parseInt(/^frame_(\d+)/.exec(f)?.[1] ?? -1, 10)), -1) + 1, name = `frame_${String(n).padStart(3, '0')}.jpg`;
      if (!meta.frames.length) { meta.frameWidth = w; meta.frameHeight = hh; } else if (w !== meta.frameWidth || hh !== meta.frameHeight) throw new Error('The phone was turned, so this photo doesn’t match the others. Turn it back and go on.');
      const s = camera.settings;
      meta.setup ??= { width: w, height: hh, zoom: s.zoom ?? 1, device: `web ${camera.track?.label ?? ''}`.trim(), ...(s.colorTemperature && camera.locked?.whiteBalance === 'locked' ? { colorTemperature: s.colorTemperature, whiteBalance: [s.colorTemperature] } : {}) };
      const files = new Map([[`frames/${name}`, blob]]);
      rememberRTI(meta);
      meta.frames.push(name);
      if (led !== undefined) {
        (meta.leds ??= {})[name] = led;
        if (dome.ready && applyLights(meta, dome.lights).count) files.set('lights.lp', lightsFile(dome.lights));
      }
      await p.putAll(files);
      const t = await thumbnail(blob, 160);
      last.replaceChildren(h('img', { src: pictures.of(t), alt: 'Last photo' }));
      show();
    });
    await saving;
  }

  const shutter = () => attempt(async () => {
    sound ??= new AudioContext();
    if (running) { running.abort(); return; }
    if (domeMode()) { await runDome(); return; }
    if (!camera.locked) await lock();
    if (!mode) { await shoot(); render(); return; }
    const stop = running = new AbortController();
    render();
    try {
      for (let n = 3; n > 0 && !stop.signal.aborted; n--) { big.hidden = false; big.textContent = n; beep(700); await sleep(1000); }
      big.hidden = true;
      for (let next = performance.now(); !stop.signal.aborted; next += mode * 1000) {
        await shoot();
        while (!stop.signal.aborted && performance.now() < next + mode * 1000) await sleep(50);
      }
    } finally { big.hidden = true; running = null; if (!closed) render(); }
  });

  async function runDome() {
    if (!dome.midi.access) await dome.midi.connect();
    if (!dome.connected) { await domeSettings(); render(); return; }
    if (!camera.locked) await lock(); // with the framing LED still on, so the exposure fits one LED
    const stop = running = new AbortController();
    let at = 0;
    render();
    try {
      await sleep(150);
      const how = await dome.midi.runSequence({ count: dome.ledCount, velocity: dome.velocity, settleMS: dome.settleMS, signal: stop.signal, waitLit: () => camera.waitFreshFrame(), shoot: (n) => shoot(n), progress: (n) => { at = n; say(`LED ${n + 1} of ${dome.ledCount}`); } });
      say({ finished: `${dome.ledCount} LEDs done${dome.ready ? `, with light directions from ${dome.lights.name}. Tap Done to build the RTI` : '. Tap Done to mark the sphere'}, or the red button to capture again.${lockText() ? ` ${lockText()}` : ''}`, cancelled: 'Stopped. The photos taken so far are kept.', noFrames: `The camera stopped delivering pictures at LED ${at + 1}, so the run was stopped. The photos taken so far are kept.` }[how]);
    } finally { running = null; if (!closed) { dome.showPreview(); render(); } else dome.midi.allOff(dome.ledCount); }
  }

  const changed = () => { if (!closed) { if (!running && domeMode()) { dome.showPreview(); say(hintText()); } render(); } };
  dome.midi.addEventListener('change', changed);
  let awake = null;
  navigator.wakeLock?.request('screen').then((w) => { awake = w; }).catch(() => {});
  const ticking = setInterval(show, 500);
  el.camera = camera;
  const begin = async () => {
    say('Starting the camera…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This page must be opened over https to use the camera.');
      await camera.start();
      if (zoomed) await camera.tryApply({ zoom: zoomed });
      if (closed) { camera.stop(); return; }
      if (domeMode()) await setMode('dome'); else say(hintText());
    } catch (e) {
      say(e.name === 'NotAllowedError' ? 'Camera access is off. Allow the camera for this page in the browser’s settings, or import photos from the start screen.' : `The camera can’t be used: ${e.message} You can still import photos.`);
    }
    render();
  };
  render();
  begin();
  const done = button('Done', { kind: 'main', onclick: () => attempt(async () => { running?.abort(); await saving.catch(() => {}); go(p ? `p/${p.id}` : like ? `p/${like.id}` : ''); }) });
  return { title: 'Capture', back: id || like ? `p/${id ?? like.id}` : '', full: true, el, actions: [done],
    leave: async () => !running || confirmBox('Stop capturing?', 'The photos taken so far are kept.', 'Stop'),
    close: () => { closed = true; running?.abort(); clearInterval(ticking); resized.disconnect(); dome.midi.removeEventListener('change', changed); if (domeMode() && dome.midi.access) dome.midi.allOff(dome.ledCount); camera.stop(); awake?.release().catch(() => {}); sound?.close(); setTimeout(() => pictures.free(), 2000); } };
}
