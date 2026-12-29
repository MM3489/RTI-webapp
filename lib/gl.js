// WebGL2 plumbing shared by the 2D and the 3D viewer.

export function context(canvas, options) {
  const gl = canvas.getContext('webgl2', options);
  if (!gl) throw new Error('This browser has no WebGL 2, which the viewer needs. Update the browser, or turn on hardware acceleration in its settings.');
  return gl;
}

/** Compiles a program: { use, u: name → location, a: name → location } */
export function program(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const n = gl.getActiveUniform(p, i).name.replace('[0]', '');
    u[n] = gl.getUniformLocation(p, n);
  }
  return { p, u, a: (n) => gl.getAttribLocation(p, n) };
}

const raw = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }; // coefficients and normals, not colours

function filtering(gl, target, wrap) {
  gl.generateMipmap(target);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
}

/** Coefficient planes and normals of an RTI on the GPU. load(name) → Blob or null, for files under rti/. */
export async function loadRTI(gl, load, wrap = gl.CLAMP_TO_EDGE) {
  const file = await load('info.json');
  if (!file) throw new Error('Build the RTI first.');
  const info = JSON.parse(await file.text());
  const { width: W, height: H } = info, k = info.nplanes / 3;
  if (Math.max(W, H) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error(`This RTI is ${W}×${H}, more than this device can show. Build it at a lower resolution.`);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const planes = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, planes);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(Math.max(W, H))), gl.RGBA8, W, H, k);
  for (let j = 0; j < k; j++) {
    const b = await load(`plane_${j}.${info.format}`);
    if (!b) throw new Error(`The RTI is incomplete: plane_${j}.${info.format} is missing.`);
    const img = await createImageBitmap(b, raw);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, planes);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, j, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
    img.close();
  }
  filtering(gl, gl.TEXTURE_2D_ARRAY, wrap);
  const n = await load('normals.png'), img = n && (await createImageBitmap(n, raw));
  const normals = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, normals);
  if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
  img?.close();
  filtering(gl, gl.TEXTURE_2D, wrap);
  const pad = (a) => new Float32Array(27).map((_, i) => a[i] ?? 0);
  return { info, k, hsh: info.type === 'hsh', planes, normals, hasNormals: !!img, scale: pad(info.materials[0].scale), bias: pad(info.materials[0].bias) };
}

/** Matches the drawing buffer to the canvas on screen; true when there is something to draw on. */
export function fitCanvas(canvas, maxRatio = 2) {
  const r = Math.min(maxRatio, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return w > 0 && h > 0;
}
