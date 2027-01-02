import { h, button, select, slider, toggle, hint, warning, dialog, attempt, pick, icon } from './dom.js';
import { lightPlot } from './plan.js';
import { dome, DOMES } from './domestate.js';
import { MAX_LEDS } from '../lib/midi.js';

/** Settings of the MIDI light dome; `camera`: also those for taking the photos with this device */
export async function domeSettings({ camera = true } = {}) {
  await attempt(() => dome.load());
  const box = h('div'), { midi } = dome;
  const show = () => {
    const l = dome.lights, n = l?.directions.length;
    box.replaceChildren(...[
      h('section', null, h('h3', null, 'Dome controller'),
        !midi.access ? button('Connect', { kind: 'main', onclick: () => attempt(async () => { await midi.connect(); show(); }) }) : !midi.outputs.length ? warning('No light dome connected') : midi.outputs.length === 1 && !midi.selectedId ? h('p', { cls: 'row used' }, icon('check'), midi.outputs[0].name)
          : select('Send to', [[null, 'All devices'], ...midi.outputs.map((o) => [o.id, o.name])], midi.selectedId, (v) => midi.select(v)),
        hint('Connect the dome to this device with a USB data cable. It appears here by itself.')),
      h('section', null, h('h3', null, 'Light positions'),
        l && h('div', { cls: 'summary' }, lightPlot(l.directions, { highlight: camera ? dome.previewLED : undefined }), h('div', null, h('strong', null, l.name), h('small', null, `${n} LEDs${dome.custom ? '' : ' (default)'}`))),
        toggle('Give photos these directions', dome.useLights, (v) => dome.set('useLights', v)),
        l && dome.ledCount !== n && button(`The file has ${n} LEDs, the dome is set to ${dome.ledCount}. Use ${n}`, { icon: 'warn', onclick: () => { dome.set('ledCount', Math.min(MAX_LEDS, n)); show(); } }),
        button('Import an .lp file', { icon: 'file', onclick: () => attempt(async () => { const [f] = await pick(); if (f) { dome.importLights(await f.text(), f.name.replace(/\.lp$/i, '')); show(); } }) }),
        dome.custom && button(`Use the default (${DOMES[0].name})`, { icon: 'reset', onclick: () => attempt(async () => { await dome.useDefault(); show(); }) }),
        hint('Line 1 of the file is LED 1, line 2 is LED 2, and so on. The x and y axes must match how the phone sits on the dome (x to the right of the photo, y to its top).')),
      h('section', null, h('h3', null, 'LEDs'),
        slider('Number of LEDs', { min: 1, max: MAX_LEDS, step: 1, value: dome.ledCount, format: String, oninput: (v) => dome.set('ledCount', v), onchange: show }),
        slider('Brightness', { min: 1, max: 127, step: 1, value: dome.velocity, format: (v) => `${Math.round((v / 127) * 100)} %`, oninput: (v) => { dome.set('velocity', v); if (camera) dome.showPreview(); else if (midi.lit !== null) midi.ledOn(midi.lit, v); } }),
        camera && slider('Light before each photo', { min: 0, max: 2000, step: 10, value: dome.settleMS, format: (v) => `${v} ms`, oninput: (v) => dome.set('settleMS', v) }),
        camera && hint('Each LED is lit this long before its photo. Then the first camera picture exposed entirely under it is saved. Longer is steadier; shorter is faster.')),
      camera && h('section', null, h('h3', null, 'Framing light'),
        toggle('Light an LED while framing', dome.previewOn, (v) => { dome.set('previewOn', v); dome.showPreview(); show(); }),
        slider('Framing LED', { min: 1, max: dome.ledCount, step: 1, value: dome.previewLED + 1, format: String, disabled: !dome.previewOn, oninput: (v) => { dome.set('previewLED', v - 1); dome.showPreview(); }, onchange: show }),
        hint('Set focus and brightness with this LED on, then tap Lock.'))].filter(Boolean));
  };
  show();
  midi.addEventListener('change', show);
  await dialog('Light dome', () => box, { cls: 'side' });
  midi.removeEventListener('change', show);
}
