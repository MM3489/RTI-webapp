// Evens out the light of a scan, port of ios/RelightCam/Core/LightField.swift. An LED in a small dome lights
// the near side of the cloth more than the far side, so a photo is bright on one side and dark on the other, and
// the RTI shows that as a slope in the cloth and as uneven colour. A light field holds, for every photo, what each
// part of it must be multiplied by to look as if its light came from far away.
//
// There are two ways to know that:
// - a scan of a plain white sheet, which shows directly how each LED lights the picture;
// - the photos of the cloth itself. What the cloth looks like is the same in every photo, so the differences
//   between photos come from the light. A model of the dome (LEDs on a sphere, aimed at its middle, light that falls
//   off with the square of the distance) with four unknowns is fitted to them.
//
// Platform-neutral: `load(i, W, H)` returns { data: RGBA bytes } of photo i at that size.
// A light field: { cols, rows, gain: Float32Array[] (one grid per photo, rows from the top, for linear light),
//                  source: 'white' | 'photos' | 'even', dome: number[4] | null }

import { invert } from './basis.js';
import { DECODE, encodeSRGB } from './pallet.js';

const CELLS = 48, FINE = 6; // each cell is the average of 6 × 6 pixels
const LUMA = [0.2126, 0.7152, 0.0722].map((k) => Float32Array.from(DECODE, (v) => v * k));

const median = (v) => (v.length ? Float64Array.from(v).sort()[v.length >> 1] : 0);
const gridOf = ([w, h], cells) => [w, h].map((v) => Math.max(1, Math.round((v * cells) / Math.max(w, h))));

/** Average linear brightness in cols × rows cells of a photo of (6 · cols) × (6 · rows) pixels */
export function brightness(data, cols, rows) {
  const out = new Float32Array(cols * rows), [R, G, B] = LUMA, w = cols * FINE, h = rows * FINE;
  for (let y = 0, i = 0; y < h; y++) {
    const row = Math.floor(y / FINE) * cols;
    for (let x = 0; x < w; x++, i += 4) out[row + ((x / FINE) | 0)] += R[data[i]] + G[data[i + 1]] + B[data[i + 2]];
  }
  for (let i = 0; i < out.length; i++) out[i] /= FINE * FINE;
  return out;
}

async function measure(count, load, cols, rows, progress) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(brightness((await load(i, cols * FINE, rows * FINE)).data, cols, rows));
    progress((i + 1) / count);
  }
  return out;
}

function smooth(v, c, r) {
  const o = new Float32Array(v.length);
  for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) {
    let s = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(r - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(c - 1, x + 1); xx++) { s += v[yy * c + xx]; n++; }
    o[y * c + x] = s / n;
  }
  return o;
}

/** Gains that turn the light `e` (of a flat matt surface) into light from far away: brightness ∝ height of the LED */
function gains(e, lights, cols, rows, source, dome) {
  const centre = (rows >> 1) * cols + (cols >> 1), k = median(e.map((v, i) => v[centre] / Math.max(0.05, lights[i][2])));
  return { cols, rows, source, dome, gain: e.map((v, i) => { const want = k * Math.max(0.05, lights[i][2]); return v.map((c) => Math.min(8, Math.max(0.1, want / Math.max(c, 1e-5)))); }) };
}

// ---------- the dome, in units of the distance from its centre to its LEDs ----------
// [half the photo's long side, height of the centre above the cloth, middle of the dome in the photo x, y (−1…1, y up)]
const LOW = [0.03, -0.25, -0.6, -0.6], HIGH = [1.2, 0.55, 0.6, 0.6];
/** from the middle of the cloth to an LED at height z seen from there */
const reach = (q, z) => q[1] * z + Math.sqrt(Math.max(0.05, 1 - q[1] * q[1] * (1 - z * z)));

/** Direction from photo position (px, py), y up, to an LED that is in direction `d` seen from the middle */
export function directionAt(q, d, px, py) {
  const r = reach(q, d[2]), x = d[0] * r - (px - q[2]) * q[0], y = d[1] * r - (py - q[3]) * q[0], z = d[2] * r, l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Light on the cloth from an LED in direction `d` at photo position (px, py), y up */
function lightAt(q, d, px, py) {
  const r = reach(q, d[2]), lx = d[0] * r, ly = d[1] * r, lz = d[2] * r, x = lx - (px - q[2]) * q[0], y = ly - (py - q[3]) * q[0];
  const far = x * x + y * y + lz * lz, dist = Math.sqrt(far);
  return Math.max(1e-6, ((lz / dist) * Math.max(0.02, (x * lx + y * ly + lz * (lz - q[1])) / dist)) / far); // the LED looks at the centre of the dome
}

/** Centres of the cells: −1…1 along the long side, y up */
function positions(c, r) {
  const half = Math.max(c, r) / 2, out = [];
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) out.push([(i + 0.5 - c / 2) / half, (r / 2 - j - 0.5) / half]);
  return out;
}

/**
 * The dome that explains the brightness `e` (one grid per photo). Its first number is 0 when the light is even
 * already; null when the photos don't look like they were lit from a dome.
 */
export function fitDome(e, lights, cols, rows) {
  const K = e.length, n = cols * rows, at = positions(cols, rows);
  // logarithm of the brightness, where the photo is neither black nor clipped
  const m = new Float64Array(K * n), base = new Float64Array(K * n);
  for (let k = 0; k < K; k++) for (let i = 0; i < n; i++) if (e[k][i] > 0.0015 && e[k][i] < 0.95) { m[k * n + i] = Math.log(e[k][i]); base[k * n + i] = 1; }
  const used = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < K; k++) s += base[k * n + i]; if (s * 2 > K) used.push(i); }
  if (used.length <= n / 3) return null;

  /** Takes out what doesn't depend on the light's position: the cloth (the same in every photo) and the strength of each LED (the same all over a photo). */
  const centred = (o, w) => {
    for (let pass = 0; pass < 2; pass++) {
      for (const i of used) {
        let s = 0, t = 0;
        for (let q = i; q < K * n; q += n) { s += w[q] * o[q]; t += w[q]; }
        if (t > 0) { s /= t; for (let q = i; q < K * n; q += n) o[q] -= s; }
      }
      for (let k = 0; k < K; k++) {
        let s = 0, t = 0;
        for (const i of used) { s += w[k * n + i] * o[k * n + i]; t += w[k * n + i]; }
        if (t > 0) { s /= t; for (const i of used) o[k * n + i] -= s; }
      }
    }
    return o;
  };
  const rms = (r, w) => { let s = 0, t = 0; for (let i = 0; i < r.length; i++) { s += w[i] * r[i] * r[i]; t += w[i]; } return t > 0 ? Math.sqrt(s / t) : 0; };
  const residual = (q, w) => {
    const o = new Float64Array(K * n);
    for (let k = 0; k < K; k++) for (const i of used) o[k * n + i] = m[k * n + i] - Math.log(lightAt(q, lights[k], at[i][0], at[i][1]));
    return centred(o, w);
  };

  const before = rms(centred(m.slice(), base), base);
  if (before < 0.02) return [0, 0, 0, 0];
  let best = null;
  for (const start of [0.15, 0.45]) {
    let q = [start, 0.1, 0, 0], w = base.slice(), damp = 1e-3, r = residual(q, w), cost = rms(r, w);
    for (let step = 0; step < 24; step++) {
      if (step % 4 === 3) { // a shiny thread, a sphere or a shadow must not steer the fit
        const s = Math.max(0.02, 1.5 * rms(r, w));
        for (let i = 0; i < w.length; i++) w[i] = base[i] / (1 + (r[i] / s) ** 2);
        r = residual(q, w); cost = rms(r, w);
      }
      const jac = q.map((v, j) => { const p = [...q]; p[j] += 1e-3; const t = residual(p, w); for (let i = 0; i < t.length; i++) t[i] = (t[i] - r[i]) / 1e-3; return t; });
      const a = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), g = [0, 0, 0, 0];
      for (let x = 0; x < 4; x++) {
        for (let i = 0; i < w.length; i++) g[x] -= w[i] * jac[x][i] * r[i];
        for (let y = 0; y <= x; y++) { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * jac[x][i] * jac[y][i]; a[x][y] = a[y][x] = s; }
      }
      let moved = false;
      for (let k = 0; k < 5; k++) {
        const inv = invert(a.map((row, x) => row.map((v, y) => (x === y ? v * (1 + damp) + 1e-9 : v))));
        if (!inv) break;
        const p = q.map((v, x) => Math.min(HIGH[x], Math.max(LOW[x], v + inv[x].reduce((s, z, y) => s + z * g[y], 0)))), t = residual(p, w), c = rms(t, w);
        if (c < cost) { moved = cost - c > 1e-6; q = p; r = t; cost = c; damp = Math.max(1e-7, damp / 4); break; }
        damp *= 6;
      }
      if (!moved && step % 4 !== 2 && step > 8) break;
    }
    const c = rms(residual(q, base), base);
    if (!best || c < best.c) best = { c, q };
  }
  // it must explain most of the differences, with a dome that is possible
  return best.c < 0.6 * before && !best.q.some((v, i) => v <= LOW[i] + 1e-4 || v >= HIGH[i] - 1e-4) ? best.q : null;
}

/** `load(i, …)`: the photo of the white sheet under the same LED as photo i, `lights[i]` that LED's direction; size: [w, h] of the photos */
export async function lightFromWhite(load, lights, size, progress = () => {}) {
  const [c, r] = gridOf(size, CELLS), raw = await measure(lights.length, load, c, r, progress);
  const clipped = raw.reduce((s, v) => s + v.reduce((t, x) => t + (x > 0.96), 0), 0);
  if (clipped > 0.02 * c * r * raw.length) throw new Error('The white sheet is overexposed. Scan it again with less brightness.');
  if (median(raw.map((v) => v[(r >> 1) * c + (c >> 1)])) <= 0.004) throw new Error('The photos of the white sheet are too dark.');
  const e = raw.map((v) => smooth(v, c, r));
  return gains(e, lights, c, r, 'white', fitDome(e, lights, c, r));
}

/** How the LEDs light the picture, from the photos of the cloth alone; null when they don't show it */
export async function lightFromPhotos(load, lights, size, progress = () => {}) {
  if (lights.length < 8) return null;
  const [c, r] = gridOf(size, 24), dome = fitDome(await measure(lights.length, load, c, r, progress), lights, c, r);
  if (!dome) return null;
  if (dome[0] === 0) return { cols: 1, rows: 1, source: 'even', dome: null, gain: lights.map(() => Float32Array.of(1)) };
  const [C, R] = gridOf(size, CELLS), at = positions(C, R);
  return gains(lights.map((l) => Float32Array.from(at, ([x, y]) => lightAt(dome, l, x, y))), lights, C, R, 'photos', dome);
}

/** The best correction there is for these photos, and one line that says which: { light, note } */
export async function evenLight({ load, lights, size, white, progress }) {
  let problem = '';
  if (white) {
    try { return { light: await lightFromWhite(white, lights, size, progress), note: 'Light evened out with your white sheet.' }; } catch (e) { problem = `${e.message} `; }
  }
  const light = await lightFromPhotos(load, lights, size, progress);
  if (!light) return { light, note: `${problem}The light could not be evened out: these photos don’t show clearly how it falls.` };
  return { light, note: problem + (light.source === 'even' ? 'The light was even already.' : 'Light evened out, worked out from the photos.') };
}

// ---------- using it ----------
const STEPS = 4096, TOP = 8; // the table goes to 4 × white: evened out, a spot can be brighter than the photo could hold
let encodeTable = null;

/**
 * Reads whole photos with the colour fit of the pallet and the light field, both optional. The result is a function
 * (rgba, W, H, photo, planes, linear) that fills planes r, g, b with sRGB 0…1, or with linear light.
 */
export function photoReader(colour, light) {
  const tone = colour?.tone ?? 1, m = Float32Array.from(colour ? colour.matrix.flat() : [1, 0, 0, 0, 1, 0, 0, 0, 1]), plain = !colour;
  const dec = Float32Array.from(DECODE, (v) => v ** tone);
  encodeTable ??= Float32Array.from({ length: STEPS * TOP + 2 }, (_, i) => encodeSRGB(i / STEPS));
  const enc = encodeTable, limit = light ? TOP : 1, last = limit * STEPS;
  return (rgba, W, H, photo, planes, linear = false) => {
    const cols = light?.cols ?? 1, rows = light?.rows ?? 1, g = light ? (tone === 1 ? light.gain[photo] : light.gain[photo].map((v) => v ** tone)) : null;
    const [pr, pg, pb] = planes, line = new Float32Array(cols + 1).fill(1), across = new Float32Array(W).fill(1);
    const put = (p, i, v) => {
      if (linear) { p[i] = v > 0 ? v : 0; return; }
      const x = v <= 0 ? 0 : v >= limit ? last : v * STEPS, j = x | 0;
      p[i] = enc[j] + (enc[j + 1] - enc[j]) * (x - j);
    };
    for (let y = 0, i = 0, o = 0; y < H; y++) {
      if (g) {
        const p = Math.max(0, Math.min(rows - 1, ((y + 0.5) / H) * rows - 0.5)), j = Math.min(p | 0, Math.max(0, rows - 2)), t = p - j, k = Math.min(j + 1, rows - 1);
        for (let c = 0; c < cols; c++) line[c] = g[j * cols + c] + (g[k * cols + c] - g[j * cols + c]) * t;
        line[cols] = line[cols - 1];
        for (let x = 0; x < W; x++) { const q = Math.max(0, Math.min(cols - 1, ((x + 0.5) / W) * cols - 0.5)), c = Math.min(q | 0, Math.max(0, cols - 2)); across[x] = line[c] + (line[c + 1] - line[c]) * (q - c); }
      }
      for (let x = 0; x < W; x++, i++, o += 4) {
        const f = across[x], r = dec[rgba[o]] * f, gr = dec[rgba[o + 1]] * f, b = dec[rgba[o + 2]] * f;
        if (plain) { put(pr, i, r); put(pg, i, gr); put(pb, i, b); } else {
          put(pr, i, m[0] * r + m[1] * gr + m[2] * b);
          put(pg, i, m[3] * r + m[4] * gr + m[5] * b);
          put(pb, i, m[6] * r + m[7] * gr + m[8] * b);
        }
      }
    }
  };
}
