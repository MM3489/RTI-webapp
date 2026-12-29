// A smooth lofted dress form with an approximate signed distance for cloth collisions.
// Port of ios/RelightCam/Cloth/DressForm.swift. A section is [y, a, bf, bb, zOff]: height above the floor,
// half width (x), front depth (+z), back depth (−z) and offset, in metres (roughly a European 38).

const TOP = [[1.50, 0.048, 0.048, 0.050, 0], [1.45, 0.056, 0.054, 0.060, 0], [1.41, 0.190, 0.080, 0.085, -0.005], [1.31, 0.175, 0.100, 0.095, 0]];
const SECTIONS = {
  modern: [[1.24, 0.165, 0.125, 0.095], [1.15, 0.140, 0.100, 0.090], [1.05, 0.125, 0.085, 0.085], [0.95, 0.155, 0.095, 0.105],
    [0.85, 0.175, 0.105, 0.120], [0.72, 0.165, 0.100, 0.110]],
  // conical stays: flat high front, narrow waist; panniers make wide flat hips
  panniers1770: [[1.24, 0.160, 0.105, 0.090], [1.14, 0.130, 0.090, 0.085], [1.05, 0.112, 0.075, 0.080], [0.99, 0.260, 0.120, 0.140],
    [0.93, 0.380, 0.160, 0.180], [0.82, 0.420, 0.170, 0.190], [0.72, 0.400, 0.170, 0.190]],
  corset1860: [[1.24, 0.170, 0.130, 0.100], [1.15, 0.130, 0.095, 0.085], [1.06, 0.100, 0.070, 0.070], [0.96, 0.165, 0.100, 0.115],
    [0.86, 0.215, 0.140, 0.160], [0.72, 0.300, 0.200, 0.220]],
  bustle1880: [[1.24, 0.165, 0.125, 0.095], [1.15, 0.130, 0.095, 0.085], [1.05, 0.105, 0.075, 0.075], [0.96, 0.160, 0.100, 0.200],
    [0.88, 0.180, 0.110, 0.260], [0.80, 0.180, 0.120, 0.240], [0.72, 0.170, 0.120, 0.200]],
  straight1920: [[1.24, 0.150, 0.105, 0.090], [1.15, 0.145, 0.098, 0.090], [1.05, 0.140, 0.095, 0.090], [0.95, 0.152, 0.098, 0.100],
    [0.85, 0.165, 0.100, 0.105], [0.72, 0.160, 0.100, 0.105]],
};
const STEP = 0.001; // height between the rows of the lookup table

export class DressForm {
  constructor(preset) {
    const S = this.sections = [...TOP, ...SECTIONS[preset]].map((s) => [s[0], s[1], s[2], s[3], s[4] ?? 0]);
    this.yTop = S[0][0];
    this.yBottom = S.at(-1)[0];
    this.maxRadius = Math.max(...S.map((s) => Math.max(s[1], s[2] + Math.abs(s[4]), s[3] + Math.abs(s[4]))));
    // the collisions ask for a section hundreds of thousands of times per frame: tabulate them once
    const n = Math.round((this.yTop - this.yBottom) / STEP) + 1;
    this.rows = n;
    this.table = new Float64Array((n + 1) * 4);
    for (let i = 0; i <= n; i++) this.table.set(this.section(this.yBottom + Math.min(i, n - 1) * STEP).slice(1), i * 4);
  }

  /** Smoothly interpolated section at height y (cubic Hermite through the sections): [y, a, bf, bb, zOff] */
  section(y) {
    const S = this.sections;
    const yc = Math.min(Math.max(y, this.yBottom), this.yTop);
    let k = 0;
    while (k < S.length - 2 && yc < S[k + 1][0]) k++;
    const dy = S[k][0] - S[k + 1][0], t = (S[k][0] - yc) / dy;
    const t2 = t * t, t3 = t2 * t;
    const slope = (i, f) => {
      const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)];
      return (b[f] - a[f]) / Math.max(1e-4, a[0] - b[0]);
    };
    const v = (f) => (2 * t3 - 3 * t2 + 1) * S[k][f] + (t3 - 2 * t2 + t) * slope(k, f) * dy
      + (-2 * t3 + 3 * t2) * S[k + 1][f] + (t3 - t2) * slope(k + 1, f) * dy;
    return [yc, Math.max(0.01, v(1)), Math.max(0.01, v(2)), Math.max(0.01, v(3)), v(4)];
  }

  /** Implicit function: < 0 inside, 0 on the surface; closed with flat caps at the neck and the bottom. */
  implicit(x, y, z) {
    const T = this.table;
    let r = (y - this.yBottom) / STEP;
    r = r < 0 ? 0 : r > this.rows - 1 ? this.rows - 1 : r;
    const i = (r | 0) * 4, f = r - (r | 0), g = 1 - f;
    const dz = z - (T[i + 3] * g + T[i + 7] * f);
    const c = dz > 0 ? 1 : 2;
    const u = x / (T[i] * g + T[i + 4] * f), v = dz / (T[i + c] * g + T[i + 4 + c] * f);
    let d = Math.sqrt(u * u + v * v) - 1;
    if (y > this.yTop) d = Math.max(d, (y - this.yTop) * 25);
    if (y < this.yBottom) d = Math.max(d, (this.yBottom - y) * 25);
    return d;
  }

  /** Approximate signed distance (first order: F/|∇F|) and outward normal, into out = [d, nx, ny, nz]. */
  distance(x, y, z, margin, out) {
    const m = margin + 0.02, R = this.maxRadius + m;
    if (y > this.yTop + m || y < this.yBottom - m || x * x + z * z > R * R) return false;
    const e = 0.002, f = this.implicit(x, y, z);
    // far outside for sure: the gradient of F is at least 1/maxRadius
    const gx = (this.implicit(x + e, y, z) - this.implicit(x - e, y, z)) / (2 * e);
    const gy = (this.implicit(x, y + e, z) - this.implicit(x, y - e, z)) / (2 * e);
    const gz = (this.implicit(x, y, z + e) - this.implicit(x, y, z - e)) / (2 * e);
    const gl = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (gl < 1e-6 || f / gl > margin) return false;
    out[0] = f / gl; out[1] = gx / gl; out[2] = gy / gl; out[3] = gz / gl;
    return true;
  }

  /** Highest surface point straight above/below (x, z): where a pin on the shoulder should go. */
  surfaceTop(x, z) {
    for (let y = this.yTop + 0.01; y > this.yBottom; y -= 0.002) if (this.implicit(x, y, z) < 0) return [x, y + 0.002, z];
    return null;
  }

  /** Front surface point at height y */
  frontPoint(y, x = 0) {
    const s = this.section(y), u = Math.min(0.98, Math.abs(x) / s[1]);
    return [x, y, s[4] + s[2] * Math.sqrt(1 - u * u)];
  }

  mesh(rings = 72, around = 64) {
    const P = [], I = [];
    for (let r = 0; r <= rings; r++) {
      const s = this.section(this.yTop - ((this.yTop - this.yBottom) * r) / rings);
      for (let k = 0; k < around; k++) {
        const th = (k / around) * 2 * Math.PI, sn = Math.sin(th);
        P.push(s[1] * Math.cos(th), s[0], s[4] + (sn > 0 ? s[2] : s[3]) * sn);
      }
    }
    for (let r = 0; r < rings; r++) for (let k = 0; k < around; k++) {
      const a = r * around + k, b = r * around + ((k + 1) % around), c = a + around, d = b + around;
      I.push(a, b, c, b, d, c);
    }
    const cap = (y, z, base, flip) => {
      const c = P.length / 3;
      P.push(0, y, z);
      for (let k = 0; k < around; k++) { const n = base + ((k + 1) % around); I.push(c, flip ? n : base + k, flip ? base + k : n); }
    };
    cap(this.yTop, this.sections[0][4], 0, true);
    cap(this.yBottom, this.sections.at(-1)[4], rings * around, false);
    const N = new Array(P.length).fill(0);
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      const u = [0, 1, 2].map((q) => P[b + q] - P[a + q]), v = [0, 1, 2].map((q) => P[c + q] - P[a + q]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const i of [a, b, c]) for (let q = 0; q < 3; q++) N[i + q] += n[q];
    }
    for (let i = 0; i < N.length; i += 3) {
      const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
      N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
    }
    return { positions: P, normals: N, indices: I };
  }
}
