// Scale and colour from the calibration pallet: a black hand tool that is pushed into the dome, with two
// checkered marks 50 mm apart at its tip and a card with 12 colour patches behind them.
// Port of ios/RelightCam/Core/PalletCalibration.swift and PalletReading.swift. No browser APIs here, so
// the maths also runs in Node (test/pallet.test.mjs).

export const LAYOUT = {
  markDistanceMM: 50,       // between the centres of the two marks
  patchSideMM: 12.4,
  patchPitchMM: 13.4,
  cardCentreMM: [0, -54.2], // seen from the point between the marks (x to the right mark, y to the tip)
  columns: 4,
  names: ['paper white', 'light grey', 'mid grey', 'black', 'red', 'orange', 'yellow', 'green',
    'blue', 'cyan', 'magenta', 'brown'],
};
export const PATCHES = LAYOUT.names.length;
const NEUTRALS = [0, 1, 2, 3]; // first row, from white to black

/** centre of patch i in mm, same axes as cardCentreMM */
export function patchCentreMM(i) {
  return [LAYOUT.cardCentreMM[0] + ((i % LAYOUT.columns) - 1.5) * LAYOUT.patchPitchMM,
    LAYOUT.cardCentreMM[1] + (1 - Math.floor(i / LAYOUT.columns)) * LAYOUT.patchPitchMM];
}

// ---------- pose: { left: [x, y], right: [x, y] } in photo pixels, y down ----------
export const markDistancePX = (p) => Math.hypot(p.right[0] - p.left[0], p.right[1] - p.left[1]);
export const poseIsValid = (p) => { const d = markDistancePX(p); return Number.isFinite(d) && d >= 20; };
export const mmPerPixel = (p) => LAYOUT.markDistanceMM / markDistancePX(p);
export const swapped = (p) => ({ left: p.right, right: p.left });
export const samePose = (a, b) => !!a && !!b && ['left', 'right'].every((k) => a[k][0] === b[k][0] && a[k][1] === b[k][1]);

/** mm on the pallet (x to the right mark, y to the tip, origin between the marks) → photo pixel */
export function posePixel(p, x, y) {
  const d = markDistancePX(p);
  const s = d / LAYOUT.markDistanceMM;
  const ux = (p.right[0] - p.left[0]) / d, uy = (p.right[1] - p.left[1]) / d;
  // photo y points down, so the direction of the tip is (uy, -ux)
  return [(p.left[0] + p.right[0]) / 2 + s * (x * ux + y * uy), (p.left[1] + p.right[1]) / 2 + s * (x * uy - y * ux)];
}

/** corners of patch i in photo pixels */
export function patchCorners(p, i) {
  const c = patchCentreMM(i), h = LAYOUT.patchSideMM / 2;
  return [[-h, h], [h, h], [h, -h], [-h, -h]].map(([dx, dy]) => posePixel(p, c[0] + dx, c[1] + dy));
}

// ---------- colour maths ----------
export const decodeSRGB = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const encodeSRGB = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export const luminance = (c) => 0.2126729 * c[0] + 0.7151522 * c[1] + 0.0721750 * c[2];
const apply3 = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);

export function inverse3(m) {
  const cof = (r, c) => {
    const r1 = (r + 1) % 3, r2 = (r + 2) % 3, c1 = (c + 1) % 3, c2 = (c + 2) % 3;
    return m[r1][c1] * m[r2][c2] - m[r1][c2] * m[r2][c1];
  };
  const det = m[0][0] * cof(0, 0) + m[0][1] * cof(0, 1) + m[0][2] * cof(0, 2);
  const size = Math.abs(m[0][0] * m[1][1] * m[2][2]);
  if (!Number.isFinite(det) || !(size > 0) || Math.abs(det) <= 1e-9 * size) return null;
  return [0, 1, 2].map((r) => [0, 1, 2].map((c) => cof(c, r) / det));
}

// linear sRGB (D65) → XYZ adapted to D50 (Bradford), and back
const TO_XYZ50 = [[0.4360747, 0.3850649, 0.1430804], [0.2225045, 0.7168786, 0.0606169], [0.0139322, 0.0971045, 0.7141733]];
const FROM_XYZ50 = inverse3(TO_XYZ50);
const WHITE50 = [0.96422, 1.0, 0.82521];

/** CIELAB (D50) of a linear sRGB colour */
export function labFromLinear(rgb) {
  const f = apply3(TO_XYZ50, rgb).map((v, i) => {
    const t = v / WHITE50[i];
    return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
  });
  return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
}

export function linearFromLab(lab) {
  const fy = (lab[0] + 16) / 116;
  const xyz = [fy + lab[1] / 500, fy, fy - lab[2] / 200].map((f, i) => {
    const cube = f ** 3;
    return (cube > 216 / 24389 ? cube : ((116 * f - 16) * 27) / 24389) * WHITE50[i];
  });
  return apply3(FROM_XYZ50, xyz);
}

/** CIEDE2000 colour difference (Sharma, Wu & Dalal, 2005) */
export function deltaE00(p, q) {
  const rad = Math.PI / 180;
  const cm7 = ((Math.hypot(p[1], p[2]) + Math.hypot(q[1], q[2])) / 2) ** 7;
  const g = 0.5 * (1 - Math.sqrt(cm7 / (cm7 + 25 ** 7)));
  const a1 = (1 + g) * p[1], a2 = (1 + g) * q[1];
  const C1 = Math.hypot(a1, p[2]), C2 = Math.hypot(a2, q[2]);
  const hue = (a, b) => {
    if (a === 0 && b === 0) return 0;
    const h = Math.atan2(b, a) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1 = hue(a1, p[2]), h2 = hue(a2, q[2]);
  const dL = q[0] - p[0], dC = C2 - C1;
  let dh = 0, hm = h1 + h2;
  if (C1 * C2 !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
    if (Math.abs(h1 - h2) <= 180) hm = (h1 + h2) / 2;
    else hm = (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  }
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const Lm = (p[0] + q[0]) / 2, Cm = (C1 + C2) / 2;
  const t = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad)
    - 0.20 * Math.cos((4 * hm - 63) * rad);
  const l50 = (Lm - 50) ** 2;
  const sl = 1 + (0.015 * l50) / Math.sqrt(20 + l50), sc = 1 + 0.045 * Cm, sh = 1 + 0.015 * Cm * t;
  const Cm7 = Cm ** 7;
  const rt = -2 * Math.sqrt(Cm7 / (Cm7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad);
  const x = dL / sl, y = dC / sc, z = dH / sh;
  return Math.sqrt(Math.max(0, x * x + y * y + z * z + rt * y * z));
}

// ---------- reference colours ----------
// { name, measured, lab: [[L, a, b] × 12] }: measured with a spectrophotometer (CIELAB, D50, 2°), or read
// from an earlier scan, which makes scans comparable but says nothing about the true colour.

/** CSV with one row per patch: commas, or semicolons/tabs with decimal commas, BOM, any line ends. */
export function parseReferenceCSV(csv, name) {
  const rows = csv.replace(/\uFEFF/g, '').split(/\r\n|\r|\n/).map((r) => r.trim()).filter(Boolean);
  const noColumns = new Error('The file needs a header with the columns vlakje, gemeten_L, gemeten_a and gemeten_b (or patch, L, a and b).');
  if (!rows.length) throw noColumns;
  const sep = rows[0].includes(';') ? ';' : rows[0].includes('\t') ? '\t' : ',';
  const cells = (r) => r.split(sep).map((c) => c.replace(/^[ "]+|[ "]+$/g, ''));
  const heads = cells(rows[0]).map((c) => c.toLowerCase());
  const column = (...names) => { for (const n of names) { const i = heads.indexOf(n); if (i >= 0) return i; } return -1; };
  const cp = column('vlakje', 'patch'), cl = column('gemeten_l', 'l', 'l*'), ca = column('gemeten_a', 'a', 'a*'), cb = column('gemeten_b', 'b', 'b*');
  if ([cp, cl, ca, cb].some((i) => i < 0)) throw noColumns;
  const number = (s) => {
    if (s === undefined || s === '') return null;
    const v = Number((sep === ',' ? s : s.replace(/,/g, '.')).replace(/−/g, '-'));
    return Number.isFinite(v) ? v : null;
  };
  const lab = new Array(PATCHES).fill(null);
  for (const r of rows.slice(1)) {
    const c = cells(r);
    if (!/^\d+$/.test(c[cp] ?? '')) continue;
    const p = parseInt(c[cp], 10);
    const v = [number(c[cl]), number(c[ca]), number(c[cb])];
    if (p < 1 || p > PATCHES || v.includes(null)) continue;
    if (v[0] < 0 || v[0] > 100 || Math.abs(v[1]) > 128 || Math.abs(v[2]) > 128) {
      throw new Error(`Patch ${p} has values outside L 0…100 or a, b −128…128.`);
    }
    lab[p - 1] = v;
  }
  const missing = lab.flatMap((v, i) => (v ? [] : [i + 1]));
  if (missing.length) throw new Error(`No measured L, a and b for patch ${missing.join(', ')}.`);
  if (!NEUTRALS.slice(1).every((i) => lab[i - 1][0] > lab[i][0])) {
    throw new Error("Patches 1 to 4 should run from white to black, but their L values don't. Are the rows in the right order?");
  }
  return { name, measured: true, lab };
}

/**
 * The patches of one scan as the reference for later scans. The photo's exposure is arbitrary, so the
 * colours are scaled until the paper white reflects 90 %.
 */
export function referenceFromScan(observed, name) {
  const y = Math.max(luminance(observed[0]), 1e-6);
  return { name, measured: false, lab: observed.map((c) => labFromLinear(c.map((v) => (v * 0.9) / y))) };
}

// ---------- colour correction ----------
// fit = { matrix, tone, deltaE, deltaEBefore }: matrix × (linear sRGB)^tone = colours as in the reference,
// at the photo's own exposure. The exponent undoes the contrast the camera adds.

/** linear value from which the white patch counts as overexposed */
export const CLIPPED = 0.97;
export const FIT_ERRORS = {
  greysOutOfOrder: "The grey row doesn't run from white to black here. Check that the two marks sit on the checkered corners.",
  overexposed: "The white patch is overexposed, so the colours can't be corrected. Lower the brightness and capture again.",
  tooDark: 'The colour card is too dark in these photos.',
  degenerate: "The patches don't differ enough in colour. Check the position of the marks.",
};
class FitError extends Error { constructor(code) { super(FIT_ERRORS[code]); this.code = code; } }

/** Throws when a colour fit would be meaningless. */
export function checkPatches(observed) {
  const y = NEUTRALS.map((i) => luminance(observed[i]));
  if (!NEUTRALS.slice(1).every((i) => y[i - 1] > y[i] * 1.05)) throw new FitError('greysOutOfOrder');
  if (Math.max(...observed[0]) >= CLIPPED) throw new FitError('overexposed');
  if (y[0] <= 0.02) throw new FitError('tooDark');
}

const correct = (rgb, m, tone) => apply3(m, rgb.map((v) => Math.max(v, 0) ** tone));
export const applyFit = (fit, rgb) => correct(rgb, fit.matrix, fit.tone);
const difference = (rgb, lab, f) => deltaE00(labFromLinear(correct(rgb, f.matrix, f.tone)), lab);

/** Weighted least squares for M with M·observed ≈ target; dark patches weigh more (lightness ~ cube root). */
function solve(obs, target, idx) {
  const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const i of idx) {
    const w = (Math.max(luminance(target[i]), 0) + 0.02) ** (-4 / 3);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      a[r][c] += w * obs[i][r] * obs[i][c];
      b[r][c] += w * target[i][r] * obs[i][c];
    }
  }
  const inv = inverse3(a);
  return inv && [0, 1, 2].map((r) => [0, 1, 2].map((c) => b[r][0] * inv[0][c] + b[r][1] * inv[1][c] + b[r][2] * inv[2][c]));
}

/** The exponent, with its best matrix, that gives the smallest colour differences on the patches in idx. */
function search(obs, lab, idx) {
  const target = lab.map(linearFromLab);
  let best = null, lowest = Infinity;
  const attempt = (tone) => {
    const matrix = solve(obs.map((c) => c.map((v) => Math.max(v, 0) ** tone)), target, idx);
    if (!matrix) return;
    let sum = 0;
    for (const i of idx) sum += difference(obs[i], lab[i], { matrix, tone }) ** 2;
    if (sum < lowest) { lowest = sum; best = { matrix, tone }; }
  };
  for (let i = 0; i <= 20; i++) attempt(0.5 + 0.05 * i); // 0.5 … 1.5
  if (!best) return null;
  const coarse = best.tone;
  for (let i = -4; i <= 4; i++) if (i) attempt(coarse + 0.01 * i);
  return best;
}

export function fitColour(observed, reference) {
  checkPatches(observed);
  const all = observed.map((_, i) => i);
  const best = search(observed, reference.lab, all);
  if (!best) throw new FitError('degenerate');
  // each patch is tested with a correction made from the other 11
  const deltaE = all.map((i) => {
    const part = search(observed, reference.lab, all.filter((j) => j !== i));
    if (!part) throw new FitError('degenerate');
    return difference(observed[i], reference.lab[i], part);
  });
  const whiteIn = luminance(observed[0]);
  const gain = luminance(linearFromLab(reference.lab[0])) / whiteIn;
  const deltaEBefore = all.map((i) => deltaE00(labFromLinear(observed[i].map((v) => v * gain)), reference.lab[i]));
  // keep the photo's exposure: the paper white stays as bright as it was
  const whiteOut = luminance(correct(observed[0], best.matrix, best.tone));
  if (!(whiteOut > 1e-6)) throw new FitError('degenerate');
  const k = whiteIn / whiteOut;
  return { matrix: best.matrix.map((r) => r.map((v) => v * k)), tone: best.tone, deltaE, deltaEBefore };
}

export function median(v) {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return 0;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

/** The patches as a table, to report the colour error of a scan. Linear RGB, Lab D50, ΔE00. */
export function calibrationCSV(c) {
  let s = 'patch,name,photo_R,photo_G,photo_B,reference_L,reference_a,reference_b,deltaE00_uncorrected,deltaE00_corrected\n';
  c.observed.forEach((rgb, i) => {
    const cells = [i + 1, LAYOUT.names[i], ...rgb.map((v) => v.toFixed(5)),
      ...(c.reference ? c.reference.lab[i].map((v) => v.toFixed(2)) : ['', '', '']),
      ...(c.fit ? [c.fit.deltaEBefore[i].toFixed(2), c.fit.deltaE[i].toFixed(2)] : ['', ''])];
    s += `${cells.join(',')}\n`;
  });
  return s;
}

/** Camera settings that decide whether a calibration also holds for another scan. */
export function sameScale(a, b) {
  return !!a && !!b && (a.device ?? '') === (b.device ?? '') && a.zoom != null && b.zoom != null && a.width === b.width && a.height === b.height && Math.abs(a.zoom - b.zoom) < 0.01;
}
export function sameColour(a, b) {
  const p = a?.whiteBalance, q = b?.whiteBalance;
  return !!p && !!q && p.length === q.length && p.every((v, i) => Math.abs(v - q[i]) <= 0.01 * Math.abs(q[i]));
}

// ---------- reading the photos ----------
/** LEDs lower than this throw the shadow of the pallet's handle on the card */
const MIN_ELEVATION = 40;
export const DECODE = Float64Array.from({ length: 256 }, (_, i) => decodeSRGB(i / 255));

/** Which photos to average for the colours: lit from ≥ 40° above the cloth, or all when there are < 4. */
export function framesForColour(directions) {
  const z = Math.sin((MIN_ELEVATION * Math.PI) / 180);
  const high = directions.filter((d) => d.dir[2] >= z).map((d) => d.index);
  return high.length >= 4 ? { indices: high, highOnly: true } : { indices: directions.map((d) => d.index), highOnly: false };
}

/** Mean linear RGB of the middle half of each patch in one RGBA photo; null when a patch lies outside it. */
export function readPatches(rgba, width, height, pose) {
  if (!poseIsValid(pose) || rgba.length < width * height * 4) return null;
  const n = 24, half = LAYOUT.patchSideMM / 4;
  const out = [];
  for (let i = 0; i < PATCHES; i++) {
    const c = patchCentreMM(i);
    const sum = [0, 0, 0];
    for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
      const p = posePixel(pose, c[0] + half * ((2 * (ix + 0.5)) / n - 1), c[1] + half * ((2 * (iy + 0.5)) / n - 1));
      if (p[0] < 0 || p[1] < 0 || p[0] >= width || p[1] >= height) return null;
      const o = (Math.floor(p[1]) * width + Math.floor(p[0])) * 4;
      for (let k = 0; k < 3; k++) sum[k] += DECODE[rgba[o + k]];
    }
    out.push(sum.map((v) => v / (n * n)));
  }
  return out;
}

function hasGreyRow(seen) {
  if (!seen) return false;
  try { checkPatches(seen); return true; } catch (e) { return e.code === 'overexposed'; }
}

/**
 * Scale from the marks, and the colours of the card averaged over the photos. `pose` is in full-size
 * photo pixels; loadFrame(i) returns { data, width, height }, scaled as the caller likes.
 * @returns {{ calibration, problem: string|null }} problem = why the colours couldn't be used
 */
export async function readPallet({ count, loadFrame, frameWidth, pose, reference = null, progress = () => {} }) {
  if (!poseIsValid(pose) || !(frameWidth > 0)) throw new Error('Put the two marks 50 mm apart on the pallet.');
  const cal = { left: pose.left, right: pose.right, mmPerPixel: mmPerPixel(pose), observed: [], photosUsed: 0, date: isoNow() };
  if (reference) cal.reference = reference;
  let sum = Array.from({ length: PATCHES }, () => [0, 0, 0]);
  for (let n = 0; n < count; n++) {
    const img = await loadFrame(n);
    const s = img.width / frameWidth;
    const look = (p) => readPatches(img.data, img.width, img.height, { left: p.left.map((v) => v * s), right: p.right.map((v) => v * s) });
    let seen = look(pose);
    // left and right mark mixed up? then the card is on the other side of them
    if (n === 0 && !hasGreyRow(seen)) {
      const other = look(swapped(pose));
      if (hasGreyRow(other)) {
        pose = swapped(pose);
        cal.left = pose.left; cal.right = pose.right;
        seen = other;
      }
    }
    if (!seen) return { calibration: cal, problem: "The colour card isn't completely in the photo, so only the scale was read." };
    // one overexposed photo would spoil the average without showing in it
    if (Math.max(...seen[0]) >= CLIPPED) return { calibration: cal, problem: FIT_ERRORS.overexposed };
    sum = sum.map((c, i) => c.map((v, k) => v + seen[i][k] / count));
    progress((n + 1) / count);
  }
  if (!count) return { calibration: cal, problem: null };
  try {
    checkPatches(sum);
    cal.observed = sum;
    cal.photosUsed = count;
    if (reference) cal.fit = fitColour(sum, reference);
  } catch (e) {
    return { calibration: cal, problem: e.message };
  }
  return { calibration: cal, problem: null };
}

/** ISO 8601 without milliseconds: the iPhone app reads the same project files, and its decoder is strict. */
export const isoNow = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, 'Z');

/** Applies a colour fit to whole photos: sRGB bytes → linear → tone and matrix → sRGB 0…1, separate planes. */
export function colourCorrector(fit) {
  const m = Float32Array.from(fit.matrix.flat());
  const dec = Float32Array.from(DECODE, (v) => v ** fit.tone);
  const steps = 4096;
  const enc = Float32Array.from({ length: steps + 2 }, (_, i) => encodeSRGB(Math.min(i, steps) / steps));
  return (rgba, count, planes) => {
    for (let c = 0; c < 3; c++) {
      const m0 = m[c * 3], m1 = m[c * 3 + 1], m2 = m[c * 3 + 2];
      const out = planes[c];
      for (let i = 0, o = 0; i < count; i++, o += 4) {
        const v = m0 * dec[rgba[o]] + m1 * dec[rgba[o + 1]] + m2 * dec[rgba[o + 2]];
        const x = (v < 0 ? 0 : v > 1 ? 1 : v) * steps;
        const j = x | 0;
        out[i] = enc[j] + (enc[j + 1] - enc[j]) * (x - j);
      }
    }
  };
}
