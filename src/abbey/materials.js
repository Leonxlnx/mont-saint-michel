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
      vec3 base = vec3(0.43, 0.395, 0.34);
      vec3 warm = vec3(0.50, 0.415, 0.31), grey = vec3(0.40, 0.39, 0.37), dark = vec3(0.30, 0.28, 0.255);
      float t1 = ph(vec2(id * 97.0, 1.0), vec2(4096.0)), t2 = ph(vec2(id * 61.0, 2.0), vec2(4096.0));
      vec3 c = mix(base, warm, smoothstep(0.55, 1.0, t1) * 0.9);
      c = mix(c, grey, smoothstep(0.6, 1.0, t2) * 0.8);
      c = mix(c, dark, smoothstep(0.82, 1.0, ph(vec2(id * 31.0, 3.0), vec2(4096.0))) * 0.7);
      c *= 0.8 + 0.4 * id;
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
      vec3 c = vec3(0.125, 0.132, 0.15);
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
      vec3 n = normalize(vec3((hl - hr) * s, (hd - hu) * s, 0.25)); return vec4(n * 0.5 + 0.5, 1.0); }` });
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
      vec3 verd = vec3(0.27, 0.42, 0.36), dark = vec3(0.12, 0.15, 0.13), bronze = vec3(0.24, 0.2, 0.14);
      vec3 c = mix(verd, dark, smoothstep(0.35, 0.7, s) * 0.8);
      c = mix(c, bronze, smoothstep(0.62, 0.8, p) * 0.5);
      c *= 0.85 + 0.3 * pfbm(uv, 128.0, 3);
      return vec4(c, 1.0); }` });
}

// macro weathering patched into the granite material: rain streaks, tone drift, damp/algae near the bottom, dirt on north faces
function patchMacro(m, strength = 1) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMacro = { value: strength };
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
        diffuseColor.rgb *= 1.0 - uMacro * (0.22 * st + 0.22 * (big - 0.5));
        float warmP = smoothstep(0.35, 0.85, abN(wp.xz * 0.06 + wp.y * 0.04 + 3.0));
        float greyP = smoothstep(0.45, 0.9, abN(wp.xz * 0.09 - wp.y * 0.07 + 11.0));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.08, 0.98, 0.84), uMacro * warmP * 0.8);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.88, 0.9), uMacro * greyP * 0.7);
        // greenish-dark algae on north faces and low parts
        float north = smoothstep(-0.1, 0.8, -nn.z) * vert;
        float damp = north * (0.55 + 0.45 * smoothstep(0.3, 0.75, abN(vec2(sx * 0.7, wp.y * 0.06))));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.68, 0.58), uMacro * damp * 0.8);
        float low = 1.0 - smoothstep(55.0, 75.0, wp.y);
        diffuseColor.rgb *= 1.0 - uMacro * low * 0.15 * vert;
        // tops of horizontal surfaces: lichen-pale and dirt
        float up = smoothstep(0.6, 0.95, nn.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.86, 0.8), up * 0.5 * uMacro);
      }`);
  };
  m.customProgramCacheKey = () => 'abbey-macro-' + strength;
}

export function makeMaterials(ctx) {
  const r = ctx.renderer;
  const gr = granite(r, 'abbey-granite');
  const sl = slate(r, 'abbey-slate');
  const cu = copper(r, 'abbey-copper');
  const rep = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  [gr.albedo, gr.normal, gr.orm, sl.albedo, sl.normal, sl.orm, cu].forEach(rep);
  const stone = new THREE.MeshStandardMaterial({ map: gr.albedo, normalMap: gr.normal, roughnessMap: gr.orm, aoMap: gr.orm, aoMapIntensity: 0.8, roughness: 1, metalness: 0, vertexColors: true });
  stone.normalScale.set(1.6, 1.6);
  stone.userData.bakedAO = true;
  patchMacro(stone, 1);
  const stoneTrim = new THREE.MeshStandardMaterial({ map: gr.albedo, normalMap: gr.normal, roughnessMap: gr.orm, roughness: 1, metalness: 0, vertexColors: true, color: new THREE.Color(1.06, 1.04, 1.0) });
  stoneTrim.normalScale.set(1.0, 1.0);
  stoneTrim.userData.bakedAO = true;
  patchMacro(stoneTrim, 0.7);
  const roof = new THREE.MeshStandardMaterial({ map: sl.albedo, normalMap: sl.normal, roughnessMap: sl.orm, aoMap: sl.orm, roughness: 1, metalness: 0.05, vertexColors: true });
  roof.userData.bakedAO = true;
  const lead = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.165, 0.17), roughness: 0.7, metalness: 0.2, vertexColors: true });
  lead.userData.bakedAO = true;
  const cop = new THREE.MeshStandardMaterial({ map: cu, roughness: 0.55, metalness: 0.35, vertexColors: true });
  cop.userData.bakedAO = true;
  const gold = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.0, 0.74, 0.34), roughness: 0.36, metalness: 0.82, vertexColors: true, emissive: new THREE.Color(0.9, 0.6, 0.25), emissiveIntensity: 0 });
  gold.userData.bakedAO = true;
  const glass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.025, 0.028, 0.032), roughness: 0.12, metalness: 0.0, vertexColors: true });
  glass.userData.bakedAO = true;
  const lit = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.04, 0.035, 0.03), roughness: 0.3, emissive: new THREE.Color(1.0, 0.6, 0.28), emissiveIntensity: 0, vertexColors: true });
  lit.userData.bakedAO = true;
  const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.018, 0.017, 0.016), roughness: 0.95, vertexColors: true }); // open belfry voids
  dark.userData.bakedAO = true;
  const setNight = (night) => {
    const k = THREE.MathUtils.smoothstep(night, 0.25, 0.75);
    lit.emissiveIntensity = 2.6 * k;
    gold.emissiveIntensity = 0.12 * k; // stands in for floodlight bounce on the gilding (spots alone leave the metal dark from below)
  };
  setNight(ctx.tod?.night ?? 0);
  ctx.onTod((tod) => setNight(tod.night ?? 0));
  for (const m of [stoneTrim, cop, gold, lead, dark, glass, lit]) m.side = THREE.DoubleSide;
  const lawn = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.11, 0.17, 0.06), roughness: 0.95, vertexColors: true });
  lawn.userData.bakedAO = true;
  return { stone, stoneTrim, roof, lead, copper: cop, gold, glass, lit, dark, lawn };
}
