// The cloth on the start screen: a silk damask with a pomegranate pattern, woven thread by thread on the graphics
// chip. Ground and figure are the same blue and differ only in which threads lie on top, so the figure comes and
// goes with the light. That is also what an RTI of such a textile shows.

const WIDE = 132, HIGH = 208; // threads in one repeat of the pattern

/** One repeat, one pixel for each thread: white where the figure is */
function pattern() {
  const c = document.createElement('canvas');
  c.width = WIDE; c.height = HIGH;
  const g = c.getContext('2d', { willReadFrequently: true }), white = '#fff', black = '#000';
  g.fillStyle = black;
  g.fillRect(0, 0, WIDE, HIGH);
  g.lineCap = g.lineJoin = 'round';

  /** a pointed leaf from the origin, straight up */
  const leaf = (long, wide, belly = 0.45) => {
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(wide, -long * belly * 0.6, wide * 0.9, -long * 0.8, 0, -long);
    g.bezierCurveTo(-wide * 0.9, -long * 0.8, -wide, -long * belly * 0.6, 0, 0);
  };
  const put = (x, y, turn, draw) => { g.save(); g.translate(x, y); g.rotate(turn); draw(); g.restore(); };
  const both = (draw) => { for (const s of [1, -1]) { g.save(); g.scale(s, 1); draw(); g.restore(); } };
  const veined = (long, wide) => { g.fillStyle = white; leaf(long, wide); g.fill(); g.strokeStyle = black; g.lineWidth = 1.1; g.beginPath(); g.moveTo(0, -long * 0.16); g.lineTo(0, -long * 0.74); g.stroke(); };

  // the fruit with its crown and leaves, drawn around (0, 0)
  const fruit = () => {
    both(() => {
      for (const [x, y, turn, long, wide] of [[3, 34, 2.05, 34, 8], [3, 30, 1.45, 39, 8.5], [5, 24, 0.95, 37, 8], [8, 12, 0.6, 35, 7]]) put(x, y, turn, () => veined(long, wide));
      g.strokeStyle = white; g.lineWidth = 2.4; // a tendril under the leaves
      g.beginPath(); g.moveTo(1, 46); g.bezierCurveTo(10, 60, 27, 58, 26, 48); g.bezierCurveTo(25, 41, 16, 43, 18, 49); g.stroke();
    });
    g.fillStyle = white; g.fillRect(-1.5, 30, 3, 34);
    for (const [turn, long, wide] of [[1.35, 27, 6], [-1.35, 27, 6], [0.98, 33, 7], [-0.98, 33, 7], [0.62, 38, 7.5], [-0.62, 38, 7.5], [0.29, 42, 7.5], [-0.29, 42, 7.5], [0, 46, 8]]) put(0, -14, turn, () => { g.fillStyle = white; leaf(long, wide, 0.7); g.fill(); g.strokeStyle = black; g.lineWidth = 1.2; g.stroke(); });
    const body = (k) => { g.beginPath(); g.moveTo(0, -30 * k); g.bezierCurveTo(9 * k, -20 * k, 24 * k, -10 * k, 23 * k, 9 * k); g.bezierCurveTo(22 * k, 25 * k, 9 * k, 34 * k, 0, 36 * k); g.bezierCurveTo(-9 * k, 34 * k, -22 * k, 25 * k, -23 * k, 9 * k); g.bezierCurveTo(-24 * k, -10 * k, -9 * k, -20 * k, 0, -30 * k); };
    g.fillStyle = black; body(1.13); g.fill();
    g.fillStyle = white; body(1); g.fill();
    g.fillStyle = black; body(0.84); g.fill();
    g.save(); body(0.76); g.clip(); // seeds
    g.fillStyle = white;
    for (let j = -5; j <= 6; j++) for (let i = -4; i <= 4; i++) { g.beginPath(); g.ellipse((i + (j % 2 ? 0.5 : 0)) * 8.4, j * 6.2 + 3, 2.7, 3.3, 0, 0, 7); g.fill(); }
    g.restore();
  };

  // the bands: pointed ovals that touch, with small leaves along them
  const swing = (t) => 0.25 * (1 - Math.cos(2 * Math.PI * t)) * WIDE;
  const band = (s, x0) => {
    const line = () => { g.beginPath(); for (let i = -4; i <= 104; i++) { const t = i / 100; g.lineTo(x0 + s * swing(t), t * HIGH); } };
    for (let i = 1; i < 26; i++) {
      const t = i / 26, x = x0 + s * swing(t), y = t * HIGH, slope = s * 0.5 * Math.PI * Math.sin(2 * Math.PI * t) * (WIDE / HIGH), along = Math.atan2(slope, -1);
      if (Math.abs(t - 0.5) < 0.05 || t < 0.06 || t > 0.94) continue;
      for (const q of [0.85, -0.85]) put(x, y, Math.PI - along + q, () => { g.fillStyle = white; leaf(10.5, 2.9); g.fill(); });
    }
    line(); g.strokeStyle = black; g.lineWidth = 7.5; g.stroke();
    line(); g.strokeStyle = white; g.lineWidth = 5; g.stroke();
    line(); g.strokeStyle = black; g.lineWidth = 1.5; g.stroke();
  };
  for (const x of [-WIDE / 2, WIDE / 2, WIDE * 1.5]) { band(1, x); band(-1, x); }
  for (const [x, y] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) put(x * WIDE, y * HIGH, 0, fruit);
  // a flower where the ovals touch
  for (const [x, y] of [[0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) put(x * WIDE, y * HIGH, 0, () => {
    g.fillStyle = black; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill();
    for (let i = 0; i < 8; i++) put(0, 0, (i * Math.PI) / 4, () => { g.fillStyle = white; leaf(9.6, 3); g.fill(); });
    g.fillStyle = black; g.beginPath(); g.arc(0, 0, 2.6, 0, 7); g.fill();
    g.fillStyle = white; g.beginPath(); g.arc(0, 0, 1.4, 0, 7); g.fill();
  });
  const px = g.getImageData(0, 0, WIDE, HIGH).data, out = new Uint8Array(WIDE * HIGH);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4] > 127 ? 255 : 0;
  return out;
}

const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }';
const FRAGMENT = `
precision highp float;
uniform sampler2D figure;
uniform float height, scale, thread, radius;
uniform vec2 centre, repeat;
uniform vec4 calm[2];
uniform vec3 light;

float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
// the cloth lies in soft folds that run across the picture
float folds(vec2 p) {
  p /= 560.;
  float bend = .5 * sin(p.x * 1.1 + p.y * .6) + .24 * sin(p.x * 2.3 - p.y * 1.4 + 1.7);
  float a = p.x * .62 + p.y * 1.02 + bend;
  float b = p.x * .95 - p.y * .4 + .4 * sin(p.y * 1.9 + .6);
  float wave = sin(a * 1.7 + .5), ridge = 1.05 - sqrt(wave * wave + .05);
  return 74. * ridge * ridge * (.6 + .4 * sin(b * 1.7 + 1.)) + 16. * sin(a * 6.1 + b * 1.3 + .8) + 9. * sin(b * 4.3 - a * 1.2);
}
// one spot of the cloth: q in threads, slope of the fold it lies in, l to the LED, how strong it is there
vec3 weave(vec2 q, vec2 slope, vec3 l, vec3 hv, float power) {
  vec2 cell = floor(q), f = fract(q) * 2. - 1.;
  // five-end satin: in the ground the warp lies on top, in the figure the weft
  float inside = step(.5, texture2D(figure, (cell + .5) / repeat).r), turn = mod(cell.x * 2. + cell.y, 5.);
  bool warp = (turn > .5) != (inside > .5);
  float across = warp ? f.x : f.y, place = turn - 2. + (warp ? f.y : f.x) * .5, arch = -place * .045, side = across * .6;
  vec3 n = normalize(warp ? vec3(side - slope.x, slope.y + arch, 1.) : vec3(arch - slope.x, slope.y - side, 1.));
  vec3 along = normalize(warp ? vec3(0., 1., arch - slope.y) : vec3(1., 0., slope.x + arch));
  float diffuse = max(dot(n, l), 0.), th = dot(along, hv);
  float gloss = exp(-th * th * 30.) * pow(max(dot(n, hv), 0.), 3.) * smoothstep(-.05, .35, dot(n, l));
  float tone = .9 + .2 * hash(warp ? cell.x : cell.y + 517.), gap = 1. - .42 * pow(abs(across), 3.);
  return (vec3(.022, .105, .400) * (.16 + 1.5 * diffuse * power) + vec3(.34, .56, 1.) * gloss * power * .85) * tone * gap;
}
float outside(vec4 box, vec2 p) { return length(max(max(box.xy - p, p - box.zw), 0.)); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, height - gl_FragCoord.y) / scale;
  float h0 = folds(p);
  vec2 slope = vec2(folds(p + vec2(2., 0.)) - h0, folds(p + vec2(0., 2.)) - h0) * .5;
  vec3 lamp = light * 1.3, to = lamp - vec3((p - centre) * vec2(1., -1.) / radius, 0.);
  float far = dot(to, to), power = 1.69 / far * (1. + .9 * (1. - light.z) * (1. - light.z)); // light falls off with the distance to the LED, as under the real dome
  power = 2.6 * power / (1.6 + power);
  vec3 l = to / sqrt(far), hv = normalize(l + vec3(0., 0., 1.)), c = vec3(0.);
  vec2 q = (p + slope * 24.) / thread, d = vec2(.25 / (scale * thread), 0.);
  c += weave(q + d.xx, slope, l, hv, power) + weave(q - d.xx, slope, l, hv, power);
  c += weave(q + vec2(d.x, -d.x), slope, l, hv, power) + weave(q + vec2(-d.x, d.x), slope, l, hv, power);
  c *= .25;
  // calm and darker where the words are
  float words = 1. - smoothstep(0., radius * .95, min(outside(calm[0], p), outside(calm[1], p))), bright = dot(c, vec3(.2126, .7152, .0722));
  c *= mix(1., .7 * .12 / (.12 + .7 * bright), words) * mix(.55, 1., smoothstep(-40., 160., p.y)); // never too bright for white words
  c = pow(c / (1. + .3 * c), vec3(1. / 2.2)) + (hash(gl_FragCoord.x + gl_FragCoord.y * 1.37) - .5) / 255.;
  gl_FragColor = vec4(c, 1.);
}`;

export class Damask {
  /** Throws where the browser can't draw it */
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('No WebGL');
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader');
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Program');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, 'a');
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // drawn at a size of 2ⁿ, because old WebGL can only repeat those
    const [w, h] = [512, 1024], from = pattern(), px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = from[Math.floor(((y + 0.5) / h) * HIGH) * WIDE + Math.floor(((x + 0.5) / w) * WIDE)];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, px);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    this.canvas = canvas; this.gl = gl;
    this.at = Object.fromEntries(['height', 'scale', 'thread', 'radius', 'centre', 'repeat', 'calm', 'light'].map((k) => [k, gl.getUniformLocation(program, k)]));
  }

  /** Sizes in CSS pixels. centre, radius: the dome; calm: two boxes [left, top, right, bottom] with words, where it stays dark; thread: how wide one is; pixels: the most to draw */
  place({ width, height, centre, radius, calm, thread, pixels }) {
    const { gl, at, canvas } = this, scale = Math.min(devicePixelRatio || 1, Math.sqrt(pixels / (width * height)));
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(at.height, canvas.height); gl.uniform1f(at.scale, scale); gl.uniform1f(at.thread, scale < 1 ? thread : Math.round(thread * scale) / scale);
    gl.uniform1f(at.radius, radius);
    gl.uniform2f(at.centre, ...centre); gl.uniform2f(at.repeat, WIDE, HIGH); gl.uniform4fv(at.calm, calm.flat());
  }

  /** Draws the cloth under light from direction l (x right, y up, z to the viewer) */
  light(l) {
    this.gl.uniform3f(this.at.light, ...l);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  free() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
