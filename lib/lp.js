// Light directions from a relight .lp file: an optional first line with the number of lights, then one
// line per light, "<image name> <x> <y> <z>", in relight's convention (x right, y up, z towards the camera).
// For a light dome, line n is LED n (MIDI note n, counted from 0).
// Port of ios/RelightCam/Core/LightPositions.swift.

export class LPError extends Error {}

/** Accepts spaces or tabs, Windows line ends, blank lines and # comments. Vectors are normalised. */
export function parseLP(text, name = 'lights.lp') {
  const lines = [];
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (l && !l.startsWith('#')) lines.push([i + 1, l]);
  });
  if (!lines.length) throw new LPError('The file has no light positions.');
  let declared = null;
  if (/^\d+$/.test(lines[0][1])) {
    declared = parseInt(lines[0][1], 10);
    lines.shift();
  }
  const names = [];
  const directions = [];
  for (const [n, l] of lines) {
    const parts = l.split(/[ \t]+/);
    const nums = parts.slice(-3).map(Number);
    if (parts.length < 3 || nums.some((v) => !Number.isFinite(v))) {
      throw new LPError(`Line ${n} isn't a light position ("name x y z"): ${l}`);
    }
    const len = Math.hypot(...nums);
    if (len < 1e-9) throw new LPError(`Line ${n} isn't a light position ("name x y z"): ${l}`);
    directions.push(nums.map((v) => v / len));
    names.push(parts.length > 3 ? parts.slice(0, -3).join(' ') : `${directions.length}`);
  }
  if (declared !== null && declared !== directions.length) {
    throw new LPError(`The file says ${declared} lights but lists ${directions.length}.`);
  }
  if (!directions.length) throw new LPError('The file has no light positions.');
  return { name, names, directions };
}

/** Writes a relight .lp for the given image names and directions. */
export function writeLP(names, directions) {
  const rows = directions.map((d, i) => `${names[i]} ${d.map((v) => v.toFixed(6)).join(' ')}`);
  return `${directions.length}\n${rows.join('\n')}\n`;
}

/** A light file to keep with a scan, so photos added later can get their direction from it */
export const lightsFile = (lp) => new Blob([writeLP(lp.names, lp.directions)], { type: 'text/plain' });

const base = (n) => n.split(/[\\/]/).pop().toLowerCase();
const stem = (n) => base(n).replace(/\.[^.]+$/, '');

/**
 * Which light belongs to each photo: by LED number when it is known, else by file name (with or without
 * extension), else in order when there are as many photos as lights (and no LED number is known).
 * @param {string[]} names  photo names, in the order they were taken
 * @param {object} lp       result of parseLP
 * @param {Object<string,number>} [leds]  LED (from 0) per photo name
 * @param {boolean} [guessed]  the LED numbers come from an earlier match, so file names go first
 * @returns {{ dirs: (number[]|null)[], leds: (number|undefined)[], how: 'led'|'name'|'order'|'none' }}
 */
export function matchLights(names, lp, leds = {}, guessed = false) {
  const L = lp.directions, out = (found, how) => ({ dirs: found.map((i) => L[i] ?? null), leds: found, how });
  const byLed = () => (names.length && names.every((n) => leds[n] !== undefined) ? out(names.map((n) => leds[n]), 'led') : null);
  const byName = () => {
    for (const key of [base, stem]) {
      const at = new Map(lp.names.map((n, i) => [key(n), i])), found = names.map((n) => at.get(key(n)));
      if (found.some((i) => i !== undefined)) return out(found, 'name');
    }
    return null;
  };
  return (guessed ? byName() ?? byLed() : byLed() ?? byName()) ?? (names.length === L.length && !names.some((n) => leds[n] !== undefined) ? out(L.map((_, i) => i), 'order') : out(names.map(() => undefined), 'none'));
}
