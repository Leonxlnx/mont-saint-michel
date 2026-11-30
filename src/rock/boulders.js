// Granite boulders and scree: convex blocks cut by random joint-like planes, softly rounded (weathered granite),
// instanced around the island foot, at the base of cliffs and on ledges.
import * as THREE from 'three';
import { Noise } from '../core/noise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rockFields } from './skin.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function boulderGeometry(rng, detail, tabular = 0.5) {
  let g0 = new THREE.IcosahedronGeometry(1, detail); g0.deleteAttribute('uv'); g0.deleteAttribute('normal');
  const g = mergeVertices(g0); g0.dispose();
  const noise = new Noise(Math.floor(rng.next() * 1e9));
  const K = 7 + Math.floor(rng.next() * 4);
  const planes = [];
  // tabular blocks: top/bottom planes closer (sheeting joints)
  planes.push({ n: new THREE.Vector3(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize(), d: 0.45 + 0.35 * (1 - tabular) + rng.range(0, 0.15) });
  planes.push({ n: new THREE.Vector3(rng.range(-0.1, 0.1), -1, rng.range(-0.1, 0.1)).normalize(), d: 0.4 + 0.3 * (1 - tabular) });
  for (let k = 2; k < K; k++) {
    const a = rng.range(0, Math.PI * 2), e = rng.range(-0.5, 0.5);
    planes.push({ n: new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), d: rng.range(0.7, 1.0) });
  }
  const p = g.attributes.position, v = new THREE.Vector3();
  const sharp = rng.range(9, 18);
  const ao = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let s = 0;
    for (const pl of planes) { const c = v.dot(pl.n); const t = c > 1e-3 ? pl.d / c : 50; s += Math.exp(-sharp * t); }
    let t = -Math.log(s) / sharp;
    t = Math.min(t, 1.6);
    t *= 1 + 0.05 * noise.simplex3(v.x * 2.2, v.y * 2.2, v.z * 2.2) + 0.02 * noise.simplex3(v.x * 7, v.y * 7, v.z * 7);
    v.multiplyScalar(t);
    p.setXYZ(i, v.x, v.y, v.z);
    ao[i] = 0.55 + 0.45 * sstep(-0.5, 0.4, v.y);
  }
  g.setAttribute('aoBake', new THREE.BufferAttribute(ao, 1));
  g.computeVertexNormals();
  return g;
}

export function buildBoulders(ctx, F, mat) {
  const t0 = performance.now();
  const rf = rockFields(ctx, F);
  const rng = ctx.rng('rock-boulders');
  const NV = 10;
  const geoHi = [], geoLo = [];
  for (let k = 0; k < NV; k++) {
    const r = rng.fork('b' + k); const tab = r.next();
    geoHi.push(boulderGeometry(r.fork('g'), 3, tab));
    geoLo.push(boulderGeometry(r.fork('g'), 1, tab));
  }
  const lists = Array.from({ length: NV * 2 }, () => []);
  const { W, H, x0, z0, px } = F;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), qa = new THREE.Quaternion();
  const col = new THREE.Color();
  // walk 1 m cells
  for (let z = z0; z < z0 + H * px; z += 1) for (let x = x0; x < x0 + W * px; x += 1) {
    const k = F.idx(x, z); if (k < 0) continue;
    const m = rf.mask[k]; if (m < 0.35) continue;
    const g = F.G[k], s = rf.slope[k];
    const foot = sstep(10.5, 7.0, g) * (F.beach[k] ? 0.2 : 1);
    const ledge = sstep(50, 30, s) * sstep(12, 18, g) * 0.25;
    const dens = 0.16 * foot + 0.05 * ledge + 0.015;
    const det = ctx.detail(x, g, z);
    let nb = dens * m; // expected count per m2
    while (nb > 0) {
      if (rng.next() > nb) break; nb -= 1;
      const bx = x + rng.next(), bz = z + rng.next();
      const r3 = rng.next();
      let size = 0.18 + 2.4 * r3 * r3 * r3 + (foot > 0.5 && rng.chance(0.06) ? rng.range(1, 2.5) : 0);
      const pixel = ctx.distToFocus(bx, g, bz) * 0.0005;
      if (size < pixel * 2.5) continue; // invisible at this distance
      const y = F.sample(rf.R, bx, bz);
      const kk = F.idx(bx, bz); if (kk < 0 || F.B[kk]) continue;
      nrm.set(F.sample(rf.nx, bx, bz), 0, F.sample(rf.nz, bx, bz)); nrm.y = Math.sqrt(Math.max(0.05, 1 - nrm.x * nrm.x - nrm.z * nrm.z));
      const flat = rng.range(0.45, 0.85);
      sc.set(size * rng.range(0.8, 1.25), size * flat, size * rng.range(0.8, 1.2));
      e.set(rng.range(-0.25, 0.25), rng.range(0, Math.PI * 2), rng.range(-0.25, 0.25));
      q.setFromEuler(e);
      qa.setFromUnitVectors(up, nrm); qa.slerp(new THREE.Quaternion(), 0.45);
      q.premultiply(qa);
      pos.set(bx, y + 0.15 - size * flat * rng.range(0.25, 0.55), bz);
      m4.compose(pos, q, sc);
      const v = Math.floor(rng.next() * NV);
      const lod = det > 0.25 || size > 3 ? 0 : 1;
      const wet = sstep(8.5, 6.0, y);
      col.setRGB(1, 1, 1).multiplyScalar(rng.range(0.8, 1.12) * (1 - 0.05 * wet));
      col.r *= rng.range(0.96, 1.05); col.b *= rng.range(0.93, 1.03);
      lists[lod * NV + v].push(m4.clone(), col.clone());
    }
  }
  const meshes = [];
  let count = 0, tris = 0;
  for (let l = 0; l < lists.length; l++) {
    const L = lists[l]; if (!L.length) continue;
    const geo = l < NV ? geoHi[l] : geoLo[l - NV];
    const n = L.length / 2;
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < n; i++) { im.setMatrixAt(i, L[i * 2]); im.setColorAt(i, L[i * 2 + 1]); }
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    meshes.push(im); count += n; tris += n * geo.index.count / 3;
  }
  console.log(`[rock] boulders ${count} (${(tris / 1e6).toFixed(2)} M tris) in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return meshes;
}
