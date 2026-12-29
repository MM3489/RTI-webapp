// Shared by the cloth tests: runs a scene and measures it.
import { makeScene } from '../lib/cloth/scene.js';
import { defaultCloth } from '../lib/cloth/settings.js';

export function run(change, sample = [0.3, 0.22], seconds = 3, mask = null) {
  const scene = makeScene({ ...defaultCloth(), ...change }, sample, mask), { sim } = scene;
  const t0 = performance.now(), frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) sim.step(1 / 60);
  const ms = (performance.now() - t0) / Math.max(1, frames);
  let inside = 0, ke = 0, n = 0;
  const stretches = [];
  const r = [0, 0, 0, 0];
  for (let j = 0; j < sim.ny; j++) for (let i = 0; i < sim.nx; i++) {
    const a = j * sim.nx + i;
    if (!sim.active[a]) continue;
    n++;
    ke += sim.vel[a * 3] ** 2 + sim.vel[a * 3 + 1] ** 2 + sim.vel[a * 3 + 2] ** 2;
    if (i < sim.nx - 1 && sim.active[a + 1]) stretches.push(sim.dist(a, a + 1) / (sim.panel[(a + 1) * 2] - sim.panel[a * 2]) - 1);
    if (sim.colliders.some((c) => c.distance(...sim.at(a), 0.01, r) && r[0] < -0.004)) inside++;
  }
  stretches.sort((a, b) => b - a);
  return { scene, sim, ms, stretch: stretches[0], p99: stretches[Math.floor(stretches.length / 100)], inside, n, rms: Math.sqrt(ke / n), finite: sim.pos.every(Number.isFinite) };
}
