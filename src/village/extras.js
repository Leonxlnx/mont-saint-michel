// Chimneys, dormers, Saint-Pierre bell tower, Saint-Aubert rock, cemetery, lanterns.
import * as THREE from 'three';
import { v3, srgb, jit, mixc } from './mesh.js';
import { outward, pointInPoly, clean, centroid, principalAxis } from './geom.js';
import { dEdge, orient } from './houses.js';

const UP = [0, 1, 0];
const IRON = srgb(22, 22, 24);

export function chimneys(ctx, B, H) {
  const { rng, roof, U } = H; if (!roof || !H.ridgeSegs || !H.ridgeSegs.length || H.isChapel) return;
  if (!rng.chance(0.7)) return;
  const n = rng.chance(0.3) ? 2 : 1;
  const segs = H.ridgeSegs.slice().sort((a, b) => v3.len(v3.sub(b[1], b[0])) - v3.len(v3.sub(a[1], a[0])));
  const seg = segs[0]; const [A, Bq] = seg; const L = v3.len(v3.sub(Bq, A)); if (L < 1) return;
  const ax = v3.norm(v3.sub(Bq, A)); const axh = v3.norm([ax[0], 0, ax[2]]); const side = [-axh[2], 0, axh[0]];
  const stone = B.get('stone'), trim = B.get('trim');
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? rng.pick([0.12, 0.88, rng.range(0.3, 0.7)]) : k === 0 ? 0.1 : 0.9;
    const p = v3.lerp(A, Bq, t);
    const so = (rng.next() - 0.5) * 0.6;
    const cx = p[0] + side[0] * so, cz = p[2] + side[2] * so;
    const ry = H.roofH(cx, cz);
    const hw = rng.range(0.28, 0.42), hl = rng.range(0.32, 0.7);
    const top = Math.max(ry, p[1]) + rng.range(0.9, 1.7);
    const bot = ry - 1.2;
    const c = H.style.stoneTint;
    stone.box([cx, (top + bot) / 2, cz], side, UP, axh, hw, (top - bot) / 2, hl, c, ['ny'], 1);
    trim.box([cx, top + 0.05, cz], side, UP, axh, hw + 0.06, 0.06, hl + 0.06, c.map((x) => x * 0.5), ['ny']);
    B.get('metal').box([cx, ry + 0.04, cz], side, UP, axh, hw + 0.05, 0.12, hl + 0.05, srgb(98, 102, 106)); // lead flashing
    const np = rng.int(1, 3);
    for (let j = 0; j < np; j++) {
      const off = np === 1 ? 0 : (j / (np - 1) - 0.5) * (hl * 1.3);
      const b0 = [cx + axh[0] * off, top + 0.1, cz + axh[2] * off];
      const ph = rng.range(0.25, 0.5);
      trim.cylinder(b0, v3.add(b0, [0, ph, 0]), [rng.range(0.1, 0.13), rng.range(0.07, 0.1)], 10, jit(srgb(150, 80, 55), rng, 0.1), true);
    }
  }
}

export function dormers(ctx, B, H) {
  const { rng, roof, U, k, eave } = H; if (!roof || H.isChapel || !H.edges) return;
  const S = H.style;
  for (const i of roof.eaves) {
    const e = H.edges.find((q) => q.i === i); if (!e || e.party) continue;
    if (e.L < 4.2 || k * H.dmax < 2.8) continue;
    if (!rng.chance(0.55)) continue;
    const wallD = e === H.front && S.jetty < 0.05 && rng.chance(0.65);
    const cnt = Math.min(3, Math.max(1, Math.floor(e.L / rng.range(wallD ? 2.8 : 3.2, wallD ? 3.8 : 4.5))));
    const wd = wallD ? rng.range(1.3, 1.8) : rng.range(1.0, 1.4), hw = wallD ? rng.range(1.7, 2.1) : rng.range(1.35, 1.7), kd = Math.tan((wallD ? rng.range(58, 66) : rng.range(50, 60)) * Math.PI / 180);
    for (let c = 0; c < cnt; c++) {
      const u = e.L * (c + 0.5) / cnt;
      if (u - wd / 2 < 0.9 || u + wd / 2 > e.L - 0.9) continue;
      const s0 = wallD ? -0.03 : rng.range(0.25, 0.5);
      const yb = wallD ? eave - 0.4 : eave + k * s0, yt = wallD ? eave + hw - 0.4 : yb + hw;
      const yr = yt + kd * (wd / 2 + 0.1);
      const s2 = (yr - eave) / k;
      if (s2 > H.dmax - 0.35) continue;
      // check point inside the roof face (distance to other eave lines larger)
      const px = e.a[0] + e.dir[0] * u - e.o[0] * s2, pz = e.a[1] + e.dir[1] * u - e.o[1] * s2;
      if (Math.abs(H.roofH(px, pz) - yr) > 0.05) continue;
      const W = (uu, s, y) => [e.a[0] + e.dir[0] * uu - e.o[0] * s, y, e.a[1] + e.dir[1] * uu - e.o[1] * s];
      const n = [e.o[0], 0, e.o[1]], dir3 = [e.dir[0], 0, e.dir[1]];
      // front wall (with window)
      const fm = S.kind === 'shingle' ? 'shingle' : S.kind === 'timber' ? 'render' : 'stone';
      const fc = fm === 'stone' ? S.stoneTint : fm === 'render' ? S.renderTint : S.shingle;
      const fb = B.get(fm);
      const ww = Math.min(0.75, wd - 0.35), wh = Math.min(1.0, hw - 0.35);
      const wv0 = wallD ? eave + 0.06 : yb + 0.2, wv1 = Math.min(wv0 + wh, yt - 0.12);
      const ul = u - wd / 2, ur = u + wd / 2, wl = u - ww / 2, wr = u + ww / 2;
      // frame around window as 4 quads + gable triangle
      fb.quadF(W(ul, s0, yb), W(ur, s0, yb), W(ur, s0, wv0), W(ul, s0, wv0), fc, [[ul, yb], [ur, yb], [ur, wv0], [ul, wv0]]);
      fb.quadF(W(ul, s0, wv1), W(ur, s0, wv1), W(ur, s0, yt), W(ul, s0, yt), fc, [[ul, wv1], [ur, wv1], [ur, yt], [ul, yt]]);
      fb.quadF(W(ul, s0, wv0), W(wl, s0, wv0), W(wl, s0, wv1), W(ul, s0, wv1), fc, [[ul, wv0], [wl, wv0], [wl, wv1], [ul, wv1]]);
      fb.quadF(W(wr, s0, wv0), W(ur, s0, wv0), W(ur, s0, wv1), W(wr, s0, wv1), fc, [[wr, wv0], [ur, wv0], [ur, wv1], [wr, wv1]]);
      fb.triangle(W(ul, s0, yt), W(ur, s0, yt), W(u, s0, yr - 0.05), fc, [[ul, yt], [ur, yt], [u, yr]]);
      // window
      const lit = rng.chance(0.45);
      const lc = lit ? v3.mul(srgb(255, 165, 85), rng.range(20, 50)) : [0, 0, 0];
      B.get('glass').quadF(W(wl, s0 + 0.12, wv0), W(wr, s0 + 0.12, wv0), W(wr, s0 + 0.12, wv1), W(wl, s0 + 0.12, wv1), lc, null);
      const wood = B.get('wood'); const frc = S.frame;
      for (const [a0, a1, b0, b1] of [[wl, wr, wv0, wv0 + 0.05], [wl, wr, wv1 - 0.05, wv1], [wl, wl + 0.05, wv0, wv1], [wr - 0.05, wr, wv0, wv1], [u - 0.025, u + 0.025, wv0, wv1]])
        wood.box(W((a0 + a1) / 2, s0 + 0.09, (b0 + b1) / 2), dir3, UP, n, (a1 - a0) / 2, (b1 - b0) / 2, 0.03, frc);
      // reveal sides
      wood.quadF(W(wl, s0, wv0), W(wl, s0 + 0.12, wv0), W(wl, s0 + 0.12, wv1), W(wl, s0, wv1), S.frame, null);
      wood.quadF(W(wr, s0 + 0.12, wv0), W(wr, s0, wv0), W(wr, s0, wv1), W(wr, s0 + 0.12, wv1), S.frame, null);
      // cheeks
      const sl = B.get('slate'); const sc = mixc(S.slateTint, [0.6, 0.6, 0.62], 0.2);
      const s1 = (yt - eave) / k;
      for (const [uu, sgn] of [[ul, -1], [ur, 1]]) {
        const pts = [W(uu, s0, yb), W(uu, s0, yt), W(uu, s1, yt)];
        const nn = v3.mul(dir3, sgn);
        sl.convex(orient(pts, nn), sc, (p) => [p[0] + p[2], p[1]], nn);
      }
      // dormer roof
      const ov = 0.12; const ye = yt - kd * ov;
      const s3 = (ye - eave) / k;
      for (const sgn of [-1, 1]) {
        const ue = u + sgn * (wd / 2 + ov);
        const pts = [W(ue, s0 - ov, ye), W(u, s0 - ov, yr), W(u, s2, yr), W(ue, s3, ye)];
        const nrm = v3.norm(v3.add(v3.mul(dir3, sgn * kd), [0, 1, 0]));
        sl.convex(orient(pts, nrm), S.slateTint, (p) => [p[0] * dir3[0] + p[2] * dir3[2], p[1] * 1.3 + (p[0] * n[0] + p[2] * n[2]) * 0.4], nrm);
        // underside
        const und = pts.map((p) => [p[0], p[1] - 0.08, p[2]]);
        B.get('wood').convex(orient(und, v3.mul(nrm, -1)), srgb(60, 50, 42), null, v3.mul(nrm, -1));
      }
      B.get('slate').beam(W(u, s0 - ov, yr + 0.03), W(u, s2, yr + 0.03), UP, 0.14, 0.08, mixc(S.slateTint, [0.25, 0.25, 0.27], 0.4));
    }
  }
}

// ---------------------------------------------------------------- Saint-Pierre bell tower (at the DSM maximum)
export function belltower(ctx, B, env, F) {
  const site = ctx.site; const rng = ctx.rng('village-belltower');
  let best = -Infinity, bx = 0, bz = 0;
  for (let x = F.c[0] - 15; x < F.c[0] + 15; x += 0.5) for (let z = F.c[1] - 15; z < F.c[1] + 15; z += 0.5) {
    if (!pointInPoly(x, z, F.P)) continue; const s = site.surfaceAt(x, z); if (s > best) { best = s; bx = x; bz = z; }
  }
  const ax = principalAxis(F.P); const u = [ax.ux, 0, ax.uz], w = [-ax.uz, 0, ax.ux];
  const g = env.ground(bx, bz); const half = 2.3;
  const eave = best - 4.2;
  const stone = B.get('stone'), slate = B.get('slate'), trim = B.get('trim');
  const tint = srgb(240, 232, 220);
  // shaft
  stone.box([bx, (eave + g - 1) / 2, bz], u, UP, w, half, (eave - g + 1) / 2, half, tint, ['ny'], 1);
  // belfry openings (dark louvred) on 4 sides
  for (const [d, s] of [[u, 1], [u, -1], [w, 1], [w, -1]]) {
    const o = v3.mul(d, s * (half + 0.01)); const side = s * 1 > 0 ? (d === u ? w : u) : (d === u ? w : u);
    for (const off of [-0.6, 0.6]) {
      const c = v3.add([bx, eave - 1.4, bz], v3.add(o, v3.mul(side, off)));
      B.get('wood').box(c, side, UP, d, 0.32, 0.8, 0.02, srgb(40, 34, 30));
      trim.box(v3.add(c, [0, 0.95, 0]), side, UP, d, 0.42, 0.12, 0.04, tint.map((x) => x * 0.5));
    }
  }
  // cornice
  trim.box([bx, eave + 0.1, bz], u, UP, w, half + 0.15, 0.12, half + 0.15, tint.map((x) => x * 0.5));
  // pyramid roof with lantern
  const peak = best - 1.0; const r = half + 0.25;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [bx + u[0] * a * r + w[0] * b * r, eave + 0.2, bz + u[2] * a * r + w[2] * b * r]);
  const apex = [bx, peak, bz];
  for (let i = 0; i < 4; i++) {
    const p = corners[i], q = corners[(i + 1) % 4];
    const nrm = v3.norm(v3.cross(v3.sub(q, p), v3.sub(apex, p)));
    const n2 = nrm[1] < 0 ? v3.mul(nrm, -1) : nrm;
    const ed = v3.norm(v3.sub(q, p));
    slate.convex(orient([p, q, apex], n2), srgb(225, 232, 245), (x) => [v3.dot(x, ed), x[1] * 1.4], n2);
  }
  // small lantern + cross
  stone.box([bx, peak + 0.4, bz], u, UP, w, 0.35, 0.45, 0.35, tint, null, 1);
  B.get('metal').box([bx, peak + 1.4, bz], u, UP, w, 0.03, 0.55, 0.03, IRON);
  B.get('metal').box([bx, peak + 1.6, bz], u, UP, w, 0.25, 0.03, 0.03, IRON);
}

// ---------------------------------------------------------------- Chapelle Saint-Aubert rock (DTM has it removed)
export function aubertRock(ctx, B, F, top) {
  const rng = ctx.rng('village-aubert');
  const c = F.c; const site = ctx.site;
  const seg = 28, rings = 9;
  const trim = B.get('trim');
  const noise = (a, t) => Math.sin(a * 3 + 1.3) * 0.5 + Math.sin(a * 7 + t * 4) * 0.3 + Math.sin(a * 13 - t * 6) * 0.15;
  const pts = [];
  const ax = principalAxis(F.P);
  for (let r = 0; r <= rings; r++) {
    const t = r / rings; const ring = [];
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const rx = (ax.u1 - ax.u0) / 2 + 2.2, rz = (ax.v1 - ax.v0) / 2 + 2.0;
      const k = 1 + 0.6 * (1 - t) * (1 - t) + noise(a, t) * 0.12 + (rng.next() - 0.5) * 0.08;
      const lx = Math.cos(a) * rx * k * (t > 0.95 ? 0.92 : 1), lz = Math.sin(a) * rz * k * (t > 0.95 ? 0.92 : 1);
      const x = c[0] + ax.ux * lx - ax.uz * lz, z = c[1] + ax.uz * lx + ax.ux * lz;
      const g = ctx.site.groundAt(x, z);
      const y = (g - 1.0) + (top + 0.05 - (g - 1.0)) * Math.pow(t, 0.8) + (r > 0 && r < rings ? (rng.next() - 0.5) * 0.6 : 0);
      ring.push([x, y, z]);
    }
    pts.push(ring);
  }
  const col = srgb(104, 98, 90);
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = pts[r][s], b = pts[r][(s + 1) % seg], cc = pts[r + 1][(s + 1) % seg], d = pts[r + 1][s];
    const cl = jit(col, rng, 0.12, 0.03);
    trim.quadToward(a, d, cc, b, [a[0] - c[0], 0, a[2] - c[1]], cl, [[s * 0.8, r * 0.8], [s * 0.8, (r + 1) * 0.8], [(s + 1) * 0.8, (r + 1) * 0.8], [(s + 1) * 0.8, r * 0.8]]);
  }
  // flat top cap
  const ring = pts[rings]; const cen = [c[0], top + 0.05, c[1]];
  for (let s = 0; s < seg; s++) trim.triangle(cen, ring[(s + 1) % seg], ring[s], srgb(110, 104, 96));
}

// ---------------------------------------------------------------- cemetery
export function cemetery(ctx, B, env) {
  const area = (ctx.site.osm.areas || []).find((a) => a.t && a.t.amenity === 'grave_yard'); if (!area) return;
  const P = clean(area.pts); const rng = ctx.rng('village-cemetery');
  const ax = principalAxis(P); const u = [ax.ux, ax.uz], w = [-ax.uz, ax.ux];
  const trim = B.get('trim'), metal = B.get('metal'), plant = B.get('plant');
  for (let a = ax.u0 + 1; a < ax.u1 - 1; a += 2.4) for (let b = ax.v0 + 0.8; b < ax.v1 - 0.8; b += 1.15) {
    const x = u[0] * a + w[0] * b, z = u[1] * a + w[1] * b;
    if (!pointInPoly(x, z, P)) continue;
    if (rng.chance(0.18)) continue;
    const g = env.ground(x, z);
    const U3 = [u[0], 0, u[1]], W3 = [w[0], 0, w[1]];
    const c = jit(rng.pick([srgb(120, 116, 110), srgb(90, 88, 86), srgb(140, 132, 120), srgb(60, 60, 62)]), rng, 0.1);
    const yaw = (rng.next() - 0.5) * 0.05;
    // slab
    trim.box([x, g + 0.12, z], U3, UP, W3, 0.95, 0.17, 0.42, c, ['ny']);
    // headstone or cross at the head (towards -u)
    const hx = x - U3[0] * 0.95, hz = z - U3[2] * 0.95;
    const kind = rng.next();
    if (kind < 0.5) trim.box([hx, g + 0.6, hz], U3, UP, W3, 0.07, 0.5, 0.36, jit(c, rng, 0.05), ['ny']);
    else if (kind < 0.8) { trim.box([hx, g + 0.75, hz], U3, UP, W3, 0.06, 0.6, 0.06, c, ['ny']); trim.box([hx, g + 1.05, hz], U3, UP, W3, 0.06, 0.06, 0.28, c); }
    else { metal.box([hx, g + 0.75, hz], U3, UP, W3, 0.02, 0.6, 0.02, IRON); metal.box([hx, g + 1.05, hz], U3, UP, W3, 0.02, 0.02, 0.22, IRON); }
    if (rng.chance(0.35)) plant.box([x + U3[0] * 0.3, g + 0.35, z + U3[2] * 0.3], U3, UP, W3, 0.15, 0.08, 0.15, rng.pick([srgb(200, 40, 50), srgb(230, 220, 200), srgb(60, 100, 40)]));
    void yaw;
  }
}

// ---------------------------------------------------------------- wall lanterns
export function lanterns(ctx, B, list) {
  const rng = ctx.rng('village-lanterns');
  const metal = B.get('metal'), glass = B.get('glass');
  const out = [];
  for (const L of list) {
    const det = ctx.detail(L.x, L.y, L.z);
    const n = [L.o[0], 0, L.o[1]], d = [L.dir[0], 0, L.dir[1]];
    const wall = [L.x + n[0] * L.off, L.y, L.z + n[2] * L.off];
    const arm = 0.75;
    const c = [wall[0] + n[0] * arm, L.y - 0.1, wall[2] + n[2] * arm];
    // bracket
    metal.beam(v3.add(wall, [0, 0.2, 0]), v3.add(c, [0, 0.25, 0]), UP, 0.02, 0.03, IRON);
    metal.beam(v3.add(wall, [0, -0.25, 0]), v3.add(c, [0, 0.2, 0]), UP, 0.015, 0.015, IRON);
    metal.box(v3.add(wall, [0, 0, 0]), d, UP, n, 0.06, 0.18, 0.012, IRON);
    if (det > 0.3) { // wrought-iron scroll in the bracket + collar where the lantern hangs
      let prev = null; const sc0 = v3.add(wall, v3.add(v3.mul(n, arm * 0.45), [0, 0.02, 0]));
      for (let k = 0; k <= 16; k++) { const t = k / 16 * Math.PI * 2.2; const rr = 0.13 * (1 - k / 20); const pt = v3.add(sc0, v3.add(v3.mul(n, Math.cos(t) * rr), [0, Math.sin(t) * rr, 0])); if (prev) metal.beam(prev, pt, d, 0.012, 0.012, IRON); prev = pt; }
      metal.cylinder(v3.add(c, [0, 0.16, 0]), v3.add(c, [0, 0.26, 0]), 0.012, 6, IRON);
      metal.cylinder(v3.add(c, [0, 0.24, 0]), v3.add(c, [0, 0.27, 0]), 0.035, 10, IRON);
    }
    // lantern body: tapered square, glass panes + frame
    const hb = 0.14, ht = 0.21, h = 0.52;
    const y0 = c[1] - h, y1 = c[1];
    const cnr = (s, t, hh, y) => [c[0] + d[0] * s * hh + n[0] * t * hh, y, c[2] + d[2] * s * hh + n[2] * t * hh];
    const sides = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const lc0 = v3.mul(srgb(255, 150, 62), rng.range(900, 1500)); const lc = v3.mul(lc0, 0.45); // cd/m2 (frosted glass)
    for (let i = 0; i < 4; i++) {
      const [s0, t0] = sides[i], [s1, t1] = sides[(i + 1) % 4];
      const p0 = cnr(s0, t0, hb, y0), p1 = cnr(s1, t1, hb, y0), p2 = cnr(s1, t1, ht, y1), p3 = cnr(s0, t0, ht, y1);
      // outward facing: centre to outside
      const nn = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)));
      const out2 = v3.dot(nn, v3.sub(p0, [c[0], p0[1], c[2]])) > 0;
      if (out2) glass.quad(p0, p1, p2, p3, lc, null); else glass.quad(p1, p0, p3, p2, lc, null);
      if (det > 0.2) { metal.beam(p0, p3, UP, 0.024, 0.024, IRON); metal.beam(v3.lerp(p0, p1, 0.5), v3.lerp(p3, p2, 0.5), UP, 0.01, 0.01, IRON); metal.beam(v3.lerp(p0, p3, 0.5), v3.lerp(p1, p2, 0.5), UP, 0.01, 0.01, IRON); }
    }
    if (det > 0.2) {
      for (let i = 0; i < 4; i++) { const [s0, t0] = sides[i], [s1, t1] = sides[(i + 1) % 4]; metal.beam(cnr(s0, t0, hb, y0), cnr(s1, t1, hb, y0), UP, 0.015, 0.015, IRON); metal.beam(cnr(s0, t0, ht, y1), cnr(s1, t1, ht, y1), UP, 0.015, 0.015, IRON); }
    }
    // cap (pyramid) + finial + bottom cup
    const apex = [c[0], y1 + 0.16, c[2]];
    for (let i = 0; i < 4; i++) { const [s0, t0] = sides[i], [s1, t1] = sides[(i + 1) % 4]; const p0 = cnr(s0, t0, ht + 0.03, y1), p1 = cnr(s1, t1, ht + 0.03, y1); const nn = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(apex, p0))); if (nn[1] > 0) metal.triangle(p0, p1, apex, IRON); else metal.triangle(p1, p0, apex, IRON); }
    metal.cylinder(apex, v3.add(apex, [0, 0.08, 0]), 0.015, 6, IRON);
    metal.cylinder([c[0], y0 - 0.06, c[2]], [c[0], y0, c[2]], [0.03, hb], 8, IRON);
    glass.cylinder([c[0], y0 + h * 0.3, c[2]], [c[0], y0 + h * 0.72, c[2]], [0.035, 0.03], 8, v3.mul(lc0, 2.2), true); // bright lamp inside the frosted panes
    out.push({ p: [c[0], y0 + h * 0.5, c[2]], c: lc0 });
  }
  return out;
}
