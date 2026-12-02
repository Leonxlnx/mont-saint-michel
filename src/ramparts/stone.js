// Ramparts materials: one procedural masonry material (MeshStandardMaterial + onBeforeCompile) that draws
// individual blocks, mortar, chipped arrises, lichen, moss, rain streaks, salt and tide lines from per-vertex data,
// plus two small baked tiling textures (granite micro detail + its normal map).
//
// Geometry contract (every mesh using the stone material):
//   uv      (metres) u = along the face, v = height (vertical faces) or (x, z) for horizontal faces
//   aStone  vec4: x = kind, y = seed (0..1000), z = local top height of the wall (rain streaks), w = foot height
// Kinds: 0 rampart coursed granite, 1 dressed ashlar (towers, gate), 2 flagstones, 3 monolithic dressed stone
//        (corbels, coping, voussoirs), 4 rubble (terrace / garden walls), 5 slate, 6 weathered oak, 7 wrought iron,
//        8 dark void (slit / hole interiors), 9 lime render (Logis walls)
import * as THREE from 'three';
import { bakeTexture } from '../core/texbake.js';

export const K = { RAMPART: 0, ASHLAR: 1, FLAG: 2, MONO: 3, RUBBLE: 4, SLATE: 5, WOOD: 6, IRON: 7, VOID: 8, RENDER: 9, BLOCK: 12, MORTAR: 11 };

const PERIODIC = /* glsl */ `
float pvn(vec2 p, vec2 per) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  float a = msm_hash12(mod(i, per)), b = msm_hash12(mod(i + vec2(1.0, 0.0), per));
  float c = msm_hash12(mod(i + vec2(0.0, 1.0), per)), d = msm_hash12(mod(i + vec2(1.0, 1.0), per));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y); }
float pfbm(vec2 uv, float f0, int oct) { float s = 0.0, a = 0.5, f = f0, n = 0.0;
  for (int i = 0; i < 10; i++) { if (i >= oct) break; s += a * pvn(uv * f + float(i) * 0.37, vec2(f)); n += a; f *= 2.0; a *= 0.5; } return s / n; }
vec2 pcell(vec2 p, vec2 per) { vec2 i = floor(p), f = fract(p); float d1 = 8.0; float id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 c = mod(i + g, per);
    vec2 o = msm_hash22(c); vec2 r = g + o - f; float d = dot(r, r); if (d < d1) { d1 = d; id = msm_hash12(c + 7.0); } }
  return vec2(sqrt(d1), id); }
// stone surface height (1 m tile): broad undulation + tool marks + grains
float sh(vec2 uv) {
  float h = 0.55 * pfbm(uv, 6.0, 5) + 0.25 * pfbm(uv, 48.0, 4);
  vec2 c = pcell(uv * 220.0, vec2(220.0));
  h -= 0.10 * smoothstep(0.35, 0.0, c.x) * step(0.82, c.y);   // pits where grains fell out
  h += 0.04 * (pvn(uv * 512.0, vec2(512.0)) - 0.5);
  return h;
}
`;

function bakeDetail(renderer) {
  const D = bakeTexture(renderer, {
    key: 'ramparts-stoneD', size: 1024, colorSpace: 'linear',
    glsl: PERIODIC + /* glsl */ `
vec4 bake(vec2 uv) {
  vec2 g1 = pcell(uv * 300.0, vec2(300.0));     // crystal grains ~3 mm
  vec2 g2 = pcell(uv * 120.0, vec2(120.0));     // feldspar ~8 mm
  float lum = 0.5 + 0.22 * (pfbm(uv, 16.0, 5) - 0.5);
  lum -= 0.28 * step(0.86, g1.y) * smoothstep(0.45, 0.1, g1.x);   // black mica / biotite
  lum += 0.16 * step(g1.y, 0.18) * smoothstep(0.5, 0.2, g1.x);    // white quartz
  float warm = 0.5 + 0.35 * step(0.7, g2.y) * smoothstep(0.6, 0.2, g2.x) + 0.15 * (pfbm(uv, 8.0, 3) - 0.5);
  float h = sh(uv);
  // crustose lichen dots (scattered rosettes)
  vec2 l = pcell(uv * 18.0, vec2(18.0));
  float lich = smoothstep(0.34, 0.14, l.x + 0.25 * (pfbm(uv, 64.0, 3) - 0.5)) * step(0.78, l.y);
  return vec4(clamp(lum, 0.0, 1.0), clamp(warm, 0.0, 1.0), clamp(h, 0.0, 1.0), lich);
}`,
  });
  const N = bakeTexture(renderer, {
    key: 'ramparts-stoneN', size: 1024, colorSpace: 'linear',
    glsl: PERIODIC + /* glsl */ `
vec4 bake(vec2 uv) {
  float e = 1.0 / 1024.0;
  float hx = sh(uv + vec2(e, 0.0)) - sh(uv - vec2(e, 0.0));
  float hy = sh(uv + vec2(0.0, e)) - sh(uv - vec2(0.0, e));
  // height range ~6 mm over the tile, texel 1 mm
  vec3 n = normalize(vec3(-hx * 3.0, -hy * 3.0, 2.0 * e * 1024.0 * 0.004));
  return vec4(n * 0.5 + 0.5, 1.0);
}`,
  });
  return { D, N };
}

const VERT_PARS = /* glsl */ `
attribute vec4 aStone;
varying vec2 vSUv; varying vec4 vStone; varying vec3 vSWorld; varying vec3 vSNw;
`;
const VERT_MAIN = /* glsl */ `
{ vec4 wp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
#endif
  wp = modelMatrix * wp; vSWorld = wp.xyz; vSNw = normalize(mat3(modelMatrix) * objectNormal); vSUv = uv; vStone = aStone; }
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D tStoneD, tStoneN; uniform float uNight; uniform vec3 uPC, uPH; uniform vec2 uPU;
varying vec2 vSUv; varying vec4 vStone; varying vec3 vSWorld; varying vec3 vSNw;
vec3 msmS_col; float msmS_rough; vec3 msmS_nT; float msmS_metal; vec3 msmS_emit; float msmS_specOcc;
float sHash(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float sHash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sVN(vec3 p) { vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = sHash2(i.xy + i.z * 17.17), b = sHash2(i.xy + vec2(1.0, 0.0) + i.z * 17.17), c = sHash2(i.xy + vec2(0.0, 1.0) + i.z * 17.17), d = sHash2(i.xy + vec2(1.0, 1.0) + i.z * 17.17);
  float a2 = sHash2(i.xy + (i.z + 1.0) * 17.17), b2 = sHash2(i.xy + vec2(1.0, 0.0) + (i.z + 1.0) * 17.17), c2 = sHash2(i.xy + vec2(0.0, 1.0) + (i.z + 1.0) * 17.17), d2 = sHash2(i.xy + vec2(1.0, 1.0) + (i.z + 1.0) * 17.17);
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(a2, b2, f.x), mix(c2, d2, f.x), f.y), f.z); }
vec3 sLin(vec3 c) { return pow(c / 255.0, vec3(2.2)); }
// coursed masonry: rows of jittered height H, stones of jittered width in [wMin, wMax] per row
void sCoursed(vec2 uv, float H, float hj, float wMin, float wMax, float seed, out vec2 loc, out vec2 sz, out vec2 cid) {
  float k = floor(uv.y / H);
  float y0 = (k + (sHash(k + seed * 13.1) - 0.5) * hj) * H;
  if (uv.y < y0) { k -= 1.0; y0 = (k + (sHash(k + seed * 13.1) - 0.5) * hj) * H; }
  float y1 = (k + 1.0 + (sHash(k + 1.0 + seed * 13.1) - 0.5) * hj) * H;
  if (uv.y >= y1) { k += 1.0; y0 = y1; y1 = (k + 1.0 + (sHash(k + 1.0 + seed * 13.1) - 0.5) * hj) * H; }
  float W = mix(wMin, wMax, sHash(k * 1.7 + seed * 5.3 + 0.37));
  float x = uv.x + sHash(k * 3.1 + seed + 0.71) * W * 7.0;
  float j = floor(x / W);
  float x0 = (j + (sHash2(vec2(j, k + seed)) - 0.5) * 0.7) * W;
  if (x < x0) { j -= 1.0; x0 = (j + (sHash2(vec2(j, k + seed)) - 0.5) * 0.7) * W; }
  float x1 = (j + 1.0 + (sHash2(vec2(j + 1.0, k + seed)) - 0.5) * 0.7) * W;
  if (x >= x1) { j += 1.0; x0 = x1; x1 = (j + 1.0 + (sHash2(vec2(j + 1.0, k + seed)) - 0.5) * 0.7) * W; }
  loc = vec2(x - x0, uv.y - y0); sz = vec2(x1 - x0, y1 - y0); cid = vec2(j, k);
}
void msmStone(vec2 uv, vec4 st, vec3 wp, vec3 nW) {
  float kind = floor(st.x + 0.5); float seed = st.y;
  float dimK = 1.0; vec3 carve = vec3(1.0); bool pinkR = false;
  if (kind == 14.0) { kind = 2.0; dimK = 0.22; } if (kind == 15.0) { kind = 12.0; dimK = 0.5; } bool lining = false; if (kind == 24.0) { kind = 0.0; dimK = 0.55; lining = true;
    vec3 dl = wp - uPC; float lu = dot(dl.xz, uPU), lv = dot(dl.xz, vec2(uPU.y, -uPU.x)); uv = vec2(lv, wp.y - abs(lu)); }   // courses follow the vault arc
  if (kind == 16.0) { kind = 3.0; carve = vec3(0.58, 0.53, 0.46); } if (kind == 17.0) { kind = 3.0; carve = vec3(0.86, 0.83, 0.78); }
  if (kind == 18.0) { kind = 12.0; pinkR = true; }
  bool gateR = false; if (kind == 21.0) { kind = 12.0; gateR = true; }
  bool archG = false; if (kind == 23.0) { kind = 3.0; archG = true; }
  bool cob = false; if (kind == 22.0) { kind = 12.0; cob = true; } if (kind == 19.0) { kind = 4.0; pinkR = true; } float yTop = st.z; float yBase = st.w;
  float fw = length(fwidth(uv));
  float pf = 1.0 - smoothstep(0.03, 0.16, fw);   // pattern visibility (fade out when blocks are sub-pixel)
  msmS_metal = 0.0; msmS_nT = vec3(0.0, 0.0, 1.0); msmS_emit = vec3(0.0); msmS_specOcc = 1.0;
  // sky reflections are occluded inside the Porte du Roi passage (the env map knows nothing about the vault)
  { vec3 d = wp - uPC; float lu = dot(d.xz, uPU), lv = dot(d.xz, vec2(uPU.y, -uPU.x));
    if (abs(lu) < uPH.x + 0.2 && abs(d.y) < uPH.y && abs(lv) < uPH.z) { float din = min(lv + uPH.z, uPH.z - lv); msmS_specOcc = mix(1.0, 0.06, smoothstep(0.0, 1.2, din)); } }
  bool vertical = abs(nW.y) < 0.7;
  vec3 macro = vec3(sVN(wp * 0.11), sVN(wp * 0.45 + 3.1), sVN(wp * 1.7 + 7.7));
  // ---------------- special kinds
  if (kind == 5.0) { // slate: rows overlap, each row slightly tilted, small individual slates
    vec2 loc, sz, cid; sCoursed(uv * vec2(1.0, -1.0), 0.115, 0.08, 0.17, 0.3, seed, loc, sz, cid);
    float sid = sHash2(cid + seed);
    float ex = min(loc.x, sz.x - loc.x);
    float gap = 1.0 - smoothstep(0.002, 0.007, ex);
    float tilt = (loc.y / sz.y - 0.5);
    vec3 c = sLin(vec3(62.0, 66.0, 74.0)) * (0.75 + 0.5 * sid) * (0.85 + 0.3 * macro.y);
    c = mix(c, sLin(vec3(88.0, 84.0, 70.0)), 0.35 * smoothstep(0.55, 0.85, macro.x));  // lichen / moss on old slates
    c *= 1.0 - 0.7 * gap * pf;
    c *= mix(1.0, 0.7 + 0.3 * smoothstep(0.0, 0.03, loc.y), pf);   // shadow under the overlapping row
    msmS_col = c; msmS_rough = 0.55 + 0.3 * sid;
    msmS_nT = normalize(vec3(0.0, (0.25 + 0.2 * (sid - 0.5)) * pf, 1.0));
    return; }
  if (kind == 6.0) { // weathered oak
    float plank = floor(uv.y / 0.24 + seed); float pid = sHash(plank + seed);
    float gr = sVN(vec3(uv.x * 2.0, uv.y * 60.0 + pid * 9.0, seed)) * 0.6 + sVN(vec3(uv.x * 9.0, uv.y * 200.0, seed)) * 0.4;
    float jn = 1.0 - smoothstep(0.004, 0.012, min(fract(uv.y / 0.24 + seed) * 0.24, (1.0 - fract(uv.y / 0.24 + seed)) * 0.24));
    vec3 c = mix(sLin(vec3(70.0, 58.0, 44.0)), sLin(vec3(112.0, 100.0, 84.0)), gr * 0.7 + pid * 0.3);
    bool deck = seed > 60.0 && seed < 200.0;
    if (deck) c = mix(sLin(vec3(44.0, 41.0, 37.0)), sLin(vec3(84.0, 79.0, 71.0)), gr * 0.6 + pid * 0.4);   // wet weathered oak of the bridge deck
    if (seed > 225.0 && seed < 300.0) c = mix(sLin(vec3(40.0, 37.0, 33.0)), sLin(vec3(94.0, 88.0, 79.0)), gr * 0.65 + pid * 0.35);   // dark weathered rail timber (F04)
    c = mix(c, sLin(vec3(60.0, 70.0, 45.0)), 0.4 * smoothstep(0.6, 0.9, macro.y));   // green algae on old wood
    c *= 1.0 - 0.6 * jn * pf;
    msmS_col = c; msmS_rough = deck ? 0.38 + 0.3 * gr : 0.8; msmS_nT = normalize(vec3(0.0, (gr - 0.5) * 0.3 * pf, 1.0)); return; }
  if (kind == 25.0) { // water film between wet cobbles: near-black mirror, patchy
    float m = sVN(vec3(wp.x * 1.7, 0.0, wp.z * 1.7) + 4.0) * 0.6 + sVN(wp * 6.0) * 0.4;
    msmS_col = sLin(vec3(44.0, 40.0, 35.0)); msmS_rough = mix(0.12, 0.3, smoothstep(0.35, 0.7, m)); return; }
  if (kind == 7.0) { // wrought iron, rusty
    vec3 c = mix(sLin(vec3(13.0, 12.5, 12.0)), sLin(vec3(50.0, 36.0, 26.0)), 0.25 * smoothstep(0.55, 0.9, macro.z));
    if (seed > 3.5 && seed < 4.5) { float rs = smoothstep(0.4, 0.8, sVN(wp * 7.0 + 3.0) * 0.7 + sVN(wp * 23.0) * 0.3);
      msmS_col = mix(sLin(vec3(22.0, 20.0, 19.0)), sLin(vec3(62.0, 42.0, 30.0)), rs * 0.4); msmS_rough = mix(0.55, 0.85, rs); msmS_metal = mix(0.3, 0.05, rs); return; }   // rusty wrought iron (portcullis)
    if (seed > 2.5 && seed < 3.5) { msmS_col = mix(sLin(vec3(46.0, 46.0, 48.0)), sLin(vec3(60.0, 44.0, 34.0)), 0.3 * smoothstep(0.5, 0.9, macro.z)); msmS_rough = 0.42; msmS_metal = 0.7; return; }   // damp blackened iron, reflects the blue sky
    msmS_col = c; msmS_rough = 0.75; msmS_metal = 0.15; return; }
  if (kind == 20.0) { msmS_col = vec3(0.6, 0.45, 0.25); msmS_rough = 0.2; msmS_emit = vec3(1.0, 0.72, 0.38) * 9.0 * smoothstep(0.2, 0.6, uNight); return; }
  if (kind == 13.0) { // bunting fabric: white pennants, some with red / violet prints
    float ph = fract(seed * 0.618); vec3 fc = sLin(vec3(232.0, 230.0, 224.0));
    vec2 q = fract(uv * vec2(2.4, 2.0)) - 0.5; float blobm = smoothstep(0.32, 0.22, length(q));
    if (ph > 0.5) fc = mix(fc, ph > 0.75 ? sLin(vec3(196.0, 32.0, 40.0)) : sLin(vec3(110.0, 70.0, 150.0)), blobm);
    msmS_col = fc * 0.9; msmS_rough = 0.85; return; }
  if (kind == 8.0) { msmS_col = vec3(0.01); msmS_rough = 1.0;
    if (seed > 1.5) { // leaded diamond-pane window, warm uneven interior light behind old glass
      vec2 q = vec2(uv.x / 0.13 + uv.y / 0.19, uv.x / 0.13 - uv.y / 0.19);
      vec2 f = abs(fract(q) - 0.5); float lead = smoothstep(0.41, 0.45, max(f.x, f.y));
      vec2 pid = floor(q); float ph = sHash2(pid + 3.0);
      float gn = sVN(vec3(wp.x * 5.0, wp.y * 0.7, wp.z * 5.0) + vec3(2.0)); float glow = (0.08 + 2.2 * gn * gn * gn) * (0.7 + 0.5 * ph) * (0.35 + 0.65 * smoothstep(12.9, 11.4, wp.y));
      msmS_col = mix(vec3(0.03, 0.022, 0.012), vec3(0.008), lead); msmS_rough = mix(0.45, 0.7, lead);
      msmS_emit = vec3(1.0, 0.3, 0.03) * 0.16 * glow * (1.0 - lead) * smoothstep(0.25, 0.7, uNight); return; }
    if (seed > 0.5) { msmS_rough = 0.6; msmS_emit = vec3(1.0, 0.55, 0.2) * (seed < 0.56 ? 0.13 : seed < 0.65 ? 0.4 : seed < 0.75 ? 1.0 : 2.6) * smoothstep(0.25, 0.7, uNight) * (0.45 + 0.55 * sVN(wp * 2.3)) * (0.6 + 0.4 * sHash(floor(wp.x * 0.7) + floor(wp.y * 0.5) * 7.0)); }
    return; }
  if (kind == 11.0) { // recessed mortar bed behind geometric stones
    float mN = sVN(wp * 6.0);
    vec3 mcol = mix(sLin(vec3(74.0, 71.0, 64.0)), sLin(vec3(112.0, 106.0, 94.0)), mN);
    float mossK = smoothstep(0.5, 0.85, macro.x + 0.3 * (1.0 - smoothstep(yBase, yBase + 3.0, wp.y)));
    mcol = mix(mcol, sLin(vec3(58.0, 64.0, 40.0)), mossK * 0.3);
    msmS_col = mcol * 0.55; msmS_rough = 0.97; return; }
  // ---------------- masonry
  float H = 0.27, hj = 0.85, wMin = 0.24, wMax = 0.72, mw = 0.014, pr = 0.06, depth = 1.4;
  vec3 base = vec3(138.0, 125.0, 104.0);
  if (kind == 1.0) { H = 0.42; hj = 0.4; wMin = 0.45; wMax = 1.05; mw = 0.008; pr = 0.045; depth = 1.1; base = vec3(136.0, 126.0, 110.0); }
  if (kind == 2.0) { H = 0.6; hj = 0.45; wMin = 0.5; wMax = 1.1; mw = 0.008; pr = 0.012; depth = 0.35; base = vec3(126.0, 120.0, 110.0); }
  if (st.x > 13.5 && st.x < 14.5) { H = 0.13; hj = 0.3; wMin = 0.11; wMax = 0.21; mw = 0.013; pr = 0.04; depth = 1.7; base = vec3(118.0, 114.0, 108.0); }   // granite setts in the passage
  if (kind == 4.0) { H = 0.24; hj = 0.85; wMin = 0.2; wMax = 0.62; mw = 0.016; pr = 0.06; depth = 1.3; base = vec3(122.0, 115.0, 103.0); }
  if (kind == 9.0) { base = vec3(168.0, 156.0, 136.0); }
  if (lining) { H = 0.17; hj = 0.7; wMin = 0.16; wMax = 0.38; mw = 0.016; pr = 0.07; depth = 1.9; }
  vec2 loc = vec2(0.5), sz = vec2(1.0), cid = vec2(seed); float edge = 1.0; vec2 eg = vec2(0.0);
  if (kind == 12.0) kind = 0.0;
  if (kind != 3.0 && kind != 9.0 && !((st.x > 11.5 && st.x < 12.5) || (st.x > 14.5 && !lining))) {
    // hand-laid courses are never straight: wavy bed joints
    vec2 cuv = uv;
    if (kind != 2.0) cuv.y += 0.055 * (sVN(vec3(uv.x * 0.45, seed * 0.1, 1.0)) - 0.5) + 0.02 * (sVN(vec3(uv.x * 2.1, 3.0, seed)) - 0.5);
    sCoursed(cuv, H, hj, wMin, wMax, seed, loc, sz, cid);
    // some stones are split into two smaller ones (vertically or horizontally)
    float sp = sHash2(cid + seed * 1.7);
    if (sp > 0.8 && kind != 2.0) { float hh = sz.y * 0.5; if (loc.y > hh) { loc.y -= hh; cid.y += 0.5; } sz.y = hh; }
    else if (sp < 0.12) { float hw = sz.x * 0.5; if (loc.x > hw) { loc.x -= hw; cid.x += 0.5; } sz.x = hw; }
    // irregular arrises: each stone's edges wander a little
    float j1 = (sHash2(cid + 3.1) - 0.5) * 0.025, j2 = (sHash2(cid + 7.7) - 0.5) * 0.025;
    float dl = loc.x + j1, dr = sz.x - loc.x - j2, db = loc.y + j2 * 0.6, dt = sz.y - loc.y + j1 * 0.6;
    edge = min(min(dl, dr), min(db, dt));
    eg = edge == dl ? vec2(1.0, 0.0) : edge == dr ? vec2(-1.0, 0.0) : edge == db ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
  }
  float sid = sHash2(cid * 1.31 + seed * 0.71);
  vec2 tuv = uv * 0.93 + vec2(sid * 17.3, sHash(sid * 91.0) * 29.1);
  vec4 D = texture2D(tStoneD, tuv);
  vec4 Dm = texture2D(tStoneD, uv * 0.21 + vec2(0.37, 0.61));
  vec3 Nm = texture2D(tStoneN, tuv).xyz * 2.0 - 1.0;
  float chip = (Dm.b - 0.5) * 0.05 + (D.b - 0.5) * 0.03;
  float e = edge + chip * (kind == 4.0 ? 1.6 : 1.0);
  float mortar = (1.0 - smoothstep(mw * 0.5, mw * 1.4, e)) * pf;
  float t = clamp(e / pr, 0.0, 1.0);
  vec2 grad = eg * (1.0 - t) * (1.0 - t) * 2.2 * depth * (1.0 - mortar) * pf;
  // ---- per-stone colour: Mont-Saint-Michel granite is cool grey to grey-green with warm brown stones mixed in
  bool dressed = kind == 1.0 || kind == 3.0;
  float v1 = sHash(sid * 7.1), v2 = sHash(sid * 3.3 + 1.0), v3 = sHash(sid * 5.7 + 2.0);
  vec3 pc = v1 < 0.3 ? vec3(130.0, 126.0, 118.0) : v1 < 0.5 ? vec3(122.0, 123.0, 112.0) : v1 < 0.8 ? vec3(148.0, 131.0, 106.0)
          : v1 < 0.92 ? vec3(156.0, 149.0, 136.0) : vec3(102.0, 99.0, 93.0);
  if (dressed) pc = mix(pc, vec3(162.0, 153.0, 138.0), 0.5);
  if (kind == 1.0) pc = mix(pc, vec3(150.0, 144.0, 132.0), 0.35);
  if (kind == 2.0) pc = mix(pc, vec3(118.0, 115.0, 108.0), 0.5);
  if (kind == 4.0) pc = mix(pc, vec3(140.0, 118.0, 96.0), 0.25 * step(0.5, v2));
  if (pinkR) { // Tour du Roi rubble: pinkish / rust / grey / buff stones of very different tones
    float r = sHash(sid * 13.7);
    pc = r < 0.26 ? vec3(152.0, 130.0, 116.0) : r < 0.4 ? vec3(136.0, 110.0, 96.0) : r < 0.68 ? vec3(130.0, 126.0, 118.0) : r < 0.88 ? vec3(154.0, 142.0, 122.0) : vec3(100.0, 94.0, 88.0); }
  if (kind == 9.0) pc = base;
  vec3 c = sLin(pc) * (0.88 + 0.36 * v3);
  c = mix(sLin(vec3(136.0, 129.0, 116.0)), c, mix(0.3, 1.0, pf));
  // granite grain: salt-and-pepper speckle at two scales, pitted faces
  vec2 tuv2 = uv * 3.37 + vec2(sid * 5.1, sid * 11.3);
  vec4 D2 = texture2D(tStoneD, tuv2);
  vec3 Nm2 = texture2D(tStoneN, tuv2).xyz * 2.0 - 1.0;
  c *= 0.68 + 0.64 * D.r;
  c *= 0.84 + 0.32 * D2.r;
  c *= mix(vec3(1.0), vec3(1.05, 1.0, 0.93), (D.g - 0.5) * 1.2);
  c *= 0.85 + 0.3 * macro.y;                                // broad patchiness
  // mid-frequency mottling and dark patina within each stone (pitted, weathered faces)
  float mot = sVN(wp * 11.0 + vec3(sid * 31.0)) * 0.6 + sVN(wp * 29.0) * 0.4;
  c *= mix(1.0, 0.8 + 0.4 * mot, pf);
  c = mix(c, c * vec3(0.62, 0.62, 0.6), smoothstep(0.62, 0.8, sVN(wp * 3.1 + vec3(7.0, 1.0, sid))) * 0.45 * pf);
  // ---- mortar: lime, lighter than the stone, slightly recessed
  vec3 mc = sLin(vec3(158.0, 152.0, 138.0)) * (0.82 + 0.3 * Dm.r);
  float deep = smoothstep(0.55, 0.8, Dm.g + 0.3 * macro.z);
  mc *= mix(1.0, 0.45, deep);
  c *= mix(1.0, 0.78 + 0.22 * smoothstep(mw * 1.2, mw * 3.0, e), pf);  // shadow line at the arris
  float north = clamp(-nW.z * 0.5 + 0.5, 0.0, 1.0);
  float lowZ = 1.0 - smoothstep(0.0, 1.8 + 1.2 * macro.x, wp.y - yBase);
  float mossAmt = smoothstep(0.5, 0.85, macro.x * 0.6 + north * 0.3 + lowZ * 0.45);
  mc = mix(mc, sLin(vec3(66.0, 80.0, 44.0)), mossAmt * 0.8);
  c = mix(c, mc, mortar);
  float up = clamp(nW.y, 0.0, 1.0);
  // ---- lichens (world space): large orange-yellow blotches + white-grey crustose patches + small rosettes
  float bN = sVN(wp * 1.7 + vec3(3.1)) * 0.55 + sVN(wp * 5.3) * 0.3 + sVN(wp * 17.0) * 0.15;
  float blot = smoothstep(0.66, 0.73, bN + 0.1 * up) * smoothstep(0.35, 0.65, macro.x + 0.1);
  vec3 lichO = mix(sLin(vec3(186.0, 146.0, 70.0)), sLin(vec3(176.0, 160.0, 96.0)), sVN(wp * 9.0));
  c = mix(c, lichO * (0.8 + 0.35 * D.r), blot * 0.6 * (1.0 - mortar * 0.6));
  float wN = sVN(wp * 4.3 + vec3(13.0)) * 0.5 + sVN(wp * 13.0 + vec3(5.0)) * 0.3 + sVN(wp * 37.0) * 0.2;
  float white = smoothstep(gateR ? 0.5 : 0.66, gateR ? 0.6 : 0.72, wN) * smoothstep(0.25, 0.55, macro.z + 0.1) * (1.0 - lowZ * 0.7) * (cob ? 0.0 : 1.0);
  c = mix(c, sLin(vec3(196.0, 194.0, 186.0)) * (0.8 + 0.2 * D2.r), white * (gateR ? 0.7 : 0.5));
  if (gateR || archG || pinkR) {
    vec3 cPrev = c;
    // weathered granite blocks of the gate front (F04 / w014): low stone-to-stone variance, grain + patina inside each
    // stone, black speckle, dense sharp-edged white crustose lichen and a few ochre patches
    float v4 = sHash(sid * 9.1 + 3.0);
    vec3 g0 = mix(sLin(vec3(118.0, 108.0, 92.0)), sLin(vec3(142.0, 128.0, 104.0)), v4);
    g0 = mix(g0, sLin(vec3(120.0, 118.0, 110.0)), step(0.72, v1) * 0.6);
    vec3 gc = g0 * (0.52 + 0.95 * v3);
    gc = mix(gc, sLin(vec3(156.0, 148.0, 130.0)) * (0.85 + 0.3 * v3), step(0.78, v2) * 0.55);   // pale weathered faces
    gc *= 0.66 + 0.68 * D.r; gc *= 0.58 + 0.84 * D2.r;
    gc *= mix(0.68, 1.1, sVN(wp * 4.0 + vec3(sid * 13.0)));
    float blk = smoothstep(0.6, 0.7, sVN(wp * 31.0 + vec3(2.0)) * 0.6 + sVN(wp * 83.0) * 0.4);
    gc = mix(gc, gc * 0.42, blk * 0.55);
    gc *= 1.0 - 0.45 * smoothstep(0.42, 0.28, D2.b) - 0.3 * smoothstep(0.4, 0.25, D.b);   // pitted weathered granite
    float wl = sVN(wp * 7.0 + vec3(13.0)) * 0.38 + sVN(wp * 21.0 + vec3(5.0)) * 0.3 + sVN(wp * 60.0) * 0.2 + sVN(wp * 170.0) * 0.12;
    float reg = sVN(wp * 0.9 + vec3(4.0, sid * 0.01, 1.0));
    float wm = smoothstep(0.61, 0.622, wl + 0.24 * (reg - 0.5) + 0.04 * up - (archG ? 0.16 : 0.0));
    wm *= smoothstep(0.18, 0.4, sVN(wp * 140.0 + vec3(1.0)));
    wm *= mix(0.6, 1.0, smoothstep(0.2, 0.6, uNight));
    wm *= mix(0.25, 1.0, smoothstep(yBase + 0.6, yBase + 2.4, wp.y));   // damp lower courses: little lichen, darker, mossy
    gc *= mix(0.72, 1.0, smoothstep(yBase + 0.2, yBase + 1.8, wp.y));   // daylight stills (G02/G03, w014): lichen reads softer
    gc *= 0.9 * vec3(1.09, 1.0, 0.86);   // warm brown-grey granite (target)
    // vertical water stains / dark patina zones and olive moss patches (target: uneven, darker areas between lichen)
    float stn = smoothstep(0.5, 0.75, sVN(vec3(wp.x * 1.3, wp.y * 0.3, wp.z * 1.3) + vec3(7.0)));
    gc *= mix(1.0, 0.55, stn);
    float mos = smoothstep(0.62, 0.78, sVN(wp * 2.6 + vec3(3.0)) * 0.7 + sVN(wp * 9.0) * 0.3);
    gc = mix(gc, sLin(vec3(72.0, 66.0, 44.0)) * (0.7 + 0.5 * D.r), mos * 0.35);
    gc = mix(gc, sLin(vec3(226.0, 214.0, 200.0)) * (0.85 + 0.2 * D2.r), wm * 0.95);
    float ol = smoothstep(0.66, 0.69, sVN(wp * 11.0 + vec3(31.0)) * 0.6 + sVN(wp * 37.0) * 0.4) * smoothstep(0.45, 0.7, macro.x);
    gc = mix(gc, sLin(vec3(146.0, 128.0, 72.0)) * (0.8 + 0.3 * D.r), ol * 0.55);
    if (archG) gc = mix(gc, vec3(dot(gc, vec3(0.3, 0.55, 0.15))) * vec3(1.1, 1.0, 0.84), 0.4) * 1.75;
    c = pinkR ? mix(cPrev, gc, 0.75) : gc; white = wm; }
  if (cob) { c = sLin(vec3(92.0, 82.0, 68.0)) * (0.65 + 0.7 * v3) * (0.85 + 0.3 * D.r); }
  c = mix(c, sLin(vec3(170.0, 150.0, 90.0)), D.a * smoothstep(0.55, 0.9, macro.x) * 0.4 * (1.0 - mortar));
  // ---- black rain / soot streaks below ledges (vertical faces): columns start under random ledges and fade downward
  if (vertical) {
    float col = floor(uv.x * 2.2 + seed);
    float src = mix(yBase + 1.0, yTop, sHash(col * 1.7 + 0.3));
    src = sHash(col * 3.1) < 0.45 ? yTop : src;
    float dy = src - wp.y;
    float sx = sVN(vec3(uv.x * 6.5, wp.y * 0.09, seed)) * 0.65 + sVN(vec3(uv.x * 19.0, wp.y * 0.25, seed)) * 0.35;
    float streak = smoothstep(0.42, 0.7, sx) * smoothstep(-0.05, 0.25, dy) * exp(-max(dy, 0.0) / (2.0 + 4.0 * sHash(col * 7.7)));
    c = mix(c, c * vec3(0.3, 0.3, 0.31), clamp(streak, 0.0, 1.0) * ((gateR || archG) ? 0.3 : 0.85) * (1.0 - blot * 0.5));
    // grime gradient toward the ground and green algae on the damp lower courses
    c *= mix(0.6, 1.0, smoothstep(0.0, 2.6 + macro.x, wp.y - yBase));
    float alg = lowZ * smoothstep(0.35, 0.7, macro.y + north * 0.3 + 0.1);
    c = mix(c, sLin(vec3(80.0, 94.0, 60.0)) * (0.7 + 0.4 * D.r), alg * 0.45);
  }
  // splash zone: black lichen band, salt bloom, tide line, wet algae at the foot (outer walls near the sand)
  float tideY = 7.2 + 0.6 * (sVN(vec3(wp.x * 0.05, 0.0, wp.z * 0.05)) - 0.5) + 0.15 * sVN(wp * 0.9);
  float hb = wp.y - tideY;
  float sea = 1.0 - smoothstep(11.0, 13.0, yBase + 2.0);  // only walls whose foot is near the bay level
  float blackBand = smoothstep(-0.3, 0.2, hb) * (1.0 - smoothstep(0.4, 2.2 + macro.x, hb));
  c = mix(c, c * vec3(0.45, 0.44, 0.43), blackBand * 0.55 * sea);
  float salt = smoothstep(0.6, 2.0, hb) * (1.0 - smoothstep(2.5, 4.5, hb)) * smoothstep(0.5, 0.8, macro.z);
  c = mix(c, sLin(vec3(190.0, 186.0, 176.0)), salt * 0.25 * sea);
  float wet = 1.0 - smoothstep(-0.25, 0.05, hb);
  vec3 algae = mix(sLin(vec3(70.0, 66.0, 50.0)), sLin(vec3(58.0, 70.0, 44.0)), macro.y);
  c = mix(c, algae, wet * sea * 0.8);
  // wet / damp foot of every wall
  float damp = 1.0 - smoothstep(0.0, 0.8 + macro.x, wp.y - yBase);
  c *= 1.0 - 0.25 * damp;
  // horizontal surfaces: dirt in joints, worn paths are smoother
  msmS_rough = mix(dressed ? 0.74 + 0.1 * v2 : 0.8 + 0.16 * v2, 0.96, mortar) - 0.25 * wet * sea - 0.08 * damp + 0.08 * blot;
  if (kind == 2.0) { msmS_rough -= 0.12 * (1.0 - mortar); c *= 0.95; }
  // damp dark lower courses with a wet sheen; moss cushions on up-facing ledges and low stones
  float dampL = 1.0 - smoothstep(0.0, 0.9 + 0.6 * macro.x, wp.y - yBase);
  c *= 1.0 - 0.3 * dampL; msmS_rough -= 0.28 * dampL;
  float mossUp = smoothstep(0.45, 0.8, nW.y) * smoothstep(0.45, 0.75, sVN(wp * 6.0) * 0.7 + macro.x * 0.3 + lowZ * 0.3);
  c = mix(c, sLin(vec3(70.0, 86.0, 44.0)) * (0.7 + 0.5 * D.r), mossUp * 0.35);
  if (dimK < 0.45) { msmS_rough = 0.75; c *= 0.6; }   // bed between the passage cobbles (no sky-blue puddle glints)
  float far = smoothstep(0.04, 0.2, fw);
  if (kind != 2.0) c = mix(c, max(c, sLin(vec3(176.0, 166.0, 148.0)) * (0.85 + 0.3 * macro.y)), far * 0.55 * (1.0 - wet * sea));
  if ((st.x > 14.5 && st.x < 15.5) || lining) c *= lining ? 0.72 + 0.5 * sHash(sid * 4.7 + 0.3) : 0.55 + 0.8 * sHash(sid * 4.7 + 0.3);   // passage rubble: strong stone-to-stone contrast (target)
  // carved / dressed work: darker, grimy in the hollows, lichen
  c *= carve;
  if (carve.x < 0.8) c = mix(c, c * 0.55, smoothstep(0.45, 0.75, sVN(wp * 9.0 + 3.0)) * 0.6);
  // ambient occlusion inside the Porte du Roi passage (deep vault): darker toward the middle
  { vec3 d = wp - uPC; float lu = dot(d.xz, uPU), lv = dot(d.xz, vec2(uPU.y, -uPU.x));
    if (abs(lu) < uPH.x && abs(d.y) < uPH.y && abs(lv) < uPH.z) {
      float depthIn = min(lv + uPH.z, uPH.z - lv);
      float ao = mix(1.0, 0.3, smoothstep(0.1, 2.6, depthIn)) * mix(0.75, 1.0, smoothstep(-uPH.y, -uPH.y + 1.5, d.y) * 0.0 + 1.0);
      dimK *= ao; } }
  if (cob) { msmS_rough = 0.17 + 0.18 * v2 + 0.06 * smoothstep(0.004, 0.03, fw); c *= 0.3; }
  msmS_col = c * dimK;
  // tangent space normal: pillow arrises + micro relief
  vec2 micro = (Nm.xy + Nm2.xy * 0.9) * (kind == 2.0 ? 0.6 : archG ? 1.4 : dressed ? 0.55 : 1.5) * (1.0 - mortar * 0.7) * (cob ? 0.15 : gateR ? 1.6 : 1.0);
  msmS_nT = normalize(vec3(-grad + micro * mix(0.5, 1.0, pf), 1.0));
}
`;

let SHARED = null;
export function stoneMaterial(ctx) {
  if (SHARED) return SHARED;
  const { D, N } = bakeDetail(ctx.renderer);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 });
  const uniforms = { tStoneD: { value: D }, tStoneN: { value: N }, uNight: { value: 0 }, uPC: { value: new THREE.Vector3(1e5, 0, 0) }, uPH: { value: new THREE.Vector3(0, 0, 0) }, uPU: { value: new THREE.Vector2(1, 0) } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\nmsmStone(vSUv, vStone, vSWorld, normalize(vSNw));\ndiffuseColor.rgb = msmS_col;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + String.fromCharCode(10) + 'totalEmissiveRadiance += msmS_emit;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = msmS_rough;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
radiance *= msmS_specOcc;
#endif
`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = msmS_metal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 q0 = dFdx(-vViewPosition); vec3 q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vSUv); vec2 st1 = dFdy(vSUv);
  vec3 Nn = normal; vec3 q1p = cross(q1, Nn); vec3 q0p = cross(Nn, q0);
  vec3 Tt = q1p * st0.x + q0p * st1.x; vec3 Bb = q1p * st0.y + q0p * st1.y;
  float det = max(dot(Tt, Tt), dot(Bb, Bb)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  normal = normalize(Tt * sc * msmS_nT.x + Bb * sc * msmS_nT.y + Nn * msmS_nT.z); }`);
  };
  mat.customProgramCacheKey = () => 'ramparts-stone-v4';
  const setN = (tod) => { uniforms.uNight.value = tod?.night ?? 0; };
  setN(ctx.tod); ctx.onTod(setN);
  mat.userData.uniforms = uniforms;
  SHARED = mat;
  return mat;
}

// glass for the Logis windows (dark, reflective), lit at night
export function glassMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.08, metalness: 0.0, emissive: 0xffb060, emissiveIntensity: 0 });
  const set = (tod) => { m.emissiveIntensity = THREE.MathUtils.smoothstep(tod.night ?? 0, 0.25, 0.7) * 2.2; };
  set(ctx.tod); ctx.onTod(set);
  return m;
}
