// The cloth simulation on its own thread: the page draws the latest finished step.

import { makeScene } from './scene.js';

let scene = null, gen = 0;

const ops = {
  grab(sim, i, target) { if (sim.pins.has(i)) sim.unpin(i); sim.grab(i, target); },
  release: (sim) => sim.release(),
  pin: (sim, i, p) => sim.pin(i, p),
  unpin: (sim, i) => sim.unpin(i),
  /** lets go of a grabbed point and pins it, on the support when that is close: a pin goes into the form */
  drop(sim, i, p) {
    const s = sim.nearest(p, 0.05);
    sim.release();
    sim.pin(i, s ? p.map((v, c) => v - s.n[c] * (s.d - sim.thickness)) : p);
  },
  smooth: (sim, indices) => sim.smooth(indices),
};

function snapshot(ms, buffer) {
  const verts = scene.sim.vertices(buffer ?? undefined);
  self.postMessage({ type: 'step', gen, ms, verts, pins: [...scene.sim.pins].map(([i, p]) => [i, ...p]) }, [verts.buffer]);
}

self.onmessage = ({ data: m }) => {
  if (m.type === 'scene') {
    gen = m.gen;
    scene = makeScene(m.settings, m.sampleSize, m.mask);
    const { sim, mapping, ...rest } = scene;
    self.postMessage({ type: 'scene', gen, ...rest, count: sim.count, rigid: sim.rigid, active: sim.active, points: sim.active.reduce((a, b) => a + b, 0), panelXY: sim.panel, indices: sim.triangles() });
    snapshot(0);
  } else if (m.gen !== gen || !scene) {
    // meant for a scene that has been replaced
  } else if (m.type === 'op') ops[m.op](scene.sim, ...m.args);
  else if (m.type === 'step') {
    const { sim } = scene, t0 = performance.now();
    sim.gravity = m.gravity;
    if (m.grab && sim.grabbed !== null) sim.grabTarget = m.grab;
    if (m.run) sim.step(m.dt);
    snapshot(m.run ? performance.now() - t0 : 0, m.buffer);
  }
};
