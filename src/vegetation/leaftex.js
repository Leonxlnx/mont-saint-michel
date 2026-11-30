// Leaf atlas (4 x 4 tiles of 512 px): alpha-cut twig sprays per species, baked once on the GPU.
// Colours are stored gamma-2 encoded (sqrt of linear albedo); the leaf material squares them back.
// Tiles: 0,1 holm oak | 2,3 pedunculate oak | 4,5 ash (pinnate) | 6,7 sycamore (palmate) | 8 lime (cordate)
//        9 horse chestnut | 10 pine needles | 11 ivy | 12 shrub (hawthorn / blackthorn) | 13 grass tuft
//        14 fern frond | 15 heath / wildflowers
import { bakeTexture } from '../core/texbake.js';

export const TILE = { holm: [0, 1], oak: [2, 3], ash: [4, 5], syc: [6, 7], lime: [8], chestnut: [9], pine: [10], ivy: [11], shrub: [12], grass: [13], fern: [14], flower: [15] };

const GLSL = /* glsl */ `
// shape: 0 ellipse, 1 oak lobed, 2 palmate (sycamore), 3 needle, 4 cordate, 5 ivy, 6 small round, 7 grass blade, 8 fern pinna
float leafShape(int shape, float s, float t, float seed) {
  // s along the leaf 0..1, t across (in leaf lengths); returns signed inside distance (>0 inside)
  if (shape == 0) { float w = 0.21 * pow(max(sin(3.14159 * s), 0.0), 0.75) * (1.0 - 0.15 * s); return w - abs(t); }
  if (shape == 1) { float b = pow(max(s, 0.0), 0.55) * pow(max(1.0 - s, 0.0), 0.35) * 0.48; float lob = 0.72 + 0.28 * cos(s * 6.2832 * 3.5 + seed * 2.0); return b * lob - abs(t); }
  if (shape == 3) { return 0.012 - abs(t); }
  if (shape == 4) { float b = 0.42 * pow(max(sin(3.14159 * min(s * 1.15, 1.0)), 0.0), 0.6) * (1.0 - 0.45 * s) ; return b - abs(t); }
  if (shape == 6) { float w = 0.32 * pow(max(sin(3.14159 * s), 0.0), 0.6); return w - abs(t); }
  if (shape == 7) { float w = 0.035 * (1.0 - s); return w - abs(t); }
  if (shape == 8) { float w = 0.09 * pow(max(sin(3.14159 * s), 0.0), 0.5) * (0.8 + 0.2 * cos(s * 60.0)); return w - abs(t); }
  return -1.0;
}
// palmate leaves (sycamore / ivy / chestnut leaflets) evaluated in polar coordinates around the leaf centre
float palmate(vec2 q, float R, float lobes, float depth) {
  float a = atan(q.x, q.y); float r = length(q);
  float lobe = pow(abs(cos(a * lobes * 0.5)), 1.5);
  float lim = R * (1.0 - depth + depth * lobe) * (1.0 - 0.25 * smoothstep(1.9, 3.1, abs(a)));
  return lim - r;
}
vec3 leafCol(float h, vec3 base, float yellow) {
  vec3 c = base * (0.78 + 0.44 * h);
  c = mix(c, vec3(0.55, 0.50, 0.16), yellow * step(0.86, h));
  c = mix(c, vec3(0.42, 0.28, 0.12), yellow * 0.6 * step(0.965, h));
  return c;
}
vec4 bake(vec2 uv) {
  vec2 tg = floor(uv * 4.0); int tile = int(tg.y * 4.0 + tg.x);
  vec2 p = fract(uv * 4.0);
  // keep a margin so mip levels do not bleed between tiles
  p = (p - 0.5) * 1.06 + 0.5;
  float seed = float(tile) * 13.37;
  int shape = 0; int N = 14; float L = 0.2; float spread = 0.9; vec3 base = vec3(0.30, 0.40, 0.17); float yellow = 0.25; int arrange = 0;
  if (tile <= 1) { shape = 0; N = 26; L = 0.15; base = vec3(0.22, 0.29, 0.15); yellow = 0.1; }
  else if (tile <= 3) { shape = 1; N = 15; L = 0.24; base = vec3(0.29, 0.38, 0.16); yellow = 0.3; }
  else if (tile <= 5) { shape = 0; N = 22; L = 0.17; base = vec3(0.34, 0.44, 0.18); yellow = 0.35; arrange = 1; }
  else if (tile <= 7) { shape = 2; N = 9; L = 0.3; base = vec3(0.27, 0.37, 0.15); yellow = 0.25; }
  else if (tile == 8) { shape = 4; N = 11; L = 0.26; base = vec3(0.31, 0.41, 0.17); yellow = 0.35; }
  else if (tile == 9) { shape = 0; N = 21; L = 0.28; base = vec3(0.27, 0.38, 0.15); yellow = 0.45; arrange = 2; }
  else if (tile == 10) { shape = 3; N = 60; L = 0.32; base = vec3(0.22, 0.30, 0.18); yellow = 0.08; arrange = 3; }
  else if (tile == 11) { shape = 5; N = 13; L = 0.2; base = vec3(0.18, 0.27, 0.12); yellow = 0.05; }
  else if (tile == 12) { shape = 6; N = 30; L = 0.11; base = vec3(0.28, 0.35, 0.15); yellow = 0.3; }
  else if (tile == 13) { shape = 7; N = 34; L = 0.8; base = vec3(0.40, 0.46, 0.20); yellow = 0.55; arrange = 4; }
  else if (tile == 14) { shape = 8; N = 30; L = 0.3; base = vec3(0.28, 0.40, 0.14); yellow = 0.3; arrange = 5; }
  else { shape = 6; N = 40; L = 0.08; base = vec3(0.26, 0.33, 0.15); yellow = 0.2; arrange = 6; }
  float variant = mod(float(tile), 2.0);
  // stem: from bottom centre, gently curved
  float bend = (msm_hash11(seed + 1.0) - 0.5) * 0.25;
  float best = -1.0; vec3 col = vec3(0.0); float alpha = 0.0;
  // twig
  if (arrange < 3 || arrange == 5) {
    float sy = clamp((p.y - 0.03) / 0.9, 0.0, 1.0);
    float sx = 0.5 + bend * sy * sy;
    float d = abs(p.x - sx) - mix(0.009, 0.003, sy);
    if (d < 0.0 && p.y > 0.02 && p.y < 0.93) { alpha = 1.0; col = vec3(0.24, 0.17, 0.10); }
  }
  for (int i = 0; i < 64; i++) {
    if (i >= N) break;
    float fi = float(i); float h = msm_hash11(seed + fi * 3.1 + variant * 17.0);
    vec2 b; vec2 dir; float len = L * (0.75 + 0.35 * msm_hash11(seed + fi * 7.7));
    if (arrange == 0 || arrange == 2 || arrange == 5) {
      // alternate leaves along the stem, getting smaller toward the tip; last one terminal
      float t = 0.08 + 0.86 * fi / float(N);
      float sx = 0.5 + bend * t * t;
      b = vec2(sx, 0.03 + 0.9 * t);
      float side = mod(fi, 2.0) < 1.0 ? -1.0 : 1.0;
      float ang = side * (0.75 + 0.5 * msm_hash11(seed + fi)) * (1.0 - 0.6 * t);
      if (i == N - 1) ang = bend * 1.5;
      if (arrange == 5) ang = side * 1.35;
      dir = vec2(sin(ang), cos(ang));
      len *= 1.0 - 0.45 * t;
      if (arrange == 5) len = L * (1.0 - t) * 0.9 + 0.03;
      if (arrange == 2) { // horse chestnut: palmate compound, 5-7 leaflets from 3 points
        float grp = floor(fi / 7.0); float k = mod(fi, 7.0);
        b = vec2(0.5 + (grp - 1.0) * 0.18, 0.35 + grp * 0.12 + 0.12 * abs(grp - 1.0));
        float a2 = (k - 3.0) * 0.42 + (grp - 1.0) * 0.5; dir = vec2(sin(a2), cos(a2)); len = L * (1.0 - 0.18 * abs(k - 3.0));
      }
    } else if (arrange == 1) {
      // pinnate: leaflet pairs along a rachis
      float pr = floor(fi / 2.0); float t = 0.1 + 0.8 * pr / (float(N) * 0.5);
      b = vec2(0.5 + bend * t, 0.05 + 0.88 * t);
      float side = mod(fi, 2.0) < 1.0 ? -1.0 : 1.0;
      float ang = side * 1.05; if (i == N - 1) ang = 0.0;
      dir = vec2(sin(ang), cos(ang)); len = L * (0.85 + 0.15 * h);
    } else if (arrange == 3) {
      // pine: fascicles of needles radiating from 3 shoots
      float shoot = mod(fi, 3.0);
      vec2 o = vec2(0.5 + (shoot - 1.0) * 0.2, 0.15 + 0.12 * abs(shoot - 1.0));
      float a = (h - 0.5) * 2.6 + (shoot - 1.0) * 0.5;
      float along = msm_hash11(seed + fi * 1.3) * 0.5;
      b = o + vec2(sin((shoot - 1.0) * 0.5), cos((shoot - 1.0) * 0.5)) * along;
      dir = vec2(sin(a), cos(a)); len = L * (0.7 + 0.3 * h);
    } else if (arrange == 4) {
      // grass tuft: blades from the bottom centre fanning out
      float a = (h - 0.5) * 1.3; b = vec2(0.5 + (msm_hash11(seed + fi * 5.1) - 0.5) * 0.15, 0.0);
      dir = normalize(vec2(sin(a), cos(a))); len = L * (0.5 + 0.5 * msm_hash11(seed + fi * 2.9));
    } else {
      // heath: scattered small leaves + flowers in a dome
      vec2 c = vec2(msm_hash11(seed + fi * 1.7), msm_hash11(seed + fi * 2.3) * 0.8 + 0.1);
      b = c; float a = (h - 0.5) * 6.28; dir = vec2(sin(a), cos(a));
    }
    vec2 q = p - b;
    float s = dot(q, dir) / len; float tt = (dir.x * q.y - dir.y * q.x) / len;
    // blade curvature for grass
    if (arrange == 4) tt += s * s * (h - 0.5) * 0.4;
    float inside;
    if (shape == 2) inside = palmate(vec2(tt, s - 0.48) * len, len * 0.5, 5.0, 0.42);
    else if (shape == 5) inside = palmate(vec2(tt, s - 0.45) * len, len * 0.5, 3.0 + step(0.5, h) * 2.0, 0.35);
    else inside = leafShape(shape, s, tt, h) * len;
    if (inside > 0.0 && s > -0.02 && s < 1.02) {
      // per leaf colour, vein, edge darkening, light from above
      vec3 c = leafCol(h, base, yellow);
      float vein = 1.0 - smoothstep(0.0, 0.006, abs(tt * len));
      c = mix(c, c * 1.35 + 0.02, vein * 0.5);
      float sideVein = 1.0 - smoothstep(0.0, 0.004, abs(fract((s + abs(tt) * 1.2) * 7.0) - 0.5) * len * 0.2);
      c *= 1.0 - sideVein * 0.06 * step(0.5, float(shape != 3 && shape != 7));
      c *= 0.82 + 0.18 * smoothstep(0.0, 0.02, inside);
      c *= 0.9 + 0.1 * msm_vnoise(p * 90.0 + fi);
      if (arrange == 6 && h > 0.6) { c = mix(vec3(0.55, 0.25, 0.48), vec3(0.85, 0.75, 0.30), step(0.85, h)); }
      if (inside > best) { best = inside; col = c; alpha = 1.0; }
    }
    // petiole / rachis
    if (arrange == 1 && abs(p.x - (0.5 + bend * clamp((p.y - 0.05) / 0.88, 0.0, 1.0))) < 0.004 && p.y > 0.03 && p.y < 0.92) { alpha = 1.0; col = vec3(0.30, 0.33, 0.14); }
  }
  if (p.x < 0.01 || p.x > 0.99 || p.y < 0.005 || p.y > 0.99) alpha = 0.0;
  return vec4(clamp(col, 0.0, 1.0), alpha); // values are already gamma-2 encoded (linear = col^2)
}
`;

export function makeLeafAtlas(renderer) {
  return bakeTexture(renderer, { key: 'veg-leaf-atlas', size: 2048, glsl: GLSL, colorSpace: 'linear', wrap: 'clamp', anisotropy: 8 });
}

// bark: vertical fissures + plates, gamma-2 encoded grey (tinted per species by instance colour)
export function makeBarkTexture(renderer) {
  return bakeTexture(renderer, {
    key: 'veg-bark', size: 1024, colorSpace: 'linear',
    glsl: /* glsl */ `
float tn(vec2 uv, vec2 f, float seed) { vec2 a = uv * 6.2831853; return msm_snoise(vec3(cos(a.x) * f.x * 0.159, sin(a.x) * f.x * 0.159, cos(a.y) * f.y * 0.159 + seed) + vec3(seed, 0.0, sin(a.y) * f.y * 0.159)); }
vec4 bake(vec2 uv) {
  float fis = 0.0;
  for (int i = 0; i < 4; i++) fis += tn(uv, vec2(10.0, 2.0) * pow(2.0, float(i)), float(i) * 3.0) * pow(0.5, float(i));
  float ridges = smoothstep(-0.25, 0.35, fis);
  float lich = smoothstep(0.35, 0.6, tn(uv, vec2(6.0, 3.0), 9.0) * 0.6 + tn(uv, vec2(24.0, 12.0), 4.0) * 0.4);
  vec3 c = mix(vec3(0.05, 0.045, 0.04), vec3(0.20, 0.19, 0.17), ridges);
  c = mix(c, vec3(0.20, 0.26, 0.12), lich * 0.6);
  return vec4(sqrt(c), 1.0);
}` });
}
