// The passerelle (2014, Dietmar Feichtinger): a long, low, slightly curved deck on slender steel piles from the
// esplanade at the mount's foot (6,222) to the digue-route (338,881). Roadway (shuttles) on the east, wooden
// boardwalk on the west, steel cross-girders under the deck, a single line of round piles, light steel railings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function smoothPath(pts, step) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]); const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function buildBridge(ctx, hf) {
  const ways = ctx.site.osm.ways;
  const ids = [1128558075, 1201887791, 691240312];
  let road = [];
  for (const id of ids) { const w = ways.find((f) => f.id === id); if (!w) return null; let p = w.pts.slice(); if (road.length && Math.hypot(p[0][0] - road[road.length - 1][0], p[0][1] - road[road.length - 1][1]) > 2) p = p.reverse(); road = road.concat(road.length ? p.slice(1) : p); }
  if (road[0][1] > road[road.length - 1][1]) road.reverse(); // north -> south
  const path = smoothPath(road, 2.0);
  // deck top height: DSM-measured near the mount, gentle profile to the south end
  const L = []; let acc = 0;
  for (let i = 0; i < path.length; i++) { if (i) acc += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); L.push(acc); }
  const total = acc;
  const deckY = (s) => { const a = Math.min(1, s / 230); const top = 7.25 + (9.4 - 7.25) * (a * a * (3 - 2 * a)); const b = Math.max(0, (s - (total - 120)) / 120); return top - (9.4 - 8.6) * b * b * (3 - 2 * b); };
  const W_ROAD = 6.6, W_WOOD = 5.0, OFF_WOOD = -0.5; // deck spans from -(W_WOOD) .. +W_ROAD around the road line shifted
  const geos = { road: [], wood: [], steel: [], fascia: [] };
  // strips
  const strip = (arr, a, b, y0, y1, flip) => {
    const pos = [], idx = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i], q = path[Math.min(i + 1, path.length - 1)], o = path[Math.max(i - 1, 0)];
      const tx = q[0] - o[0], tz = q[1] - o[1], l = Math.hypot(tx, tz) || 1; const nx = -tz / l, nz = tx / l; // left normal (west when heading south)
      const y = deckY(L[i]);
      pos.push(p[0] + nx * a, y + y0, p[1] + nz * a, p[0] + nx * b, y + y1, p[1] + nz * b);
      if (i) { const k = (i - 1) * 2; if (flip) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); arr.push(g);
  };
  // heading south, the left normal points east: road on +, boardwalk on -
  strip(geos.road, -0.3, W_ROAD - 0.3, 0, 0, true);
  strip(geos.wood, -0.3 - W_WOOD + OFF_WOOD, -0.3, 0.05, 0.05, true);
  // fascias (outer edges) and underside
  const eL = -0.3 - W_WOOD + OFF_WOOD, eR = W_ROAD - 0.3;
  strip(geos.fascia, eR, eR, 0.1, -0.5, true);
  strip(geos.fascia, eL, eL, 0.15, -0.5, false);
  strip(geos.steel, eL, eR, -0.75, -0.75, false);
  // cross girders every 6 m, pile line every 12 m
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cyl = new THREE.CylinderGeometry(0.24, 0.24, 1, 14, 1);
  const post = new THREE.BoxGeometry(0.06, 1.1, 0.06);
  const mats = [];
  const tmp = new THREE.Object3D();
  let si = 0;
  for (let s = 3; s < total - 2; s += 6, si++) {
    let i = 0; while (i < L.length - 1 && L[i + 1] < s) i++;
    const f = (s - L[i]) / Math.max(L[i + 1] - L[i], 1e-6);
    const x = path[i][0] + (path[i + 1][0] - path[i][0]) * f, z = path[i][1] + (path[i + 1][1] - path[i][1]) * f;
    const tx = path[i + 1][0] - path[i][0], tz = path[i + 1][1] - path[i][1], l = Math.hypot(tx, tz) || 1; const nx = -tz / l, nz = tx / l;
    const y = deckY(s); const mid = (eL + eR) / 2, wid = eR - eL;
    const cx = x + nx * mid, cz = z + nz * mid;
    const g1 = box.clone(); tmp.position.set(cx, y - 0.95, cz); tmp.rotation.set(0, Math.atan2(nx, nz), 0); tmp.scale.set(wid - 0.4, 0.42, 0.35); tmp.updateMatrix(); g1.applyMatrix4(tmp.matrix); geos.steel.push(g1);
    if (si % 4 === 0) {
      // pier: a pair of round steel piles under a cross-head (every ~24 m)
      for (const po of [-2.3, 2.3]) {
        const px2 = cx + nx * po, pz2 = cz + nz * po;
        const gy = hf.at(px2, pz2);
        const hgt = y - 1.15 - (gy - 1.5);
        const g2 = cyl.clone(); tmp.position.set(px2, gy - 1.5 + hgt / 2, pz2); tmp.rotation.set(0, 0, 0); tmp.scale.set(1.3, hgt, 1.3); tmp.updateMatrix(); g2.applyMatrix4(tmp.matrix); geos.steel.push(g2);
      }
      // pile head plate
      const g3 = box.clone(); tmp.position.set(cx, y - 1.2, cz); tmp.rotation.set(0, Math.atan2(nx, nz), 0); tmp.scale.set(6.4, 0.5, 0.9); tmp.updateMatrix(); g3.applyMatrix4(tmp.matrix); geos.steel.push(g3);
    }
    // longitudinal girders segments
    for (const o of [eL + 1.2, mid, eR - 1.2]) {
      const g4 = box.clone(); tmp.position.set(x + nx * o, y - 0.95, z + nz * o); tmp.rotation.set(0, Math.atan2(tx, tz), 0); tmp.scale.set(0.3, 0.38, 6.05); tmp.updateMatrix(); g4.applyMatrix4(tmp.matrix); geos.steel.push(g4);
    }
    // railing posts every 2 m on both edges
    for (let k = -1; k <= 1; k++) for (const e of [eL + 0.08, eR - 0.08]) {
      const ss = s + k * 2; const yy = deckY(ss);
      const g5 = post.clone(); tmp.position.set(x + nx * e + (tx / l) * k * 2, yy + 0.6, z + nz * e + (tz / l) * k * 2); tmp.rotation.set(0, Math.atan2(tx, tz), 0); tmp.scale.set(1, 1, 1); tmp.updateMatrix(); g5.applyMatrix4(tmp.matrix); geos.steel.push(g5);
    }
  }
  // handrails: thin strips
  for (const e of [eL + 0.08, eR - 0.08]) { strip(geos.steel, e - 0.04, e + 0.04, 1.15, 1.15, true); strip(geos.steel, e - 0.03, e + 0.03, 0.55, 0.55, true); }
  void mats;
  const sRGB = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const mRoad = new THREE.MeshStandardMaterial({ color: sRGB(0.50, 0.49, 0.46), roughness: 0.85 });
  const mWood = new THREE.MeshStandardMaterial({ color: sRGB(0.56, 0.50, 0.42), roughness: 0.8 });
  const mSteel = new THREE.MeshStandardMaterial({ color: sRGB(0.36, 0.36, 0.35), roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide });
  const mFascia = new THREE.MeshStandardMaterial({ color: sRGB(0.30, 0.30, 0.29), roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }); // dark weathering-steel edge beam
  // boards: stripe the boardwalk with a cheap procedural plank pattern
  mWood.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBW;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{ float u = dot(vBW.xz, normalize(vec2(0.45, 0.89))) * 6.0; float gap = smoothstep(0.0, 0.08, fract(u)) * smoothstep(1.0, 0.92, fract(u));
  float pid = floor(u); float v = fract(sin(pid * 91.7) * 4375.5);
  diffuseColor.rgb *= (0.8 + 0.35 * v) * mix(0.45, 1.0, gap); }`);
  };
  mWood.customProgramCacheKey = () => 'msm-bridge-wood';
  const group = new THREE.Group(); group.name = 'passerelle';
  let tris = 0;
  for (const [k, m] of [['road', mRoad], ['wood', mWood], ['steel', mSteel], ['fascia', mFascia]]) {
    if (!geos[k].length) continue;
    const gs = geos[k].map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); if (!n.attributes.normal) n.computeVertexNormals(); return n; });
    const merged = mergeGeometries(gs, false);
    tris += merged.attributes.position.count / 3;
    const mesh = new THREE.Mesh(merged, m); group.add(mesh);
  }
  return { group, tris };
}
