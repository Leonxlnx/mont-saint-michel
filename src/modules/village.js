// Village: houses from OSM footprints with LiDAR heights, Église Saint-Pierre, chapels, cemetery, Grande Rue, lanes,
// steps, lanterns, lit windows and shops. Helpers in src/village/.
import * as THREE from 'three';
import { Buckets } from '../village/mesh.js';
import { bakeVillageTextures } from '../village/textures.js';
import { makeMaterials, VIL } from '../village/materials.js';
import { buildHouses, obstaclePolys, collectFootprints } from '../village/houses.js';
import { collectWays, grandeRueLine, buildStreets, settTemplate } from '../village/streets.js';
import { chimneys, dormers, belltower, aubertRock, cemetery, lanterns } from '../village/extras.js';
import { pointInPoly, distPolyEdge } from '../village/geom.js';
import { kelvinRGB } from '../village/util.js';
import { addLight } from '../core/atmosphere.js';
import { buildClutter } from '../village/clutter.js';

const MAX_POINT_LIGHTS = 64;

export async function build(ctx) {
  const t0 = performance.now();
  const site = ctx.site;
  const T = bakeVillageTextures(ctx.renderer, ctx.quality);
  const M = makeMaterials(T);
  if (ctx.params?.vdebug) {
    const { readTexture } = await import('../core/texbake.js');
    for (const k of Object.keys(T)) for (const kk of ['albedo', 'normal']) {
      const r = readTexture(ctx.renderer, T[k][kk]); const d = r.data; const m = [0, 0, 0, 0]; const N = d.length / 4;
      for (let i = 0; i < d.length; i += 4 * 97) for (let c = 0; c < 4; c++) m[c] += d[i + c];
      console.log('[village] tex', k, kk, m.map((v) => (v / (N / 97)).toFixed(1)).join(','));
    }
  }
  // environment
  const ways = collectWays(site);
  const grandeRue = grandeRueLine(ways.grande);
  const lanes = [...ways.lanes, ...ways.steps].map((w) => w.pts);
  const feet = collectFootprints(site);
  const aub = feet.find((f) => f.name === 'Chapelle Saint-Aubert');
  const AUB_TOP = 10.4;
  const tH = ctx.registry.terrain?.heightAt;
  const ground = (x, z) => {
    if (aub && Math.abs(x - aub.c[0]) < 10 && Math.abs(z - aub.c[1]) < 10 && (pointInPoly(x, z, aub.P) || distPolyEdge(x, z, aub.P) < 1.2)) return AUB_TOP;
    return tH ? tH(x, z) : site.groundAt(x, z);
  };
  const shopLines = [grandeRue, ...ways.lanes.filter((w) => /Porte du Roy/.test(w.t.name || '')).map((w) => w.pts)];
  const env = { ways, grandeRue, shopLines, lanes, ground, surface: (x, z) => site.surfaceAt(x, z) };
  const obst = obstaclePolys(site);
  const B = new Buckets();
  // houses
  const { houses, facade } = buildHouses(ctx, B, env);
  for (const H of houses) { chimneys(ctx, B, H); dormers(ctx, B, H); }
  const church = feet.find((f) => /Saint-Pierre/.test(f.name));
  if (church) belltower(ctx, B, env, church);
  if (aub) aubertRock(ctx, B, aub, AUB_TOP);
  cemetery(ctx, B, env);
  // streets
  const { setts } = buildStreets(ctx, B, obst, env);
  buildClutter(ctx, B, facade);
  // lanterns
  const lamps = lanterns(ctx, B, facade.lanterns);
  // meshes
  const group = new THREE.Group(); group.name = 'village';
  const noShadow = new Set(['glassH', 'interiorGlass', 'interiorShop', 'blocks', 'glass', 'glassT', 'decal', 'interior', 'plant', 'setts']);
  let tris = 0;
  const hide = new Set(String(ctx.params?.vhide || '').split(','));
  for (const [name, bucket] of B.map) {
    if (hide.has(name)) continue;
    const g = bucket.geometry(); if (!g) continue;
    const mat = M[name === 'shingle' ? 'slate' : name];
    if (!mat) { console.warn('[village] no material for', name); continue; }
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'village-' + name;
    mesh.castShadow = !noShadow.has(name); mesh.receiveShadow = true;
    group.add(mesh); tris += bucket.tris;
  }
  if (setts.length) {
    const tg = settTemplate();
    const im = new THREE.InstancedMesh(tg, M.settInst, setts.length);
    setts.forEach((s, i) => { im.setMatrixAt(i, s.m); im.setColorAt(i, s.c); });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = false; im.receiveShadow = true; im.name = 'village-setts-inst';
    im.computeBoundingSphere();
    group.add(im); tris += (tg.index.count / 3) * setts.length;
  }
  tris += facade.goods.finish(group); // shopgoods.js
  ctx.scene.add(group);
  // point lights: brightest practicals near the camera
  const rnd = ctx.rng('village-lights');
  const cands = [];
  for (const l of lamps) cands.push({ p: l.p, c: l.c, w: 1.0, kind: 'lamp' });
  for (const l of facade.lit) if (l.kind === 'shop') cands.push({ p: l.p, c: l.c, w: 0.8 * (l.k ?? 1), kind: 'shop', dir: l.dir, k: l.k ?? 1 });
  for (const c of cands) c.d = ctx.distToFocus(c.p[0], c.p[1], c.p[2]) / c.w;
  cands.sort((a, b) => a.d - b.d);
  const lights = [];
  for (const c of cands.slice(0, MAX_POINT_LIGHTS)) {
    if (c.d > 70) break;
    const col = c.kind === 'lamp' ? kelvinRGB(2600) : kelvinRGB(rnd.range(2500, 2950));
    const base = (c.kind === 'lamp' ? 320 : 400) * (c.k ?? 1); // candela (physical), scaled by the sky exposure below
    const pos = [c.p[0], c.p[1] - (c.kind === 'lamp' ? 0.05 : 0), c.p[2]];
    const h = c.kind === 'shop' ? addLight({ pos, color: [col.r, col.g, col.b], intensity: 0, range: 8, dir: c.dir, angle: 75, penumbra: 0.7 })  // spill out of the shop window onto the setts
      : addLight({ pos, color: [col.r, col.g, col.b], intensity: 0, range: 10 });
    lights.push({ h, base, pos, kind: c.kind });
  }
  // Practicals are authored in physical units (cd, cd/m2). The sky module maps 1e5 lux of raw daylight to display
  // units with registry.sun.exposure (a photographer's exposure); practicals follow the same exposure (capped at night
  // so lit surfaces never blow out). state.gain (lights) and state.windowGain (emissive) are the lead's trims.
  const state = { gain: 1.0, windowGain: 1.0, maxScale: 0.02, scale: 0, shopDay: 40, shopNight: 0.6 };
  const apply = (tod) => {
    const night = tod.night ?? 0;
    const on = THREE.MathUtils.smoothstep(night, 0.28, 0.6);
    const expo = ctx.registry.sun?.exposure;
    const k = expo ? Math.min(expo * 1e-5, state.maxScale) : 0.004 + 0.02 * night;
    state.scale = k; state.expo = expo;
    VIL.uLit.value = on * k * state.windowGain;
    VIL.uShopLit.value = k * state.windowGain * (on * state.shopNight + (1 - on) * state.shopDay); // shops are lit in daytime too
    VIL.uWet.value = THREE.MathUtils.smoothstep(night, 0.25, 0.55) * 0.85;
    for (const L of lights) L.h.setIntensity(L.base * on * k * state.gain);
    console.log('[village] practicals scale', k.toExponential(2), 'expo', expo, 'on', on.toFixed(2));
  };
  ctx.onTod(apply); apply(ctx.tod);
  ctx.registry.village = { houses: houses.length, lanterns: lamps.length, lights, state, grandeRue };
  ctx.stats.village_tris_M = +(tris / 1e6).toFixed(2);
  console.log('[village] buckets', [...B.map].map(([k, b]) => k + ':' + (b.tris / 1e3).toFixed(0) + 'k').join(' '));
  ctx.stats.village_houses = houses.length;
  ctx.stats.village_lanterns = lamps.length;
  ctx.stats.village_setts = setts.length;
  ctx.stats.village_lights = lights.length;
  console.log('[village] litwins', facade.lit.filter((l) => l.kind === 'win').length, 'shops', facade.lit.filter((l) => l.kind === 'shop').length); console.log(`[village] ${houses.length} units, ${lamps.length} lanterns, ${setts.length} setts, ${lights.length} point lights, ${(tris / 1e6).toFixed(2)} Mtris, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return group;
}

export const testDeps = ['terrain'];
export const testViews = [
  // 0: aerial from the south-east (R05-like, closer)
  { pos: [235, 85, 215], target: [95, 22, 40], fov: 34, tod: { sunEl: 25, sunAz: 140, night: 0 } },
  // 1: Grande Rue looking up (R07-like)
  { pos: [92.6, 9.6, 91.0], target: [104, 14.5, 66], fov: 62, tod: { sunEl: 35, sunAz: 200, night: 0 } },
  // 2: roofs from the east rampart side at dusk (R11-like)
  { pos: [150, 22, 70], target: [75, 38, 20], fov: 30, tod: { sunEl: -6, sunAz: 305, night: 0.85 } },
  // 3: above the Grande Rue lower part, looking north-west over the roofs
  { pos: [130, 45, 120], target: [80, 20, 60], fov: 45, tod: { sunEl: 30, sunAz: 160, night: 0 } },
];
