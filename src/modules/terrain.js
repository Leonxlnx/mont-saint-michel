// TERRAIN + BAY: island ground (LiDAR DTM), present-day tidal flats (LiDAR DSM: channels, bars, groyne bank,
// esplanade), salt marsh, the Couesnon groyne, the passerelle, the far coasts from the 25 m bay DTM with fields,
// hedgerows, woods and villages (+ their lights at night). Quadtree LOD around ctx.focus.
// Shared: ctx.registry.terrain = { heightAt(x,z), hf, groundUniforms } ; ctx.registry.water = { river, sea }.
import * as THREE from 'three';
import { buildHeights, heightTextures, smoothIsland } from '../terrain/height.js';
import { buildTerrainMesh } from '../terrain/mesh.js';
import { bakeTerrainTextures, makeTerrainMaterial, groundUniforms } from '../terrain/material.js';
import { buildGroyne } from '../terrain/groyne.js';
import { buildBridge } from '../terrain/bridge.js';
import { buildFarLights } from '../terrain/farlights.js';
import { buildMarshGrass } from '../terrain/grass.js';
import { buildPebbles } from '../terrain/pebbles.js';
import { getMirror } from '../water/mirror.js';
import { waterLevels } from '../water/levels.js';
import { Noise } from '../core/noise.js';

function bayTexture(site) {
  const B = site.bay, n = B.w * B.h; const data = new Uint16Array(n * 2);
  for (let i = 0; i < n; i++) { const v = THREE.DataUtils.toHalfFloat(B.data[i]); data[i * 2] = v; data[i * 2 + 1] = v; }
  const t = new THREE.DataTexture(data, B.w, B.h, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
}

// island classification at 1 m: R grass (0.5 = woodland floor), G bare rock, B path / gravel / sand, A island weight
function classTexture(site, hf) {
  const I = hf.I; const px = 1.0; const W = Math.floor((I.x1 - I.x0) / px), H = Math.floor((I.z1 - I.z0) / px);
  const d = new Uint8Array(W * H * 4);
  const fill = (poly, ch, val) => {
    const n = poly.length; let zmin = Infinity, zmax = -Infinity;
    for (const p of poly) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
    const r0 = Math.max(0, Math.floor((zmin - I.z0) / px)), r1 = Math.min(H - 1, Math.ceil((zmax - I.z0) / px));
    for (let r = r0; r <= r1; r++) {
      const z = I.z0 + (r + 0.5) * px; const xs = [];
      for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z)) xs.push(xi + (z - zi) / (zj - zi) * (xj - xi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - I.x0) / px - 0.5)), c1 = Math.min(W - 1, Math.floor((xs[k + 1] - I.x0) / px - 0.5));
        for (let c = c0; c <= c1; c++) d[(r * W + c) * 4 + ch] = Math.max(d[(r * W + c) * 4 + ch], val);
      }
    }
  };
  const line = (pts, w, ch, val) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const L = Math.hypot(bx - ax, bz - az); const n = Math.ceil(L / 0.5);
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        for (let dz = -w; dz <= w; dz += 0.5) for (let dx = -w; dx <= w; dx += 0.5) {
          if (dx * dx + dz * dz > w * w) continue;
          const c = Math.floor((x + dx - I.x0) / px), r = Math.floor((z + dz - I.z0) / px);
          if (c >= 0 && r >= 0 && c < W && r < H) d[(r * W + c) * 4 + ch] = Math.max(d[(r * W + c) * 4 + ch], val);
        }
      }
    }
  };
  for (const a of site.osm.areas) {
    const t = a.t; if (!a.closed || !a.pts || a.pts.length < 3) continue;
    if (t.landuse === 'grass' || t.landuse === 'village_green' || t.leisure === 'garden' || t.leisure === 'park' || t.natural === 'grassland' || t.amenity === 'grave_yard') fill(a.pts, 0, 255);
    else if (t.natural === 'heath' || t.natural === 'scrub') fill(a.pts, 0, 200);
    else if (t.natural === 'wood' || t.landuse === 'forest') fill(a.pts, 0, 128);
    else if (t.natural === 'bare_rock' || t.natural === 'rock') fill(a.pts, 1, 255);
    else if (t.natural === 'beach') fill(a.pts, 2, 200);
  }
  for (const w of site.osm.ways) {
    const hw = w.t.highway; if (!hw || w.t.bridge) continue;
    if (!w.pts || w.pts.length < 2) continue;
    if (Math.abs(w.pts[0][0]) > 250 || Math.abs(w.pts[0][1]) > 250) continue;
    line(w.pts, hw === 'pedestrian' || hw === 'service' ? 2.0 : 1.0, 2, 255);
  }
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const x = I.x0 + (c + 0.5) * px, z = I.z0 + (r + 0.5) * px;
    d[(r * W + c) * 4 + 3] = Math.round(255 * hf.islandWeight(x, z));
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return { tex: t, rect: new THREE.Vector4(I.x0, I.z0, I.x0 + W * px, I.z0 + H * px) };
}

export async function build(ctx) {
  const t0 = performance.now();
  const site = ctx.site;
  const levels = waterLevels(ctx);
  ctx.registry.water = levels;
  const hf = buildHeights(ctx);
  // village street corridors (pure module by the village builder): sink the ground 15 cm under the paving
  try {
    const cm = await import('../village/corridors.js');
    if (cm.makeStreetSurface) hf.street = cm.makeStreetSurface(site);
  } catch (e) { console.warn('[terrain] street corridors unavailable:', e.message); }
  smoothIsland(hf, site);
  const tH = performance.now();
  if (ctx.params?.tdebug) console.log('[terrain] probe', JSON.stringify((ctx.params.tprobe ? JSON.parse(ctx.params.tprobe) : []).map(([x, z]) => [x, z, +hf.at(x, z).toFixed(2), +ctx.site.surfaceAt(x, z).toFixed(2), +hf.islandWeight(x, z).toFixed(2)])));
  const htex = heightTextures(hf);
  const bayTex = bayTexture(site);
  const cls = classTexture(site, hf);
  // salt-marsh pools (pannes): CPU mask shared by the shader (water film) and the grass (no tussocks in pools)
  const pn = new Noise(5150);
  const poolThr = ctx.params?.shot === 'F07' ? 0.02 : 0.15; // F07: more pans between the tussocks (target)
  hf.poolAt = (x, z) => { const m = pn.fbm2(x * 0.04, z * 0.04, 3) + 0.25 * pn.fbm2(x * 0.18 + 7, z * 0.18, 2); return Math.min(1, Math.max(0, (m - poolThr) / 0.06)); };
  const poolTex = (() => {
    const I = hf.I, W = Math.floor((I.x1 - I.x0)), H = Math.floor((I.z1 - I.z0)); const d = new Uint8Array(W * H);
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) d[r * W + c] = Math.round(255 * hf.poolAt(I.x0 + c + 0.5, I.z0 + r + 0.5));
    const t = new THREE.DataTexture(d, W, H, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  })();
  const gU = groundUniforms(hf, htex, bayTex, site);
  const mirror = getMirror(ctx);
  mirror.level = levels.sea;
  mirror.uniforms.uMirrorOn.value = 1;
  ctx.registry.terrain = { heightAt: (x, z) => hf.at(x, z), hf, groundUniforms: gU };

  // micro relief on the flats close to the camera (mega-ripples / runnels, a few cm)
  const nz = new Noise(4242);
  const micro = (x, z, y, cell) => {
    if (y > 5.2 || hf.islandWeight(x, z) > 0.3) return 0;
    const a = 0.6 + 0.5 * nz.simplex2(x * 0.004, z * 0.004);
    const u = x * Math.cos(a) + z * Math.sin(a);
    const w = nz.simplex2(x * 0.08, z * 0.08) * 2.5;
    const mr = Math.sin(u / 0.75 * 6.2832 + w + nz.simplex2(x * 0.5, z * 0.5) * 1.5) * 0.007 * (0.5 + 0.5 * nz.simplex2(x * 0.03 + 9, z * 0.03));
    const lump = nz.simplex2(x * 0.35, z * 0.35) * 0.02 + nz.simplex2(x * 1.3, z * 1.3) * 0.006;
    return (mr + lump) * Math.min(1, (0.6 - cell) / 0.3);
  };
  const tex = bakeTerrainTextures(ctx.renderer);
  const mat = makeTerrainMaterial(ctx, { ground: gU, cls: cls.tex, clsRect: cls.rect, poolTex, tex, mirror, levels });
  const T = buildTerrainMesh(ctx, hf, { micro, k: (ctx.quality === 'final' ? 0.011 : 0.013) * (ctx.focus.length > 3 ? 1.2 : 1) });
  const group = new THREE.Group(); group.name = 'terrain';
  for (const p of T.parts) {
    const m = new THREE.Mesh(p.geometry, mat);
    m.castShadow = p.near; m.receiveShadow = true;
    group.add(m);
  }
  ctx.scene.add(group);
  ctx.stats.terrain_tris = T.tris; ctx.stats.terrain_leaves = T.leaves; ctx.stats.terrain_meshes = T.parts.length;

  const gr = buildGroyne(ctx, hf, levels);
  if (gr) { ctx.add(gr.group, { shadows: true, receive: true }); ctx.stats.groyne_blocks = gr.count; ctx.stats.groyne_tris = gr.tris; }
  const pb = buildPebbles(ctx, hf, levels);
  if (pb) { ctx.add(pb.group, { shadows: false, receive: true }); ctx.stats.pebbles = pb.count; }
  const br = buildBridge(ctx, hf);
  if (br) { ctx.add(br.group, { shadows: true, receive: true }); ctx.stats.bridge_tris = br.tris; }
  const gs = buildMarshGrass(ctx, hf, levels);
  if (gs) { ctx.add(gs.group, { shadows: false, receive: true }); ctx.stats.marsh_grass = gs.count; ctx.stats.marsh_grass_tris = gs.tris; }
  const fl = buildFarLights(ctx, hf);
  if (fl) { ctx.scene.add(fl.group); ctx.stats.far_lights = fl.count; }
  ctx.stats.terrain_heights_s = +((tH - t0) / 1000).toFixed(2);
  return { group, hf };
}

export const testViews = [
  // 0: R01 hero (from the groyne, north to the mount)
  { pos: [-60, 5.55, 430], target: [-69.6, 81.2, -69.9], fov: 67, tod: { sunEl: -2.5, sunAz: 300, night: 0.6 } },
  // 1: daylight aerial from the south-east (bridge, esplanade, flats)
  { pos: [450, 150, 779], target: [0, 25, 0], fov: 40, tod: { sunEl: 35, sunAz: 200, night: 0 } },
  // 2: groyne close-up, low, daylight
  { pos: [-62, 5.0, 452], target: [-40, 3.5, 400], fov: 55, tod: { sunEl: 25, sunAz: 230, night: 0 } },
  // 3: far coast from the ramparts (fields, hedges, haze)
  { pos: [83, 31, -66], target: [600, 8, -900], fov: 50, tod: { sunEl: 30, sunAz: 200, night: 0 } },
  // 4: island ground from the west, daylight
  { pos: [-420, 40, 120], target: [-40, 25, 10], fov: 40, tod: { sunEl: 30, sunAz: 220, night: 0 } },
  // 5: herbus close-up at its eroded edge west of the Couesnon, sunset, looking at the mount
  { pos: [-430, 8.6, 560], target: [-60, 20, 0], fov: 50, tod: { sunEl: 3, sunAz: 292, night: 0 } },
  // 6: dusk/night over the bay toward the far coast (village lights)
  { pos: [-60, 12, 430], target: [2000, 0, -9000], fov: 40, tod: { sunEl: -8, sunAz: 305, night: 0.95 } },
];
export const testDeps = ['water'];
