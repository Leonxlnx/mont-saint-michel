// Sky bakes: clear-sky radiance (upper hemisphere + atmosphere-attenuated wet ground below the horizon),
// a fog probe used to fit the ATMO aerial-perspective uniforms, and the cloud layer bake.

// Clear sky in sky-view mapping. Rows below the visible horizon show the ground seen through the atmosphere:
// diffuse sand lit by sun + sky, plus a Fresnel reflection of the sky (wet sand / sea).
export const SKY_BAKE = /* glsl */ `
uniform float uExpo;
uniform vec3 uGroundAlb;
uniform vec3 uSkyIrr;
uniform float uWet;
uniform float uSteps;
vec4 bake(vec2 uv) {
  vec3 d = skyDir(uv);
  float r0 = RG + uCamH; vec3 o = vec3(0.0, r0, 0.0);
  float tG = distToGround(r0, d.y);
  vec3 T = vec3(1.0), L;
  int N = int(uSteps);
  if (tG < 0.0) {
    L = integrate(o, d, 0.0, distToTop(r0, d.y), N, 2.0, T);
  } else {
    L = integrate(o, d, 0.0, tG, N, 1.6, T);
    vec3 pg = o + d * tG; vec3 n = normalize(pg);
    float mus = dot(n, uSunDir);
    vec3 E = uSunE * sunTrans(RG, mus) * max(mus, 0.0) + uSkyIrr;
    vec3 Ld = uGroundAlb / PI * E;
    float ci = clamp(-dot(d, n), 0.0, 1.0);
    float F = (0.02 + 0.98 * pow(1.0 - ci, 5.0)) * uWet;
    vec3 rd = normalize(reflect(d, n));
    vec3 pr = pg + n * 0.002;
    float rr = length(pr);
    vec3 Tr = vec3(1.0);
    vec3 Lr = integrate(pr, rd, 0.0, distToTop(rr, dot(pr, rd) / rr), N / 2 + 8, 2.0, Tr);
    L += T * (Ld * (1.0 - F) + Lr * F);
  }
  return vec4(L * uExpo, 1.0);
}
`;

// Fog probe: 32 azimuths x 4 path configs; rows 0..3 inscattered radiance, rows 4..7 transmittance.
export const FOG_BAKE = /* glsl */ `
uniform float uFogD;
vec4 bake(vec2 uv) {
  int col = int(gl_FragCoord.x), row = int(gl_FragCoord.y);
  int cfg = row - (row / 4) * 4;
  float az = (float(col) + 0.5) / 32.0 * 2.0 * PI;
  float el = cfg == 0 ? 0.0 : cfg == 1 ? 0.035 : cfg == 2 ? 0.17 : 0.75;
  float D = cfg == 0 ? uFogD : cfg == 1 ? uFogD * 0.5 : cfg == 2 ? 4.0 : 2.0;
  vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  vec3 o = vec3(0.0, RG + max(uCamH, 0.002), 0.0);
  vec3 T = vec3(1.0);
  vec3 L = integrate(o, d, 0.0, D, 40, 1.0, T);
  return row >= 4 ? vec4(T, 1.0) : vec4(L, 1.0);
}
`;

// ---------------------------------------------------------------- clouds
// Up to 4 thin layers on spheres RG + h. Each layer: 2D density field (km coordinates on the layer),
// slab single scattering (reflection when the sun is below the layer's local horizontal, transmission when
// above) with multiple-scattering octaves, sunlight from the transmittance LUT at the layer's own altitude
// (reddened, and still present after ground sunset), self-shadowing from density samples toward the sun,
// and an ambient term from the sky above / horizon + ground below. The atmosphere between the camera and
// each layer is integrated in the same pass, so distant clouds fade into the horizon haze physically.
export const CLOUD_BAKE = /* glsl */ `
uniform float uExpo;
uniform int uNL;
uniform vec4 uLA[4];  // h (km), thickness (km), cover 0..1, sigma (1/km)
uniform vec4 uLB[4];  // feature scale (km), stretch, angle (rad), seed
uniform vec4 uLC[4];  // type (0 strat, 1 cells, 2 fibrous), edge softness, warp, max path (km)
uniform vec4 uLD[4];  // sunward edge distance (km, 0 = none), edge width, near clear radius, near fade
uniform vec4 uLE[4];  // brightness, forward g, octaves, cover variation
uniform vec3 uLUp, uLHor, uLGround;   // ambient radiance estimates (raw)
uniform vec2 uSunH;                   // horizontal sun direction (x, z)
uniform float uDebug;

float cgn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(msm_grad2(i), f), b = dot(msm_grad2(i + vec2(1, 0)), f - vec2(1, 0));
  float c = dot(msm_grad2(i + vec2(0, 1)), f - vec2(0, 1)), d = dot(msm_grad2(i + vec2(1, 1)), f - vec2(1, 1));
  return 1.4 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec3 cworley(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); float d1 = 8.0, d2 = 8.0; float id = 0.0;
  int n = uOne;
  for (int y = -n; y <= n; y++) for (int x = -n; x <= n; x++) {
    vec2 g = vec2(x, y); vec2 o = msm_hash22(i + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = msm_hash12(i + g); } else if (d < d2) { d2 = d; }
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float cfbm(vec2 p, int oct) {
  float s = 0.0, a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  int n = oct * uOne;
  for (int i = 0; i < n; i++) { s += a * cgn(p); p = r * p * 2.03 + 17.1; a *= 0.5; }
  return s;
}

float cloudNoise(vec2 q, float type, int lod) {
  if (type < 0.5) {
    return cfbm(q, 6 - lod) * 0.95 + 0.5;
  } else if (type < 1.5) {
    float cells = 1.0;
    for (int i = 0; i < 2 * uOne; i++) { vec3 w = cworley(i == 0 ? q : q * 2.37 + 5.1); cells -= w.x * (i == 0 ? 0.72 : 0.28); }
    return cells * 0.95 + cfbm(q * 1.9 + 3.3, 5 - lod) * 0.45 - 0.08;
  } else {
    float n = 1.0 - abs(cfbm(q, 6 - lod) * 1.3);
    return n * n * 0.95 + cfbm(q * 3.1 + 7.0, 3) * 0.15;
  }
}
float cloudDensity(int k, vec2 p) {
  vec4 A = uLA[k], B = uLB[k], C = uLC[k], D = uLD[k], E = uLE[k];
  float ca = cos(B.z), sa = sin(B.z);
  vec2 q = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y) / B.x;
  q.x /= B.y;
  q += B.w * vec2(17.13, 7.31);
  if (C.z > 0.0) { q += C.z * vec2(cfbm(q * 0.23 + 1.7, 3), cfbm(q * 0.23 + 9.2, 3)); q += C.z * 0.35 * vec2(cfbm(q * 0.9 + 4.4, 2), cfbm(q * 0.9 + 2.1, 2)); }
  float dist = length(p);
  int lod = int(clamp(dist / (B.x * 4.0), 0.0, 3.0));
  float n = cloudNoise(q, C.x, lod);
  float cov = A.z;
  if (E.w > 0.0) cov += E.w * cfbm(p / (B.x * 4.0) + B.w * 3.7, 3);
  if (D.x > 0.0) {
    float e = dot(p, uSunH) + D.y * 0.8 * cfbm(p / 25.0 + 4.0, 3);
    cov *= 1.0 - smoothstep(D.x - D.y, D.x + D.y, e);
  }
  if (D.w > 0.0) cov *= smoothstep(D.z, D.w, length(p));
  cov = clamp(cov, 0.0, 1.0);
  float th = 1.0 - cov;
  float soft = C.y + dist / (B.x * 25.0);
  float rho = smoothstep(th - soft, th + soft, n);
  return rho * (0.45 + 0.55 * smoothstep(th, th + 0.35, n));
}
float em1(float k) { return abs(k) < 1e-3 ? 1.0 - 0.5 * k : (1.0 - exp(-k)) / k; }
// tv * (exp(-tv) - exp(-ts)) / (ts - tv): light entering the top, leaving the base (stable for any ts, tv >= 0)
float slabT(float tv, float ts) { float dd = ts - tv; return abs(dd) < 1e-3 ? tv * exp(-tv) * (1.0 - 0.5 * dd) : tv * (exp(-tv) - exp(-ts)) / dd; }

// returns (radiance raw, transmittance)
vec4 shadeLayer(int k, vec3 P, vec3 d) {
  vec4 A = uLA[k], C = uLC[k], E = uLE[k];
  vec2 p = P.xz;
  float r = length(P); vec3 n = P / r;
  float mu = abs(dot(d, n));
  float mus = dot(uSunDir, n);
  float thick = A.y, sig = A.w, lmax = C.w;
  float mu0 = abs(mus);
  float ls = min(thick / max(mu0, 1e-3), lmax);
  vec3 sd = uSunDir - n * mus; float sdl = length(sd);
  vec2 sh = sdl > 1e-5 ? sd.xz / sdl : vec2(0.0);
  float hd = ls * sqrt(max(1.0 - mu0 * mu0, 0.0));
  // density at P and at three points along the sun direction (one inlined density instance)
  float rho = 0.0, rs = 0.0;
  for (int s = 0; s < 4 * uOne; s++) {
    float off = s == 0 ? 0.0 : s == 1 ? 0.2 : s == 2 ? 0.5 : 1.0;
    float v = cloudDensity(k, p + sh * hd * off);
    if (s == 0) { rho = v; if (rho < 0.003) break; }
    rs += v;
  }
  if (rho < 0.003) return vec4(0.0, 0.0, 0.0, 1.0);
  float tauV = sig * rho * min(thick / max(mu, 1e-3), lmax);
  float alpha = exp(-tauV);
  vec3 Ts = sunTrans(r, mus);
  // decks with a sunward edge: grazing sunlight under the deck is blocked by scud / haze, lit only near the edge
  if (uLD[k].x > 0.0) Ts *= exp(-max(uLD[k].x - dot(p, uSunH), 0.0) / 2.0);
  vec3 Lsun = vec3(0.0);
  if (max(Ts.r, max(Ts.g, Ts.b)) > 1e-7) {
    float tauS = sig * rs * 0.25 * ls;
    float cosT = dot(d, uSunDir);
    bool below = mus < 0.0;
    float a = 1.0, b = 1.0, c = 1.0, acc = 0.0;
    int NO = int(E.z);
    for (int i = 0; i < NO; i++) {
      float tv = tauV * a, ts = tauS * a;
      float ph = mix(phaseHG(cosT, E.y * c), phaseHG(cosT, -0.3 * c), 0.3);
      float f = below ? tv * em1(ts + tv) : slabT(tv, ts);
      acc += b * ph * f;
      a *= 0.4; b *= 0.62; c *= 0.55;
    }
    Lsun = uSunE * Ts * acc;
  }
  float tv0 = sig * rho * min(thick, lmax);
  float tp = 0.22 * tv0;
  float R = tp / (2.0 + tp);
  float altF = mix(1.0, exp(-A.x / 8.0), 0.45);
  vec3 Lamb = R * mix(uLHor, uLGround + 0.25 * uLUp, 0.85) * 0.6 + max(1.0 - R - alpha, 0.0) * uLUp * altF * 0.9;
  float rim = 4.0 * alpha * (1.0 - alpha);
  Lamb += rim * mix(uLHor, uLUp, 0.5) * 0.35;
  return vec4((Lsun + Lamb) * E.x, alpha);
}

vec4 bake(vec2 uv) {
  vec3 d = skyDir(uv);
  if (d.y <= 1e-4 || uNL == 0) return vec4(0.0, 0.0, 0.0, 1.0);
  float r0 = RG + uCamH; vec3 o = vec3(0.0, r0, 0.0);
  float mu = d.y;
  float tTop = distToTop(r0, mu);
  float t0 = distToSphereOut(r0, mu, RG + uLA[0].x);
  vec3 T = transmit(o, d, 0.0, t0, 24 * uOne, 1.6);
  vec3 E = vec3(0.0);
  float Tc = 1.0;
  for (int k = 0; k < uNL; k++) {
    float tk = distToSphereOut(r0, mu, RG + uLA[k].x);
    if (k > 0) {
      vec3 Lseg = integrate(o, d, t0, tk, 10 * uOne, 1.0, T);
      E += (Tc - 1.0) * Lseg;
    }
    vec4 cl = shadeLayer(k, o + d * tk, d);
    if (uDebug > 10.5 && k == int(uDebug) - 11) return vec4(cl.rgb * uExpo, 0.0);
    if (uDebug > 0.5 && uDebug < 10.5 && k == int(uDebug) - 1) { vec3 P = o + d * tk; float rr = length(P); return vec4(sunTrans(rr, dot(P, uSunDir) / rr) * uExpo * 0.01 * uDebug, 0.0); }
    E += T * Tc * cl.rgb;
    Tc *= cl.a;
    t0 = tk;
  }
  if (Tc < 1.0) {
    vec3 Lseg = integrate(o, d, t0, tTop, 24 * uOne, 1.5, T);
    E += (Tc - 1.0) * Lseg;
  }
  return vec4(E * uExpo, Tc);
}
`;
