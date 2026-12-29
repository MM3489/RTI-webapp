// node --test  — the calculations, checked against the behaviour of the iPhone app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLP, writeLP, matchLights } from '../lib/lp.js';
import { weights } from '../lib/basis.js';
import { buildRTI, renderRTI } from '../lib/builder.js';
import { zipBlob, readZip, crc32 } from '../lib/zip.js';
import { detectAll } from '../lib/detect.js';
import { demoScene } from '../lib/synthetic.js';
import { newMeta, applyLights, usableIndices, takePallet, rebuildReason } from '../lib/project.js';
import { classify, readRTI, readProject, rtiExport, captureExport, projectExport, readLP } from '../lib/exchange.js';

const here = dirname(fileURLToPath(import.meta.url));
const asset = (n) => readFileSync(join(here, '../assets', n), 'utf8');
const files = (entries) => entries.map((e) => ({ name: e.name, blob: async () => new Blob([e.data]) }));

test('built-in domes: 60 and 24 unit vectors, all above the cloth', () => {
  for (const [file, n] of [['dome-60.lp', 60], ['dome-24.lp', 24]]) {
    const l = parseLP(asset(file));
    assert.equal(l.directions.length, n);
    for (const d of l.directions) { assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-4); assert.ok(d[2] > 0); }
  }
  // LED 1 of the textile dome is at the bottom of a portrait photo
  assert.ok(parseLP(asset('dome-60.lp')).directions[0][1] < 0);
});

test('.lp parser: comments, CRLF, no count line, errors', () => {
  const l = parseLP('# c\r\na.jpg 0 0 2\r\n\r\nb.jpg 1 0 1\r\n');
  assert.deepEqual(l.directions[0], [0, 0, 1]);
  assert.throws(() => parseLP('3\na 0 0 1\n'), /says 3 lights but lists 1/);
  assert.throws(() => parseLP('a 0 x 1'), /Line 1/);
  assert.throws(() => parseLP('\n# only\n'), /no light positions/);
  assert.deepEqual(parseLP(writeLP(l.names, l.directions)).names, l.names);
});

test('photos are matched to lights by LED, by name, then by order', () => {
  const lp = parseLP('a_1.jpg 1 0 1\na_2.jpg 0 1 1\na_3.jpg 0 0 1\n');
  assert.equal(matchLights(['x', 'y'], lp, { x: 2, y: 0 }).dirs[0], lp.directions[2]);
  assert.deepEqual(matchLights(['A_2.JPG', 'a_9.jpg'], lp).dirs, [lp.directions[1], null]);
  assert.equal(matchLights(['a_3.heic'], lp).dirs[0], lp.directions[2]);
  assert.equal(matchLights(['p', 'q', 'r'], lp).how, 'order');
  assert.equal(matchLights(['p', 'q'], lp).how, 'none');
});

test('HSH and PTM weights match hand-computed values', () => {
  const w = weights('hsh', 0, 0);
  assert.ok(Math.abs(w[0] - 1 / Math.sqrt(2 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(w[2] - Math.sqrt(3 / (2 * Math.PI))) < 1e-12);
  assert.ok(Math.abs(w[6] - Math.sqrt(5 / (2 * Math.PI))) < 1e-12);
  assert.deepEqual(weights('ptm', 0.5, -0.25), [1, 0.5, -0.25, 0.25, -0.125, 0.0625]);
});

for (const basis of ['ptm', 'hsh']) {
  test(`${basis}: a matte surface under the 60-LED dome relights closely and gives its normals`, async () => {
    const lights = parseLP(asset('dome-60.lp')).directions;
    const W = 32, H = 24;
    const normal = (x, y) => {
      const nx = 0.3 * Math.sin(x / 5), ny = 0.3 * Math.cos(y / 4), l = Math.hypot(nx, ny, 1);
      return [nx / l, ny / l, 1 / l];
    };
    const frame = (L) => {
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const n = normal(x, y), d = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
        data.set([(0.5 + (0.3 * x) / W) * d, 0.6 * d, (0.4 + (0.3 * y) / H) * d, 1].map((v) => v * 255), (y * W + x) * 4);
      }
      return { data };
    };
    const res = await buildRTI({ count: 60, lights, basis, width: W, height: H, loadFrame: async (i) => frame(lights[i]) });
    assert.equal(res.info.nplanes, 3 * (basis === 'ptm' ? 6 : 9));
    const L = lights[30], out = renderRTI(res.info, res.planes, L[0], L[1]), ref = frame(L).data;
    let err = 0;
    for (let i = 0; i < out.length; i++) err = Math.max(err, Math.abs(out[i] - ref[i]));
    assert.ok(err <= 14, `max error ${err}`);
    let worst = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, n = [0, 1, 2].map((c) => (res.normals[i + c] / 255) * 2 - 1), t = normal(x, y);
      worst = Math.max(worst, (Math.acos(Math.min(1, (n[0] * t[0] + n[1] * t[1] + n[2] * t[2]) / Math.hypot(...n))) * 180) / Math.PI);
    }
    assert.ok(worst < 4, `worst normal error ${worst.toFixed(2)}°`);
  });
}

test('demo capture: the lights found on the sphere are the lights it was rendered with', async () => {
  const W = 800, H = 600;
  const s = demoScene('textile', W, H, null);
  const hs = await detectAll({ count: s.lights.length, sphere: s.sphere, frameWidth: W, loadFrame: async (i) => ({ data: s.render(i), width: W, height: H }) });
  const off = hs.map((h, i) => (h.valid ? (Math.acos(Math.min(1, h.dir.reduce((t, v, k) => t + v * s.lights[i][k], 0))) * 180) / Math.PI : 99));
  assert.ok(Math.max(...off) < 2, `worst light ${Math.max(...off).toFixed(2)}° off`);
});

test('zip: valid for the system unzip, round trip, deflated entries, USDZ alignment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  const f = join(dir, 't.zip');
  const b = await zipBlob([{ name: 'a/info.json', data: '{"x":1}' }, { name: 'a/é.bin', data: new Blob([new Uint8Array([1, 2, 3])]) }]);
  writeFileSync(f, Buffer.from(await b.arrayBuffer()));
  assert.match(execFileSync('unzip', ['-t', f]).toString(), /No errors detected/);
  const l = await readZip(b);
  assert.deepEqual(l.map((e) => e.name), ['a/info.json', 'a/é.bin']);
  assert.equal(await (await l[0].blob()).text(), '{"x":1}');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  writeFileSync(join(dir, 'long.txt'), 'textile '.repeat(5000));
  execFileSync('zip', ['-q', '-9', 'd.zip', 'long.txt'], { cwd: dir });
  const d = await readZip(new Blob([readFileSync(join(dir, 'd.zip'))]));
  assert.equal((await (await d[0].blob()).text()).length, 40000);
  await assert.rejects(readZip(new Blob(['not a zip, but long enough to look for one'])), /isn't a zip/);
  const usd = Buffer.from(await (await zipBlob([{ name: 'a.usda', data: '#usda 1.0' }, { name: 'base.png', data: 'x'.repeat(99) }], { align: 64 })).arrayBuffer());
  for (const mark of ['#usda', 'xxxx']) assert.equal(usd.indexOf(mark) % 64, 0);
});

test('lights from a file, exclusions, and handing on a calibration', () => {
  const m = newMeta('t', 'files');
  m.frames = ['a.jpg', 'b.jpg', 'c.jpg'];
  const lp = parseLP('a.jpg 1 0 1\nb.jpg 0 1 1\nc.jpg 0 0 1\n', 'dome');
  assert.equal(applyLights(m, lp).count, 3);
  m.excluded = [1];
  assert.deepEqual(usableIndices(m), [0, 2]);
  const setup = { width: 100, height: 50, zoom: 1, whiteBalance: [2, 1, 2] };
  const other = { name: 'pallet', setup, pallet: { mmPerPixel: 0.1, observed: [[1, 1, 1]], fit: {}, reference: {}, date: '2026-01-02T00:00:00Z' } };
  assert.equal(takePallet({ ...m, setup: { ...setup, zoom: 1.3 } }, other), false);
  const n = { ...m, setup: { ...setup, whiteBalance: [1.5, 1, 2.6] } };
  assert.ok(takePallet(n, other) && !n.pallet.fit && n.pallet.mmPerPixel === 0.1);
  n.rti = { date: '2020-01-01T00:00:00Z' };
  assert.equal(rebuildReason(n), 'pallet');
});

test('exports come back in: RTI, photos + .lp, and a whole project', async () => {
  const lights = parseLP(asset('dome-24.lp')).directions;
  const m = newMeta('Silk: 1/2', 'camera');
  m.frames = lights.map((_, i) => `frame_${String(i).padStart(3, '0')}.jpg`);
  m.highlights = lights.map((dir) => ({ x: 0, y: 0, valid: true, dir }));
  m.lightsFrom = 'dome';
  m.rti = { basis: 'ptm', width: 4, height: 3, lightsUsed: 24, date: '2026-01-01T00:00:00Z', seconds: 1 };
  const { info } = await buildRTI({ count: 24, lights, basis: 'ptm', width: 4, height: 3, loadFrame: async () => ({ data: new Uint8ClampedArray(48).fill(90) }) });
  const disk = new Map([['rti/info.json', new Blob([JSON.stringify(info)])], ['rti/normals.png', new Blob(['n'])]]);
  for (let j = 0; j < 6; j++) disk.set(`rti/plane_${j}.jpg`, new Blob([`p${j}`]));
  m.frames.forEach((f) => disk.set(`frames/${f}`, new Blob([f])));
  const load = async (p) => disk.get(p) ?? null;

  const rti = await rtiExport(m, load, [{ name: 'index.html', data: '<html>' }]);
  let l = await readZip(await zipBlob(rti.entries));
  let c = classify(l);
  assert.equal(c.rti, 'Silk. 1-2 RTI/');
  const back = await readRTI(l, c.rti);
  assert.equal(back.info.nplanes, 18);
  assert.deepEqual([...back.files.keys()].sort(), ['normals.png', 'plane_0.jpg', 'plane_1.jpg', 'plane_2.jpg', 'plane_3.jpg', 'plane_4.jpg', 'plane_5.jpg']);
  await assert.rejects(readRTI(l.filter((f) => !/plane_3/.test(f.name)), c.rti), /plane_3.jpg is missing/);

  const cap = await captureExport(m, load);
  c = classify(files(cap.entries));
  assert.equal(c.photos.length, 24);
  assert.equal((await readLP(c.lp)).directions.length, 24);

  const whole = await projectExport(m, load, [...disk.keys()]);
  l = await readZip(await zipBlob(whole.entries));
  c = classify(l);
  assert.deepEqual(c.projects, ['Silk. 1-2/']);
  const p = await readProject(l, c.projects[0]);
  assert.equal(p.meta.name, 'Silk: 1/2');
  assert.equal(p.files.size, 24 + 8);
});
