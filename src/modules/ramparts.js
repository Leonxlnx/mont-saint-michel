// RAMPARTS: city walls (chemin de ronde, crenellations, machicolations), towers, gates (Porte du Roi + Logis du Roi,
// Porte du Boulevard, Porte de l'Avancee), terrace / garden / retaining walls and handrails of the island.
// Everything is fitted to the LiDAR surface (ctx.site) and OpenStreetMap lines; masonry is drawn by one procedural
// stone material (src/ramparts/stone.js).
import * as THREE from 'three';
import { GB, centroid, pointInPoly, polyLen } from '../ramparts/geo.js';
import { stoneMaterial, K } from '../ramparts/stone.js';
import { analyseCityWall, buildCityWall, buildMinorWall, buildHandrail } from '../ramparts/walls.js';
import { buildTower, cleanRing, circle, offsetRing, ringHeights, cone, cylinder } from '../ramparts/towers.js';
import { buildGate } from '../ramparts/gate.js';
import { blockStats } from '../ramparts/blocks.js';

const ABBEY_BOX = { x0: -75, x1: 55, z0: -55, z1: 40 };

function byId(site, layer, id) { return (site.osm[layer] || []).find((f) => f.id === id); }

export async function build(ctx) {
  const t0 = performance.now();
  const site = ctx.site;
  const rng = ctx.rng('ramparts');
  const mat = stoneMaterial(ctx);
  const gb = new GB();
  const NEAR_R = Number(ctx.params?.stoneR ?? 24);
  const near = (p, m = 0) => ctx.distToFocus(p[0], p[1], p[2]) < NEAR_R + m;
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
    { name: 'Tour du Roi', ring: ring('areas', 949291463), mach: true },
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
  const clipRings = [...towerRings, ...(gateRing ? [offsetRing(gateRing, 0.3)] : [])];
  const clipped = (x, z) => clipRings.some((r) => pointInPoly(x, z, r));

  // ------------------------------------------------------------------ city walls
  const walkCells = new Map(); // 1 m cells -> walk height (for parapets / handrails on the walls, and other modules)
  const cell = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  let nCity = 0, lenCity = 0;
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
    owned.add(w.id); nCity++; lenCity += W.len;
  }
  const walkAt = (x, z) => walkCells.get(cell(x, z)) ?? null;
  ctx.registry.ramparts = { walkAt, owned };
  log('city walls', nCity, 'length', lenCity.toFixed(0));

  // ------------------------------------------------------------------ towers geometry
  for (const t of T) {
    if (!t.ring || t.yTop == null) continue;
    const r = rng.fork(t.name);
    buildTower(gb, ctx, { ring: t.ring, yTop: t.yTop, yFoot: t.yFoot, mach: t.mach, noMerlons: t.noMerlons, roof: t.roof, seed: t.seed, openNear: null,
      openFn: null, merlonW: t.merlonW, crenelW: t.crenelW, step: t.step, cityLines, near }, r);
    if (t.gabriel) gabrielTop(gb, ctx, t, r);
  }

  // ------------------------------------------------------------------ gate
  if (gateRing) buildGate(gb, ctx, { ring: gateRing, rng: rng.fork('gate'), glass: null, near });

  // ------------------------------------------------------------------ other walls
  const groundAt = (x, z) => site.groundAt(x, z);
  let nMinor = 0, lenMinor = 0;
  for (const w of site.osm.walls) {
    const b = w.t.barrier;
    if (!(b === 'wall' || b === 'retaining_wall')) continue;
    if (inAbbey(w)) continue;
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
