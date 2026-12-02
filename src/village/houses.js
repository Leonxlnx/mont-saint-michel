// Village houses from OSM footprints + LiDAR DSM heights.
import * as THREE from 'three';
import { v3, srgb, jit, mixc } from './mesh.js';
import { clean, area2, centroid, outward, pointInPoly, distPolyEdge, distPolyline, convexParts, principalAxis, clipHalf, outsetConvex, isConvex } from './geom.js';
import { Facade } from './facade.js';
import { slateField } from './slates.js';
import { heroFor } from './heroes.js';

export const SKIP_NAMES = new Set(["Tour du Roi", "Tour de l'Arcade", 'Tour Basse', 'Tour du Nord', 'Bastion de la Tour Boucle', 'Tour Demi-Lune', 'Porte du Roi',
  'Mairie du Mont-Saint-Michel', "Tour de l'Avancée", 'Tour Gabriel', 'Logis du Roi', 'Porte du Roy']);
const SPECIAL = new Set([]);

const PAL = {
  granite: srgb(236, 230, 220), graniteWarm: srgb(242, 224, 202), graniteGrey: srgb(214, 214, 214),
  renderWhite: srgb(236, 230, 214), renderCream: srgb(232, 214, 176), renderOchre: srgb(214, 182, 128), renderGrey: srgb(205, 200, 190),
  timberDark: srgb(50, 40, 33), timberRed: srgb(100, 44, 36), timberOx: srgb(84, 40, 32), timberGrey: srgb(74, 68, 62), timberGreen: srgb(64, 80, 70),
  slate: srgb(235, 240, 250), slateWarm: srgb(250, 240, 228), shingle: srgb(150, 152, 158), shingleWood: srgb(140, 130, 120),
};

function pick(rng, items) { let s = 0; for (const [, w] of items) s += w; let r = rng.next() * s; for (const [v, w] of items) { r -= w; if (r <= 0) return v; } return items[0][0]; }

export function collectFootprints(site, owned = null) {
  const out = [];
  for (const b of site.osm.buildings) {
    const t = b.t || {};
    if (owned && owned.has(b.id)) continue; // built by the ramparts module
    if (SKIP_NAMES.has(t.name)) continue;
    if (t.man_made === 'tower' || t['building:part']) continue;
    if (t.building === 'roof') continue;
    const P = clean(b.pts);
    if (P.length < 3) continue;
    const c = centroid(P);
    const name = t.name || '';
    if (c[0] < 40 && c[1] < 40 && name !== 'Chapelle Saint-Aubert' && name !== 'Fontaine Saint-Aubert') continue;
    if (Math.abs(area2(P)) / 2 < 3) continue;
    out.push({ id: b.id, P, c, t, h: b.h, name, special: SPECIAL.has(name) ? name : null });
  }
  return out;
}

// all building-ish polygons for party wall tests (incl. towers, gates, abbey)
export function obstaclePolys(site) {
  const list = [];
  for (const k of ['buildings', 'parts']) for (const b of site.osm[k] || []) { const P = clean(b.pts); if (P.length >= 3) list.push({ id: b.id, P, bb: bbox(P) }); }
  for (const a of site.osm.areas || []) if (a.t && a.t.man_made === 'tower') { const P = clean(a.pts); if (P.length >= 3) list.push({ id: a.id, P, bb: bbox(P) }); }
  return list;
}
function bbox(P) { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0, z0, x1, z1]; }
function insideAny(x, z, polys, selfId) {
  for (const o of polys) { if (o.id === selfId) continue; const b = o.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; if (pointInPoly(x, z, o.P)) return true; }
  return false;
}

// split footprint into convex house units
function makeUnits(F, rng) {
  const units = [];
  const parts = convexParts(F.P);
  for (const part of parts) {
    const A = area2(part) / 2; if (A < 2.5) continue;
    const ax = principalAxis(part); if (!ax) continue;
    const L = ax.u1 - ax.u0;
    const special = F.special || /chapel|church/.test(F.t.building || '') || F.t.man_made === 'storage_tank';
    let n = 1;
    if (!special && L > 9.5) n = Math.max(1, Math.round(L / rng.range(5.6, 8.2)));
    if (n === 1) { units.push(part); continue; }
    // cut lines perpendicular to the long axis, irregular spacing
    const cuts = [ax.u0]; for (let i = 1; i < n; i++) cuts.push(ax.u0 + (L * (i + (rng.next() - 0.5) * 0.35)) / n); cuts.push(ax.u1);
    for (let i = 0; i < n; i++) {
      let q = clipHalf(part, -ax.ux, -ax.uz, -cuts[i]);
      q = clipHalf(q, ax.ux, ax.uz, cuts[i + 1]);
      if (q.length >= 3 && area2(q) / 2 > 2) units.push(q);
    }
  }
  return units;
}

function percentile(arr, p) { if (!arr.length) return NaN; const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))]; }

// roof description for a convex unit
function roofOf(U, rng, forceHip, axisHint = null) {
  let ax = principalAxis(U);
  if (axisHint) ax = { ...ax, ux: axisHint[0], uz: axisHint[1] };
  const ratio = (ax.u1 - ax.u0) / Math.max(0.5, ax.v1 - ax.v0);
  let hip = forceHip || (ratio < 1.18 && rng.chance(0.25));
  const eaves = [], gables = [];
  for (let i = 0; i < U.length; i++) {
    const a = U[i], b = U[(i + 1) % U.length]; const dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz);
    const c = Math.abs((dx * ax.ux + dz * ax.uz) / (L || 1));
    if (hip || c > 0.8) eaves.push(i); else gables.push(i);
  }
  // need eave lines on both sides of the ridge
  let sides = new Set(eaves.map((i) => Math.sign(outward(U[i], U[(i + 1) % U.length])[0] * -ax.uz + outward(U[i], U[(i + 1) % U.length])[1] * ax.ux)));
  if (!hip && sides.size < 2) { hip = true; eaves.length = 0; gables.length = 0; for (let i = 0; i < U.length; i++) eaves.push(i); }
  return { ax, hip, eaves, gables };
}

// inward distance of p to the line of edge i of U
function dEdge(U, i, x, z) { const a = U[i], b = U[(i + 1) % U.length]; const o = outward(a, b); return -((x - a[0]) * o[0] + (z - a[1]) * o[1]); }

export function buildHouses(ctx, B, env) {
  const site = ctx.site, R = ctx.rng('village-houses');
  const feet = collectFootprints(site, ctx.registry.ramparts?.owned);
  const obst = obstaclePolys(site);
  const houses = [];
  for (const F of feet) {
    if (F.special) continue;
    const rng = R.fork('f' + F.id);
    const units = makeUnits(F, rng);
    const isChapel = /chapel|church/.test(F.t.building || '') || /Chapelle|glise/.test(F.name);
    const isTank = F.t.man_made === 'storage_tank';
    const cents = units.map((u) => centroid(u));
    for (let ui = 0; ui < units.length; ui++) {
      const U = units[ui];
      const ur = rng.fork('u' + ui);
      const h = unitHeights(env, U, ur, F, isChapel);
      if (!h) continue;
      // on the shop streets many houses turn their gable to the street (ridge perpendicular to it)
      let hint = null;
      if (!isChapel && !isTank && env.shopLines) {
        const c0 = centroid(U); let best = null;
        for (const L of env.shopLines) for (let k = 0; k < L.length - 1; k++) {
          const a = L[k], b = L[k + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz || 1e-9;
          const t = Math.max(0, Math.min(1, ((c0[0] - a[0]) * dx + (c0[1] - a[1]) * dz) / l2));
          const d = Math.hypot(c0[0] - a[0] - t * dx, c0[1] - a[1] - t * dz);
          if (!best || d < best.d) best = { d, tx: dx / Math.sqrt(l2), tz: dz / Math.sqrt(l2) };
        }
        const hh = heroFor(F, centroid(U), cents);
        const want = hh && hh.gable !== undefined ? hh.gable : ur.chance(0.6);
        if (best && best.d < 14 && want) hint = [-best.tz, best.tx];
      }
      const roof = isTank || h.flat ? null : roofOf(U, ur, isChapel ? false : h.forceHip, hint);
      const house = { F, U, ui, rng: ur, h, roof, isChapel, isTank, c: centroid(U), cents };
      houses.push(house);
    }
  }
  // build
  const fac = new Facade(ctx, B, env);
  for (const H of houses) buildUnit(ctx, B, env, H, obst, fac);
  return { houses, facade: fac };
}

function unitHeights(env, U, rng, F, isChapel) {
  const site = { groundAt: env.ground, surfaceAt: env.surface };
  // perimeter ground
  let gmin = Infinity, gmax = -Infinity;
  for (let i = 0; i < U.length; i++) {
    const a = U[i], b = U[(i + 1) % U.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(2, Math.ceil(L / 0.8));
    for (let k = 0; k <= n; k++) { const t = k / n; const g = site.groundAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); gmin = Math.min(gmin, g); gmax = Math.max(gmax, g); }
  }
  // DSM samples inside (eroded)
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of U) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const S = [];
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) {
    if (!pointInPoly(x, z, U)) continue; if (distPolyEdge(x, z, U) < 0.45) continue;
    S.push([x, z, site.surfaceAt(x, z)]);
  }
  if (S.length < 3) for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) if (pointInPoly(x, z, U)) S.push([x, z, site.surfaceAt(x, z)]);
  if (!S.length) { const c = centroid(U); S.push([c[0], c[1], site.surfaceAt(c[0], c[1])]); }
  const hs = S.map((s) => s[2]);
  let top = percentile(hs, 0.9);
  const above = top - gmin;
  if (above < 2.2) return null; // nothing there
  const flat = above < 4.0 && Math.abs(area2(U)) / 2 < 120;
  return { gmin, gmax, top, S, flat, forceHip: false, med: percentile(hs, 0.5) };
}

function buildUnit(ctx, B, env, H, obst, fac) {
  const { U, rng, h, F } = H;
  const site = ctx.site;
  const c = H.c; const det = ctx.detail(c[0], h.top - 4, c[1]);
  H.det = det;
  // ------------------------------------------------ roof geometry parameters
  let eave, ridge, k, dmax = 0;
  const roof = H.roof;
  if (roof) {
    for (const s of h.S) { let d = Infinity; for (const i of roof.eaves) d = Math.min(d, dEdge(U, i, s[0], s[1])); s.d = d; dmax = Math.max(dmax, d); }
    // also polygon vertices for exact dmax
    for (const p of U) { let d = Infinity; for (const i of roof.eaves) d = Math.min(d, dEdge(U, i, p[0], p[1])); dmax = Math.max(dmax, d); }
    // centre-ish max: sample a fine grid
    const pitch = H.isChapel ? rng.range(52, 58) : rng.range(46, 58);
    k = Math.tan(pitch * Math.PI / 180);
    // fit slope on samples
    const fit = h.S.filter((s) => s.d > 0.5 && s.d < dmax - 0.4);
    if (fit.length > 8) {
      let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const s of fit) { sx += s.d; sy += s[2]; sxx += s.d * s.d; sxy += s.d * s[2]; }
      const n = fit.length; const ks = (n * sxy - sx * sy) / Math.max(1e-6, n * sxx - sx * sx);
      if (ks > 0.6 && ks < 2.4) k = k * 0.5 + ks * 0.5;
    }
    ridge = Math.max(h.top, percentile(h.S.map((s) => s[2]), 0.97) - 0.2);
    eave = ridge - k * dmax;
    const minEave = Math.max(h.gmin + 3.2, h.gmax + 1.2);
    if (eave < minEave) { eave = minEave; if (ridge - eave > 0.8) k = Math.max(0.5, (ridge - eave) / dmax); else ridge = eave + k * dmax; }
    // very tall roofs on wide units: keep a believable eave
    if (k * dmax > 9) { k = 9 / dmax; eave = ridge - 9; }
  } else {
    eave = Math.max(h.top - 0.4, h.gmin + 2.6); ridge = eave; k = 0;
  }
  H.eave = eave; H.ridge = ridge; H.k = k; H.dmax = dmax;
  const roofH = (x, z) => { if (!roof) return eave; let d = Infinity; for (const i of roof.eaves) d = Math.min(d, dEdge(U, i, x, z)); return eave + k * d; };
  H.roofH = roofH;

  // ------------------------------------------------ style
  const zSouth = c[1];
  const nearGR = Math.min(...env.shopLines.map((l) => distPolyline(c[0], c[1], l))) < 12;
  let style;
  if (H.isChapel) style = 'chapel';
  else if (H.isTank) style = 'stone';
  else style = pick(rng, [['stone', nearGR ? 20 : 44], ['timber', nearGR ? 55 : 12], ['shingle', nearGR ? 32 : 16], ['render', 9]]);
  const S = H.style = {
    kind: style,
    stoneTint: jit(pick(rng, [[PAL.granite, 5], [PAL.graniteWarm, 3], [PAL.graniteGrey, 3]]), rng, 0.1, 0.03),
    renderTint: jit(style === 'timber' ? pick(rng, [[PAL.renderCream, 5], [PAL.renderWhite, 3], [PAL.renderOchre, 1]]) : pick(rng, [[PAL.renderWhite, 4], [PAL.renderCream, 4], [PAL.renderOchre, 2], [PAL.renderGrey, 2]]), rng, 0.05, 0.02),
    timber: jit(pick(rng, [[PAL.timberDark, 5], [PAL.timberRed, 3], [PAL.timberOx, 2], [PAL.timberGrey, 1.5], [PAL.timberGreen, 1.5], [srgb(118, 98, 64), 1.5]]), rng, 0.1, 0.03),
    slateTint: jit(pick(rng, [[PAL.slate, 6], [PAL.slateWarm, 2]]), rng, 0.08, 0.03),
    shingle: jit(pick(rng, [[PAL.shingle, 3], [PAL.shingleWood, 2]]), rng, 0.08, 0.02),
    jetty: style === 'timber' ? rng.range(0.22, 0.45) : style === 'shingle' ? rng.range(0, 0.25) : 0,
    gf: rng.range(3.0, 3.6), fh: rng.range(2.6, 2.95),
    frame: pick(rng, [[srgb(232, 228, 216), 5], [srgb(62, 70, 58), 1.5], [srgb(92, 58, 40), 1.5], [srgb(150, 40, 32), 1], [srgb(60, 72, 92), 1]]),
    shutters: rng.chance(0.4) ? pick(rng, [[srgb(70, 92, 78), 2], [srgb(94, 104, 118), 2], [srgb(120, 50, 40), 1.5], [srgb(110, 90, 66), 2], [srgb(180, 175, 160), 1]]) : null,
    winW: rng.range(0.72, 1.0), winH: rng.range(1.15, 1.5), bay: rng.range(1.9, 2.7),
    flowers: rng.chance(0.35),
    ashlar: H.isChapel || rng.chance(0.28),
  };
  const hero = heroFor(F, H.c, H.cents || [H.c]);
  if (hero) {
    const { units, west, test, ...o } = hero; void units; void west; void test;
    Object.assign(S, o); H.hero = true;
    if (S.kind === 'timber' && hero.jetty === undefined) S.jetty = 0.3;
    if (S.kind === 'stone' || S.kind === 'render') { if (hero.jetty === undefined) S.jetty = 0; }
    if (hero.shutters !== undefined) S.shutters = hero.shutters;
  }
  if (ctx.params?.shot === 'F05') { // blue-hour Grande Rue (film target): weathered, stained plaster, dark timbers, dark frames
    { const wb = [0.052, 0.034, 0.022]; S.timber = S.timber.map((x, i) => x * 0.25 + wb[i] * 0.75 * (0.85 + 0.3 * (Math.abs(Math.sin(F.id * 0.37)) % 1))); } // weathered brown-grey oak everywhere (no green / red painted timbers in the target)
    { const pb = srgb(208, 194, 164); S.renderTint = S.renderTint.map((x, i) => x * 0.4 + pb[i] * 0.6); }
    S.renderTint = [S.renderTint[0] * 0.9, S.renderTint[1] * 0.86, S.renderTint[2] * 0.76];
    S.timber = S.timber.map((x) => x * 1.15);
    S.jetty = (S.jetty || 0) * 0.5;
    { const g = (S.renderTint[0] + S.renderTint[1] + S.renderTint[2]) / 3; S.renderTint = S.renderTint.map((x) => x * 0.75 + g * 0.25); }
    if (S.frame[0] > 0.6 && S.frame[2] > 0.5) S.frame = srgb(70, 52, 40);
    { const gr = (c) => Array.isArray(c) && c[1] > c[0] * 1.05 && c[1] > c[2] * 0.9; // F05: no green / teal shopfronts, frames or awnings in the target's lane
      if (gr(S.frame)) S.frame = srgb(66, 46, 36); if (gr(S.shopCol)) S.shopCol = srgb(84, 30, 26); if (gr(S.shutters)) S.shutters = srgb(92, 70, 52); if (gr(S.awning)) S.awning = srgb(170, 150, 118); }
    if (S.awnBig) S.awning = srgb(226, 210, 178); // the target's big awning reads light cream canvas
    if (S.squareStones) S.stoneScale = 0.72; // near-right pier: smaller rubble like the target
    S.stoneTint = S.stoneTint.map((x) => x * 0.8); // target stone reads darker than the lamp-lit timber
  }
  // ------------------------------------------------ walls
  const cut = new Set(); // edges that are shared with other units of the same footprint
  const edges = [];
  const nE = U.length;
  // floor reference: ground at the lowest exposed front
  for (let i = 0; i < nE; i++) {
    const a = U[i], b = U[(i + 1) % nE]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
    const o = outward(a, b);
    let inside = 0, inSelf = 0;
    for (const t of [0.2, 0.5, 0.8]) {
      const x = a[0] + (b[0] - a[0]) * t + o[0] * 0.7, z = a[1] + (b[1] - a[1]) * t + o[1] * 0.7;
      if (pointInPoly(x, z, F.P)) { inSelf++; inside++; } else if (insideAny(x, z, obst, F.id)) inside++;
    }
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const dGR = Math.min(...env.shopLines.map((l) => distPolyline(mx + o[0], mz + o[1], l)));
    let dLane = Infinity; for (const L2 of env.lanes) dLane = Math.min(dLane, distPolyline(mx + o[0], mz + o[1], L2));
    const party = inside >= 2;
    const isGable = roof ? roof.gables.includes(i) : false;
    // ground along edge
    let gl = Infinity, gh = -Infinity; const gs = [];
    const n = Math.max(2, Math.ceil(L / 0.5));
    for (let s = 0; s <= n; s++) { const t = s / n; const g = env.ground(a[0] + (b[0] - a[0]) * t + o[0] * 0.4, a[1] + (b[1] - a[1]) * t + o[1] * 0.4); gs.push(g); gl = Math.min(gl, g); gh = Math.max(gh, g); }
    edges.push({ i, a, b, L, o, party, isGable, street: !party && dGR < 3.5, lane: !party && dLane < 3.0, gl, gh, gs, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
  }
  // the front: exposed edge facing the Grande Rue, else a lane, else the longest exposed edge
  let front = edges.filter((e) => !e.party && e.street).sort((p, q) => q.L - p.L)[0] || edges.filter((e) => !e.party && e.lane).sort((p, q) => q.L - p.L)[0] || edges.filter((e) => !e.party).sort((p, q) => q.L - p.L)[0];
  const lvl0 = front ? front.gl + 0.12 : h.gmin + 0.1;
  H.lvl0 = lvl0;
  H.front = front;
  const levels = [lvl0];
  let y = lvl0 + (front && front.street ? S.gf + 0.3 : S.gf);
  while (y < eave - 0.4) { levels.push(y); y += S.fh; }
  H.levels = levels;
  // ------------------------------------------------ roof first (gutters need the overhangs), then walls
  if (roof) buildRoof(ctx, B, H, edges);
  else fac.flatTop(H, edges);
  H.edges = edges;
  for (const e of edges) fac.wall(H, e, e === front);
}

function buildRoof(ctx, B, H, edges) {
  const { U, roof, rng, eave, k } = H; const S = H.style;
  const det = H.det;
  const off = [];
  for (let i = 0; i < U.length; i++) {
    const e = edges.find((q) => q.i === i);
    const isE = roof.eaves.includes(i);
    let o = isE ? rng.range(0.3, 0.5) : rng.range(0.15, 0.28);
    if (e && !e.party && e === H.front) o += S.multiJetty ? S.jetty * Math.max(1, H.levels.length - (S.cladFrom ?? 1)) : S.jetty;
    if (e && e.party) o = isE ? 0.05 : 0.0;
    off.push(o);
  }
  const O = outsetConvex(U, off);
  if (!isConvex(O)) return;
  const slate = B.get('slate');
  const tint = S.slateTint;
  const th = 0.14; // slab thickness
  const roofH = H.roofH;
  const ridgeSegs = [];
  for (const i of roof.eaves) {
    let face = O.slice();
    const oi = outward(U[i], U[(i + 1) % U.length]);
    for (const j of roof.eaves) {
      if (j === i) continue;
      const oj = outward(U[j], U[(j + 1) % U.length]);
      // keep d_i <= d_j  ->  -(p-a_i).o_i <= -(p-a_j).o_j  ->  p.(o_j - o_i) <= a_j.o_j - a_i.o_i
      const nx = oj[0] - oi[0], nz = oj[1] - oi[1];
      const d = U[j][0] * oj[0] + U[j][1] * oj[1] - (U[i][0] * oi[0] + U[i][1] * oi[1]);
      if (Math.hypot(nx, nz) < 1e-6) continue;
      face = clipHalf(face, nx, nz, d);
      if (face.length < 3) break;
    }
    if (face.length < 3) continue;
    const ed = [U[(i + 1) % U.length][0] - U[i][0], U[(i + 1) % U.length][1] - U[i][1]]; const el = Math.hypot(ed[0], ed[1]); ed[0] /= el; ed[1] /= el;
    const sec = Math.sqrt(1 + k * k);
    const uvF = (p) => [p[0] * ed[0] + p[2] * ed[1], dEdge(U, i, p[0], p[2]) * sec];
    const P3 = face.map((p) => [p[0], eave + k * dEdge(U, i, p[0], p[1]), p[1]]);
    // CCW from above: face polygon is positive area2 in (x,z) which is clockwise seen from +y? use convex() with normal override
    const n = v3.norm([oi[0] * k, 1, oi[1] * k]);
    const tl = jit(tint, rng, 0.04, 0.01);
    slate.convex(orient(P3, n), tl, (p) => uvF(p), n);
    { // individual slates near the camera
      const fc2 = face.reduce((m, q) => [m[0] + q[0] / face.length, m[1] + q[1] / face.length], [0, 0]);
      if (ctx.distToFocus(fc2[0], eave + k * dEdge(U, i, fc2[0], fc2[1]), fc2[1]) < 28) {
        const ui = U[i]; const O = [ui[0], eave, ui[1]];
        const Vd = [-oi[0] / sec, k / sec, -oi[1] / sec];
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const q of face) { const uu = (q[0] - ui[0]) * ed[0] + (q[1] - ui[1]) * ed[1], vv = dEdge(U, i, q[0], q[1]) * sec; u0 = Math.min(u0, uu); u1 = Math.max(u1, uu); v0 = Math.min(v0, vv); v1 = Math.max(v1, vv); }
        const inside = (uu, vv) => { const d = vv / sec; const x = ui[0] + ed[0] * uu - oi[0] * d, z = ui[1] + ed[1] * uu - oi[1] * d; return pointInPoly(x, z, face); };
        slateField(B.get('blocks'), v3.add(O, v3.mul(n, 0.004)), [ed[0], 0, ed[1]], Vd, n, u0, u1, v0, v1, inside, rng, { exp: rng.range(0.11, 0.14), w: rng.range(0.22, 0.3), tint: tint.map((x) => x * 0.95), lichen: rng.range(0.03, 0.12) });
      }
    }
    // underside (boarded soffit) and edge strips
    const wood = B.get('wood');
    const under = P3.map((p) => [p[0], p[1] - th, p[2]]);
    wood.convex(orient(under, v3.mul(n, -1)), srgb(70, 58, 48), (p) => [p[0], p[2]], v3.mul(n, -1));
    // edges: strips on the outline edges of the face that lie on the outset polygon (not ridge/hip lines)
    for (let a = 0; a < face.length; a++) {
      const p = face[a], q = face[(a + 1) % face.length];
      const onRidge = Math.abs(roofH(p[0], p[1]) - (eave + k * dEdge(U, i, p[0], p[1]))) < 0.02 && Math.abs(roofH(q[0], q[1]) - (eave + k * dEdge(U, i, q[0], q[1]))) < 0.02 && isRidgeLine(U, roof, i, p, q);
      const A = [p[0], eave + k * dEdge(U, i, p[0], p[1]), p[1]], Bq = [q[0], eave + k * dEdge(U, i, q[0], q[1]), q[1]];
      if (onRidge) { ridgeSegs.push([A, Bq]); continue; }
      const A2 = [A[0], A[1] - th, A[2]], B2 = [Bq[0], Bq[1] - th, Bq[2]];
      const nn = v3.norm(v3.cross(v3.sub(Bq, A), [0, -1, 0]));
      const fc = face.reduce((m, q) => [m[0] + q[0] / face.length, m[1] + q[1] / face.length], [0, 0]);
      slate.quadToward(A2, B2, Bq, A, [(p[0] + q[0]) / 2 - fc[0], 0, (p[1] + q[1]) / 2 - fc[1]], mixc(tl, [0.3, 0.3, 0.32], 0.5), [[0, 0], [v3.len(v3.sub(Bq, A)), 0], [v3.len(v3.sub(Bq, A)), th], [0, th]]);
      void nn;
    }
    // gutter along this face's eave (the outset edge on line i)
    if (!roof.hip || true) H.gutters = H.gutters || [];
    const oe = outward(U[i], U[(i + 1) % U.length]);
    const ow = off[U.indexOf(U[i])] ?? 0.35;
    H.gutters.push({ i, a: U[i], b: U[(i + 1) % U.length], o: oe, off: off[i], ow });
  }
  // ridge caps
  const cap = mixc(tint, [0.25, 0.25, 0.27], 0.4);
  const seen = new Set();
  for (const [A, Bq] of ridgeSegs) {
    const key = [A, Bq].map((p) => p.map((v) => v.toFixed(1)).join(',')).sort().join('|'); if (seen.has(key)) continue; seen.add(key);
    const d = v3.sub(Bq, A); const L = v3.len(d); if (L < 0.2) continue;
    // ridge roll: box rotated 45 deg about the ridge axis
    const ax = v3.mul(d, 1 / L); let side = v3.norm(v3.cross(ax, [0, 1, 0])); if (v3.len(side) < 0.1) side = [1, 0, 0];
    const up = v3.norm(v3.cross(side, ax));
    const ay = v3.norm(v3.add(up, side)), az = v3.norm(v3.sub(up, side));
    B.get('slate').box(v3.add(v3.lerp(A, Bq, 0.5), v3.mul(up, 0.04)), ax, ay, az, L / 2 + 0.05, 0.11, 0.11, cap, null, 1);
  }
  H.ridgeSegs = ridgeSegs;
  H.roofOutset = O;
  H.roofOff = off;
}

function isRidgeLine(U, roof, i, p, q) {
  // both points equidistant to line i and some other eave line j
  for (const j of roof.eaves) {
    if (j === i) continue;
    const dp = Math.abs(dEdge(U, i, p[0], p[1]) - dEdge(U, j, p[0], p[1])), dq = Math.abs(dEdge(U, i, q[0], q[1]) - dEdge(U, j, q[0], q[1]));
    if (dp < 0.02 && dq < 0.02) return true;
  }
  return false;
}

// order polygon so that its winding matches normal n
export function orient(P, n) {
  let s = [0, 0, 0]; for (let i = 1; i < P.length - 1; i++) s = v3.add(s, v3.cross(v3.sub(P[i], P[0]), v3.sub(P[i + 1], P[0])));
  return v3.dot(s, n) < 0 ? P.slice().reverse() : P;
}
export { dEdge };
