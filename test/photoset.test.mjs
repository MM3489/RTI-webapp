// Taking photos out of a scan and putting photos in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { removePhotos, insertPhotos, freeLeds, ledsOf, frameNames, photosChanged } from '../lib/photoset.js';
import { newMeta, applyLights, usableIndices, rebuildReason } from '../lib/project.js';

const lamps = (n) => ({ name: 'dome', names: Array.from({ length: n }, (_, i) => `${i + 1}`), directions: Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [0.6 * Math.cos(a), 0.6 * Math.sin(a), 0.8]; }) });
const scan = (n, lp = lamps(n)) => { const m = Object.assign(newMeta('scan', 'files'), { frames: Array.from({ length: n }, (_, i) => `IMG_${100 + i}.jpg`), frameWidth: 40, frameHeight: 30 }); if (lp) applyLights(m, lp); return m; };
const dirOf = (m, name) => m.highlights[m.frames.indexOf(name)].dir;

test('a photo taken out: the others keep their own light', () => {
  const lp = lamps(10), m = scan(10, lp);
  m.excluded = [1, 4, 8];
  m.compositeCount = 10;
  assert.deepEqual(removePhotos(m, [4, 6]), ['IMG_104.jpg', 'IMG_106.jpg']);
  assert.equal(m.frames.length, 8);
  assert.deepEqual(m.excluded, [1, 6]); // photo 104 is gone, 108 moved up two places
  assert.deepEqual(dirOf(m, 'IMG_109.jpg'), lp.directions[9]);
  assert.equal(m.compositeCount, undefined);
  assert.deepEqual(freeLeds(m, 4, 10), [4]);
  assert.deepEqual(freeLeds(m, 5, 10), [6]);
  assert.deepEqual(freeLeds(m, 8, 10), []);
});

test('a photo put back in the open place gets the light of that LED', () => {
  const lp = lamps(10), m = scan(10, lp);
  removePhotos(m, [4]);
  m.excluded = [3, 4];
  const [led] = freeLeds(m, 4, 10);
  insertPhotos(m, 4, [{ name: 'again.jpg', led, highlight: { x: 0, y: 0, valid: true, dir: lp.directions[led] } }]);
  assert.deepEqual(ledsOf(m), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(m.excluded, [3, 5]);
  assert.deepEqual(dirOf(m, 'again.jpg'), lp.directions[4]);
  assert.deepEqual(applyLights(m, lp), { count: 10, how: 'led' });
  assert.deepEqual(dirOf(m, 'IMG_109.jpg'), lp.directions[9]);
});

test('without light directions the order is all that changes', () => {
  const m = scan(5, null);
  removePhotos(m, [0]);
  insertPhotos(m, 2, [{ name: 'a.jpg' }, { name: 'b.jpg' }]);
  assert.deepEqual(m.frames, ['IMG_101.jpg', 'IMG_102.jpg', 'a.jpg', 'b.jpg', 'IMG_103.jpg', 'IMG_104.jpg']);
  assert.equal(m.highlights, undefined);
  assert.equal(m.leds, undefined);
  assert.equal(applyLights(m, lamps(6)).how, 'order'); // a missing photo in the right place makes the order fit
});

test('a new photo without a direction is not used', () => {
  const m = scan(6);
  insertPhotos(m, 6, [{ name: 'extra.jpg' }]);
  assert.deepEqual(usableIndices(m), [0, 1, 2, 3, 4, 5]);
  assert.equal(ledsOf(m), null);
  assert.deepEqual(freeLeds(m, 3, 6), []);
});

test('the RTI is out of date after a change, and not after undoing it', () => {
  const m = scan(6);
  m.rti = { date: '2026-01-01T00:00:00Z', light: 'evened out' };
  const before = structuredClone(m);
  assert.equal(photosChanged(m), false);
  removePhotos(m, [2]);
  assert.equal(rebuildReason(m), 'photos');
  assert.equal(rebuildReason(before), null);
  insertPhotos(m, 2, [{ name: 'IMG_102.jpg', led: 2, highlight: before.highlights[2] }]);
  assert.equal(rebuildReason(m), null);
  m.excluded = [0];
  assert.equal(rebuildReason(m), 'photos');
});

test('file names go before guessed LED numbers, and LED numbers from the dome before file names', () => {
  const m = scan(3), named = { name: 'other', names: ['IMG_102.jpg', 'IMG_101.jpg', 'IMG_100.jpg'], directions: [[0, 0, 1], [0, 1, 0], [1, 0, 0]] };
  assert.equal(applyLights(m, named).how, 'name');
  assert.deepEqual(dirOf(m, 'IMG_100.jpg'), [1, 0, 0]);
  const d = Object.assign(scan(3, null), { leds: { 'IMG_100.jpg': 0, 'IMG_101.jpg': 1, 'IMG_102.jpg': 2 } });
  assert.equal(applyLights(d, named).how, 'led');
});

test('names of new photos never repeat a name in the scan', () => {
  assert.deepEqual(frameNames(['a.jpg', 'dir/b.JPG'], ['c.jpg']), ['a.jpg', 'b.JPG']);
  assert.deepEqual(frameNames(['image.jpg', 'image.jpg']), ['frame_000.jpg', 'frame_001.jpg']);
  assert.deepEqual(frameNames(['frame_001.jpg'], ['frame_000.jpg', 'frame_001.jpg', 'frame_003.jpg']), ['frame_004.jpg']);
  assert.deepEqual(frameNames(['frame_000.png'], ['frame_000.jpg', 'frame_002.jpg']), ['frame_000.png']);
  assert.deepEqual(frameNames(['x.jpg', 'X.jpg'], ['frame_002.jpg', 'frame_004.jpg']), ['frame_003.jpg', 'frame_005.jpg']);
});
