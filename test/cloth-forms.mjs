// Fabric over the dress forms. The iPhone app's own code, run for the same 4 seconds, reaches a largest local
// stretch of 25–33 % (right under the pins) and a 99th percentile of 7–14 %, so that is the yardstick here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './cloth-run.mjs';

export const check = (form) => test(`a length of linen falls over the ${form} form without going through it`, (t) => {
  const r = run({ support: 'dressForm', form, tiling: 'repeating' }, [0.3, 0.22], 4);
  t.diagnostic(`${r.sim.nx}×${r.sim.ny}, ${r.ms.toFixed(1)} ms per frame, stretch max ${(r.stretch * 100).toFixed(1)} %, p99 ${(r.p99 * 100).toFixed(1)} %, inside ${r.inside}`);
  assert.ok(r.finite && r.stretch < 0.4 && r.p99 < 0.18 && r.inside < r.n * 0.01, `stretch ${r.stretch}, p99 ${r.p99}, inside ${r.inside} of ${r.n}`);
});
