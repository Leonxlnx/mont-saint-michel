// Granite material: baked tiling textures (albedo, normal, lichen/stain data) sampled triplanar in world space,
// plus world-space macro variation, lichen (orange Xanthoria, grey-green crust), rain streaks, tide-line wetness
// and seaweed at the foot. MeshStandardMaterial + onBeforeCompile (atmosphere / SSAO are patched in by the engine).
import * as THREE from 'three';
import { bakeTexture } from '../core/texbake.js';

const GRANITE_GLSL = /* glsl */ `
// periodic 2D noise on a torus so the bake tiles seamlessly
float tn(vec2 uv, float f, float seed) {
  vec2 a = uv * 6.2831853;
  return msm_snoise(vec3(cos(a.x) * f * 0.159 + seed, sin(a.x) * f * 0.159, cos(a.y) * f * 0.159) + vec3(0.0, 0.0, sin(a.y) * f * 0.159 * 1.7 + seed * 2.0));
}
float tfbm(vec2 uv, float f, int oct, float seed) { float s = 0.0, a = 0.5; for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * tn(uv, f, seed + float(i) * 7.3); f *= 2.0; a *= 0.5; } return s; }
// periodic cellular noise (grain crystals)
vec3 tworley(vec2 uv, float n) {
  vec2 p = uv * n; vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 c = mod(i + g, n); vec2 o = msm_hash22(c); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = msm_hash12(c + 3.1); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float graniteH(vec2 uv) {
  // texture covers 2 m: crystals 2..8 mm, pits, fine fractures
  vec3 w = tworley(uv, 220.0);
  float crystal = smoothstep(0.0, 0.25, w.y - w.x) * 0.25 + w.z * 0.15;
  float bumps = tfbm(uv, 6.0, 5, 1.0) * 0.6 + tfbm(uv, 40.0, 3, 5.0) * 0.25;
  float frac1 = 1.0 - smoothstep(0.0, 0.012, abs(tfbm(uv, 3.0, 4, 9.0)));
  float frac2 = 1.0 - smoothstep(0.0, 0.008, abs(tfbm(uv + 0.3, 5.0, 4, 19.0)));
  return bumps + crystal * 0.35 - frac1 * 0.35 - frac2 * 0.2;
}
`;

export function makeRockTextures(renderer) {
  const height = bakeTexture(renderer, { key: 'rock-height', size: 2048, type: 'half', glsl: GRANITE_GLSL + 'vec4 bake(vec2 uv) { return vec4(graniteH(uv), 0.0, 0.0, 1.0); }' });
  const albedo = bakeTexture(renderer, {
    key: 'rock-albedo', size: 2048, colorSpace: 'srgb', uniforms: { tH: { value: height } },
    glsl: GRANITE_GLSL + /* glsl */ `
vec4 bake(vec2 uv) {
  vec3 w = tworley(uv, 220.0);
  vec3 w2 = tworley(uv + 0.37, 140.0);
  // leucogranite: grey-beige matrix, pinkish feldspar, glassy quartz, black biotite flecks
  vec3 base = vec3(0.55, 0.52, 0.47);
  vec3 feld = vec3(0.66, 0.57, 0.50);
  vec3 quartz = vec3(0.62, 0.62, 0.60);
  vec3 bio = vec3(0.12, 0.11, 0.10);
  vec3 c = base;
  c = mix(c, feld, step(0.62, w.z) * 0.8);
  c = mix(c, quartz, step(0.82, w2.z) * 0.7);
  c = mix(c, bio, step(0.9, msm_hash12(floor(uv * 520.0))) * 0.85);
  // weathered mottling and iron staining
  float m = tfbm(uv, 4.0, 5, 3.0);
  c *= 0.86 + 0.28 * m;
  float iron = smoothstep(0.15, 0.55, tfbm(uv, 2.0, 4, 11.0));
  c = mix(c, c * vec3(1.12, 0.92, 0.72), iron * 0.5);
  float h = texture(tH, uv).r;
  c *= 0.82 + 0.3 * clamp(h + 0.5, 0.0, 1.0);
  // dark fracture lines
  float fr = 1.0 - smoothstep(0.0, 0.01, abs(tfbm(uv, 3.0, 4, 9.0)));
  c *= 1.0 - fr * 0.5;
  return vec4(clamp(c, 0.0, 1.0), 1.0);
}` });
  const normal = bakeTexture(renderer, {
    key: 'rock-normal', size: 2048, uniforms: { tH: { value: height } },
    glsl: /* glsl */ `
vec4 bake(vec2 uv) {
  float e = 1.0 / 2048.0;
  float hx = texture(tH, uv + vec2(e, 0.0)).r - texture(tH, uv - vec2(e, 0.0)).r;
  float hy = texture(tH, uv + vec2(0.0, e)).r - texture(tH, uv - vec2(0.0, e)).r;
  vec3 n = normalize(vec3(-hx * 18.0, -hy * 18.0, 1.0));
  return vec4(n * 0.5 + 0.5, 1.0);
}` });
  // data: r = orange lichen, g = grey-green crust lichen, b = dark stains / black lichen, a = macro mottling
  const data = bakeTexture(renderer, {
    key: 'rock-data', size: 1024,
    glsl: GRANITE_GLSL + /* glsl */ `
vec4 bake(vec2 uv) {
  // lichen rosettes: cellular blobs with lobed edges (texture covers 6 m)
  vec3 w = tworley(uv, 26.0);
  float lob = tfbm(uv, 60.0, 3, 2.0) * 0.18;
  float ros = (1.0 - smoothstep(0.18, 0.42, w.x + lob)) * step(0.82, w.z);
  float field = smoothstep(-0.1, 0.4, tfbm(uv, 3.0, 4, 4.0));
  float orange = clamp(ros * (0.5 + 0.6 * field) + smoothstep(0.42, 0.62, tfbm(uv, 7.0, 5, 8.0)) * 0.7 * field, 0.0, 1.0);
  vec3 w2 = tworley(uv + 0.5, 40.0);
  float crust = (1.0 - smoothstep(0.25, 0.5, w2.x + tfbm(uv, 50.0, 3, 6.0) * 0.2)) * step(0.35, w2.z);
  crust = max(crust, smoothstep(0.1, 0.5, tfbm(uv, 5.0, 5, 13.0)));
  float stain = smoothstep(0.2, 0.6, tfbm(uv, 7.0, 5, 17.0));
  float macro = 0.5 + 0.5 * tfbm(uv, 2.0, 5, 23.0);
  return vec4(orange, crust, stain, macro);
}` });
  return { albedo, normal, data };
}

// opts: { instanced, tideY }
export function makeRockMaterial(ctx, tex, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, vertexColors: !!opts.vertexColors });
  mat.userData.bakedAO = !!opts.bakedAO;
  const uniforms = {
    tRkAlb: { value: tex.albedo }, tRkNrm: { value: tex.normal }, tRkDat: { value: tex.data },
    uRkTide: { value: opts.tideY ?? 7.2 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRkW; varying vec3 vRkN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  vec4 rkp = vec4(transformed, 1.0);
  vec3 rkn = objectNormal;
#ifdef USE_INSTANCING
  rkp = instanceMatrix * rkp; rkn = mat3(instanceMatrix) * rkn;
#endif
  rkp = modelMatrix * rkp; vRkW = rkp.xyz; vRkN = normalize(mat3(modelMatrix) * rkn);
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRkW; varying vec3 vRkN;
uniform sampler2D tRkAlb, tRkNrm, tRkDat; uniform float uRkTide;
vec3 rkW3; float rkWet; float rkWeed; float rkRough;
vec4 rkTri(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
vec3 rkTriN(vec3 p, vec3 n, vec3 w) {
  // whiteout blend of tangent-space normals per projection plane
  vec3 tx = texture2D(tRkNrm, p.zy).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(tRkNrm, p.xz).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(tRkNrm, p.xy).xyz * 2.0 - 1.0;
  vec3 nx = vec3(tx.xy + n.zy, abs(tx.z) * n.x); vec3 ny = vec3(ty.xy + n.xz, abs(ty.z) * n.y); vec3 nz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(nx.zyx * w.x + ny.xzy * w.y + nz.xyz * w.z);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 n = normalize(vRkN);
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  rkW3 = w;
  vec3 p = vRkW;
  vec3 alb = rkTri(tRkAlb, p * 0.5, w).rgb;
  alb = alb * alb * (0.3 + 0.7 * alb); // baked sRGB -> linear (render-target textures are not decoded)
  vec4 dat = rkTri(tRkDat, p * (1.0 / 6.0), w);
  vec4 big = rkTri(tRkDat, p * (1.0 / 53.0) + 0.31, w);
  // macro colour: weathered warm grey-beige to cooler grey patches
  float mac = big.a;
  alb *= mix(vec3(0.84, 0.86, 0.9), vec3(1.10, 1.03, 0.94), mac);
  alb *= 0.85 + 0.3 * dat.a;
  float up = n.y;
  // weathering: steep and overhanging faces darker / browner (iron, soot of algae), sky-facing tops paler
  vec4 mid = rkTri(tRkDat, p * (1.0 / 17.0) + 0.53, w);
  float steep = 1.0 - smoothstep(0.15, 0.75, up);
  alb *= mix(1.0, mix(0.55, 0.85, mid.a), steep);
  alb *= mix(vec3(1.0), vec3(1.05, 0.95, 0.82), steep * smoothstep(0.4, 0.7, mid.b));
  alb *= mix(0.45, 0.9, big.a * 0.6 + mid.a * 0.4);
  // soil, moss and grass caught on ledges and tops (patchy)
  float green = smoothstep(0.25, 0.65, up) * smoothstep(0.32, 0.5, mid.g + 0.3 * big.g) * smoothstep(uRkTide + 1.0, uRkTide + 3.0, p.y);
  alb = mix(alb, mix(vec3(0.05, 0.085, 0.02), vec3(0.11, 0.15, 0.035), dat.a), green);
  // large-scale hue: cool grey granite vs warm ochre-brown weathered rinds
  alb *= mix(vec3(0.92, 0.95, 1.0), vec3(1.12, 0.98, 0.8), smoothstep(0.35, 0.65, big.b));
  // rain streaks: vertically stretched stain under ledges on steep faces
  vec4 st = rkTri(tRkDat, vec3(p.x, p.y * 0.08, p.z) * (1.0 / 4.0) + 0.17, w);
  float streak = smoothstep(0.45, 0.8, st.b) * (1.0 - abs(up)) * 0.55;
  alb *= 1.0 - streak * vec3(0.55, 0.52, 0.48);
  // tide zone: wet dark band, seaweed below
  float tideN = (big.b - 0.5) * 1.6 + (dat.a - 0.5) * 0.8;
  rkWet = 1.0 - smoothstep(uRkTide - 0.6, uRkTide + 0.9, p.y + tideN);
  rkWeed = (1.0 - smoothstep(uRkTide - 2.2, uRkTide - 1.0, p.y + tideN * 1.3)) * smoothstep(0.25, 0.6, dat.g + 0.25 * up);
  // lichens above the splash zone, preferring sky-facing surfaces
  float dry = smoothstep(uRkTide + 0.8, uRkTide + 3.0, p.y);
  float org = smoothstep(0.5, 0.75, dat.r + 0.22 * up - 0.1 * (1.0 - mac)) * dry * smoothstep(0.42, 0.68, big.r);
  float crs = smoothstep(0.45, 0.7, dat.g + 0.15 * up) * dry;
  float blk = smoothstep(0.55, 0.8, dat.b) * dry * 0.6;
  alb = mix(alb, vec3(0.21, 0.24, 0.18), crs * 0.55);
  alb = mix(alb, vec3(0.55, 0.55, 0.48), crs * smoothstep(0.75, 0.9, dat.g) * 0.4);
  alb = mix(alb, vec3(0.50, 0.17, 0.025), org * 0.75);
  alb = mix(alb, vec3(0.025, 0.025, 0.02), blk);
  // splash zone: black Verrucaria band just above the wet line
  float verr = (1.0 - smoothstep(uRkTide + 0.3, uRkTide + 1.8, p.y + tideN)) * (1.0 - rkWet);
  alb = mix(alb, vec3(0.018, 0.018, 0.016), verr * 0.6);
  alb *= mix(1.0, 0.42, rkWet);
  alb = mix(alb, vec3(0.02, 0.018, 0.005), rkWeed * 0.9);
  rkRough = mix(0.9 - org * 0.05, 0.32, rkWet * (1.0 - rkWeed * 0.4));
  diffuseColor.rgb *= alb;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rkRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 nW = rkTriN(vRkW * 0.5, normalize(vRkN), rkW3);
  nW = normalize(mix(nW, normalize(vRkN), rkWeed * 0.5));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`);
  };
  mat.customProgramCacheKey = () => 'msm-rock-v1' + (opts.instanced ? 'i' : '');
  return mat;
}
