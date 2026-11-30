// Physically based atmosphere (Bruneton 2017 parameterisation + Hillaire 2020 multiple scattering LUT).
// Units: kilometres, coefficients in 1/km. Planet centre at the origin, y up, camera at (0, RG + camH, 0).
// Rayleigh + Mie (Cornette-Shanks) + ozone absorption (tent profile around 25 km): ozone keeps the twilight
// zenith blue/violet while the lower atmosphere is in the Earth's shadow.

export const ATMO_HEAD = /* glsl */ `
#define PI 3.141592653589793
const float RG = 6360.0;
const float RT = 6460.0;
const float TW = 256.0;
const float TH = 64.0;
const float MSN = 32.0;
uniform vec3 uRayS;            // Rayleigh scattering at sea level (1/km)
uniform float uMieS, uMieE;    // Mie scattering / extinction at sea level (1/km)
uniform float uMieH, uMieG;    // Mie scale height (km), anisotropy
uniform vec3 uOzA;             // ozone absorption at peak density (1/km)
uniform vec3 uMBL;             // marine boundary-layer aerosol: scattering, extinction (1/km at sea level), scale height (km)
uniform vec3 uSunE;            // extraterrestrial solar irradiance (raw units, ~1)
uniform vec3 uSunDir;          // toward the sun (world, y up)
uniform float uCamH;           // camera altitude (km)
uniform float uSunSoft;        // half-width of the soft Earth-shadow edge (rad)
uniform sampler2D uTransLUT, uMSLUT;
uniform int uOne;              // = 1: keeps loop bounds non-constant so the D3D compiler does not unroll them
`;

export const ATMO_FUNCS = /* glsl */ `
float coordFromUnit(float x, float n) { return 0.5 / n + x * (1.0 - 1.0 / n); }
float unitFromCoord(float u, float n) { return (u - 0.5 / n) / (1.0 - 1.0 / n); }
float distToTop(float r, float mu) {
  float disc = (RT - r) * (RT + r) + r * r * mu * mu;
  return max(0.0, -r * mu + sqrt(max(disc, 0.0)));
}
// distance to the ground along (r, mu), -1 if the ray misses the planet
float distToGround(float r, float mu) {
  if (mu >= 0.0) return -1.0;
  float disc = r * r * mu * mu - (r - RG) * (r + RG);
  if (disc < 0.0) return -1.0;
  return max(0.0, -r * mu - sqrt(disc));
}
// distance from inside to the sphere of radius R >= r along mu
float distToSphereOut(float r, float mu, float R) {
  return -r * mu + sqrt(max(r * r * mu * mu + (R - r) * (R + r), 0.0));
}
struct Med { vec3 rayS; float mieS; vec3 ext; };
Med medium(float h) {
  h = max(h, 0.0);
  float dR = exp(-h / 8.0), dM = exp(-h / uMieH), dO = max(0.0, 1.0 - abs(h - 25.0) / 15.0), dB = exp(-h / uMBL.z);
  Med m; m.rayS = uRayS * dR; m.mieS = uMieS * dM + uMBL.x * dB; m.ext = m.rayS + uMieE * dM + uMBL.y * dB + uOzA * dO;
  return m;
}
vec3 extinctionAt(float h) {
  h = max(h, 0.0);
  return uRayS * exp(-h / 8.0) + uMieE * exp(-h / uMieH) + uMBL.y * exp(-h / uMBL.z) + uOzA * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
}
vec2 transUV(float r, float mu) {
  float H = sqrt((RT - RG) * (RT + RG));
  float rho = sqrt(max((r - RG) * (r + RG), 0.0));
  float d = distToTop(r, mu), dmin = RT - r, dmax = rho + H;
  return vec2(coordFromUnit(clamp((d - dmin) / max(dmax - dmin, 1e-6), 0.0, 1.0), TW), coordFromUnit(clamp(rho / H, 0.0, 1.0), TH));
}
vec3 transToTop(float r, float mu) { return textureLod(uTransLUT, transUV(r, mu), 0.0).rgb; }
// transmittance to the sun from radius r, with a soft Earth shadow (sun disk + refraction + penumbra)
vec3 sunTrans(float r, float mus) {
  float rho = sqrt(max((r - RG) * (r + RG), 0.0));
  float cosH = -rho / r, sinH = RG / r;
  float vis = smoothstep(-sinH * uSunSoft, sinH * uSunSoft, mus - cosH);
  if (vis <= 0.0) return vec3(0.0);
  return transToTop(r, max(mus, cosH + 2e-4)) * vis;
}
vec3 msLookup(float r, float mus) {
  return textureLod(uMSLUT, vec2(coordFromUnit(clamp(mus * 0.5 + 0.5, 0.0, 1.0), MSN), coordFromUnit(clamp((r - RG) / (RT - RG), 0.0, 1.0), MSN)), 0.0).rgb;
}
float phaseR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
float phaseCS(float c, float g) { float g2 = g * g; return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + c * c) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
float phaseHG(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }

// Single + multiple scattering along o + t d, t in [t0, t1]. Returns radiance (raw, sun colour applied)
// already attenuated by the running transmittance T (updated). quad > 1 concentrates samples near t0.
vec3 integrate(vec3 o, vec3 d, float t0, float t1, int N, float quad, inout vec3 T) {
  vec3 L = vec3(0.0);
  float c = dot(d, uSunDir);
  float pR = phaseR(c), pM = phaseCS(c, uMieG);
  float prev = t0;
  int n = N * uOne;
  for (int i = 1; i <= n; i++) {
    float f = pow(float(i) / float(N), quad);
    float tn = t0 + (t1 - t0) * f;
    float dt = tn - prev;
    vec3 p = o + d * (prev + dt * 0.5);
    prev = tn;
    float r = length(p);
    Med m = medium(r - RG);
    float mus = dot(p, uSunDir) / r;
    vec3 Ts = sunTrans(r, mus);
    vec3 S = (m.rayS * pR + m.mieS * pM) * Ts + (m.rayS + m.mieS) * msLookup(r, mus);
    vec3 Tst = exp(-m.ext * dt);
    L += T * (S - S * Tst) / m.ext;
    T *= Tst;
  }
  return L * uSunE;
}
// transmittance only (no lighting) along o + t d, t in [t0, t1]
vec3 transmit(vec3 o, vec3 d, float t0, float t1, int N, float quad) {
  vec3 od = vec3(0.0); float prev = t0;
  int n = N * uOne;
  for (int i = 1; i <= n; i++) {
    float tn = t0 + (t1 - t0) * pow(float(i) / float(N), quad);
    float dt = tn - prev; vec3 p = o + d * (prev + dt * 0.5); prev = tn;
    od += extinctionAt(length(p) - RG) * dt;
  }
  return exp(-od);
}

// Sky-view texture mapping: u = compass azimuth (0 = north = -z, 0.25 = east = +x), v: elevation with a
// square-root warp (dense near the horizon, where the sky changes fastest).
vec2 skyUV(vec3 d) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float x = sqrt(abs(el) / (0.5 * PI));
  return vec2(fract(atan(d.x, -d.z) / (2.0 * PI) + 1.0), 0.5 + 0.5 * sign(el) * x);
}
vec3 skyDir(vec2 uv) {
  float x = (uv.y - 0.5) * 2.0;
  float el = sign(x) * x * x * 0.5 * PI;
  float az = uv.x * 2.0 * PI;
  return vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
}
`;

// ---------------------------------------------------------------- LUT bakes
export const TRANS_BAKE = /* glsl */ `
vec4 bake(vec2 uv) {
  float xmu = unitFromCoord(uv.x, TW), xr = unitFromCoord(uv.y, TH);
  float H = sqrt((RT - RG) * (RT + RG));
  float rho = H * xr;
  float r = sqrt(rho * rho + RG * RG);
  float dmin = RT - r, dmax = rho + H, d = dmin + xmu * (dmax - dmin);
  float mu = d <= 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
  vec3 od = vec3(0.0);
  int N = 80 * uOne;
  float dx = d / float(N);
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) * dx;
    float ri = sqrt(t * t + 2.0 * r * mu * t + r * r);
    od += extinctionAt(ri - RG) * dx;
  }
  return vec4(exp(-od), 1.0);
}
`;

// Hillaire 2020: second-order isotropic scattering + infinite series 1 / (1 - f_ms)
export const MS_BAKE = /* glsl */ `
uniform vec3 uGroundAlb;
vec4 bake(vec2 uv) {
  float mus = unitFromCoord(uv.x, MSN) * 2.0 - 1.0;
  float h = max(unitFromCoord(uv.y, MSN), 0.0) * (RT - RG);
  float r = RG + max(h, 0.002);
  vec3 o = vec3(0.0, r, 0.0);
  vec3 sun = vec3(0.0, mus, -sqrt(max(1.0 - mus * mus, 0.0)));
  vec3 Lsum = vec3(0.0), Fsum = vec3(0.0);
  int SQ = 8 * uOne; int NS = 20 * uOne;
  for (int i = 0; i < SQ; i++) for (int j = 0; j < SQ; j++) {
    float a = (float(i) + 0.5) / float(SQ), b = (float(j) + 0.5) / float(SQ);
    float th = 2.0 * PI * a, cph = 1.0 - 2.0 * b, sph = sqrt(max(1.0 - cph * cph, 0.0));
    vec3 w = vec3(cos(th) * sph, cph, sin(th) * sph);
    float tG = distToGround(r, w.y);
    float tMax = tG >= 0.0 ? tG : distToTop(r, w.y);
    vec3 T = vec3(1.0), L = vec3(0.0), F = vec3(0.0);
    float dt = tMax / float(NS);
    for (int s = 0; s < NS; s++) {
      vec3 p = o + w * ((float(s) + 0.3) * dt);
      float rp = length(p);
      Med m = medium(rp - RG);
      vec3 sc = m.rayS + m.mieS;
      vec3 Ts = sunTrans(rp, dot(p, sun) / rp);
      vec3 S = sc * Ts / (4.0 * PI);
      vec3 Tst = exp(-m.ext * dt);
      L += T * (S - S * Tst) / m.ext;
      F += T * (sc - sc * Tst) / m.ext;
      T *= Tst;
    }
    if (tG >= 0.0) {
      vec3 pg = o + w * tG; vec3 n = normalize(pg);
      float nl = max(dot(n, sun), 0.0);
      L += T * sunTrans(RG, dot(n, sun)) * nl * uGroundAlb / PI;
    }
    Lsum += L; Fsum += F;
  }
  float inv = 1.0 / float(SQ * SQ);
  vec3 L2 = Lsum * inv, fms = Fsum * inv;
  return vec4(L2 / (1.0 - fms), 1.0);
}
`;
