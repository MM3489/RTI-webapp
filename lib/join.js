// Joins scans of a cloth that is larger than the dome into one RTI, port of ios/RelightCam/Core/ScanJoin.swift. The
// cloth is moved a little between scans, so that neighbouring scans share a strip. Per pair of neighbours the strip is
// found and matched (`match`), then all scans get their place together (`solve`), and the RTI coefficients are put
// into one picture (`joinScans`).
//
// Lengths are in widths of a photo, from its middle, x to the right and y down; points are [x, y]. A pose { a, x, y }
// says where a scan lies in the joined picture: a point c of the picture is at rot(a) · (c − (x, y)) in the scan.
//
// Platform-neutral. A scan: { name, size: [w, h], lights: [x, y, z][], load(i, W, H) → { data }, light, colour,
//                             previous: index of the scan it was laid against, moved: 'left' | … | undefined }

import { BASES, invert, pseudoInverse } from './basis.js';
import { encodeSRGB } from './pallet.js';
import { directionAt, photoReader } from './light.js';
import { fitPhotos, quantise, normalPicture, rtiInfo } from './builder.js';

const RAD = Math.PI / 180, CELL = 16;

/** The ways the cloth can be moved between two scans */
export const MOVES = ['left', 'right', 'up', 'down'];
/** The middle 80 % of a photo is used, and neighbours share about a third of that. */
const STEP = 0.56;
/** Where a scan lies in the photo of the one before when the cloth was moved this way; ratio: height / width */
export const shift = (moved, ratio) => ({ left: [STEP, 0], right: [-STEP, 0], up: [0, STEP * ratio], down: [0, -STEP * ratio] })[moved];

const turn = ([x, y], a) => { const c = Math.cos(a), s = Math.sin(a); return [c * x - s * y, s * x + c * y]; };
export const toScan = (p, [x, y]) => turn([x - p.x, y - p.y], p.a);
export const toPicture = (p, at) => { const t = turn(at, -p.a); return [t[0] + p.x, t[1] + p.y]; };
/** where scan `o` lies in the photo of scan `p` */
export const relative = (p, o) => { const t = turn([o.x - p.x, o.y - p.y], p.a); return { a: o.a - p.a, x: t[0], y: t[1] }; };
/** the pose of a scan that lies at `r` in the photo of scan `p` */
export const placing = (p, r) => { const t = turn([r.x, r.y], -p.a); return { a: p.a + r.a, x: p.x + t[0], y: p.y + t[1] }; };
/** Light directions (x right, y up) as seen in the joined picture, for a scan that was turned */
export const turned = (lights, a) => lights.map(([x, y, z]) => [...turn([x, y], a), z]);

// ---------- small pictures to match with ----------

/** Three box blurs in a row: close to a Gaussian */
export function blur(v, w, h, r) {
  const a = Float32Array.from(v), b = new Float32Array(v.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let s = 0, n = 0;
      for (let x = 0; x < Math.min(r, w); x++) { s += a[row + x]; n++; }
      for (let x = 0; x < w; x++) {
        if (x + r < w) { s += a[row + x + r]; n++; }
        if (x - r - 1 >= 0) { s -= a[row + x - r - 1]; n--; }
        b[row + x] = s / n;
      }
    }
    const s = new Float64Array(w); // column by column, but a row at a time
    let n = 0;
    const add = (y, k) => { n += k; for (let x = 0, i = y * w; x < w; x++, i++) s[x] += k * b[i]; };
    for (let y = 0; y < Math.min(r, h); y++) add(y, 1);
    for (let y = 0; y < h; y++) {
      if (y + r < h) add(y + r, 1);
      if (y - r - 1 >= 0) add(y - r - 1, -1);
      for (let x = 0, i = y * w; x < w; x++, i++) a[i] = s[x] / n;
    }
  }
  return a;
}

/**
 * What matching needs of a scan: { w, h, detail (how light or dark the cloth itself is, without the slow changes),
 * cols, rows, level (blurred red, green and blue) }.
 */
export async function mapOf(scan, width = 1024, progress = () => {}) {
  const [fw, fh] = scan.size, w = Math.min(width, fw), h = Math.max(1, Math.round((fh * w) / fw)), n = w * h, N = scan.lights.length;
  const used = []; // about 20 photos, from all around
  for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 20))) used.push(i);
  // Per cell of the photo: how to work out the cloth's own brightness and slope from the photos. Each LED is in a
  // slightly different direction for each cell.
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL), qc = Math.ceil(w / CELL), qr = Math.ceil(h / CELL), half = Math.max(w, h) / 2, dome = scan.light?.dome;
  const Q = used.map(() => new Float32Array(3 * qc * qr));
  for (let q = 0; q < qc * qr; q++) {
    const x = ((q % qc) * CELL + CELL / 2 - w / 2) / half, y = (h / 2 - Math.floor(q / qc) * CELL - CELL / 2) / half;
    const inv = pseudoInverse(used.map((i) => {
      const l = scan.lights[i];
      if (!dome) return l;
      const d = directionAt(dome, l, x, y), k = l[2] / Math.max(0.05, d[2]); // the light correction already made up for how steeply the light falls here
      return d.map((v) => v * k);
    }), 1e-4);
    if (!inv) throw new Error(`The light directions of “${scan.name}” are all alike.`);
    used.forEach((_, u) => { for (let c = 0; c < 3; c++) Q[u][q * 3 + c] = inv[c][u]; });
  }
  const read = photoReader(scan.colour, scan.light), planes = [0, 1, 2].map(() => new Float32Array(n)), sum = [0, 1, 2].map(() => new Float32Array(n)), slope = [0, 1, 2].map(() => new Float32Array(n));
  for (const [u, i] of used.entries()) {
    read((await scan.load(i, w, h)).data, w, h, i, planes, true);
    const [r, g, b] = planes, [sr, sg, sb] = sum, [sx, sy, sz] = slope, U = Q[u];
    for (let y = 0, j = 0; y < h; y++) {
      const row = Math.floor(y / CELL) * qc;
      for (let x = 0; x < w; x++, j++) {
        const q = (row + ((x / CELL) | 0)) * 3, v = 0.299 * r[j] + 0.587 * g[j] + 0.114 * b[j];
        sr[j] += r[j]; sg[j] += g[j]; sb[j] += b[j];
        sx[j] += U[q] * v; sy[j] += U[q + 1] * v; sz[j] += U[q + 2] * v;
      }
    }
    progress((u + 1) / used.length);
  }
  // The plain average won't do: the light comes from the other side when the same strip lies at the other edge of the
  // photo, and the threads then seem to have moved.
  const detail = new Float32Array(n), [sx, sy, sz] = slope;
  for (let i = 0; i < n; i++) detail[i] = Math.log(Math.max(1e-3, Math.sqrt(sx[i] * sx[i] + sy[i] * sy[i] + sz[i] * sz[i])));
  const slow = blur(detail, w, h, Math.max(2, Math.floor(w / 48)));
  for (let i = 0; i < n; i++) detail[i] -= slow[i];
  const level = sum.map((s) => Float32Array.from({ length: cols * rows }, (_, q) => {
    let t = 0;
    const x0 = (q % cols) * CELL, y0 = Math.floor(q / cols) * CELL;
    for (let y = y0; y < y0 + CELL; y++) for (let x = x0; x < x0 + CELL; x++) t += s[y * w + x];
    return encodeSRGB(t / used.length / (CELL * CELL));
  }));
  return { w, h, detail, cols, rows, level };
}

// ---------- matching two scans ----------
// Quality of a match (0…1). On made-up cloth the right place gives 0.9 or more, and a wrong one on plain weave at most 0.32.
const WEAK = 0.55, WRONG = 0.35;

/**
 * Finds scan b in the photo of scan a. `near`: about where it should be. Of several places that fit equally well (a
 * pattern that repeats) the one closest to `near` wins. `used`: the middle part of the photos that counts.
 * Returns { quality (0…1), pa, pb (the same points of the cloth in both scans), pose }, or null.
 */
export function match(a, b, near, used, range = 0.2, turning = 6 * RAD) {
  if (a.w !== b.w || a.h !== b.h) return null;
  const c = coarse(a, b, near, used, range, turning);
  if (!c || c.score <= 0.2) return null;
  let { pose } = c, pa, pb, tried;
  for (const [half, rad, step] of [[24, 11, 2], [20, 4, 1]]) {
    [pa, pb, tried] = patches(a, b, pose, used, half, rad, step);
    if (pa.length < 8) return null;
    let keep = pa.map((_, i) => i);
    for (let k = 0; k < 8; k++) {
      pose = rigid(keep.map((i) => pa[i]), keep.map((i) => pb[i]));
      const d = pa.map((p, i) => { const q = toScan(pose, p); return Math.hypot(pb[i][0] - q[0], pb[i][1] - q[1]); });
      const mid = keep.map((i) => d[i]).sort((x, y) => x - y)[keep.length >> 1], next = d.flatMap((v, i) => (v < Math.max(3 * mid, 1.5 / a.w) ? [i] : []));
      if (next.length < 8 || next.join() === keep.join()) break;
      keep = next;
    }
    pa = keep.map((i) => pa[i]);
    pb = keep.map((i) => pb[i]);
  }
  const quality = (c.score * pa.length) / tried; // how alike, and how many of the squares agree
  return pa.length >= 10 && quality > WRONG ? { quality, pa, pb, pose } : null;
}

/** Value between four pixels of `v`, w wide */
function between(v, w, h, x, y) {
  const ix = Math.max(0, Math.min(w - 2, x | 0)), iy = Math.max(0, Math.min(h - 2, y | 0)), i = iy * w + ix, tx = x - ix, ty = y - iy;
  const top = v[i] + (v[i + 1] - v[i]) * tx, low = v[i + w] + (v[i + w + 1] - v[i + w]) * tx;
  return top + (low - top) * ty;
}

function smaller(m, f, w, h) {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h * f; y++) { const row = Math.floor(y / f) * w; for (let x = 0; x < w * f; x++) o[row + ((x / f) | 0)] += m.detail[y * m.w + x]; }
  return o.map((v) => v / (f * f));
}

/** Best turn and movement on small pictures (about 190 pixels wide), by comparing them at every place near the expected one */
function coarse(a, b, near, used, range, turning) {
  const f = Math.max(1, Math.floor(a.w / 192)), w = Math.floor(a.w / f), h = Math.floor(a.h / f), A = smaller(a, f, w, h), B = smaller(b, f, w, h);
  const ux = Math.floor((used * w) / 2), uy = Math.floor((used * h) / 2), R = Math.max(2, Math.floor(range * w)), nx = Math.round(near.x * w), ny = Math.round(near.y * w);
  const steps = Math.max(1, Math.round(turning / RAD)), hw = w >> 1, hh = h >> 1;
  // the strip that both should share: less than half of it means that it isn't the right place
  const share = (Math.max(0, 2 * ux - Math.abs(nx)) * Math.max(0, 2 * uy - Math.abs(ny))) / 4;
  if (share <= 100) return null;
  const S = Math.floor(Math.hypot(ux, uy)) + 2, sw = 2 * S + 1, T = new Float32Array(sw * sw);
  let best = null;
  const attempt = (angle) => {
    // b turned back, on a larger canvas around its middle
    const ca = Math.cos(angle), sa = Math.sin(angle);
    T.fill(NaN);
    for (let y = -S; y <= S; y++) for (let x = -S; x <= S; x++) {
      const px = ca * x - sa * y, py = sa * x + ca * y;
      if (Math.abs(px) <= ux && Math.abs(py) <= uy) T[(y + S) * sw + x + S] = between(B, w, h, px + w / 2 - 0.5, py + h / 2 - 0.5);
    }
    for (let dy = ny - R; dy <= ny + R; dy++) for (let dx = nx - R; dx <= nx + R; dx++) {
      const y0 = Math.max(-uy, dy - S), y1 = Math.min(uy - 1, dy + S), x0 = Math.max(-ux, dx - S), x1 = Math.min(ux - 1, dx + S);
      if (y0 > y1 || x0 > x1) continue;
      let n = 0, s1 = 0, s2 = 0, s11 = 0, s22 = 0, s12 = 0;
      for (let y = y0; y <= y1; y += 2) { // one in four pixels, like the black fields of a draughtboard
        const ra = (y + hh) * w + hw, rb = (y - dy + S) * sw + S - dx;
        for (let x = x0 + (((y - y0) % 4) >> 1); x <= x1; x += 2) {
          const v = T[rb + x];
          if (v === v) { const u = A[ra + x]; n++; s1 += u; s2 += v; s11 += u * u; s22 += v * v; s12 += u * v; }
        }
      }
      if (n < 0.45 * share) continue;
      const va = s11 - (s1 * s1) / n, vb = s22 - (s2 * s2) / n;
      if (va <= 1e-9 || vb <= 1e-9) continue;
      const score = (s12 - (s1 * s2) / n) / Math.sqrt(va * vb), worth = score - (0.06 * ((dx - nx) ** 2 + (dy - ny) ** 2)) / (R * R);
      if (!best || worth > best.worth) best = { worth, score, pose: { a: angle, x: (dx + 0.5) / w, y: (dy + 0.5) / w } };
    }
  };
  for (let q = -steps; q <= steps; q++) attempt(near.a + q * RAD); // every degree, then half a degree to both sides
  if (best) { const mid = best.pose.a; attempt(mid - RAD / 2); attempt(mid + RAD / 2); }
  return best;
}

/** Looks up small squares of a in b, near where `pose` puts them */
function patches(a, b, pose, used, half, rad, step) {
  const { w, h } = a, cx = w / 2, cy = h / 2, gap = Math.max(12, w / 38), margin = (half + rad) * 1.15 + 2;
  let at = [];
  for (let j = -40; j <= 40; j++) for (let i = -40; i <= 40; i++) {
    const p = [i * gap, j * gap];
    if (Math.abs(p[0]) > Math.min(used * cx - half, cx - half - 2) || Math.abs(p[1]) > Math.min(used * cy - half, cy - half - 2)) continue;
    const q = toScan(pose, [p[0] / w, p[1] / w]);
    if (Math.abs(q[0] * w) <= Math.min(used * cx, cx - margin) && Math.abs(q[1] * w) <= Math.min(used * cy, cy - margin)) at.push(p);
  }
  if (at.length > 260) at = Array.from({ length: 260 }, (_, k) => at[Math.floor((k * at.length) / 260)]);
  const ok = at.map((p) => lookUp(p, a, b, pose, half, rad, step)).filter(Boolean);
  return [ok.map((o) => o[0]), ok.map((o) => o[1]), at.length];
}

/** One square of a around `at` (pixels from the middle): the same point of the cloth in a and in b, or null if it isn't clear */
function lookUp(at, a, b, pose, half, rad, step) {
  const { w, h } = a, cx = w / 2, cy = h / 2, side = (2 * half) / step + 1, out = half + rad, span = 2 * out + 1, ca = Math.cos(pose.a), sa = Math.sin(pose.a);
  // the middle of pixel i is at i + 0.5 − width / 2
  const ax = Math.round(at[0] + cx - 0.5), ay = Math.round(at[1] + cy - 0.5), p = [(ax + 0.5 - cx) / w, (ay + 0.5 - cy) / w], q = toScan(pose, p), qx = q[0] * w + cx - 0.5, qy = q[1] * w + cy - 0.5;
  // b around the expected place, turned like a
  const patch = new Float32Array(span * span);
  for (let y = -out, i = 0; y <= out; y++) for (let x = -out; x <= out; x++, i++) patch[i] = between(b.detail, w, h, qx + ca * x - sa * y, qy + sa * x + ca * y);
  const ref = new Float32Array(side * side), count = side * side;
  let mean = 0, va = 0;
  for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) mean += ref[i] = a.detail[(ay - half + y * step) * w + ax - half + x * step];
  mean /= count;
  for (let i = 0; i < count; i++) { ref[i] -= mean; va += ref[i] * ref[i]; }
  if (va < 1e-6) return null;
  const R = 2 * rad + 1, score = new Float32Array(R * R);
  let best = 0;
  for (let oy = 0; oy < R; oy++) for (let ox = 0; ox < R; ox++) {
    let s = 0, ss = 0, c = 0;
    for (let y = 0, i = 0; y < side; y++) for (let x = 0, k = (oy + y * step) * span + ox; x < side; x++, i++, k += step) { const v = patch[k]; s += v; ss += v * v; c += v * ref[i]; }
    const vb = ss - (s * s) / count, k = oy * R + ox;
    score[k] = vb > 1e-6 ? c / Math.sqrt(va * vb) : -1;
    if (score[k] > score[best]) best = k;
  }
  const bx = best % R, by = Math.floor(best / R);
  if (score[best] <= 0.4 || bx === 0 || by === 0 || bx === R - 1 || by === R - 1) return null;
  const peak = (l, c, r) => { const d = l - 2 * c + r; return d < -1e-9 ? (0.5 * (l - r)) / d : 0; };
  const t = turn([bx - rad + peak(score[best - 1], score[best], score[best + 1]), by - rad + peak(score[best - R], score[best], score[best + R])], pose.a);
  return [p, [q[0] + t[0] / w, q[1] + t[1] / w]];
}

/** The turn and movement that bring points `a` onto points `b` best */
function rigid(a, b) {
  const mean = (v) => [0, 1].map((k) => v.reduce((s, p) => s + p[k], 0) / v.length), ma = mean(a), mb = mean(b);
  let s = 0, c = 0;
  for (let i = 0; i < a.length; i++) {
    const ux = a[i][0] - ma[0], uy = a[i][1] - ma[1], vx = b[i][0] - mb[0], vy = b[i][1] - mb[1];
    c += ux * vx + uy * vy;
    s += ux * vy - uy * vx;
  }
  const angle = Math.atan2(s, c), t = turn(mb, -angle);
  return { a: angle, x: ma[0] - t[0], y: ma[1] - t[1] };
}

// ---------- a place for every scan ----------

/** Places all scans together, so that small errors don't add up along the row. The first scan stays where it is. */
export function solve(start, matches) {
  const pose = start.map((p) => ({ ...p })), n = 3 * (start.length - 1);
  if (!n) return pose;
  // change of rot(−angle) · p with the angle
  const turnBy = ([x, y], a) => [Math.cos(a) * y - Math.sin(a) * x, -Math.cos(a) * x - Math.sin(a) * y];
  for (let pass = 0; pass < 8; pass++) {
    const a = Array.from({ length: n }, () => new Array(n).fill(0)), g = new Array(n).fill(0);
    for (const m of matches) m.pa.forEach((p, k) => {
      const A = pose[m.a], B = pose[m.b], q = m.pb[k], u = toPicture(A, p), v = toPicture(B, q), e = [u[0] - v[0], u[1] - v[1]], row = [];
      // how the two places move with each unknown
      if (m.a > 0) { const i = 3 * (m.a - 1); row.push([i, turnBy(p, A.a)], [i + 1, [1, 0]], [i + 2, [0, 1]]); }
      if (m.b > 0) { const i = 3 * (m.b - 1), d = turnBy(q, B.a); row.push([i, [-d[0], -d[1]]], [i + 1, [-1, 0]], [i + 2, [0, -1]]); }
      for (const [i, s] of row) {
        g[i] -= s[0] * e[0] + s[1] * e[1];
        for (const [j, t] of row) a[i][j] += s[0] * t[0] + s[1] * t[1];
      }
    });
    for (let i = 0; i < n; i++) a[i][i] += 1e-9;
    const inv = invert(a);
    if (!inv) break;
    inv.forEach((row, i) => { pose[Math.floor(i / 3) + 1]['axy'[i % 3]] += row.reduce((s, v, j) => s + v * g[j], 0); });
  }
  return pose;
}

const noFit = (a, b) => new Error(`“${b}” doesn’t fit on “${a}”. They must share about a third of the picture, and the cloth must lie flat in both. Scan that piece again, or check which way the cloth moved.`);

/**
 * Matches every scan with the one it was laid against, and with any other scan that it turns out to touch. Without
 * `moved`, all four ways are tried, and other scans too when the answer isn't clear.
 * Returns { poses, matches, moved, previous (for each scan, as given or as found), doubts: [{ scan, why: 'weak' | 'repeats' }] }.
 */
export function place(maps, scans, used, progress = () => {}) {
  const poses = [{ a: 0, x: 0, y: 0 }], matches = [], ratio = maps[0].h / maps[0].w, moved = [undefined], previous = [undefined], doubts = [];
  for (let i = 1; i < scans.length; i++) {
    if (maps[i].w !== maps[0].w || maps[i].h !== maps[0].h) throw new Error(`“${scans[i].name}” was taken with another zoom or photo size. All pieces need the same zoom.`);
    const j = scans[i].previous ?? i - 1, against = scans[i].moved ? [j] : [j, ...Array.from({ length: i }, (_, k) => k).filter((k) => k !== j)], ways = scans[i].moved ? [scans[i].moved] : MOVES;
    let found = [], clear = false;
    for (const k of against) {
      for (const [q, way] of ways.entries()) {
        progress((i - 1 + q / ways.length) / (scans.length - 1));
        const [x, y] = shift(way, ratio), m = match(maps[k], maps[i], { a: 0, x, y }, used);
        if (m) found.push({ ...m, a: k, b: i, way });
      }
      found = found.sort((p, q) => q.quality - p.quality).slice(0, 2);
      clear = found[0]?.quality > WEAK && !(found[1]?.quality > 0.8 * found[0].quality);
      if (clear) break;
    }
    const best = found[0];
    if (!best) throw noFit(scans[j].name, scans[i].name);
    if (!clear) doubts.push({ scan: i, why: best.quality > WEAK ? 'repeats' : 'weak' });
    matches.push(best);
    moved.push(best.way);
    previous.push(best.a);
    poses.push(placing(poses[best.a], best.pose));
  }
  const first = solve(poses, matches);
  for (let i = 0; i < scans.length; i++) for (let j = i + 1; j < scans.length; j++) {
    if (matches.some((m) => m.a === i && m.b === j)) continue;
    const near = relative(first[i], first[j]), share = (Math.max(0, used - Math.abs(near.x)) * Math.max(0, used * ratio - Math.abs(near.y))) / (used * used * ratio);
    const m = share > 0.08 && match(maps[i], maps[j], near, used, 0.05, 1.5 * RAD);
    if (m) matches.push({ ...m, a: i, b: j });
  }
  return { poses: solve(first, matches), matches, moved, previous, doubts };
}

/**
 * Cloth stretches a little when it is moved. After placing the scans the threads can still be a fraction of a
 * millimetre apart; each scan is bent halfway towards its neighbour, only near the shared strip.
 * Per scan a grid of BENDS × BENDS movements over the photo.
 */
const BENDS = 33;
function bends(poses, matches, height) {
  return poses.map((_, i) => {
    const at = [], move = [], d = new Float64Array(2 * BENDS * BENDS), s = 2 * 0.05 * 0.05;
    for (const m of matches) if (m.a === i || m.b === i) m.pa.forEach((p, k) => {
      const ca = toPicture(poses[m.a], p), cb = toPicture(poses[m.b], m.pb[k]), sign = m.a === i ? 0.5 : -0.5;
      at.push(m.a === i ? p : m.pb[k]);
      move.push([sign * (cb[0] - ca[0]), sign * (cb[1] - ca[1])]);
    });
    if (at.length) for (let y = 0; y < BENDS; y++) for (let x = 0; x < BENDS; x++) {
      const px = x / (BENDS - 1) - 0.5, py = (y / (BENDS - 1) - 0.5) * height;
      let tx = 0, ty = 0, w = 0.6;
      for (let q = 0; q < at.length; q++) { const k = Math.exp(-((px - at[q][0]) ** 2 + (py - at[q][1]) ** 2) / s); tx += k * move[q][0]; ty += k * move[q][1]; w += k; }
      d[2 * (y * BENDS + x)] = tx / w;
      d[2 * (y * BENDS + x) + 1] = ty / w;
    }
    return d;
  });
}

/** Factors per scan and colour that make the shared strips equally bright */
function levels(maps, matches) {
  const n = maps.length, out = maps.map(() => [1, 1, 1]);
  const value = (m, [x, y], c) => m.level[c][Math.max(0, Math.min(m.rows - 1, Math.floor((y * m.w + m.h / 2) / CELL))) * m.cols + Math.max(0, Math.min(m.cols - 1, Math.floor(((x + 0.5) * m.w) / CELL)))];
  for (let c = 0; c < 3; c++) {
    // logarithms; their average stays 0
    const a = Array.from({ length: n }, () => new Array(n).fill(1e-3)), g = new Array(n).fill(0);
    for (const m of matches) {
      const r = m.pa.map((p, k) => Math.log(Math.max(1e-3, value(maps[m.a], p, c)) / Math.max(1e-3, value(maps[m.b], m.pb[k], c)))).sort((x, y) => x - y), d = r[r.length >> 1];
      a[m.a][m.a]++; a[m.b][m.b]++; a[m.a][m.b]--; a[m.b][m.a]--;
      g[m.a] -= d; g[m.b] += d;
    }
    const inv = invert(a);
    if (inv) out.forEach((o, i) => { o[c] = Math.min(2, Math.max(0.5, Math.exp(inv[i].reduce((s, v, j) => s + v * g[j], 0)))); });
  }
  return out;
}

// ---------- one picture ----------
function boundsOf(poses, hx, hy) {
  const c = poses.flatMap((p) => [[-hx, -hy], [hx, -hy], [-hx, hy], [hx, hy]].map((q) => toPicture(p, q))), x = c.map((p) => p[0]), y = c.map((p) => p[1]);
  return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
}

/**
 * The picture that holds all scans: cut to the largest rectangle without empty corners, unless that would throw away
 * too much (scans in an L, for example). Returns { scale (pixels per photo width), width, height, x, y (top left) }.
 */
export function layout(poses, { ratio, used, pieceWidth, maxPixels, maxSide }) {
  const hx = used / 2, hy = (used * ratio) / 2;
  let [x0, x1, y0, y1] = boundsOf(poses, hx, hy);
  const step = Math.max(x1 - x0, y1 - y0) / 160, c = Math.max(1, Math.floor((x1 - x0) / step)), r = Math.max(1, Math.floor((y1 - y0) / step)), up = new Array(c).fill(0);
  let filled = 0, best = { area: 0 };
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < c; x++) {
      const p = [x0 + (x + 0.5) * step, y0 + (y + 0.5) * step], on = poses.some((o) => { const q = toScan(o, p); return Math.abs(q[0]) < hx - 0.6 * step && Math.abs(q[1]) < hy - 0.6 * step; });
      up[x] = on ? up[x] + 1 : 0;
      if (on) filled++;
    }
    for (let x = 0; x < c; x++) for (let x2 = x, low = Infinity; x2 < c; x2++) {
      low = Math.min(low, up[x2]);
      if (!low) break;
      if (low * (x2 - x + 1) > best.area) best = { area: low * (x2 - x + 1), x, y: y - low + 1, w: x2 - x + 1, h: low };
    }
  }
  if (best.area > 0.7 * filled) { x0 += best.x * step; y0 += best.y * step; x1 = x0 + best.w * step; y1 = y0 + best.h * step; }
  const W = x1 - x0, H = y1 - y0, scale = Math.min(pieceWidth, maxSide / Math.max(W, H), Math.sqrt(maxPixels / (W * H)));
  return { scale, width: Math.max(1, Math.floor(W * scale)), height: Math.max(1, Math.floor(H * scale)), x: x0, y: y0 };
}

/** For the part of the picture that a scan covers: where each pixel is in the scan, and how far from its edge */
function coverage(pose, bend, L, used, ratio, w, h) {
  const hx = used / 2, hy = (used * ratio) / 2, [bx0, bx1, by0, by1] = boundsOf([pose], hx, hy);
  const x0 = Math.max(0, Math.floor((bx0 - L.x) * L.scale) - 2), x1 = Math.min(L.width, Math.floor((bx1 - L.x) * L.scale) + 3), y0 = Math.max(0, Math.floor((by0 - L.y) * L.scale) - 2), y1 = Math.min(L.height, Math.floor((by1 - L.y) * L.scale) + 3);
  const cols = Math.max(0, x1 - x0), rows = Math.max(0, y1 - y0), sx = new Float32Array(cols * rows), sy = new Float32Array(cols * rows), edge = new Float32Array(cols * rows), ca = Math.cos(pose.a), sa = Math.sin(pose.a), M = BENDS - 1;
  for (let j = 0, k = 0; j < rows; j++) {
    const dy = L.y + (y0 + j + 0.5) / L.scale - pose.y;
    for (let i = 0; i < cols; i++, k++) {
      const dx = L.x + (x0 + i + 0.5) / L.scale - pose.x, px = ca * dx - sa * dy, py = sa * dx + ca * dy;
      const fx = Math.max(0, Math.min(M, (px + 0.5) * M)), fy = Math.max(0, Math.min(M, (py / ratio + 0.5) * M)), u = Math.min(fx | 0, M - 1), v = Math.min(fy | 0, M - 1), tx = fx - u, ty = fy - v, a = 2 * (v * BENDS + u), b = a + 2 * BENDS;
      const mx = (bend[a] * (1 - tx) + bend[a + 2] * tx) * (1 - ty) + (bend[b] * (1 - tx) + bend[b + 2] * tx) * ty, my = (bend[a + 1] * (1 - tx) + bend[a + 3] * tx) * (1 - ty) + (bend[b + 1] * (1 - tx) + bend[b + 3] * tx) * ty;
      const qx = px - (ca * mx - sa * my), qy = py - (sa * mx + ca * my);
      sx[k] = (qx + 0.5) * w - 0.5;
      sy[k] = qy * w + h / 2 - 0.5;
      edge[k] = Math.max(0, Math.min(hx - Math.abs(qx), hy - Math.abs(qy))) * w;
    }
  }
  return { x0, y0, cols, rows, sx, sy, edge };
}

/** Keeps planes in memory; the browser puts them in a file, so that only one scan is in memory at a time */
export const inMemory = () => { const all = new Map(); return { write: (k, v) => { all.set(k, v.slice()); }, read: (k) => all.get(k), close: () => all.clear() }; };

/**
 * Joins the scans into one RTI.
 * @param {object[]} scans       see the top of this file
 * @param {object} o             { basis, used (the middle part of each photo that is used), pieceSide (pixels), maxPixels,
 *                                 maxSide, photoMM (width of a photo), scratch: { write(key, Float32Array), read(key) } }
 * @param {(name: string, rgba: Uint8ClampedArray, W: number, H: number) => Promise} o.emit   gets 'plane_0' …, 'normals'
 * @returns {{ info, scale (pixels per photo width), error (how far apart threads were, in photo widths), moved, previous, doubts }}
 */
export async function joinScans(scans, { basis, used, pieceSide, maxPixels = 7e6, maxSide = 4096, photoMM, scratch = inMemory(), emit, progress = () => {} }) {
  const n = scans.length, [fw, fh] = scans[0].size, ratio = fh / fw, k = BASES[basis].nCoeffs, maps = [];
  for (const [i, s] of scans.entries()) maps.push(await mapOf(s, 1024, (f) => progress((0.2 * (i + f)) / n, `Looking at scan ${i + 1} of ${n}`)));
  progress(0.2, 'Finding the edges');
  const { poses, matches, moved, previous, doubts } = place(maps, scans, used, (f) => progress(0.2 + 0.05 * f, 'Finding the edges'));
  const bend = bends(poses, matches, ratio), level = levels(maps, matches);
  const gaps = matches.flatMap((m) => m.pa.map((p, q) => { const a = toPicture(poses[m.a], p), b = toPicture(poses[m.b], m.pb[q]); return Math.hypot(a[0] - b[0], a[1] - b[1]); })).sort((a, b) => a - b);

  const pieceWidth = Math.round(fw * Math.min(1, pieceSide / Math.max(fw, fh))), L = layout(poses, { ratio, used, pieceWidth, maxPixels, maxSide });
  const w = Math.max(1, Math.round(L.scale)), h = Math.max(1, Math.round(ratio * w)), npx = w * h, size = L.width * L.height;
  for (const [i, s] of scans.entries()) {
    const fit = await fitPhotos({ count: s.lights.length, lights: turned(s.lights, poses[i].a), basis, width: w, height: h, colour: s.colour, light: s.light, loadFrame: (q) => s.load(q, w, h), progress: (f) => progress(0.25 + (0.6 * (i + f)) / n, `Fitting scan ${i + 1} of ${n}`) });
    for (let j = 0; j < k; j++) await scratch.write(`${i}-${j}`, fit.coef.subarray(3 * j * npx, 3 * (j + 1) * npx));
    await scratch.write(`${i}-${k}`, fit.normals);
  }

  // Where scans overlap, the one whose edge is furthest away wins, with a soft border between them. Without light
  // correction the border must be wide, or it would show.
  progress(0.86, 'Joining');
  const places = poses.map((p, i) => coverage(p, bend[i], L, used, ratio, w, h)), soft = (scans.every((s) => s.light) ? 0.025 : 0.12) * w, far = new Float32Array(size), total = new Float32Array(size);
  const each = (p, body) => { for (let j = 0, i = 0; j < p.rows; j++) for (let x = 0, c = (p.y0 + j) * L.width + p.x0; x < p.cols; x++, i++, c++) if (p.edge[i] > 0) body(c, i); };
  for (const p of places) each(p, (c, i) => { if (p.edge[i] > far[c]) far[c] = p.edge[i]; });
  const weight = (p, c, i) => Math.max(0, p.edge[i] - Math.max(0, far[c] - soft));
  for (const p of places) each(p, (c, i) => { total[c] += weight(p, c, i); });
  for (const p of places) each(p, (c, i) => { p.edge[i] = total[c] > 0 ? weight(p, c, i) / total[c] : 0; });

  const canvas = new Float32Array(3 * size), scale = [], bias = [];
  for (let j = 0; j <= k; j++) {
    canvas.fill(0);
    for (const [i, p] of places.entries()) paste(await scratch.read(`${i}-${j}`), w, h, p, canvas, L, j < k ? level[i] : [1, 1, 1]);
    if (j < k) {
      const q = quantise(canvas, size);
      scale.push(...q.scale);
      bias.push(...q.bias);
      await emit(`plane_${j}`, q.px, L.width, L.height);
    } else await emit('normals', normalPicture(canvas, size), L.width, L.height);
    progress(0.86 + (0.14 * (j + 1)) / (k + 1), 'Joining');
  }
  return { info: rtiInfo({ width: L.width, height: L.height, basis, lights: scans[0].lights, scale, bias, pixelSizeInMM: photoMM ? photoMM / L.scale : undefined }), scale: L.scale, error: gaps[gaps.length >> 1] ?? 0, moved, previous, doubts };
}

/** Adds three planes of a scan to the picture. Cubic interpolation keeps the threads sharp. */
function paste(src, w, h, p, canvas, L, gains) {
  const npx = w * h, size = L.width * L.height, { sx, sy, edge } = p, u = new Float64Array(4), v = new Float64Array(4), xs = new Int32Array(4), ys = new Int32Array(4);
  const cubic = (o, t) => { const t2 = t * t, t3 = t2 * t; o[0] = t2 - 0.5 * (t + t3); o[1] = 1 - 2.5 * t2 + 1.5 * t3; o[2] = 0.5 * t + 2 * t2 - 1.5 * t3; o[3] = 0.5 * (t3 - t2); };
  for (let j = 0, i = 0; j < p.rows; j++) for (let x = 0, at = (p.y0 + j) * L.width + p.x0; x < p.cols; x++, i++, at++) {
    const a = edge[i];
    if (a <= 0) continue;
    const ix = Math.floor(sx[i]), iy = Math.floor(sy[i]);
    cubic(u, sx[i] - ix);
    cubic(v, sy[i] - iy);
    for (let q = 0; q < 4; q++) { xs[q] = Math.max(0, Math.min(w - 1, ix - 1 + q)); ys[q] = Math.max(0, Math.min(h - 1, iy - 1 + q)) * w; }
    for (let c = 0; c < 3; c++) {
      const o = c * npx;
      let s = 0;
      for (let q = 0; q < 4; q++) { const r = o + ys[q]; s += v[q] * (u[0] * src[r + xs[0]] + u[1] * src[r + xs[1]] + u[2] * src[r + xs[2]] + u[3] * src[r + xs[3]]); }
      canvas[c * size + at] += a * gains[c] * s;
    }
  }
}
