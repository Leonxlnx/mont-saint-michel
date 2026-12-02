// Granite rock of the island: displaced rock skin over the exposed LiDAR cells (cliffs, crags, foot rocks) and
// instanced boulders / scree. Helpers in src/rock/.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getFields, ensureSun } from '../rock/fields.js';
import { buildSkin } from '../rock/skin.js';
import { buildBoulders } from '../rock/boulders.js';
import { makeRockTextures, makeRockMaterial } from '../rock/rockmat.js';
import { farRock, trackNight } from '../mount/farlook.js';

export async function build(ctx) {
  const t0 = performance.now();
  ensureSun(ctx);
  const F = getFields(ctx);
  const tex = makeRockTextures(ctx.renderer);
  const skinMat = makeRockMaterial(ctx, tex, { bakedAO: true });
  trackNight(ctx); farRock(skinMat);
  const geoms = buildSkin(ctx, F);
  const group = new THREE.Group(); group.name = 'rock';
  // merge tiles into a few meshes (keeps draw calls low, still allows coarse frustum culling)
  const CH = 24;
  let tris = 0;
  const skin = [];
  for (let i = 0; i < geoms.length; i += CH) {
    const g = mergeGeometries(geoms.slice(i, i + CH), false);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, skinMat); m.name = 'rock-skin';
    group.add(m); skin.push(m); tris += g.index.count / 3;
  }
  geoms.forEach((g) => g.dispose());
  const bMat = makeRockMaterial(ctx, tex, { bakedAO: true, instanced: true });
  farRock(bMat);
  for (const im of buildBoulders(ctx, F, bMat)) { im.name = 'rock-boulders'; group.add(im); }
  ctx.add(group, { shadows: true, receive: true });
  ctx.registry.rock = { fields: F, material: skinMat, textures: tex, skin };
  ctx.stats.rock_skin_trisM = +(tris / 1e6).toFixed(2);
  console.log(`[rock] built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return group;
}

const DAY = { sunEl: 35, sunAz: 200, night: 0 };
const LK = { uExposure: 0.45 }; // the placeholder sky is very bright; tame it for material checks
export const testViews = [
  { pos: [-205, 9, -105], target: [-118, 22, -45], fov: 40, tod: DAY },        // 0 NW foot, Chapelle Saint-Aubert rock
  { pos: [-215, 10, 40], target: [-110, 30, 5], fov: 40, tod: DAY },           // 1 west cliffs from the flats
  { pos: [-142, 7.5, -70], target: [-127, 9, -55], fov: 55, tod: DAY },        // 2 close: rocks at the chapel foot
  { pos: [10, 12, -215], target: [0, 22, -80], fov: 45, tod: DAY },            // 3 north foot rocks
  { pos: [-40, 9, 165], target: [-25, 22, 100], fov: 45, tod: DAY },           // 4 south rock under the west village
  { pos: [-98, 12, -82], target: [-104, 14, -60], fov: 60, tod: DAY },         // 5 very close: cliff face, 1.7 m scale
];
export const testDeps = ['terrain'];
