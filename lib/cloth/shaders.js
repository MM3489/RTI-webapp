// The 3D cloth shaders, ported from ClothShaders.swift of the iPhone app. The RTI is evaluated per fragment
// with the light in that fragment's own surface frame (tangent = panel x, bitangent = panel y, normal),
// rotated into the textile's frame (grain) and mirrored for mirrored tiles.

const SHADOW = `
uniform highp sampler2DShadow shadow;
float shadowAt(vec4 lpos, float bias) {
  vec3 lp = lpos.xyz / lpos.w * 0.5 + 0.5;
  if (lp.x < 0.0 || lp.y < 0.0 || lp.x > 1.0 || lp.y > 1.0) return 1.0;
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    sum += texture(shadow, vec3(lp.xy + vec2(x, y) * (1.5 / 2048.0), lp.z - bias));
  return sum / 9.0;
}`;

export const CLOTH_VS = `#version 300 es
in vec3 pos, nrm, tan_; in vec2 pan;
uniform mat4 viewProj, lightViewProj;
out vec3 world, n, t; out vec2 panel; out vec4 lpos;
void main() {
  gl_Position = viewProj * vec4(pos, 1);
  world = pos; n = nrm; t = tan_; panel = pan; lpos = lightViewProj * vec4(pos, 1);
}`;

export const DEPTH_VS = `#version 300 es
in vec3 pos; uniform mat4 lightViewProj;
void main() { gl_Position = lightViewProj * vec4(pos, 1); }`;
export const DEPTH_FS = `#version 300 es
precision mediump float;
void main() {}`;

export const CLOTH_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
in vec3 world, n, t; in vec2 panel; in vec4 lpos;
out vec4 color;
uniform sampler2DArray planes, vplanes;
uniform sampler2D normals, mask;
uniform vec3 camPos, lightDir;
uniform vec2 grain;                 // cos, sin
uniform int tiling, mode;           // 0 off, 1 repeat, 2 mirror · 0 rti, 1 specular, 2 shaded, 3 normals
uniform vec2 sampleSize, tileSize;  // metres
uniform vec4 rrect;                 // u0, v0, du, dv
uniform float gain, ambient, bias;
uniform bool sheen, useMask, hasVerso, grainline, hsh, vhsh;
uniform int k, vk;
uniform vec3 scl[9], bia[9], vscl[9], vbia[9];
${SHADOW}
const float PI = 3.14159265358979;

void basisWeights(vec2 l, bool h, out float w[9]) {
  if (!h) {
    w[0] = 1.0; w[1] = l.x; w[2] = l.y; w[3] = l.x * l.x; w[4] = l.x * l.y; w[5] = l.y * l.y;
    w[6] = 0.0; w[7] = 0.0; w[8] = 0.0;
    return;
  }
  float lz = sqrt(max(0.0, 1.0 - dot(l, l)));
  float phi = dot(l, l) > 0.0 ? atan(l.y, l.x) : 0.0;
  if (phi < 0.0) phi += 2.0 * PI;
  float theta = min(acos(min(1.0, lz)), PI / 2.0 - 0.01);
  float cosP = cos(phi), sinP = sin(phi), cosT = cos(theta), cosT2 = cosT * cosT;
  float s = sqrt(max(0.0, cosT - cosT2));
  w[0] = 1.0 / sqrt(2.0 * PI);
  w[1] = sqrt(6.0 / PI) * cosP * s;
  w[2] = sqrt(3.0 / (2.0 * PI)) * (-1.0 + 2.0 * cosT);
  w[3] = sqrt(6.0 / PI) * s * sinP;
  w[4] = sqrt(30.0 / PI) * cos(2.0 * phi) * (-cosT + cosT2);
  w[5] = sqrt(30.0 / PI) * cosP * (-1.0 + 2.0 * cosT) * s;
  w[6] = sqrt(5.0 / (2.0 * PI)) * (1.0 - 6.0 * cosT + 6.0 * cosT2);
  w[7] = sqrt(30.0 / PI) * (-1.0 + 2.0 * cosT) * s * sinP;
  w[8] = sqrt(30.0 / PI) * (-cosT + cosT2) * sin(2.0 * phi);
}

// Grazing lights are clamped to about 6° elevation: RTI fits are not reliable below what was captured.
vec2 clamped(vec3 L) { float r = length(L.xy); return L.z < 0.1 ? (r > 0.0 ? L.xy / r * 0.995 : vec2(0)) : L.xy; }

vec3 evalFront(vec2 uv, vec2 gx, vec2 gy, vec3 L) {
  float w[9]; basisWeights(clamped(L), hsh, w);
  vec3 c = vec3(0);
  for (int j = 0; j < k; j++) c += w[j] * (textureGrad(planes, vec3(uv, float(j)), gx, gy).rgb - bia[j]) * scl[j];
  return max(c, vec3(0));
}
vec3 evalVerso(vec2 uv, vec2 gx, vec2 gy, vec3 L) {
  float w[9]; basisWeights(clamped(L), vhsh, w);
  vec3 c = vec3(0);
  for (int j = 0; j < vk; j++) c += w[j] * (textureGrad(vplanes, vec3(uv, float(j)), gx, gy).rgb - vbia[j]) * vscl[j];
  return max(c, vec3(0));
}

vec2 rot(vec2 v) { return vec2(grain.x * v.x + grain.y * v.y, -grain.y * v.x + grain.x * v.y); }     // by −angle
vec2 rotBack(vec2 v) { return vec2(grain.x * v.x - grain.y * v.y, grain.y * v.x + grain.x * v.y); }  // by +angle

void main() {
  vec2 q = rot(panel);                                     // textile frame (metres)
  vec2 uv, uvc, flip = vec2(1);
  bool cut = false;
  if (tiling == 0) {
    uv = uvc = vec2(q.x / sampleSize.x + 0.5, 0.5 - q.y / sampleSize.y);
    cut = uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || (useMask && texture(mask, uv).r < 0.5);
  } else {
    vec2 tt = vec2(q.x / tileSize.x, -q.y / tileSize.y) + 0.5;
    vec2 cell = floor(tt), f = tt - cell;
    if (tiling == 2) {
      if (mod(abs(cell.x), 2.0) > 0.5) { f.x = 1.0 - f.x; flip.x = -1.0; }
      if (mod(abs(cell.y), 2.0) > 0.5) { f.y = 1.0 - f.y; flip.y = -1.0; }
    }
    uv = rrect.xy + f * rrect.zw;
    uvc = rrect.xy + tt * rrect.zw;
  }
  vec2 gx = dFdx(uvc), gy = dFdy(uvc);
  if (cut) discard;

  vec3 N = normalize(n), T = normalize(t - N * dot(N, t)), B = cross(N, T);
  bool back = !gl_FrontFacing;
  if (back) { N = -N; T = -T; }                            // the reverse is a mirror image
  vec3 L = normalize(lightDir), V = normalize(camPos - world);
  vec3 Ll = vec3(dot(L, T), dot(L, B), dot(L, N)), Vl = vec3(dot(V, T), dot(V, B), dot(V, N));
  Ll.xy = rot(Ll.xy) * flip;
  Vl.xy = rot(Vl.xy) * flip;
  float sh = shadowAt(lpos, bias), facing = smoothstep(0.0, 0.12, Ll.z);

  // detail normal from the photometric-stereo map, back into world space
  vec3 nd = textureGrad(normals, back ? vec2(1.0 - uv.x, uv.y) : uv, gx, gy).rgb * 2.0 - 1.0;
  if (back && !hasVerso) nd = vec3(0, 0, 1);
  nd.xy = rotBack(nd.xy * flip);
  vec3 Nw = normalize(T * nd.x + B * nd.y + N * nd.z);
  if (mode == 3) { color = vec4(Nw * 0.5 + 0.5, 1); return; }
  if (mode == 2) { color = vec4(vec3(0.05 + 0.9 * max(dot(Nw, L), 0.0) * sh), 1); return; }

  vec3 Le = Ll;
  if (sheen) {
    // keep highlights where the half vector says they should be (capture view = +z)
    vec3 H = normalize(Ll + Vl);
    Le = 2.0 * H.z * H - vec3(0, 0, 1);
  }
  vec3 rgb;
  if (back && !hasVerso) rgb = vec3(0.58, 0.53, 0.46) * (ambient + (1.0 - ambient) * max(dot(N, L), 0.0) * sh);
  else if (back) {
    vec2 vuv = vec2(1.0 - uv.x, uv.y);
    rgb = evalVerso(vuv, gx, gy, Le) * facing * sh + evalVerso(vuv, gx, gy, vec3(0, 0, 1)) * ambient;
  } else rgb = evalFront(uv, gx, gy, Le) * facing * sh + evalFront(uv, gx, gy, vec3(0, 0, 1)) * ambient;
  if (mode == 1) rgb = rgb * 0.8 + vec3(pow(max(dot(Nw, normalize(L + V)), 0.0), 40.0) * 0.5 * sh);
  rgb *= gain;
  if (grainline && abs(q.x) < 0.0025) rgb = mix(rgb, vec3(0.9, 0.1, 0.1), 0.85);
  color = vec4(clamp(rgb, 0.0, 1.0), 1);
}`;

export const PROP_VS = `#version 300 es
in vec3 pos, nrm; uniform mat4 viewProj, lightViewProj;
out vec3 world, n; out vec4 lpos;
void main() { gl_Position = viewProj * vec4(pos, 1); world = pos; n = nrm; lpos = lightViewProj * vec4(pos, 1); }`;

/** catcher: in AR the floor is real, so only the shadows on it are drawn */
export const PROP_FS = `#version 300 es
precision highp float;
in vec3 world, n; in vec4 lpos; out vec4 color;
uniform vec3 camPos, lightDir, albedo; uniform float bias; uniform bool catcher;
${SHADOW}
void main() {
  float sh = shadowAt(lpos, bias * 2.0);
  if (catcher) { color = vec4(0, 0, 0, (1.0 - sh) * 0.5); return; }
  vec3 N = normalize(n);
  if (dot(N, camPos - world) < 0.0) N = -N;
  color = vec4(albedo * (0.22 + 0.78 * max(dot(N, normalize(lightDir)), 0.0) * sh), 1);
}`;

export const PIN_VS = `#version 300 es
in vec3 pos; uniform mat4 viewProj; uniform float size;
void main() { gl_Position = viewProj * vec4(pos, 1); gl_PointSize = size; }`;
export const PIN_FS = `#version 300 es
precision mediump float; out vec4 color;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  color = d < 0.3 ? vec4(0.85, 0.12, 0.16, 1) : vec4(0.97, 0.97, 0.95, 1);
}`;
