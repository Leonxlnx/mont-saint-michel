// Cloud sets and per-shot sky defaults.
//
// tod fields read by the sky module (all optional):
//   clouds      'streaks' | 'broken' | 'band' | 'wisps' | 'fair' | 'clear'   (default from sun elevation)
//   cloudCover  0..1 coverage of the main layer (other layers scale with it)
//   cloudSeed   integer, changes the cloud pattern
//   cloudDir    compass degrees of the streak / band axis (e.g. 90 = east-west streaks)
//   wind        cloud drift speed m/s (default 6), windDir compass degrees the clouds move toward
//   haze        aerosol turbidity (1 = very clear, 2 default coastal evening, 5 = hazy)
//   skyExposure multiplier on the sky / IBL normalisation (default 1)
// URL params with the same names override them (e.g. --params "clouds=band&cloudCover=0.8").
//
// Layer fields: h base height km, thick km, cover 0..1, sigma extinction 1/km at full density, scale km,
// stretch (anisotropy along the axis), type 0 stratiform / 1 cellular / 2 fibrous, soft (edge softness),
// warp (domain warp), lmax (max path through the layer km), edge (km toward the sun where the deck ends, 0 none),
// edgeW, near0/near1 (km: layer fades in between these horizontal distances, for horizon-only bands),
// bright, g (forward scattering), oct (multiple-scattering octaves), covVar (large-scale coverage variation),
// axisOff (deg added to cloudDir for this layer).

export const CLOUD_SETS = {
  clear: [],
  // R01: altocumulus / altostratus streaks + fibrous cirrus + thin veil (pink at dusk)
  streaks: [
    { h: 4.6, thick: 0.3, cover: 0.17, sigma: 4, scale: 7.0, stretch: 2.2, type: 0, soft: 0.14, warp: 1.6, lmax: 5, bright: 1.0, g: 0.72, oct: 5, covVar: 0.45 },
    { h: 6.4, thick: 0.3, cover: 0.2, sigma: 2.0, scale: 4.5, stretch: 2.8, type: 0, soft: 0.12, warp: 1.4, lmax: 6, bright: 1.0, g: 0.75, oct: 4, covVar: 0.4, axisOff: 14 },
    { h: 8.0, thick: 0.6, cover: 0.74, sigma: 0.22, scale: 25, stretch: 2.0, type: 0, soft: 0.32, warp: 1.2, lmax: 20, bright: 1.0, g: 0.82, oct: 2, covVar: 0.35, axisOff: -10 },
  ],
  // R03: broken dark stratocumulus at blue hour + a few higher streaks
  broken: [
    { h: 1.5, thick: 0.6, cover: 0.44, sigma: 30, scale: 4.5, stretch: 1.3, type: 1, soft: 0.17, warp: 1.5, lmax: 3, bright: 1.0, g: 0.7, oct: 6, covVar: 0.35 },
    { h: 3.8, thick: 0.4, cover: 0.16, sigma: 5, scale: 7, stretch: 1.6, type: 1, soft: 0.15, warp: 1.4, lmax: 4, bright: 1.0, g: 0.75, oct: 4, covVar: 0.4, axisOff: 30 },
  ],
  // R04: overcast deck ending some 20 km toward the sun, clear band at the horizon, distant low streaks
  band: [
    { h: 2.3, thick: 0.7, cover: 0.95, sigma: 22, scale: 6, stretch: 1.6, type: 0, soft: 0.14, warp: 1.6, lmax: 6, edge: 42, edgeW: 9, bright: 1.0, g: 0.72, oct: 6, covVar: 0.08 },
  ],
  // R13: clean twilight sky with a few long fibrous streaks and low dark bands near the sunset horizon
  wisps: [
    { h: 6.0, thick: 0.3, cover: 0.13, sigma: 2.5, scale: 9, stretch: 2.5, type: 0, soft: 0.14, warp: 1.7, lmax: 6, bright: 1.0, g: 0.8, oct: 4, covVar: 0.5 },
  ],
  // bright overcast day (street references): thick uniform stratus deck with gentle texture; direct sun ~7 %
  overcast: [
    { h: 0.9, thick: 0.8, cover: 1.0, sigma: 14, scale: 3.5, stretch: 1.6, type: 0, soft: 0.45, warp: 1.2, lmax: 6, bright: 1.7, g: 0.75, oct: 7, covVar: 0.0, sunScale: 0.07, expo: 1.45 },
  ],
  // daylight: fair-weather cumulus + cirrus
  fair: [
    { h: 1.1, thick: 0.6, cover: 0.2, sigma: 30, scale: 1.6, stretch: 1.3, type: 1, soft: 0.06, warp: 0.9, lmax: 2, bright: 1.0, g: 0.7, oct: 6, covVar: 0.2 },
    { h: 8.5, thick: 0.6, cover: 0.06, sigma: 0.8, scale: 12, stretch: 4, type: 2, soft: 0.12, warp: 1.0, lmax: 8, bright: 1.0, g: 0.8, oct: 3, covVar: 0.25, axisOff: 20 },
  ],
};

// Defaults per shot id (the lead can override them in shots.json tod fields).
export const SHOT_SKY = {
  S01: { clouds: 'streaks', cloudDir: 80, cloudSeed: 3 },
  F01: { clouds: 'streaks', cloudDir: 80, cloudSeed: 3 },
  F02: { clouds: 'streaks', cloudDir: 80, cloudSeed: 3 },
  F03: { clouds: 'streaks', cloudDir: 80, cloudSeed: 3, cloudCover: 0.3 },
  S02: { clouds: 'clear' },
  S03: { clouds: 'broken', cloudDir: 130, cloudSeed: 7 },
  S04: { clouds: 'band', cloudDir: 60, cloudSeed: 2, haze: 0.6 },
  S05: { clouds: 'wisps', cloudSeed: 5 },
  S11: { clouds: 'clear' },
  S06: { clouds: 'clear' }, S07: { clouds: 'overcast' }, S08: { clouds: 'overcast' }, S09: { clouds: 'overcast' }, S10: { clouds: 'overcast' },
  S12: { clouds: 'clear' },
  S13: { clouds: 'wisps', cloudDir: 20, cloudSeed: 4 },
  F10: { clouds: 'broken', cloudCover: 0.4, cloudSeed: 9 },
};

export function defaultHaze(sunEl) { return sunEl > 8 ? 0.25 : sunEl > 2 ? 0.9 : sunEl > -4 ? 1.5 : 1.1; }
// id-prefix defaults (street / walk shots are bright overcast days)
export const SHOT_PREFIX_SKY = { V: { clouds: 'overcast' }, G: { clouds: 'overcast' } };
export function shotSky(id) { return (id && (SHOT_SKY[id] || SHOT_PREFIX_SKY[id[0]])) || {}; }
export function defaultClouds(sunEl) {
  if (sunEl > 10) return 'fair';
  if (sunEl > -4.5) return 'streaks';
  return 'broken';
}

// Exposure normalisation: target mean luminance of the clear upper hemisphere (display-linear units at
// uExposure = 1) per sun elevation. Mimics a photographer's exposure: compensates most, not all, of the
// 10^5 drop from daylight to night, so blue hour stays deep and floodlights read bright.
const KEY = [[-18, 0.006], [-14, 0.009], [-12, 0.012], [-10, 0.016], [-8, 0.025], [-6, 0.038], [-4, 0.068], [-2, 0.098], [0, 0.16], [3, 0.19], [8, 0.16], [20, 0.135], [60, 0.14], [90, 0.15]];
export function exposureKey(sunEl) {
  if (sunEl <= KEY[0][0]) return KEY[0][1];
  for (let i = 1; i < KEY.length; i++) {
    if (sunEl <= KEY[i][0]) {
      const [a, va] = KEY[i - 1], [b, vb] = KEY[i];
      const t = (sunEl - a) / (b - a);
      return Math.exp(Math.log(va) + (Math.log(vb) - Math.log(va)) * t);
    }
  }
  return KEY[KEY.length - 1][1];
}
