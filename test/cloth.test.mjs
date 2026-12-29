// The cloth simulation, with the scenes of ios/tools/cloth_test.swift in the iPhone app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeScene, textureMapping } from '../lib/cloth/scene.js';
import { defaultCloth, MATERIALS } from '../lib/cloth/settings.js';
import { run } from './cloth-run.mjs';

for (const material of Object.keys(MATERIALS)) {
  test(`${material} hangs from two pins without stretching`, (t) => {
    const r = run({ support: 'free', material }, [0.5, 0.6]);
    t.diagnostic(`${r.sim.nx}×${r.sim.ny}, ${r.ms.toFixed(1)} ms per frame, stretch ${(r.stretch * 100).toFixed(1)} %, rms ${r.rms.toFixed(3)} m/s`);
    assert.ok(r.finite && r.stretch < 0.08 && r.rms < 0.5);
  });

  test(`${material} droops like Peirce's cantilever: ≈ 41.5° at twice the bending length`, (t) => {
    const over = 2 * MATERIALS[material].bendingLength, clamp = 0.02, L = over + clamp;
    const { sim } = makeScene({ ...defaultCloth(), support: 'free', material, selfCollision: false }, [L, 0.02]);
    sim.clearPins();
    for (let i = 0; i < sim.count; i++) sim.put(i, [sim.panel[i * 2], 0, -sim.panel[i * 2 + 1]]);
    for (let i = 0; i < sim.count; i++) if (sim.panel[i * 2] < -L / 2 + clamp) sim.pin(i, sim.at(i));
    for (let i = 0; i < 300; i++) sim.step(1 / 60);
    let edge = 0;
    while (sim.panel[edge * 2] < -L / 2 + clamp) edge++;
    let x = 0, y = 0;
    for (let j = 0; j < sim.ny; j++) { const a = sim.at(j * sim.nx + sim.nx - 1), b = sim.at(j * sim.nx + edge); x += a[0] - b[0]; y += a[1] - b[1]; }
    const droop = (Math.atan2(-y, x) * 180) / Math.PI;
    t.diagnostic(`droop ${droop.toFixed(1)}°`);
    assert.ok(Math.abs(droop - 41.5) < 6, `droop ${droop.toFixed(1)}°`);
  });
}

test('a cutout shapes the cloth, the board stays flat, and pins are restored', () => {
  const w = 64, h = 48, px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 32, y - 24) < 16) px[y * w + x] = 255;
  const disc = run({ support: 'free' }, [0.3, 0.225], 1, { px, w, h });
  assert.ok(disc.n > 100 && disc.n < disc.sim.count * 0.45 && disc.finite);
  const board = run({}, [0.3, 0.22], 1);
  assert.ok(board.sim.pos.every((v, i) => i % 3 !== 2 || v === 0) && board.n === board.sim.count);
  const again = makeScene({ ...defaultCloth(), support: 'free', pins: [{ particle: 5, x: 0.1, y: 0.2, z: 0 }], pinsKey: makeScene({ ...defaultCloth(), support: 'free' }, [0.3, 0.22]).pinsKey }, [0.3, 0.22]);
  assert.deepEqual([...again.sim.pins.keys()], [5]);
});

test('texture mapping: corners, grain and mirrored repeats', () => {
  const m = textureMapping(defaultCloth(), [0.3, 0.2]);
  const a = m.map(-0.15, 0.1), b = m.map(0.15, -0.1);
  assert.ok(Math.abs(a.u) < 1e-9 && Math.abs(a.v) < 1e-9 && Math.abs(b.u - 1) < 1e-9 && Math.abs(b.v - 1) < 1e-9);
  const t = textureMapping({ ...defaultCloth(), support: 'free', tiling: 'mirrored', repeatRect: [0.25, 0.25, 0.5, 0.5] }, [0.2, 0.2]);
  const c = t.map(0.04, 0), d = t.map(0.06, 0); // either side of a tile edge: mirrored
  assert.ok(Math.abs(c.u - d.u) < 1e-9 && c.fx === 1 && d.fx === -1);
});
