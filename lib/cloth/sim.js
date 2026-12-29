// Small-step XPBD cloth on a regular grid (Macklin et al. 2019), Gauss–Seidel.
// Port of ios/RelightCam/Cloth/ClothSimulation.swift on flat typed arrays (x, y, z per particle).

import { MATERIALS, bendingRigidity } from './settings.js';

export class ClothSimulation {
  /** place([x, y] on the panel) → [x, y, z]; active: Uint8Array nx × ny; colliders have distance(x,y,z,margin,out) */
  constructor({ nx, ny, width, height, active, material, grainAngle, place }) {
    const mat = MATERIALS[material];
    const n = nx * ny;
    Object.assign(this, { nx, ny, count: n, active, friction: mat.friction, thickness: mat.thickness, damping: mat.damping });
    const dx = width / (nx - 1), dy = height / (ny - 1);
    this.spacing = Math.min(dx, dy);
    this.panel = new Float32Array(n * 2);
    this.pos = new Float32Array(n * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i, x = (i / (nx - 1) - 0.5) * width, y = (0.5 - j / (ny - 1)) * height;
      this.panel[p * 2] = x; this.panel[p * 2 + 1] = y;
      this.pos.set(place(x, y), p * 3);
    }
    this.prev = this.pos.slice();
    this.vel = new Float32Array(n * 3);
    this.particleW = 1 / Math.max(1e-7, mat.density * dx * dy);
    this.w = Float32Array.from(active, (a) => (a ? this.particleW : 0));
    this.gravity = [0, -9.81, 0];
    this.colliders = [];
    /** particle → where it should end up; a pinned point glides there instead of teleporting */
    this.pins = new Map();
    this.pinCurrent = new Map();
    this.pinSpeed = 0.6; // m/s
    this.lraDirty = true;
    this.grabbed = null;
    this.grabTarget = [0, 0, 0];
    this.selfCollision = false;
    this.rigid = false;
    this.substeps = 8;
    this.iterations = 1; // distance-constraint passes per substep

    // Distance constraints: stiff along warp and weft, stretchy along the bias.
    const c = Math.cos(grainAngle), s = Math.sin(grainAngle);
    const list = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const i2 = i + di, j2 = j + dj;
        if (i2 >= nx || j2 < 0 || j2 >= ny) continue;
        const p = j * nx + i, q = j2 * nx + i2;
        if (!active[p] || !active[q]) continue;
        const ex = this.panel[q * 2] - this.panel[p * 2], ey = this.panel[q * 2 + 1] - this.panel[p * 2 + 1];
        const tx = c * ex + s * ey, ty = -s * ex + c * ey;
        const f = (2 * tx * ty) / Math.max(1e-12, tx * tx + ty * ty), b = f * f;
        list.push([p, q, this.dist(p, q), mat.thread * (1 - b) + mat.bias * b]);
      }
    }
    // interleave the order a little so Gauss–Seidel doesn't sweep in one direction only
    const order = [];
    for (let k = 0; k < 7; k++) for (let i = k; i < list.length; i += 7) order.push(list[i]);
    this.cA = Int32Array.from(order, (e) => e[0] * 3);
    this.cB = Int32Array.from(order, (e) => e[1] * 3);
    this.cRest = Float32Array.from(order, (e) => e[2]);
    this.cComp = Float32Array.from(order, (e) => e[3] * this.particleW);

    // Bending: straighten every row/column triple. Energy (B/2)∫κ² with κ ≈ 2|x_i − (x_a + x_b)/2| / s² over a
    // strip of width s gives XPBD compliance s² / (4B). Spans of 3 and 9 particles spread stiffness further
    // than one particle per pass (k³s²/4B: the same rigidity at a coarser scale).
    const B = Math.max(1e-9, bendingRigidity(mat));
    const bends = [];
    for (const k of [1, 3, 9]) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i;
      if (!active[p]) continue;
      if (i - k >= 0 && i + k < nx && active[p - k] && active[p + k]) bends.push([p, p - k, p + k, (k ** 3 * dx * dx) / (4 * B)]);
      if (j - k >= 0 && j + k < ny && active[p - k * nx] && active[p + k * nx]) bends.push([p, p - k * nx, p + k * nx, (k ** 3 * dy * dy) / (4 * B)]);
    }
    this.bI = Int32Array.from(bends, (e) => e[0] * 3);
    this.bA = Int32Array.from(bends, (e) => e[1] * 3);
    this.bB = Int32Array.from(bends, (e) => e[2] * 3);
    this.bComp = Float32Array.from(bends, (e) => e[3]);
  }

  dist(p, q) {
    const P = this.pos;
    return Math.hypot(P[p * 3] - P[q * 3], P[p * 3 + 1] - P[q * 3 + 1], P[p * 3 + 2] - P[q * 3 + 2]);
  }
  at(i) { return [this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]]; }
  put(i, p) { this.pos.set(p, i * 3); this.prev.set(p, i * 3); }

  // ---------- pins and grabbing ----------
  pin(i, p, glide = false) {
    if (i < 0 || i >= this.count || !this.active[i]) return;
    this.pins.set(i, p);
    this.pinCurrent.set(i, glide ? this.at(i) : p);
    if (!glide) this.put(i, p);
    this.vel.fill(0, i * 3, i * 3 + 3);
    this.w[i] = 0;
    this.lraDirty = true;
  }

  unpin(i) {
    this.pins.delete(i);
    this.pinCurrent.delete(i);
    if (this.grabbed !== i && this.active[i]) this.w[i] = this.particleW;
    this.lraDirty = true;
  }

  clearPins() { for (const i of [...this.pins.keys()]) this.unpin(i); }

  grab(i, target) {
    if (this.grabbed !== null && this.grabbed !== i) this.release();
    this.grabbed = i;
    this.grabTarget = target;
    this.w[i] = 0;
  }

  release() {
    const g = this.grabbed;
    if (g === null) return;
    this.grabbed = null;
    if (!this.pins.has(g) && this.active[g]) this.w[g] = this.particleW;
  }

  /** Nearest support within reach: { d, n } */
  nearest(p, reach) {
    let best = null;
    const r = [0, 0, 0, 0];
    for (const c of this.colliders) if (c.distance(p[0], p[1], p[2], reach, r) && r[0] < reach && (!best || r[0] < best.d)) best = { d: r[0], n: [r[1], r[2], r[3]] };
    return best;
  }

  /** Long-range attachments (Kim et al. 2012): never farther from a pin than the distance along the fabric. */
  rebuildLRA() {
    this.lraDirty = false;
    const pins = [...this.pins.keys()], pi = [], pk = [], rest = [];
    if (pins.length) {
      const Q = this.panel;
      for (let i = 0; i < this.count; i++) {
        if (!this.active[i] || this.pins.has(i)) continue;
        let a = -1, da = Infinity, b = -1, db = Infinity; // the two nearest pins along the fabric
        for (const k of pins) {
          const d = Math.hypot(Q[i * 2] - Q[k * 2], Q[i * 2 + 1] - Q[k * 2 + 1]);
          if (d < da) { b = a; db = da; a = k; da = d; } else if (d < db) { b = k; db = d; }
        }
        pi.push(i * 3); pk.push(a * 3); rest.push(da * 1.01);
        if (b >= 0) { pi.push(i * 3); pk.push(b * 3); rest.push(db * 1.01); }
      }
    }
    this.lI = Int32Array.from(pi); this.lP = Int32Array.from(pk); this.lRest = Float32Array.from(rest);
  }

  // ---------- stepping ----------
  step(dt) {
    if (this.rigid) return;
    const { count: n, pos: P, prev: Q, vel: V, w: W, cA, cB, cRest, cComp, bI, bA, bB, bComp, thickness, friction } = this;
    const h = dt / this.substeps, damp = Math.max(0, 1 - this.damping * h) / h, invH2 = 1 / (h * h);
    const gx = this.gravity[0] * h, gy = this.gravity[1] * h, gz = this.gravity[2] * h;
    if (this.lraDirty) this.rebuildLRA();
    const { lI, lP, lRest } = this;
    for (const [k, target] of this.pins) {
      const cur = this.pinCurrent.get(k) ?? target;
      const d = target.map((v, q) => v - cur[q]), l = Math.hypot(...d), s = this.pinSpeed * dt;
      this.pinCurrent.set(k, l <= s ? target : cur.map((v, q) => v + (d[q] * s) / l));
    }
    const r = [0, 0, 0, 0];
    for (let sub = 0; sub < this.substeps; sub++) {
      for (let i = 0, a = 0; i < n; i++, a += 3) {
        Q[a] = P[a]; Q[a + 1] = P[a + 1]; Q[a + 2] = P[a + 2];
        if (W[i] > 0) {
          V[a] += gx; V[a + 1] += gy; V[a + 2] += gz;
          P[a] += V[a] * h; P[a + 1] += V[a + 1] * h; P[a + 2] += V[a + 2] * h;
        }
      }
      for (const [k, p] of this.pinCurrent) { P[k * 3] = p[0]; P[k * 3 + 1] = p[1]; P[k * 3 + 2] = p[2]; }
      if (this.grabbed !== null) for (let q = 0, a = this.grabbed * 3; q < 3; q++) P[a + q] += (this.grabTarget[q] - P[a + q]) * 0.35; // smoothly toward the finger

      for (let it = 0; it < this.iterations; it++) for (let c = 0; c < cA.length; c++) {
        const a = cA[c], b = cB[c], wa = W[a / 3], wb = W[b / 3], ws = wa + wb;
        if (ws === 0) continue;
        const dx = P[a] - P[b], dy = P[a + 1] - P[b + 1], dz = P[a + 2] - P[b + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-9) continue;
        const k = (cRest[c] - len) / ((ws + cComp[c]) * len);
        P[a] += dx * k * wa; P[a + 1] += dy * k * wa; P[a + 2] += dz * k * wa;
        P[b] -= dx * k * wb; P[b + 1] -= dy * k * wb; P[b + 2] -= dz * k * wb;
      }
      for (let c = 0; c < bI.length; c++) {
        const i = bI[c], a = bA[c], b = bB[c], wi = W[i / 3], wa = W[a / 3], wb = W[b / 3];
        if (wi + wa + wb === 0) continue;
        const k = 1 / (wi + 0.25 * (wa + wb) + bComp[c] * invH2);
        const dx = (P[i] - (P[a] + P[b]) * 0.5) * k, dy = (P[i + 1] - (P[a + 1] + P[b + 1]) * 0.5) * k, dz = (P[i + 2] - (P[a + 2] + P[b + 2]) * 0.5) * k;
        P[i] -= dx * wi; P[i + 1] -= dy * wi; P[i + 2] -= dz * wi;
        const ha = wa * 0.5, hb = wb * 0.5;
        P[a] += dx * ha; P[a + 1] += dy * ha; P[a + 2] += dz * ha;
        P[b] += dx * hb; P[b + 1] += dy * hb; P[b + 2] += dz * hb;
      }
      for (let c = 0; c < lI.length; c++) {
        const i = lI[c], k = lP[c];
        if (W[i / 3] === 0) continue;
        const dx = P[i] - P[k], dy = P[i + 1] - P[k + 1], dz = P[i + 2] - P[k + 2], l2 = dx * dx + dy * dy + dz * dz;
        if (l2 > lRest[c] * lRest[c]) {
          const s = lRest[c] / Math.sqrt(l2);
          P[i] = P[k] + dx * s; P[i + 1] = P[k + 1] + dy * s; P[i + 2] = P[k + 2] + dz * s;
        }
      }
      for (const col of this.colliders) for (let i = 0, a = 0; i < n; i++, a += 3) {
        if (W[i] === 0 || !col.distance(P[a], P[a + 1], P[a + 2], thickness, r) || r[0] >= thickness) continue;
        // Coulomb friction scaled by the contact push (Macklin et al. 2014): static below μs·depth, kinetic above
        const depth = thickness - r[0], nX = r[1], nY = r[2], nZ = r[3];
        P[a] += nX * depth; P[a + 1] += nY * depth; P[a + 2] += nZ * depth;
        const ex = P[a] - Q[a], ey = P[a + 1] - Q[a + 1], ez = P[a + 2] - Q[a + 2], en = ex * nX + ey * nY + ez * nZ;
        const tx = ex - nX * en, ty = ey - nY * en, tz = ez - nZ * en, lt = Math.sqrt(tx * tx + ty * ty + tz * tz);
        const f = lt < friction * 1.3 * depth ? 1 : lt > 0 ? Math.min((friction * depth) / lt, 1) : 0;
        P[a] -= tx * f; P[a + 1] -= ty * f; P[a + 2] -= tz * f;
      }
      for (let i = 0, a = 0; i < n; i++, a += 3) {
        const f = W[i] > 0 ? damp : 0;
        V[a] = (P[a] - Q[a]) * f; V[a + 1] = (P[a + 1] - Q[a + 1]) * f; V[a + 2] = (P[a + 2] - Q[a + 2]) * f;
      }
    }
    if (this.selfCollision) this.collideSelf();
  }

  /** Cloth on cloth, with a spatial hash */
  collideSelf() {
    const { count: n, nx, pos: P, w: W, active } = this;
    const cell = 1 / this.spacing, min = this.spacing * 0.6, size = 2 * n;
    const start = (this.hStart ??= new Int32Array(size + 1)).fill(0), items = (this.hItems ??= new Int32Array(n));
    const keys = (this.hKeys ??= new Int32Array(n));
    const key = (x, y, z) => Math.abs(Math.imul(x, 92837111) ^ Math.imul(y, 689287499) ^ Math.imul(z, 283923481)) % size;
    for (let i = 0, a = 0; i < n; i++, a += 3) if (active[i]) { keys[i] = key(Math.floor(P[a] * cell), Math.floor(P[a + 1] * cell), Math.floor(P[a + 2] * cell)); start[keys[i]]++; }
    let acc = 0;
    for (let i = 0; i < size; i++) { acc += start[i]; start[i] = acc; }
    start[size] = acc;
    for (let i = 0; i < n; i++) if (active[i]) items[--start[keys[i]]] = i;
    for (let i = 0, a = 0; i < n; i++, a += 3) {
      if (!active[i]) continue;
      const cx = Math.floor(P[a] * cell), cy = Math.floor(P[a + 1] * cell), cz = Math.floor(P[a + 2] * cell);
      const ii = i % nx, ji = (i / nx) | 0;
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
        const k = key(x, y, z);
        for (let e = start[k]; e < start[k + 1]; e++) {
          const j = items[e];
          if (j <= i || (Math.abs((j % nx) - ii) <= 2 && Math.abs(((j / nx) | 0) - ji) <= 2)) continue;
          const b = j * 3, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], l2 = dx * dx + dy * dy + dz * dz;
          if (l2 >= min * min || l2 < 1e-12) continue;
          const wi = W[i], wj = W[j];
          if (wi + wj === 0) continue;
          const l = Math.sqrt(l2), s = (min - l) / l / (wi + wj);
          P[a] -= dx * s * wi; P[a + 1] -= dy * s * wi; P[a + 2] -= dz * s * wi;
          P[b] += dx * s * wj; P[b + 1] += dy * s * wj; P[b + 2] += dz * s * wj;
        }
      }
    }
  }

  /** A hand pressing the cloth flat */
  smooth(indices) {
    const { nx, ny, active } = this;
    for (const i of indices) {
      if (!active[i] || this.w[i] === 0) continue;
      const ii = i % nx, jj = (i / nx) | 0, sum = [0, 0, 0];
      let k = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = ii + di, b = jj + dj, q = b * nx + a;
        if (a >= 0 && a < nx && b >= 0 && b < ny && active[q]) { this.at(q).forEach((v, c) => { sum[c] += v; }); k++; }
      }
      let p = this.at(i);
      if (k) p = p.map((v, c) => v * 0.5 + (sum[c] / k) * 0.5);
      const s = this.nearest(p, 0.06); // press onto the nearest support within 6 cm
      if (s) p = p.map((v, c) => v - s.n[c] * (s.d - this.thickness) * 0.8);
      this.put(i, p);
      this.vel.fill(0, i * 3, i * 3 + 3);
    }
  }

  /** Per-vertex data for drawing: position, normal and tangent (direction of increasing panel x), 9 floats. */
  vertices(out = new Float32Array(this.count * 9)) {
    const { nx, ny, count: n, pos: P, active } = this;
    const N = (this.fN ??= new Float32Array(n * 3)).fill(0);
    const face = (a, b, c) => {
      a *= 3; b *= 3; c *= 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      N[a] += fx; N[a + 1] += fy; N[a + 2] += fz; N[b] += fx; N[b + 1] += fy; N[b + 2] += fz; N[c] += fx; N[c + 1] += fy; N[c + 2] += fz;
    };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + nx, c = a + 1, d = b + 1;
      if (active[b] && active[c]) { if (active[a]) face(a, b, c); if (active[d]) face(b, d, c); }
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i, l = (i > 0 && active[p - 1] ? p - 1 : p) * 3, r = (i < nx - 1 && active[p + 1] ? p + 1 : p) * 3, a = p * 3, o = p * 9;
      let x = N[a], y = N[a + 1], z = N[a + 2];
      const nl = Math.sqrt(x * x + y * y + z * z);
      if (nl > 1e-12) { x /= nl; y /= nl; z /= nl; } else { x = 0; y = 0; z = 1; }
      let tx = P[r] - P[l], ty = P[r + 1] - P[l + 1], tz = P[r + 2] - P[l + 2];
      const d = tx * x + ty * y + tz * z;
      tx -= x * d; ty -= y * d; tz -= z * d;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (tl > 1e-12) { tx /= tl; ty /= tl; tz /= tl; } else { tx = 1; ty = 0; tz = 0; }
      out[o] = P[a]; out[o + 1] = P[a + 1]; out[o + 2] = P[a + 2];
      out[o + 3] = x; out[o + 4] = y; out[o + 5] = z;
      out[o + 6] = tx; out[o + 7] = ty; out[o + 8] = tz;
    }
    return out;
  }

  /** Triangles over active quads, wound so that T × B points along the front normal */
  triangles() {
    const { nx, ny, active } = this, out = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + nx, c = a + 1, d = b + 1;
      if (active[b] && active[c]) { if (active[a]) out.push(a, b, c); if (active[d]) out.push(b, d, c); }
    }
    return Uint32Array.from(out);
  }
}
