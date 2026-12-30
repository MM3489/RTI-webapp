// A project's metadata, with the same fields as project.json in the iPhone app, so projects can move
// between the two (ios/RelightCam/Core/Project.swift). Pure functions on the plain `meta` object.

import { isoNow, sameScale, sameColour } from './pallet.js';
import { matchLights } from './lp.js';
import { photosChanged, ledsOf } from './photoset.js';

export const photoCount = (n) => `${n} photo${n === 1 ? '' : 's'}`;
export const newMeta = (name, source) => ({ name, created: isoNow(), source, frames: [], frameWidth: 0, frameHeight: 0, excluded: [] });

export function timestampName(prefix, d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${prefix} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

export const isImportedRTI = (m) => m.source === 'rti-import';
export const isJoined = (m) => m.source === 'joined';
/** an RTI without photos of its own */
export const isRTIOnly = (m) => isImportedRTI(m) || isJoined(m);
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

/**
 * Why the RTI is out of date: 'photos', 'pallet' (a calibration was added, changed or removed), 'light' (built before
 * the light was evened out), 'white' (a white sheet was added after it), or null. white: meta of the white sheet
 */
export function rebuildReason(m, white) {
  if (!m.rti || isRTIOnly(m)) return null;
  if (photosChanged(m)) return 'photos';
  if (!m.pallet ? m.rti.colour : new Date(m.rti.date) < new Date(m.pallet.date)) return 'pallet';
  if (!m.rti.light) return 'light';
  return white && new Date(white.created) > new Date(m.rti.date) ? 'white' : null;
}

// ---------- a white sheet, and scans of one large cloth. `all`: every project { id, meta } on this device ----------

/** Places in `sheet` of the photos under the same LEDs as the photos that m's RTI uses, in the same order; null when one is missing */
export function whitePhotos(m, sheet) {
  if (!m.leds || !sheet?.leds || m.frameWidth !== sheet.frameWidth || m.frameHeight !== sheet.frameHeight) return null;
  const by = new Map(sheet.frames.map((f, i) => [sheet.leds[f], i])), at = usableIndices(m).map((i) => by.get(m.leds[m.frames[i]]));
  return at.length && at.every((i) => i !== undefined) ? at : null;
}

/** The white sheet for this scan: the one that was chosen, or the newest one taken with the same camera and zoom, or else the one of the scan of this cloth that it is laid against */
export function whiteSheetFor(p, all, seen = new Set([p.id])) {
  const fits = all.filter((w) => w.id !== p.id && w.meta.white && whitePhotos(p.meta, w.meta));
  return fits.find((w) => w.id === p.meta.whiteFrom) ?? fits.find((w) => sameScale(w.meta.setup, p.meta.setup)) ?? neighbours();

  function neighbours() {
    const before = p.meta.follows && all.find((q) => isScan(q, p.meta.follows.scan)), sheet = before && !seen.has(before.id) && whiteSheetFor(before, all, seen.add(before.id));
    return fits.includes(sheet) ? sheet : null;
  }
}

/** follows.scan is an id here, and the name of the project's folder in scans from the iPhone app */
const isScan = (p, key) => p.id === key || p.meta.folder === key;

/** All scans of the cloth that `p` is a piece of, the first one in front: [{ scan, previous (place in this list) }] */
export function piecesOf(p, all) {
  const seen = new Set();
  let first = p;
  while (first.meta.follows && !seen.has(first.id)) {
    seen.add(first.id);
    const before = all.find((q) => isScan(q, first.meta.follows.scan));
    if (!before || seen.has(before.id)) break;
    first = before;
  }
  const out = [{ scan: first }], old = [...all].sort((a, b) => (a.meta.created < b.meta.created ? -1 : 1));
  for (let i = 0; i < out.length; i++) for (const q of old) {
    if (q.meta.follows && q.meta.frames.length && isScan(out[i].scan, q.meta.follows.scan) && !out.some((o) => o.scan.id === q.id)) out.push({ scan: q, previous: i });
  }
  return out;
}

/** Why this scan can't be joined with the first one yet, or null */
export function pieceProblem(m, first, need) {
  if (!lightsAreCurrent(m)) return 'It has no light directions yet.';
  const n = usableIndices(m).length;
  if (n < need) return `It has ${n} photos with a light direction, and needs ${need}.`;
  if (m.frameWidth !== first.frameWidth || m.frameHeight !== first.frameHeight || (m.setup && first.setup && !sameScale(m.setup, first.setup))) return 'It was taken with another zoom or photo size.';
  return null;
}

export const pieceName = (first, n) => `${first.replace(/, piece \d+$/, '')}, piece ${n}`;
export const canUseWhite = (m) => !!ledsOf(m) && lightsAreCurrent(m) && !!m.lightsFrom;

export function statusLine(m) {
  if (isRTIOnly(m) && m.rti) return `${m.joined ? `${m.joined.length} scans joined, ` : `${m.rti.basis.toUpperCase()} RTI, `}${m.rti.width} × ${m.rti.height}`;
  const parts = [`${m.white ? 'White sheet, ' : ''}${photoCount(m.frames.length)}`];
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
  if (m.pixelSizeMM > 0) return out((fw * m.pixelSizeMM) / 1000, isJoined(m) ? 'from the scans that were joined' : 'from the imported RTI');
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
