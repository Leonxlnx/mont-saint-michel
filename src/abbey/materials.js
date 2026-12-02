// Abbey materials: GPU-baked granite ashlar, slate, copper verdigris; gold, glass, lit windows.
import * as THREE from 'three';
import { bakeTexture } from '../core/texbake.js';

const PER = /* glsl */ `
float ph(vec2 i, vec2 P) { i = mod(i, P); return msm_hash12(i * 1.0 + vec2(0.37, 0.71)); }
float pvn(vec2 p, vec2 P) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ph(i, P), ph(i + vec2(1, 0), P), u.x), mix(ph(i + vec2(0, 1), P), ph(i + vec2(1, 1), P), u.x), u.y); }
float pfbm(vec2 uv, float base, int oct) { float s = 0.0, a = 0.5, f = base, w = 0.0; for (int i = 0; i < 9; i++) { if (i >= oct) break; s += a * pvn(uv * f, vec2(f)); w += a; f *= 2.0; a *= 0.5; } return s / w; }
// ashlar layout in a 4 m tile. returns (edgeDist m, blockHash, rowHash, unused)
vec4 ashlar(vec2 uv) {
  const float T = 4.0; const float R = 9.0;
  float y = uv.y * R; float r = floor(y);
  float j0 = 0.26 * (ph(vec2(r, 7.0), vec2(R, 64.0)) - 0.5), j1 = 0.26 * (ph(vec2(r + 1.0, 7.0), vec2(R, 64.0)) - 0.5);
  float b0 = r + j0, b1 = r + 1.0 + j1;
  if (y < b0) { r -= 1.0; b1 = b0; b0 = r + 0.26 * (ph(vec2(r, 7.0), vec2(R, 64.0)) - 0.5); }
  else if (y > b1) { r += 1.0; b0 = b1; b1 = r + 1.0 + 0.26 * (ph(vec2(r + 1.0, 7.0), vec2(R, 64.0)) - 0.5); }
  float rr = mod(r, R);
  float K = 5.0 + floor(ph(vec2(rr, 3.0), vec2(R, 64.0)) * 3.99);
  float x = uv.x * K + 0.5 * ph(vec2(rr, 5.0), vec2(R, 64.0));
  float c = floor(x);
  float c0 = c + 0.36 * (ph(vec2(rr * 13.0 + mod(c, K), 2.0), vec2(512.0, 64.0)) - 0.5);
  float c1 = c + 1.0 + 0.36 * (ph(vec2(rr * 13.0 + mod(c + 1.0, K), 2.0), vec2(512.0, 64.0)) - 0.5);
  if (x < c0) { c -= 1.0; c1 = c0; c0 = c + 0.36 * (ph(vec2(rr * 13.0 + mod(c, K), 2.0), vec2(512.0, 64.0)) - 0.5); }
  else if (x > c1) { c += 1.0; c0 = c1; c1 = c + 1.0 + 0.36 * (ph(vec2(rr * 13.0 + mod(c + 1.0, K), 2.0), vec2(512.0, 64.0)) - 0.5); }
  float dy = min(y - b0, b1 - y) * (T / R), dx = min(x - c0, c1 - x) * (T / K);
  float id = ph(vec2(rr * 17.0 + mod(c, K), 9.0), vec2(512.0, 64.0));
  return vec4(min(dx, dy), id, ph(vec2(rr, 1.0), vec2(R, 64.0)), dy);
}
`;

function granite(r, key, opts = {}) {
  const size = opts.size || 2048;
  const height = bakeTexture(r, { key: key + '-h', size, type: 'half', glsl: PER + `
    vec4 bake(vec2 uv) {
      vec4 a = ashlar(uv);
      float edge = smoothstep(0.004, 0.035, a.x);
      float chip = pfbm(uv, 64.0, 4); float chipM = smoothstep(0.62, 0.75, chip) * (1.0 - smoothstep(0.02, 0.09, a.x));
      float face = 0.85 + 0.15 * a.y + 0.06 * (pfbm(uv + a.y, 16.0, 3) - 0.5);
      float rough = 0.05 * pfbm(uv, 256.0, 4) + 0.03 * pfbm(uv, 1024.0, 2);
      float h = edge * (face + rough) - chipM * 0.35;
      return vec4(h, a.x, a.y, 1.0);
    }` });
  const albedo = bakeTexture(r, { key: key + '-a', size, colorSpace: 'srgb', uniforms: { tH: { value: height } }, glsl: PER + `
    vec4 bake(vec2 uv) {
      vec4 a = ashlar(uv);
      float id = a.y;
      vec3 base = vec3(0.34, 0.295, 0.205);
      vec3 warm = vec3(0.43, 0.34, 0.23), grey = vec3(0.33, 0.31, 0.285), dark = vec3(0.24, 0.21, 0.175);
      float t1 = ph(vec2(id * 97.0, 1.0), vec2(4096.0)), t2 = ph(vec2(id * 61.0, 2.0), vec2(4096.0));
      vec3 c = mix(base, warm, smoothstep(0.55, 1.0, t1) * 0.9);
      c = mix(c, grey, smoothstep(0.6, 1.0, t2) * 0.8);
      c = mix(c, dark, smoothstep(0.82, 1.0, ph(vec2(id * 31.0, 3.0), vec2(4096.0))) * 0.7);
      c *= 0.9 + 0.2 * id;
      // granite grain: feldspar/quartz light, mica/biotite dark speckle
      float g1 = pfbm(uv, 512.0, 2), g2 = msm_hash12(floor(uv * ${size}.0));
      c *= 0.9 + 0.2 * g1;
      c = mix(c, vec3(0.16, 0.15, 0.14), step(0.93, g2) * 0.55);
      c = mix(c, vec3(0.72, 0.70, 0.66), step(0.965, fract(g2 * 7.13)) * 0.45);
      // surface weathering within the block
      float w = pfbm(uv + id * 3.0, 8.0, 5);
      c *= 0.86 + 0.26 * w;
      // lichen: pale grey-green blotches and rare orange
      float l = pfbm(uv + 0.5, 12.0, 5);
      float lm = smoothstep(0.58, 0.68, l) * (0.6 + 0.4 * pfbm(uv, 96.0, 3));
      c = mix(c, vec3(0.63, 0.63, 0.55), lm * 0.75);
      float lo = smoothstep(0.74, 0.8, pfbm(uv + 3.1, 24.0, 4));
      c = mix(c, vec3(0.66, 0.48, 0.24), lo * 0.6);
      // mortar joints
      float m = 1.0 - smoothstep(0.004, 0.014, a.x);
      vec3 mort = vec3(0.55, 0.53, 0.49) * (0.75 + 0.4 * pfbm(uv, 128.0, 3));
      c = mix(c, mort, m);
      // dirt in joints and around edges
      c *= 0.82 + 0.18 * smoothstep(0.0, 0.05, a.x);
      return vec4(c, 1.0);
    }` });
  const normal = bakeTexture(r, { key: key + '-n', size, uniforms: { tH: { value: height } }, glsl: `
    vec4 bake(vec2 uv) {
      float e = 1.0 / ${size}.0; float s = 2.2;
      float hl = texture(tH, uv - vec2(e, 0)).r, hr = texture(tH, uv + vec2(e, 0)).r;
      float hd = texture(tH, uv - vec2(0, e)).r, hu = texture(tH, uv + vec2(0, e)).r;
      vec3 n = normalize(vec3((hl - hr) * s, (hd - hu) * s, 1.0));
      return vec4(n * 0.5 + 0.5, 1.0);
    }` });
  const orm = bakeTexture(r, { key: key + '-r', size, uniforms: { tH: { value: height } }, glsl: PER + `
    vec4 bake(vec2 uv) {
      vec4 a = ashlar(uv);
      float m = 1.0 - smoothstep(0.004, 0.014, a.x);
      float rough = mix(0.82 + 0.1 * pfbm(uv, 64.0, 3), 0.95, m);
      float ao = mix(1.0, 0.55, m) * (0.85 + 0.15 * smoothstep(0.0, 0.04, a.x));
      return vec4(ao, rough, 0.0, 1.0);
    }` });
  return { albedo, normal, orm };
}

function slate(r, key) {
  const size = 2048;
  const SL = PER + `
  // slate rows: 4 m tile, 26 rows (0.154 m exposure), slates 0.25-0.33 m wide, staggered
  vec4 slateCell(vec2 uv) {
    const float R = 26.0; float y = uv.y * R; float r = floor(y); float fy = y - r;
    float K = 14.0; float x = uv.x * K + (mod(r, 2.0) * 0.5) + 0.18 * (ph(vec2(r, 4.0), vec2(R, 8.0)) - 0.5);
    float c = floor(x); float jx = 0.22 * (ph(vec2(r * 31.0 + mod(c, K), 1.0), vec2(1024.0, 8.0)) - 0.5);
    float fx = x - c;
    float id = ph(vec2(r * 31.0 + mod(c, K), 5.0), vec2(1024.0, 8.0));
    // lower edge slightly ragged
    float edgeY = 0.04 * (ph(vec2(r * 31.0 + mod(c, K), 6.0), vec2(1024.0, 8.0)) - 0.5);
    float gap = min(fx, 1.0 - fx) * (4.0 / K);
    return vec4(fy, id, gap, edgeY);
  }`;
  const height = bakeTexture(r, { key: key + '-h', size, type: 'half', glsl: SL + `
    vec4 bake(vec2 uv) { vec4 s = slateCell(uv);
      float h = 1.0 - s.x * 0.8;            // thicker toward the exposed lower edge
      h *= smoothstep(0.0, 0.006, s.z);       // vertical gaps
      h -= smoothstep(0.0, 0.08, -s.x + 0.05 + s.w) * 0.0;
      h += 0.04 * pfbm(uv, 128.0, 3);
      return vec4(h, 0, 0, 1); }` });
  const albedo = bakeTexture(r, { key: key + '-a', size, colorSpace: 'srgb', glsl: SL + `
    vec4 bake(vec2 uv) { vec4 s = slateCell(uv);
      vec3 c = vec3(0.085, 0.09, 0.105);
      c *= 0.78 + 0.4 * s.y;
      c = mix(c, vec3(0.30, 0.30, 0.31), smoothstep(0.7, 1.0, ph(vec2(s.y * 211.0, 3.0), vec2(4096.0))) * 0.6);
      c = mix(c, vec3(0.20, 0.21, 0.26), smoothstep(0.75, 1.0, ph(vec2(s.y * 113.0, 4.0), vec2(4096.0))) * 0.6);
      c *= 0.9 + 0.2 * pfbm(uv, 64.0, 4);
      // shadow line under each slate's lower edge, gaps dark
      c *= mix(0.45, 1.0, smoothstep(0.0, 0.12, s.x));
      c *= mix(0.4, 1.0, smoothstep(0.0, 0.006, s.z));
      // lichen / moss spots
      float l = smoothstep(0.68, 0.78, pfbm(uv + 1.7, 16.0, 5));
      c = mix(c, vec3(0.52, 0.52, 0.42), l * 0.55);
      float o = smoothstep(0.78, 0.84, pfbm(uv + 5.3, 40.0, 4));
      c = mix(c, vec3(0.55, 0.42, 0.22), o * 0.5);
      return vec4(c, 1.0); }` });
  const normal = bakeTexture(r, { key: key + '-n', size, uniforms: { tH: { value: height } }, glsl: `
    vec4 bake(vec2 uv) { float e = 1.0 / ${size}.0; float s = 3.0;
      float hl = texture(tH, uv - vec2(e, 0)).r, hr = texture(tH, uv + vec2(e, 0)).r, hd = texture(tH, uv - vec2(0, e)).r, hu = texture(tH, uv + vec2(0, e)).r;
      vec3 n = normalize(vec3((hl - hr) * s, (hd - hu) * s, 0.9)); return vec4(n * 0.5 + 0.5, 1.0); }` });
  const orm = bakeTexture(r, { key: key + '-r', size, glsl: SL + `
    vec4 bake(vec2 uv) { vec4 s = slateCell(uv); float ao = mix(0.5, 1.0, smoothstep(0.0, 0.12, s.x)) * mix(0.5, 1.0, smoothstep(0.0, 0.006, s.z));
      float rough = 0.78 + 0.12 * pfbm(uv, 32.0, 3) + 0.1 * smoothstep(0.68, 0.78, pfbm(uv + 1.7, 16.0, 5));
      return vec4(ao, rough, 0, 1); }` });
  return { albedo, normal, orm };
}

function copper(r, key) {
  return bakeTexture(r, { key, size: 1024, colorSpace: 'srgb', glsl: PER + `
    vec4 bake(vec2 uv) {
      float s = pfbm(vec2(uv.x, uv.y * 0.08), 32.0, 5);
      float p = pfbm(uv, 8.0, 5);
      vec3 verd = vec3(0.24, 0.36, 0.30), dark = vec3(0.09, 0.11, 0.09), bronze = vec3(0.26, 0.2, 0.12);
      vec3 c = mix(verd, dark, smoothstep(0.35, 0.7, s) * 0.8);
      c = mix(c, bronze, smoothstep(0.62, 0.8, p) * 0.5);
      c *= 0.85 + 0.3 * pfbm(uv, 128.0, 3);
      return vec4(c, 1.0); }` });
}

// Near-range floodlight model (night, camera < ~330 m): the real installation is rows of lamps hidden at the wall feet,
// so each face shows fans of light rising from its foot, brightest low down, fading upward; block bottoms and the
// undersides of string courses catch the light, the tops of ledges stay dark. Foot = bare ground (DTM) just outside
// the face (ground texture of the summit). The scene's distant floods are kept at uFlKeep.
const FLOOD_PARS = /* glsl */ `
uniform sampler2D uFlGround; uniform vec4 uFlGroundBox; uniform float uFlK, uFlE, uFlKeep, uFlNight, uFlSpacing, uFlH, uFlKeyK; uniform vec2 uFlKey; uniform vec3 uFlCol; uniform float uFlKeepNear; uniform float uFlDsm, uFlRel; uniform int uBtrN; uniform float uBtrK; uniform vec4 uBtrA[64]; uniform vec4 uBtrB[64];
vec2 flGround(vec2 xz) { vec2 t = (xz - uFlGroundBox.xy) / uFlGroundBox.zw; return texture2D(uFlGround, clamp(t, 0.0, 1.0)).rg; }
float flHash(float x) { return fract(sin(x * 91.17 + 3.1) * 43758.5453); }
`;
const BTR_MAX = 64;
const FLOOD_GLSL = /* glsl */ `
{
  float flD = distance(vAbW, cameraPosition);
  float flN = uFlNight * (1.0 - smoothstep(330.0, 420.0, flD));
  if (flN > 0.001) {
    vec3 nw = normalize(vAbN);
    vec2 nh = nw.xz; float nhl = length(nh); nh = nhl > 1e-3 ? nh / nhl : vec2(0.0);
    float wallK = 1.0 - smoothstep(0.45, 0.8, abs(nw.y));
    vec2 gs = flGround(vAbW.xz + nh * 3.0 * wallK);
    // upper church walls (tower, choir clerestory, transepts) rising above the lower roofs are lit from those roofs
    float dsmW = uFlDsm * smoothstep(87.0, 90.0, gs.y) * smoothstep(gs.y + 0.5, gs.y + 3.0, vAbW.y);
    float foot = mix(gs.x, max(gs.x, gs.y), dsmW);
    float hf = max(vAbW.y - foot, 0.4);
    // lamps along the face: coordinate along the wall, jittered spacing, varied power
    vec3 tw = nhl > 1e-3 ? vec3(-nh.y, 0.0, nh.x) : vec3(1.0, 0.0, 0.0);
    float s = dot(vAbW, tw) / uFlSpacing; float c0 = floor(s);
    float lat = 0.0;
    for (int k = -1; k <= 2; k++) {
      float ci = c0 + float(k);
      float lp = (ci + 0.5 + 0.5 * (flHash(ci) - 0.5)) * uFlSpacing;
      float pw = 0.55 + 0.9 * flHash(ci + 17.3);
      float dx = dot(vAbW, tw) - lp;
      float sg = 0.8 + 0.22 * hf;
      lat += pw * exp(-0.5 * dx * dx / (sg * sg)) * (uFlSpacing / (sg * 2.5066));
    }
    float Hh = uFlH * mix(1.0, 1.8, dsmW * step(gs.x + 0.1, gs.y)); // roof-top lamps on the upper church throw farther
    float vert = 1.0 / (1.0 + (hf / Hh) * (hf / Hh));
    // direction to the lamp row (out from the face, below): relief from the normal map, ledge tops dark, undersides lit
    vec3 Lw = normalize(vec3(nh.x, 0.0, nh.y) * 3.0 - vec3(0.0, hf, 0.0) * 0.6 + vec3(0.0, -0.4, 0.0));
    vec3 Lv = normalize((viewMatrix * vec4(Lw, 0.0)).xyz);
    float rel = clamp(1.0 + uFlRel * (dot(normal, Lv) - dot(geometryNormal, Lv)), 0.2, 2.4);
    float ori = mix(1.0, 0.18, smoothstep(0.4, 0.9, nw.y)) * mix(1.0, 1.35, smoothstep(0.4, 0.9, -nw.y));
    // key: the lamps of a bay favour one side, so faces turned away from it (buttress flanks, jambs) fall into shadow
    float keyF = mix(1.0, clamp(0.12 + 1.25 * max(dot(nh, uFlKey), 0.0), 0.0, 1.3), uFlKeyK * wallK);
    float E = uFlE * uFlK * (0.03 + lat * vert) * rel * ori * keyF;
    // buttress shadow bands: each registered buttress throws a shadow along its wall on the side away from the key
    // lamps (width ~ its depth), plus a soft occlusion strip in the other corner
    float shade = 1.0;
    for (int i = 0; i < 64; i++) {
      if (i >= uBtrN) break;
      vec4 ba = uBtrA[i], bb = uBtrB[i];
      if (vAbW.y < bb.z || vAbW.y > bb.w) continue;
      vec2 u = ba.zw; vec2 nn2 = vec2(-u.y, u.x) * sign(bb.x);
      vec2 d = vAbW.xz - ba.xy; float dn = dot(d, nn2);
      if (abs(dn) > 0.35 || dot(nh, nn2) < 0.7) continue;
      float s = dot(d, u); float sh = dot(u, cameraPosition.xz - ba.xy) > 0.0 ? 1.0 : -1.0; // shadow on the flank seen by the camera
      float ss = s * sh - abs(bb.x), so = -s * sh - abs(bb.x);
      float W = bb.y * uBtrK * (0.8 + 0.25 * (vAbW.y - bb.z) / max(bb.w - bb.z, 1.0));
      if (ss > -0.05 && ss < W) shade = min(shade, mix(0.32, 1.0, smoothstep(W * 0.5, W, ss)));
      if (so > -0.05 && so < 1.2) shade = min(shade, mix(0.6, 1.0, smoothstep(0.0, 1.2, so)));
    }
    reflectedLight.directDiffuse = (reflectedLight.directDiffuse * mix(1.0, uFlKeep * mix(1.0, keyF, 0.7), flN) + flN * E * uFlCol * BRDF_Lambert(diffuseColor.rgb)) * mix(1.0, shade, flN);
  }
}`;

// macro weathering patched into the granite material: rain streaks, tone drift, damp/algae near the bottom, dirt on north faces
function patchMacro(m, strength = 1, FL = null) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMacro = { value: strength };
    if (FL) Object.assign(sh.uniforms, FL);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAbW; varying vec3 vAbN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAbW = (modelMatrix * vec4(transformed, 1.0)).xyz; vAbN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAbW; varying vec3 vAbN; uniform float uMacro;\n' + `
      float abH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float abN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(abH(i), abH(i + vec2(1, 0)), u.x), mix(abH(i + vec2(0, 1)), abH(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 wp = vAbW; vec3 nn = normalize(vAbN);
        float horiz = abs(nn.x) > abs(nn.z) ? wp.z : wp.x;
        float big = abN(wp.xz * 0.045 + wp.y * 0.02) * 0.6 + abN(wp.xz * 0.13 - wp.y * 0.05) * 0.4;
        float sx = horiz * 2.3 + abN(vec2(horiz * 0.3, wp.y * 0.05)) * 3.0;
        float streak = abN(vec2(sx, wp.y * 0.11)) * 0.5 + abN(vec2(sx * 3.1, wp.y * 0.33)) * 0.3 + abN(vec2(sx * 7.0, wp.y * 0.9)) * 0.2;
        float vert = 1.0 - abs(nn.y);
        float st = smoothstep(0.55, 0.9, streak) * smoothstep(0.35, 0.8, big) * vert;
        diffuseColor.rgb *= 1.0 - uMacro * (0.3 * st + 0.34 * (big - 0.5));
        float zone = abN(wp.xz * 0.025 + wp.y * 0.018 + 7.0);
        diffuseColor.rgb *= mix(1.0, 0.72, uMacro * smoothstep(0.55, 0.85, zone));
        float rep = abN(vec2(horiz * 0.35, wp.y * 0.28) + 21.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.12, 1.02), uMacro * smoothstep(0.78, 0.92, rep) * 0.8);
        float warmP = smoothstep(0.35, 0.85, abN(wp.xz * 0.06 + wp.y * 0.04 + 3.0));
        float greyP = smoothstep(0.45, 0.9, abN(wp.xz * 0.09 - wp.y * 0.07 + 11.0));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.08, 0.98, 0.84), uMacro * warmP * 0.8);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.88, 0.9), uMacro * greyP * 0.7);
        // greenish-dark algae on north faces and low parts
        float north = smoothstep(-0.1, 0.8, -nn.z) * vert;
        float damp = north * (0.55 + 0.45 * smoothstep(0.3, 0.75, abN(vec2(sx * 0.7, wp.y * 0.06))));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.68, 0.58), uMacro * damp * 0.8);
        // near: dark weathering blotches (soot, black lichen, damp) and pale fresh patches, as on the real granite
        float blot = abN(vec2(horiz * 0.5, wp.y * 0.13) + 5.0) * 0.55 + abN(vec2(horiz * 1.7, wp.y * 0.42) + 9.0) * 0.3 + abN(vec2(horiz * 0.2, wp.y * 0.3) + 2.0) * 0.15; // vertical run-off streaks
        float blotK = uMacro * (1.0 - smoothstep(330.0, 440.0, distance(wp, cameraPosition))) * vert;
        diffuseColor.rgb *= mix(1.0, 0.42, blotK * smoothstep(0.5, 0.78, blot));
        diffuseColor.rgb *= mix(1.0, 1.15, blotK * (1.0 - smoothstep(0.18, 0.35, blot)));
        float low = 1.0 - smoothstep(55.0, 75.0, wp.y);
        diffuseColor.rgb *= 1.0 - uMacro * low * 0.15 * vert;
        // tops of horizontal surfaces: lichen-pale and dirt
        float up = smoothstep(0.6, 0.95, nn.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.86, 0.8), up * 0.5 * uMacro);
      }`);
    if (FL) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + FLOOD_PARS).replace('#include <lights_fragment_end>', FLOOD_GLSL + String.fromCharCode(10) + '#include <lights_fragment_end>');
  };
  m.customProgramCacheKey = () => 'abbey-macro4-' + strength + (FL ? '-fl8' : '');
}

export async function makeMaterials(ctx) {
  const r = ctx.renderer;
  const gr = granite(r, 'abbey-granite');
  const sl = slate(r, 'abbey-slate');
  if (ctx.params?.abbeydbg) { const { readTexture } = await import('../core/texbake.js'); for (const [n, tx] of [['slate', sl.albedo], ['granite', gr.albedo]]) { const d = readTexture(r, tx).data; let s0 = 0, s1 = 0, s2 = 0; for (let i = 0; i < d.length; i += 4 * 97) { s0 += d[i]; s1 += d[i + 1]; s2 += d[i + 2]; } const k = d.length / (4 * 97); console.log('[abbeydbg]', n, (s0 / k).toFixed(1), (s1 / k).toFixed(1), (s2 / k).toFixed(1)); } }
  const cu = copper(r, 'abbey-copper');
  const rep = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  [gr.albedo, gr.normal, gr.orm, sl.albedo, sl.normal, sl.orm, cu].forEach(rep);
  // ground (DTM) texture of the summit for the near flood model
  const GB = [-130, -130, 260, 260], GN = 260;
  // R = bare ground (DTM), G = surface (DSM: roofs, terraces) -> walls rising above lower roofs are lit from those roofs
  const gd = new Uint16Array(GN * GN * 2);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = GB[0] + (i + 0.5) * GB[2] / GN, z = GB[1] + (j + 0.5) * GB[3] / GN;
    gd[(j * GN + i) * 2] = THREE.DataUtils.toHalfFloat(ctx.site.groundAt(x, z)); gd[(j * GN + i) * 2 + 1] = THREE.DataUtils.toHalfFloat(ctx.site.surfaceAt(x, z)); }
  const gtex = new THREE.DataTexture(gd, GN, GN, THREE.RGFormat, THREE.HalfFloatType);
  gtex.minFilter = gtex.magFilter = THREE.LinearFilter; gtex.needsUpdate = true;
  // per-shot flood trims (local light only; global colour is the lead's per-shot curves). URL params override.
  const SHOT = { F06: { abfk: 0.3, abfe: 410, abfh: 10, abfs: 7, abfc: '1,0.56,0.16', abbk: 1.6, abka: 0, ablw: 2.5, abrb: '8,3.2,1.0' }, F09: { abfk: 0.2, abfe: 380, abfh: 10, abfs: 7, abfc: '1,0.6,0.33', ablw: 4.0, abkk: 0.85, abdw: 0.15, abrb: '2.5,4,1.0' } };
  const P = { ...(SHOT[ctx.params?.shot] || {}), ...(ctx.params || {}) };
  const flOn = !!SHOT[ctx.params?.shot] || ctx.params?.abfe != null;
  const FL = { uFlGround: { value: gtex }, uFlGroundBox: { value: new THREE.Vector4(...GB) }, uFlK: { value: 0 }, uFlE: { value: Number(P.abfe ?? 0) },
    uFlKeep: { value: Number(P.abfk ?? 1) }, uFlNight: { value: 0 }, uFlSpacing: { value: Number(P.abfs ?? 7.5) }, uFlH: { value: Number(P.abfh ?? 16) }, uFlCol: { value: new THREE.Vector3(...String(P.abfc ?? '1,0.55,0.26').split(',').map(Number)) } };
  { // key direction: from the abbey toward the camera, turned 35 degrees (lamps sit off the camera axis)
    const f = ctx.focus?.length ? ctx.focus[0] : null; const a = f ? Math.atan2(f.z, f.x) + Number(P.abka ?? 35) * Math.PI / 180 : 0.8;
    FL.uFlKey = { value: new THREE.Vector2(Math.cos(a), Math.sin(a)) }; FL.uFlKeyK = { value: Number(P.abkk ?? 0.6) };
  }
  FL.uFlDsm = { value: Number(P.abdw ?? 1) }; FL.uFlRel = { value: Number(P.abrg ?? 2.2) };
  FL.uBtrN = { value: 0 }; FL.uBtrK = { value: Number(P.abbk ?? 0.9) };
  FL.uBtrA = { value: Array.from({ length: BTR_MAX }, () => new THREE.Vector4()) }; FL.uBtrB = { value: Array.from({ length: BTR_MAX }, () => new THREE.Vector4()) };
  // builders register buttresses: frame F, centre u on the wall face v = vF, outward side sd (+-1 along v), half width, depth, y range
  const addButtress = (F, u, vF, sd, hw, depth, y0, y1) => {
    const i = FL.uBtrN.value; if (i >= BTR_MAX) return;
    const [x, z] = F.xz(u, vF); const d = F.dir(1, 0, 0); const n = F.dir(0, 0, sd);
    const sg = (-d[2] * n[0] + d[0] * n[2]) > 0 ? 1 : -1; // n = sg * perp(u)
    FL.uBtrA.value[i].set(x, z, d[0], d[2]); FL.uBtrB.value[i].set(sg * hw, depth, y0, y1); FL.uBtrN.value = i + 1;
  };
  ctx.onUpdate(() => { const st = ctx.registry.floodlights?.state; if (st) FL.uFlK.value = st.k ?? 0; });
  const stone = new THREE.MeshStandardMaterial({ map: gr.albedo, normalMap: gr.normal, roughnessMap: gr.orm, aoMap: gr.orm, aoMapIntensity: 0.8, roughness: 1, metalness: 0, vertexColors: true });
  stone.normalScale.set(1.6, 1.6);
  stone.userData.bakedAO = true;
  patchMacro(stone, 1, FL);
  if (ctx.params?.abbeyds) stone.side = THREE.DoubleSide;
  const stoneTrim = new THREE.MeshStandardMaterial({ map: gr.albedo, normalMap: gr.normal, roughnessMap: gr.orm, roughness: 1, metalness: 0, vertexColors: true, color: new THREE.Color(1.06, 1.04, 1.0) });
  stoneTrim.normalScale.set(1.0, 1.0);
  stoneTrim.userData.bakedAO = true;
  patchMacro(stoneTrim, 0.7, FL);
  const roof = new THREE.MeshPhysicalMaterial({ specularIntensity: 0.35, map: sl.albedo, normalMap: sl.normal, aoMap: sl.orm, roughness: 0.8, color: 0x7b93c9, metalness: 0.0, vertexColors: true, envMapIntensity: 0.4 });
  roof.userData.bakedAO = true;
  // real floods sit at the wall feet and graze the masonry; the distant flood positions of the scene would light the
  // slate like the walls, so at night the roofs take only a fraction of the direct (flood) light and stay dark slate
  const roofNight = { value: 0 };
  roof.onBeforeCompile = (sh) => {
    sh.uniforms.uRoofNight = roofNight; sh.uniforms.uRoofBoost = { value: new THREE.Vector3(...String(P.abrb ?? '1,1,0').split(',').map(Number)) };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + 'uniform float uRoofNight; uniform vec3 uRoofBoost;')
      .replace('#include <color_fragment>', '#include <color_fragment>' + String.fromCharCode(10) + 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))) * vec3(0.82, 1.03, 0.98), uRoofBoost.z * uRoofNight);')
      .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse *= mix(1.0, 0.06 * uRoofBoost.x, uRoofNight); reflectedLight.directSpecular *= mix(1.0, 0.3, uRoofNight); reflectedLight.indirectDiffuse *= mix(1.0, uRoofBoost.y, uRoofNight); reflectedLight.indirectSpecular *= mix(1.0, uRoofBoost.y, uRoofNight);' + String.fromCharCode(10) + '#include <aomap_fragment>');
  };
  roof.customProgramCacheKey = () => 'abbey-roof-night3';
  const lead = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1, 0.11, 0.135), roughness: 0.7, metalness: 0.2, vertexColors: true });
  lead.userData.bakedAO = true;
  const cop = new THREE.MeshStandardMaterial({ map: cu, roughness: 0.45, metalness: 0.55, vertexColors: true });
  cop.userData.bakedAO = true;
  const gold = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.74, 0.34), roughness: 0.36, metalness: 0.82, vertexColors: true, emissive: new THREE.Color(0.9, 0.6, 0.25), emissiveIntensity: 0 });
  gold.userData.bakedAO = true;
  const glass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.008, 0.008, 0.009), roughness: 0.75, metalness: 0.0, vertexColors: true, envMapIntensity: 0.25 });
  glass.userData.bakedAO = true;
  const lit = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.04, 0.035, 0.03), roughness: 0.3, emissive: new THREE.Color(1.0, 1.0, 1.0), emissiveIntensity: 0, vertexColors: true });
  lit.userData.bakedAO = true;
  // lit windows: per-window brightness/hue from the vertex tint (set per window by the builders), leaded panes and
  // mullions, brighter low in the opening (lamps inside), so they read as warm glazed openings and not flat cards
  lit.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + 'varying vec3 vLtW; varying vec3 vLtN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + String.fromCharCode(10) + 'vLtW = (modelMatrix * vec4(transformed, 1.0)).xyz; vLtN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + 'varying vec3 vLtW; varying vec3 vLtN;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 n = normalize(vLtN); vec3 t = abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), n));
        float sx = dot(vLtW, t), sy = vLtW.y;
        float bars = 1.0 - 0.55 * (1.0 - smoothstep(0.02, 0.05, abs(fract(sx / 0.36) - 0.5) * 0.36))
                         - 0.45 * (1.0 - smoothstep(0.015, 0.04, abs(fract(sy / 0.42) - 0.5) * 0.42));
        float mull = 1.0 - 0.8 * (1.0 - smoothstep(0.04, 0.08, abs(fract(sx / 1.1 + 0.5) - 0.5) * 1.1));
        float d = clamp(distance(vLtW, cameraPosition) / 120.0 - 0.5, 0.0, 1.0);
        float pat = mix(max(bars, 0.15) * max(mull, 0.25), 0.72, d * 0.6);
        float glow = 0.8 + 0.35 * sin(sy * 1.3 + sx * 0.7) * 0.5;
        float rim = 0.6;
#ifdef MSM_BAKED_AO
        rim = vMsmAoBake;
#endif
        vec3 wc = mix(vec3(0.5, 0.13, 0.025), vec3(1.0, 0.52, 0.17), smoothstep(0.0, 0.85, rim));
        totalEmissiveRadiance = emissive * 1.3 * vColor.rgb * vec3(1.0, 0.9 + 0.1 * vColor.g, 0.8 + 0.2 * vColor.b) * wc * pat * glow;
      }`);
  };
  lit.customProgramCacheKey = () => 'abbey-lit-3';
  const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.018, 0.017, 0.016), roughness: 0.95, vertexColors: true }); // open belfry voids
  dark.userData.bakedAO = true;
  const setNight = (night) => {
    const k = THREE.MathUtils.smoothstep(night, 0.25, 0.75);
    roofNight.value = THREE.MathUtils.smoothstep(night, 0.2, 0.6);
    FL.uFlNight.value = flOn ? THREE.MathUtils.smoothstep(night, 0.25, 0.7) : 0; // near flood model only in the shots it is tuned for
    const st = ctx.registry.floodlights?.state; if (st) FL.uFlK.value = st.k ?? 0;
    lit.emissiveIntensity = Number(P.ablw ?? 1.6) * k;
    gold.emissiveIntensity = 0.12 * k; // stands in for floodlight bounce on the gilding (spots alone leave the metal dark from below)
  };
  setNight(ctx.tod?.night ?? 0);
  ctx.onTod((tod) => setNight(tod.night ?? 0));
  for (const m of [stoneTrim, cop, gold, lead, dark, glass, lit]) m.side = THREE.DoubleSide;
  const lawn = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.11, 0.17, 0.06), roughness: 0.95, vertexColors: true });
  lawn.userData.bakedAO = true;
  return { stone, stoneTrim, roof, lead, copper: cop, gold, glass, lit, dark, lawn, addButtress };
}
