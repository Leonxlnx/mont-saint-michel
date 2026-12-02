// Vegetation: the wood on the north and west slopes (holm oak, sycamore, oak, ash, a few pines), garden trees
// (lime, horse chestnut, small fruit / ornamental trees), shrubs on heath and slopes, ivy on trunks.
// Trees come from the LiDAR canopy height model (tree tops, crown radii); geometry is procedural (src/vegetation/).
import * as THREE from 'three';
import { makeStreetSurface } from '../village/corridors.js';
import { getFields, ensureSun } from '../rock/fields.js';
import { detectTrees } from '../vegetation/place.js';
import { SPECIES, makeSkeleton, buildTemplate } from '../vegetation/treegen.js';
import { makeLeafAtlas, makeBarkTexture } from '../vegetation/leaftex.js';
import { vegUniforms, makeLeafMaterial, makeBarkMaterial } from '../vegetation/vegmat.js';
import { buildGround, buildRockCover } from '../vegetation/ground.js';
import { farLeaf, trackNight } from '../mount/farlook.js'; // wide-shot (>240 m) crown look, src/mount

const VARIANTS = { holm: 3, oak: 2, ash: 2, syc: 3, pine: 2, lime: 2, chestnut: 1, small: 3, shrub: 4 };
// leaf tint per species (multiplies the atlas colour): late summer, holm oak darkest, ash lightest
const TINT = { holm: [0.9, 0.95, 0.95], oak: [1.0, 1.0, 0.95], ash: [1.06, 1.05, 0.9], syc: [0.97, 1.0, 0.95], pine: [0.92, 0.96, 1.0], lime: [1.04, 1.04, 0.9], chestnut: [1.0, 1.0, 0.92], small: [1.0, 1.0, 0.95], shrub: [1.0, 0.98, 0.92] };

export async function build(ctx) {
  const t0 = performance.now();
  ensureSun(ctx);
  const F = getFields(ctx);
  const { trees, shrubs } = detectTrees(ctx, F);
  const atlas = makeLeafAtlas(ctx.renderer), bark = makeBarkTexture(ctx.renderer);
  const U = vegUniforms(ctx);
  const leafMat = makeLeafMaterial(ctx, atlas, U);
  trackNight(ctx); farLeaf(leafMat);
  const barkMat = makeBarkMaterial(ctx, bark);
  const rng = ctx.rng('veg-instances');
  const skels = {}, tpls = {}, lists = {};
  const template = (sp, v, lod) => {
    const key = `${sp}:${v}:${lod}`;
    if (!tpls[key]) {
      const sk = skels[`${sp}:${v}`] ||= makeSkeleton(ctx.rng(`tree-${sp}-${v}`), SPECIES[sp]);
      tpls[key] = buildTemplate(ctx.rng(`tree-${sp}-${v}-${lod}`), SPECIES[sp], sk, lod, { ivy: (sp === 'oak' || sp === 'syc' || sp === 'ash') && v === 0 });
    }
    return { key, tpl: tpls[key] };
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const add = (sp, x, z, Htot, R, lodHint) => {
    const g = F.rock ? Math.max(ctx.site.groundAt(x, z), F.sample(F.rock.R, x, z) - 0.5) : ctx.site.groundAt(x, z);
    const y0 = g - 0.25;
    const d = ctx.distToFocus(x, y0 + Htot * 0.5, z);
    const lod = lodHint ?? (d < 42 ? 0 : d < 220 ? 1 : 2);
    const v = Math.floor(rng.next() * VARIANTS[sp]);
    const { key, tpl } = template(sp, v, lod);
    const sy = Htot / tpl.H;
    let sx = R / tpl.Rh;
    sx = Math.min(Math.max(sx, sy * 0.75), sy * 1.6);
    s.set(sx * rng.range(0.92, 1.08), sy, sx * rng.range(0.92, 1.08));
    // lean out of the slope toward the light
    const gx = ctx.site.groundAt(x + 2, z) - ctx.site.groundAt(x - 2, z), gz = ctx.site.groundAt(x, z + 2) - ctx.site.groundAt(x, z - 2);
    e.set(THREE.MathUtils.clamp(gz * 0.02, -0.08, 0.08) + rng.range(-0.03, 0.03), rng.range(0, Math.PI * 2), THREE.MathUtils.clamp(-gx * 0.02, -0.08, 0.08) + rng.range(-0.03, 0.03), 'YXZ');
    q.setFromEuler(e);
    p.set(x, y0, z);
    m4.compose(p, q, s);
    const T = TINT[sp];
    const b = rng.range(0.92, 1.28);
    const c = new THREE.Color(T[0] * b * rng.range(0.8, 0.92), T[1] * b * 1.05, T[2] * b * rng.range(0.85, 1.05));
    if (rng.chance(0.06)) c.multiply(new THREE.Color(1.12, 1.05, 0.75)); // early yellowing
    const bk = SPECIES[sp].bark;
    const cb = new THREE.Color(bk[0], bk[1], bk[2]).multiplyScalar(rng.range(0.85, 1.1));
    (lists[key] ||= []).push(m4.clone(), c, cb);
  };
  // lead: keep trees off the abbey's built footprint (roofs, terraces, courts)
  const streetY = makeStreetSurface(ctx.site);
  const blds = ctx.site.osm.buildings.concat(ctx.site.osm.parts).filter((b) => b.closed && b.pts && b.pts.length > 2).map((b) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { pts: b.pts, x0, x1, z0, z1 };
  });
  const inPoly = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  const onBuilding = (x, z) => blds.some((b) => x > b.x0 - 1.5 && x < b.x1 + 1.5 && z > b.z0 - 1.5 && z < b.z1 + 1.5 && (inPoly(b.pts, x, z) || inPoly(b.pts, x + 1.2, z) || inPoly(b.pts, x - 1.2, z) || inPoly(b.pts, x, z + 1.2) || inPoly(b.pts, x, z - 1.2)));
  const nearStreet = (x, z) => { for (const [dx, dz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (streetY(x + dx, z + dz) !== null) return true; return false; };
  const onAbbey = (x, z) => !!ctx.registry.abbey?.isInside?.(x, z, 2) || nearStreet(x, z) || onBuilding(x, z);
  for (const t of trees) {
    if (onAbbey(t.x, t.z)) continue;
    const k = F.idx(t.x, t.z);
    const gref = k >= 0 ? Math.min(F.Gs[k], F.G[k]) : ctx.site.groundAt(t.x, t.z);
    const top = gref + t.h;
    const Htot = Math.max(3, top - ctx.site.groundAt(t.x, t.z) + 0.25);
    add(t.sp, t.x, t.z, Htot, t.r);
  }
  for (const sh of shrubs) if (!onAbbey(sh.x, sh.z)) add('shrub', sh.x, sh.z, sh.h + 0.25, sh.r);
  // wide shots (camera > 250 m, mount builder): fill the mapped woods / scrub on the slopes with far-LOD crowns where the
  // DSM crown detector left gaps, so the slopes read as continuous lush canopy (as from the flats) instead of bare rock
  const FF = ctx.focus[0];
  if (FF && Math.hypot(FF.x, FF.z) > 250) {
    const frng = ctx.rng('veg-far-fill');
    const have = trees.concat(shrubs);
    const near = (x, z, r) => have.some((t) => Math.abs(t.x - x) < r && Math.abs(t.z - z) < r && Math.hypot(t.x - x, t.z - z) < r);
    let nFill = 0; const rej = [0, 0, 0, 0, 0];
    for (let z = -140; z < 150 && nFill < 420; z += 6) for (let x = -170; x < 170 && nFill < 420; x += 6) {
      const jx = x + frng.range(-2.5, 2.5), jz = z + frng.range(-2.5, 2.5);
      const k = F.idx(jx, jz); if (k < 0 || !F.isl[k] || F.B[k]) { rej[0]++; continue; }
      const g = ctx.site.groundAt(jx, jz); if (g < 10 || g > 62) { rej[1]++; continue; }
      // mapped woods / scrub, or the wooded west and north-west flanks (Bois de l'Abbaye) below the abbey
      const westWood = jx < -25 && (F.rock?.slope?.[k] ?? 0) < 52 && !F.grass[k] && frng.chance(0.75);
      if (!(F.wood[k] || F.heath[k] || westWood)) { rej[2]++; continue; }
      if (near(jx, jz, 5.5)) { rej[3]++; continue; } if (onAbbey(jx, jz)) { rej[4]++; continue; }
      const big = F.wood[k] ? 1 : 0.6;
      add(frng.chance(0.55) ? 'holm' : frng.chance(0.5) ? 'oak' : 'syc', jx, jz, frng.range(5, 10) * big, frng.range(2.8, 4.2) * big, 2);
      have.push({ x: jx, z: jz }); nFill++;
    }
    console.log('[veg] far fill crowns', nFill, 'rejects', rej.join(','));
  }
  const group = new THREE.Group(); group.name = 'vegetation';
  let tris = 0, inst = 0;
  for (const [key, L] of Object.entries(lists)) {
    const tpl = tpls[key]; const n = L.length / 3;
    const wood = new THREE.InstancedMesh(tpl.wood, barkMat, n);
    const leaves = new THREE.InstancedMesh(tpl.leaves, leafMat, n);
    for (let i = 0; i < n; i++) {
      wood.setMatrixAt(i, L[i * 3]); leaves.setMatrixAt(i, L[i * 3]);
      leaves.setColorAt(i, L[i * 3 + 1]); wood.setColorAt(i, L[i * 3 + 2]);
    }
    for (const im of [wood, leaves]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); group.add(im); }
    wood.name = 'veg-wood-' + key; leaves.name = 'veg-leaves-' + key;
    tris += n * ((tpl.wood.index?.count || 0) + (tpl.leaves.index?.count || 0)) / 3; inst += n;
  }
  ctx.add(group, { shadows: true, receive: true });
  // ground cover near the camera: grass, ferns, wildflowers, ivy on rock
  const gr = buildGround(ctx, F, atlas, U);
  if (gr) { ctx.add(gr.group, { shadows: false, receive: true }); tris += gr.tris; }
  const rc = buildRockCover(ctx, F, atlas, U);
  if (rc) { ctx.add(rc.group, { shadows: true, receive: true }); tris += rc.tris; }
  ctx.stats.veg_trees = trees.length; ctx.stats.veg_shrubs = shrubs.length; ctx.stats.veg_trisM = +(tris / 1e6).toFixed(2);
  ctx.registry.vegetation = { trees, shrubs };
  if (ctx.params?.vegdump) console.log('[vegdump] ' + JSON.stringify(trees.map((t) => [Math.round(t.x), Math.round(t.z), +t.h.toFixed(1), +t.r.toFixed(1), t.sp])));
  console.log(`[veg] ${inst} instances, ${(tris / 1e6).toFixed(2)} M tris, ${Object.keys(tpls).length} templates, built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return group;
}

const DAY = { sunEl: 35, sunAz: 200, night: 0 };
export const testViews = [
  { pos: [20, 14, -235], target: [0, 32, -70], fov: 42, tod: DAY },             // 0 north wood from the flats
  { pos: [-260, 160, -260], target: [-20, 30, -50], fov: 40, tod: DAY },        // 1 aerial from the north-west
  { pos: [-48, 8.5, -104], target: [-38, 16, -84], fov: 60, tod: DAY },         // 2 close: wood edge at the north foot
  { pos: [2, 37.5, 66], target: [14, 33, 88], fov: 55, tod: DAY },              // 3 garden lime trees in the village
  { pos: [0, 10, -1100], target: [0, 45, 0], fov: 16, tod: DAY },              // 4 1 km from the north
];
export const testDeps = ['terrain', 'rock'];
