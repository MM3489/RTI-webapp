// Everything the cloth viewer needs for one support: simulation, props, camera and light frames.
// Port of ios/RelightCam/Cloth/ClothScene.swift.

import { ClothSimulation } from './sim.js';
import { DressForm } from './form.js';
import { MATERIALS } from './settings.js';

const RAD = Math.PI / 180;

/** Panel (metres, x right, y up, origin at its centre) → RTI texture coordinates; mirrors the shader. */
export function textureMapping(settings, sampleSize) {
  // the board stands for a mounted sample, so it always shows the sample itself
  const tiling = settings.support === 'board' ? 'off' : settings.tiling;
  const rr = settings.repeatRect?.length === 4 ? settings.repeatRect : [0, 0, 1, 1];
  const c = Math.cos(settings.grainAngle * RAD), s = Math.sin(settings.grainAngle * RAD);
  const tile = [sampleSize[0] * rr[2], sampleSize[1] * rr[3]];
  return {
    tiling, repeatRect: rr, cos: c, sin: s, sampleSize, tileSize: tile,
    /** uv, the mirror flips (±1) and whether the point has texture at all */
    map(px, py) {
      const x = c * px + s * py, y = -s * px + c * py;
      if (tiling === 'off') {
        const u = x / sampleSize[0] + 0.5, v = 0.5 - y / sampleSize[1];
        return { u, v, fx: 1, fy: 1, inside: u >= 0 && u <= 1 && v >= 0 && v <= 1 };
      }
      const tx = x / tile[0] + 0.5, ty = -y / tile[1] + 0.5, cx = Math.floor(tx), cy = Math.floor(ty);
      let f = tx - cx, g = ty - cy, fx = 1, fy = 1;
      if (tiling === 'mirrored') { if (cx & 1) { f = 1 - f; fx = -1; } if (cy & 1) { g = 1 - g; fy = -1; } }
      return { u: rr[0] + f * rr[2], v: rr[1] + g * rr[3], fx, fy, inside: true };
    },
  };
}

/** mask: { px: Uint8Array, w, h } (white = textile) or null */
export const maskLookup = (mask) => mask && ((u, v) => mask.px[Math.min(mask.h - 1, Math.max(0, Math.floor(v * mask.h))) * mask.w + Math.min(mask.w - 1, Math.max(0, Math.floor(u * mask.w)))] > 127);

const floorCollider = (y0) => ({
  distance(x, y, z, margin, out) { const d = y - y0; if (d > margin) return false; out[0] = d; out[1] = 0; out[2] = 1; out[3] = 0; return true; },
});

export function makeScene(settings, sampleSize, mask = null) {
  const mapping = textureMapping(settings, sampleSize);
  const { support } = settings;
  const off = mapping.tiling === 'off';
  const [sw, sh] = sampleSize;
  // panel: the rotated sample's bounding box, or the requested size when tiling
  const c = Math.abs(mapping.cos), s = Math.abs(mapping.sin);
  const panel = off ? [sw * c + sh * s, sw * s + sh * c] : [settings.panelWidth, settings.panelHeight];
  const maxN = support === 'board' ? 48 : support === 'dressForm' ? 84 : 64;
  const aspect = panel[1] / panel[0];
  const nx = aspect <= 1 ? maxN : Math.max(8, Math.round(maxN / aspect));
  const ny = aspect <= 1 ? Math.max(8, Math.round(maxN * aspect)) : maxN;
  const active = activeParticles(nx, ny, panel, mapping, off ? maskLookup(mask) : null);

  const mat = MATERIALS[settings.material];
  const size = Math.max(panel[0], panel[1]);
  const out = {
    mapping, panel, props: [], target: [0, 0, 0], fitHalf: [panel[0] * 0.54, panel[1] * 0.54], yaw: 0, pitch: 0,
    // frame of the light dome: (right, dome-up, axis); the axis is the zenith of the dome
    lightFrame: { right: [1, 0, 0], up: [0, 1, 0], axis: [0, 0, 1] },
    boundsCenter: [0, 0, 0], boundsRadius: size * 0.8,
  };
  const colliders = [];
  let place = (x, y) => [x, y, 0];
  let autoPins = []; // [panel point, optional target]

  if (support === 'board') {
    out.props.push(box([0, 0, -0.006], [panel[0] * 0.5 + 0.01, panel[1] * 0.5 + 0.01, 0.005], [0.32, 0.30, 0.28]));
  } else if (support === 'free') {
    // floor (hidden in AR, where it only catches shadows) at the height the AR view hangs the cloth
    out.props.push(floorPlane(-(panel[1] * 0.5 + 0.15), Math.max(1, size * 1.5), [0.30, 0.29, 0.28]));
    autoPins = [[[-panel[0] * 0.5, panel[1] * 0.5]], [[panel[0] * 0.5, panel[1] * 0.5]]];
    out.target = [0, -panel[1] * 0.05, 0];
    out.fitHalf = [panel[0] * 0.5 + 0.05, panel[1] * 0.62];
    out.boundsRadius = size;
  } else {
    const form = new DressForm(settings.form);
    colliders.push(form, floorCollider(0));
    out.props.push({ ...form.mesh(), color: [0.80, 0.76, 0.68], exportable: true });
    out.props.push(cylinderY(0.014, 0.02, form.yBottom, [0.25, 0.22, 0.2]), cylinderY(0.2, 0, 0.02, [0.25, 0.22, 0.2]), floorPlane(0, 1.6, [0.42, 0.40, 0.38]));
    const [, bustA, bustF, , bustZ] = form.section(1.24);
    if (off && size < 0.6) {
      // swatch: pin its top corners on the front of the form, above the bust
      const y = Math.min(form.yTop - 0.12, 1.24 + panel[1] * 0.5), z = bustZ + bustF + 0.06;
      place = (px, py) => [px, y - panel[1] * 0.5 + py, z];
      const hw = Math.min(panel[0] * 0.5, bustA * 0.8);
      const at = (x) => { const p = form.frontPoint(y, x); p[2] += mat.thickness; return p; };
      autoPins = [[[-panel[0] * 0.5, panel[1] * 0.5], at(-hw)], [[panel[0] * 0.5, panel[1] * 0.5], at(hw)]];
    } else {
      // a length of fabric: top edge at the shoulders, falling over the front
      const topY = form.yTop - 0.06, z = bustZ + bustF + 0.08;
      place = (px, py) => [px, topY - panel[1] * 0.5 + py, z];
      const [, a, , , zOff] = form.section(1.41);
      const px = a * 0.62, hw = Math.min(panel[0] * 0.5, px * 1.2);
      const at = (x) => { const p = form.surfaceTop(x, zOff + 0.01) ?? [x, 1.43, 0]; p[1] += mat.thickness; return p; };
      autoPins = [[[-hw, panel[1] * 0.5], at(-px)], [[hw, panel[1] * 0.5], at(px)]];
    }
    Object.assign(out, {
      target: [0, 0.98, 0], fitHalf: [0.45, 0.80], pitch: -0.08, boundsCenter: [0, 0.95, 0], boundsRadius: 1,
      lightFrame: { right: [1, 0, 0], up: [0, 0, -1], axis: [0, 1, 0] },
    });
  }

  const sim = new ClothSimulation({ nx, ny, width: panel[0], height: panel[1], active, material: settings.material, grainAngle: settings.grainAngle * RAD, place });
  sim.colliders = colliders;
  sim.rigid = support === 'board';
  sim.selfCollision = settings.selfCollision && support !== 'board';
  sim.substeps = support === 'dressForm' ? 7 : 8;
  sim.iterations = 2;
  out.sim = sim;
  out.pinsKey = `${support}|${settings.form}|${nx}x${ny}|${settings.tiling}|${settings.grainAngle}|${settings.panelWidth}x${settings.panelHeight}`;
  if (settings.pinsKey === out.pinsKey && settings.pins?.length) {
    for (const p of settings.pins) sim.pin(p.particle, [p.x, p.y, p.z]);
  } else {
    for (const [p, t] of autoPins) { const i = nearestActive(sim, p); if (i >= 0) sim.pin(i, t ?? sim.at(i), !!t); }
  }
  return out;
}

/**
 * Which particles carry fabric. The grid is 1–2 cm coarse, so particles one step outside the outline are
 * kept too: the shader then cuts the exact edge per pixel instead of the edge following the grid.
 */
function activeParticles(nx, ny, panel, mapping, mask) {
  const n = nx * ny, inside = new Uint8Array(n), on = new Uint8Array(n), out = new Uint8Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const m = mapping.map((i / (nx - 1) - 0.5) * panel[0], (0.5 - j / (ny - 1)) * panel[1]);
    // a hair of tolerance: the outermost particles lie exactly on the sample's edge
    inside[j * nx + i] = m.inside || (m.u > -1e-6 && m.u < 1 + 1e-6 && m.v > -1e-6 && m.v < 1 + 1e-6) ? 1 : 0;
    on[j * nx + i] = inside[j * nx + i] && (!mask || mask(m.u, m.v)) ? 1 : 0;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!inside[j * nx + i]) continue;
    for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (on[b * nx + a]) out[j * nx + i] = 1;
  }
  // drop isolated particles: they'd float around
  const clean = out.slice();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = j * nx + i;
    if (out[p] && !(i > 0 && out[p - 1]) && !(i < nx - 1 && out[p + 1]) && !(j > 0 && out[p - nx]) && !(j < ny - 1 && out[p + nx])) clean[p] = 0;
  }
  return clean.includes(1) ? clean : clean.fill(1);
}

function nearestActive(sim, p) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < sim.count; i++) {
    if (!sim.active[i]) continue;
    const d = (sim.panel[i * 2] - p[0]) ** 2 + (sim.panel[i * 2 + 1] - p[1]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ---------- prop geometry ----------
function box(c, h, color) {
  const P = [], N = [], I = [];
  for (const [n, u, v] of [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ]) {
    const b = P.length / 3;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { for (let k = 0; k < 3; k++) P.push(c[k] + (n[k] + u[k] * p + v[k] * q) * h[k]); N.push(...n); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { positions: P, normals: N, indices: I, color, exportable: true };
}

function cylinderY(r, y0, y1, color, seg = 40) {
  const P = [], N = [], I = [];
  for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a);
    P.push(x * r, y0, z * r, x * r, y1, z * r); N.push(x, 0, z, x, 0, z);
  }
  for (let k = 0; k < seg; k++) { const b = k * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const c = P.length / 3; // top disc
  P.push(0, y1, 0); N.push(0, 1, 0);
  for (let k = 0; k <= seg; k++) { const a = (k / seg) * 2 * Math.PI; P.push(r * Math.cos(a), y1, r * Math.sin(a)); N.push(0, 1, 0); }
  for (let k = 0; k < seg; k++) I.push(c, c + 2 + k, c + 1 + k);
  return { positions: P, normals: N, indices: I, color, exportable: true };
}

/** Left out of AR exports: AR has a real floor. */
const floorPlane = (y, h, color) => ({ positions: [-h, y, -h, h, y, -h, h, y, h, -h, y, h], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 2, 1, 0, 3, 2], color, exportable: false });
