// PURE module (imports only three via geom.js + site data): village street corridors and their paved surface.
// Shared by the village (streets.js paves exactly these) and the terrain (sinks the ground 15 cm under them).
//
//   import { streetCorridors, makeStreetSurface } from '../village/corridors.js';
//   const C = streetCorridors(site);   // [{ id, name, kind:'street'|'lane'|'steps', pts:[[x,z]..] (0.5 m spacing),
//                                      //    wl:[..], wr:[..] (left/right half widths per point, m), halfWidth (max),
//                                      //    profile:[y..] (smoothed centre-line ground, NGF m) }]
//   const surf = makeStreetSurface(site);  // (x, z) => paved surface y (joint level) or null outside every corridor
//
// Surface y = profile + SURFACE_LIFT. Left = -normal side, normal = (-tz, tx) for tangent (tx, tz).
import { pointInPoly, polyLen, clean } from './geom.js';

export const SURFACE_LIFT = 0.06;     // joint level above the smoothed profile
const LANE_HW = new Set(['footway', 'pedestrian', 'steps', 'path', 'service', 'living_street']);
const cache = new WeakMap();

function bbox(P) { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0, z0, x1, z1]; }

// all building-ish polygons (incl. towers, gates, abbey) for party walls and street widths
export function obstaclePolys(site) {
  const list = [];
  for (const k of ['buildings', 'parts']) for (const b of site.osm[k] || []) { const P = clean(b.pts); if (P.length >= 3) list.push({ id: b.id, P, bb: bbox(P) }); }
  for (const a of site.osm.areas || []) if (a.t && a.t.man_made === 'tower') { const P = clean(a.pts); if (P.length >= 3) list.push({ id: a.id, P, bb: bbox(P) }); }
  return list;
}

export function collectWays(site) {
  const grande = [], lanes = [], steps = [], areas = [];
  for (const w of site.osm.ways) {
    const t = w.t || {}; const hw = t.highway; if (!hw) continue;
    const pts = w.pts; if (!pts || pts.length < 2) continue;
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= pts.length; cz /= pts.length;
    if (cx < 40 && cz < 40) continue; // abbey
    if (cx < -150 || cx > 160 || cz < -100 || cz > 140) continue;
    if (t.tunnel === 'yes' || t.tunnel === 'building_passage' || (t.layer && +t.layer >= 1 && t.area !== 'yes')) { if (t.name !== 'Grande Rue') continue; }
    if (t.area === 'yes') { if (!(t.layer && +t.layer >= 1)) areas.push(w); continue; }
    if (!LANE_HW.has(hw)) continue;
    if (t.surface === 'mud' || (t.surface === 'concrete' && t.name === 'Le Gué')) continue;
    if (polyLen(pts) > 400) continue;
    if (t.name === 'Grande Rue' && cz > -40) grande.push(w);
    else if (hw === 'steps') steps.push(w);
    else lanes.push(w);
  }
  return { grande, lanes, steps, areas };
}

export function grandeRueLine(ways) {
  const segs = ways.map((w) => w.pts.map((p) => [p[0], p[1]]));
  segs.sort((a, b) => Math.max(b[0][1], b[b.length - 1][1]) - Math.max(a[0][1], a[a.length - 1][1]));
  const out = [];
  for (const s of segs) { const q = s[0][1] < s[s.length - 1][1] ? s.slice().reverse() : s; for (const p of q) if (!out.length || Math.hypot(out[out.length - 1][0] - p[0], out[out.length - 1][1] - p[1]) > 0.05) out.push(p); }
  return out;
}

export function resample(pts, step) {
  const out = []; const L = polyLen(pts); const n = Math.max(1, Math.ceil(L / step));
  let seg = 0, acc = 0; const segL = []; for (let i = 0; i < pts.length - 1; i++) segL.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    while (seg < segL.length - 1 && acc + segL[seg] < s) { acc += segL[seg]; seg++; }
    const t = segL[seg] > 0 ? (s - acc) / segL[seg] : 0;
    const a = pts[seg], b = pts[seg + 1];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, s]);
  }
  return out;
}

// wall lines (city walls, retaining walls, garden walls) as 0.45 m thick obstacles for street widths
export function wallSegs(site) {
  const segs = [];
  for (const w of site.osm.walls || []) {
    const P = w.pts; if (!P || P.length < 2) continue;
    for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; segs.push({ a, b, bb: [Math.min(a[0], b[0]) - 0.5, Math.min(a[1], b[1]) - 0.5, Math.max(a[0], b[0]) + 0.5, Math.max(a[1], b[1]) + 0.5] }); }
  }
  return segs;
}
function nearSeg(px, pz, s, r) {
  const b = s.bb; if (px < b[0] || px > b[2] || pz < b[1] || pz > b[3]) return false;
  const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1]; const L = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - s.a[0]) * dx + (pz - s.a[1]) * dz) / L));
  return Math.hypot(px - s.a[0] - t * dx, pz - s.a[1] - t * dz) < r;
}
export function widthTo(x, z, nx, nz, obst, cap, def, walls = null) {
  for (let d = 0.3; d <= cap; d += 0.1) {
    const px = x + nx * d, pz = z + nz * d;
    for (const o of obst) { const b = o.bb; if (px < b[0] || px > b[2] || pz < b[1] || pz > b[3]) continue; if (pointInPoly(px, pz, o.P)) return Math.max(0.5, d - 0.02); }
    if (walls) for (const s of walls) if (nearSeg(px, pz, s, 0.3)) return Math.max(0.5, d - 0.05);
  }
  return def;
}

export function streetCorridors(site) {
  if (cache.has(site)) return cache.get(site);
  const W = collectWays(site);
  const obst = obstaclePolys(site);
  const walls = wallSegs(site);
  const lines = [{ id: 'grande-rue', pts: grandeRueLine(W.grande), kind: 'street', cap: 3.2, def: 1.8, name: 'Grande Rue', main: true }];
  for (const w of W.lanes) lines.push({ id: w.id, pts: w.pts, kind: 'lane', cap: w.t.highway === 'service' ? 6.0 : w.t.highway === 'pedestrian' ? 3.0 : 1.8, def: w.t.highway === 'pedestrian' ? 1.6 : 0.9, name: w.t.name || '', tags: w.t });
  for (const w of W.steps) lines.push({ id: w.id, pts: w.pts, kind: 'steps', cap: 1.4, def: 0.85, name: w.t.name || '', tags: w.t });
  const out = [];
  for (const L of lines) {
    let src = L.pts.map((p) => [p[0], p[1]]);
    if (src.length < 2 || polyLen(src) < 0.3) continue;
    if (L.kind === 'steps') { // orient low -> high
      if (site.groundAt(src[src.length - 1][0], src[src.length - 1][1]) < site.groundAt(src[0][0], src[0][1])) src = src.reverse();
    }
    const R = resample(src, 0.5);
    const pts = [], wl = [], wr = [], tan = [];
    for (let i = 0; i < R.length; i++) {
      const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      pts.push([R[i][0], R[i][1]]); tan.push([tx, tz]);
      wl.push(widthTo(R[i][0], R[i][1], -nx, -nz, obst, L.cap, L.def, walls));
      wr.push(widthTo(R[i][0], R[i][1], nx, nz, obst, L.cap, L.def, walls));
    }
    const sm = (A, k) => A.map((_, i) => { let s = 0, c = 0; for (let j = -k; j <= k; j++) { const q = i + j; if (q >= 0 && q < A.length) { s += A[q]; c++; } } return s / c; });
    const WL = sm(wl, 3), WR = sm(wr, 3);
    let profile;
    if (L.kind === 'steps') {
      const g0 = site.groundAt(pts[0][0], pts[0][1]), g1 = site.groundAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      profile = pts.map((_, i) => g0 + (g1 - g0) * (i / Math.max(1, pts.length - 1)));
    } else {
      // robust: lower quartile over +-3 m (DTM bumps under the overhanging storeys are positive), then smooth
      const g0 = pts.map((p) => site.groundAt(p[0], p[1]));
      const q = g0.map((_, i) => { const w = []; for (let j = Math.max(0, i - 6); j <= Math.min(g0.length - 1, i + 6); j++) w.push(g0[j]); w.sort((a, b) => a - b); return w[Math.floor((w.length - 1) * 0.25)]; });
      profile = sm(q, L.main ? 8 : 4);
    }
    out.push({ id: L.id, name: L.name, kind: L.kind, main: !!L.main, tags: L.tags || {}, pts, tan, wl: WL, wr: WR, halfWidth: Math.max(...WL, ...WR), profile });
  }
  cache.set(site, out);
  return out;
}

// village house footprints: the terrain inside them is never seen except through doors and shop windows, where the
// interpolated DTM would poke into the rooms; they get a floor surface just below their lowest edge ground.
const NOT_VILLAGE = new Set(["Tour du Roi", "Tour de l'Arcade", 'Tour Basse', 'Tour du Nord', 'Bastion de la Tour Boucle', 'Tour Demi-Lune', 'Porte du Roi',
  'Mairie du Mont-Saint-Michel', "Tour de l'Avancée", 'Tour Gabriel', 'Logis du Roi', 'Porte du Roy', 'Chapelle Saint-Aubert']);
export function houseFloors(site) {
  const out = [];
  for (const b of site.osm.buildings) {
    const t = b.t || {}; if (NOT_VILLAGE.has(t.name) || t.man_made === 'tower' || t['building:part'] || t.building === 'roof') continue;
    const P = clean(b.pts); if (P.length < 3) continue;
    let cx = 0, cz = 0; for (const p of P) { cx += p[0]; cz += p[1]; } cx /= P.length; cz /= P.length;
    if (cx < 40 && cz < 40) continue;
    let g = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length]; for (let k = 0; k <= 4; k++) g = Math.min(g, site.groundAt(a[0] + (c[0] - a[0]) * k / 4, a[1] + (c[1] - a[1]) * k / 4)); }
    out.push({ P, bb: bbox(P), y: g - 0.25 });
  }
  return out;
}

// raster lookup of the paved surface (joint level). Overlaps keep the lowest surface. House footprints included (floor level).

export function makeStreetSurface(site, cell = 0.25) {
  const C = streetCorridors(site);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const c of C) for (const p of c.pts) { x0 = Math.min(x0, p[0] - 4); x1 = Math.max(x1, p[0] + 4); z0 = Math.min(z0, p[1] - 4); z1 = Math.max(z1, p[1] + 4); }
  const W = Math.ceil((x1 - x0) / cell) + 1, H = Math.ceil((z1 - z0) / cell) + 1;
  const g = new Float32Array(W * H).fill(NaN);
  for (const c of C) {
    const n = c.pts.length; const m = 0.25;
    for (let i = 0; i < n - 1; i++) {
      const a = c.pts[i], b = c.pts[i + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1e-6;
      const tx = dx / L, tz = dz / L, nx = -tz, nz = tx;
      const wmax = Math.max(c.wl[i], c.wr[i], c.wl[i + 1], c.wr[i + 1]) + m;
      const bx0 = Math.min(a[0], b[0]) - wmax, bx1 = Math.max(a[0], b[0]) + wmax, bz0 = Math.min(a[1], b[1]) - wmax, bz1 = Math.max(a[1], b[1]) + wmax;
      const i0 = Math.max(0, Math.floor((bx0 - x0) / cell)), i1 = Math.min(W - 1, Math.ceil((bx1 - x0) / cell));
      const j0 = Math.max(0, Math.floor((bz0 - z0) / cell)), j1 = Math.min(H - 1, Math.ceil((bz1 - z0) / cell));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const x = x0 + k * cell, z = z0 + j * cell;
        const s = (x - a[0]) * tx + (z - a[1]) * tz; if (s < -0.02 || s > L + 0.02) continue;
        const t = Math.min(1, Math.max(0, s / L));
        const d = (x - a[0]) * nx + (z - a[1]) * nz;
        const wl = c.wl[i] + (c.wl[i + 1] - c.wl[i]) * t, wr = c.wr[i] + (c.wr[i + 1] - c.wr[i]) * t;
        if (d < -wl - m || d > wr + m) continue;
        const y = c.profile[i] + (c.profile[i + 1] - c.profile[i]) * t + SURFACE_LIFT;
        const q = j * W + k; if (Number.isNaN(g[q]) || y < g[q]) g[q] = y;
      }
    }
  }
  for (const h of houseFloors(site)) {
    const i0 = Math.max(0, Math.floor((h.bb[0] - 0.3 - x0) / cell)), i1 = Math.min(W - 1, Math.ceil((h.bb[2] + 0.3 - x0) / cell));
    const j0 = Math.max(0, Math.floor((h.bb[1] - 0.3 - z0) / cell)), j1 = Math.min(H - 1, Math.ceil((h.bb[3] + 0.3 - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
      const x = x0 + k * cell, z = z0 + j * cell;
      if (!pointInPoly(x, z, h.P)) continue;
      const q = j * W + k; if (Number.isNaN(g[q]) || h.y < g[q]) g[q] = h.y;
    }
  }
  const f = (x, z) => {
    const k = Math.round((x - x0) / cell), j = Math.round((z - z0) / cell);
    if (k < 0 || j < 0 || k >= W || j >= H) return null;
    const v = g[j * W + k]; return Number.isNaN(v) ? null : v;
  };
  f.grid = { x0, z0, cell, W, H, data: g };
  return f;
}
