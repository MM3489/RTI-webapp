// Fake RTI captures for trying the whole pipeline without a camera: an embossed tablet, or a silk lampas,
// next to a glossy black sphere, lit from known directions. Port of
// ios/RelightCam/Core/SyntheticDataset.swift. Drawing the lettering is up to the caller (drawMask).

export function demoLights() {
  const out = [];
  [[20, 12], [40, 10], [60, 8], [80, 4]].forEach(([elDeg, count], ri) => {
    for (let a = 0; a < count; a++) {
      const az = ((a + 0.5 * (ri % 2)) / count) * 2 * Math.PI, el = (elDeg * Math.PI) / 180;
      out.push([Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]);
    }
  });
  return out;
}

export const demoSphere = (W, H) => ({ cx: W * 0.12, cy: H * 0.15, r: Math.min(W, H) * 0.09 });

/**
 * Prepares one demo scene; render(i) gives photo i as RGBA.
 * @param {'tablet'|'textile'} kind
 * @param {(W:number,H:number)=>Uint8Array} drawMask  lettering of the tablet, 0…255 per pixel
 */
export function demoScene(kind, W, H, drawMask) {
  const textile = kind === 'textile';
  const { h, mask } = textile ? weave(W, H) : relief(W, H, drawMask(W, H));
  const lights = demoLights();
  const sphere = demoSphere(W, H);
  const n = W * H;
  const nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n);
  const alb = new Float32Array(n * 3), shine = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const xm = Math.max(0, x - 1), xp = Math.min(W - 1, x + 1), ym = Math.max(0, y - 1), yp = Math.min(H - 1, y + 1);
    // light space has y up, image rows go down
    const dx = -(h[y * W + xp] - h[y * W + xm]) / (xp - xm), dy = (h[yp * W + x] - h[ym * W + x]) / (yp - ym);
    const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    nx[i] = dx * l; ny[i] = dy * l; nz[i] = l;
    const m = mask[i];
    if (textile) {
      // gold weft floats (motif) on a red warp-faced satin ground; silk is glossy
      const wear = 0.92 + 0.08 * Math.sin(x * 0.004 + 2) * Math.cos(y * 0.005);
      alb[i * 3] = (0.52 * (1 - m) + 0.86 * m) * wear;
      alb[i * 3 + 1] = (0.07 * (1 - m) + 0.66 * m) * wear;
      alb[i * 3 + 2] = (0.10 * (1 - m) + 0.30 * m) * wear;
      shine[i] = 0.35 + 0.25 * m;
    } else {
      const mott = 0.88 + 0.12 * Math.sin(x * 0.013 + 1.3) * Math.cos(y * 0.017 + 0.4) + 0.05 * Math.sin(x * 0.11) * Math.sin(y * 0.09);
      const t = m * 0.65;
      alb[i * 3] = 0.80 * mott * (1 - t) + 0.62 * t;
      alb[i * 3 + 1] = 0.68 * mott * (1 - t) + 0.22 * t;
      alb[i * 3 + 2] = 0.50 * mott * (1 - t) + 0.16 * t;
      shine[i] = 0.18;
    }
  }
  const power = textile ? 28 : 40;

  function render(k) {
    const [lx, ly, lz] = lights[k];
    const hl = 1 / Math.hypot(lx, ly, lz + 1);
    const hx = lx * hl, hy = ly * hl, hz = (lz + 1) * hl;
    const px = new Uint8ClampedArray(n * 4);
    let seed = (0x9e3779b9 * (k + 1)) >>> 0;
    for (let y = 0, i = 0, o = 0; y < H; y++) {
      const sy = -(y + 0.5 - sphere.cy) / sphere.r;
      for (let x = 0; x < W; x++, i++, o += 4) {
        const sx = (x + 0.5 - sphere.cx) / sphere.r;
        const d2 = sx * sx + sy * sy;
        let r, g, b;
        if (d2 < 1) {
          const sz = Math.sqrt(1 - d2);
          const rl = 2 * sz * (sx * lx + sy * ly + sz * lz) - lz; // mirror direction · light
          const v = 0.03 + 0.04 * Math.max(sx * lx + sy * ly + sz * lz, 0) + (rl > 0.95 ? rl ** 600 * 1.6 : 0);
          r = g = b = v;
        } else {
          const diff = 0.04 + 0.96 * Math.max(nx[i] * lx + ny[i] * ly + nz[i] * lz, 0);
          const nh = nx[i] * hx + ny[i] * hy + nz[i] * hz;
          const spec = nh > 0.75 ? shine[i] * nh ** power : 0;
          r = alb[i * 3] * diff + spec; g = alb[i * 3 + 1] * diff + spec; b = alb[i * 3 + 2] * diff + spec;
        }
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = ((seed >>> 24) / 255 - 0.5) * 2;
        px[o] = r * 255 + noise; px[o + 1] = g * 255 + noise; px[o + 2] = b * 255 + noise; px[o + 3] = 255;
      }
    }
    return px;
  }
  return { lights, sphere, render };
}

/**
 * A lampas-like silk: 5-end satin, warp-faced (vertical floats) in the ground and weft-faced (horizontal
 * floats) in an ogee/medallion motif. mask is 1 in the motif.
 */
function weave(W, H) {
  const pitch = 7, rx = 260, ry = 200;
  const h = new Float32Array(W * H), mask = new Float32Array(W * H);
  const mod5 = (v) => ((v % 5) + 5) % 5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ix = Math.floor(x / pitch), iy = Math.floor(y / pitch);
    const fx = x / pitch - ix, fy = y / pitch - iy;
    // motif: staggered medallions with a four-petal flower inside
    const cxr = Math.floor(x / rx), cyr = Math.floor(y / ry);
    const ox = Math.abs((x - (cxr + 0.5) * rx + (cyr % 2 === 0 ? 0 : rx * 0.5)) % rx);
    const dx = ox > rx / 2 ? rx - ox : ox, dy = Math.abs(y - (cyr + 0.5) * ry);
    const diamond = dx / (rx * 0.42) + dy / (ry * 0.42);
    const petal = Math.hypot(dx, dy) < 55 + 25 * Math.abs(Math.cos(2 * Math.atan2(dy, dx)));
    const motif = petal || (diamond < 1 && diamond > 0.82);
    // satin binding points (step 2 on 5 shafts)
    const weftOnTop = motif ? mod5(iy * 2 + ix) !== 0 : mod5(ix * 2 + iy) === 0;
    h[y * W + x] = 2.2 * Math.max(0, Math.cos(Math.PI * ((weftOnTop ? fy : fx) - 0.5))) ** 0.6;
    mask[y * W + x] = motif ? 1 : 0;
  }
  return { h, mask };
}

/** Embossed lettering inside a raised ring, plus a gentle wavy surface. */
function relief(W, H, bytes) {
  const mask = Float32Array.from(bytes, (v) => v / 255);
  for (let i = 0; i < 3; i++) boxBlur(mask, W, H, 6);
  const h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    h[y * W + x] = 7 * mask[y * W + x] + 1.2 * Math.sin(x * 0.021) * Math.sin(y * 0.017) + 0.4 * Math.sin((x + y) * 0.06);
  }
  return { h, mask };
}

function boxBlur(a, W, H, r) {
  const tmp = new Float32Array(a.length), norm = 1 / (2 * r + 1);
  const cl = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += a[y * W + cl(x, W)];
    for (let x = 0; x < W; x++) { tmp[y * W + x] = s * norm; s += a[y * W + cl(x + r + 1, W)] - a[y * W + cl(x - r, W)]; }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[cl(y, H) * W + x];
    for (let y = 0; y < H; y++) { a[y * W + x] = s * norm; s += tmp[cl(y + r + 1, H) * W + x] - tmp[cl(y - r, H) * W + x]; }
  }
}
