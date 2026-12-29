// The direction "up" in screen coordinates (x right, y up, z out of the screen) from the motion sensor.

import { cross, dot, turn } from './mat4.js';

const RAD = Math.PI / 180;

/** beta and gamma of a deviceorientation event, and how far the screen content is turned (0, 90, 180, 270) */
export function screenUp(beta, gamma, screenAngle = 0) {
  const b = beta * RAD, g = gamma * RAD, t = screenAngle * RAD;
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g);
  return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z];
}

/** v turned the way `up` turned since `reference`, with that angle scaled and limited */
export function tilted(v, reference, up, scale, limit) {
  const axis = cross(reference, up), s = Math.hypot(...axis);
  if (s < 1e-6) return v;
  return turn(v, axis.map((a) => a / s), Math.min(Math.atan2(s, dot(reference, up)) * scale, limit));
}

export class Tilt {
  constructor() { this.up = null; this.reference = null; this.onchange = null; }

  /** Phones and tablets only: laptops have the event but no sensor. */
  static get available() { return typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches; }

  /** Call from a tap: iPhones ask for permission, and only then. */
  async start() {
    if (this.listener) return;
    if (!Tilt.available) throw new Error('This device has no motion sensor.');
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
      if (r !== 'granted') throw new Error('Motion access is off. Close this tab, open the page again and allow motion when asked.');
    }
    this.reference = null;
    this.listener = (e) => {
      if (e.beta === null || e.gamma === null) return;
      this.up = screenUp(e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0);
      this.reference ??= this.up;
      this.onchange?.();
    };
    addEventListener('deviceorientation', this.listener);
  }

  stop() {
    if (this.listener) removeEventListener('deviceorientation', this.listener);
    this.listener = null; this.up = null; this.reference = null;
  }

  recenter() { this.reference = this.up; }

  /** v as seen from the tilted screen; unchanged without a reading */
  apply(v, scale, limit = 1.4) { return this.up ? tilted(v, this.reference, this.up, scale, limit) : v; }
}
