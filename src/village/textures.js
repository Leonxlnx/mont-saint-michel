// Baked tiling textures for the village: granite masonry, slate, setts, wood, lime render.
// Each material: albedo (sRGB rgb + roughness in alpha) and normal (rgb + cavity AO in alpha).
import { bakeTexture } from '../core/texbake.js';

const PERIODIC = /* glsl */ `
vec2 pgrad(vec2 i, vec2 per, float seed) { i = mod(i, per); float a = 6.2831853 * msm_hash12(i * 1.37 + vec2(seed * 7.1, seed * 3.3)); return vec2(cos(a), sin(a)); }
float pnoise(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(pgrad(i, per, seed), f), b = dot(pgrad(i + vec2(1, 0), per, seed), f - vec2(1, 0));
  float c = dot(pgrad(i + vec2(0, 1), per, seed), f - vec2(0, 1)), d = dot(pgrad(i + vec2(1, 1), per, seed), f - vec2(1, 1));
  return 1.4 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// fbm periodic over uv in [0,1): base frequency f0 (integer)
float pfbm(vec2 uv, float f0, int oct, float seed) {
  float s = 0.0, a = 0.5, f = f0;
  for (int i = 0; i < 10; i++) { if (i >= oct) break; s += a * pnoise(uv * f, vec2(f), seed + float(i) * 1.7); f *= 2.0; a *= 0.5; }
  return s;
}
float phash(vec2 i, vec2 per, float seed) { i = mod(i, per); return msm_hash12(i + vec2(seed * 13.7, seed * 5.1)); }
// periodic worley (F1, id) over uv*f with period f
vec2 pworley(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = fract(p); float d1 = 9.0; float id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 c = mod(i + g, per);
    vec2 o = vec2(msm_hash12(c + seed), msm_hash12(c * 1.31 + seed + 7.0));
    vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d1 = d; id = msm_hash12(c * 0.71 + seed + 3.0); }
  }
  return vec2(sqrt(d1), id);
}
// irregular coursed blocks: returns (dist to cell edge in metres, block id, local y in block 0..1, row id)
// T = tile size metres, N rows, row widths ~ avgW metres
vec4 courses(vec2 uv, float T, float N, float avgW, float jitR, float jitC, float seed, out vec2 cellSize) {
  float v = uv.y * N; float r = floor(v);
  float y0 = r + jitR * (phash(vec2(r, 0.0), vec2(N, 1.0), seed) - 0.5);
  float y1 = r + 1.0 + jitR * (phash(vec2(r + 1.0, 0.0), vec2(N, 1.0), seed) - 0.5);
  if (v < y0) { r -= 1.0; y1 = y0; y0 = r + jitR * (phash(vec2(r, 0.0), vec2(N, 1.0), seed) - 0.5); }
  else if (v >= y1) { r += 1.0; y0 = y1; y1 = r + 1.0 + jitR * (phash(vec2(r + 1.0, 0.0), vec2(N, 1.0), seed) - 0.5); }
  float rr = mod(r, N);
  float M = floor(T / avgW * (0.75 + 0.5 * phash(vec2(rr, 3.0), vec2(N, 9.0), seed)));
  float off = phash(vec2(rr, 5.0), vec2(N, 9.0), seed);
  float u = uv.x * M + off; float c = floor(u);
  float x0 = c + jitC * (phash(vec2(rr, c), vec2(N, M), seed + 2.0) - 0.5);
  float x1 = c + 1.0 + jitC * (phash(vec2(rr, c + 1.0), vec2(N, M), seed + 2.0) - 0.5);
  if (u < x0) { c -= 1.0; x1 = x0; x0 = c + jitC * (phash(vec2(rr, c), vec2(N, M), seed + 2.0) - 0.5); }
  else if (u >= x1) { c += 1.0; x0 = x1; x1 = c + 1.0 + jitC * (phash(vec2(rr, c + 1.0), vec2(N, M), seed + 2.0) - 0.5); }
  float wm = (x1 - x0) / M * T, hm = (y1 - y0) / N * T;
  float dx = min(u - x0, x1 - u) / M * T, dy = min(v - y0, y1 - v) / N * T;
  cellSize = vec2(wm, hm);
  float id = phash(vec2(rr, mod(c, M)), vec2(N, M), seed + 9.0);
  return vec4(dx, dy, id, (v - y0) / (y1 - y0));
}
`;

// ---------------------------------------------------------------- granite coursed rubble, 4 m tile
const GRANITE_COL = /* glsl */ `
vec3 graniteCol(float id, vec2 uv) {
  vec3 g0 = vec3(0.47, 0.44, 0.39), g1 = vec3(0.52, 0.44, 0.34), g2 = vec3(0.37, 0.36, 0.34), g3 = vec3(0.58, 0.48, 0.33),
       g4 = vec3(0.50, 0.38, 0.28), g5 = vec3(0.60, 0.57, 0.51), g6 = vec3(0.43, 0.40, 0.36);
  float k = fract(id * 7.13);
  vec3 sc = k < 0.22 ? g0 : k < 0.4 ? g1 : k < 0.55 ? g2 : k < 0.67 ? g3 : k < 0.77 ? g4 : k < 0.86 ? g5 : g6;
  sc *= 0.84 + 0.3 * fract(id * 31.7);
  float sp = msm_hash12(floor(uv * 1800.0));
  sc *= sp > 0.92 ? 0.55 : sp < 0.07 ? 1.22 : 1.0;
  sc *= 1.0 + 0.14 * pfbm(uv + id, 24.0, 4, 10.0);
  return sc;
}
`;
const MASONRY = PERIODIC + GRANITE_COL + /* glsl */ `
void masonry(vec2 uv, out float h, out vec3 col, out float rough) {
  const float T = 4.0;
  vec2 warp = vec2(pfbm(uv, 8.0, 3, 1.0), pfbm(uv, 8.0, 3, 2.0)) * 0.012;
  vec2 cs; vec4 c = courses(uv + warp, T, 13.0, 0.5, 0.8, 0.85, 3.0, cs);
  float id = c.z; float dy = c.y; float dx = c.x;
  // split tall cells into two stacked stones, wide cells into two
  if (cs.y > 0.28 && fract(id * 5.7) < 0.5) { float sp = 0.3 + 0.4 * fract(id * 3.1); dy = min(dy, abs(c.w - sp) * cs.y); id = fract(id + step(sp, c.w) * 0.371); }
  if (cs.x > 0.62 && fract(id * 9.1) < 0.5) { float sx = 0.35 + 0.3 * fract(id * 4.3); float lx = fract((uv.x + warp.x) * 97.0) ; dx = dx; }
  float edgeN = pfbm(uv + id, 32.0, 3, 4.0) * 0.035 + pfbm(uv, 128.0, 2, 5.0) * 0.006;
  float d = min(dx, dy) + edgeN;
  float gap = 0.012 + 0.012 * fract(id * 13.3);
  float stone = smoothstep(gap, gap + 0.03, d);
  float dome = smoothstep(0.0, 0.14, d) * (0.6 + 0.4 * fract(id * 17.0));
  float grain = pfbm(uv, 160.0, 3, 7.0);
  float chip = smoothstep(0.3, 0.6, pfbm(uv, 48.0, 3, 8.0)) * (1.0 - smoothstep(0.0, 0.06, d));
  float pits = smoothstep(0.55, 0.7, pfbm(uv, 220.0, 2, 14.0));
  h = stone * (0.55 + 0.38 * dome - 0.28 * chip - 0.05 * pits) + grain * 0.07 * stone + (1.0 - stone) * (0.04 + 0.05 * pfbm(uv, 140.0, 2, 9.0));
  vec3 sc = graniteCol(id, uv);
  float lich = smoothstep(0.3, 0.55, pfbm(uv, 6.0, 5, 11.0));
  float lspot = smoothstep(0.55, 0.62, pfbm(uv, 36.0, 3, 12.0));
  sc = mix(sc, vec3(0.6, 0.6, 0.53), lich * 0.3 * stone);
  sc = mix(sc, vec3(0.72, 0.6, 0.26), lspot * lich * 0.55 * stone);
  vec3 mortar = mix(vec3(0.24, 0.22, 0.19), vec3(0.42, 0.38, 0.31), smoothstep(-0.2, 0.4, pfbm(uv, 70.0, 3, 13.0)));
  col = mix(mortar * (0.6 + 0.4 * smoothstep(0.0, 0.02, d)), sc * (0.8 + 0.2 * dome), stone);
  rough = mix(0.98, 0.84 - 0.1 * dome, stone);
}
`;
const ASHLAR = PERIODIC + GRANITE_COL + /* glsl */ `
void ashlar(vec2 uv, out float h, out vec3 col, out float rough) {
  const float T = 4.0;
  vec2 cs; vec4 c = courses(uv, T, 11.0, 0.68, 0.3, 0.45, 41.0, cs);
  float id = c.z;
  float edgeN = pfbm(uv + id, 40.0, 3, 4.0) * 0.008;
  float d = min(c.x, c.y) + edgeN;
  float gap = 0.006 + 0.004 * fract(id * 13.3);
  float stone = smoothstep(gap, gap + 0.012, d);
  float bev = smoothstep(0.0, 0.03, d);
  float chip = smoothstep(0.45, 0.65, pfbm(uv, 60.0, 3, 8.0)) * (1.0 - smoothstep(0.0, 0.035, d));
  float tool = pnoise(vec2(uv.x * 900.0 + pfbm(uv, 16.0, 2, 3.0) * 6.0, uv.y * 40.0), vec2(900.0, 40.0), 5.0);
  float grain = pfbm(uv, 180.0, 3, 7.0);
  h = stone * (0.62 + 0.25 * bev - 0.3 * chip + 0.03 * tool) + grain * 0.05 * stone + (1.0 - stone) * 0.1;
  vec3 sc = graniteCol(id * 0.6 + 0.2, uv) * 1.03;
  float lich = smoothstep(0.32, 0.55, pfbm(uv, 5.0, 5, 11.0));
  sc = mix(sc, vec3(0.62, 0.61, 0.55), lich * 0.3);
  sc = mix(sc, vec3(0.7, 0.6, 0.3), smoothstep(0.58, 0.64, pfbm(uv, 30.0, 3, 12.0)) * lich * 0.5);
  vec3 mortar = vec3(0.36, 0.33, 0.29) * (0.85 + 0.2 * pfbm(uv, 60.0, 3, 13.0));
  col = mix(mortar, sc * (0.9 + 0.1 * bev), stone);
  rough = mix(0.95, 0.8, stone);
}
`;

const SLATE = PERIODIC + /* glsl */ `
void slate(vec2 uv, out float h, out vec3 col, out float rough) {
  // 2 m tile: 16 courses of 0.125 m exposure, slates ~0.22-0.3 m wide, half-bond
  const float N = 16.0;
  float v = uv.y * N; float r = floor(v); float fy = fract(v);
  float M = 8.0;
  float u = uv.x * M + (mod(r, 2.0) * 0.5) + 0.18 * (phash(vec2(r, 0.0), vec2(N, 1.0), 2.0) - 0.5);
  float c = floor(u); float fx = fract(u);
  float jx = 0.25 * (phash(vec2(r, c), vec2(N, M), 3.0) - 0.5);
  float fxx = fract(u + jx * fy * 0.0);
  float id = phash(vec2(mod(r, N), mod(c, M)), vec2(N, M), 4.0);
  float side = min(fxx, 1.0 - fxx) * 0.25;           // metres to the vertical joint
  float bottom = fy * 0.125;                           // metres above the lower edge
  float jw = 0.003 + 0.004 * id;
  float slateM = smoothstep(jw, jw + 0.004, side);
  float tilt = (phash(vec2(r, c), vec2(N, M), 6.0) - 0.5) * 0.3;
  float corner = 1.0 - smoothstep(0.0, 0.02, length(vec2(min(fxx, 1.0 - fxx) * 0.25, bottom)) - 0.015 * id);
  h = 0.35 + 0.55 * fy + tilt * (fxx - 0.5) + 0.04 * pfbm(uv, 64.0, 3, 7.0);
  h *= slateM; h -= corner * 0.3;
  vec3 base = vec3(0.27, 0.29, 0.33);
  base *= 0.82 + 0.36 * id;
  base = mix(base, vec3(0.36, 0.34, 0.32), step(0.86, fract(id * 13.1)) * 0.6);
  base *= 1.0 + 0.10 * pfbm(uv, 48.0, 3, 8.0);
  base *= mix(0.72, 1.0, smoothstep(0.0, 0.25, fy));     // shadow under the course above
  // lichen spots (yellow-orange) and grey crust, moss in the lower area of courses
  float lw = pworley(uv * 70.0, vec2(70.0), 9.0).x;
  float lz = smoothstep(0.15, 0.5, pfbm(uv, 3.0, 4, 10.0));
  float spot = (1.0 - smoothstep(0.18, 0.32, lw)) * lz;
  base = mix(base, vec3(0.72, 0.62, 0.30), spot * 0.7);
  base = mix(base, vec3(0.55, 0.56, 0.52), smoothstep(0.35, 0.65, pfbm(uv, 12.0, 4, 11.0)) * 0.35);
  col = mix(vec3(0.05, 0.05, 0.06), base, slateM);
  rough = mix(0.95, 0.62 + 0.25 * spot, slateM);
}
`;

const SETTS = PERIODIC + /* glsl */ `
void setts(vec2 uv, out float h, out vec3 col, out float rough) {
  // 2 m tile: rows across the street (y) of 0.14 m, setts ~0.16-0.24 m long
  vec2 cs; vec4 c = courses(uv, 2.0, 16.0, 0.135, 0.25, 0.55, 21.0, cs);
  float d = min(c.x, c.y) + pfbm(uv + c.z, 40.0, 2, 3.0) * 0.008;
  float gap = 0.008 + 0.006 * c.z;
  float s = smoothstep(gap, gap + 0.018, d);
  float dome = smoothstep(0.0, 0.05, d);
  float grain = pfbm(uv, 128.0, 2, 4.0);
  h = s * (0.6 + 0.3 * dome) + grain * 0.04 * s + (1.0 - s) * 0.05;
  float id = c.z;
  vec3 g = mix(vec3(0.42, 0.41, 0.40), vec3(0.50, 0.45, 0.40), fract(id * 5.3));
  g *= 0.8 + 0.35 * fract(id * 17.9);
  float sp = msm_hash12(floor(uv * 1600.0)); g *= sp > 0.94 ? 0.6 : sp < 0.05 ? 1.2 : 1.0;
  vec3 joint = mix(vec3(0.24, 0.21, 0.16), vec3(0.12, 0.15, 0.08), smoothstep(0.1, 0.6, pfbm(uv, 20.0, 3, 6.0)));
  col = mix(joint, g * (0.85 + 0.15 * dome), s);
  rough = mix(0.95, 0.55 - 0.15 * dome, s);
}
`;

const WOOD = PERIODIC + /* glsl */ `
void wood(vec2 uv, out float h, out vec3 col, out float rough) {
  // 1 m tile: vertical planks 7 per metre, grain along v
  float P = 7.0; float x = uv.x * P; float pc = floor(x); float fx = fract(x);
  float id = phash(vec2(pc, 0.0), vec2(P, 1.0), 1.0);
  float gap = smoothstep(0.0, 0.03, fx) * smoothstep(1.0, 0.97, fx);
  vec2 g = vec2(uv.x * 40.0, uv.y * 3.0);
  float grain = pnoise(vec2(uv.x * 56.0 + pfbm(uv, 4.0, 3, 2.0) * 2.0, uv.y * 4.0), vec2(56.0, 4.0), 3.0 + id);
  float fine = pnoise(vec2(uv.x * 224.0, uv.y * 8.0), vec2(224.0, 8.0), 5.0);
  float knot = 1.0 - smoothstep(0.0, 0.05, pworley(uv * vec2(7.0, 3.0), vec2(7.0, 3.0), 6.0 + id).x - 0.02);
  h = gap * (0.7 + 0.08 * grain + 0.04 * fine) - knot * 0.05;
  vec3 c0 = vec3(0.62, 0.55, 0.46) * (0.85 + 0.3 * id);
  c0 *= 0.85 + 0.15 * (0.5 + 0.5 * grain) + 0.05 * fine;
  c0 = mix(c0, c0 * 0.55, knot);
  col = mix(c0 * 0.35, c0, gap);
  rough = mix(0.9, 0.62 + 0.1 * fine, gap);
}
`;

const PLASTER = PERIODIC + /* glsl */ `
void plaster(vec2 uv, out float h, out vec3 col, out float rough) {
  float n = pfbm(uv, 8.0, 6, 1.0); float m = pfbm(uv, 3.0, 4, 2.0);
  float crack = smoothstep(0.02, 0.0, abs(pfbm(uv, 5.0, 5, 3.0))) * smoothstep(0.2, 0.4, pfbm(uv, 4.0, 3, 4.0));
  h = 0.5 + 0.18 * n + 0.04 * pfbm(uv, 64.0, 3, 5.0) - crack * 0.15;
  col = vec3(0.90, 0.87, 0.80) * (0.92 + 0.10 * m) * (1.0 - 0.05 * n);
  col = mix(col, vec3(0.70, 0.66, 0.58), smoothstep(0.25, 0.55, pfbm(uv + vec2(0.0, uv.y * 0.3), 6.0, 4, 6.0)) * 0.35);
  col *= 1.0 - crack * 0.35;
  rough = 0.9;
}
`;

function pair(renderer, key, src, fn, size, strength) {
  const albedo = bakeTexture(renderer, {
    key: 'village-' + key + '-a', size, colorSpace: 'srgb',
    glsl: src + `vec4 bake(vec2 uv) { float h; vec3 c; float r; ${fn}(uv, h, c, r); return vec4(c, r); }`,
  });
  const normal = bakeTexture(renderer, {
    key: 'village-' + key + '-n', size,
    glsl: src + `vec4 bake(vec2 uv) {
      float e = 1.0 / ${size.toFixed(1)}; float h0, h1, h2, h3; vec3 c; float r;
      ${fn}(uv + vec2(e, 0.0), h0, c, r); ${fn}(uv - vec2(e, 0.0), h1, c, r);
      ${fn}(uv + vec2(0.0, e), h2, c, r); ${fn}(uv - vec2(0.0, e), h3, c, r);
      float hc; ${fn}(uv, hc, c, r);
      vec3 n = normalize(vec3((h1 - h0) * ${strength.toFixed(2)}, (h3 - h2) * ${strength.toFixed(2)}, 1.0));
      float ao = clamp(0.35 + 0.9 * hc, 0.0, 1.0);
      return vec4(n * 0.5 + 0.5, ao); }`,
  });
  return { albedo, normal };
}

export function bakeVillageTextures(renderer, quality) {
  const big = 2048, mid = 1024;
  return {
    masonry: pair(renderer, 'masonry2', MASONRY, 'masonry', big, 10.0),
    ashlar: pair(renderer, 'ashlar', ASHLAR, 'ashlar', big, 9.0),
    slate: pair(renderer, 'slate', SLATE, 'slate', mid * 2, 7.0),
    setts: pair(renderer, 'setts2', SETTS, 'setts', big, 8.0),
    wood: pair(renderer, 'wood', WOOD, 'wood', mid, 6.0),
    plaster: pair(renderer, 'plaster', PLASTER, 'plaster', mid, 4.0),
  };
}
