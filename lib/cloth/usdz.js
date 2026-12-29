// The draped cloth and its supports as a USDZ for AR Quick Look on iPhone and iPad. AR viewers can't evaluate
// an RTI, so the cloth gets a plain material: colour = the RTI lit from straight above, plus the normal map.
// Port of ios/RelightCam/Cloth/USDZExporter.swift.

import { textureMapping, maskLookup } from './scene.js';
import { sheenEnabled } from './settings.js';

const vec = (a, i, n, lift = 0) => `(${Array.from({ length: n }, (_, c) => (a[i + c] + (c === 1 ? lift : 0)).toFixed(5)).join(',')})`;
const list = (a, n, lift) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(vec(a, i, n, lift)); return out.join(','); };

/** Colour and normal map in panel space, so tiling, mirroring and grain need no special coordinates. */
export function bakeTextures({ base, normals, width: W, height: H }, { settings, sampleSize, panel, mask }, bw = 1024) {
  const m = textureMapping(settings, sampleSize), inMask = m.tiling === 'off' ? maskLookup(mask) : null;
  const bh = Math.max(16, Math.round((bw * panel[1]) / panel[0]));
  const color = new Uint8ClampedArray(bw * bh * 4), normal = new Uint8ClampedArray(bw * bh * 4);
  const sample = (px, u, v, c) => {
    const x = Math.min(W - 1, Math.max(0, u * W - 0.5)), y = Math.min(H - 1, Math.max(0, v * H - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const at = (X, Y) => px[(Y * W + X) * 4 + c];
    return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
  };
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const p = m.map(((x + 0.5) / bw - 0.5) * panel[0], (0.5 - (y + 0.5) / bh) * panel[1]), o = (y * bw + x) * 4;
    if (!p.inside || (inMask && !inMask(p.u, p.v))) continue;
    for (let c = 0; c < 3; c++) color[o + c] = sample(base, p.u, p.v, c);
    const n = normals ? [0, 1, 2].map((c) => (sample(normals, p.u, p.v, c) / 255) * 2 - 1) : [0, 0, 1];
    n[0] *= p.fx; n[1] *= p.fy;
    normal[o] = ((m.cos * n[0] - m.sin * n[1]) * 0.5 + 0.5) * 255;
    normal[o + 1] = ((m.sin * n[0] + m.cos * n[1]) * 0.5 + 0.5) * 255;
    normal[o + 2] = (n[2] * 0.5 + 0.5) * 255;
    color[o + 3] = normal[o + 3] = 255;
  }
  return { color, normal, width: bw, height: bh };
}

export function usda({ settings, verts, panel, panelXY, active, indices, props }) {
  let minY = Infinity;
  const remap = new Int32Array(active.length).fill(-1), P = [], N = [], ST = [];
  active.forEach((on, i) => {
    if (!on) return;
    remap[i] = P.length / 3;
    P.push(verts[i * 9], verts[i * 9 + 1], verts[i * 9 + 2]);
    N.push(verts[i * 9 + 3], verts[i * 9 + 4], verts[i * 9 + 5]);
    ST.push(panelXY[i * 2] / panel[0] + 0.5, panelXY[i * 2 + 1] / panel[1] + 0.5);
    minY = Math.min(minY, verts[i * 9 + 1]);
  });
  for (const p of props) for (let i = 1; i < p.positions.length; i += 3) minY = Math.min(minY, p.positions[i]);
  const lift = -minY; // it stands on the floor
  const mesh = (name, idx, pos, nrm, extra = '') => `    def Mesh "${name}" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        uniform bool doubleSided = 1
        uniform token subdivisionScheme = "none"
        int[] faceVertexCounts = [${new Array(idx.length / 3).fill(3).join(',')}]
        int[] faceVertexIndices = [${idx.join(',')}]
        point3f[] points = [${list(pos, 3, lift)}]
        normal3f[] normals = [${list(nrm, 3)}] (
            interpolation = "vertex"
        )
${extra}        rel material:binding = </Root/Materials/${name}>
    }

`;
  const st = `        texCoord2f[] primvars:st = [${list(ST, 2)}] (
            interpolation = "vertex"
        )
`;
  return `#usda 1.0
(
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Root"
{
${mesh('Cloth', Array.from(indices, (i) => remap[i]), P, N, st)}${props.map((p, k) => mesh(`Support${k}`, p.indices, p.positions, p.normals)).join('')}    def Scope "Materials"
    {
        def Material "Cloth"
        {
            token outputs:surface.connect = </Root/Materials/Cloth/PBR.outputs:surface>
            def Shader "PBR"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor.connect = </Root/Materials/Cloth/Base.outputs:rgb>
                float inputs:opacity.connect = </Root/Materials/Cloth/Base.outputs:a>
                float inputs:opacityThreshold = 0.5
                normal3f inputs:normal.connect = </Root/Materials/Cloth/Normal.outputs:rgb>
                float inputs:roughness = ${sheenEnabled(settings) ? 0.45 : 0.85}
                token outputs:surface
            }
            def Shader "ST"
            {
                uniform token info:id = "UsdPrimvarReader_float2"
                string inputs:varname = "st"
                float2 outputs:result
            }
            def Shader "Base"
            {
                uniform token info:id = "UsdUVTexture"
                asset inputs:file = @base.png@
                float2 inputs:st.connect = </Root/Materials/Cloth/ST.outputs:result>
                token inputs:sourceColorSpace = "sRGB"
                float3 outputs:rgb
                float outputs:a
            }
            def Shader "Normal"
            {
                uniform token info:id = "UsdUVTexture"
                asset inputs:file = @normal.png@
                float2 inputs:st.connect = </Root/Materials/Cloth/ST.outputs:result>
                token inputs:sourceColorSpace = "raw"
                float4 inputs:scale = (2, 2, 2, 1)
                float4 inputs:bias = (-1, -1, -1, 0)
                float3 outputs:rgb
            }
        }
${props.map((p, k) => `        def Material "Support${k}"
        {
            token outputs:surface.connect = </Root/Materials/Support${k}/PBR.outputs:surface>
            def Shader "PBR"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = ${vec(p.color, 0, 3)}
                float inputs:roughness = 0.9
                token outputs:surface
            }
        }
`).join('')}    }
}
`;
}
