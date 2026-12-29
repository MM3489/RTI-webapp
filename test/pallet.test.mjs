// The calibration pallet, with the same cases as ios/tools/pallet_test.swift in the iPhone app.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../lib/pallet.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);
const code = (f) => { try { f(); return null; } catch (e) { return e.code ?? e.message; } };

test('geometry: scale and the place of patch 1', () => {
  const up = { left: [1000, 800], right: [1500, 800] };
  near(P.mmPerPixel(up), 0.1, 1e-12);
  const w = P.posePixel(up, ...P.patchCentreMM(0));
  near(w[0], 1250 - 201, 1e-9); near(w[1], 800 + 542 - 134, 1e-9);
  const t = P.posePixel({ left: [500, 100], right: [500, 600] }, ...P.patchCentreMM(0));
  near(t[0], 500 - 408, 1e-9); near(t[1], 350 - 201, 1e-9);
  assert.equal(P.poseIsValid({ left: [5, 5], right: [5, 5] }), false);
});

test('ΔE00 matches published pairs (Sharma et al., 2005), Lab D50 round trip', () => {
  for (const [p, q, d] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.0200], [50, 0, -82.7485], 3.4412], [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492], [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.6940], [23.0331, 14.9730, -42.5619], 2.0373], [[2.0776, 0.0795, -1.1350], [0.9033, -0.0636, -0.5514], 0.9082],
  ]) { near(P.deltaE00(p, q), d, 1e-4); near(P.deltaE00(q, p), d, 1e-4); }
  const red = P.labFromLinear([1, 0, 0]);
  near(red[0], 54.29, 0.02); near(red[1], 80.81, 0.02); near(red[2], 69.89, 0.02);
  P.linearFromLab(P.labFromLinear([0.31, 0.02, 0.77])).forEach((v, i) => near(v, [0.31, 0.02, 0.77][i], 1e-9));
});

const printed = ['ffffff', 'c8c8c8', '777777', '232323', 'b03a3a', 'd9812f', 'e6c32e', '4a9150', '34489a', '1f8aa6', 'b85490', '75543f']
  .map((h) => [0, 1, 2].map((k) => 0.03 + 0.92 * P.decodeSRGB(parseInt(h.slice(k * 2, k * 2 + 2), 16) / 255) * [0.86, 0.85, 0.79][k]));
const lab = printed.map(P.labFromLinear);
const csv = (sep, comma, end = '\n', skip = -1) => ['vlakje', 'rij', 'kolom', 'naam', 'doel_sRGB', 'gemeten_L', 'gemeten_a', 'gemeten_b'].join(sep) + end
  + lab.map((l, i) => [i + 1, 1, 1, 'x', '#000000', ...(i === skip ? ['', '', ''] : l.map((v) => (comma ? v.toFixed(3).replace('.', ',') : v.toFixed(3))))].join(sep)).join(end) + end;
const ref = P.parseReferenceCSV(csv(',', false), 'card');

test('measured values as CSV: English and Dutch Excel, and what is refused', () => {
  assert.ok(ref.measured && ref.lab.length === 12);
  assert.deepEqual(P.parseReferenceCSV(`\uFEFF${csv(';', true, '\r\n')}`, 'card'), ref);
  assert.match(code(() => P.parseReferenceCSV(csv(';', true, '\n', 6), 't')), /patch 7\./);
  assert.match(code(() => P.parseReferenceCSV('a photo\nof a cat', 't')), /needs a header/);
  assert.match(code(() => P.parseReferenceCSV(`patch,L,a,b\n${Array.from({ length: 12 }, (_, i) => `${i + 1},${(i + 1) * 5},0,0`).join('\n')}`, 't')), /from white to black/);
  assert.match(code(() => P.parseReferenceCSV(csv(',', false).replace('\n3,', '\n3,1,3,x,#,250,0,0\n99,'), 't')), /Patch 3 has values outside/);
});

// a synthetic photo: turned pallet, colour cast, noise
const W = 1600, H = 1200;
let seed = 7;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
const camera = [[0.86, 0.10, 0.02], [0.07, 0.72, 0.05], [0.01, 0.09, 0.52]];
function photo(pose, { gain = 0.8, cast = camera, contrast = 1 } = {}) {
  const d = P.markDistancePX(pose), s = d / 50, ux = (pose.right[0] - pose.left[0]) / d, uy = (pose.right[1] - pose.left[1]) / d;
  const mx = (pose.left[0] + pose.right[0]) / 2, my = (pose.left[1] + pose.right[1]) / 2;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x + 0.5 - mx) / s, dy = (y + 0.5 - my) / s, u = dx * ux + dy * uy, v = dx * uy - dy * ux;
    let c = [0.02, 0.02, 0.02];
    for (let i = 0; i < 12; i++) { const p = P.patchCentreMM(i); if (Math.abs(u - p[0]) <= 6.2 && Math.abs(v - p[1]) <= 6.2) c = printed[i]; }
    for (let k = 0; k < 3; k++) {
      const l = ((cast[k][0] * c[0] + cast[k][1] * c[1] + cast[k][2] * c[2]) * gain) ** contrast;
      data[(y * W + x) * 4 + k] = P.encodeSRGB(Math.max(0, Math.min(1, l))) * 255 + 1.5 * (rnd() + rnd());
    }
  }
  return data;
}
const a = (27 * Math.PI) / 180;
const pose = { left: [620, 420], right: [620 + 450 * Math.cos(a), 420 + 450 * Math.sin(a)] };
const img = photo(pose);
const read = (px, p = pose) => P.readPatches(px, W, H, p);
const seen = read(img);
const good = (f) => assert.ok(P.median(f.deltaE) < 1 && Math.max(...f.deltaE) < 2, `median ${P.median(f.deltaE)}, worst ${Math.max(...f.deltaE)}`);

test('colour cast and camera contrast are undone, exposure stays', () => {
  const f = P.fitColour(seen, ref);
  assert.ok(P.median(f.deltaEBefore) > 5);
  good(f);
  near(P.luminance(P.applyFit(f, seen[0])) / P.luminance(seen[0]), 1, 1e-9);
  for (const g of [0.85, 1.3]) { const r = P.fitColour(read(photo(pose, { contrast: g })), ref); good(r); near(r.tone, 1 / g, 0.03); }
  const sloppy = { left: [pose.left[0] + 3, pose.left[1] - 2], right: [pose.right[0] - 2, pose.right[1] + 3] };
  near(P.mmPerPixel(sloppy) / P.mmPerPixel(pose), 1, 0.02);
  good(P.fitColour(read(img, sloppy), ref));
});

test('two scans are matched to each other without measured values', () => {
  const first = P.referenceFromScan(seen, 'scan 1');
  const f = P.fitColour(read(photo(pose, { gain: 0.6, cast: [[0.55, 0.10, 0.02], [0.07, 0.72, 0.05], [0.01, 0.09, 0.88]] })), first);
  assert.ok(!first.measured && P.median(f.deltaEBefore) > 5);
  good(f);
});

test('refused: swapped marks, overexposed, too dark, card outside the photo', async () => {
  const mirrored = read(img, P.swapped(pose));
  assert.ok(!mirrored || code(() => P.fitColour(mirrored, ref)) === 'greysOutOfOrder');
  assert.equal(code(() => P.fitColour(read(photo(pose, { gain: 1.6 })), ref)), 'overexposed');
  assert.equal(code(() => P.fitColour(seen.map((c) => c.map((v) => v * 0.01)), ref)), 'tooDark');
  assert.equal(read(img, { left: [20, 1100], right: [470, 1100] }), null);
  // mixed-up marks are put right when reading the photos
  const r = await P.readPallet({ count: 1, frameWidth: W, pose: P.swapped(pose), reference: ref, loadFrame: async () => ({ data: img, width: W, height: H }) });
  assert.ok(P.samePose(r.calibration, pose) && r.problem === null && r.calibration.fit);
});

test('only lamps from 40° up are used for colour, when there are enough', () => {
  const ring = (n) => Array.from({ length: n * 7 }, (_, i) => { const e = ([2.7, 16, 18.6, 32.6, 44.3, 48.1, 64.6][i % 7] * Math.PI) / 180; return { index: i, dir: [Math.cos(e), 0, Math.sin(e)] }; });
  assert.equal(P.framesForColour(ring(1)).highOnly, false);
  assert.deepEqual(P.framesForColour(ring(2)).indices, [4, 5, 6, 11, 12, 13]);
});

test('whole photos are corrected like the patches', () => {
  const f = P.fitColour(seen, ref);
  const planes = [0, 1, 2].map(() => new Float32Array(W * H));
  P.colourCorrector(f)(img, W * H, planes);
  let worst = 0;
  for (let i = 0; i < W * H; i += 97) {
    const e = P.applyFit(f, [0, 1, 2].map((k) => P.DECODE[img[i * 4 + k]])).map((v) => P.encodeSRGB(Math.max(0, Math.min(1, v))));
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(planes[c][i] - e[c]));
  }
  assert.ok(worst < 0.5 / 255, `${worst * 255} of 255`);
});
