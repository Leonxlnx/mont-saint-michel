// Shared GLSL snippets. Paste NOISE_GLSL into any shader (ShaderMaterial, onBeforeCompile, texture bakes).
// All functions are deterministic (no time / random input).

export const NOISE_GLSL = /* glsl */ `
#ifndef MSM_NOISE
#define MSM_NOISE
float msm_hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float msm_hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float msm_hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 msm_hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3 msm_hash33(vec3 p3) { p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }

// value noise, C2 smooth, range 0..1
float msm_vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = msm_hash12(i), b = msm_hash12(i + vec2(1, 0)), c = msm_hash12(i + vec2(0, 1)), d = msm_hash12(i + vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float msm_vnoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(msm_hash13(i), msm_hash13(i + vec3(1,0,0)), u.x), mix(msm_hash13(i + vec3(0,1,0)), msm_hash13(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(msm_hash13(i + vec3(0,0,1)), msm_hash13(i + vec3(1,0,1)), u.x), mix(msm_hash13(i + vec3(0,1,1)), msm_hash13(i + vec3(1,1,1)), u.x), u.y), u.z);
}
// gradient (Perlin-style) noise, range about -1..1
vec2 msm_grad2(vec2 p) { float a = 6.2831853 * msm_hash12(p); return vec2(cos(a), sin(a)); }
float msm_gnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(msm_grad2(i), f), b = dot(msm_grad2(i + vec2(1,0)), f - vec2(1,0));
  float c = dot(msm_grad2(i + vec2(0,1)), f - vec2(0,1)), d = dot(msm_grad2(i + vec2(1,1)), f - vec2(1,1));
  return 1.4 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// 3D simplex noise (Ashima / Stefan Gustavson, MIT), range about -1..1
vec3 msm_mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 msm_mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 msm_permute(vec4 x) { return msm_mod289(((x * 34.0) + 10.0) * x); }
float msm_snoise(vec3 v) {
  const vec2 C = vec2(1.0/6.0, 1.0/3.0); const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy)); vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz); vec3 l = 1.0 - g; vec3 i1 = min(g.xyz, l.zxy); vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx; vec3 x2 = x0 - i2 + C.yyy; vec3 x3 = x0 - D.yyy;
  i = msm_mod289(i);
  vec4 p = msm_permute(msm_permute(msm_permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857; vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z); vec4 x_ = floor(j * ns.z); vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy; vec4 y = y_ * ns.x + ns.yyyy; vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy); vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0; vec4 s1 = floor(b1) * 2.0 + 1.0; vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy; vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x); vec3 p1 = vec3(a0.zw, h.y); vec3 p2 = vec3(a1.xy, h.z); vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = inversesqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0); m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
float msm_fbm(vec2 p, int oct) { float s = 0.0, a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8); for (int i = 0; i < 12; i++) { if (i >= oct) break; s += a * msm_gnoise(p); p = r * p * 2.03 + 17.1; a *= 0.5; } return s; }
float msm_fbm(vec3 p, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < 12; i++) { if (i >= oct) break; s += a * msm_snoise(p); p = p * 2.02 + vec3(17.1, 3.7, 9.2); a *= 0.5; } return s; }
float msm_ridged(vec3 p, int oct) { float s = 0.0, a = 0.5; for (int i = 0; i < 12; i++) { if (i >= oct) break; s += a * (1.0 - abs(msm_snoise(p))); p = p * 2.03 + vec3(5.3, 1.1, 7.7); a *= 0.5; } return s; }
// Worley / cellular: returns (F1, F2, cell id hash)
vec3 msm_worley(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); float d1 = 8.0, d2 = 8.0; float id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 o = msm_hash22(i + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = msm_hash12(i + g); } else if (d < d2) { d2 = d; }
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
vec3 msm_worley(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); float d1 = 8.0, d2 = 8.0; float id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z); vec3 o = msm_hash33(i + g); vec3 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = msm_hash13(i + g); } else if (d < d2) { d2 = d; }
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
#endif
`;

// Colour helpers (linear <-> sRGB) for shaders that hand-pick colours in sRGB.
export const COLOR_GLSL = /* glsl */ `
#ifndef MSM_COLOR
#define MSM_COLOR
vec3 msm_srgb2lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 msm_lin2srgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float msm_luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
#endif
`;
