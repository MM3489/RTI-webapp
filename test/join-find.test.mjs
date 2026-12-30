// Finding where the pieces of a large cloth lie, and refusing a piece of another cloth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloth, photos, leds, apart, W, H } from './cloth-scan.mjs';
import { lightFromPhotos } from '../lib/light.js';
import { mapOf, place, match, shift } from '../lib/join.js';

const size = [W, H], first = { x: 420, y: 420, a: 0.01, stretch: 0.3 }, second = { x: 420 + 0.56 * W + 12, y: 432, a: -0.03, stretch: 0.3 }, third = { x: second.x - 9, y: second.y + 0.56 * H + 10, a: 0.02, stretch: 0.3 };
const look = async (c, pose, seed) => { const load = photos(c, pose, seed); return mapOf({ name: 'scan', size, load, lights: leds, light: await lightFromPhotos(load, leds, size) }); };

test('three pieces find their own place, and another cloth is refused', async (t) => {
  const c = cloth('plain', 12), maps = [await look(c, first, 4), await look(c, second, 5), await look(c, third, 6)];
  const r = place(maps, [{ name: 'A' }, { name: 'B', previous: 0 }, { name: 'C', previous: 0 }], 0.8); // no direction given, and C was in fact laid against B
  assert.deepEqual(r.moved, [undefined, 'left', 'up']);
  assert.deepEqual(r.previous, [undefined, 0, 1]);
  const e = [apart(r.matches[0], first, second), apart(r.matches[1], second, third)];
  assert.ok(Math.max(...e) < 0.35, `${e} mm`);
  assert.deepEqual(r.doubts, []);
  const back = shift('right', H / W);
  assert.ok(match(maps[1], maps[0], { a: 0, x: back[0], y: back[1] }, 0.8), 'the cloth moved to the right');
  const other = await look(cloth('motif', 5), second, 3);
  assert.throws(() => place([maps[0], other], [{ name: 'A' }, { name: 'B' }], 0.8), /“B” doesn’t fit on “A”/);
  t.diagnostic(`90 % of points within ${e.map((v) => v.toFixed(2)).join(' and ')} mm`);
});
