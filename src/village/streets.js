// Streets, lanes and steps on the shared corridors (corridors.js): textured sett ribbons far away, instanced domed
// granite setts + joint bed near the camera, central gutter flags on the Grande Rue, granite step blocks worn in the
// middle, handrails, paved areas.
import * as THREE from 'three';
import { v3, srgb, jit, mixc } from './mesh.js';
import { pointInPoly, clean, centroid } from './geom.js';
import { streetCorridors, SURFACE_LIFT, resample, makeStreetSurface } from './corridors.js';

const UP = [0, 1, 0];
export { collectWays, grandeRueLine } from './corridors.js';

export function buildStreets(ctx, B, obst, env) {
  const site = ctx.site; const rng = ctx.rng('village-streets');
  const C = streetCorridors(site);
  const setts = [];
  const settR = 30;
  let li = 0;
  for (const c of C) {
    li++;
    if (c.kind === 'steps') { buildSteps(ctx, B, c, rng); continue; }
    const off = (li % 4) * 0.003;
    const n = c.pts.length;
    const across = 4;
    for (let i = 0; i < n - 1; i++) {
      const p = c.pts[i], q = c.pts[i + 1];
      const yP = c.profile[i] + SURFACE_LIFT + off, yQ = c.profile[i + 1] + SURFACE_LIFT + off;
      const near = ctx.distToFocus(p[0], yP, p[1]) < settR;
      const bk = near ? B.get('bed') : B.get('setts');
      const np = [-c.tan[i][1], c.tan[i][0]], nq = [-c.tan[i + 1][1], c.tan[i + 1][0]];
      for (let k = 0; k < across; k++) {
        const t0 = -1 + (2 * k) / across, t1 = -1 + (2 * (k + 1)) / across;
        const P = (pp, nn, t, wl, wr, y) => { const d = t < 0 ? t * wl : t * wr; return [pp[0] + nn[0] * d, y, pp[1] + nn[1] * d]; };
        const a0 = P(p, np, t0, c.wl[i], c.wr[i], yP), a1 = P(p, np, t1, c.wl[i], c.wr[i], yP), b1 = P(q, nq, t1, c.wl[i + 1], c.wr[i + 1], yQ), b0 = P(q, nq, t0, c.wl[i + 1], c.wr[i + 1], yQ);
        const s0 = i * 0.5, s1 = (i + 1) * 0.5;
        const uvd = (t, wl, wr) => (t < 0 ? t * wl : t * wr);
        const U = [[uvd(t0, c.wl[i], c.wr[i]), s0], [uvd(t1, c.wl[i], c.wr[i]), s0], [uvd(t1, c.wl[i + 1], c.wr[i + 1]), s1], [uvd(t0, c.wl[i + 1], c.wr[i + 1]), s1]];
        // joint bed: sandy grit, mossy and darker near the walls
        let col;
        if (near) { const edge = Math.max(Math.abs(t0), Math.abs(t1)) > 0.99 ? 1 : 0; col = jit(edge ? srgb(30, 34, 24) : srgb(34, 31, 27), rng, 0.1, 0.03); }
        else col = jit([1, 1, 1], rng, 0.05, 0.02);
        bk.quadToward(a0, a1, b1, b0, UP, col, U);
      }
      if (near) layRow(ctx, setts, rng, c, i);
    }
  }
  for (const a of (env.ways.areas || [])) paveArea(ctx, B, a);
  return { setts };
}

const SETT_TONES = [[0.40, 0.39, 0.38], [0.44, 0.42, 0.39], [0.33, 0.33, 0.34], [0.48, 0.46, 0.43], [0.42, 0.39, 0.35], [0.36, 0.36, 0.37], [0.29, 0.29, 0.30], [0.38, 0.34, 0.30]];

// instanced setts for one corridor segment i -> i+1 (rows across the street)
function layRow(ctx, setts, rng, c, i) {
  const p = c.pts[i], q = c.pts[i + 1];
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-3) return;
  const tx = (q[0] - p[0]) / L, tz = (q[1] - p[1]) / L, nx = -tz, nz = tx;
  const qBase = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(nx, 0, nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-tx, 0, -tz)));
  let s = 0;
  while (s < L - 0.04) {
    const rowD = Math.min(L - s, rng.range(0.14, 0.24));
    const sm = s + rowD / 2; const f = sm / L;
    const cx = p[0] + tx * sm, cz = p[1] + tz * sm;
    const wl = c.wl[i] + (c.wl[i + 1] - c.wl[i]) * f, wr = c.wr[i] + (c.wr[i + 1] - c.wr[i]) * f;
    const y0 = c.profile[i] + (c.profile[i + 1] - c.profile[i]) * f + SURFACE_LIFT;
    let t = -wl + 0.03; const end = wr - 0.03;
    const gutterW = c.main ? 0.72 : 0; const gc = (wr - wl) / 2;
    t += rng.range(0, 0.06);
    while (t < end - 0.05) {
      let w = rng.range(0.12, 0.26);
      const gut = gutterW && t + w > gc - gutterW / 2 && t < gc + gutterW / 2;
      if (gut) { // central gutter channel: two columns of long squared setts, slightly lower
        if (t < gc - gutterW / 2) { w = gc - gutterW / 2 - t; if (w < 0.05) { t = gc - gutterW / 2; continue; } }
        else { if (gc + gutterW / 2 - t < 0.03) { t = gc + gutterW / 2 + 0.002; continue; } w = gutterW / 2; t = Math.max(t, gc - gutterW / 2); if (t + w > gc + gutterW / 2 + 1e-3) w = gc + gutterW / 2 - t; }
      }
      w = Math.min(w, end - t); if (w < 0.05) break;
      const m = t + w / 2;
      const isFlag = !!gut;
      const x = cx + nx * m, z = cz + nz * m;
      const hgt = 0.09;
      const top = y0 + (isFlag ? 0.024 : 0.034) + (rng.next() - 0.5) * (isFlag ? 0.006 : 0.016);
      const along = rowD - rng.range(0.022, 0.038);
      const qn = qBase.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((rng.next() - 0.5) * 0.08, isFlag ? (rng.next() - 0.5) * 0.06 : (rng.next() - 0.5) * 0.5, (rng.next() - 0.5) * 0.08)));
      const hs = isFlag ? 0.4 : rng.range(0.7, 1.4); const mat = new THREE.Matrix4().compose(new THREE.Vector3(x, top - hgt * hs / 2, z), qn, new THREE.Vector3(w - rng.range(0.022, 0.04), hgt * hs, along));
      const base = isFlag ? [0.41, 0.39, 0.36] : SETT_TONES[Math.floor(rng.next() * SETT_TONES.length)];
      const kf = rng.range(0.66, 1.4);
      const col = new THREE.Color().setRGB(base[0] * kf * 1.1, base[1] * kf * 1.0, base[2] * kf * 0.84, THREE.SRGBColorSpace);
      setts.push({ m: mat, c: col });
      t += w;
    }
    s += rowD;
  }
}

function buildSteps(ctx, B, c, rng) {
  const pts = c.pts; const n0 = pts.length; if (n0 < 2) return;
  const lo = c.profile[0], hi = c.profile[n0 - 1]; const rise = hi - lo;
  const len = (n0 - 1) * 0.5 || 0.5;
  let n = c.tags.step_count ? +c.tags.step_count : Math.round(rise / 0.16);
  if (rise < 0.25 || n < 1) n = Math.max(1, Math.round(len / 0.35));
  n = Math.max(1, Math.min(n, Math.round(len / 0.22)));
  const R = resample(pts, len / n);
  const det = ctx.detail(pts[0][0], lo, pts[0][1]);
  const trim = B.get('ashlar'), metal = B.get('metal');
  const wAt = (k) => { const j = Math.min(n0 - 1, Math.round((k / n) * (n0 - 1))); return [Math.min(1.4, c.wl[j]), Math.min(1.4, c.wr[j])]; };
  const rails = [];
  for (let i = 0; i < n; i++) {
    const a = R[i], b = R[i + 1]; if (!b) break;
    let tx = b[0] - a[0], tz = b[1] - a[1]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L; const nx = -tz, nz = tx;
    const top = lo + (rise * (i + 1)) / n + 0.05;
    const [wl, wr] = wAt(i + 0.5);
    const pieces = det > 0.35 ? rng.pick([1, 2, 3, 3]) : 1;
    const W = wl + wr; let acc = -wl;
    for (let k = 0; k < pieces; k++) {
      const pw = k === pieces - 1 ? W - (acc + wl) : (W / pieces) * rng.range(0.8, 1.2);
      const m = acc + pw / 2;
      const cx = (a[0] + b[0]) / 2 + nx * m, cz = (a[1] + b[1]) / 2 + nz * m;
      const depth = L + 0.035; const h = Math.max(0.3, rise / n + 0.25);
      const middle = pieces === 3 ? k === 1 : Math.abs(m) < W * 0.25;
      const cc = jit(middle ? srgb(178, 180, 184) : srgb(128, 130, 134), rng, 0.12, 0.02);
      const dy = (rng.next() - 0.5) * 0.01 - (middle ? 0.008 : 0);
      const o = [cx - tx * 0.018, top - h / 2 + dy, cz - tz * 0.018];
      if (det > 0.3) trim.bevelBox(o, [nx, 0, nz], UP, [tx, 0, tz], pw / 2 - 0.005 - rng.next() * 0.01, h / 2, depth / 2, middle ? 0.05 : 0.03, cc, true);
      else trim.box(o, [nx, 0, nz], UP, [tx, 0, tz], pw / 2, h / 2, depth / 2, cc, ['ny'], 1);
      acc += pw;
    }
    rails.push({ p: [a[0] - nx * (wl - 0.12), lo + (rise * i) / n + 0.05, a[1] - nz * (wl - 0.12)], q: [b[0] - nx * (wl - 0.12), top, b[1] - nz * (wl - 0.12)] });
  }
  // foliage and grime at the top of long flights (wall plants, weeds in the joints)
  if (rise > 2 && det > 0.25) {
    const plant = B.get('plant'); const top = rails[rails.length - 1].q;
    for (let k = 0; k < 14; k++) {
      const side = rng.chance(0.5) ? 1 : -1; const a = R[Math.max(0, R.length - 1 - rng.int(0, 4))]; const b2 = R[R.length - 1];
      const tx2 = b2[0] - R[R.length - 2][0], tz2 = b2[1] - R[R.length - 2][1]; const tl = Math.hypot(tx2, tz2) || 1; const nx2 = -tz2 / tl, nz2 = tx2 / tl;
      const off = side > 0 ? 0.8 : -0.8;
      const c = [a[0] + nx2 * off, top[1] + rng.range(0.2, 1.8), a[1] + nz2 * off];
      plant.box(c, [nx2, 0, nz2], UP, [tx2 / tl, 0, tz2 / tl], rng.range(0.08, 0.25), rng.range(0.08, 0.2), rng.range(0.08, 0.2), rng.pick([srgb(52, 78, 36), srgb(64, 90, 40), srgb(44, 66, 34)]));
    }
  }
  if (rise > 1.2 && rails.length > 3 && det > 0.08) {
    const iron = srgb(25, 25, 27);
    const A = rails[0].p, Z = rails[rails.length - 1].q;
    const r0 = [A[0], A[1] + 0.95, A[2]], r1 = [Z[0], Z[1] + 0.95, Z[2]];
    metal.cylinder(r0, r1, 0.022, 8, iron, true);
    const np = Math.max(2, Math.round(v3.len(v3.sub(r1, r0)) / 1.6));
    for (let k = 0; k <= np; k++) { const p = v3.lerp(r0, r1, k / np); const si = Math.min(rails.length - 1, Math.floor((k / np) * rails.length)); const gy = rails[si].q[1]; metal.cylinder([p[0], gy, p[2]], p, 0.016, 6, iron, false); }
  }
}

function paveArea(ctx, B, a) {
  const site = ctx.site;
  const P = clean(a.pts); if (P.length < 3) return;
  const c = centroid(P); if (c[0] < 40 && c[1] < 40) return;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const s = 0.6; const bk = B.get('setts'); const col = [1, 1, 1];
  const surf = makeStreetSurface(site);
  for (let x = x0; x < x1; x += s) for (let z = z0; z < z1; z += s) {
    const q = [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
    if (!q.every((p) => pointInPoly(p[0], p[1], P))) continue;
    if (q.some((p) => surf(p[0], p[1]) !== null)) continue; // corridors already paved
    const Q = q.map((p) => [p[0], site.groundAt(p[0], p[1]) + 0.09, p[1]]);
    bk.quadToward(Q[0], Q[1], Q[2], Q[3], UP, col, [[x, z], [x + s, z], [x + s, z + s], [x, z + s]]);
  }
}

// domed sett template (unit box, top rounded towards the edges, smooth normals on top)
export function settTemplate() {
  const N = 6; const pos = [], nor = [], uv = [], idx = [];
  const hTop = (x, z) => 0.5 - 0.3 * Math.pow((Math.pow(Math.abs(2 * x), 3.2) + Math.pow(Math.abs(2 * z), 3.2)) * 0.5, 1.4) - 0.03 * Math.sin(x * 9 + z * 5);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -0.5 + i / N, z = -0.5 + j / N; pos.push(x, hTop(x, z), z); nor.push(0, 1, 0); uv.push(i / N, j / N);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  // sides
  const ring = []; for (let i = 0; i < N; i++) ring.push([i, 0]); for (let j = 0; j < N; j++) ring.push([N, j]); for (let i = N; i > 0; i--) ring.push([i, N]); for (let j = N; j > 0; j--) ring.push([0, j]);
  for (let k = 0; k < ring.length; k++) {
    const [i0, j0] = ring[k], [i1, j1] = ring[(k + 1) % ring.length];
    const x0 = -0.5 + i0 / N, z0 = -0.5 + j0 / N, x1 = -0.5 + i1 / N, z1 = -0.5 + j1 / N;
    const nx = z1 - z0, nz = -(x1 - x0); const nl = Math.hypot(nx, nz) || 1;
    const base = pos.length / 3;
    for (const [x, z, y] of [[x0, z0, hTop(x0, z0)], [x1, z1, hTop(x1, z1)], [x1, z1, -0.5], [x0, z0, -0.5]]) { pos.push(x, y, z); nor.push(-nx / nl, 0, -nz / nl); uv.push(x + z, y); }
    { const ax = x1 - x0, az = z1 - z0; const cy = (hTop(x1, z1) + 0.5); // cross((p1-p0),(p2-p0)) horizontal part
      const crx = -az * (-0.5 - hTop(x0, z0)) * 0 + (0 * 0 - az * (-0.5 - hTop(x0, z0))), crz = ax * (-0.5 - hTop(x0, z0)) - 0;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; void cy;
      if (crx * mx + crz * mz > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else idx.push(base, base + 2, base + 1, base, base + 3, base + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // smooth top normals
  const tmp = g.clone(); tmp.computeVertexNormals();
  const tn = tmp.attributes.normal; const top = (N + 1) * (N + 1);
  for (let i = 0; i < top; i++) g.attributes.normal.setXYZ(i, tn.getX(i), tn.getY(i), tn.getZ(i));
  // make sure side normals point outwards (fix sign if needed)
  for (let i = top; i < g.attributes.position.count; i++) {
    const x = g.attributes.position.getX(i), z = g.attributes.position.getZ(i); const nx = g.attributes.normal.getX(i), nz = g.attributes.normal.getZ(i);
    if (nx * x + nz * z < 0) g.attributes.normal.setXYZ(i, -nx, 0, -nz);
  }
  return g;
}
