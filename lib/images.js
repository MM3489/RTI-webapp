// Decoding and encoding images, on the page and in workers.

import { fitSize, renderRTI } from './builder.js';

function canvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export async function bitmap(blob, name = 'This photo') {
  if (!blob) throw new Error(`${name} is missing from the project.`);
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    const heic = /hei[cf]/i.test(blob.type) || /\.hei[cf]$/i.test(name);
    throw new Error(`${name} can't be opened${heic ? ': this browser has no HEIC support. Save the photos as JPEG, or import them in Safari' : ''}.`);
  }
}

export async function imageSize(blob, name) {
  const b = await bitmap(blob, name);
  const s = [b.width, b.height];
  b.close();
  return s;
}

/** RGBA pixels at an exact size */
export async function pixels(blob, W, H, name) {
  const b = await bitmap(blob, name);
  const c = canvas(W, H);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(b, 0, 0, W, H);
  const landscape = b.width > b.height, square = b.width === b.height;
  b.close();
  return { data: g.getImageData(0, 0, W, H).data, width: W, height: H, landscape, square };
}

/** RGBA pixels with the longest side at most maxSide */
export async function pixelsFit(blob, maxSide, name) {
  const [w, h] = await imageSize(blob, name);
  return pixels(blob, ...fitSize(w, h, maxSide), name);
}

export async function encode(data, W, H, type = 'image/jpeg', quality = 0.9) {
  const c = canvas(W, H);
  c.getContext('2d').putImageData(new ImageData(data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data.buffer), W, H), 0, 0);
  const blob = c.convertToBlob ? await c.convertToBlob({ type, quality }) : await new Promise((r) => c.toBlob(r, type, quality));
  if (!blob) throw new Error('An image could not be saved.');
  return blob;
}

/** A smaller JPEG for lists */
export async function thumbnail(blob, side = 240) {
  const b = await bitmap(blob);
  const [w, h] = fitSize(b.width, b.height, side);
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(b, 0, 0, w, h);
  b.close();
  return c.convertToBlob ? c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }) : new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
}

/** A small picture of an RTI in its own colours, lit from above. planes: its plane pictures as blobs */
export async function rtiPreview(info, planes, side = 800) {
  const [width, height] = fitSize(info.width, info.height, side), small = [];
  for (const b of planes) small.push((await pixels(b, width, height)).data);
  return encode(renderRTI({ ...info, width, height }, small, 0, 0), width, height);
}
