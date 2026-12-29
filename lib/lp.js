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

const base = (n) => n.split(/[\\/]/).pop().toLowerCase();
const stem = (n) => base(n).replace(/\.[^.]+$/, '');

/**
 * Which light belongs to each photo: by LED number when the app took the photo, else by file name (with or
 * without extension), else in order when there are as many photos as lights.
 * @param {string[]} names  photo names, in the order they were taken
 * @param {object} lp       result of parseLP
 * @param {Object<string,number>} [leds]  LED (from 0) per photo name
 * @returns {{ dirs: (number[]|null)[], how: 'led'|'name'|'order'|'none' }}
 */
export function matchLights(names, lp, leds = {}) {
  const L = lp.directions;
  if (names.length && names.every((n) => leds[n] !== undefined)) return { dirs: names.map((n) => L[leds[n]] ?? null), how: 'led' };
  for (const key of [base, stem]) {
    const byName = new Map(lp.names.map((n, i) => [key(n), i]));
    const found = names.map((n) => byName.get(key(n)));
    if (found.some((i) => i !== undefined)) return { dirs: found.map((i) => (i === undefined ? null : L[i])), how: 'name' };
  }
  if (names.length === L.length) return { dirs: L.slice(), how: 'order' };
  return { dirs: names.map(() => null), how: 'none' };
}
