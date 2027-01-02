// The dome over MIDI: one LED at a time, and the clock for a camera that isn't connected.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { DomeMIDI } = await import('../lib/midi.js');

/** A dome that does what the sketch on the Arduino does */
function wired() {
  const midi = new DomeMIDI(), lit = new Set(), seen = [];
  midi.outputs = [{ id: 'a', name: 'RTI dome', state: 'connected', send([s, n, v]) {
    if (s === 0x90 && v > 0) { lit.clear(); lit.add(n); } else if (s === 0x80 || s === 0x90) lit.delete(n); else if (s === 0xb0 && n === 123) lit.clear();
    seen.push([...lit]);
  } }];
  let t = 0;
  return { midi, lit, seen, clock: { now: () => t, wait: async (ms) => { t += ms; } }, time: () => t };
}

test('by the clock: every photo halfway its own LED, exactly as far apart as the interval', async () => {
  const d = wired(), on = [], photos = [], counted = [];
  const how = await d.midi.runClock({ count: 60, velocity: 127, seconds: 3, delay: 5, ...d.clock, waiting: (s) => counted.push(s), lit: (n) => on.push([n, d.time()]), photo: (n) => photos.push([n, d.time(), [...d.lit]]) });
  assert.equal(how, 'finished');
  assert.equal(photos.length, 60);
  photos.forEach(([n, t, lit], i) => { assert.equal(n, i); assert.deepEqual(lit, [i]); assert.ok(Math.abs(t - (5000 + i * 3000)) < 1, `photo ${i} at ${t}`); });
  on.forEach(([n, t], i) => { assert.equal(n, i); assert.ok(Math.abs(t - (3500 + i * 3000)) < 1, `LED ${i} at ${t}`); });
  assert.equal(counted[0], 5);
  assert.equal(d.lit.size, 0);
  assert.ok(Math.abs(d.time() - 183500) < 1);
  assert.ok(d.seen.every((l) => l.length < 2));
});

test('by the clock: start halfway, and stop without losing the LED that is on', async () => {
  const d = wired(), stop = new AbortController(), photos = [];
  const how = await d.midi.runClock({ from: 20, count: 60, velocity: 90, seconds: 2, delay: 5, signal: stop.signal, ...d.clock, photo: (n) => { photos.push(n); if (n === 22) stop.abort(); } });
  assert.equal(how, 'cancelled');
  assert.deepEqual(photos, [20, 21, 22]);
  assert.deepEqual([...d.lit], [22]);
});

test('the sound devices of the computer are not the dome', () => {
  const midi = new DomeMIDI(), out = (id, name, state = 'connected') => [id, { id, name, state, send() {} }];
  midi.access = { outputs: new Map([out('1', 'Microsoft GS Wavetable Synth'), out('2', 'RTI dome'), out('3', 'Midi Through Port-0'), out('4', 'Old dome', 'disconnected')]) };
  midi.refresh();
  assert.deepEqual(midi.outputs.map((o) => o.name), ['RTI dome']);
  assert.equal(midi.summary, 'RTI dome');
});
