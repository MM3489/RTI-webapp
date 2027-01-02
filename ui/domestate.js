// Settings and connection of the light dome, shared by the capture and the project screens.

import { DomeMIDI, MAX_LEDS } from '../lib/midi.js';
import { parseLP } from '../lib/lp.js';
import { settings } from '../lib/store.js';
import { turnLights } from '../lib/project.js';

export const DOMES = [
  { file: 'assets/dome-60.lp', name: 'UAntwerpen textile dome, 60 LEDs' },
  { file: 'assets/dome-24.lp', name: 'Dome with 24 LEDs' },
];

export async function builtInLights(i = 0) {
  const r = await fetch(new URL(`../${DOMES[i].file}`, import.meta.url));
  if (!r.ok) throw new Error("The dome's light file could not be loaded. Check the connection and try again.");
  return parseLP(await r.text(), DOMES[i].name);
}

/** The light file a scan got its directions from, or null when it is no longer known */
export async function lightsOf(p) {
  if (!p.meta.lightsFrom) return null;
  const own = await p.load('lights.lp');
  if (own) return parseLP(await own.text(), p.meta.lightsFrom);
  const [, name, turned = 0] = /^(.*?)(?:, turned (\d+)°)?$/.exec(p.meta.lightsFrom), i = DOMES.findIndex((d) => d.name === name);
  return i < 0 ? null : turnLights(await builtInLights(i), turned / 90);
}

export const dome = {
  midi: new DomeMIDI(),
  ledCount: settings.get('dome.ledCount', 60),
  velocity: settings.get('dome.velocity', 127),
  settleMS: settings.get('dome.settleMS', 200),
  previewOn: settings.get('dome.previewOn', true),
  previewLED: settings.get('dome.previewLED', 0),
  useLights: settings.get('dome.useLights', true),
  seconds: settings.get('dome.seconds', 3), // by the clock, for another camera: see ui/control.js
  delay: settings.get('dome.delay', 10),
  beep: settings.get('dome.beep', true),
  lights: null,
  custom: false,

  set(key, value) {
    this[key] = value;
    settings.set(`dome.${key}`, value);
    if (key === 'ledCount' && this.previewLED >= value) this.set('previewLED', value - 1);
  },

  async load() {
    if (this.lights) return;
    const own = settings.get('dome.lights');
    this.lights = own ?? (await builtInLights());
    this.custom = !!own;
  },

  importLights(text, name) {
    this.lights = parseLP(text, name);
    this.custom = true;
    settings.set('dome.lights', this.lights);
    this.set('ledCount', Math.min(MAX_LEDS, this.lights.directions.length));
  },

  async useDefault() {
    settings.set('dome.lights', null);
    this.lights = await builtInLights();
    this.custom = false;
    this.set('ledCount', this.lights.directions.length);
  },

  get connected() { return this.midi.targets.length > 0; },
  get ready() { return this.useLights && !!this.lights; },

  showPreview() {
    if (!this.connected) return;
    if (this.previewOn) this.midi.ledOn(Math.min(this.previewLED, this.ledCount - 1), this.velocity);
    else if (this.midi.lit !== null) this.midi.allOff(this.ledCount);
  },
};
