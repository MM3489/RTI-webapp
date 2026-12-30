// Which scans belong to one cloth, which white sheet a scan uses, and when an RTI is out of date.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../lib/project.js';
import { projectExport } from '../lib/exchange.js';

const frames = ['1.jpg', '2.jpg', '3.jpg'];
const scan = (id, more = {}) => ({ id, meta: { ...P.newMeta(id, 'camera'), created: '2026-01-01T00:00:00Z', frames, frameWidth: 30, frameHeight: 40, leds: { '1.jpg': 0, '2.jpg': 1, '3.jpg': 2 }, highlights: frames.map(() => ({ valid: true, dir: [0, 0, 1] })), ...more } });

test('pieces of one cloth, in order', () => {
  const a = scan('a'), b = scan('b', { follows: { scan: 'a', moved: 'left' } }), c = scan('c', { follows: { scan: 'Folder B', moved: 'up' } }), d = scan('d');
  b.meta.folder = 'Folder B'; // as in a backup from the iPhone app
  const all = [d, c, b, a];
  for (const p of [a, b, c]) assert.deepEqual(P.piecesOf(p, all).map((q) => [q.scan.id, q.previous]), [['a', undefined], ['b', 0], ['c', 1]]);
  assert.deepEqual(P.piecesOf(d, all).map((q) => q.scan.id), ['d']);
  assert.deepEqual(P.piecesOf(b, [b, c]).map((q) => q.scan.id), ['b', 'c'], 'the first piece was deleted');
  a.meta.follows = { scan: 'c' };
  assert.equal(P.piecesOf(a, all).length, 3, 'a circle ends');
});

test('a white sheet is used for the scan it fits', () => {
  const setup = { device: 'x', zoom: 2, width: 40, height: 30 }, a = scan('a', { setup }), b = scan('b', { follows: { scan: 'a' } }), other = scan('other');
  const sheet = scan('w', { white: true, frames: ['x.jpg', 'y.jpg', 'z.jpg'], leds: { 'x.jpg': 2, 'y.jpg': 1, 'z.jpg': 0 }, setup });
  const all = [a, b, other, sheet];
  assert.deepEqual(P.whitePhotos(a.meta, sheet.meta), [2, 1, 0], 'by LED, not by order');
  assert.equal(P.whiteSheetFor(a, all), sheet, 'same camera and zoom');
  assert.equal(P.whiteSheetFor(b, all), sheet, 'the piece it lies against uses it');
  assert.equal(P.whiteSheetFor(other, all), null);
  other.meta.whiteFrom = 'w';
  assert.equal(P.whiteSheetFor(other, all), sheet, 'chosen by hand');
  other.meta.frameWidth = 31;
  assert.equal(P.whiteSheetFor(other, all), null, 'another photo size');
  delete sheet.meta.leds['z.jpg'];
  assert.equal(P.whitePhotos(a.meta, sheet.meta), null, 'one LED is missing');
});

test('an RTI asks to be rebuilt for even light', () => {
  const { meta } = scan('a');
  meta.rti = { date: '2026-01-02T00:00:00Z' };
  assert.equal(P.rebuildReason(meta), 'light');
  meta.rti.light = 'evened out';
  assert.equal(P.rebuildReason(meta), null);
  assert.equal(P.rebuildReason(meta, { created: '2026-01-01T00:00:00Z' }), null, 'that sheet was there already');
  assert.equal(P.rebuildReason(meta, { created: '2026-01-03T00:00:00Z' }), 'white');
});

test('a backup names the scan that a piece follows by its folder', async () => {
  const b = scan('b', { follows: { scan: 'id-of-a', moved: 'left' }, whiteFrom: 'id-of-w', folder: 'old' });
  const { entries } = await projectExport(b.meta, async () => new Blob(['x']), [], 'Silk 12/3');
  const data = entries.find((e) => e.name.endsWith('project.json')).data, m = JSON.parse(typeof data === 'string' ? data : await new Blob([data]).text());
  assert.equal(m.follows.moved, 'left');
  assert.ok(m.follows.scan.startsWith('Silk') && !m.follows.scan.includes('/'));
  assert.ok(!('whiteFrom' in m) && !('folder' in m));
  assert.equal(b.meta.follows.scan, 'id-of-a', 'the scan itself is unchanged');
});
