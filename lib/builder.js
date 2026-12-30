// Streaming least-squares RTI fit, port of ios/RelightCam/Core/RTIBuilder.swift.
// Every pixel shares the same light directions, so the solve operator P = (AᵀA)⁻¹Aᵀ is computed once
// and each photo is added into the coefficient planes as soon as it is decoded: memory is
// O(planes × pixels), not O(photos × pixels).
//
// The core is platform-neutral: `loadFrame(i)` returns { data: RGBA Uint8(Clamped)Array, width, height }
// already scaled to W×H. Encoding the planes to JPEG/PNG is up to the caller.

import { BASES, weights, pseudoInverse } from './basis.js';
import { colourCorrector } from './pallet.js';
import { photoReader } from './light.js';

export function fitSize(width, height, maxSide) {
  const s = Math.min(1, maxSide / Math.max(width, height));
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

/** dst[at…] += w · src */
function addScaled(dst, at, src, w) {
  const d = dst.subarray(at, at + src.length);
  for (let p = 0; p < src.length; p++) d[p] += w * src[p];
}

/** 0.02 % / 99.98 % percentiles from a subsample, so 8 bits aren't wasted on a few outliers. */
export function robustRange(p) {
  const step = Math.max(1, Math.floor(p.length / 250000));
  const s = new Float32Array(Math.ceil(p.length / step));
  for (let i = 0, j = 0; i < p.length; i += step, j++) s[j] = p[i];
  s.sort();
  return [s[Math.floor((s.length - 1) * 0.0002)], s[Math.floor((s.length - 1) * 0.9998)]];
}

/**
 * @param {object} o
 * @param {number} o.count            number of photos
 * @param {number[][]} o.lights       unit light direction per photo
 * @param {'ptm'|'hsh'} o.basis
 * @param {number} o.width, o.height  output size (all frames are delivered at this size)
 * @param {(i:number)=>Promise<{data:ArrayLike<number>}>} o.loadFrame
 * @param {object} [o.colour]        colour correction from the calibration pallet (see pallet.js)
 * @param {object} [o.light]         evens out the light of every photo (see light.js)
 * @param {boolean} [o.computeNormals=true]
 * @param {(f:number,msg:string)=>void} [o.progress]
 * @returns {Promise<{coef:Float32Array, normals:Float32Array|null}>} r, g, b planes of every coefficient after
 *          each other, and x, y, z planes of the (not yet normalised) normals
 */
export async function fitPhotos(o) {
  const { count: N, lights, basis, width: W, height: H, loadFrame } = o;
  const computeNormals = o.computeNormals !== false;
  const progress = o.progress || (() => {});
  const k = BASES[basis].nCoeffs;
  if (lights.length !== N) throw new Error('Frames and lights mismatch');
  if (N < k + 2) throw new Error(`${basis.toUpperCase()} needs at least ${k + 2} photos with a known light (have ${N}).`);
  const npx = W * H;

  const P = pseudoInverse(lights.map((l) => weights(basis, l[0], l[1])), 1e-7);
  if (!P) throw new Error('Light directions are degenerate: spread the light around more.');
  const Q = computeNormals ? pseudoInverse(lights.map((l) => [l[0], l[1], l[2]]), 1e-7) : null;

  const coef = new Float32Array(3 * k * npx);
  const nrm = computeNormals ? new Float32Array(3 * npx) : null;
  // working planes of one photo: r, g, b and luminance, 0…1
  const ch = [0, 1, 2, 3].map(() => new Float32Array(npx));
  const read = o.light ? photoReader(o.colour, o.light) : null, correct = !read && o.colour ? colourCorrector(o.colour) : null;

  for (let i = 0; i < N; i++) {
    const { data } = await loadFrame(i);
    if (data.length < npx * 4) throw new Error(`Photo ${i + 1} has the wrong size`);
    if (read) read(data, W, H, i, ch);
    else if (correct) correct(data, npx, ch);
    else for (let c = 0; c < 3; c++) { const d = ch[c]; for (let p = 0, b = c; p < npx; p++, b += 4) d[p] = data[b] * (1 / 255); }
    for (let j = 0; j < k; j++) for (let c = 0; c < 3; c++) addScaled(coef, (j * 3 + c) * npx, ch[c], P[j][i]);
    if (Q) {
      const [r, g, b, lum] = ch;
      for (let p = 0; p < npx; p++) lum[p] = 0.299 * r[p] + 0.587 * g[p] + 0.114 * b[p];
      for (let d = 0; d < 3; d++) addScaled(nrm, d * npx, lum, Q[d][i]);
    }
    progress((i + 1) / N, `Fitting photo ${i + 1} of ${N}`);
    // let the event loop breathe (cancellation, UI when this runs on the main thread)
    await new Promise((r) => setTimeout(r, 0));
  }

  return { coef, normals: nrm };
}

/** Three planes (r, g, b after each other) as one 8-bit RGBA picture, each channel with its own scale and bias */
export function quantise(src, npx) {
  const px = new Uint8ClampedArray(npx * 4).fill(255), scale = [], bias = [];
  for (let c = 0; c < 3; c++) {
    const p = src.subarray(c * npx, (c + 1) * npx), [lo, hi] = robustRange(p), sc = Math.max(hi - lo, 1e-6), m = 255 / sc;
    scale.push(sc);
    bias.push(-lo / sc);
    for (let i = 0; i < npx; i++) px[i * 4 + c] = Math.round((p[i] - lo) * m); // clamped
  }
  return { px, scale, bias };
}

/** The normal map as an RGBA picture, from x, y and z planes after each other */
export function normalPicture(nrm, npx) {
  const out = new Uint8ClampedArray(npx * 4).fill(255);
  for (let i = 0; i < npx; i++) {
    const x = nrm[i], y = nrm[npx + i], z = nrm[2 * npx + i], l = Math.hypot(x, y, z), at = i * 4;
    if (l > 1e-8) {
      out[at] = Math.round((x / l * 0.5 + 0.5) * 255);
      out[at + 1] = Math.round((y / l * 0.5 + 0.5) * 255);
      out[at + 2] = Math.round((z / l * 0.5 + 0.5) * 255);
    } else { out[at] = 128; out[at + 1] = 128; }
  }
  return out;
}

/** info.json of relight's web format */
export const rtiInfo = ({ width, height, basis, lights, scale, bias, pixelSizeInMM }) => ({
  width, height, format: 'jpg', type: basis, colorspace: 'rgb',
  lights: lights.flat().map((v) => Math.round(v * 1000) / 1000),
  nplanes: scale.length, quality: 100, materials: [{ scale, bias }], ...(pixelSizeInMM ? { pixelSizeInMM } : {}),
});

/**
 * fitPhotos, and its result as 8-bit pictures. Takes the same options, and o.pixelSizeInMM.
 * @returns {Promise<{info:object, planes:Uint8ClampedArray[], normals:Uint8ClampedArray|null}>}
 *          planes[j] is RGBA for coefficient j (R, G, B channels), normals is RGBA.
 */
export async function buildRTI(o) {
  const { width, height, basis, lights } = o, progress = o.progress || (() => {}), k = BASES[basis].nCoeffs, npx = width * height;
  const { coef, normals } = await fitPhotos({ ...o, progress: (f, msg) => progress(0.85 * f, msg) });
  const planes = [], scale = [], bias = [];
  for (let j = 0; j < k; j++) {
    const q = quantise(coef.subarray(3 * j * npx, 3 * (j + 1) * npx), npx);
    planes.push(q.px); scale.push(...q.scale); bias.push(...q.bias);
    progress(0.85 + (0.1 * (j + 1)) / k, `Quantising plane ${j + 1} of ${k}`);
  }
  return { info: rtiInfo({ width, height, basis, lights, scale, bias, pixelSizeInMM: o.pixelSizeInMM }), planes, normals: normals && normalPicture(normals, npx) };
}

/** CPU reference renderer (tests, thumbnails): RGBA relit at (lx, ly). */
export function renderRTI(info, planes, lx, ly) {
  const w = weights(info.type, lx, ly);
  const { scale: sc, bias: bi } = info.materials[0];
  const npx = info.width * info.height;
  const out = new Uint8ClampedArray(npx * 4);
  const mul = [], add = [0, 0, 0];
  for (let j = 0; j < w.length; j++) {
    mul.push([0, 1, 2].map((c) => (w[j] * sc[j * 3 + c]) / 255));
    for (let c = 0; c < 3; c++) add[c] -= w[j] * sc[j * 3 + c] * bi[j * 3 + c];
  }
  for (let i = 0; i < npx; i++) {
    for (let c = 0; c < 3; c++) {
      let v = add[c];
      for (let j = 0; j < w.length; j++) v += mul[j][c] * planes[j][i * 4 + c];
      out[i * 4 + c] = Math.round(v * 255);
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}
