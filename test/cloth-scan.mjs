// Made-up photos of a cloth under the 60-LED dome, like ios/tools/join_test.swift of the iPhone app: a small dome
// lights the photo unevenly, and the cloth is moved, turned a little and stretched between scans.
import { readFileSync } from 'node:fs';
import { parseLP } from '../lib/lp.js';
import { encodeSRGB } from '../lib/pallet.js';
import { blur } from '../lib/join.js';

export const leds = parseLP(readFileSync('assets/dome-60.lp', 'utf8'), 'dome').directions;
// photo: 200 mm wide, held upright; dome: LEDs 175 mm from its centre, which is 38 mm above the cloth
export const W = 576, H = 768, MM = 200 / W;
const R = 175, UP = 38, CW = 1840, CH = 1410;

function noise(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
}
const table = Uint8Array.from({ length: 4097 }, (_, i) => Math.round(encodeSRGB(i / 4096) * 255));

/** A cloth of 640 × 490 mm: brightness and slope at every 0.35 mm. kind: motif, repeating or plain */
export function cloth(kind, seed) {
  const r = noise(seed), n = CW * CH, albedo = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n);
  const field = (radius, amount) => { const v = blur(Float32Array.from({ length: n }, r), CW, CH, radius); let s = 0; for (const x of v) s += x * x; const k = amount / Math.sqrt(s / n); return v.map((x) => x * k); };
  // yarns 1.4 mm apart, not quite straight and not all as bright
  const wx = field(24, 0.25), wy = field(24, 0.25), uneven = field(5, 0.05), shape = kind === 'motif' ? field(36, 1) : null;
  const yarn = (m) => { const v = Float32Array.from({ length: m }, () => r() * 0.09); for (let i = 0; i < m; i++) v[i] = v[i - (i % 4)]; return v; }, warp = yarn(CW), weft = yarn(CH);
  for (let y = 0, i = 0; y < CH; y++) for (let x = 0; x < CW; x++, i++) {
    const X = x * MM, Y = y * MM, a = (2 * Math.PI * (X + wx[i])) / 1.4, b = (2 * Math.PI * (Y + wy[i])) / 1.4;
    nx[i] = 0.22 * Math.cos(a) * Math.sin(b);
    ny[i] = 0.22 * Math.sin(a) * Math.cos(b);
    const dark = kind === 'motif' ? shape[i] > 0.3 : kind === 'repeating' && Math.sin((2 * Math.PI * X) / 30) * Math.sin((2 * Math.PI * Y) / 30) > 0.3;
    albedo[i] = Math.max(0.03, 0.42 * (1 + warp[x] + weft[y] + uneven[i]) * (dark ? 0.55 : 1));
  }
  return { albedo, nx, ny };
}

/** Place of photo pixel (x, y) on the cloth, in cloth pixels. pose: { x, y, a, stretch } */
export function onCloth(p, x, y) {
  const u = x - W / 2, v = y - H / 2;
  return [p.x + Math.cos(p.a) * u - Math.sin(p.a) * v + (p.stretch / MM) * Math.sin(v / 130 + p.x), p.y + Math.sin(p.a) * u + Math.cos(p.a) * v + (p.stretch / MM) * Math.cos(u / 110 + p.y)];
}
export const albedoAt = (c, [x, y]) => c.albedo[Math.max(0, Math.min(CH - 1, Math.floor(y))) * CW + Math.max(0, Math.min(CW - 1, Math.floor(x)))];

/** One photo per LED, as a loader for light.js and join.js. Without a cloth: a white sheet. */
export function photos(c, p, seed, exposure = 1) {
  const A = new Float32Array(W * H).fill(0.44), X = new Float32Array(W * H), Y = new Float32Array(W * H);
  if (c) for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const [gx, gy] = onCloth(p, x + 0.5, y + 0.5), px = gx - 0.5, py = gy - 0.5, ix = Math.floor(px), iy = Math.floor(py), tx = px - ix, ty = py - iy, k = iy * CW + ix;
    const mix = (v) => (v[k] * (1 - tx) + v[k + 1] * tx) * (1 - ty) + (v[k + CW] * (1 - tx) + v[k + CW + 1] * tx) * ty, a = mix(c.nx), b = mix(c.ny);
    A[i] = mix(c.albedo);
    X[i] = Math.cos(p.a) * a + Math.sin(p.a) * b;
    Y[i] = Math.sin(p.a) * a - Math.cos(p.a) * b; // slope in the photo, y up
  }
  const made = leds.map((d, n) => {
    const rnd = noise(seed + n * 977), r = UP * d[2] + Math.sqrt(R * R - UP * UP * (1 - d[2] * d[2])), [lx, ly, lz] = d.map((v) => v * r), px = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const vx = lx - (x + 0.5 - W / 2) * MM, vy = ly + (y + 0.5 - H / 2) * MM, q = vx * vx + vy * vy + lz * lz, dist = Math.sqrt(q);
      const facing = Math.max(0, (vx * lx + vy * ly + lz * (lz - UP)) / dist / R), shade = Math.max(0, (X[i] * vx + Y[i] * vy + lz) / dist / Math.sqrt(1 + X[i] * X[i] + Y[i] * Y[i]));
      const b = table[(Math.max(0, Math.min(1, (A[i] * shade * facing * R * R * exposure) / q + rnd() * 0.003)) * 4096) | 0];
      px[i * 4] = b; px[i * 4 + 1] = b * 0.94; px[i * 4 + 2] = b * 0.85;
    }
    return px;
  });
  return async (i, w, h) => ({ data: w === W && h === H ? made[i] : shrink(made[i], w, h) });
}

function shrink(px, w, h) {
  const o = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x * W) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w)), y0 = Math.floor((y * H) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
    for (let c = 0; c < 3; c++) { let s = 0; for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) s += px[(v * W + u) * 4 + c]; o[(y * w + x) * 4 + c] = s / ((x1 - x0) * (y1 - y0)); }
  }
  return o;
}

/** Distance in mm between where the join puts points of the cloth in both scans, as the cloth really lay (90 % are closer) */
export function apart(m, a, b) {
  const place = (p, [x, y]) => onCloth(p, x * W + W / 2, y * W + H / 2);
  return m.pa.map((p, i) => { const u = place(a, p), v = place(b, m.pb[i]); return Math.hypot(u[0] - v[0], u[1] - v[1]) * MM; }).sort((x, y) => x - y)[Math.floor(m.pa.length * 0.9)];
}
