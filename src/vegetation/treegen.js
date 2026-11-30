// Procedural trees: recursive branching inside a lumpy crown envelope (phyllotaxis, gravitropism / phototropism,
// envelope-limited branch lengths), tapered bark tubes, alpha-cut leaf cards at the twigs with bent (crown-outward)
// normals and per-vertex crown AO. One skeleton per template, several levels of detail.
import * as THREE from 'three';
import { TILE } from './leaftex.js';

// H height, Rh / Rv crown radii, cb crown base (fraction of H), excurrent (leader through the crown),
// limbs [min,max], angle (deg) of children, up tropism, wobble, depth, card size (m), leaf density, tiles, bark tint
export const SPECIES = {
  holm: { H: 12, Rh: 5.0, Rv: 5.0, cb: 0.15, exc: false, limbs: [4, 6], ang: [38, 62], up: 0.12, wob: 0.28, depth: 4, card: 0.62, dens: 1.5, tiles: TILE.holm, bark: [0.75, 0.73, 0.7], trunkR: 0.36, lump: 0.22 },
  oak: { H: 16, Rh: 6.4, Rv: 6.6, cb: 0.22, exc: false, limbs: [4, 6], ang: [40, 70], up: 0.08, wob: 0.38, depth: 4, card: 0.7, dens: 1.05, tiles: TILE.oak, bark: [0.82, 0.78, 0.72], trunkR: 0.46, lump: 0.3 },
  ash: { H: 18, Rh: 5.4, Rv: 7.2, cb: 0.32, exc: true, limbs: [5, 8], ang: [30, 50], up: 0.3, wob: 0.22, depth: 4, card: 0.75, dens: 0.8, tiles: TILE.ash, bark: [0.95, 0.95, 0.92], trunkR: 0.36, lump: 0.28 },
  syc: { H: 16, Rh: 6.0, Rv: 6.6, cb: 0.22, exc: false, limbs: [4, 6], ang: [35, 60], up: 0.18, wob: 0.25, depth: 4, card: 0.8, dens: 1.15, tiles: TILE.syc, bark: [0.9, 0.84, 0.8], trunkR: 0.42, lump: 0.2 },
  pine: { H: 15, Rh: 4.6, Rv: 3.2, cb: 0.6, exc: true, limbs: [6, 9], ang: [55, 80], up: 0.05, wob: 0.3, depth: 3, card: 0.85, dens: 1.1, tiles: TILE.pine, bark: [0.95, 0.7, 0.55], trunkR: 0.32, lump: 0.35 },
  lime: { H: 13, Rh: 4.6, Rv: 5.6, cb: 0.25, exc: true, limbs: [6, 8], ang: [40, 60], up: 0.12, wob: 0.22, depth: 4, card: 0.7, dens: 1.2, tiles: TILE.lime, bark: [0.8, 0.78, 0.74], trunkR: 0.25, lump: 0.15 },
  chestnut: { H: 14, Rh: 6.0, Rv: 5.6, cb: 0.25, exc: false, limbs: [4, 6], ang: [35, 55], up: 0.15, wob: 0.2, depth: 4, card: 0.85, dens: 1.2, tiles: TILE.chestnut, bark: [0.8, 0.72, 0.66], trunkR: 0.3, lump: 0.15 },
  small: { H: 6, Rh: 2.6, Rv: 2.6, cb: 0.2, exc: false, limbs: [3, 5], ang: [30, 55], up: 0.2, wob: 0.3, depth: 3, card: 0.5, dens: 1.3, tiles: TILE.shrub, bark: [0.8, 0.76, 0.7], trunkR: 0.1, lump: 0.25 },
  shrub: { H: 2.4, Rh: 1.6, Rv: 1.25, cb: 0.0, exc: false, limbs: [5, 8], ang: [20, 45], up: 0.25, wob: 0.35, depth: 3, card: 0.42, dens: 1.6, tiles: TILE.shrub, bark: [0.7, 0.66, 0.6], trunkR: 0.04, lump: 0.3, multi: true },
};

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), up0 = new THREE.Vector3(0, 1, 0);

function perpendicular(d) {
  const a = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3().crossVectors(d, a).normalize();
}

export function makeSkeleton(rng, sp) {
  const H = sp.H * rng.range(0.92, 1.08), Rh = sp.Rh * rng.range(0.9, 1.1), Rv = sp.Rv * rng.range(0.9, 1.1);
  const C = new THREE.Vector3(rng.range(-0.3, 0.3), H - Rv, rng.range(-0.3, 0.3));
  // lumpy envelope: radius multiplier per direction from a few random lobes
  const lobes = Array.from({ length: 7 }, () => ({ d: new THREE.Vector3(rng.normal(), rng.normal() * 0.6, rng.normal()).normalize(), a: rng.range(-1, 1) * sp.lump }));
  const envR = (dir) => { let m = 1; for (const l of lobes) m += l.a * Math.max(0, dir.dot(l.d)) ** 3; return m; };
  // distance along ray from p in dir d to the envelope
  const envDist = (p, d) => {
    const o = p.clone().sub(C); o.y *= Rh / Rv; const dd = d.clone(); dd.y *= Rh / Rv;
    const L = dd.length(); dd.divideScalar(L);
    const m = envR(dd); const R = Rh * m;
    const b = o.dot(dd), c = o.lengthSq() - R * R; const disc = b * b - c;
    if (disc < 0) return 0;
    return Math.max(0, (-b + Math.sqrt(disc)) / L);
  };
  const branches = []; // { pts:[Vector3], rad:[r], depth }
  const leaves = [];   // { p, d, depth }
  const segLen = [1.0, 0.7, 0.45, 0.3, 0.22];
  const grow = (p, dir, len, r0, depth) => {
    const n = Math.max(2, Math.ceil(len / segLen[Math.min(depth, 4)]));
    const pts = [p.clone()], rad = [r0];
    let d = dir.clone();
    const rEnd = depth === 0 ? r0 * 0.35 : r0 * 0.28;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      d.addScaledVector(up, sp.up * (depth === 0 ? 0.3 : 1) * len / n * 0.25);
      if (depth > 0) d.y -= 0.02 * depth * len / n; // droop of long thin branches
      d.add(_v.set(rng.normal(), rng.normal() * 0.5, rng.normal()).multiplyScalar(sp.wob * (depth === 0 ? 0.25 : 1) * Math.sqrt(1 / n)));
      d.normalize();
      const q = pts[i - 1].clone().addScaledVector(d, len / n);
      pts.push(q); rad.push(r0 + (rEnd - r0) * Math.pow(t, 0.8));
    }
    const br = { pts, rad, depth };
    branches.push(br);
    // children
    if (depth >= sp.depth) return br;
    let k;
    if (depth === 0) k = sp.exc ? rng.int(sp.limbs[0] + 4, sp.limbs[1] + 6) : rng.int(sp.limbs[0] + 2, sp.limbs[1] + 3);
    else k = Math.max(2, Math.round(len / (depth === 1 ? 0.9 : depth === 2 ? 0.5 : 0.28) * rng.range(0.8, 1.2)));
    const tStart = depth === 0 ? Math.min(0.8, (sp.cb * H + 0.6) / len) : depth === 1 ? 0.15 : 0.1;
    let phi = rng.range(0, Math.PI * 2);
    for (let j = 0; j < k; j++) {
      const t = tStart + (1 - tStart) * Math.min(0.98, (j + rng.range(0.2, 0.8)) / k);
      const fi = Math.min(n - 1, Math.floor(t * n)), ft = t * n - fi;
      const q = pts[fi].clone().lerp(pts[fi + 1], ft);
      const pd = pts[fi + 1].clone().sub(pts[fi]).normalize();
      phi += 2.39996 + rng.range(-0.3, 0.3);
      const trel = (t - tStart) / Math.max(1e-3, 1 - tStart);
      const ang = THREE.MathUtils.degToRad(depth === 0 ? THREE.MathUtils.lerp(sp.ang[1] + 15, sp.ang[0] - 5, trel) + rng.range(-8, 8) : rng.range(sp.ang[0], sp.ang[1]));
      const side = perpendicular(pd).applyAxisAngle(pd, phi);
      const cd = pd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)).normalize();
      // grow toward the envelope surface
      let L = envDist(q, cd);
      if (depth === 0) L *= rng.range(0.82, 1.0); else L = Math.min(L * rng.range(0.7, 0.98), len * (depth === 1 ? 0.8 : 0.7) * rng.range(0.7, 1.1));
      if (L < 0.25) continue;
      const rc = Math.max(0.006, (rad[fi] * (1 - ft) + rad[fi + 1] * ft) * (depth === 0 ? rng.range(0.45, 0.6) : rng.range(0.5, 0.7)));
      grow(q, cd, L, rc, depth + 1);
    }
    // leaf anchors along the outer branches
    if (depth >= Math.max(2, sp.depth - 2)) {
      const step = 0.1;
      for (let i = 1; i < pts.length; i++) {
        const seg = pts[i].distanceTo(pts[i - 1]);
        const cnt = Math.max(1, Math.round(seg / step));
        for (let c = 0; c < cnt; c++) {
          const f = (c + rng.next()) / cnt;
          const tt = (i - 1 + f) / (pts.length - 1);
          if (tt < (depth === sp.depth ? 0.1 : depth === sp.depth - 1 ? 0.35 : 0.6)) continue;
          leaves.push({ p: pts[i - 1].clone().lerp(pts[i], f), d: pts[i].clone().sub(pts[i - 1]).normalize(), depth });
        }
      }
    }
    return br;
  };
  // trunk(s)
  if (sp.multi) {
    const ns = rng.int(4, 7);
    for (let s = 0; s < ns; s++) {
      const a = rng.range(0, Math.PI * 2), tilt = rng.range(0.15, 0.6);
      const d = new THREE.Vector3(Math.sin(a) * tilt, 1, Math.cos(a) * tilt).normalize();
      grow(new THREE.Vector3(rng.range(-0.15, 0.15), 0, rng.range(-0.15, 0.15)), d, envDist(new THREE.Vector3(0, 0.05, 0), d) * 0.9, sp.trunkR * rng.range(0.7, 1.2), 1);
    }
  } else {
    const lean = new THREE.Vector3(rng.normal() * 0.06, 1, rng.normal() * 0.06).normalize();
    const tl = sp.exc ? H * 0.9 : (C.y + Rv * 0.25) * rng.range(0.9, 1.0);
    grow(new THREE.Vector3(0, -0.6, 0), lean, tl + 0.6, sp.trunkR * rng.range(0.85, 1.2), 0);
  }
  return { branches, leaves, C, Rh, Rv, H, envR };
}

// Build geometry for one level of detail. lod 0 = near (full), 1 = mid, 2 = far.
export function buildTemplate(rng, sp, skel, lod, opts = {}) {
  const { branches, leaves, C, Rh, Rv, H } = skel;
  const maxDepth = lod === 0 ? 9 : lod === 1 ? Math.max(1, sp.depth - 1) : 1;
  const radial = lod === 0 ? [10, 7, 5, 4, 3] : lod === 1 ? [7, 5, 4, 3, 3] : [5, 4, 3, 3, 3];
  const wp = [], wn = [], wu = [], wa = [], wi = [];
  const crownR = (p) => { const o = p.clone().sub(C); o.x /= Rh; o.z /= Rh; o.y /= Rv; return o.length(); };
  for (const b of branches) {
    if (b.depth > maxDepth) continue;
    if (lod > 0 && b.rad[0] < (lod === 1 ? 0.015 : 0.06)) continue;
    const segs = radial[Math.min(b.depth, 4)];
    const pts = b.pts; const n = pts.length;
    let T = pts[1].clone().sub(pts[0]).normalize();
    let N = perpendicular(T);
    const base = wp.length / 3;
    let vlen = 0;
    for (let i = 0; i < n; i++) {
      const Ti = i < n - 1 ? pts[i + 1].clone().sub(pts[i]).normalize() : T;
      // parallel transport
      _q.setFromUnitVectors(T, Ti); N.applyQuaternion(_q).normalize(); T = Ti;
      const Bv = new THREE.Vector3().crossVectors(T, N);
      if (i > 0) vlen += pts[i].distanceTo(pts[i - 1]);
      const r = b.rad[i];
      const cr = crownR(pts[i]);
      const ao = b.depth === 0 && pts[i].y < C.y - Rv * 0.8 ? 0.55 + 0.25 * Math.min(1, pts[i].y / 3) : Math.min(1, 0.3 + 0.6 * cr * cr);
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const nx = N.x * Math.cos(a) + Bv.x * Math.sin(a), ny = N.y * Math.cos(a) + Bv.y * Math.sin(a), nz = N.z * Math.cos(a) + Bv.z * Math.sin(a);
        // flare at the trunk base
        const fl = b.depth === 0 && pts[i].y < 0.8 ? 1 + 0.6 * (0.8 - Math.max(0, pts[i].y)) * (1 + 0.3 * Math.sin(a * 5)) : 1;
        wp.push(pts[i].x + nx * r * fl, pts[i].y + ny * r * fl, pts[i].z + nz * r * fl);
        wn.push(nx, ny, nz);
        wu.push(s / segs * Math.max(1, Math.round(r * 6.28 / 0.35)), vlen / 0.9);
        wa.push(ao);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < segs; s++) {
      const a = base + i * (segs + 1) + s, bb = a + segs + 1;
      wi.push(a, bb, a + 1, a + 1, bb, bb + 1);
    }
  }
  // leaf cards: sprays along the outer twigs + clumps around branch tips (fills the crown with clustered masses,
  // leaving gaps between clumps for depth and shadow)
  const scaleN = sp.dens * Math.min(1.3, (H * Rh) / 96);
  const nTwig = Math.round((lod === 0 ? 1900 : lod === 1 ? 260 : 0) * scaleN);
  const nClump = Math.round((lod === 0 ? 1250 : lod === 1 ? 950 : 480) * scaleN);
  const lp = [], ln = [], lu = [], la = [], li = [];
  const nCand = leaves.length;
  const anchors = [];
  const stride = nCand / Math.max(1, nTwig);
  for (let k = 0; k < Math.min(nTwig, nCand); k++) anchors.push(leaves[Math.min(nCand - 1, Math.floor((k + rng.next()) * stride))]);
  const twigSize = sp.card * (lod === 0 ? 1.15 : 1.6);
  const cd = Math.min(2, sp.depth - 1);
  const tips = branches.filter((br) => br.depth === cd).map((br) => br.pts[br.pts.length - 1]);
  if (!tips.length) tips.push(C.clone());
  const rc = 0.24 * (Rh + Rv) * 0.5;
  const tipShade = tips.map(() => 0.5 + 0.5 * rng.next());
  for (let k = 0; k < nClump; k++) {
    const ti = Math.floor(rng.next() * tips.length); const t = tips[ti];
    const o = t.clone().sub(C); o.y *= 0.7; o.normalize();
    const off = new THREE.Vector3(rng.normal(), rng.normal(), rng.normal()).multiplyScalar(rc * 0.55).addScaledVector(o, rc * 0.35);
    const p = t.clone().add(off);
    anchors.push({ p, d: o.clone().addScaledVector(up0, 0.8).normalize(), clump: true, cf: tipShade[ti] });
  }
  const clumpSize = sp.card * (lod === 0 ? 1.45 : lod === 1 ? 2.0 : 3.1);
  const N = anchors.length;
  const up = new THREE.Vector3(0, 1, 0);
  const tiles = sp.tiles;
  for (let k = 0; k < N; k++) {
    const L = anchors[k];
    const s = (L.clump ? clumpSize : twigSize) * rng.range(0.75, 1.25);
    // card axis: twig direction, randomised, biased upward / outward
    const out = L.p.clone().sub(C); out.y *= 0.6; out.normalize();
    const ax = L.d.clone().addScaledVector(out, 0.6).addScaledVector(up, 0.35).add(_v.set(rng.normal(), rng.normal(), rng.normal()).multiplyScalar(0.45)).normalize();
    let side = perpendicular(ax).applyAxisAngle(ax, rng.range(0, Math.PI * 2));
    const cn = new THREE.Vector3().crossVectors(side, ax).normalize();
    if (cn.dot(out) < 0) { cn.negate(); side.negate(); }
    const o = L.p;
    const cen = o.clone().addScaledVector(ax, s * 0.5);
    const cr = crownR(cen);
    const bent = cen.clone().sub(C); bent.y *= (Rh / Rv) * 0.8; bent.y += 0.25 * bent.length(); bent.normalize();
    const nrm = bent.multiplyScalar(0.72).addScaledVector(cn, 0.28).normalize();
    const ao = Math.min(1, Math.max(0.12, 0.02 + 1.05 * Math.pow(cr, 2.2))) * (0.7 + 0.3 * Math.min(1, Math.max(0, (cen.y - (C.y - Rv)) / (2 * Rv))));
    const aoC = ao * (L.cf ?? 1);
    const tile = tiles[Math.floor(rng.next() * tiles.length) % tiles.length];
    const tx = (tile % 4) / 4, ty = Math.floor(tile / 4) / 4;
    const flip = rng.chance(0.5);
    const base = lp.length / 3;
    const w = s * 0.5;
    const corners = [[-w, 0], [w, 0], [w, s], [-w, s]];
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let c = 0; c < 4; c++) {
      const [a, b] = corners[c];
      lp.push(o.x + side.x * a + ax.x * b, o.y + side.y * a + ax.y * b, o.z + side.z * a + ax.z * b);
      ln.push(nrm.x, nrm.y, nrm.z);
      const u = flip ? 1 - uvs[c][0] : uvs[c][0];
      lu.push(tx + (0.015 + u * 0.97) / 4, ty + (0.015 + uvs[c][1] * 0.97) / 4);
      la.push(aoC);
    }
    li.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // ivy climbing the trunk
  if (opts.ivy && lod < 2) {
    const trunk = branches.find((b) => b.depth === 0);
    if (trunk) {
      const top = Math.min(trunk.pts.length - 1, Math.ceil(trunk.pts.length * rng.range(0.35, 0.7)));
      const cnt = lod === 0 ? 160 : 40;
      for (let k = 0; k < cnt; k++) {
        const t = rng.next() * top; const i = Math.floor(t), f = t - i;
        const p = trunk.pts[i].clone().lerp(trunk.pts[Math.min(i + 1, trunk.pts.length - 1)], f);
        if (p.y < 0) continue;
        const r = trunk.rad[i] * 1.15;
        const a = rng.range(0, Math.PI * 2) ;
        const outn = new THREE.Vector3(Math.cos(a), rng.range(-0.1, 0.3), Math.sin(a)).normalize();
        const s = (lod === 0 ? 0.38 : 0.7) * rng.range(0.7, 1.2);
        const ax = new THREE.Vector3(rng.normal() * 0.4, 1, rng.normal() * 0.4).normalize();
        const side = new THREE.Vector3().crossVectors(ax, outn).normalize();
        const o = p.clone().addScaledVector(outn, r);
        const base = lp.length / 3; const w = s * 0.5;
        const tile = TILE.ivy[0]; const tx = (tile % 4) / 4, ty = Math.floor(tile / 4) / 4;
        const corners = [[-w, 0], [w, 0], [w, s], [-w, s]]; const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
        for (let c = 0; c < 4; c++) {
          const [aa, b] = corners[c];
          lp.push(o.x + side.x * aa + ax.x * b - outn.x * 0.05 * (c > 1 ? 0 : 1), o.y + side.y * aa + ax.y * b, o.z + side.z * aa + ax.z * b);
          ln.push(outn.x, outn.y, outn.z);
          lu.push(tx + (0.015 + uvs[c][0] * 0.97) / 4, ty + (0.015 + uvs[c][1] * 0.97) / 4);
          la.push(0.5);
        }
        li.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }
  const mk = (p, n, u, a, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.setAttribute('aoBake', new THREE.Float32BufferAttribute(a, 1));
    g.setIndex(i);
    g.computeBoundingSphere();
    return g;
  };
  return { wood: mk(wp, wn, wu, wa, wi), leaves: mk(lp, ln, lu, la, li), H, Rh, Rv };
}
