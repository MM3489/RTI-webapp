// Evening out the light of a scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloth, photos, leds, W, H } from './cloth-scan.mjs';
import { lightFromWhite, lightFromPhotos, evenLight, brightness, photoReader } from '../lib/light.js';
import { DECODE, encodeSRGB, colourCorrector } from '../lib/pallet.js';

const size = [W, H], sheet = photos(null, null, 1);
/** how uneven a white sheet still is with this correction: spread within a photo */
async function left(light) {
  let t = 0;
  for (let k = 0; k < leds.length; k += 6) {
    const cols = light?.cols ?? 36, rows = light?.rows ?? 48, e = brightness((await sheet(k, cols * 6, rows * 6)).data, cols, rows).map((v, i) => v * (light?.gain[k][i] ?? 1));
    const m = e.reduce((a, b) => a + b) / e.length;
    t += Math.sqrt(e.reduce((s, v) => s + (v - m) ** 2, 0) / e.length) / m / 10;
  }
  return t;
}

test('a white sheet, or the photos of the cloth alone, even out the light of the dome', async (t) => {
  const before = await left(null), white = await left(await lightFromWhite(sheet, leds, size));
  assert.ok(before > 0.3, `uneven at first: ${before}`);
  assert.ok(white < 0.03, `with a white sheet: ${white}`);
  const own = await lightFromPhotos(photos(cloth('motif', 5), { x: 420, y: 420, a: 0.01, stretch: 0.3 }, 2), leds, size), rest = await left(own);
  assert.equal(own.source, 'photos');
  assert.ok(rest < 0.06, `from the photos alone: ${rest}`);
  t.diagnostic(`uneven ${(before * 100).toFixed(0)} %, white sheet ${(white * 100).toFixed(1)} %, photos alone ${(rest * 100).toFixed(1)} %`);
});

test('light from far away needs no correction, and photos without a pattern in their light get none', async () => {
  const flat = (f) => async (i, w, h) => { const o = new Uint8ClampedArray(w * h * 4).fill(255); for (let p = 0; p < w * h; p++) o[p * 4] = o[p * 4 + 1] = o[p * 4 + 2] = f(i, (p % w) / w, Math.floor(p / w) / h); return { data: o }; };
  const even = await evenLight({ load: flat((i, x) => 255 * encodeSRGB((0.1 + 0.3 * leds[i][2]) * (x > 0.5 ? 1 : 0.6))), lights: leds, size });
  assert.equal(even.light.source, 'even');
  assert.match(even.note, /already/);
  const wild = await evenLight({ load: flat((i, x, y) => 90 + 70 * Math.sin(i * 12.9 + x * 9 + ((i * 7) % 5) * y * 4)), lights: leds, size });
  assert.equal(wild.light, null);
  assert.match(wild.note, /could not be evened out/);
});

test('an overexposed white sheet is refused with a reason, and the photos are used instead', async () => {
  const r = await evenLight({ load: sheet, white: async (i, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }), lights: leds, size });
  assert.match(r.note, /overexposed.*worked out from the photos/);
});

test('photos are read with the light field and the colours of the pallet', () => {
  const rgba = Uint8ClampedArray.from([200, 100, 50, 255, 200, 100, 50, 255]), planes = [0, 1, 2].map(() => new Float32Array(2));
  photoReader(null, { cols: 2, rows: 1, gain: [Float32Array.of(1, 2)] })(rgba, 2, 1, 0, planes, true);
  assert.ok(Math.abs(planes[0][0] - DECODE[200]) < 1e-6 && Math.abs(planes[0][1] - 2 * DECODE[200]) < 1e-6);
  const fit = { tone: 1.1, matrix: [[1.1, -0.1, 0], [0, 0.9, 0.1], [0, 0, 1]] }, same = planes.map(() => new Float32Array(2));
  photoReader(fit, { cols: 1, rows: 1, gain: [Float32Array.of(1)] })(rgba, 2, 1, 0, planes);
  colourCorrector(fit)(rgba, 2, same);
  planes.forEach((p, c) => p.forEach((v, i) => assert.ok(Math.abs(v - same[c][i]) < 1e-5)));
});
