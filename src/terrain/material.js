// Terrain material: one MeshStandardMaterial patched with a procedural surface model driven by world position,
// the height grids (h + blurred h as textures) and the island classification texture:
//   tidal silt (dry pale matte / damp / wet glossy mirror, ripple marks, pools in depressions),
//   salt marsh (herbus: olive / green / straw mosaic, sharp eroded edges), island (grass, soil, gravel, granite on
//   steep slopes), far land (field patchwork, hedgerows, woods, hamlets). Wet surfaces sample the planar mirror.
import * as THREE from 'three';
import { NOISE_GLSL } from '../core/glsl.js';
import { bakeTexture } from '../core/texbake.js';
import { MIRROR_GLSL } from '../water/mirror.js';

// periodic gradient noise for tiling bakes
const PNOISE = /* glsl */ `
vec2 pgrad(vec2 i, float P) { i = mod(i, P); float a = 6.2831853 * msm_hash12(i + 0.37); return vec2(cos(a), sin(a)); }
float pnoise(vec2 p, float P) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(pgrad(i, P), f), b = dot(pgrad(i + vec2(1, 0), P), f - vec2(1, 0));
  float c = dot(pgrad(i + vec2(0, 1), P), f - vec2(0, 1)), d = dot(pgrad(i + vec2(1, 1), P), f - vec2(1, 1));
  return 1.4 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float pfbm(vec2 p, float P, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * pnoise(p, P); p *= 2.0; P *= 2.0; a *= 0.5; } return s; }
`;

export function bakeTerrainTextures(renderer) {
  // ripple marks: 2 m tile. height = asymmetric sinuous crests (wavelength ~9 cm), bifurcating, + interference.
  const RIP = /* glsl */ `
${PNOISE}
float ripH(vec2 uv) {
  // uv in tile units [0,1); 2 m tile -> 22 crests per tile
  vec2 p = uv;
  float w1 = pfbm(p * 4.0, 4.0, 4) * 0.9 + pfbm(p * 9.0 + 3.1, 9.0, 3) * 0.25;
  float ph = p.x * 22.0 + w1 * 2.2 + 0.35 * sin(6.2831853 * p.y * 3.0 + w1 * 3.0);
  float f = fract(ph);
  float prof = f < 0.68 ? smoothstep(0.0, 0.68, f) : 1.0 - smoothstep(0.68, 1.0, f); // gentle stoss, steep lee
  prof = pow(prof, 1.3);
  // ladder-back interference ripples in troughs
  float ph2 = p.y * 34.0 + pfbm(p * 6.0 + 7.7, 6.0, 3) * 1.6;
  float lad = 0.5 + 0.5 * cos(6.2831853 * ph2);
  float trough = 1.0 - smoothstep(0.0, 0.35, prof);
  float amp = 0.75 + 0.25 * pfbm(p * 3.0 + 1.7, 3.0, 3);
  return prof * amp + lad * trough * 0.18 + pfbm(p * 40.0, 40.0, 2) * 0.05;
}
vec4 bake(vec2 uv) {
  float e = 1.0 / 1024.0;
  float h = ripH(uv);
  float hx = ripH(uv + vec2(e, 0.0)) - ripH(uv - vec2(e, 0.0));
  float hy = ripH(uv + vec2(0.0, e)) - ripH(uv - vec2(0.0, e));
  // slope in height-units per tile-unit; ripple height ~1.2 cm, tile 2 m -> scale
  vec2 g = vec2(hx, hy) / (2.0 * e) * (0.012 / 2.0);
  return vec4(clamp(g * 4.0 * 0.5 + 0.5, 0.0, 1.0), clamp(h, 0.0, 1.0), 1.0);
}`;
  const rip = bakeTexture(renderer, { size: 2048, glsl: RIP, key: 'msm-terrain-ripples' });
  // generic detail: R = fine grain noise, G = grass blade strokes, B = granite crystals / lichen, A = pebble cells
  const DET = /* glsl */ `
${PNOISE}
vec4 bake(vec2 uv) {
  float grain = pfbm(uv * 64.0, 64.0, 4) * 0.5 + 0.5;
  // grass strokes: elongated noise (blades seen from above / oblique)
  float bl = pnoise(vec2(uv.x * 220.0, uv.y * 30.0), 30.0) * 0.6 + pnoise(vec2(uv.x * 400.0 + 3.0, uv.y * 60.0), 60.0) * 0.4;
  bl = 0.5 + 0.5 * bl;
  float gran = pfbm(uv * 96.0, 96.0, 3) * 0.5 + 0.5;
  float lich = smoothstep(0.1, 0.35, pfbm(uv * 12.0 + 5.0, 12.0, 4));
  vec2 p = uv * 48.0; vec2 ip = floor(p); vec2 fp = fract(p); float dmin = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec2 o = msm_hash22(mod(ip + g, 48.0)); dmin = min(dmin, length(g + o - fp)); }
  return vec4(grain, bl, gran * 0.7 + lich * 0.3, smoothstep(0.0, 0.6, dmin));
}`;
  const det = bakeTexture(renderer, { size: 1024, glsl: DET, key: 'msm-terrain-detail' });
  return { rip, det };
}

export const GROUND_GLSL = /* glsl */ `
uniform sampler2D uHIsl, uHSouth, uHBay; uniform vec4 uRIsl, uRSouth, uRBay; uniform vec3 uGIsl, uGSouth, uGBay; // rect (x0,z0,x1,z1), grid (px, w, h)
vec2 msmGroundG(sampler2D t, vec4 r, vec3 g, vec2 xz) { vec2 uv = ((xz - r.xy) / g.x + 0.5) / g.yz; return texture(t, uv).rg; }
vec2 msmGround(vec2 xz) {
  if (xz.x > uRIsl.x && xz.y > uRIsl.y && xz.x < uRIsl.z && xz.y < uRIsl.w) return msmGroundG(uHIsl, uRIsl, uGIsl, xz);
  if (xz.x > uRSouth.x && xz.y > uRSouth.y && xz.x < uRSouth.z && xz.y < uRSouth.w) return msmGroundG(uHSouth, uRSouth, uGSouth, xz);
  return msmGroundG(uHBay, uRBay, uGBay, xz);
}
float msmGroundPx(vec2 xz) {
  if (xz.x > uRIsl.x && xz.y > uRIsl.y && xz.x < uRIsl.z && xz.y < uRIsl.w) return uGIsl.x;
  if (xz.x > uRSouth.x && xz.y > uRSouth.y && xz.x < uRSouth.z && xz.y < uRSouth.w) return uGSouth.x;
  return uGBay.x;
}
`;

export function groundUniforms(hf, tex, bayTex, site) {
  const I = hf.I, S = hf.S, B = site.bay;
  return {
    uHIsl: { value: tex.isl }, uRIsl: { value: new THREE.Vector4(I.x0, I.z0, I.x1, I.z1) }, uGIsl: { value: new THREE.Vector3(I.px, I.w, I.h) },
    uHSouth: { value: tex.south }, uRSouth: { value: new THREE.Vector4(S.x0, S.z0, S.x1, S.z1) }, uGSouth: { value: new THREE.Vector3(S.px, S.w, S.h) },
    uHBay: { value: bayTex }, uRBay: { value: new THREE.Vector4(B.x0, B.z0, B.x1, B.z1) }, uGBay: { value: new THREE.Vector3(B.px, B.w, B.h) },
  };
}

export function makeTerrainMaterial(ctx, { ground, cls, clsRect, poolTex, tex, mirror, levels }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const U = {
    ...ground,
    uMudOn: { value: ctx.params?.shot === 'F07' ? 1 : 0 }, uNoMarsh: { value: new THREE.Vector3(ctx.params?.shot === 'F02' ? 524 : 1e6, 455, 280) }, uCls: { value: cls }, uRCls: { value: clsRect }, uPool: { value: poolTex },
    uRip: { value: tex.rip }, uDet: { value: tex.det },
    uSea: { value: levels.sea }, uRiver: { value: levels.river },
    uMarshDSM: { value: 5.3 }, uMarshOld: { value: 5.4 },
    ...mirror.uniforms,
  };
  mat.userData.msmUniforms = U;
  mat.userData.bakedAO = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const pars = /* glsl */ `
varying vec3 vTW;
${NOISE_GLSL}
${GROUND_GLSL}
${MIRROR_GLSL}
uniform sampler2D uCls, uRip, uDet, uPool; uniform vec3 uNoMarsh; uniform float uMudOn; uniform vec4 uRCls; uniform float uSea, uRiver, uMarshDSM, uMarshOld;
vec3 sRGB(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
`;
    const surf = /* glsl */ `
vec3 wp = vTW;
float camD = length(wp - cameraPosition);
vec3 nGeoW = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
vec2 gh = msmGround(wp.xz);
float h = wp.y, hb = gh.y;
// per-pixel normal from the height grid where the mesh is coarser than the grid (far)
float gpx = msmGroundPx(wp.xz);
float ee = max(gpx, camD * 0.0012);
float hxp = msmGround(wp.xz + vec2(ee, 0.0)).x, hxn = msmGround(wp.xz - vec2(ee, 0.0)).x;
float hzp = msmGround(wp.xz + vec2(0.0, ee)).x, hzn = msmGround(wp.xz - vec2(0.0, ee)).x;
vec3 nTex = normalize(vec3(-(hxp - hxn) / (2.0 * ee), 1.0, -(hzp - hzn) / (2.0 * ee)));
float useTex = smoothstep(40.0, 160.0, camD);
vec3 nW = normalize(mix(nGeoW, nTex, useTex));
float slope = 1.0 - nW.y;
// island classification (1 m)
vec2 cuv = (wp.xz - uRCls.xy) / (uRCls.zw - uRCls.xy);
vec4 cl = (cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0) ? texture(uCls, cuv) : vec4(0.0);
float isl = cl.a;
bool inDSM = wp.x > uRIsl.x + 30.0 && wp.z > uRIsl.y + 30.0 && wp.x < uRIsl.z - 30.0 && wp.z < uRIsl.w - 30.0;
float dMount = length(wp.xz);
// noises
float nL = msm_fbm(wp.xz * 0.0045, 4);             // large patches (~200 m)
float nM = msm_fbm(wp.xz * 0.035 + 7.3, 3);         // ~30 m
float nS = msm_gnoise(wp.xz * 0.45 + 3.1);           // ~2 m
float fadeS = 1.0 - smoothstep(30.0, 200.0, camD);
vec4 dt = texture(uDet, wp.xz * 0.35);
float lvl = uSea;
float above = h - lvl;
// ---------------- tidal silt
float runnel = smoothstep(0.05, 0.3, msm_fbm(wp.xz * 0.011 + vec2(nL * 0.6, 3.0), 4)) * (1.0 - smoothstep(2.5, 4.5, above));
// fine dendritic rivulets (glossy water threads) draining toward the channels, close to the water line
vec2 rq = wp.xz * 0.09 + vec2(nM * 1.3, nL * 2.0);
float riv = 1.0 - abs(msm_gnoise(rq) + 0.5 * msm_gnoise(rq * 2.7 + 5.0));
// coarser reticulated drainage network (5-25 m cells) that reads from the air: water threads + films between bars
vec2 rq2 = vec2(wp.x * 0.03, wp.z * 0.011) + vec2(nL * 1.7, nM * 0.9); // elongated along the ebb flow (north)
float net = 1.0 - abs(msm_gnoise(rq2) + 0.45 * msm_gnoise(rq2 * 2.3 + 1.7));
net = smoothstep(0.9, 0.965, net) * (1.0 - smoothstep(0.9, 1.9, above));
riv = smoothstep(0.88, 0.97, riv) * (1.0 - smoothstep(1.4, 3.2, above)) * (1.0 - smoothstep(250.0, 900.0, camD));
riv = max(riv, net);
// ebb ripple bars: long shallow water films between low sand ridges, parallel to the shore (east-west), near view
float barN = msm_gnoise(vec2(wp.x * 0.018 + nM * 0.8, wp.z * 0.22 + nL * 3.0)) + 0.35 * msm_gnoise(vec2(wp.x * 0.06, wp.z * 0.6));
float bars = smoothstep(0.5, 0.62, barN) * (1.0 - smoothstep(1.4, 2.1, above)) * (1.0 - smoothstep(180.0, 520.0, camD)) * smoothstep(0.05, 0.3, above);
riv = max(riv, bars * 0.9);
float beachD = 1.0 - smoothstep(uNoMarsh.z * 0.8, uNoMarsh.z, length(wp.xz - uNoMarsh.xy));
// the raised sand apron around the mount's foot and under the passerelle (target F03): dry, pale, matte
float apron = (1.0 - smoothstep(230.0, 330.0, dMount + 40.0 * nM)) * (1.0 - isl);
riv *= 1.0 - apron;
float wet = max(max(1.0 - smoothstep(0.1, mix(2.0 + 0.6 * nM, 0.35, beachD), above), runnel * 0.9 * (1.0 - beachD)), riv * (1.0 - beachD));
float damp = max(1.0 - smoothstep(0.4, 3.2 + 1.2 * nM, above), smoothstep(-0.25, 0.25, nL + 0.5 * nM) * (1.0 - smoothstep(3.5, 6.0, above)));
wet *= 1.0 - 0.85 * apron; damp *= 1.0 - 0.6 * apron;
float pool = smoothstep(0.015, 0.06, hb - h + 0.01 * nS) * (1.0 - smoothstep(1.2, 2.6, above));
pool *= smoothstep(0.98, 0.995, nW.y) * (1.0 - smoothstep(250.0, 500.0, camD)); // far: pools read as noisy pale cells
// ripples (only near, on silt)
vec2 rd = vec2(cos(nL * 2.5 + 0.6), sin(nL * 2.5 + 0.6));
vec2 ruv = vec2(dot(wp.xz, rd), dot(wp.xz, vec2(-rd.y, rd.x))) / 2.0;
vec4 rp = texture(uRip, ruv);
vec2 rg = (rp.xy - 0.5) * 2.0; rg = rd * rg.x + vec2(-rd.y, rd.x) * rg.y;
float ripF = (1.0 - smoothstep(40.0, 220.0, camD)) * smoothstep(-0.2, 0.6, nM + 0.3) * (1.0 - pool);
float trough = (1.0 - rp.z) * ripF;
vec3 cDry = sRGB(0.64, 0.60, 0.53) * (0.9 + 0.2 * dt.r) * (0.94 + 0.12 * nM);
vec3 cDamp = sRGB(0.40, 0.37, 0.33) * (0.92 + 0.16 * dt.r);
vec3 cWet = sRGB(0.23, 0.22, 0.205) * (0.9 + 0.2 * dt.r);
vec3 silt = mix(cDry, cDamp, damp);
silt = mix(silt, cWet, max(wet, trough * 0.6 * damp));
float siltR = mix(0.92, 0.42, damp);
siltR = mix(siltR, 0.16 + 0.1 * dt.r, wet);
siltR = mix(siltR, 0.08, trough * damp * 0.8);
float refl = max(wet * mix(0.2, 0.72, beachD), trough * damp * 0.3) * 0.95; // bare wet sand: darker, less mirror than the water threads
refl *= 1.0 - 0.9 * apron;
// pools: standing film of water -> mirror
silt = mix(silt, cWet * 0.75, pool);
siltR = mix(siltR, 0.03, pool);
refl = max(refl, pool);
silt *= mix(1.0, 0.62, wet * (1.0 - riv));
silt = mix(silt, cDry * 1.15, apron * 0.8); // apron: pale dry sand
silt = mix(silt, cWet * 0.7, riv); siltR = mix(siltR, 0.02, riv); refl = max(refl, riv);
// ---------------- salt marsh (herbus)
// DSM zone (present-day LiDAR, ~1.3 m below the old DTM on the flats): herbus west of the Couesnon from ~3.75 m
float mLvl = inDSM ? mix(uMarshDSM, 3.75, 1.0 - smoothstep(-260.0, -170.0, wp.x)) + (wp.x < 20.0 && wp.z > 120.0 ? -0.6 - 0.6 * smoothstep(-35.0, -20.0, wp.x) * (1.0 - smoothstep(35.0, 50.0, wp.x)) * smoothstep(255.0, 275.0, wp.z) * (1.0 - smoothstep(370.0, 390.0, wp.z)) : 3.0 * (1.0 - smoothstep(260.0, 420.0, dMount))) : uMarshOld;
if (uMudOn > 0.5 && length(wp.xz - vec2(-40.0, 250.0)) < 230.0) mLvl = min(mLvl, 4.45); // F07 marsh dressing (matches grass.js)
float mEdge = h + 0.22 * nM + 0.08 * nS - mLvl;
float marsh = smoothstep(-0.03, 0.03, mEdge) * (1.0 - smoothstep(0.35, 0.6, slope)) * (1.0 - isl);
marsh *= 1.0 - smoothstep(9.5, 11.0, h); // not on hills
marsh *= smoothstep(0.05, 0.3, above + 0.1 * nS);
marsh *= smoothstep(uNoMarsh.z * 0.8, uNoMarsh.z, length(wp.xz - uNoMarsh.xy)); // shot beach dressing: bare sand // the swash zone at the water line stays bare sand / mud
vec3 mA = sRGB(0.30, 0.36, 0.17), mB = sRGB(0.43, 0.45, 0.24), mC = sRGB(0.62, 0.57, 0.37), mD = sRGB(0.22, 0.27, 0.13);
float mk = nL * 1.4 + nM * 0.9;
vec3 mc = mix(mA, mB, smoothstep(-0.3, 0.3, mk));
mc = mix(mc, mC, smoothstep(0.25, 0.7, nM + 0.4 * nL) * 0.8);
mc = mix(mc, mD, smoothstep(0.2, 0.6, -nM - 0.3 * nL) * 0.6);
mc *= mix(1.0, 0.7 + 0.6 * dt.g, fadeS);
// marsh mud: the creek beds and pans just below the herbus level are dark, cracked, glossy clay, not rippled sand
float mmud = uMudOn * max(smoothstep(-1.8, -0.4, mEdge), smoothstep(3.7, 4.3, h) * (1.0 - smoothstep(-0.1, 0.0, mEdge)) * smoothstep(100.0, 140.0, wp.z) * (1.0 - smoothstep(450.0, 520.0, dMount))) * (1.0 - marsh) * (1.0 - isl) * (1.0 - beachD) * smoothstep(0.02, 0.2, above) * (1.0 - smoothstep(0.35, 0.6, slope));
vec3 ck = msm_worley(wp.xz * 1.6 + nS * 0.3);
float crack = 1.0 - smoothstep(0.02, 0.07, ck.y - ck.x);
vec3 mudC = sRGB(0.21, 0.20, 0.18) * (0.85 + 0.3 * dt.r) * mix(1.0, 0.55, crack * fadeS);
// eroded edge band: bare dark mud on the micro-cliff
float cliff = smoothstep(0.12, 0.35, slope) * smoothstep(-0.6, 0.1, mEdge) * (1.0 - smoothstep(0.1, 0.4, mEdge));
// ---------------- far land: fields, hedgerows, woods, hamlets
float landF = smoothstep(7.4, 8.3, h + 0.4 * nM) * smoothstep(1800.0, 2600.0, dMount);
landF = max(landF, smoothstep(9.0, 10.5, h));
landF *= 1.0 - isl;
vec3 wv = msm_worley(wp.xz / 170.0 + vec2(nL * 0.15));
float fid = wv.z;
vec3 fc = fid < 0.35 ? sRGB(0.30, 0.39, 0.17) : fid < 0.55 ? sRGB(0.40, 0.45, 0.22) : fid < 0.7 ? sRGB(0.62, 0.56, 0.34) : fid < 0.85 ? sRGB(0.42, 0.34, 0.25) : sRGB(0.55, 0.50, 0.33);
fc *= 0.85 + 0.3 * msm_vnoise(wp.xz * 0.02 + fid * 31.0);
float hedge = 1.0 - smoothstep(0.03, 0.09 + 0.0001 * camD, wv.y - wv.x);
float wood = smoothstep(0.18, 0.32, msm_fbm(wp.xz * 0.0011 + 4.0, 4) + 0.15 * nM);
float hamlet = smoothstep(0.62, 0.7, msm_vnoise(wp.xz * 0.0016 + 11.0)) * smoothstep(0.2, 0.5, msm_vnoise(wp.xz * 0.02));
vec3 land = mix(fc, sRGB(0.11, 0.16, 0.08), hedge * 0.85);
land = mix(land, sRGB(0.10, 0.15, 0.075) * (0.8 + 0.4 * msm_vnoise(wp.xz * 0.08)), wood);
land = mix(land, mix(sRGB(0.38, 0.36, 0.35), sRGB(0.30, 0.25, 0.23), step(0.5, msm_vnoise(wp.xz * 0.12))), hamlet * 0.7);
// ---------------- granite (island steep slopes, Tombelaine, cliffs)
vec3 gr = sRGB(0.47, 0.45, 0.41) * (0.75 + 0.5 * dt.b);
gr = mix(gr, sRGB(0.60, 0.58, 0.50), smoothstep(0.55, 0.8, dt.b) * 0.5); // pale lichen
gr = mix(gr, sRGB(0.30, 0.32, 0.22), smoothstep(0.3, 0.7, nS * 0.5 + 0.5 - nW.y * 0.3) * 0.25);
float rock = max(cl.g, smoothstep(0.42, 0.62, slope + 0.1 * nS)) * (isl > 0.3 || h > 8.0 ? 1.0 : 0.0);
rock = max(rock, smoothstep(0.5, 0.7, slope) * (1.0 - marsh));
// ---------------- island ground: grass / soil / gravel
vec3 igrass = mix(sRGB(0.27, 0.36, 0.15), sRGB(0.38, 0.42, 0.20), smoothstep(-0.3, 0.4, nM)) * mix(1.0, 0.75 + 0.5 * dt.g, fadeS);
vec3 soil = sRGB(0.38, 0.32, 0.25) * (0.85 + 0.3 * dt.r);
vec3 gravel = mix(sRGB(0.56, 0.53, 0.48), sRGB(0.42, 0.40, 0.37), dt.a) * (0.9 + 0.2 * dt.r);
vec3 icol = mix(soil, igrass, smoothstep(0.2, 0.6, cl.r));
icol = mix(icol, gravel, cl.b);
float iR = mix(0.95, 0.8, cl.b);
// ---------------- compose
vec3 col = silt; float rough = siltR;
col = mix(col, mudC, mmud); rough = mix(rough, mix(0.22, 0.6, crack * fadeS), mmud); refl = mix(refl, 0.62 * (1.0 - crack * fadeS), mmud);
col = mix(col, mc, marsh); rough = mix(rough, 0.88, marsh); refl *= 1.0 - marsh;
if (uMudOn > 0.5) { float bare = smoothstep(-0.1, -0.4, msm_gnoise(wp.xz * 0.32 + vec2(11.0, 0.0)) + 0.55 * msm_gnoise(wp.xz * 0.9 + vec2(3.0, -7.0))) * marsh; col = mix(col, mudC, bare); rough = mix(rough, 0.2, bare); refl = max(refl, 0.5 * bare); }
col = mix(col, sRGB(0.28, 0.27, 0.24), cliff * 0.7);
col = mix(col, land, landF); rough = mix(rough, 0.9, landF); refl *= 1.0 - landF;
col = mix(col, icol, isl * (1.0 - cl.g)); rough = mix(rough, iR, isl); refl *= 1.0 - isl;
col = mix(col, gr, rock); rough = mix(rough, 0.78, rock); refl *= 1.0 - rock;
// marsh pools: standing water film between the tussocks, mirrors the sky and the lit mount
float mpool = (cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0 ? texture(uPool, cuv).r : 0.0) * marsh * (1.0 - rock) * (1.0 - landF);
float mrim = (cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0 ? smoothstep(0.0, 0.25, textureLod(uPool, cuv, 2.0).r) : 0.0) * marsh * (1.0 - rock) * (1.0 - landF);
col = mix(col, sRGB(0.24, 0.22, 0.19), mrim * (1.0 - mpool)); rough = mix(rough, 0.18, mrim * (1.0 - mpool)); refl = max(refl, 0.5 * mrim * (1.0 - mpool) * uMudOn); // bare wet mud around the pools (sky sheen)
col = mix(col, sRGB(0.12, 0.12, 0.11), mpool); rough = mix(rough, 0.015, mpool); refl = max(refl, mpool);
// shot beach (F02): warm brown sand, darker and smoother where wet
{ // F02 beach: grey-brown sand, coarse grain, scattered dark grit and shell bits, darker wet band at the swash
  float gr2 = msm_gnoise(wp.xz * 9.0) * 0.5 + 0.5, grit = smoothstep(0.78, 0.9, msm_gnoise(wp.xz * 23.0 + 5.0) * 0.5 + 0.5);
  vec3 bs = mix(sRGB(0.52, 0.46, 0.39), sRGB(0.30, 0.27, 0.23), wet) * (0.8 + 0.35 * dt.r) * (0.85 + 0.3 * gr2);
  float near2 = 1.0 - smoothstep(10.0, 90.0, camD);
  bs *= 0.75 + 0.5 * (msm_gnoise(wp.xz * 3.1 + 2.0) * 0.5 + 0.5) * near2 + 0.25 * (1.0 - near2); // clumpy coarse sand
  bs = mix(bs, sRGB(0.12, 0.11, 0.10), grit * 0.75 * max(fadeS, near2));
  float spot = smoothstep(0.2, 0.6, msm_gnoise(wp.xz * 1.7 + 11.0) * 0.6 + msm_gnoise(wp.xz * 5.3) * 0.4);
  bs *= 1.0 - 0.45 * spot * (1.0 - smoothstep(40.0, 160.0, camD)); // footprints / pebble clusters / damp blotches
  col = mix(col, bs, beachD * (1.0 - rock)); rough = mix(rough, mix(0.66, 0.3, wet), beachD * (1.0 - rock)); } // uniform: damp-patch roughness made dark sky-specular blobs
// F07 blue hour: the marsh / mud read lighter in the target (sky-lit grey-green); lift the far-field albedo
col *= mix(1.0, 2.2, uMudOn * (1.0 - isl) * (1.0 - rock));
// the sand at the camera's feet is wet, dark and rippled (water just drained off), not pale dry silt
float nearWet = (1.0 - smoothstep(8.0, 70.0, camD)) * (1.0 - marsh) * (1.0 - isl) * (1.0 - landF) * (1.0 - beachD) * (1.0 - rock);
col = mix(col, cWet * (0.8 + 0.4 * dt.r), nearWet * 0.8); rough = mix(rough, 0.1, nearWet * 0.8); refl = max(refl, 0.6 * nearWet);
diffuseColor.rgb = col;
float msmRough = clamp(rough, 0.02, 1.0);
float msmRefl = clamp(refl, 0.0, 1.0) * (1.0 - beachD * smoothstep(0.03, 0.15, h - uMirrorLevel)) * smoothstep(0.9, 0.98, nW.y);
// detail normal (world): ripples near, grain
vec3 nD = nW; float msmRippleT = 0.0;
nD.xz -= rg * 1.4 * ripF * (1.0 - mmud) * (1.0 - marsh) * (1.0 - isl) * (1.0 - landF);
// near-field current ripples (~9 cm wavelength, sinuous crests): crisp marks at the camera's feet (F01 foreground)
float nearR = (1.0 - smoothstep(20.0, 110.0, camD)) * (1.0 - marsh) * (1.0 - isl) * (1.0 - landF) * (1.0 - pool) * (1.0 - beachD);
if (nearR > 0.0) {
  // current ripples ~0.3 m (wavy, bifurcating crests), faded by their screen footprint (no moire)
  vec2 rdn = normalize(vec2(0.35, 1.0) + 0.3 * vec2(nM, nL));
  float ph = dot(wp.xz, rdn) * (6.2832 / 0.6) + 4.0 * msm_gnoise(wp.xz * 0.3) + 1.5 * msm_gnoise(wp.xz * 1.1 + 7.0);
  float aa = 1.0 - smoothstep(1.4, 2.8, fwidth(ph));
  float sl = cos(ph) + 0.35 * cos(2.0 * ph + 1.0); // asymmetric crests
  nD.xz += rdn * sl * 0.5 * nearR * aa;
  msmRippleT = (0.5 - 0.5 * sin(ph)) * nearR * aa; // trough: water held -> darker, glossier
}
diffuseColor.rgb *= 1.0 - 0.35 * msmRippleT; msmRough = mix(msmRough, 0.05, msmRippleT); msmRefl = max(msmRefl, 0.75 * msmRippleT * smoothstep(0.9, 0.98, nW.y));
nD.xz += (vec2(dt.r, dt.a) - 0.5) * 0.25 * fadeS * (marsh + rock * 1.5 + isl * 0.6);
nD = normalize(mix(nD, vec3(0.0, 1.0, 0.0), beachD * 0.5)); // smooth the dressed beach's broad undulations
nD.xz += (vec2(dt.r, dt.a) - 0.5) * 0.35 * beachD * fadeS;
{ // beach grain relief: sand clumps and small stones read at the grazing F02 view (gradient of two noise octaves)
  float bn = 1.0 - smoothstep(15.0, 120.0, camD);
  vec2 q1 = wp.xz * 2.3, q2 = wp.xz * 7.1 + 3.0; float e1 = 0.15;
  vec2 g1 = vec2(msm_gnoise(q1 + vec2(e1, 0.0)) - msm_gnoise(q1 - vec2(e1, 0.0)), msm_gnoise(q1 + vec2(0.0, e1)) - msm_gnoise(q1 - vec2(0.0, e1)));
  vec2 g2 = vec2(msm_gnoise(q2 + vec2(e1, 0.0)) - msm_gnoise(q2 - vec2(e1, 0.0)), msm_gnoise(q2 + vec2(0.0, e1)) - msm_gnoise(q2 - vec2(0.0, e1)));
  nD.xz -= (g1 * 1.6 + g2 * 0.9) * beachD * bn;
}
nD = normalize(mix(nD, vec3(0.0, 1.0, 0.0), max(mpool * 0.97, mrim * (1.0 - mpool) * 0.75))); // standing water in the marsh pans is flat: clean mirror
vec3 msmNW = nD;
float msmThread = riv * (1.0 - beachD) * (1.0 - marsh);
`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + pars)
      .replace('#include <map_fragment>', surf)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = msmRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(msmNW, 0.0)).xyz);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
if (uMirrorOn > 0.5 && msmRefl > 0.001) {
  float lod = clamp(msmRough * 26.0, 0.0, 6.5) + 0.5; // damp / wet sand: a soft sheen, only standing water mirrors
  vec3 mr = msmMirror(wp, msmNW.xz * 0.06, lod);
  float mW = msmMirrorW; vec3 mrB = msmMirror(wp, msmNW.xz * 0.06, 6.5); // blurred edge sky (no stretched edge-row streaks)
  mr = mix(mrB, mr, mW);
  radiance = mix(radiance, mr * (1.0 + 2.2 * msmThread), msmRefl * max(mW, 0.9)); // standing water threads: brighter sky sheen // reflections leaving the mirror image: the clamped edge row is the sky just above the frame
}
#endif`);
  };
  mat.customProgramCacheKey = () => 'msm-terrain-v2';
  return mat;
}
