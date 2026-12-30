// Finding the right place on a cloth with a pattern that repeats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloth, photos, leds, apart, W, H } from './cloth-scan.mjs';
import { lightFromPhotos } from '../lib/light.js';
import { mapOf, place } from '../lib/join.js';

const size = [W, H], first = { x: 420, y: 420, a: 0.01, stretch: 0.3 }, second = { x: 420 + 0.56 * W + 12, y: 432, a: -0.03, stretch: 0.3 };
const look = async (c, pose, seed) => { const load = photos(c, pose, seed); return mapOf({ name: 'scan', size, load, lights: leds, light: await lightFromPhotos(load, leds, size) }); };

test('a cloth with a pattern that repeats every 3 cm', async (t) => {
  const c = cloth('repeating', 11), r = place([await look(c, first, 4), await look(c, second, 5)], [{ name: 'A' }, { name: 'B', previous: 0, moved: 'left' }], 0.8), e = apart(r.matches[0], first, second);
  assert.ok(e < 0.35, `${e} mm`);
  assert.deepEqual(r.doubts, []);
  t.diagnostic(`90 % of points within ${e.toFixed(2)} mm`);
});
