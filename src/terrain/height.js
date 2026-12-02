// Composite ground height for the whole bay, in the local frame (x east, z south, y NGF metres).
//
//   island grid (0.5 m, ±500 m): inside the mount (coastline polygon + buffer, or rocky ground) = LiDAR DTM
//     (exactly ctx.site.groundAt, so walls/houses built by others sit on it); outside = LiDAR DSM (the present-day
//     flats, groyne, sand banks and esplanade) with the passerelle deck removed (inpainted).
//   south grid (5 m, z 380..2700): old 25 m bay DTM edited to the present day: old causeway removed, flats
//     south of the mount blended down to the DSM level, Couesnon channels carved, the new digue-route embankment.
//   bay grid (25 m, ±25 km): IGN bay DTM.
// All three are blended at their borders. Also produces a blurred copy (pools = local depressions).
import * as THREE from 'three';
import { waterLevels } from '../water/levels.js';
export const SPUR = [[-44.0, 423.5], [-52.0, 422.2], [-59.0, 421.4], [-65.5, 420.4]];

export const ISL_BLUR_R = 16; // cells (0.5 m) -> 8 m box radius

function polyMask(W, H, x0, z0, px, poly) {
  // scanline fill, cells whose centre is inside
  const m = new Uint8Array(W * H);
  const n = poly.length;
  for (let r = 0; r < H; r++) {
    const z = z0 + r * px;
    const xs = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > z) !== (zj > z)) xs.push(xi + (z - zi) / (zj - zi) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - x0) / px)), c1 = Math.min(W - 1, Math.floor((xs[k + 1] - x0) / px));
      for (let c = c0; c <= c1; c++) m[r * W + c] = 1;
    }
  }
  return m;
}

// Euclidean-ish distance (chamfer 3-4) in cells to the nearest set cell
function distField(mask, W, H) {
  const INF = 1e9; const d = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = mask[i] ? 0 : INF;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c; let v = d[i]; if (v === 0) continue;
    if (c > 0) v = Math.min(v, d[i - 1] + 1);
    if (r > 0) { v = Math.min(v, d[i - W] + 1); if (c > 0) v = Math.min(v, d[i - W - 1] + 1.414); if (c < W - 1) v = Math.min(v, d[i - W + 1] + 1.414); }
    d[i] = v;
  }
  for (let r = H - 1; r >= 0; r--) for (let c = W - 1; c >= 0; c--) {
    const i = r * W + c; let v = d[i]; if (v === 0) continue;
    if (c < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (r < H - 1) { v = Math.min(v, d[i + W] + 1); if (c < W - 1) v = Math.min(v, d[i + W + 1] + 1.414); if (c > 0) v = Math.min(v, d[i + W - 1] + 1.414); }
    d[i] = v;
  }
  return d;
}

function boxBlur(src, W, H, R) {
  // separable box blur, two passes (~ tent), clamped borders
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  const pass = (a, b, w, h, stride, step) => {
    for (let l = 0; l < h; l++) {
      const base = l * stride; let acc = 0; const n = 2 * R + 1;
      for (let k = -R; k <= R; k++) acc += a[base + Math.min(Math.max(k, 0), w - 1) * step];
      for (let k = 0; k < w; k++) {
        b[base + k * step] = acc / n;
        acc += a[base + Math.min(k + R + 1, w - 1) * step] - a[base + Math.max(k - R, 0) * step];
      }
    }
  };
  pass(src, tmp, W, H, W, 1);
  pass(tmp, out, H, W, 1, W);
  return out;
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az; const L2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / L2; t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - px, qz = az + dz * t - pz; return [Math.sqrt(qx * qx + qz * qz), t];
}
function polyDist(px, pz, pts) {
  let best = 1e9, bi = 0, bt = 0;
  for (let i = 0; i + 1 < pts.length; i++) { const [d, t] = segDist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); if (d < best) { best = d; bi = i; bt = t; } }
  return { d: best, i: bi, t: bt };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// present-day access embankment south of the passerelle (approximate course to La Caserne)
export const DIGUE = [[338, 870], [341, 1000], [338, 1200], [325, 1450], [292, 1700], [250, 1950], [215, 2150], [200, 2400]];
export const DAM = { x: -180, z: 2040, len: 80, ang: 0 };

export function buildHeights(ctx) {
  const site = ctx.site, dtm = site.dtm, dsm = site.dsm, bayG = site.bay;
  const W = dtm.w, H = dtm.h, px = dtm.px, x0 = dtm.x0, z0 = dtm.z0;
  const osm = site.osm;
  const coast = osm.areas.find((f) => f.t.natural === 'coastline');
  const bridgeA = osm.areas.find((f) => f.t.man_made === 'bridge' && f.h && f.h.area > 2000) || osm.areas.filter((f) => f.t.man_made === 'bridge').sort((a, b) => b.pts.length - a.pts.length)[0];

  // ---- island grid
  const inIsl = polyMask(W, H, x0, z0, px, coast.pts);
  const dIsl = distField(inIsl, W, H); // cells
  const brMask = polyMask(W, H, x0, z0, px, bridgeA.pts);
  const dBr = distField(brMask, W, H);
  const hI = new Float32Array(W * H);
  const wIsl = new Float32Array(W * H); // 1 = island DTM ground
  for (let i = 0; i < W * H; i++) {
    const dm = dIsl[i] * px; // metres outside the coastline
    const t = dtm.data[i], s = dsm.data[i];
    let w = 1 - smooth(5, 12, dm);
    // rocky foot outside the coastline (Saint-Aubert rock, west rocks): keep DTM where it is clearly above the flats
    if (dm < 60 && t > 6.5) w = Math.max(w, smooth(6.5, 7.5, t));
    // structures at the foot (DSM well above DTM close to the mount) -> DTM
    if (dm < 40 && s - t > 1.2) w = Math.max(w, 1 - smooth(25, 40, dm));
    wIsl[i] = w;
    hI[i] = t * w + s * (1 - w);
  }
  // walls stand on the sand: the DTM rises 1-2 m against the outer faces of the city walls (walls removed and the gap
  // interpolated). Outside the wall line (and on the coastline rim) clamp the ground to the local sand level = the
  // lowest DSM value outside the coastline within +-3 m (DSM there is the sand, or the wall top which min() skips).
  {
    const wallM = new Uint8Array(W * H);
    for (const f of osm.walls) {
      if (f.t.barrier !== 'city_wall' || !f.pts || f.pts.length < 2) continue;
      for (let k = 0; k + 1 < f.pts.length; k++) {
        const [ax, az] = f.pts[k], [bx, bz] = f.pts[k + 1]; const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (px * 0.5));
        for (let j = 0; j <= n; j++) { const c = Math.round((ax + (bx - ax) * j / n - x0) / px), r = Math.round((az + (bz - az) * j / n - z0) / px); if (c >= 0 && r >= 0 && c < W && r < H) wallM[r * W + c] = 1; }
      }
    }
    const dW = distField(wallM, W, H);
    const notIsl = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) notIsl[i] = inIsl[i] ? 0 : 1;
    const dIn = distField(notIsl, W, H);
    const rockM = new Uint8Array(W * H);
    for (const a of osm.areas) if ((a.t.natural === 'bare_rock' || a.t.natural === 'rock') && a.closed) { const m = polyMask(W, H, x0, z0, px, a.pts); for (let i = 0; i < W * H; i++) if (m[i]) rockM[i] = 1; }
    const R = 6; let nClamp = 0;
    for (let r = R; r < H - R; r++) for (let c = R; c < W - R; c++) {
      const i = r * W + c; const dw = dW[i] * px;
      if (dw >= 8 || rockM[i]) continue;
      if (!(dIsl[i] > 0 || dIn[i] * px < 2.0)) continue;
      let F = Infinity;
      for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) { const j = i + dr * W + dc; if (dIsl[j] > 0 && dsm.data[j] < F) F = dsm.data[j]; }
      if (!isFinite(F)) continue;
      const target = F + 0.05 + 0.15 * (1 - dw / 8);
      if (hI[i] <= target) continue;
      const w = 1 - smooth(5, 8, dw);
      hI[i] = hI[i] + (target - hI[i]) * w; wIsl[i] = Math.min(wIsl[i], 0.99); nClamp++;
    }
    console.log('[terrain] wall-foot cells clamped to sand:', nClamp);
  }
  // R01 spit (disabled: F01 shows the main groyne itself)
  if (false) {
    const L = waterLevels(ctx).river;
    for (let r = 0; r < H; r++) { const z = z0 + r * px; if (z < 410 || z > 432) continue;
      for (let c = 0; c < W; c++) { const x = x0 + c * px; if (x < -72 || x > -40) continue;
        const q = polyDist(x, z, SPUR); const u = (q.i + q.t) / (SPUR.length - 1);
        const hw = 2.2 * (1 - Math.pow(u, 3)) + 0.5; if (q.d > hw + 1.5) continue;
        const prof = q.d < hw ? 1 - Math.pow(q.d / hw, 2.5) : -(q.d - hw) / 1.5 * 0.3;
        const y = L + 0.06 + 0.32 * prof * (1 - 0.35 * u);
        const i = r * W + c; if (y > hI[i]) hI[i] = y; } }
  }
  // passerelle: inpaint DSM under the deck (Jacobi on masked cells, initialised with the DTM shifted to DSM level)
  const holes = [];
  for (let i = 0; i < W * H; i++) if (dBr[i] * px < 2.5 && wIsl[i] < 0.5) holes.push(i);
  {
    // initialise: average of the ring just outside
    for (const i of holes) hI[i] = NaN;
    const vals = new Float32Array(holes.length);
    for (let it = 0; it < 600; it++) {
      for (let k = 0; k < holes.length; k++) {
        const i = holes[k]; let s = 0, n = 0;
        const nb = [i - 1, i + 1, i - W, i + W];
        for (const j of nb) { const v = hI[j]; if (v === v) { s += v; n++; } }
        vals[k] = n ? s / n : NaN;
      }
      for (let k = 0; k < holes.length; k++) hI[holes[k]] = vals[k];
    }
    for (const i of holes) if (hI[i] !== hI[i]) hI[i] = dtm.data[i];
  }
  // LiDAR clutter along the passerelle (piles, their scour lumps, shadows of the deck): relax the flats within ~14 m
  {
    const band = [], orig = [];
    for (let i = 0; i < W * H; i++) { const d = dBr[i] * px; if (d >= 2.5 && d < 14 && wIsl[i] < 0.5) { band.push(i); orig.push(hI[i]); } }
    const vals = new Float32Array(band.length);
    for (let it = 0; it < 60; it++) {
      for (let k = 0; k < band.length; k++) { const i = band[k]; const v = (hI[i - 1] + hI[i + 1] + hI[i - W] + hI[i + W]) * 0.25; vals[k] = v === v ? v : hI[i]; }
      for (let k = 0; k < band.length; k++) hI[band[k]] = vals[k];
    }
    for (let k = 0; k < band.length; k++) { const i = band[k]; const w = 1 - smooth(8, 14, dBr[i] * px); hI[i] = orig[k] + (hI[i] - orig[k]) * w; }
  }

  // ---- south grid (5 m): edited old bay DTM
  const S = { x0: -1200, z0: 300, px: 5, w: 0, h: 0 };
  S.w = Math.round(2600 / S.px) + 1; S.h = Math.round(2600 / S.px) + 1;
  const hS = new Float32Array(S.w * S.h);
  const riverW = osm.ways.find((f) => f.id === 806042241)?.pts || [];
  const riverE = osm.ways.find((f) => f.id === 806042243)?.pts || [];
  const riverEs = riverE.filter((p) => p[1] > 380); // southern part of the east branch only
  const groyne = (osm.other || []).find((f) => f.t.man_made === 'groyne')?.pts || [];
  for (let r = 0; r < S.h; r++) for (let c = 0; c < S.w; c++) {
    const x = S.x0 + c * S.px, z = S.z0 + r * S.px;
    let h = bayG.sample(x, z);
    // old causeway (1879 digue-route, removed 2015): ridge x~60..160 -> replace with the local flats level
    const cx = 92 + (z - 460) * 0.035; // its centreline drifts slightly east going south
    const dc = Math.abs(x - cx);
    if (z > 380 && z < 2000 && dc < 70) {
      const base = Math.min(bayG.sample(cx - 75, z), bayG.sample(cx + 75, z), 6.9);
      h = h + (Math.min(h, base) - h) * (1 - smooth(35, 70, dc));
    }
    // present-day sand flats south of the mount (herbus removed by the 2015 works), blending into the herbus
    const fz = 1 - smooth(1350, 1750, z), fx = smooth(-330, -200, x) * (1 - smooth(300, 400, x));
    const fl = fz * fx;
    if (fl > 0) { const target = 3.4 + 0.0011 * Math.max(0, z - 460) + 0.25 * Math.sin(x * 0.011 + z * 0.004) * Math.sin(z * 0.009); h = h + (Math.min(h, target) - h) * fl; }
    // Couesnon channels (canal west branch down to the dam; east branch near the mount)
    const dW = polyDist(x, z, riverW).d, dE = riverEs.length > 1 ? polyDist(x, z, riverEs).d : 1e9;
    if (dW < 60) h = Math.min(h, 1.6 + (h - 1.6) * smooth(16, 55, dW));
    if (dE < 40) h = Math.min(h, 2.2 + (h - 2.2) * smooth(9, 36, dE));
    // digue-route embankment (top 8.2 m, 11 m crest, 1:2 sides)
    const dd = polyDist(x, z, DIGUE).d;
    if (dd < 20) h = Math.max(h, 8.2 - Math.max(0, dd - 5.5) * 0.5);
    hS[r * S.w + c] = h;
  }
  // ---- blend the island grid border into the south/bay data (last 40 m)
  const edgeM = 40;
  const outer = (x, z) => sampleSouthOrBay(x, z);
  function sampleGrid(arr, G, x, z) {
    let fx = (x - G.x0) / G.px, fz = (z - G.z0) / G.px;
    fx = Math.min(Math.max(fx, 0), G.w - 1.001); fz = Math.min(Math.max(fz, 0), G.h - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i = iz * G.w + ix;
    return (arr[i] * (1 - tx) + arr[i + 1] * tx) * (1 - tz) + (arr[i + G.w] * (1 - tx) + arr[i + G.w + 1] * tx) * tz;
  }
  function sampleSouthOrBay(x, z) {
    const fx = (x - S.x0) / S.px, fz = (z - S.z0) / S.px;
    if (fx >= 0 && fz >= 0 && fx <= S.w - 1 && fz <= S.h - 1) {
      const e = Math.min(fx, fz, S.w - 1 - fx, S.h - 1 - fz) * S.px; // metres from the south grid border
      const v = sampleGrid(hS, S, x, z);
      if (e >= 150) return v;
      const t = smooth(0, 150, e); return v * t + bayG.sample(x, z) * (1 - t);
    }
    return bayG.sample(x, z);
  }
  for (let r = 0; r < H; r++) {
    const z = z0 + r * px;
    for (let c = 0; c < W; c++) {
      const e = Math.min(c, r, W - 1 - c, H - 1 - r) * px;
      if (e >= edgeM) continue;
      const i = r * W + c; const x = x0 + c * px;
      const t = smooth(0, edgeM, e);
      hI[i] = hI[i] * t + outer(x, z) * (1 - t);
    }
  }
  // per-shot set dressing: F02 sand beach spit at the camera (target F02: wet sand strip sloping into calm water)
  const spit = beachSpit(ctx);
  if (spit) {
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const x = x0 + c * px, z = z0 + r * px; const y = spit(x, z, hI[r * W + c]); if (y !== null) { hI[r * W + c] = y; wIsl[r * W + c] = Math.min(wIsl[r * W + c], 0.99); } }
    for (let r = 0; r < S.h; r++) for (let c = 0; c < S.w; c++) { const y = spit(S.x0 + c * S.px, S.z0 + r * S.px, hS[r * S.w + c]); if (y !== null) hS[r * S.w + c] = y; }
  }
  const G = { x0, z0, px, w: W, h: H };
  const blurI = boxBlur(hI, W, H, ISL_BLUR_R);
  const blurS = boxBlur(hS, S.w, S.h, 2);

  const I = { ...G, x1: x0 + (W - 1) * px, z1: z0 + (H - 1) * px };
  const SS = { ...S, x1: S.x0 + (S.w - 1) * S.px, z1: S.z0 + (S.h - 1) * S.px };
  function cubicI(x, z) {
    let fx = (x - x0) / px, fz = (z - z0) / px;
    fx = Math.min(Math.max(fx, 1), W - 3); fz = Math.min(Math.max(fz, 1), H - 3);
    const ix = Math.floor(fx), iz = Math.floor(fz); const tx = fx - ix, tz = fz - iz;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const row = (rr) => { const b = (iz + rr) * W + ix; return cr(hI[b - 1], hI[b], hI[b + 1], hI[b + 2], tx); };
    return cr(row(-1), row(0), row(1), row(2), tz);
  }
  const hf = {
    I, S: SS, hI, hS, blurI, blurS, wIsl, inIsl, dIsl,
    street: null, // (x,z) => paved street surface y or null (village corridors), ground sinks 15 cm below it
    // final ground height
    at(x, z) {
      if (x >= I.x0 && x <= I.x1 && z >= I.z0 && z <= I.z1) {
        // inside the mount: exact site DTM so other builders' geometry fits
        const c = Math.round((x - x0) / px), r = Math.round((z - z0) / px);
        const w = wIsl[Math.min(Math.max(r, 0), H - 1) * W + Math.min(Math.max(c, 0), W - 1)];
        let y = w > 0.999 ? site.groundAt(x, z) : cubicI(x, z);
        if (hf.street && x > -160 && x < 170 && z > -110 && z < 150) { const sy = hf.street(x, z); if (sy != null && y > sy - 0.15) y = sy - 0.15; }
        return y;
      }
      return sampleSouthOrBay(x, z);
    },
    blurAt(x, z) {
      if (x >= I.x0 && x <= I.x1 && z >= I.z0 && z <= I.z1) return sampleGrid(blurI, G, x, z);
      const fx = (x - S.x0) / S.px, fz = (z - S.z0) / S.px;
      if (fx >= 0 && fz >= 0 && fx <= S.w - 1 && fz <= S.h - 1) return sampleGrid(blurS, S, x, z);
      return bayG.sample(x, z);
    },
    islandWeight(x, z) {
      if (!(x >= I.x0 && x <= I.x1 && z >= I.z0 && z <= I.z1)) return 0;
      return sampleGrid(wIsl, G, x, z);
    },
    groyne, riverW, riverE,
  };
  return hf;
}

// Upload height grids as RG half-float textures (R = height, G = blurred height) for the shaders.
export function heightTextures(hf) {
  const mk = (arr, blur, w, h) => {
    const data = new Float32Array(w * h * 2);
    for (let i = 0; i < w * h; i++) { data[i * 2] = arr[i]; data[i * 2 + 1] = blur[i]; }
    const t = new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.FloatType);
    t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false; t.needsUpdate = true; return t;
  };
  return {
    isl: mk(hf.hI, hf.blurI, hf.I.w, hf.I.h),
    south: mk(hf.hS, hf.blurS, hf.S.w, hf.S.h),
  };
}

// Terrace removal on the mount: the DTM under removed buildings/walls is a staircase of ~5 m steps. Smooth it (3-pass
// box ~ Gaussian sigma ~3 m) where nothing stands, keeping building footprints, city walls, street corridors and bare
// rock exact (feathered over 3 m), and add a little soil / scrub micro relief. Call after hf.street is set.
export function smoothIsland(hf, site) {
  const I = hf.I, W = I.w, H = I.h, px = I.px, hI = hf.hI, wIsl = hf.wIsl;
  const c0 = Math.floor((-160 - I.x0) / px), c1 = Math.ceil((170 - I.x0) / px), r0 = Math.floor((-130 - I.z0) / px), r1 = Math.ceil((150 - I.z0) / px);
  const w = c1 - c0 + 1, h = r1 - r0 + 1;
  const keep = new Uint8Array(w * h);
  const fill = (poly) => {
    const n = poly.length;
    for (let r = 0; r < h; r++) {
      const z = I.z0 + (r + r0) * px; const xs = [];
      for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z)) xs.push(xi + (z - zi) / (zj - zi) * (xj - xi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) { const a = Math.max(0, Math.ceil((xs[k] - I.x0) / px) - c0), b = Math.min(w - 1, Math.floor((xs[k + 1] - I.x0) / px) - c0); for (let c = a; c <= b; c++) keep[r * w + c] = 1; }
    }
  };
  const line = (pts) => { for (let i = 0; i + 1 < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25); for (let j = 0; j <= n; j++) { const c = Math.round((ax + (bx - ax) * j / n - I.x0) / px) - c0, r = Math.round((az + (bz - az) * j / n - I.z0) / px) - r0; if (c >= 0 && r >= 0 && c < w && r < h) keep[r * w + c] = 1; } } };
  for (const k of ['buildings', 'parts']) for (const b of site.osm[k] || []) if (b.pts && b.pts.length > 2) fill(b.pts);
  for (const a of site.osm.areas) if ((a.t.natural === 'bare_rock' || a.t.natural === 'rock' || a.t.man_made === 'tower') && a.pts?.length > 2) fill(a.pts);
  for (const f of site.osm.walls) if (f.pts && f.pts.length > 1) line(f.pts);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = (r + r0) * W + (c + c0);
    if (wIsl[i] < 0.5) { keep[r * w + c] = 1; continue; }
    if (hf.street) { const x = I.x0 + (c + c0) * px, z = I.z0 + (r + r0) * px; if (hf.street(x, z) != null) keep[r * w + c] = 1; }
  }
  // feather distance from kept cells
  const d = distField(keep, w, h);
  const src = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) src[r * w + c] = hI[(r + r0) * W + (c + c0)];
  let sm = boxBlur(src, w, h, 4); sm = boxBlur(sm, w, h, 4); sm = boxBlur(sm, w, h, 4);
  const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, z) => { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    return (hash(ix, iz) * (1 - ux) + hash(ix + 1, iz) * ux) * (1 - uz) + (hash(ix, iz + 1) * (1 - ux) + hash(ix + 1, iz + 1) * ux) * uz; };
  let n = 0;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const k = r * w + c; const t = smooth(0.5, 3.0, d[k] * px); if (t <= 0) continue;
    const i = (r + r0) * W + (c + c0); const x = I.x0 + (c + c0) * px, z = I.z0 + (r + r0) * px;
    const micro = (vn(x * 0.7, z * 0.7) - 0.5) * 0.18 + (vn(x * 2.3 + 7, z * 2.3) - 0.5) * 0.06;
    hI[i] = hI[i] + (sm[k] + micro * t - hI[i]) * t; wIsl[i] = Math.min(wIsl[i], 0.99); n++;
  }
  console.log('[terrain] island terrace smoothing cells:', n);
}

// F02 beach: waterline from just ahead-left of the camera curving away to the right; sand rises gently (5 %) to
// ~0.7 m above the water. Applied only when building shot F02 (camera-specific dressing, not in the LiDAR).
export function beachSpit(ctx) {
  if (ctx.params?.shot !== 'F02') return null;
  const L = waterLevels(ctx).sea;
  const C = [524, 455], T = [0, 0];
  let dx = T[0] - C[0], dz = T[1] - C[1]; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
  const rx = -dz, rz = dx; // right of the view
  return (x, z, h0) => {
    const ox = x - C[0], oz = z - C[1];
    const u = ox * dx + oz * dz, v = ox * rx + oz * rz; // ahead, right
    const R = Math.hypot(ox, oz); if (R > 260) return null;
    // waterline: v = -4 + 0.75 * u (curving), land on the right side
    const s = (v - (-37 + 0.8 * u + 0.0012 * (u - 50) * (u - 50))) * 0.78 + 2.0 * Math.sin(u * 0.07) * Math.sin(v * 0.05) + 2.0 * Math.sin(u * 0.031 + 1.3) + 1.5 * Math.abs(Math.sin(u * 0.11 + v * 0.02)) - 4.0;
    const y = L - 0.15 + Math.min(2.2, Math.max(-0.6, 0.07 * s + 0.0025 * Math.max(0, s) * Math.max(0, s)));
    const w = 1 - smooth(180, 260, R);
    const target = h0 + (y - h0) * w;
    // inside the dressing the LiDAR flats must not poke through (they made dark / sky-tinted lumps on the beach)
    return target + (Math.max(h0, target) - target) * (1 - smooth(0.6, 1.0, w));
  };
}
