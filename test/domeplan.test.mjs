// The drawing of the dome must show each LED where the light file says it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLP } from '../lib/lp.js';
import { NODES, ARMS, DIRECTIONS, ledAt, turned, domeFit } from '../lib/domeplan.js';
import { turnLights } from '../lib/project.js';

const dome = parseLP(readFileSync('assets/dome-60.lp', 'utf8'), 'dome'), other = parseLP(readFileSync('assets/dome-24.lp', 'utf8'), 'other');
const angle = ([x, y]) => Math.atan2(y, x), apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;

test('25 joints and 60 different arms with one LED each', () => {
  assert.equal(NODES.length, 25); assert.equal(ARMS.length, 60);
  assert.equal(new Set(ARMS.map(([a, b]) => [a, b].sort((x, y) => x - y).join())).size, 60);
  assert.deepEqual([...new Set(ARMS.flatMap(([a, b]) => [a, b]))].sort((x, y) => x - y), NODES.map((_, i) => i));
});

test('the drawing knows the directions of the light file', () => {
  DIRECTIONS.forEach(([x, y], i) => { assert.ok(Math.hypot(x - dome.directions[i][0], y - dome.directions[i][1]) < 1e-3, `LED ${i + 1}`); });
});

test('each LED is drawn on the side its light comes from, for every way the camera can sit on the dome', () => {
  for (let q = 0; q < 4; q++) {
    const dirs = turnLights(dome, q).directions, fit = domeFit(dirs);
    assert.deepEqual(fit.leds, dirs.map((_, i) => i));
    dirs.forEach((d, i) => assert.ok(apart(angle(d), angle(turned(ledAt(i), fit.quarters))) < 2, `LED ${i + 1}, turned ${q} times`));
  }
});

test('a scan with photos missing is still the dome, another set of lights is not', () => {
  const some = dome.directions.map((d, i) => (i % 7 ? d : null)), fit = domeFit(some);
  some.forEach((d, i) => { if (d) assert.equal(fit.leds[i], i); });
  assert.equal(domeFit(other.directions), null);
  assert.equal(domeFit([]), null);
});
