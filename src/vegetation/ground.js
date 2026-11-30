import { makeStreetSurface } from '../village/corridors.js';
// Ground cover close to the camera: grass tufts, ferns and wildflowers (crossed alpha cards from the leaf atlas)
// on grass / heath / garden / wood-edge cells and at the foot of the rocks. Density falls off with distance.
import * as THREE from 'three';
import { TILE } from './leaftex.js';
import { makeLeafMaterial } from './vegmat.js';
import { Noise } from '../core/noise.js';

export function tuftGeometry(tile, w, h, cards = 3) {
  const p = [], n = [], u = [], a = [], idx = [];
  const tx = (tile % 4) / 4, ty = Math.floor(tile / 4) / 4;
  for (let c = 0; c < cards; c++) {
    const ang = (c / cards) * Math.PI;
    const dx = Math.cos(ang) * w * 0.5, dz = Math.sin(ang) * w * 0.5;
    const b = p.length / 3;
    const lean = 0.08 * h;
    p.push(-dx, 0, -dz, dx, 0, dz, dx + lean * Math.sin(ang), h, dz - lean * Math.cos(ang), -dx + lean * Math.sin(ang), h, -dz - lean * Math.cos(ang));
    for (let k = 0; k < 4; k++) n.push(0, 1, 0);
    u.push(tx + 0.004, ty + 0.004, tx + 0.246, ty + 0.004, tx + 0.246, ty + 0.246, tx + 0.004, ty + 0.246);
    a.push(0.45, 0.45, 1, 1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setAttribute('aoBake', new THREE.Float32BufferAttribute(a, 1));
  g.setIndex(idx);
  return g;
}

export function buildGround(ctx, F, atlas, U) {
  const R = 70;
  const rng = ctx.rng('veg-ground');
  const kinds = [
    { tile: TILE.grass[0], w: 0.5, h: 0.45, list: [] },
    { tile: TILE.fern[0], w: 0.9, h: 0.7, list: [] },
    { tile: TILE.flower[0], w: 0.45, h: 0.35, list: [] },
  ];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const rf = F.rock;
  const seen = new Set();
  const streetY = makeStreetSurface(ctx.site);
  for (const f of ctx.focus) {
    for (let z = Math.floor(f.z - R); z < f.z + R; z += 1) for (let x = Math.floor(f.x - R); x < f.x + R; x += 1) {
      const key = x * 10000 + z; if (seen.has(key)) continue; seen.add(key);
      const k = F.idx(x, z); if (k < 0 || !F.isl[k] || F.B[k]) continue;
      const g = ctx.site.groundAt(x + 0.5, z + 0.5);
      const d = Math.hypot(x - f.x, g - f.y, z - f.z); if (d > R) continue;
      if (g < 6.8) continue; // below the tide line
      if (streetY(x + 0.5, z + 0.5) !== null || streetY(x - 0.5, z + 0.5) !== null || streetY(x + 1.5, z + 0.5) !== null) continue; // lead: never on paving
      const rock = rf ? rf.mask[k] : 0;
      let dens = 0;
      if (F.grass[k] || F.garden[k]) dens = 5;
      else if (F.heath[k]) dens = 3.5;
      else if (F.wood[k] || F.chm[k] > 4) dens = 1.6;
      else if (rf && rf.slope[k] < 40) dens = 2.0;
      dens *= 1 - Math.min(1, rock * 1.6);
      dens *= Math.min(1, (12 / Math.max(d, 1)) ** 2);
      let cnt = dens;
      while (cnt > 0) {
        if (rng.next() > cnt) break; cnt -= 1;
        const bx = x + rng.next(), bz = z + rng.next();
        const by = ctx.site.groundAt(bx, bz);
        const r = rng.next();
        const kind = F.wood[k] || F.chm[k] > 4 ? (r < 0.45 ? 1 : 0) : r < 0.86 ? 0 : r < 0.93 ? 2 : 1;
        const K = kinds[kind];
        const sc = rng.range(0.6, 1.4);
        e.set(rng.range(-0.15, 0.15), rng.range(0, Math.PI * 2), rng.range(-0.15, 0.15)); q.setFromEuler(e);
        p.set(bx, by - 0.03, bz); s.set(sc, sc * rng.range(0.8, 1.3), sc);
        m4.compose(p, q, s);
        const c = new THREE.Color(1, 1, 1).multiplyScalar(rng.range(0.8, 1.15));
        c.r *= rng.range(0.95, 1.1);
        K.list.push(m4.clone(), c);
      }
    }
  }
  const group = new THREE.Group(); group.name = 'veg-ground';
  const mat = makeLeafMaterial(ctx, atlas, U, { transl: 0.4, key: 'ground' });
  let tris = 0;
  for (const K of kinds) {
    const n = K.list.length / 2; if (!n) continue;
    const geo = tuftGeometry(K.tile, K.w, K.h);
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) { im.setMatrixAt(i, K.list[i * 2]); im.setColorAt(i, K.list[i * 2 + 1]); }
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    group.add(im); tris += n * geo.index.count / 3;
  }
  if (!group.children.length) return null;
  console.log(`[veg] ground cover ${(tris / 1e6).toFixed(2)} M tris`);
  return { group, tris };
}

// Plants on the rock: ivy sheets flush on steep faces near the wood / heath (patchy), grass, ferns and
// wildflowers on ledges (sky-facing rock triangles). Samples the rock skin built by rock.js.
export function buildRockCover(ctx, F, atlas, U) {
  const skins = ctx.registry.rock?.skin; if (!skins || !skins.length) return null;
  const rng = ctx.rng('veg-rockcover');
  const nz = new Noise(8080);
  const ivyP = [], ivyN = [], ivyU = [], ivyA = [], ivyI = [];
  const tuftKinds = [{ tile: TILE.grass[0], w: 0.5, h: 0.42, list: [] }, { tile: TILE.fern[0], w: 0.8, h: 0.6, list: [] }, { tile: TILE.flower[0], w: 0.45, h: 0.35, list: [] }];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), xax = new THREE.Vector3(1, 0, 0);
  const ivyTile = TILE.ivy[0], itx = (ivyTile % 4) / 4, ity = Math.floor(ivyTile / 4) / 4;
  const chmMax = (x, z) => {
    let m = 0;
    for (let dz = -6; dz <= 6; dz += 3) for (let dx = -6; dx <= 6; dx += 3) { const k = F.idx(x + dx, z + dz); if (k >= 0 && !F.B[k]) m = Math.max(m, F.chm[k]); }
    return m;
  };
  for (const mesh of skins) {
    const P = mesh.geometry.attributes.position, I = mesh.geometry.index.array;
    for (let t = 0; t < I.length; t += 3) {
      a.fromBufferAttribute(P, I[t]); b.fromBufferAttribute(P, I[t + 1]); c.fromBufferAttribute(P, I[t + 2]);
      cen.copy(a).add(b).add(c).multiplyScalar(1 / 3);
      if (cen.y < 7.8) continue; // tide zone stays bare
      t1.copy(c).sub(a);
      n.copy(b).sub(a).cross(t1);
      const area = n.length() * 0.5; if (area < 1e-5) continue;
      n.normalize();
      const d = ctx.distToFocus(cen.x, cen.y, cen.z);
      if (d > 600) continue;
      const patch = nz.simplex3(cen.x * 0.08, cen.y * 0.08, cen.z * 0.08) * 0.6 + nz.simplex3(cen.x * 0.3, cen.y * 0.3, cen.z * 0.3) * 0.4;
      // ivy: patchy, near trees, on steep faces
      if (n.y < 0.65 && n.y > -0.4) {
        const near = Math.min(1, chmMax(cen.x, cen.z) / 6);
        const pr = Math.max(0, patch + 0.55 * near - 0.35);
        if (pr > 0) {
          const sz = 0.55 * Math.max(1, d / 70);
          let cnt = area * pr * 3.5 / (sz * sz);
          while (cnt > 0 && rng.next() < cnt) {
            cnt -= 1;
            const u = rng.next(), v = rng.next() * (1 - u);
            const p = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v).addScaledVector(n, 0.04 + rng.next() * 0.05);
            t1.copy(Math.abs(n.y) < 0.9 ? up : xax).cross(n).normalize(); t2.copy(n).cross(t1);
            const ang = rng.range(-0.6, 0.6) + (rng.chance(0.5) ? Math.PI : 0);
            const ax = t2.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t1, Math.sin(ang));
            const sd = n.clone().cross(ax);
            const sc = sz * rng.range(0.7, 1.3), w = sc * 0.5;
            const base = ivyP.length / 3;
            const C4 = [[-w, -w], [w, -w], [w, w], [-w, w]];
            for (let k = 0; k < 4; k++) {
              ivyP.push(p.x + sd.x * C4[k][0] + ax.x * C4[k][1], p.y + sd.y * C4[k][0] + ax.y * C4[k][1], p.z + sd.z * C4[k][0] + ax.z * C4[k][1]);
              ivyN.push(n.x * 0.8, n.y * 0.8 + 0.2, n.z * 0.8);
              ivyU.push(itx + (0.015 + (k === 1 || k === 2 ? 0.97 : 0)) / 4, ity + (0.015 + (k >= 2 ? 0.97 : 0)) / 4);
              ivyA.push(0.55 + 0.45 * rng.next());
            }
            ivyI.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }
      }
      // ledge plants
      if (n.y > 0.72 && d < 90) {
        const dens = 2.2 * Math.min(1, (14 / Math.max(d, 1)) ** 2) * Math.max(0, patch + 0.6);
        let cnt = area * dens;
        while (cnt > 0 && rng.next() < cnt) {
          cnt -= 1;
          const u = rng.next(), v = rng.next() * (1 - u);
          const p = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
          const r = rng.next(); const K = tuftKinds[r < 0.7 ? 0 : r < 0.85 ? 2 : 1];
          const sc = rng.range(0.5, 1.2);
          e.set(rng.range(-0.2, 0.2), rng.range(0, Math.PI * 2), rng.range(-0.2, 0.2)); q.setFromEuler(e);
          p.y -= 0.03;
          m4.compose(p, q, s.set(sc, sc * rng.range(0.8, 1.3), sc));
          K.list.push(m4.clone(), new THREE.Color(1, 1, 1).multiplyScalar(rng.range(0.8, 1.15)));
        }
      }
    }
  }
  const group = new THREE.Group(); group.name = 'veg-rockcover';
  let tris = 0;
  if (ivyI.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ivyP, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(ivyN, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(ivyU, 2));
    g.setAttribute('aoBake', new THREE.Float32BufferAttribute(ivyA, 1));
    g.setIndex(ivyI); g.computeBoundingSphere();
    const mat = makeLeafMaterial(ctx, atlas, U, { transl: 0.15, key: 'ivy' });
    const m = new THREE.Mesh(g, mat); m.name = 'veg-ivy-rock';
    group.add(m); tris += ivyI.length / 3;
  }
  const tmat = makeLeafMaterial(ctx, atlas, U, { transl: 0.4, key: 'ground' });
  for (const K of tuftKinds) {
    const cnt = K.list.length / 2; if (!cnt) continue;
    const geo = tuftGeometry(K.tile, K.w, K.h);
    const im = new THREE.InstancedMesh(geo, tmat, cnt);
    for (let i = 0; i < cnt; i++) { im.setMatrixAt(i, K.list[i * 2]); im.setColorAt(i, K.list[i * 2 + 1]); }
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    group.add(im); tris += cnt * geo.index.count / 3;
  }
  if (!group.children.length) return null;
  console.log(`[veg] rock cover: ${ivyI.length / 6} ivy cards, ${(tris / 1e6).toFixed(2)} M tris`);
  return { group, tris };
}
