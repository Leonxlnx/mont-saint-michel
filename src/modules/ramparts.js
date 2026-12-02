// RAMPARTS: city walls (chemin de ronde, crenellations, machicolations), towers, gates (Porte du Roi + Logis du Roi,
// Porte du Boulevard, Porte de l'Avancee), terrace / garden / retaining walls and handrails of the island.
// Everything is fitted to the LiDAR surface (ctx.site) and OpenStreetMap lines; masonry is drawn by one procedural
// stone material (src/ramparts/stone.js).
import * as THREE from 'three';
import { GB, centroid, pointInPoly, polyLen } from '../ramparts/geo.js';
import { stoneMaterial, K } from '../ramparts/stone.js';
import { farRamp } from '../mount/farlook.js'; // wide-shot (>260 m) masonry look, src/mount
import { analyseCityWall, buildCityWall, buildMinorWall, buildHandrail, quadN } from '../ramparts/walls.js';
import { buildTower, cleanRing, circle, offsetRing, ringHeights, cone, cylinder } from '../ramparts/towers.js';
import { buildGate, passageFloorAt } from '../ramparts/gate.js';
import { wallGate } from '../ramparts/gates2.js';
import { blockStats, setStoneDistance, blockFace } from '../ramparts/blocks.js';
import { addLight } from '../core/atmosphere.js';
import { buildStair } from '../ramparts/stairs.js';
import { buildManor } from '../ramparts/manor.js';
import { buildWallLamps } from '../ramparts/lamps.js';

const ABBEY_BOX = { x0: -75, x1: 55, z0: -55, z1: 40 };
// OSM walls that are really building / stair outlines or duplicate the rampart parapets next to the Porte du Roi
const SKIP_WALLS = new Set([948956204, 949656496, 949656498, 948965560, 948965561, 948956205, 948846338, 948956203]);

function byId(site, layer, id) { return (site.osm[layer] || []).find((f) => f.id === id); }

export async function build(ctx) {
  const t0 = performance.now();
  const site = ctx.site;
  const rng = ctx.rng('ramparts');
  const mat = stoneMaterial(ctx);
  if (!mat.userData.mtFar) { farRamp(mat); mat.userData.mtFar = true; }
  const gb = new GB();
  const NEAR_R = Number(ctx.params?.stoneR ?? 24);
  const near = (p, m = 0) => ctx.distToFocus(p[0], p[1], p[2]) < NEAR_R + m;
  setStoneDistance((p) => ctx.distToFocus(p[0], p[1], p[2]));
  const owned = new Set();
  const log = (...a) => console.log('[ramparts]', ...a);

  // ------------------------------------------------------------------ which walls are ours
  const medianGround = (pts) => { const v = pts.map((p) => site.groundAt(p[0], p[1])).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const inAbbey = (w) => {
    if (w.t.name === 'Abbaye du Mont Saint-Michel') return true;
    const c = centroid(w.pts);
    return c[0] > ABBEY_BOX.x0 && c[0] < ABBEY_BOX.x1 && c[1] > ABBEY_BOX.z0 && c[1] < ABBEY_BOX.z1 && medianGround(w.pts) > 45;
  };
  const cityWalls = site.find('walls', (w) => w.t.barrier === 'city_wall' && !inAbbey(w) && polyLen(w.pts) > 0.8);
  const cityLines = cityWalls.map((w) => w.pts);

  // ------------------------------------------------------------------ towers
  const ring = (layer, id) => { const f = byId(site, layer, id); owned.add(id); return f ? cleanRing(f.pts) : null; };
  const libW = byId(site, 'walls', 211285961);
  const libArc = libW.pts.filter((p) => p[0] > 105.6 && p[0] < 119.5 && p[1] > 87.9 && p[1] < 102.6);
  const T = [
    { name: 'Tour du Roi', ring: ring('areas', 949291463), mach: false, noMerlons: true, kind: 19, blockOpts: { kind: 18, hMin: 0.2, hMax: 0.44, wMin: 0.26, wMax: 0.66, proud: 0.025 }, yTopOverride: 20.6, torus: { y: 18.75 }, spout: { dir: [0.75, 0.66], y: 18.9 },
      windows: [{ dir: [-0.82, -0.57], y: 12.9, w: 0.55, h: 0.75 }, { dir: [-0.9, -0.43], y: 16.1, w: 0.55, h: 0.7 }] },
    { name: "Tour de l'Arcade", ring: ring('buildings', 949291464), mach: true, noMerlons: true, roof: { h: 4.6, overhang: 0.2 }, topQ: 0.3 },
    { name: 'Tour de la Liberte', ring: cleanRing(libArc), mach: true },
    { name: 'Tour Basse', ring: ring('buildings', 949291461), mach: false, topQ: 0.5, merlonW: 1.1, crenelW: 0.9 },
    { name: 'Tour Demi-Lune', ring: ring('buildings', 949291460), mach: true, topQ: 0.45 },
    { name: 'Bastion de la Tour Boucle', ring: ring('buildings', 949282421), mach: false, topQ: 0.4, step: 0.8 },
    { name: 'Tour du Nord', ring: ring('buildings', 949282420), mach: true, topQ: 0.6 },
    { name: 'Tour Gabriel', ring: circle(-114.2, 52.5, 8.4, 72), mach: true, noMerlons: false, gabriel: true, topQ: 0.5, merlonW: 2.6, crenelW: 0.35 },
    { name: 'Tour Claudine', ring: circle(42.2, -45.0, 3.4, 28), mach: true, topQ: 0.7 },
  ];
  owned.add(948229039); owned.add(41667883); owned.add(949176283); owned.add(948965567); owned.add(41665123);
  const towerRings = [];
  for (const t of T) {
    if (!t.ring || t.ring.length < 3) { log('missing tower', t.name); continue; }
    const h = ringHeights(site, t.ring, t.topQ ?? 0.85);
    t.yTop = t.yTopOverride ?? h.top; t.yFoot = h.foot - 0.8;
    if (t.gabriel) { t.yTop = 19.0; }
    t.seed = rng.next() * 1000;
    towerRings.push(offsetRing(t.ring, 0.45));
    log(t.name, 'top', t.yTop.toFixed(1), 'foot', t.yFoot.toFixed(1), 'p50', h.p50.toFixed(1), 'max', h.max.toFixed(1));
  }

  // ------------------------------------------------------------------ gate block (Porte du Roi + Logis du Roi)
  const mairie = byId(site, 'buildings', 41667871);
  const gateRing = mairie ? cleanRing(mairie.pts) : null;
  if (mairie) { owned.add(41667871); for (const id of [948846334, 1539813858, 1539813859, 1539813862, 1539813863]) owned.add(id); }
  const WG = [
    { name: "Porte de l'Avancee", c: [1.15, 119.4], dir: [0.24, -0.97], depth: 2.4, width: 5.6, gOut: 6.8, gIn: 7.0, top: 11.6, hs: 1.5, ys0: 2.4, merlons: true },
    { name: 'Porte du Boulevard', c: [18.4, 111.6], dir: [0.96, 0.28], depth: 3.6, width: 5.4, gOut: 7.8, gIn: 9.0, top: 14.2, hs: 1.45, ys0: 2.6, merlons: true },
  ];
  const wgRings = WG.map((d) => { const l = Math.hypot(...d.dir); const P = [d.dir[0] / l, d.dir[1] / l], A = [P[1], -P[0]]; const hw = d.width / 2 + 0.2, h2 = d.depth / 2 + 0.2;
    return [[-hw, -h2], [hw, -h2], [hw, h2], [-hw, h2]].map(([u, v]) => [d.c[0] + A[0] * u + P[0] * v, d.c[1] + A[1] * u + P[1] * v]); });
  const clipRings = [...towerRings, ...(gateRing ? [offsetRing(gateRing, 0.3)] : []), ...wgRings.map((r) => cleanRing(r))];
  const clipped = (x, z) => clipRings.some((r) => pointInPoly(x, z, r));

  // ------------------------------------------------------------------ city walls
  const walkCells = new Map(); // 1 m cells -> walk height (for parapets / handrails on the walls, and other modules)
  const cell = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  let nCity = 0, lenCity = 0;
  const lampWalls = [];
  for (const w of cityWalls) {
    const W = analyseCityWall(site, w.pts);
    if (!W) continue;
    W.keep = W.st.map((p) => !clipped(p[0], p[1]));
    if (!W.keep.some(Boolean)) continue;
    // machicolations on the tall outer walls standing on the sand / rock (south and east fronts)
    const footMed = [...W.foot].sort((a, b) => a - b)[Math.floor(W.foot.length / 2)];
    const hMed = [...W.top].map((t, i) => t - W.foot[i]).sort((a, b) => a - b)[Math.floor(W.top.length / 2)];
    const c = centroid(w.pts);
    const mach = footMed < 10.5 && hMed > 7 && c[1] > -20 && c[0] > 0;
    const res = buildCityWall(gb, W, { mach, seed: rng.next() * 1000, rng: rng.fork('w' + w.id), detail: (x, y, z) => ctx.detail(x, y, z), minH: 2.5, maxH: 22, near });
    for (let i = 0; i < W.st.length; i++) {
      if (!W.keep[i]) continue;
      const p = W.st[i], q = W.N[i];
      for (let o = res.fi[i]; o <= res.fo[i]; o += 0.5) walkCells.set(cell(p[0] + q[0] * o, p[1] + q[1] * o), res.yWalk[i]);
    }
    if (ctx.params?.rdbg) {
      const [dx, dz] = ctx.params.rdbg.split(',').map(Number);
      W.st.forEach((p, i) => { if (Math.hypot(p[0] - dx, p[1] - dz) < 8) log('dbg', w.id, p.map((v) => v.toFixed(1)).join(','), 'n', W.N[i].map((v) => v.toFixed(2)).join(','), 'fo', res.fo[i].toFixed(2), 'top', res.yTop[i].toFixed(2), 'walk', res.yWalk[i].toFixed(2), 'foot', W.foot[i].toFixed(2), 'in', W.inner[i].toFixed(2), 'keep', W.keep[i], 'mach', mach); });
    }
    lampWalls.push(W.st.map((p, i) => ({ x: p[0] + W.N[i][0] * res.fo[i], z: p[1] + W.N[i][1] * res.fo[i], nx: W.N[i][0], nz: W.N[i][1], foot: W.foot[i], top: res.yTop[i], keep: W.keep[i] })).filter((q) => q.keep));
    owned.add(w.id); nCity++; lenCity += W.len;
  }
  const walkAt = (x, z) => walkCells.get(cell(x, z)) ?? null;
  ctx.registry.ramparts = { walkAt, owned };
  log('city walls', nCity, 'length', lenCity.toFixed(0));
  { const wl = buildWallLamps(ctx, lampWalls); if (wl) ctx.scene.add(wl); }

  // ------------------------------------------------------------------ towers geometry
  for (const t of T) {
    if (!t.ring || t.yTop == null) continue;
    const r = rng.fork(t.name);
    buildTower(gb, ctx, { ring: t.ring, yTop: t.yTop, yFoot: t.yFoot, mach: t.mach, noMerlons: t.noMerlons, roof: t.roof, seed: t.seed, openNear: null,
      openFn: null, merlonW: t.merlonW, crenelW: t.crenelW, step: t.step, cityLines, near, torus: t.torus, windows: t.windows, spout: t.spout, kind: t.kind, blockOpts: t.blockOpts }, r);
    if (t.gabriel) gabrielTop(gb, ctx, t, r);
  }

  // ------------------------------------------------------------------ gate
  if (gateRing) buildGate(gb, ctx, { ring: gateRing, rng: rng.fork('gate'), glass: null, near, addLight: (def, cd) => {
    const h = addLight(def); const set = (tod) => h.setIntensity(cd * THREE.MathUtils.smoothstep(tod.night ?? 0, 0.2, 0.6)); set(ctx.tod); ctx.onTod(set); } });
  for (const d of WG) wallGate(gb, ctx, d, rng.fork(d.name), near);
  // F04 only: lit manor at the end of the sight line through the Porte du Roi exit (src/ramparts/manor.js)
  if (ctx.params?.shot === 'F04' && ctx.params?.manor !== '0') buildManor(gb, ctx, { C: [75.6, 106.4], N: [-0.987, 0.162], side: [53.0, 14.2, 113.0], addLight: (def, cd) => {
    const h = addLight(def); const set = (tod) => h.setIntensity(cd * THREE.MathUtils.smoothstep(tod.night ?? 0, 0.2, 0.6)); set(ctx.tod); ctx.onTod(set); } });
  // stone skin over the Hotel Poulard flank facing the drawbridge (F04 left side): rubble face a few cm proud of the
  // village wall, with a small lit leaded window high up (agreed with the lead; the village house stays as is behind)
  if (near([37, 12, 113.5], 6)) {
    const A = [31.6, 112.4], B = [40.6, 114.2]; const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L, nx = -uz, nz = ux;   // n points south (toward the camera)
    const off = 0.12;
    const P = (s2, y) => [A[0] + ux * s2 + nx * off, y, A[1] + uz * s2 + nz * off];
    const gAt = (s2) => site.groundAt(A[0] + ux * s2 + nx * 0.8, A[1] + uz * s2 + nz * 0.8) - 0.3;
    let top = 1e9; for (let s2 = 0.5; s2 < L; s2 += 1) top = Math.min(top, site.surfaceAt(A[0] + ux * s2 - nx * 1.5, A[1] + uz * s2 - nz * 1.5) - 0.4);
    top = Math.max(top, 15);
    const N = [nx, 0, nz]; const ms = [K.MORTAR, 5, top, 8.6];
    // window opening (leaded, warm lit), high near the gate end
    const wS = 7.12, wY = 11.8, ww = 0.98, wh = 1.6, wD = 0.1;   // leaded window cut by the top-left frame edge (target)
    const brk = [...Array.from({ length: 13 }, (_, i) => i * L / 12), wS - ww / 2 - 0.06, wS + ww / 2 + 0.06].sort((p, q) => p - q);
    for (let i = 0; i < brk.length - 1; i++) { const s0 = brk[i], s1 = brk[i + 1]; if (s1 - s0 < 1e-3) continue;
      // mortar bed 1 cm behind the stone bed, in small quads (large triangles + log depth let it poke through the stones)
      const Pm = (s2, y) => { const t = P(s2, y); return [t[0] - nx * 0.012, y, t[2] - nz * 0.012]; };
      const q = (ya0, ya1, yb0, yb1) => { const nb = Math.max(1, Math.ceil(Math.max(ya1 - ya0, yb1 - yb0) / 0.5)); const ss = [s0, s1].map((v) => v);
        for (let ss0 = 0; ss0 < 1; ss0 += 0.5) { const sa = s0 + (s1 - s0) * ss0, sb = s0 + (s1 - s0) * (ss0 + 0.5); void ss;
          const yl = (f, t) => (f === 0 ? ya0 + (yb0 - ya0) * t : ya1 + (yb1 - ya1) * t);
          for (let k = 0; k < nb; k++) { const ta = ss0, tb = ss0 + 0.5;
            const y00 = yl(0, ta) + (yl(1, ta) - yl(0, ta)) * k / nb, y01 = yl(0, ta) + (yl(1, ta) - yl(0, ta)) * (k + 1) / nb;
            const y10 = yl(0, tb) + (yl(1, tb) - yl(0, tb)) * k / nb, y11 = yl(0, tb) + (yl(1, tb) - yl(0, tb)) * (k + 1) / nb;
            quadN(gb, Pm(sa, y00), Pm(sb, y10), Pm(sb, y11), Pm(sa, y01), N, ms, [sa, y00], [sb, y10], [sb, y11], [sa, y01]); } } };
      if (s0 >= wS - ww / 2 - 0.07 && s1 <= wS + ww / 2 + 0.07) { q(gAt(s0), wY - wh / 2 - 0.06, gAt(s1), wY - wh / 2 - 0.06); q(wY + wh / 2 + 0.06, top, wY + wh / 2 + 0.06, top); }
      else q(gAt(s0), top, gAt(s1), top); }
    const free = (p) => { const s2 = (p[0] - A[0]) * ux + (p[2] - A[1]) * uz;
      void s2;
      return true; };
    { const bo2 = { kind: 21, hMin: 0.26, hMax: 0.6, wMin: 0.3, wMax: 1.1, proud: 0.0, yTop: top, yBase: 8.6, split: 0.3, tight: true }; const rp = rng.fork('poulard');
      const mp = (s2, y) => ({ p: P(s2, y), n: N }); const nr = (p) => free(p) && near(p, 3); const wa = wS - ww / 2 - 0.06, wb = wS + ww / 2 + 0.06;
      blockFace(gb, mp, 0, wa, gAt, () => top, rp, nr, bo2);
      blockFace(gb, mp, wb, L, gAt, () => top, rp, nr, bo2);
      blockFace(gb, mp, wa, wb, gAt, () => wY - wh / 2 - 0.06, rp, nr, { ...bo2, wMin: 0.3, wMax: 0.5 });
      blockFace(gb, mp, wa, wb, () => wY + wh / 2 + 0.06, () => top, rp, nr, { ...bo2, wMin: 0.3, wMax: 0.5 }); }
    const C = P(wS, wY); const Pw = (s2, y, d) => { const q = P(s2, y); return [q[0] + nx * d, y, q[2] + nz * d]; };
    gb.box(Pw(wS, wY, -wD), ux, uz, ww / 2, wh / 2, 0.01, [8, 2, 0, 0]);                       // leaded glass (diamond cames in the shader)
    for (const sg of [-1, 1]) gb.box(Pw(wS + sg * (ww / 2 + 0.03), wY, -wD / 2), ux, uz, 0.035, wh / 2 + 0.03, wD / 2 + 0.02, [K.MORTAR, 3, top, 8.6]);  // reveals
    gb.box(Pw(wS, wY + wh / 2 + 0.03, -wD / 2), ux, uz, ww / 2 + 0.06, 0.035, wD / 2 + 0.02, [K.MORTAR, 3, top, 8.6]);
    const FR = [K.IRON, 3, 0, 0];                                                                 // dark iron casement frame + transom
    for (const sg of [-1, 1]) gb.box(Pw(wS + sg * (ww / 2 - 0.03), wY, -wD + 0.03), ux, uz, 0.035, wh / 2, 0.03, FR);
    gb.box(Pw(wS, wY + wh / 2 - 0.03, -wD + 0.03), ux, uz, ww / 2, 0.035, 0.03, FR);
    gb.box(Pw(wS, wY - wh / 2 + 0.03, -wD + 0.03), ux, uz, ww / 2, 0.035, 0.03, FR);
    gb.box(Pw(wS, wY + wh * 0.18, -wD + 0.03), ux, uz, ww / 2, 0.025, 0.025, FR);
    gb.box(Pw(wS, wY, -wD + 0.03), ux, uz, 0.02, wh / 2, 0.025, FR);
    // projecting moulded sill course along the wall (mossy top), as in the target
    { const s0 = 4.4, s1 = 8.45; const sY = wY - wh / 2 - 0.08; const c0 = Pw((s0 + s1) / 2, sY - 0.06, 0.06);
      gb.box(c0, ux, uz, (s1 - s0) / 2, 0.14, 0.09, [21, 401, sY + 0.2, 8.6]);
      gb.box([c0[0] + nx * 0.03, sY + 0.11, c0[2] + nz * 0.03], ux, uz, (s1 - s0) / 2, 0.035, 0.13, [21, 402, sY + 0.2, 8.6]); }
    // round-topped granite bollard (chasse-roue) at the corner of the bridge, and a faint cool fill on the wall
    { const bx = 39.55, bz = 114.55, by = site.groundAt(bx, bz) - 0.2, r = 0.37, hgt = 1.62;
      const cyl = new THREE.CylinderGeometry(r, r * 1.05, hgt, 18, 3); cyl.scale(1, 1, 0.5); cyl.translate(bx, by + hgt / 2, bz);
      gb.addGeometry(cyl, [21, 333, by + hgt + 0.4, by - 0.9], true);
      const dome = new THREE.SphereGeometry(r, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 0.75, 0.5); dome.translate(bx, by + hgt, bz);
      gb.addGeometry(dome, [21, 334, by + hgt + 0.4, by - 0.9], true); }
    { const hf = addLight({ pos: [36.0, 12.6, 116.6], color: [0.55, 0.7, 1.0], intensity: 0, range: 7 });
      const hb = addLight({ pos: [38.4, 10.4, 116.0], color: [1.0, 0.6, 0.3], intensity: 0, range: 3.0 });   // passage spill on the bollard and rail
      const hw = addLight({ pos: [37.3, 14.8, 119.0], color: [1.0, 0.74, 0.48], intensity: 0, range: 12 });   // warm spill of the street lamps on the gate front
      const sf = (tod) => { const k = THREE.MathUtils.smoothstep(tod.night ?? 0, 0.2, 0.6); hf.setIntensity(1.2 * k); hw.setIntensity(14 * k); hb.setIntensity(0.8 * k); }; sf(ctx.tod); ctx.onTod(sf); }
  }
  // ways paved through the Porte du Roi passage: the gate builds its own floor (re-tag so the village does not lay setts
  // following the interpolated LiDAR ground, which bulges inside the building footprint)
  if (gateRing) for (const w of site.osm.ways) {
    if (!w.t.highway || !w.pts.length) continue;
    const inside = w.pts.filter((p) => pointInPoly(p[0], p[1], gateRing)).length;
    if (inside >= Math.max(1, w.pts.length - 1) && (w.t.tunnel || w.t.covered || w.t.bridge)) { w.t.highway_orig = w.t.highway; w.t.highway = 'gate_passage'; owned.add(w.id); }
  }
  // shim: the terrain mesh (built from the LiDAR ground interpolated under the removed gate building) bulges up to 2 m
  // inside the Porte du Roi passage; sink its vertices there just below the gate floor
  // ditch south of the drawbridge in front of the gate's south pier: the interpolated LiDAR ground rises there as a pale
  // wedge behind the bridge rail (F04 bottom right); keep it below the deck
  const ditchAt = (x, z) => { const dx = x - 41.2, dz = z - 116.3; const u = dx * 0.262 + dz * 0.965, v = dx * 0.965 - dz * 0.262;
    // north of the bridge too: thin terrain spikes stood up against the Poulard flank (pale jagged panels at the start of F04)
    return ((u > 1.75 && u < 5.0) || (u < -1.75 && u > -4.8)) && v > (u < 0 ? -5.4 : u > 2.2 ? -5.6 : -4.6) && v < -0.05 ? 7.4 : null; };
  { const tg = ctx.scene.getObjectByName('terrain'); let sunk = 0;
    if (tg) { tg.updateMatrixWorld(true); const v3 = new THREE.Vector3(), inv = new THREE.Matrix4();
      tg.traverse((m) => { if (!m.isMesh || !m.geometry?.attributes?.position) return; const P = m.geometry.attributes.position; inv.copy(m.matrixWorld).invert(); let ch = false;
        for (let i = 0; i < P.count; i++) { v3.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); let f = passageFloorAt(v3.x, v3.z); if (f == null) f = ditchAt(v3.x, v3.z); if (f != null && v3.y > f - 0.06) { v3.y = f - 0.06; v3.applyMatrix4(inv); P.setXYZ(i, v3.x, v3.y, v3.z); ch = true; sunk++; } }
        if (ch) { P.needsUpdate = true; m.geometry.computeBoundingSphere(); } }); }
    log('terrain vertices sunk under the gate floor', sunk); }
  // stair of the Chemin des Remparts from the Boulevard up along the wall (w019); the OSM way is re-tagged so the
  // village street builder does not lay a second flight in the middle of the lane
  { const w = site.osm.ways.find((x) => x.id === 41361419); if (w) { buildStair(gb, ctx, w.pts, { width: 1.15, rail: 'left', seed: 41 }); w.t.highway = 'steps_ramparts'; owned.add(w.id); } }
  { // deep passage of the Porte du Roi: ambient occlusion box for the stone shader
    const u = mat.userData.uniforms; u.uPC.value.set(45.01, 11.7, 115.27); u.uPU.value.set(0.262, 0.965); u.uPH.value.set(1.9, 4.0, 4.05); }

  // ------------------------------------------------------------------ other walls
  const groundAt = (x, z) => site.groundAt(x, z);
  let nMinor = 0, lenMinor = 0;
  for (const w of site.osm.walls) {
    const b = w.t.barrier;
    if (!(b === 'wall' || b === 'retaining_wall')) continue;
    if (inAbbey(w) || SKIP_WALLS.has(w.id)) continue;
    const L = polyLen(w.pts); if (L < 0.8) continue;
    const kind = b === 'retaining_wall' ? 'retaining' : 'wall';
    const height = w.t.height ? parseFloat(w.t.height) : null;
    const len = buildMinorWall(gb, site, w.pts, { kind, height, seed: rng.next() * 1000, groundAt, walkAt, near, rng: rng.fork('m' + w.id), keep: (p) => !clipped(p[0], p[1]),
      thick: kind === 'retaining' ? 0.75 : (height && height <= 1.2 ? 0.45 : 0.55), stone: kind === 'retaining' && L > 25 ? K.RUBBLE : K.RUBBLE });
    if (len) { owned.add(w.id); nMinor++; lenMinor += len; }
  }
  log('minor walls', nMinor, 'length', lenMinor.toFixed(0));
  const rails = new GB();
  for (const w of site.osm.walls) {
    if (w.t.barrier !== 'handrail' || inAbbey(w)) continue;
    buildHandrail(rails, w.pts, { baseAt: (x, z) => { const wk = walkAt(x, z); const g = site.groundAt(x, z); return wk != null && wk > g - 0.5 ? wk : g; } });
    owned.add(w.id);
  }

  // ------------------------------------------------------------------ meshes
  const mesh = new THREE.Mesh(gb.toGeometry(), mat);
  mesh.name = 'ramparts';
  ctx.add(mesh, { shadows: true, receive: true });
  if (rails.count) { const m2 = new THREE.Mesh(rails.toGeometry(), mat); m2.name = 'ramparts-rails'; ctx.add(m2); }
  ctx.stats.ramparts_tris = gb.count + rails.count;
  log('stones', blockStats().blocks);
  log('triangles', gb.count + rails.count, 'build', ((performance.now() - t0) / 1000).toFixed(1) + 's');

  // test-only sun (the placeholder sky has no direct light); never added in shot renders
  if (ctx.params?.test === 'ramparts') addTestSun(ctx);
}

// Tour Gabriel: central turret (former lighthouse / windmill base) with conical slate roof, small domed
// stair turret, chimney; artillery embrasures are drawn as loopholes by the wall builder.
function gabrielTop(gb, ctx, t, rng) {
  const plat = t.yTop - 1.85;
  const cx = -113.5, cz = 52.2, r = 3.15;
  const yEave = 23.4;
  cylinder(gb, cx, cz, r, plat - 0.2, yEave, 40, [K.ASHLAR, t.seed + 3, yEave, plat]);
  // eave cornice
  cylinder(gb, cx, cz, r + 0.12, yEave - 0.25, yEave, 40, [K.MONO, t.seed + 4, yEave, plat]);
  cone(gb, circle(cx, cz, r + 0.35, 40), [cx, cz], yEave, 3.9, t.seed + 5, true);
  // door + window (dark openings)
  const door = [cx - r - 0.01, 0, cz];
  gb.box([door[0], plat + 1.05, cz], 0, 1, 0.5, 1.05, 0.03, [K.WOOD, t.seed, 0, 0]);
  gb.box([cx + 0.4, plat + 3.6, cz - r - 0.01], 1, 0, 0.35, 0.5, 0.03, [K.VOID, 0, 0, 0]);
  // small domed stair turret (north-east of the turret)
  const sx = cx + 2.6, sz = cz - 2.6, sr = 1.15;
  cylinder(gb, sx, sz, sr, plat - 0.2, yEave - 1.6, 20, [K.ASHLAR, t.seed + 6, yEave, plat]);
  const dome = new THREE.SphereGeometry(sr + 0.08, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.translate(sx, yEave - 1.6, sz);
  gb.addGeometry(dome, [K.MONO, t.seed + 7, yEave, plat], true);
  // chimney
  gb.box([cx - 1.6, yEave + 0.6, cz + 2.2], 1, 0, 0.35, 2.2, 0.35, [K.ASHLAR, t.seed + 8, yEave + 2.8, plat]);
  void rng;
}

function addTestSun(ctx) {
  // the sky module exposes its sun as ctx.sky.sunLight (nobody adds it in isolated tests)
  const sun = ctx.sky?.sunLight;
  if (sun && !sun.parent) {
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
    const f = ctx.focus[0] || new THREE.Vector3();
    sun.target.position.set(f.x * 0.5, 15, f.z * 0.5); ctx.scene.add(sun.target);
    const c = sun.shadow.camera; c.left = -260; c.right = 260; c.top = 260; c.bottom = -260; c.near = 4000; c.far = 6000; c.updateProjectionMatrix();
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05;
    ctx.scene.add(sun);
    ctx.onTod(() => { sun.position.add(sun.target.position); sun.intensity *= Number(ctx.params?.sunGain ?? 0.35); });
  }
  if (ctx.stats.build_terrain_s == null) { // terrain module missing: plain DTM ground around the island for tests
    const g = new THREE.PlaneGeometry(700, 700, 700, 700); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, ctx.site.groundAt(x, z)); }
    g.computeVertexNormals();
    ctx.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8c8274, roughness: 0.95 })));
  }
}

export const testDeps = ['terrain'];
export const testViews = [
  { pos: [30, 10.2, 117.5], target: [45, 14, 115], fov: 66, tod: { sunEl: 35, sunAz: 200, night: 0 } },          // 0 Porte du Roi (S09)
  { pos: [89.0, 32.9, -64.3], target: [150, 8, -40], fov: 50, tod: { sunEl: 35, sunAz: 200, night: 0 } },              // 1 wall walk (S10)
  { pos: [150, 7, 250], target: [75, 15, 108], fov: 38, tod: { sunEl: 30, sunAz: 210, night: 0 } },               // 2 south front
  { pos: [438.4, 95, 438.4], target: [0, 45, 0], fov: 34, tod: { sunEl: 25, sunAz: 240, night: 0 } },            // 3 aerial SE (R05)
  { pos: [-190, 14, 120], target: [-114, 18, 52], fov: 40, tod: { sunEl: 30, sunAz: 220, night: 0 } },          // 4 Tour Gabriel
  { pos: [240, 14, -10], target: [130, 16, 0], fov: 45, tod: { sunEl: 30, sunAz: 150, night: 0 } },             // 5 east front
  { pos: [92, 15.2, 104.5], target: [60, 15, 117], fov: 60, tod: { sunEl: 35, sunAz: 200, night: 0 } },         // 6 south wall walk at 1.7 m
  { pos: [86, 7.5, 138], target: [72, 13, 114], fov: 50, tod: { sunEl: 30, sunAz: 210, night: 0 } },              // 8 south wall close from outside
  { pos: [0, 3, 1300], target: [0, 60, 0], fov: 15, tod: { sunEl: 35, sunAz: 200, night: 0 } },                // 7 R12 framing
];
