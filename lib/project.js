// A project's metadata, with the same fields as project.json in the iPhone app, so projects can move
// between the two (ios/RelightCam/Core/Project.swift). Pure functions on the plain `meta` object.

import { isoNow, sameScale, sameColour } from './pallet.js';
import { matchLights } from './lp.js';
import { photosChanged } from './photoset.js';

export const newMeta = (name, source) => ({ name, created: isoNow(), source, frames: [], frameWidth: 0, frameHeight: 0, excluded: [] });

export function timestampName(prefix, d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${prefix} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

export const isImportedRTI = (m) => m.source === 'rti-import';
export const lightsAreCurrent = (m) => m.highlights?.length === m.frames.length && m.frames.length > 0 && (!!m.sphere || !!m.lightsFrom);

/** Photos with a light direction that the user did not exclude. */
export function usableIndices(m) {
  const hs = m.highlights;
  if (!hs || hs.length !== m.frames.length) return [];
  const ex = new Set(m.excluded);
  return hs.flatMap((h, i) => (h.valid && !ex.has(i) ? [i] : []));
}

/** mm per pixel of the full-size photos: from the marks on the pallet, or else the sphere's diameter */
export function framePixelSizeMM(m) {
  if (m.pallet?.mmPerPixel > 0) return m.pallet.mmPerPixel;
  if (m.sphereDiameterMM > 0 && m.sphere?.r > 0) return m.sphereDiameterMM / (2 * m.sphere.r);
  return null;
}

/**
 * Gives every photo the direction of its light in the light file. Photos the file doesn't cover keep their
 * earlier direction, or none. Returns { count, how }; the meta only changes when count > 0.
 */
export function applyLights(m, lp) {
  const { dirs, leds, how } = matchLights(m.frames, lp, m.leds ?? {}, m.ledsGuessed);
  const partial = !dirs.some(Boolean) && m.leds ? m.frames.map((f) => lp.directions[m.leds[f]] ?? null) : dirs;
  const count = partial.filter(Boolean).length;
  if (!count) return { count, how };
  const old = m.highlights ?? [];
  m.highlights = partial.map((d, i) => (d ? { x: 0, y: 0, valid: true, dir: d } : old[i] ?? { x: 0, y: 0, valid: false, dir: [0, 0, 1] }));
  m.lightsFrom = lp.name;
  if (how !== 'led' && leds.every((n) => n !== undefined)) { // so every photo keeps its LED when others are taken out
    m.leds = Object.fromEntries(m.frames.map((f, i) => [f, leds[i]]));
    m.ledsGuessed = true;
  }
  return { count, how };
}

/**
 * Takes over the calibration of a scan with the pallet in view: the scale when photo size and zoom are the
 * same, the colours only when the white balance is too. False when nothing can be used. Imported photos
 * don't tell their camera settings: with `confirmed`, the user has said that these were the same.
 */
export function takePallet(m, other, confirmed = false) {
  if (!other.pallet || !(confirmed || sameScale(m.setup, other.setup))) return false;
  const c = { ...other.pallet, takenFrom: other.name, date: isoNow() };
  if (!confirmed && !sameColour(m.setup, other.setup)) { delete c.fit; delete c.reference; c.observed = []; }
  m.pallet = c;
  return true;
}

/** Why the RTI is out of date: 'photos', 'pallet' (a calibration was added, changed or removed), or null */
export function rebuildReason(m) {
  if (!m.rti || isImportedRTI(m)) return null;
  if (photosChanged(m)) return 'photos';
  if (!m.pallet) return m.rti.colour ? 'pallet' : null;
  return new Date(m.rti.date) < new Date(m.pallet.date) ? 'pallet' : null;
}

export function statusLine(m) {
  if (isImportedRTI(m) && m.rti) return `${m.rti.basis.toUpperCase()} RTI, ${m.rti.width} × ${m.rti.height}`;
  const parts = [`${m.frames.length} photos`];
  if (lightsAreCurrent(m)) parts.push(`${usableIndices(m).length} lights`);
  if (m.rti) parts.push(`${m.rti.basis.toUpperCase()} ready`);
  return parts.join(', ');
}

/** Largest rectangle of the image [u0, v0, du, dv] that keeps clear of the sphere: the default repeat. */
export function defaultRepeatRect(m) {
  const s = m.sphere;
  if (!s || !m.frameWidth || !m.frameHeight) return [0, 0, 1, 1];
  const k = 1.3;
  const x0 = Math.max(0, (s.cx - s.r * k) / m.frameWidth), x1 = Math.min(1, (s.cx + s.r * k) / m.frameWidth);
  const y0 = Math.max(0, (s.cy - s.r * k) / m.frameHeight), y1 = Math.min(1, (s.cy + s.r * k) / m.frameHeight);
  const all = [[0, 0, x0, 1], [x1, 0, 1 - x1, 1], [0, 0, 1, y0], [0, y1, 1, 1 - y1]].filter((r) => r[2] > 0.2 && r[3] > 0.2);
  return all.sort((a, b) => b[2] * b[3] - a[2] * a[3])[0] ?? [0, 0, 1, 1];
}

/** Real size of the RTI image in metres, and where that size comes from. */
export function clothSampleSize(m, override) {
  const fw = Math.max(1, m.frameWidth), aspect = Math.max(1, m.frameHeight) / fw;
  const out = (w, note) => ({ size: [w, w * aspect], note });
  if (override > 0) return out(override, 'set by hand');
  if (m.pixelSizeMM > 0) return out((fw * m.pixelSizeMM) / 1000, 'from the imported RTI');
  if (m.pallet?.mmPerPixel > 0) return out((fw * m.pallet.mmPerPixel) / 1000, 'from the 50 mm marks on the pallet');
  if (m.sphereDiameterMM > 0 && m.sphere?.r > 0) return out((fw * m.sphereDiameterMM) / (2 * m.sphere.r) / 1000, `from the ${Math.round(m.sphereDiameterMM)} mm sphere`);
  return out(0.3, 'assumed: mark the pallet, or enter the sphere diameter under Sphere & lights');
}

/** Imported photos have no camera settings, so only the user can say whether two scans belong together. */
export const canConfirmPallet = (m, other) => (!m.setup || !other.setup) && m.frameWidth === other.frameWidth && m.frameHeight === other.frameHeight;

/** A light file turned by quarter turns, for photos taken with the camera turned on the dome */
export function turnLights(lp, quarters) {
  const q = ((quarters % 4) + 4) % 4, c = [1, 0, -1, 0][q], s = [0, 1, 0, -1][q];
  return q ? { ...lp, name: `${lp.name}, turned ${q * 90}°`, directions: lp.directions.map(([x, y, z]) => [x * c - y * s, x * s + y * c, z]) } : lp;
}

export const safeName = (s) => s.replace(/[/\\]/g, '-').replace(/[:*?"<>|]/g, '.').trim() || 'Untitled';
