// Salt-marsh grass (herbus: puccinellia / sea purslane / straw tufts) as instanced clumps of curved blades, only
// within ~55 m of the camera positions of the shot (the terrain shader carries the marsh colour further away).
import * as THREE from 'three';
import { Noise } from '../core/noise.js';

function clumpProto(rng, blades, hMin, hMax) {
  const pos = [], ao = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(0, 0.07);
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const h = rng.range(hMin, hMax), w = rng.range(0.006, 0.012);
    const lean = rng.range(0.1, 0.55), dir = rng.range(0, Math.PI * 2);
    const dx = Math.cos(dir), dz = Math.sin(dir), px = -dz, pz = dx;
    const base = pos.length / 3;
    const segs = 2;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs; const off = lean * h * t * t; const ww = w * (1 - t * 0.85);
      const y = h * t * (1 - 0.25 * lean * t);
      pos.push(bx + dx * off - px * ww, y, bz + dz * off - pz * ww, bx + dx * off + px * ww, y, bz + dz * off + pz * ww);
      ao.push(0.35 + 0.65 * t, 0.35 + 0.65 * t);
      if (s) { const k = base + (s - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aoBake', new THREE.Float32BufferAttribute(ao, 1));
  g.setIndex(idx); g.computeVertexNormals();
  // point normals mostly up (grass canopy shading, avoids black back faces)
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) { const x = n.getX(i) * 0.4, y = Math.abs(n.getY(i)) * 0.4 + 0.6, z = n.getZ(i) * 0.4; const l = Math.hypot(x, y, z); n.setXYZ(i, x / l, y / l, z / l); }
  return g;
}

export function buildMarshGrass(ctx, hf, levels, { radius = 55, maxClumps = 45000 } = {}) {
  const rng = ctx.rng('marsh-grass');
  const nz = new Noise(901);
  const I = hf.I;
  const isMarsh = (x, z, h) => {
    if (hf.islandWeight(x, z) > 0.2) return 0;
    if (hf.street && hf.street(x, z) != null) return 0;
    const dM = Math.hypot(x, z);
    const inDSM = x > I.x0 + 30 && z > I.z0 + 30 && x < I.x1 - 30 && z < I.z1 - 30;
    const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lvl = inDSM ? 5.3 + (3.75 - 5.3) * (1 - sm(-260, -170, x)) + (x < 20 && z > 120 ? -0.6 : 3 * (1 - sm(260, 420, dM))) : 5.4;
    if (h > 9.5) return 0;
    const e = h + 0.12 * nz.simplex2(x * 0.03, z * 0.03) - lvl;
    return e > 0.1 ? Math.min(1, (e - 0.1) / 0.3) : 0;
  };
  const items = [];
  const seen = new Set();
  for (const f of ctx.focus) {
    const g0 = hf.at(f.x, f.z);
    if (f.y - g0 > 40) continue; // aerial cameras: no blades needed
    for (let r = 0.6; r < radius; ) {
      const sp = 0.15 + r * 0.013;
      const n = Math.floor(2 * Math.PI * r / sp);
      for (let k = 0; k < n; k++) {
        const a = (k + rng.next()) / n * Math.PI * 2;
        const x = f.x + Math.cos(a) * (r + rng.range(-0.5, 0.5) * sp), z = f.z + Math.sin(a) * (r + rng.range(-0.5, 0.5) * sp);
        const key = Math.round(x / sp) + ',' + Math.round(z / sp);
        if (seen.has(key)) continue; seen.add(key);
        const h = hf.at(x, z);
        const m = isMarsh(x, z, h);
        if (m <= 0 || !rng.chance(0.35 + 0.65 * m)) continue;
        items.push({ x, z, h, m, d: r });
        if (items.length >= maxClumps) break;
      }
      if (items.length >= maxClumps) break;
      r += sp;
    }
  }
  if (!items.length) return null;
  const NP = 6;
  const protos = [];
  for (let i = 0; i < NP; i++) protos.push(clumpProto(rng.fork('p' + i), 7 + i, 0.07 + i * 0.012, i === NP - 1 ? 0.42 : 0.16 + i * 0.03));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, vertexColors: false });
  mat.userData.bakedAO = true;
  const lists = protos.map(() => []);
  const col = new THREE.Color();
  const pal = [[0.24, 0.31, 0.13], [0.30, 0.36, 0.17], [0.38, 0.42, 0.21], [0.45, 0.46, 0.26], [0.58, 0.54, 0.35]];
  for (const it of items) {
    const k = rng.int(0, NP - 1);
    const s = (0.7 + 0.6 * rng.next()) * (0.6 + 0.4 * it.m);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(it.x, it.h - 0.02, it.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.283)), new THREE.Vector3(s, s * rng.range(0.8, 1.25), s));
    // patchy colour like the shader mosaic: large-scale noise picks the base, jitter per clump
    const p = nz.simplex2(it.x * 0.03, it.z * 0.03) * 0.5 + 0.5 + rng.range(-0.15, 0.15);
    const c = pal[Math.min(pal.length - 1, Math.max(0, Math.floor(p * pal.length)))];
    col.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace).multiplyScalar(rng.range(0.85, 1.15));
    lists[k].push({ m, c: col.clone() });
  }
  const group = new THREE.Group(); group.name = 'marsh-grass';
  let tris = 0;
  lists.forEach((L, k) => {
    if (!L.length) return;
    const im = new THREE.InstancedMesh(protos[k], mat, L.length);
    L.forEach((it, j) => { im.setMatrixAt(j, it.m); im.setColorAt(j, it.c); });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
    group.add(im); tris += L.length * protos[k].index.count / 3;
  });
  return { group, count: items.length, tris };
}
