// Heavy work off the page's thread, so the screens stay responsive. One job per worker; see jobs.js.

import { buildRTI, fitSize, renderRTI } from './builder.js';
import { detectAll, detectSide } from './detect.js';
import { readPallet } from './pallet.js';
import { demoScene } from './synthetic.js';
import { pixels, pixelsFit, imageSize, encode } from './images.js';
import { bakeTextures, usda } from './cloth/usdz.js';
import { findTextile } from './cloth/cutout.js';
import { zipBlob } from './zip.js';

const jobs = {
  /** frames: [{ name, blob }], lights, basis, maxSide, frameMM (mm per photo pixel), colour (fit) */
  async build({ frames, lights, basis, maxSide, frameMM, colour }, progress) {
    const t0 = performance.now();
    const [fw, fh] = await imageSize(frames[0].blob, frames[0].name);
    const [W, H] = fitSize(fw, fh, maxSide);
    const r = await buildRTI({
      count: frames.length, lights, basis, width: W, height: H, colour,
      pixelSizeInMM: frameMM ? (frameMM * fw) / W : undefined,
      loadFrame: async (i) => {
        const p = await pixels(frames[i].blob, W, H, frames[i].name);
        if (W !== H && !p.square && p.landscape !== W > H) throw new Error(`${frames[i].name} has a different orientation than the first photo.`);
        return p;
      },
      progress,
    });
    const files = new Map();
    for (let j = 0; j < r.planes.length; j++) {
      // quality 1: the three channels hold unrelated coefficients that must not be blurred together
      files.set(`plane_${j}.jpg`, await encode(r.planes[j], W, H, 'image/jpeg', 1));
      r.planes[j] = null;
      progress(0.95 + (0.04 * (j + 1)) / r.planes.length, `Writing plane ${j + 1} of ${r.planes.length}`);
    }
    if (r.normals) files.set('normals.png', await encode(r.normals, W, H, 'image/png'));
    return { info: r.info, files, seconds: (performance.now() - t0) / 1000 };
  },

  detect({ frames, sphere, frameWidth, frameHeight }, progress) {
    const side = detectSide(sphere, frameWidth, frameHeight);
    return detectAll({ count: frames.length, loadFrame: (i) => pixelsFit(frames[i].blob, side, frames[i].name), sphere, frameWidth, progress });
  },

  /** Per-pixel maximum of all photos: what relight shows to place the sphere. */
  async composite({ frames, maxSide }, progress) {
    const [fw, fh] = await imageSize(frames[0].blob, frames[0].name);
    const [W, H] = fitSize(fw, fh, maxSide);
    const acc = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < frames.length; i++) {
      const { data } = await pixels(frames[i].blob, W, H, frames[i].name);
      for (let p = 0; p < acc.length; p++) if (data[p] > acc[p]) acc[p] = data[p];
      progress((i + 1) / frames.length);
    }
    return encode(acc, W, H, 'image/jpeg', 0.9);
  },

  pallet({ frames, frameWidth, pose, reference }, progress) {
    return readPallet({ count: frames.length, loadFrame: (i) => pixelsFit(frames[i].blob, 2048, frames[i].name), frameWidth, pose, reference, progress });
  },

  async demo({ kind, width: W = 1600, height: H = 1200 }, progress) {
    const scene = demoScene(kind, W, H, drawLettering);
    const files = [];
    for (let i = 0; i < scene.lights.length; i++) {
      files.push({ name: `frame_${String(i).padStart(3, '0')}.jpg`, blob: await encode(scene.render(i), W, H, 'image/jpeg', 0.93) });
      progress((i + 1) / scene.lights.length);
    }
    return { files, sphere: scene.sphere, lights: scene.lights, width: W, height: H };
  },

  /** The RTI lit from straight above, as a photo */
  async flat(rti) {
    const f = await flat(rti);
    return encode(f.base, f.width, f.height, 'image/jpeg', 0.9);
  },

  /** Finds the textile on an even background; null when it doesn't stand out */
  async findTextile({ image, width, height }) {
    return findTextile(await pixels(image, width, height));
  },

  /** shape: ClothView.shape() */
  async usdz({ rti, shape }, progress) {
    const f = await flat(rti);
    progress(0.4);
    const t = bakeTextures(f, shape);
    progress(0.7);
    const png = (px) => encode(px, t.width, t.height, 'image/png');
    return zipBlob([{ name: 'cloth.usda', data: usda(shape) }, { name: 'base.png', data: await png(t.color) }, { name: 'normal.png', data: await png(t.normal) }], { type: 'model/vnd.usdz+zip', align: 64 });
  },
};

/** Pixels of the RTI lit from straight above, and its normals. rti: { info, planes: Blob[], normals: Blob|null } */
async function flat({ info, planes, normals }) {
  const { width: W, height: H } = info, px = [];
  for (const b of planes) px.push((await pixels(b, W, H)).data);
  return { width: W, height: H, base: renderRTI(info, px, 0, 0), normals: normals ? (await pixels(normals, W, H)).data : null };
}

function drawLettering(W, H) {
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = '#fff';
  const cx = W * 0.56, cy = H * 0.5, rr = H * 0.42;
  g.lineWidth = H * 0.02;
  g.beginPath(); g.arc(cx, cy, rr, 0, 2 * Math.PI); g.stroke();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI;
    g.beginPath(); g.arc(cx + rr * 0.9 * Math.cos(a), cy + rr * 0.9 * Math.sin(a), H * 0.0125, 0, 2 * Math.PI); g.fill();
  }
  g.textAlign = 'center';
  g.font = `bold ${H * 0.16}px Helvetica, Arial, sans-serif`; g.fillText('RELIGHT', cx, cy - H * 0.02);
  g.font = `bold ${H * 0.07}px Helvetica, Arial, sans-serif`; g.fillText('CNR · ISTI', cx, cy + H * 0.15);
  const d = g.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  return out;
}

self.onmessage = async ({ data: { job, args } }) => {
  try {
    const result = await jobs[job](args, (f, msg) => self.postMessage({ progress: f, msg }));
    self.postMessage({ result });
  } catch (e) {
    const memory = e instanceof RangeError || /memory|allocation/i.test(e.message);
    self.postMessage({ error: memory ? 'This device ran out of memory. Choose a lower resolution and try again.' : e.message });
  }
};
