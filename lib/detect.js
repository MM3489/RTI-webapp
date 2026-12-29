// Light directions from a reflective sphere: port of relight's Sphere::findHighlight and
// Sphere::computeDirections (orthographic case), via ios/RelightCam/Core/LightDetection.swift.
// A sphere is { cx, cy, r } in full-size photo pixels; a highlight is { x, y, valid, dir: [x, y, z] }.

/** relight only searches the inner part of the sphere ("slightly over 45°, hoping not to spot reflexes") */
export const MAX_ANGLE = (50 * Math.PI) / 180;
const NONE = { x: 0, y: 0, valid: false, dir: [0, 0, 0] };

/** Reflection on a mirror sphere seen orthographically: the light is at twice the surface angle. */
export function directionFromHighlight(hx, hy, s) {
  const clamp = (v) => Math.min(Math.max(v, -1), 1);
  let x = clamp((hx - s.cx) / s.r), y = clamp(-(hy - s.cy) / s.r);
  const d = Math.hypot(x, y);
  if (d < 1e-9) return [0, 0, 1];
  const r = Math.sin(Math.asin(Math.min(d, 1)) * 2);
  x *= r / d; y *= r / d;
  return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
}

/** The highlight in one RGBA photo; the sphere is in pixels of this photo. */
export function detectHighlight({ data, width, height }, s) {
  const small = s.r * Math.sin(MAX_ANGLE);
  const x0 = Math.max(0, Math.floor(s.cx - small)), y0 = Math.max(0, Math.floor(s.cy - small));
  const w = Math.min(width, Math.ceil(s.cx + small + 1)) - x0, h = Math.min(height, Math.ceil(s.cy + small + 1)) - y0;
  if (w <= 2 || h <= 2) return { ...NONE };

  // grey values (Qt's qGray) of the pixels inside the small circle, −1 outside it
  const gray = new Int16Array(w * h).fill(-1);
  let maxLuma = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = x0 + i + 0.5 - s.cx, dy = y0 + j + 0.5 - s.cy;
    if (dx * dx + dy * dy > small * small) continue;
    const o = ((y0 + j) * width + x0 + i) * 4;
    const g = Math.floor((data[o] * 11 + data[o + 1] * 16 + data[o + 2] * 5) / 32);
    gray[j * w + i] = g;
    if (g > maxLuma) maxLuma = g;
  }

  // lower the threshold until the bright area is ~0.5 % of the search square
  let threshold = 240, count = 0, bx = 0, by = 0, found = false;
  const area = Math.floor((w * h) / 200);
  while (count < area && threshold > 100) {
    let sx = 0, sy = 0;
    count = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (gray[j * w + i] >= threshold) { sx += x0 + i + 0.5; sy += y0 + j + 0.5; count++; }
    }
    if (count > 0) { bx = sx / count; by = sy / count; found = true; }
    threshold -= 10;
  }
  threshold += 10;
  // highlight in the mid greys: the sphere is probably in shadow
  if (!found || maxLuma < 127) return { ...NONE };

  // find the biggest spot by shrinking a window around the weighted barycentre
  let radius = Math.ceil(0.5 * w);
  while (radius > Math.ceil(0.02 * w)) {
    let nx = 0, ny = 0, weight = 0;
    const ja = Math.max(0, Math.floor(by - y0 - radius)), jb = Math.min(h, Math.ceil(by - y0 + radius));
    const ia = Math.max(0, Math.floor(bx - x0 - radius)), ib = Math.min(w, Math.ceil(bx - x0 + radius));
    for (let j = ja; j < jb; j++) for (let i = ia; i < ib; i++) {
      const g = gray[j * w + i];
      if (g < threshold) continue;
      nx += (x0 + i + 0.5) * g; ny += (y0 + j + 0.5) * g; weight += g;
    }
    if (!weight) break;
    bx = nx / weight; by = ny / weight;
    radius *= 0.5;
  }
  return { x: bx, y: by, valid: true, dir: directionFromHighlight(bx, by, s) };
}

/** Longest side to decode photos at: a sphere radius of ~250 px is plenty for sub-pixel highlights. */
export const detectSide = (s, frameWidth, frameHeight) =>
  Math.floor(Math.max(frameWidth, frameHeight) * Math.min(1, Math.max(0.25, 250 / s.r)));

/** Detects the highlight in every photo; loadFrame(i) returns { data, width, height } at any scale. */
export async function detectAll({ count, loadFrame, sphere, frameWidth, progress = () => {} }) {
  const out = [];
  for (let i = 0; i < count; i++) {
    let h = { ...NONE };
    try {
      const img = await loadFrame(i);
      const k = img.width / frameWidth;
      h = detectHighlight(img, { cx: sphere.cx * k, cy: sphere.cy * k, r: sphere.r * k });
      h.x /= k; h.y /= k;
    } catch { /* unreadable photo: no light */ }
    out.push(h);
    progress((i + 1) / count);
  }
  return out;
}
