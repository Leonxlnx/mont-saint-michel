// ABBEY: Mont-Saint-Michel abbey on the summit (church, crossing tower + spire + Saint Michael, Gothic choir, La Merveille,
// Logis abbatiaux, Belle-Chaise, Chatelet, Tour Perrine, west terrace, substructures). Massing from the IGN LiDAR DSM,
// footprints from OSM, all geometry and textures procedural. Helpers in src/abbey/.
import * as THREE from 'three';
import { Batch } from '../abbey/kit.js';
import { makeMaterials } from '../abbey/materials.js';
import { buildPlan, CH, MV } from '../abbey/plan.js';
import { buildNorthSouth } from '../abbey/blocks.js';

export const testDeps = ['terrain'];
export const testViews = [
  { pos: [-95, 96, 165], target: [0, 100, 0], fov: 40, tod: { sunEl: 30, sunAz: 210, night: 0 } },           // 0 south-west close, day
  { pos: [0, 3, 1300], target: [0, 62, 0], fov: 10.6, tod: { sunEl: 35, sunAz: 200, night: 0 } },             // 1 R12 framing (render 1200x800)
  { pos: [40, 150, -40], target: [3, 150, 3], fov: 40, tod: { sunEl: 25, sunAz: 230, night: 0 } },           // 2 spire close-up
  { pos: [115, 108, 95], target: [12, 98, 0], fov: 42, tod: { sunEl: 25, sunAz: 150, night: 0 } },            // 3 south-east close (choir)
  { pos: [-60, 110, -260], target: [5, 85, -20], fov: 34, tod: { sunEl: 30, sunAz: 160, night: 0 } },        // 4 north (Merveille)
  { pos: [-180, 95, 330], target: [0, 105, 0], fov: 32, tod: { sunEl: -4, sunAz: 300, night: 0.7 } },        // 5 south-west, dusk
  { pos: [-48, 81.7, 8], target: [-20, 95, 2], fov: 60, tod: { sunEl: 30, sunAz: 210, night: 0 } },           // 6 west terrace, facade
  { pos: [135, 105, -150], target: [8, 82, -22], fov: 38, tod: { sunEl: 25, sunAz: 120, night: 0 } },        // 7 north-east (Merveille east end, Chatelet)
  { pos: [48, 124, 52], target: [2, 166, 4], fov: 34, tod: { sunEl: -7, sunAz: 305, night: 0.9 } },          // 8 F08 end frame (spire top, statue)
];

export async function build(ctx) {
  const t0 = performance.now();
  const M = makeMaterials(ctx);
  const det = (x, y, z) => ctx.detail(x, y, z);
  const opt = { fine: true, spireFine: true, close: det(3, 150, 3) > 0.25, near: det(0, 100, 0) };
  const B = {
    stone: new Batch('stone', 4), trim: new Batch('trim', 4), roof: new Batch('roof', 4), glass: new Batch('glass', 2), lit: new Batch('lit', 2),
    dark: new Batch('dark', 2), copper: new Batch('copper', 2), gold: new Batch('gold', 1), lead: new Batch('lead', 2), lawn: new Batch('lawn', 2),
  };
  const reg = buildPlan(ctx, B, opt);
  Object.assign(reg, buildNorthSouth(ctx, B, opt));
  const mats = { stone: M.stone, trim: M.stoneTrim, roof: M.roof, glass: M.glass, lit: M.lit, dark: M.dark, copper: M.copper, gold: M.gold, lead: M.lead, lawn: M.lawn };
  const group = new THREE.Group(); group.name = 'abbey';
  let tris = 0;
  for (const [k, b] of Object.entries(B)) {
    if (!b.pos.length) continue;
    const mesh = new THREE.Mesh(b.toGeometry(), mats[k]);
    mesh.name = 'abbey-' + k; tris += b.tris;
    if (k === 'lit' || k === 'glass' || k === 'dark') mesh.castShadow = false;
    group.add(mesh);
  }
  ctx.add(group, { shadows: true, receive: true });
  // aim points for the floodlights (lights module): name -> [x, y, z] (metres, world)
  reg.floodTargets = ['spireTop', 'statue', 'towerBelfry', 'choirCenter', 'churchCenter', 'naveFacade', 'westTerrace', 'merveille', 'merveilleNorthWall', 'logis', 'belleChaise', 'chatelet', 'tourPerrine', 'tourCorbins']
    .filter((k) => reg[k]).map((k) => ({ name: k, pos: reg[k] }));
  reg.bounds = { min: [-75, 40, -60], max: [60, 170, 45] };
  // built footprint of the abbey (roofs, terraces, courts): other modules (vegetation, village) should not place things here
  const rects = [[CH, -63, 35, -23.5, 21], [MV, -35, 37.5, -3, 23.5]];
  const polys = [[[-37.5, 25.9], [-6.4, 39.3], [11.4, 33.3], [36.2, 24.0], [52.5, -9.5], [44, -19.5], [38, -30], [38, -38], [36, -42]]];
  const inPoly = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  reg.isInside = (x, z, margin = 0) => {
    for (const [F, u0, u1, v0, v1] of rects) { const [u, v] = F.toLocal(x, z); if (u > u0 - margin && u < u1 + margin && v > v0 - margin && v < v1 + margin) return true; }
    for (const P of polys) if (inPoly(x, z, [...P, [3, 3]])) return true;
    return false;
  };
  ctx.registry.abbey = reg;
  ctx.stats.abbey_trisK = Math.round(tris / 1000);
  console.log('[abbey] built', JSON.stringify({ trisK: Math.round(tris / 1000), fine: opt.fine, spireFine: opt.spireFine, s: ((performance.now() - t0) / 1000).toFixed(1) }));
}
