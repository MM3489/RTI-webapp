// Taking photos out of a scan and putting photos in between. Everything that is kept per photo moves along:
// the light direction, the LED number, and whether the photo is left out. Pure functions on `meta`.

const none = () => ({ x: 0, y: 0, valid: false, dir: [0, 0, 1] });
const hasLights = (m) => m.highlights?.length === m.frames.length && m.frames.length > 0;

/** LED (from 0) of every photo, or null when they aren't all known */
export function ledsOf(m) {
  const l = m.frames.map((f) => m.leds?.[f]);
  return l.length && l.every((n) => n !== undefined) ? l : null;
}

/** Before the first change: which photos the RTI was made from, so it is clear when it is out of date */
export function rememberRTI(m) {
  if (!m.rti || m.rti.photos || !hasLights(m)) return;
  const out = new Set(m.excluded);
  m.rti.photos = m.frames.filter((_, i) => m.highlights[i].valid && !out.has(i));
}

/** The RTI was made from other photos than the ones that are used now */
export function photosChanged(m) {
  if (!m.rti?.photos) return false;
  const out = new Set(m.excluded), now = hasLights(m) ? m.frames.filter((_, i) => m.highlights[i].valid && !out.has(i)) : [];
  return now.length !== m.rti.photos.length || now.some((f, i) => f !== m.rti.photos[i]);
}

/**
 * Scans from before LED numbers were kept: they are written down before the order changes, so that every
 * photo keeps its own LED.
 */
function keepLeds(m) {
  if (!m.lightsFrom || !hasLights(m) || ledsOf(m)) return;
  m.leds = Object.fromEntries(m.frames.map((f, i) => [f, i]));
  m.ledsGuessed = true;
}

/** Takes the photos at these places out of the scan. Returns their names, whose files can go. */
export function removePhotos(m, places) {
  const gone = new Set(places), names = m.frames.filter((_, i) => gone.has(i)), out = new Set(m.excluded);
  rememberRTI(m);
  keepLeds(m);
  const stay = m.frames.map((_, i) => i).filter((i) => !gone.has(i));
  if (m.highlights?.length === m.frames.length) m.highlights = stay.map((i) => m.highlights[i]);
  m.frames = stay.map((i) => m.frames[i]);
  m.excluded = stay.flatMap((i, k) => (out.has(i) ? [k] : []));
  if (m.leds) for (const n of names) delete m.leds[n];
  delete m.compositeCount; // the combined picture of all photos has to be made again
  return names;
}

/**
 * LEDs without a photo between the photos at place − 1 and place; `total` = LEDs of the dome, when known.
 * Photos without an LED number are passed over.
 */
export function freeLeds(m, place, total = 0) {
  const led = (f) => m.leds?.[f], known = (f) => led(f) !== undefined;
  if (!m.frames.some(known)) return [];
  const before = m.frames.slice(0, place).findLast(known), after = m.frames.slice(place).find(known);
  const from = before === undefined ? 0 : led(before) + 1, to = after === undefined ? total : led(after);
  return from < to ? Array.from({ length: to - from }, (_, i) => from + i) : [];
}

/**
 * Puts photos in the scan before the photo at `place` (the number of photos = at the end).
 * photos: [{ name, led?, highlight? }]; without a highlight a photo has no light direction yet.
 */
export function insertPhotos(m, place, photos) {
  rememberRTI(m);
  keepLeds(m);
  const n = photos.length, lit = hasLights(m);
  m.frames.splice(place, 0, ...photos.map((p) => p.name));
  if (lit) m.highlights.splice(place, 0, ...photos.map((p) => p.highlight ?? none()));
  m.excluded = m.excluded.map((i) => (i >= place ? i + n : i));
  for (const p of photos) if (p.led !== undefined) (m.leds ??= {})[p.name] = p.led;
  delete m.compositeCount;
}

/** Names for new photos: their own when these are usable and new here, else the next free frame_000.jpg */
export function frameNames(names, taken = []) {
  const clean = names.map((n) => n.split(/[\\/]/).pop().normalize('NFC').replace(/[^\p{L}\p{N}._ -]/gu, '_'));
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (new Set([...used, ...clean.map((n) => n.toLowerCase())]).size === used.size + clean.length) return clean;
  const stems = new Set([...used].map((n) => n.replace(/\.[^.]+$/, '')));
  let k = taken.length;
  return clean.map((n) => {
    while (stems.has(`frame_${String(k).padStart(3, '0')}`)) k++;
    return `frame_${String(k++).padStart(3, '0')}.${n.split('.').pop().toLowerCase()}`;
  });
}
