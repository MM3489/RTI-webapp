// 2D RTI viewer. Same math as relight.js' rgb shader and RTIMetalView.swift of the iPhone app:
// color = Σ_j w_j(light) · (tex_j − bias_j) · scale_j.

import { weights } from './basis.js';
import { context, program, loadRTI, fitCanvas } from './gl.js';
import { gestures } from './gestures.js';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
uniform vec2 half_, centre;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p * half_ + centre, 0, 1); }`;

const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 uv; out vec4 o;
uniform sampler2DArray planes; uniform sampler2D normals;
uniform int k, mode; uniform vec3 L; uniform float gain;
uniform float w[9]; uniform vec3 scl[9]; uniform vec3 bia[9];
void main() {
  vec3 nrgb = texture(normals, uv).rgb;
  vec3 n = normalize(nrgb * 2.0 - 1.0);
  if (mode == 3) { o = vec4(nrgb, 1); return; }
  if (mode == 2) { o = vec4(vec3(0.04 + 0.92 * max(dot(n, L), 0.0)), 1); return; }
  vec3 rgb = vec3(0);
  for (int j = 0; j < k; j++) rgb += w[j] * (texture(planes, vec3(uv, float(j))).rgb - bia[j]) * scl[j];
  if (mode == 1) rgb = rgb * 0.8 + vec3(pow(max(dot(n, normalize(L + vec3(0, 0, 1))), 0.0), 24.0) * 0.65);
  o = vec4(clamp(rgb * gain, 0.0, 1.0), 1);
}`;

export const MODES = ['RTI', 'Specular', 'Shaded', 'Normals'];
const MAX_ZOOM = 30;

export class RTIViewer {
  /** load(name) → Blob for files under rti/; onlight(light) after every change by the user */
  static async open(canvas, load, onlight) {
    const v = new RTIViewer(canvas, onlight);
    v.rti = await loadRTI(v.gl, load);
    v.draw();
    return v;
  }

  constructor(canvas, onlight) {
    this.canvas = canvas;
    const gl = this.gl = context(canvas, { alpha: false, antialias: false });
    this.prog = program(gl, VS, FS);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.prog.a('p'));
    gl.vertexAttribPointer(this.prog.a('p'), 2, gl.FLOAT, false, 0, 0);
    Object.assign(this, { light: [0, 0, 1], mode: 0, gain: 1, zoom: 1, pan: [0, 0], rti: null, locked: false, onlight });
    const aim = (p) => { if (!this.locked) { this.setLight(...this.lightAt(p)); this.onlight?.(this.light); } };
    this.off = gestures(canvas, {
      began: aim, moved: aim, tap: aim,
      pan: (d) => { this.pan = [this.pan[0] + d[0], this.pan[1] + d[1]]; this.draw(); },
      zoom: (f, p) => this.zoomAt(f, p),
      doubleTap: () => this.resetView(),
    });
    this.watch = new ResizeObserver(() => this.draw());
    this.watch.observe(canvas);
  }

  lightAt([x, y]) {
    const { clientWidth: w, clientHeight: h } = this.canvas, r = Math.min(w, h) * 0.45;
    return [(x - w / 2) / r, -(y - h / 2) / r];
  }

  setLight(lx, ly) {
    const r = Math.hypot(lx, ly), k = r > 0.995 ? 0.995 / r : 1;
    lx *= k; ly *= k;
    this.light = [lx, ly, Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly))];
    this.draw();
  }

  /** Zooms while the point under the fingers stays where it is */
  zoomAt(f, [x, y]) {
    const z = Math.min(MAX_ZOOM, Math.max(1, this.zoom * f)), k = z / this.zoom;
    const cx = x - this.canvas.clientWidth / 2, cy = y - this.canvas.clientHeight / 2;
    this.pan = [cx - (cx - this.pan[0]) * k, cy - (cy - this.pan[1]) * k];
    this.zoom = z;
    this.draw();
  }

  resetView() { this.zoom = 1; this.pan = [0, 0]; this.draw(); }

  draw() { this.queued ??= requestAnimationFrame(() => { this.queued = null; this.render(); }); }

  render() {
    const { gl, canvas: c, rti, prog: { p, u } } = this;
    if (!gl || !fitCanvas(c, 3) || !rti) return;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0.11, 0.11, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(p);
    const { width: W, height: H, type } = rti.info, cw = c.clientWidth, ch = c.clientHeight;
    const s = Math.min(cw / W, ch / H) * this.zoom;
    gl.uniform2f(u.half_, (W * s) / cw, (H * s) / ch);
    gl.uniform2f(u.centre, (this.pan[0] * 2) / cw, (-this.pan[1] * 2) / ch);
    gl.uniform1i(u.planes, 0);
    gl.uniform1i(u.normals, 1);
    gl.uniform1i(u.k, rti.k);
    gl.uniform1i(u.mode, this.mode);
    gl.uniform3fv(u.L, this.light);
    gl.uniform1f(u.gain, this.gain);
    const w = weights(type, this.light[0], this.light[1]);
    gl.uniform1fv(u.w, new Float32Array(9).map((_, i) => w[i] ?? 0));
    gl.uniform3fv(u.scl, rti.scale);
    gl.uniform3fv(u.bia, rti.bias);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, rti.planes);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, rti.normals);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Frees the GPU memory at once; browsers allow only a few live viewers */
  close() {
    this.off();
    this.watch.disconnect();
    cancelAnimationFrame(this.queued);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }
}
