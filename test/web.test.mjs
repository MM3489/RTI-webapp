// The parts that the iPhone app gets from iOS and the web version has to do itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { screenUp, tilted } from '../lib/tilt.js';
import { newMeta, takePallet, canConfirmPallet, turnLights } from '../lib/project.js';
import { findTextile } from '../lib/cloth/cutout.js';
import { bakeTextures, usda } from '../lib/cloth/usdz.js';
import { makeScene } from '../lib/cloth/scene.js';
import { defaultCloth } from '../lib/cloth/settings.js';

const close = (a, b, tol = 1e-9) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${a} vs ${b}`));

test('up on the screen: flat, upright and turned to landscape', () => {
  close(screenUp(0, 0), [0, 0, 1]);
  close(screenUp(90, 0), [0, 1, 0]);
  close(screenUp(0, -90, 90), [0, 1, 0]); // landscape, left side of the phone down
  close(tilted([0, 0, 1], [0, 0, 1], screenUp(10, 0), 2, 1), [0, Math.sin(Math.PI / 9), Math.cos(Math.PI / 9)]);
  close(tilted([0, 0, 1], [0, 0, 1], screenUp(80, 0), 2, 0.5), [0, Math.sin(0.5), Math.cos(0.5)]);
});

test('light file turned by quarter turns', () => {
  const lp = { name: 'dome', directions: [[1, 0, 0], [0.6, 0, 0.8]] };
  assert.equal(turnLights(lp, 0), lp);
  close(turnLights(lp, 1).directions[0], [0, 1, 0]);
  close(turnLights(lp, 2).directions[1], [-0.6, 0, 0.8]);
  close(turnLights(turnLights(lp, 3), 1).directions[1], [0.6, 0, 0.8]);
});

test('a calibration is only taken over by itself when the camera settings match', () => {
  const setup = { width: 1600, height: 1200, zoom: 1, device: 'web A' };
  const from = Object.assign(newMeta('with pallet', 'camera'), { frameWidth: 1600, frameHeight: 1200, setup, pallet: { mmPerPixel: 0.1, observed: [[1, 1, 1]] } });
  const to = (s) => Object.assign(newMeta('next', 'camera'), { frameWidth: 1600, frameHeight: 1200, setup: s });
  assert.equal(takePallet(to({ ...setup }), from), true);
  assert.equal(takePallet(to({ ...setup, zoom: 2 }), from), false);
  assert.equal(takePallet(to({ ...setup, device: 'web B' }), from), false);
  const loose = to(undefined);
  assert.equal(canConfirmPallet(loose, from), true);
  assert.equal(takePallet(loose, from), false);
  assert.equal(takePallet(loose, from, true), true);
  assert.equal(loose.pallet.takenFrom, 'with pallet');
});

test('textile found on an even background, and nothing on an even photo', () => {
  const W = 160, H = 120, px = new Uint8ClampedArray(W * H * 4);
  const fill = (inside) => { for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0, on = inside && x > 40 && x < 120 && y > 30 && y < 90; px.set(on ? [170, 60 + (x % 5) * 8, 50, 255] : [22 + (i % 3), 22, 24, 255], i * 4); } };
  fill(true);
  const c = findTextile({ data: px, width: W, height: H });
  assert.ok(c, 'found');
  const at = (x, y) => c.px[Math.round((y / H) * (c.h - 1)) * c.w + Math.round((x / W) * (c.w - 1))] > 127;
  assert.deepEqual([at(80, 60), at(50, 40), at(10, 10), at(150, 60)], [true, true, false, false]);
  fill(false);
  assert.equal(findTextile({ data: px, width: W, height: H }), null);
});

test('AR model: every triangle and coordinate is there, standing on the ground', () => {
  const settings = { ...defaultCloth(), support: 'board' }, size = [0.2, 0.15], scene = makeScene(settings, size, null), { sim } = scene;
  const shape = { settings, sampleSize: size, mask: null, verts: sim.vertices(), panel: scene.panel, panelXY: sim.panel, active: sim.active, indices: sim.triangles(), props: scene.props };
  const text = usda(shape), list = (name) => new RegExp(`${name} = \\[([^\\]]*)\\]`).exec(text)[1];
  const points = [...list('point3f\\[\\] points').matchAll(/\(([^)]*)\)/g)].map((m) => m[1].split(',').map(Number)), idx = list('int\\[\\] faceVertexIndices').split(',').map(Number);
  assert.ok(points.length > 100 && points.flat().every(Number.isFinite));
  assert.equal(idx.length, shape.indices.length);
  assert.ok(Math.max(...idx) < points.length);
  assert.ok(Math.min(...points.map((p) => p[1])) >= -1e-6);
  assert.match(text, /prepend apiSchemas = \["MaterialBindingAPI"\]/);
  const t = bakeTextures({ base: new Uint8ClampedArray(16 * 12 * 4).fill(200), normals: null, width: 16, height: 12 }, shape, 64);
  assert.equal(t.color.length, t.width * t.height * 4);
});
