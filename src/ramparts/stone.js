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

export const K = { RAMPART: 0, ASHLAR: 1, FLAG: 2, MONO: 3, RUBBLE: 4, SLATE: 5, WOOD: 6, IRON: 7, VOID: 8, RENDER: 9, BLOCK: 3, MORTAR: 11 };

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
uniform sampler2D tStoneD, tStoneN; uniform float uNight;
varying vec2 vSUv; varying vec4 vStone; varying vec3 vSWorld; varying vec3 vSNw;
vec3 msmS_col; float msmS_rough; vec3 msmS_nT; float msmS_metal; vec3 msmS_emit;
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
  float kind = floor(st.x + 0.5); float seed = st.y; float yTop = st.z; float yBase = st.w;
  float fw = length(fwidth(uv));
  float pf = 1.0 - smoothstep(0.03, 0.16, fw);   // pattern visibility (fade out when blocks are sub-pixel)
  msmS_metal = 0.0; msmS_nT = vec3(0.0, 0.0, 1.0); msmS_emit = vec3(0.0);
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
    c = mix(c, sLin(vec3(60.0, 70.0, 45.0)), 0.4 * smoothstep(0.6, 0.9, macro.y));   // green algae on old wood
    c *= 1.0 - 0.6 * jn * pf;
    msmS_col = c; msmS_rough = 0.8; msmS_nT = normalize(vec3(0.0, (gr - 0.5) * 0.3 * pf, 1.0)); return; }
  if (kind == 7.0) { // wrought iron, rusty
    vec3 c = mix(sLin(vec3(34.0, 33.0, 32.0)), sLin(vec3(78.0, 52.0, 34.0)), 0.5 * smoothstep(0.5, 0.9, macro.z));
    msmS_col = c; msmS_rough = 0.7; msmS_metal = 0.5; return; }
  if (kind == 8.0) { msmS_col = vec3(0.01); msmS_rough = 1.0;
    if (seed > 0.5) { msmS_rough = 0.15; msmS_emit = vec3(1.0, 0.62, 0.3) * 1.6 * smoothstep(0.25, 0.7, uNight) * (0.6 + 0.4 * sHash(floor(wp.x * 0.7) + floor(wp.y * 0.5) * 7.0)); }
    return; }
  if (kind == 11.0) { // recessed mortar bed behind geometric stones
    float mN = sVN(wp * 6.0);
    vec3 mcol = mix(sLin(vec3(70.0, 66.0, 58.0)), sLin(vec3(104.0, 99.0, 88.0)), mN);
    float mossK = smoothstep(0.5, 0.85, macro.x + 0.3 * (1.0 - smoothstep(yBase, yBase + 3.0, wp.y)));
    mcol = mix(mcol, sLin(vec3(52.0, 62.0, 34.0)), mossK * 0.7);
    msmS_col = mcol * 0.75; msmS_rough = 0.97; return; }
  // ---------------- masonry
  float H = 0.27, hj = 0.85, wMin = 0.24, wMax = 0.72, mw = 0.014, pr = 0.06, depth = 1.4;
  vec3 base = vec3(124.0, 120.0, 112.0);
  if (kind == 1.0) { H = 0.36; hj = 0.55; wMin = 0.35; wMax = 0.85; mw = 0.011; pr = 0.045; depth = 1.1; base = vec3(128.0, 123.0, 114.0); }
  if (kind == 2.0) { H = 0.6; hj = 0.45; wMin = 0.5; wMax = 1.1; mw = 0.008; pr = 0.012; depth = 0.35; base = vec3(126.0, 120.0, 110.0); }
  if (kind == 4.0) { H = 0.24; hj = 0.85; wMin = 0.2; wMax = 0.62; mw = 0.016; pr = 0.06; depth = 1.3; base = vec3(122.0, 115.0, 103.0); }
  if (kind == 9.0) { base = vec3(168.0, 156.0, 136.0); }
  vec2 loc = vec2(0.5), sz = vec2(1.0), cid = vec2(seed); float edge = 1.0; vec2 eg = vec2(0.0);
  if (kind != 3.0 && kind != 9.0) {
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
  // per-stone colour: granite varies grey-blue / beige / rusty
  vec3 c = sLin(base);
  float v1 = sHash(sid * 7.1), v2 = sHash(sid * 3.3 + 1.0);
  // granite palette: cool grey, grey-brown, ochre, a few rusty and dark blue-grey stones
  vec3 tint = v1 < 0.4 ? vec3(0.93, 0.96, 1.02) : v1 < 0.75 ? vec3(1.02, 0.98, 0.92) : vec3(1.09, 1.0, 0.84);
  tint = mix(tint, vec3(1.1, 0.92, 0.78), step(0.92, v2) * 0.8);   // rusty iron-stained stones
  tint *= 0.62 + 0.62 * pow(sHash(sid * 5.7 + 2.0), 0.9);
  tint = mix(tint, vec3(0.62, 0.65, 0.7), step(0.9, sHash(sid * 2.9 + 4.0)) * 0.85);   // dark blue-grey granite stones
  if (kind == 9.0) tint = vec3(1.0);
  c *= mix(vec3(1.0), tint, mix(0.35, 1.0, pf));
  c *= 0.72 + 0.56 * D.r;                                  // grains
  c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), (D.g - 0.5) * 1.6);
  c *= 0.78 + 0.42 * macro.y;                               // broad patchiness
  c *= 0.9 + 0.2 * sVN(wp * vec3(0.9, 0.25, 0.9) + seed);    // vertical-ish soiling bands
  // mortar: lime, lighter, recessed (dark when deep)
  vec3 mc = sLin(vec3(110.0, 105.0, 95.0)) * (0.7 + 0.4 * Dm.r);
  float deep = smoothstep(0.2, 0.6, Dm.g + 0.3 * macro.z);
  mc *= mix(0.6, 0.22, deep);
  // dark shadow line where the rounded arris meets the joint
  c *= mix(1.0, 0.55 + 0.45 * smoothstep(mw * 1.2, mw * 3.5, e), pf);
  // moss in joints: low, shaded, north facing
  float north = clamp(-nW.z * 0.5 + 0.5, 0.0, 1.0);
  float mossAmt = smoothstep(0.55, 0.85, macro.x * 0.7 + north * 0.35 + (1.0 - smoothstep(yBase, yBase + 3.0, wp.y)) * 0.25);
  mc = mix(mc, sLin(vec3(62.0, 74.0, 38.0)), mossAmt * 0.85);
  c = mix(c, mc, mortar);
  // lichens: yellow-orange Xanthoria + grey crusts, more on upper parts and tops
  float up = clamp(nW.y, 0.0, 1.0);
  float lz = smoothstep(0.6, 0.9, macro.x + 0.25 * up + 0.15 * sVN(wp * 3.7));
  float spots = D.a * lz;
  c = mix(c, sLin(vec3(160.0, 146.0, 92.0)), spots * 0.45 * (1.0 - mortar));
  float grey = smoothstep(0.6, 0.85, macro.z + 0.3 * macro.y) * 0.5;
  c = mix(c, sLin(vec3(172.0, 170.0, 160.0)), grey * (1.0 - mortar) * 0.6);
  // rain streaks below the coping (vertical faces)
  if (vertical) {
    float below = clamp((yTop - wp.y) / 6.0, 0.0, 1.0);
    float sx = sVN(vec3(uv.x * 2.3, wp.y * 0.12, seed)) * 0.7 + sVN(vec3(uv.x * 7.0, wp.y * 0.3, seed)) * 0.3;
    float streak = smoothstep(0.5, 0.8, sx) * (1.0 - below * 0.5) * smoothstep(-0.2, 0.3, yTop - wp.y);
    c *= 1.0 - 0.42 * streak;
    // biological soiling / grime rising from the foot
    float grime = (1.0 - smoothstep(0.0, 3.5 + 2.0 * macro.x, wp.y - yBase)) * 0.35;
    c = mix(c, c * vec3(0.62, 0.64, 0.6), grime);
    c = mix(c, c * vec3(0.86, 0.9, 0.95), 0.4 * smoothstep(0.4, 0.7, macro.y));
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
  msmS_rough = mix(0.88, 0.96, mortar) - 0.25 * wet * sea - 0.08 * damp;
  if (kind == 2.0) { msmS_rough -= 0.12 * (1.0 - mortar); c *= 0.95; }
  float far = smoothstep(0.04, 0.2, fw);
  if (kind != 2.0) c = mix(c, max(c, sLin(vec3(176.0, 166.0, 148.0)) * (0.85 + 0.3 * macro.y)), far * 0.55 * (1.0 - wet * sea));
  msmS_col = c;
  // tangent space normal: pillow arrises + micro relief
  vec2 micro = Nm.xy * (kind == 2.0 ? 0.6 : 1.0) * (1.0 - mortar * 0.7);
  msmS_nT = normalize(vec3(-grad + micro * mix(0.5, 1.0, pf), 1.0));
}
`;

let SHARED = null;
export function stoneMaterial(ctx) {
  if (SHARED) return SHARED;
  const { D, N } = bakeDetail(ctx.renderer);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 });
  const uniforms = { tStoneD: { value: D }, tStoneN: { value: N }, uNight: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\nmsmStone(vSUv, vStone, vSWorld, normalize(vSNw));\ndiffuseColor.rgb = msmS_col;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = msmS_rough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = msmS_metal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 q0 = dFdx(-vViewPosition); vec3 q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vSUv); vec2 st1 = dFdy(vSUv);
  vec3 Nn = normal; vec3 q1p = cross(q1, Nn); vec3 q0p = cross(Nn, q0);
  vec3 Tt = q1p * st0.x + q0p * st1.x; vec3 Bb = q1p * st0.y + q0p * st1.y;
  float det = max(dot(Tt, Tt), dot(Bb, Bb)); float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  normal = normalize(Tt * sc * msmS_nT.x + Bb * sc * msmS_nT.y + Nn * msmS_nT.z); }`);
  };
  mat.customProgramCacheKey = () => 'ramparts-stone-v2';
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
