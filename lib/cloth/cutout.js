// The shape of the textile in the photo: a mask (white = textile) painted by hand or found automatically.

export class Cutout {
  constructor(w, h, px = new Uint8Array(w * h).fill(255)) { this.w = w; this.h = h; this.px = px; }

  copy() { return new Cutout(this.w, this.h, this.px.slice()); }
  fill(v) { this.px.fill(v); }

  /** A round brush of radius r swept from a to b, in mask pixels */
  stroke(a, b, r, v) {
    const { w, h, px } = this, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + r));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5 - a[0], Y = y + 0.5 - a[1], t = l2 > 0 ? Math.min(1, Math.max(0, (X * dx + Y * dy) / l2)) : 0;
      if ((X - t * dx) ** 2 + (Y - t * dy) ** 2 <= r * r) px[y * w + x] = v;
    }
  }

  /** Clears the calibration sphere with a margin; sphere and width in photo pixels */
  removeSphere(sphere, frameWidth) {
    const k = this.w / frameWidth, c = [sphere.cx * k, sphere.cy * k];
    this.stroke(c, c, sphere.r * k * 1.25, 0);
  }

  /** RGBA, premultiplied or not: `tint` shows the cut-away parts in red, otherwise white on black */
  rgba(tint) {
    const out = new Uint8ClampedArray(this.px.length * 4);
    this.px.forEach((v, i) => out.set(tint ? (v < 128 ? [200, 30, 40, 150] : [0, 0, 0, 0]) : [v, v, v, 255], i * 4));
    return out;
  }
}

/**
 * Finds a textile that lies on an even background, such as a black board: the background is what looks like
 * the edge of the photo and touches it. Returns a Cutout, or null when there is no clear difference.
 */
export function findTextile({ data, width: W, height: H }) {
  const n = W * H, lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { // quick opponent colours on square-root values: close enough to Lab for this
    const r = Math.sqrt(data[i * 4] / 255), g = Math.sqrt(data[i * 4 + 1] / 255), b = Math.sqrt(data[i * 4 + 2] / 255);
    lab[i * 3] = (r + g + b) / 3; lab[i * 3 + 1] = r - g; lab[i * 3 + 2] = (r + g) / 2 - b;
  }
  const edge = [], m = Math.max(1, Math.round(Math.min(W, H) * 0.02));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < m || y < m || x >= W - m || y >= H - m) edge.push(y * W + x);
  const med = (v) => v.sort((a, b) => a - b)[v.length >> 1];
  const ref = [0, 1, 2].map((c) => med(edge.map((i) => lab[i * 3 + c])));
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = Math.hypot(lab[i * 3] - ref[0], lab[i * 3 + 1] - ref[1], lab[i * 3 + 2] - ref[2]);
  // Otsu's threshold between background and textile
  const bins = new Float64Array(256);
  for (let i = 0; i < n; i++) bins[Math.min(255, Math.floor(dist[i] * 256))]++;
  let all = 0, w0 = 0, s0 = 0, best = -1, cut = 0;
  bins.forEach((c, i) => { all += c * i; });
  bins.forEach((c, i) => {
    w0 += c; s0 += c * i;
    if (!w0 || w0 === n) return;
    const d = s0 / w0 - (all - s0) / (n - w0), v = w0 * (n - w0) * d * d;
    if (v > best) { best = v; cut = i; }
  });
  const limit = Math.max(0.05, (cut + 1) / 256);
  // background = everything like the edge that is connected to it; holes inside the textile stay textile
  const px = new Uint8Array(n).fill(255), queue = edge.filter((i) => dist[i] < limit);
  for (const i of queue) px[i] = 0;
  while (queue.length) {
    const i = queue.pop(), x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && px[j] && dist[j] < limit) { px[j] = 0; queue.push(j); }
  }
  keepLargest(px, W, H);
  const share = px.reduce((a, v) => a + (v ? 1 : 0), 0) / n;
  return share > 0.03 && share < 0.97 ? new Cutout(W, H, px) : null;
}

/** Drops specks: keeps the parts of at least a tenth of the largest one */
function keepLargest(px, W, H) {
  const label = new Int32Array(px.length), sizes = [0];
  for (let s = 0; s < px.length; s++) {
    if (!px[s] || label[s]) continue;
    const id = sizes.length, q = [s];
    sizes.push(0);
    label[s] = id;
    while (q.length) {
      const i = q.pop(), x = i % W;
      sizes[id]++;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && px[j] && !label[j]) { label[j] = id; q.push(j); }
    }
  }
  const max = sizes.reduce((a, b) => Math.max(a, b), 0);
  for (let i = 0; i < px.length; i++) if (px[i] && sizes[label[i]] < max / 10) px[i] = 0;
}
