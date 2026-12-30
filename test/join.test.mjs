// Joining scans of a cloth that is larger than the dome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloth, photos, leds, apart, onCloth, albedoAt, W, H, MM } from './cloth-scan.mjs';
import { lightFromPhotos } from '../lib/light.js';
import { mapOf, place, joinScans, layout, turned, placing, relative, toPicture, toScan, match, shift } from '../lib/join.js';
import { weights } from '../lib/basis.js';
import { decodeSRGB } from '../lib/pallet.js';

const size = [W, H], first = { x: 420, y: 420, a: 0.01, stretch: 0.3 }, second = { x: 420 + 0.56 * W + 12, y: 432, a: -0.03, stretch: 0.3 };
const scan = async (name, load, more) => ({ name, size, load, lights: leds, light: await lightFromPhotos(load, leds, size), ...more });

test('poses and light directions of a turned scan', () => {
  const p = { a: 0.3, x: 0.2, y: -0.1 }, q = { a: -0.1, x: 0.4, y: 0.3 }, back = placing(p, relative(p, q));
  for (const k of 'axy') assert.ok(Math.abs(back[k] - q[k]) < 1e-12);
  const at = toScan(p, toPicture(p, [0.1, 0.2]));
  assert.ok(Math.hypot(at[0] - 0.1, at[1] - 0.2) < 1e-12);
  const l = [0.5, 0.3, Math.sqrt(0.66)], [t] = turned([l], p.a), v = toPicture({ a: p.a, x: 0, y: 0 }, [l[0], -l[1]]);
  assert.ok(Math.abs(v[0] - t[0]) < 1e-12 && Math.abs(-v[1] - t[1]) < 1e-12);
});

test('two pieces become one RTI without a visible border', async (t) => {
  const c = cloth('motif', 5), a = await scan('A', photos(c, first, 2)), b = await scan('B', photos(c, second, 3, 0.8), { previous: 0, moved: 'left' }), out = {};
  const r = await joinScans([a, b], { basis: 'hsh', used: 0.8, pieceSide: 768, photoMM: 200, emit: async (n, px) => { out[n] = px; } }), { width, height } = r.info;
  assert.equal(r.info.nplanes, 27);
  assert.ok(Math.abs(r.info.pixelSizeInMM - MM) < 0.002, 'real size');
  assert.ok(width > 1.25 * W, `wider than one photo: ${width}`);
  assert.equal(out.normals.length, width * height * 4);

  // relit from straight above it must look like the cloth, without a step at the border
  const w = weights('hsh', 0, 0), { scale, bias } = r.info.materials[0], maps = [await mapOf(a), await mapOf(b)], { poses, matches } = place(maps, [a, b], 0.8), columns = 24, ratio = [];
  assert.ok(apart(matches[0], first, second) < 0.35, 'threads fit');
  const L = layout(poses, { ratio: H / W, used: 0.8, pieceWidth: W, maxPixels: 7e6, maxSide: 4096 });
  for (let k = 0; k < columns; k++) {
    let got = 0, want = 0;
    for (let y = 0; y < height; y++) for (let x = Math.floor((k * width) / columns); x < Math.floor(((k + 1) * width) / columns); x++) {
      let v = 0;
      for (let j = 0; j < 9; j++) v += w[j] * (out[`plane_${j}`][(y * width + x) * 4 + 1] / 255 - bias[3 * j + 1]) * scale[3 * j + 1];
      got += decodeSRGB(Math.max(0, v));
      const q = toScan(poses[0], [L.x + (x + 0.5) / L.scale, L.y + (y + 0.5) / L.scale]); // the joined picture lies like the first scan
      want += albedoAt(c, onCloth(first, q[0] * W + W / 2, q[1] * W + H / 2));
    }
    ratio.push(got / want);
  }
  const step = Math.max(...ratio.slice(1).map((v, i) => Math.abs(v / ratio[i] - 1))), range = Math.max(...ratio) / Math.min(...ratio) - 1;
  assert.ok(step < 0.04 && range < 0.12, `step ${step}, range ${range}`);
  t.diagnostic(`90 % of ${matches[0].pa.length} points within ${apart(matches[0], first, second).toFixed(2)} mm; border: largest step ${(step * 100).toFixed(1)} %`);
});
