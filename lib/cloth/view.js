// 3D cloth viewer: the simulation runs in a worker, WebGL draws the RTI relit in the cloth's local frame,
// with shadows. Port of ClothRenderer.swift; AR uses WebXR where the browser has it.

import * as M from '../mat4.js';
import { context, program, loadRTI, fitCanvas } from '../gl.js';
import { gestures } from '../gestures.js';
import { textureMapping } from './scene.js';
import { sceneKey, sheenEnabled } from './settings.js';
import * as S from './shaders.js';

const RAD = Math.PI / 180, FOV = 0.75, SHADOW = 2048, TILINGS = ['off', 'repeating', 'mirrored'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class ClothView {
  /**
   * load(name) → Blob for files under rti/; loadVerso the same for the RTI of the reverse, or null;
   * mask { px, w, h } or null; tilt a Tilt; on: { stats(text), hint(text|null), scene() }
   */
  static async open(canvas, { load, loadVerso, mask, settings, sampleSize, tilt, on = {} }) {
    const v = new ClothView(canvas, { mask, settings, sampleSize, tilt, on });
    try {
      v.front = await loadRTI(v.gl, load, v.gl.REPEAT);
      if (loadVerso) v.verso = await loadRTI(v.gl, loadVerso, v.gl.REPEAT);
    } catch (e) { v.close(); throw e; }
    v.start();
    return v;
  }

  constructor(canvas, { mask, settings, sampleSize, tilt, on }) {
    Object.assign(this, {
      canvas, sampleSize, tilt, on, mask, settings: structuredClone(settings), front: null, verso: null,
      mode: 0, gain: 1, tool: 'move', paused: false, topInset: 0.11, bottomInset: 0.38,
      target: [0, 0, 0], distance: 1, yaw: 0, pitch: 0, orbit: 0, light: [0, 0, 1], gravity: [0, -9.81, 0],
      scene: null, verts: null, pins: [], drag: null, grab: null, needsFit: true, viewProj: M.identity(), gen: 0,
      ar: null, frames: [], last: 0, waiting: 0,
    });
    const gl = this.gl = context(canvas, { antialias: true, alpha: false });
    this.cloth = program(gl, S.CLOTH_VS, S.CLOTH_FS);
    this.prop = program(gl, S.PROP_VS, S.PROP_FS);
    this.pin = program(gl, S.PIN_VS, S.PIN_FS);
    this.depth = program(gl, S.DEPTH_VS, S.DEPTH_FS);
    this.shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    for (const [k, x] of [['MIN_FILTER', gl.LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE], ['COMPARE_MODE', gl.COMPARE_REF_TO_TEXTURE], ['COMPARE_FUNC', gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], x);
    this.shadowFB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.maskTex = gl.createTexture();
    this.uploadMask();
    this.vbo = gl.createBuffer(); this.panelVBO = gl.createBuffer(); this.ibo = gl.createBuffer(); this.pinVBO = gl.createBuffer();
    this.clothVAO = gl.createVertexArray(); this.clothDepthVAO = gl.createVertexArray(); this.pinVAO = gl.createVertexArray();
    this.props = [];
    this.off = gestures(canvas, {
      began: (p) => this.touchBegan(p), moved: (p, d) => this.touchMoved(p, d), ended: (p) => this.touchEnded(p),
      pan: (d) => this.pan(d), zoom: (f) => this.zoom(f), tap: (p) => this.tap(p), doubleTap: () => this.resetCamera(), hold: (p) => this.hold(p),
    });
    this.worker = new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.receive(data);
    this.worker.onerror = (e) => { e.preventDefault?.(); this.on.error?.(e.message || "This browser can't run the cloth simulation."); };
    this.key = sceneKey(settings);
    this.rebuild(true);
  }

  // ---------- simulation ----------
  rebuild(resetCamera) {
    this.pending = null;
    this.gen++;
    this.busy = true;
    this.refit ||= resetCamera;
    this.worker.postMessage({ type: 'scene', gen: this.gen, settings: this.settings, sampleSize: this.sampleSize, mask: this.mask });
  }

  op(op, ...args) { this.worker.postMessage({ type: 'op', gen: this.gen, op, args }); }

  receive(m) {
    if (m.gen !== this.gen) return;
    if (m.type === 'scene') this.install(m);
    else {
      this.spare = this.verts?.buffer.byteLength === m.verts.buffer.byteLength ? this.verts : null;
      Object.assign(this, { verts: m.verts, pins: m.pins, simMS: m.ms, busy: false, fresh: true });
    }
  }

  install(s) {
    const { gl } = this;
    this.scene = s;
    this.verts = null;
    this.mapping = textureMapping(this.settings, this.sampleSize);
    this.drag = this.grab = null;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.panelVBO);
    gl.bufferData(gl.ARRAY_BUFFER, s.panelXY, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, s.count * 36, gl.DYNAMIC_DRAW);
    const attr = (p, name, size, stride, offset) => { const l = p.a(name); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, offset); } };
    const index = (vao, data) => { gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, data); };
    index(this.clothVAO, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, s.indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    attr(this.cloth, 'pos', 3, 36, 0); attr(this.cloth, 'nrm', 3, 36, 12); attr(this.cloth, 'tan_', 3, 36, 24);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.panelVBO);
    attr(this.cloth, 'pan', 2, 0, 0);
    index(this.clothDepthVAO, this.ibo);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    attr(this.depth, 'pos', 3, 36, 0);
    gl.bindVertexArray(this.pinVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pinVBO);
    attr(this.pin, 'pos', 3, 0, 0);
    for (const p of this.props) { gl.deleteBuffer(p.pos); gl.deleteBuffer(p.nrm); gl.deleteBuffer(p.idx); gl.deleteVertexArray(p.vao); gl.deleteVertexArray(p.depthVAO); }
    this.props = s.props.map((p) => {
      const make = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
      gl.bindVertexArray(null);
      const o = { count: p.indices.length, color: p.color, floor: !p.exportable, vao: gl.createVertexArray(), depthVAO: gl.createVertexArray() };
      o.pos = make(gl.ARRAY_BUFFER, new Float32Array(p.positions));
      o.nrm = make(gl.ARRAY_BUFFER, new Float32Array(p.normals));
      o.idx = make(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(p.indices));
      index(o.vao, o.idx);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.pos); attr(this.prop, 'pos', 3, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.nrm); attr(this.prop, 'nrm', 3, 0, 0);
      index(o.depthVAO, o.idx);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.pos); attr(this.depth, 'pos', 3, 0, 0);
      return o;
    });
    gl.bindVertexArray(null);
    if (this.refit) { this.refit = false; this.resetCamera(); }
    this.on.scene?.();
  }

  /** New settings. The scene is made again when its shape changed; the rest shows at once. */
  apply(s) {
    const old = this.settings, k = sceneKey(s);
    const now = s.support !== old.support || s.form !== old.form || (s.tiling === 'off') !== (old.tiling === 'off');
    this.settings = structuredClone(s);
    this.mapping = textureMapping(this.settings, this.sampleSize);
    if (s.tiltMode !== 'walkAround') this.walk = null;
    if (k === this.key) return;
    this.key = k;
    // a new support is shown at once; slider drags (panel size, grain) wait until they settle
    if (now) this.rebuild(true);
    else this.pending = performance.now() + 250;
  }

  /** A new cutout; the cloth takes its new shape when the outline is in use. */
  setMask(mask) {
    this.mask = mask;
    this.uploadMask();
    if (this.mapping?.tiling === 'off') this.rebuild(false);
  }

  uploadMask() {
    const { gl, mask } = this;
    this.maskVersion = (this.maskVersion ?? 0) + 1;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mask?.w ?? 1, mask?.h ?? 1, 0, gl.RED, gl.UNSIGNED_BYTE, mask?.px ?? new Uint8Array([255]));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [k, v] of [['MIN_FILTER', gl.LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], v);
  }

  resetCloth() { this.settings.pins = []; this.settings.pinsKey = ''; this.rebuild(false); }

  /** Pins as stored in the project; they are only put back in a scene with the same layout. */
  currentPins() { return this.scene ? { pins: this.pins.map(([particle, x, y, z]) => ({ particle, x, y, z })), pinsKey: this.scene.pinsKey } : null; }

  // ---------- camera and light ----------
  resetCamera() {
    if (this.ar) { this.ar.yaw = 0; this.ar.scale = 1; }
    this.yaw = this.scene?.yaw ?? 0;
    this.pitch = this.scene?.pitch ?? 0;
    this.walk = null;
    this.needsFit = true;
  }

  setInsets(top, bottom) {
    if (top === this.topInset && bottom === this.bottomInset) return;
    this.topInset = top; this.bottomInset = bottom;
    this.needsFit = true;
  }

  /** Fits the scene into the band between the title bar and the controls. */
  fit(aspect) {
    const { scene: s, topInset: t, bottomInset: b } = this;
    const halfV = Math.max(s.fitHalf[1] / (1 - t - b), s.fitHalf[0] / Math.max(0.1, aspect)) * 1.04;
    this.distance = halfV / Math.tan(FOV / 2);
    this.target = M.add(s.target, this.basis()[1], -(b - t) * halfV);
    this.needsFit = false;
  }

  eye() {
    const { target: t, distance: d, yaw, pitch } = this;
    return [t[0] + d * Math.cos(pitch) * Math.sin(yaw), t[1] - d * Math.sin(pitch), t[2] + d * Math.cos(pitch) * Math.cos(yaw)];
  }

  /** Camera directions in the world: right, up, back */
  basis() {
    const f = M.normalize(M.sub(this.target, this.eye())), r = M.normalize(M.cross(f, [0, 1, 0]));
    return [r, M.cross(r, f), f.map((v) => -v)];
  }

  updateLight(dt, arEye) {
    const { settings: s, scene, tilt } = this, C = this.basis();
    const toWorld = (v) => [0, 1, 2].map((i) => C[0][i] * v[0] + C[1][i] * v[1] + C[2][i] * v[2]);
    const toView = (v) => C.map((c) => M.dot(c, v));
    const el = s.lightElevation * RAD;
    if (s.lightMode === 'orbit') this.orbit += dt * 0.5;
    const az = s.lightAzimuth * RAD + (s.lightMode === 'orbit' ? this.orbit : 0);
    const d = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    const f = scene.lightFrame;
    let L = s.lightMode !== 'headlamp' ? [0, 1, 2].map((i) => d[0] * f.right[i] + d[1] * f.up[i] + d[2] * f.axis[i])
      : arEye ? M.sub(arEye, scene.boundsCenter) : toWorld(d); // in AR the light comes from the phone, like a torch
    let g = [0, -9.81, 0];
    if (!arEye && tilt?.up && s.tiltMode === 'room') { L = toWorld(tilt.apply(toView(L), 2)); g = toWorld(tilt.apply(toView(g), 1)); }
    if (!arEye && tilt?.up && s.tiltMode === 'walkAround') {
      const u = tilt.up, u0 = tilt.reference;
      this.walk ??= [this.yaw, this.pitch];
      this.yaw = this.walk[0] - (Math.atan2(u[0], u[2]) - Math.atan2(u0[0], u0[2])) * 1.5;
      this.pitch = clamp(this.walk[1] + (Math.atan2(u[1], u[2]) - Math.atan2(u0[1], u0[2])) * 1.5, -1.4, 1.4);
    }
    this.light = M.normalize(L);
    this.gravity = g;
  }

  // ---------- drawing ----------
  start() { this.suspended = false; this.last = 0; this.drawn = null; this.raf ??= requestAnimationFrame((t) => this.frame(t)); }
  suspend() { this.suspended = true; }

  frame(now) {
    this.raf = null;
    if (this.suspended || this.ar || !this.gl) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    this.advance(now);
    if (!this.scene || !this.verts || !fitCanvas(this.canvas)) return;
    const { canvas: c } = this, aspect = c.width / c.height;
    if (this.needsFit) this.fit(aspect);
    const eye = this.eye();
    this.viewProj = M.mul(M.perspective(FOV, aspect, 0.01, 30), M.lookAt(eye, this.target, [0, 1, 0]));
    // a board is only drawn again when something changed: that saves the battery
    const state = [this.viewProj, this.light, this.gain, this.mode, c.width, c.height, this.maskVersion, JSON.stringify(this.settings)].join('|');
    if (!this.fresh && state === this.drawn) return;
    this.drawn = state;
    this.upload();
    this.drawShadow();
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0.11, 0.11, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.drawScene(this.viewProj, eye, false, Math.min(2, devicePixelRatio || 1));
    this.count(now);
  }

  /** Light, a delayed rebuild, and the next simulation step when the last one is done */
  advance(now, arEye) {
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.1) : 0;
    this.last = now;
    if (!this.scene) return;
    this.updateLight(dt, arEye);
    if (this.pending && now > this.pending) this.rebuild(false);
    this.waiting += dt;
    if (this.busy || (this.scene.rigid && this.verts)) return;
    this.busy = true;
    const buffer = this.spare;
    this.spare = null;
    this.worker.postMessage({ type: 'step', gen: this.gen, dt: clamp(this.waiting || 1 / 60, 1 / 240, 1 / 30), gravity: this.gravity, grab: this.grab, run: !this.paused, buffer }, buffer ? [buffer.buffer] : []);
    this.waiting = 0;
  }

  upload() {
    if (!this.fresh) return;
    this.fresh = false;
    const { gl, verts: v, pins } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
    const p = new Float32Array(pins.length * 3);
    pins.forEach(([i], k) => p.set(v.subarray(i * 9, i * 9 + 3), k * 3));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pinVBO);
    gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW);
    this.pinCount = pins.length;
  }

  drawShadow() {
    const { gl, scene: s, light: L, depth } = this, R = s.boundsRadius;
    this.lightViewProj = M.mul(M.ortho(-R, R, -R, R, 0.01, R * 6), M.lookAt(M.add(s.boundsCenter, L, R * 3), s.boundsCenter, Math.abs(L[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFB);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 1);
    gl.useProgram(depth.p);
    gl.uniformMatrix4fv(depth.u.lightViewProj, false, this.lightViewProj);
    gl.bindVertexArray(this.clothDepthVAO);
    gl.drawElements(gl.TRIANGLES, s.indices.length, gl.UNSIGNED_INT, 0);
    for (const p of this.props) { gl.bindVertexArray(p.depthVAO); gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
  }

  drawScene(viewProj, eye, ar, ratio) {
    const { gl, scene, settings: s, front, verso, mapping: m } = this;
    const bind = (unit, target, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); };
    bind(0, gl.TEXTURE_2D_ARRAY, front.planes);
    bind(1, gl.TEXTURE_2D, front.normals);
    bind(2, gl.TEXTURE_2D, this.maskTex);
    bind(3, gl.TEXTURE_2D, this.shadow);
    bind(4, gl.TEXTURE_2D_ARRAY, (verso ?? front).planes);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);

    const p = this.prop;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.viewProj, false, viewProj);
    gl.uniformMatrix4fv(p.u.lightViewProj, false, this.lightViewProj);
    gl.uniform3fv(p.u.camPos, eye);
    gl.uniform3fv(p.u.lightDir, this.light);
    gl.uniform1f(p.u.bias, 0.0015);
    gl.uniform1i(p.u.shadow, 3);
    for (const o of [...this.props].sort((a, b) => a.floor - b.floor)) {
      const catcher = ar && o.floor;
      if (catcher) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
      gl.uniform1i(p.u.catcher, catcher ? 1 : 0);
      gl.uniform3fv(p.u.albedo, o.color);
      gl.bindVertexArray(o.vao);
      gl.drawElements(gl.TRIANGLES, o.count, gl.UNSIGNED_INT, 0);
      gl.disable(gl.BLEND);
    }

    const { u } = this.cloth;
    gl.useProgram(this.cloth.p);
    gl.uniformMatrix4fv(u.viewProj, false, viewProj);
    gl.uniformMatrix4fv(u.lightViewProj, false, this.lightViewProj);
    gl.uniform3fv(u.camPos, eye);
    gl.uniform3fv(u.lightDir, this.light);
    gl.uniform2f(u.grain, m.cos, m.sin);
    gl.uniform2fv(u.sampleSize, m.sampleSize);
    gl.uniform2fv(u.tileSize, m.tileSize);
    gl.uniform4fv(u.rrect, m.repeatRect);
    const ints = { tiling: TILINGS.indexOf(m.tiling), mode: this.mode, planes: 0, normals: 1, mask: 2, shadow: 3, vplanes: 4, k: front.k, vk: verso?.k ?? 0, hsh: +front.hsh, vhsh: +!!verso?.hsh, sheen: +sheenEnabled(s), useMask: +(!!this.mask && m.tiling === 'off'), hasVerso: +!!verso, grainline: +!!s.showGrainline };
    for (const n in ints) gl.uniform1i(u[n], ints[n]);
    gl.uniform1f(u.gain, this.gain);
    gl.uniform1f(u.ambient, 0.14);
    gl.uniform1f(u.bias, 0.0015);
    gl.uniform3fv(u.scl, front.scale); gl.uniform3fv(u.bia, front.bias);
    gl.uniform3fv(u.vscl, (verso ?? front).scale); gl.uniform3fv(u.vbia, (verso ?? front).bias);
    gl.bindVertexArray(this.clothVAO);
    gl.drawElements(gl.TRIANGLES, scene.indices.length, gl.UNSIGNED_INT, 0);

    if (this.pinCount) {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.pin.p);
      gl.uniformMatrix4fv(this.pin.u.viewProj, false, viewProj);
      gl.uniform1f(this.pin.u.size, 16 * ratio);
      gl.bindVertexArray(this.pinVAO);
      gl.drawArrays(gl.POINTS, 0, this.pinCount);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.bindVertexArray(null);
  }

  count(now) {
    this.frames.push(now);
    if (this.frames.length > 30) this.frames.shift();
    if (this.frames.length < 30 || now - (this.told ?? 0) < 500) return;
    this.told = now;
    this.on.stats?.(`${this.scene.points} points, ${Math.round((29 * 1000) / (now - this.frames[0]))} fps, simulation ${(this.simMS ?? 0).toFixed(1)} ms`);
  }

  // ---------- touching the cloth ----------
  at(i) { const v = this.verts; return [v[i * 9], v[i * 9 + 1], v[i * 9 + 2]]; }

  /** Position on the canvas in CSS pixels, and the depth (−1…1) */
  screen(p) {
    const [x, y, z, w] = M.apply(this.viewProj, p);
    return w <= 1e-5 ? null : { x: (x / w * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - y / w * 0.5) * this.canvas.clientHeight, z: z / w };
  }

  unproject([x, y], z) {
    const p = M.apply(M.invert(this.viewProj), [(x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2, z]);
    return [p[0] / p[3], p[1] / p[3], p[2] / p[3]];
  }

  near(pt, radius) {
    const out = [];
    for (let i = 0; i < this.scene.count; i++) {
      if (!this.scene.active[i]) continue;
      const s = this.screen(this.at(i)), d = s ? Math.hypot(s.x - pt[0], s.y - pt[1]) : Infinity;
      if (d < radius) out.push([i, d, s.z]);
    }
    return out;
  }

  /** Front-most point of the cloth under the finger */
  pick(pt, radius = 34) {
    const c = this.near(pt, radius);
    if (!c.length) return null;
    const z = Math.min(...c.map((e) => e[2]));
    return c.filter((e) => e[2] < z + (1 - z) * 0.02).sort((a, b) => a[1] - b[1])[0][0];
  }

  touchBegan(pt) {
    if (!this.scene || !this.verts) return;
    const i = this.scene.rigid ? null : this.pick(pt);
    if (i === null) this.drag = { type: this.ar ? 'turn' : 'orbit' };
    else if (this.tool === 'smooth') { this.drag = { type: 'smooth' }; this.smooth(pt); } else {
      this.grab = this.at(i);
      this.op('grab', i, this.grab);
      this.drag = { type: 'point', i, z: this.screen(this.grab)?.z ?? 0.5 };
    }
  }

  touchMoved(pt, d) {
    const g = this.drag;
    if (g?.type === 'turn') this.ar.yaw += d[0] * 0.01;
    else if (g?.type === 'orbit') { this.yaw -= d[0] * 0.008; this.pitch = clamp(this.pitch + d[1] * 0.006, -1.45, 1.45); this.walk = null; }
    else if (g?.type === 'point') this.grab = this.unproject(pt, g.z);
    else if (g?.type === 'smooth') this.smooth(pt);
  }

  touchEnded(pt) {
    const g = this.drag;
    if (g?.type === 'point') { if (this.tool === 'pin') this.op('drop', g.i, this.unproject(pt, g.z)); else this.op('release'); }
    this.grab = this.drag = null;
  }

  tap(pt) {
    if (!this.scene || !this.verts) return;
    const i = this.scene.rigid ? null : this.pick(pt, 26);
    if (i === null) { if (this.ar) this.ar.place = true; return; }
    if (this.pins.some((p) => p[0] === i)) this.op('unpin', i);
    else if (this.tool === 'pin') this.op('pin', i, this.at(i));
  }

  hold(pt) {
    if (!this.scene || !this.verts || this.scene.rigid) return;
    const i = this.pick(pt);
    if (i !== null) this.op('pin', i, this.at(i));
  }

  zoom(f) {
    if (this.ar) this.ar.scale = clamp(this.ar.scale * f, 0.1, 3);
    else this.distance = clamp(this.distance / f, 0.08, 8);
  }

  pan(d) {
    if (this.ar) return;
    const [r, u] = this.basis(), k = this.distance * 0.0016;
    this.target = M.add(M.add(this.target, r, -d[0] * k), u, d[1] * k);
  }

  smooth(pt) { this.op('smooth', this.near(pt, 40).map((e) => e[0])); }

  // ---------- AR in the browser (Chrome on Android) ----------
  static async arAvailable() { try { return !!(await navigator.xr?.isSessionSupported('immersive-ar')); } catch { return false; } }

  /** Call from a tap. `overlay` is the element with the controls that stays visible; resolves once AR runs. */
  async startAR(overlay, ended) {
    const { gl } = this;
    const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: overlay } });
    await gl.makeXRCompatible();
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl), depthNear: 0.01, depthFar: 40 });
    const space = await session.requestReferenceSpace('local');
    const viewer = await session.requestReferenceSpace('viewer');
    const ar = this.ar = { session, space, hits: await session.requestHitTestSource({ space: viewer }), anchor: null, yaw: 0, scale: 1, place: false };
    session.addEventListener('end', () => {
      this.ar = null;
      this.needsFit = true;
      this.on.hint?.(null);
      ended?.();
      if (!this.suspended && this.gl) this.start();
    });
    const loop = (t, f) => { if (this.ar === ar) { session.requestAnimationFrame(loop); this.drawAR(t, f); } };
    session.requestAnimationFrame(loop);
  }

  stopAR() { this.ar?.session.end(); }

  /** How each support stands in the room: flat on a table, hanging in the air, or standing on the floor. */
  standing() {
    const { support } = this.settings;
    if (support === 'board') return M.mul(M.translation([0, 0.006, 0]), M.rotationX(-Math.PI / 2));
    return support === 'free' ? M.translation([0, this.scene.panel[1] * 0.5 + 0.15, 0]) : M.identity();
  }

  drawAR(now, frame) {
    const { gl, ar } = this, pose = frame.getViewerPose(ar.space);
    if (!pose || !this.scene || !this.verts) return;
    const cam = pose.transform.position;
    if (!ar.anchor || ar.place) {
      const hit = frame.getHitTestResults(ar.hits)[0]?.getPose(ar.space)?.transform.position;
      if (hit) { ar.anchor = { p: [hit.x, hit.y, hit.z], facing: Math.atan2(cam.x - hit.x, cam.z - hit.z) }; ar.yaw = 0; }
      ar.place = false;
    }
    this.on.hint?.(ar.anchor ? 'Point at another surface and tap to move it there. Drag beside it to turn, pinch to scale.' : 'Move your phone slowly to find the floor or a table…');
    const model = ar.anchor && M.mul(M.translation(ar.anchor.p), M.rotationY(ar.anchor.facing + ar.yaw), M.scaling(ar.scale), this.standing());
    const e = model && M.apply(M.invert(model), [cam.x, cam.y, cam.z]).slice(0, 3);
    this.advance(now, e ?? undefined);
    this.upload();
    if (model) this.drawShadow();
    const layer = ar.session.renderState.baseLayer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!model) return;
    for (const view of pose.views) {
      const vp = layer.getViewport(view);
      gl.viewport(vp.x, vp.y, vp.width, vp.height);
      this.viewProj = M.mul(view.projectionMatrix, view.transform.inverse.matrix, model);
      this.drawScene(this.viewProj, e, true, devicePixelRatio || 1);
    }
    this.count(now);
  }

  /** What the AR model export needs: the cloth as it hangs now */
  shape() {
    const { scene: s, verts, settings, sampleSize, mask } = this;
    return { settings, sampleSize, mask, verts: verts.slice(), panel: s.panel, panelXY: s.panelXY, active: s.active, indices: s.indices, props: s.props.filter((p) => p.exportable) };
  }

  close() {
    this.suspended = true;
    this.ar?.session.end();
    cancelAnimationFrame(this.raf);
    this.off();
    this.worker.terminate();
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }
}
