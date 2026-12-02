// Rock skin: a 3D signed-distance rock (LiDAR surface = DSM where the rock is bare, smoothed DTM elsewhere, pushed
// out along its normal by granite blocks cut by three joint sets: two sub-vertical sets and a gently dipping
// sheeting set), meshed with narrow-band surface nets so cliffs get isotropic triangles, ledges and overhangs.
import * as THREE from 'three';
import { Noise } from '../core/noise.js';
import { blur } from './fields.js';
import { abbeyIsInside } from '../abbey/footprint.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash3(a, b, c) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// running min / max filter (radius r cells) along both axes
function minmax(A, W, H, r, isMax) {
  const tmp = new Float32Array(A.length), out = new Float32Array(A.length);
  const f = isMax ? Math.max : Math.min;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let v = A[j * W + i];
    for (let d = -r; d <= r; d++) v = f(v, A[j * W + Math.min(W - 1, Math.max(0, i + d))]);
    tmp[j * W + i] = v;
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let v = tmp[j * W + i];
    for (let d = -r; d <= r; d++) v = f(v, tmp[Math.min(H - 1, Math.max(0, j + d)) * W + i]);
    out[j * W + i] = v;
  }
  return out;
}

// Rock fields on the 0.5 m grid: R (rock surface), mask, smoothed normal, slope
export function rockFields(ctx, F) {
  if (F.rock) return F.rock;
  const { W, H, px } = F, N = W * H;
  const Ss = blur(F.S, W, H, 1, 1);
  // the island DTM is made of ~5 m stair-steps: a smooth envelope just above the stair corners, so the rock
  // skin hides the steps instead of copying them
  const Gup = blur(minmax(F.G, W, H, 5, true), W, H, 3, 2);
  const R = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const exposed = sstep(3.2, 1.4, F.chm[k]);
    const g = Math.max(F.G[k], Gup[k] - 0.6);
    let r = Gup[k] * (1 - exposed) + Math.max(Ss[k], Gup[k] - 0.8) * exposed;
    if (F.B[k]) r = F.Gs[k];
    R[k] = Math.max(r, g + 0.1);
  }
  const Rs = blur(R, W, H, 1, 1);
  const Rb = blur(R, W, H, 3, 2);
  const nx = new Float32Array(N), nz = new Float32Array(N), slope = new Float32Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    const a = Rb[j * W + Math.min(W - 1, i + 1)] - Rb[j * W + Math.max(0, i - 1)];
    const b = Rb[Math.min(H - 1, j + 1) * W + i] - Rb[Math.max(0, j - 1) * W + i];
    const gx = a / (2 * px), gz = b / (2 * px);
    const L = Math.hypot(gx, 1, gz);
    nx[k] = -gx / L; nz[k] = -gz / L; slope[k] = Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
  }
  const nyF = new Float32Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = Rs[j * W + Math.min(W - 1, i + 1)] - Rs[j * W + Math.max(0, i - 1)];
    const b = Rs[Math.min(H - 1, j + 1) * W + i] - Rs[Math.max(0, j - 1) * W + i];
    nyF[j * W + i] = 1 / Math.hypot(a / (2 * px), 1, b / (2 * px));
  }
  const Bb = blur(Float32Array.from(F.B), W, H, 2, 1);
  const soft = blur(Float32Array.from(F.grass, (v, k) => v || F.garden[k] ? 1 : 0), W, H, 2, 1);
  const heath = blur(Float32Array.from(F.heath), W, H, 2, 1);
  // band along the city walls (their DTM edge is a stair the rock envelope would bulge over)
  const cw = new Float32Array(N);
  for (const f of ctx.site.osm.walls || []) {
    if (f.t.barrier !== 'city_wall' || !f.pts) continue;
    for (let a = 0; a + 1 < f.pts.length; a++) {
      const [ax, az] = f.pts[a], [bx, bz] = f.pts[a + 1]; const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.5);
      for (let q = 0; q <= n; q++) { const k = F.idx(ax + (bx - ax) * q / n, az + (bz - az) * q / n); if (k >= 0) cw[k] = 1; }
    }
  }
  const cwb = blur(cw, W, H, 14, 1);
  const m0 = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    if (!F.isl[k]) continue;
    const s = slope[k];
    let r = Math.max(F.bareRock[k] ? 0.95 : 0, sstep(24, 40, s));
    if (F.G[k] < 8.5 && F.G[k] > 4.4 && !F.beach[k] && F.bareRock[k]) r = 1;
    // under the canopy keep a rock floor on steep ground (hides the DTM steps through canopy gaps)
    const veg = sstep(2.5, 5.5, F.chm[k]) * (1 - sstep(30, 45, s)) * 0.9;
    r *= 1 - veg;
    r *= 1 - 0.85 * soft[k] * (1 - sstep(38, 55, s));
    r *= 1 - 0.5 * heath[k] * (1 - sstep(45, 60, s));
    r *= 1 - sstep(0.05, 0.4, Bb[k]);
    if (!F.bareRock[k]) r *= 1 - sstep(0.005, 0.03, cwb[k]);
    // low foot (sand, quays, outside the ramparts): rock only where OSM maps bare rock
    if (F.G[k] < 9 && !F.bareRock[k]) r *= sstep(7.0, 9.0, F.G[k]) * 0.3;
    // lead: keep the rock skin off the abbey's walls and terraces
    if (abbeyIsInside(F.x0 + (k % W) * F.px, F.z0 + Math.floor(k / W) * F.px, 2)) r = 0;
    m0[k] = r;
  }
  const mask = blur(m0, W, H, 2, 1);
  const Rmin = minmax(Rs, W, H, 4, false), Rmax = minmax(Rs, W, H, 4, true);
  const maskMax = minmax(mask, W, H, 3, true);
  F.rock = { R: Rs, Rb, nx, nz, nyF, slope, mask, maskMax, Rmin, Rmax };
  return F.rock;
}

export function makeRockSDF(F, rf) {
  const noise = new Noise(7331), noise2 = new Noise(911);
  const az0 = 0.42;
  const S = (A, x, z) => F.sample(A, x, z);
  const st = { crev: 0 };
  // displacement of the rock surface along its normal (metres); c = voxel size (drops sub-voxel detail)
  // 3D cellular (F1, F2) with hashed feature points: rounded granite masses (core stones / tors)
  const cell3 = (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let f1 = 9, f2 = 9, id = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = ix + i, cy = iy + j, cz = iz + k;
      const px = cx + hash3(cx, cy, cz), py = cy + hash3(cx + 17, cy - 9, cz + 3), pz = cz + hash3(cx - 7, cy + 29, cz - 11);
      const dx = px - x, dy = py - y, dz = pz - z, d = dx * dx + dy * dy + dz * dz;
      if (d < f1) { f2 = f1; f1 = d; id = hash3(cx + 3, cy + 5, cz + 7); } else if (d < f2) f2 = d;
    }
    return [Math.sqrt(f1), Math.sqrt(f2), id];
  };
  const disp = (x, y, z, c) => {
    const wx = x + 2.2 * noise.simplex3(x * 0.045, y * 0.045, z * 0.045);
    const wy = y + 1.6 * noise.simplex3(x * 0.045 + 31, y * 0.045, z * 0.045);
    const wz = z + 2.2 * noise.simplex3(x * 0.045, y * 0.045 + 17, z * 0.045);
    const reg = noise2.simplex2(x * 0.012, z * 0.012);
    const az = az0 + reg * 0.5, ca = Math.cos(az), sa = Math.sin(az);
    const u = wx * ca + wz * sa, v = -wx * sa + wz * ca;
    // rounded masses, elongated along the joint azimuth, slightly tabular; size varies by region
    const MS = 9.0 + 4.0 * reg;
    const [f1, f2, mid] = cell3(u / (MS * 1.25), wy / (MS * 0.8), v / MS);
    const edge = f2 - f1; // 0 on the boundary between masses (deep weathered joints)
    let d = (0.45 + 1.1 * mid) * Math.sqrt(Math.min(1, edge / 0.55)) * 1.7;
    const crevM = 1 - sstep(0.0, 0.08, edge);
    // secondary blocky jointing inside each mass: irregular spacing, many joints closed
    const SU = (3.0 + 2.0 * mid), SV = (3.8 + 1.6 * hash3(Math.floor(u / 9), 3, 1)), SW = 2.0 + 2.5 * hash3(1, Math.floor(v / 7), 9);
    const su = u / SU + 0.4 * noise2.simplex3(x * 0.09, y * 0.09, z * 0.09), sv = v / SV, sw = wy / SW + 0.5 * noise.simplex3(x * 0.07 + 5, y * 0.07, z * 0.07);
    const iu = Math.floor(su), iv = Math.floor(sv), iw = Math.floor(sw);
    const fu = su - iu, fv = sv - iv, fw = sw - iw;
    const h = hash3(iu, iv, iw);
    const du = Math.min(fu, 1 - fu) * SU, dv = Math.min(fv, 1 - fv) * SV, dw = Math.min(fw, 1 - fw) * SW;
    const openU = hash3(iu + (fu > 0.5 ? 1 : 0), iw, 5) > 0.55, openV = hash3(7, iv + (fv > 0.5 ? 1 : 0), iw) > 0.5, openW = hash3(iu, 17, iw + (fw > 0.5 ? 1 : 0)) > 0.7;
    const e = Math.min(openU ? du : 9, openV ? dv : 9, openW ? dw : 9);
    const shoulder = sstep(0, 0.45 + 0.6 * h, e);
    d += (h - 0.5) * 0.5 * shoulder;
    const crev = Math.max(crevM, (1 - sstep(0.0, 0.1, e)) * 0.8);
    st.crev = crev;
    d -= crev * 0.3;
    d += 0.35 * noise2.simplex3(x * 0.13, y * 0.13, z * 0.13) + 0.15 * noise2.simplex3(x * 0.45, y * 0.45, z * 0.45);
    if (c <= 0.55) d += 0.07 * noise2.simplex3(x * 1.4, y * 1.4, z * 1.4);
    if (c <= 0.3) d += 0.025 * noise2.simplex3(x * 4.3, y * 4.3, z * 4.3);
    return d;
  };
  // full SDF (negative inside rock)
  const sdf = (x, y, z, c) => {
    const R = S(rf.R, x, z);
    const nyv = Math.max(0.12, S(rf.nyF, x, z));
    const m = S(rf.mask, x, z);
    const base = (y - R) * nyv;
    let off = -0.8 + 1.05 * sstep(0.04, 0.45, m);
    st.crev = 0;
    if (m > 0.03 && base - off < 4.2 && base - off > -1.8) {
      const s = S(rf.slope, x, z);
      const amp = (0.5 + 0.55 * sstep(25, 60, s)) * sstep(0.12, 0.6, m);
      off += disp(x, y, z, c) * amp;
    }
    return base - off;
  };
  return { sdf, disp, st };
}

// narrow-band surface nets over 16 m chunks; voxel size from the distance to the camera(s)
export function buildSkin(ctx, F, { tile = 16 } = {}) {
  const t0 = performance.now();
  const rf = rockFields(ctx, F);
  const { sdf, st } = makeRockSDF(F, rf);
  const { W, H, x0, z0, px } = F;
  const geoms = [];
  let tris = 0, evals = 0;
  const TX = Math.ceil((W * px) / tile), TZ = Math.ceil((H * px) / tile);
  const cfg = ctx.quality === 'final' ? [0.2, 0.4, 0.6] : [0.25, 0.5, 0.8];
  for (let tj = 0; tj < TZ; tj++) for (let ti = 0; ti < TX; ti++) {
    const xa = x0 + ti * tile, za = z0 + tj * tile;
    let mmax = 0;
    for (let z = za; z <= za + tile; z += 1) for (let x = xa; x <= xa + tile; x += 1) mmax = Math.max(mmax, F.sample(rf.mask, x, z));
    if (mmax < 0.05) continue;
    const yc = F.sample(rf.R, xa + tile / 2, za + tile / 2);
    const dist = ctx.distToFocus(xa + tile / 2, yc, za + tile / 2);
    const c = dist < 60 ? cfg[0] : dist < 700 ? cfg[1] : cfg[2];
    const n = Math.round(tile / c) + 1; // one voxel overlap with the next chunk
    const nc = n + 1;
    // column bands
    const ylo = new Float32Array(nc * nc), yhi = new Float32Array(nc * nc), cm = new Float32Array(nc * nc);
    let Y0 = Infinity, Y1 = -Infinity;
    for (let k = 0; k < nc; k++) for (let i = 0; i < nc; i++) {
      const x = xa + i * c, z = za + k * c, q = k * nc + i;
      ylo[q] = F.sample(rf.Rmin, x, z) - 3.2; yhi[q] = F.sample(rf.Rmax, x, z) + 4.4;
      cm[q] = F.sample(rf.maskMax, x, z);
      Y0 = Math.min(Y0, ylo[q]); Y1 = Math.max(Y1, yhi[q]);
    }
    Y0 = Math.floor(Y0 / c) * c;
    const ny = Math.ceil((Y1 - Y0) / c) + 1;
    const V = new Float32Array(nc * nc * ny);
    const id = (i, j, k) => (k * nc + i) * ny + j;
    for (let k = 0; k < nc; k++) for (let i = 0; i < nc; i++) {
      const x = xa + i * c, z = za + k * c, q = k * nc + i;
      for (let j = 0; j < ny; j++) {
        const y = Y0 + j * c;
        let v;
        if (y < ylo[q] - 3 || y > yhi[q] + 3 || cm[q] < 0.03) v = (y - F.sample(rf.R, x, z)) * Math.max(0.12, F.sample(rf.nyF, x, z)) + 0.8 - 1.05 * sstep(0.04, 0.45, F.sample(rf.mask, x, z));
        else { v = sdf(x, y, z, c); evals++; }
        V[id(i, j, k)] = v;
      }
    }
    // surface nets: one vertex per sign-changing cube
    const vid = new Int32Array(n * n * (ny - 1)).fill(-1);
    const cid = (i, j, k) => (k * n + i) * (ny - 1) + j;
    const pos = [];
    const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const val = new Float32Array(8);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < ny - 1; j++) {
      let neg = 0;
      for (let q = 0; q < 8; q++) { const cc = corners[q]; const v = V[id(i + cc[0], j + cc[1], k + cc[2])]; val[q] = v; if (v < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const [a, b] of edges) {
        const va = val[a], vb = val[b];
        if ((va < 0) === (vb < 0)) continue;
        const t = va / (va - vb);
        const A = corners[a], B = corners[b];
        sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; cnt++;
      }
      vid[cid(i, j, k)] = pos.length / 3;
      pos.push(xa + (i + sx / cnt) * c, Y0 + (j + sy / cnt) * c, za + (k + sz / cnt) * c);
    }
    if (!pos.length) continue;
    const idx = [];
    const quad = (a, b, cc, d, flip) => {
      if (a < 0 || b < 0 || cc < 0 || d < 0) return;
      if (flip) idx.push(a, cc, b, a, d, cc); else idx.push(a, b, cc, a, cc, d);
    };
    for (let k = 1; k < n; k++) for (let i = 1; i < n; i++) for (let j = 1; j < ny - 1; j++) {
      const v0 = V[id(i, j, k)];
      const s0 = v0 < 0;
      // edge along +x from (i,j,k): cubes around it share (j-1..j, k-1..k)
      if (i < n && (V[id(i + 1, j, k)] < 0) !== s0) {
        const x = xa + (i + 0.5) * c, z = za + k * c;
        if (F.sample(rf.mask, x, z) > 0.03) quad(vid[cid(i, j - 1, k - 1)], vid[cid(i, j, k - 1)], vid[cid(i, j, k)], vid[cid(i, j - 1, k)], !s0);
      }
      if ((V[id(i, j + 1, k)] < 0) !== s0) {
        const x = xa + i * c, z = za + k * c;
        if (F.sample(rf.mask, x, z) > 0.03) quad(vid[cid(i - 1, j, k - 1)], vid[cid(i, j, k - 1)], vid[cid(i, j, k)], vid[cid(i - 1, j, k)], s0);
      }
      if (k < n && (V[id(i, j, k + 1)] < 0) !== s0) {
        const x = xa + i * c, z = za + (k + 0.5) * c;
        if (F.sample(rf.mask, x, z) > 0.03) quad(vid[cid(i - 1, j - 1, k)], vid[cid(i, j - 1, k)], vid[cid(i, j, k)], vid[cid(i - 1, j, k)], !s0);
      }
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // SDF ambient occlusion + crevice darkening
    const nrm = g.attributes.normal, P = g.attributes.position;
    const ao = new Float32Array(P.count);
    for (let v = 0; v < P.count; v++) {
      const x = P.getX(v), y = P.getY(v), z = P.getZ(v), nxv = nrm.getX(v), nyv = nrm.getY(v), nzv = nrm.getZ(v);
      const d1 = sdf(x + nxv * 0.35, y + nyv * 0.35, z + nzv * 0.35, 1);
      const crev = st.crev;
      const d2 = sdf(x + nxv * 1.2, y + nyv * 1.2, z + nzv * 1.2, 1);
      let o = 1 - 0.9 * Math.max(0, 0.35 - d1) / 0.35 - 0.5 * Math.max(0, 1.2 - d2) / 1.2;
      o -= crev * 0.25;
      ao[v] = Math.min(1, Math.max(0.2, o));
    }
    g.setAttribute('aoBake', new THREE.BufferAttribute(ao, 1));
    geoms.push(g); tris += idx.length / 3;
  }
  console.log(`[rock] skin ${geoms.length} chunks, ${(tris / 1e6).toFixed(2)} M tris, ${(evals / 1e6).toFixed(2)} M sdf evals in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return geoms;
}
