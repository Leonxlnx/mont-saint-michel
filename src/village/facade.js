// Facades: walls with openings (real holes + reveals), windows, doors, shopfronts, timber framing, cladding,
// shutters, sills, lintels, quoins, signs, awnings, flower boxes, gutters, downpipes, chimneys, dormers.
import * as THREE from 'three';
import { v3, srgb, jit, mixc } from './mesh.js';
import { clipHalf, outward } from './geom.js';

const UP = [0, 1, 0];
const WARM = [srgb(255, 160, 80), srgb(255, 150, 70), srgb(255, 172, 96), srgb(255, 140, 62), srgb(255, 182, 110), srgb(255, 155, 90)];
const LIGHTS = [srgb(255, 170, 90), srgb(255, 150, 70), srgb(255, 190, 120), srgb(255, 160, 100), srgb(250, 200, 150), srgb(255, 135, 60)];
const SHOP_COL = [srgb(110, 30, 28), srgb(40, 62, 50), srgb(32, 44, 70), srgb(70, 40, 30), srgb(30, 30, 32), srgb(120, 90, 40), srgb(85, 25, 45)];
const AWN_COL = [srgb(150, 30, 30), srgb(40, 85, 60), srgb(35, 50, 90), srgb(110, 30, 50), srgb(200, 180, 140), srgb(60, 100, 110)];
const DOOR_COL = [srgb(70, 50, 36), srgb(45, 66, 52), srgb(100, 36, 30), srgb(48, 56, 76), srgb(90, 72, 52), srgb(35, 35, 36)];
const IRON = srgb(22, 22, 24);

function face(b, pts, n, c, uvFn) { b.convex(orientN(pts, n), c, uvFn, n); }
function orientN(P, n) { let s = [0, 0, 0]; for (let i = 1; i < P.length - 1; i++) s = v3.add(s, v3.cross(v3.sub(P[i], P[0]), v3.sub(P[i + 1], P[0]))); return v3.dot(s, n) < 0 ? P.slice().reverse() : P; }

export class Facade {
  constructor(ctx, B, env) {
    this.ctx = ctx; this.B = B; this.env = env; this.site = ctx.site;
    this.lanterns = []; this.signs = 0; this.lit = []; this.shops = []; this.doors = []; this.rng = ctx.rng('village-facade');
  }

  // ------------------------------------------------------------------ wall of one unit edge
  wall(H, e, isFront) {
    const S = H.style, rng = H.rng.fork('w' + e.i), det = H.det;
    const a = e.a, dir = e.dir, o = e.o, L = e.L;
    const base = e.gl - 0.8;
    // top profile along the edge
    const tops = this.topProfile(H, e);
    const poly = [[0, base], [L, base]];
    for (let j = tops.length - 1; j >= 0; j--) poly.push([tops[j][0], tops[j][1]]);
    const topAt = (u) => { for (let j = 0; j < tops.length - 1; j++) if (u >= tops[j][0] - 1e-6 && u <= tops[j + 1][0] + 1e-6) { const t = (u - tops[j][0]) / Math.max(1e-6, tops[j + 1][0] - tops[j][0]); return tops[j][1] + (tops[j + 1][1] - tops[j][1]) * t; } return tops[tops.length - 1][1]; };
    const groundAtU = (u) => { const n = e.gs.length - 1; const f = Math.max(0, Math.min(n, (u / L) * n)); const i = Math.min(n - 1, Math.floor(f)); return e.gs[i] + (e.gs[i + 1] - e.gs[i]) * (f - i); };
    const groundMax = (u0, u1) => { let m = -Infinity; for (let u = u0; u <= u1 + 1e-6; u += Math.max(0.1, (u1 - u0) / 6)) m = Math.max(m, groundAtU(Math.min(u, u1))); return m; };
    const ctxW = { H, e, a, dir, o, L, topAt, groundAtU, groundMax, rng, det, isFront };
    // openings
    const ops = e.party ? [] : this.layout(ctxW);
    // parts: [polygon, offset, material kind]
    const kind = S.kind;
    const clad = !e.party && isFront && (kind === 'timber' || kind === 'shingle') && H.levels.length >= 2;
    const parts = [];
    const wallMat = e.party ? 'stone' : kind === 'render' ? 'render' : S.ashlar ? 'ashlar' : 'stone';
    if (clad) {
      const ys = H.levels[1];
      const lower = clipHalf(poly, 0, 1, ys), upper = clipHalf(poly, 0, -1, -ys);
      if (lower.length >= 3) parts.push({ P: lower, off: 0, mat: wallMat, y0: -Infinity, y1: ys });
      if (upper.length >= 3) parts.push({ P: upper, off: S.jetty, mat: kind === 'timber' ? 'render' : 'shingle', y0: ys, y1: Infinity, upper: true });
      ctxW.ys = ys;
    } else parts.push({ P: poly, off: 0, mat: wallMat, y0: -Infinity, y1: Infinity });
    ctxW.parts = parts;
    const uoff = rng.range(0, 3);
    for (const part of parts) {
      const holes = ops.filter((r) => r.v0 >= part.y0 - 1e-3 && r.v1 <= part.y1 + 1e-3 && (det > 0.22 || r.kind === 'shop'));
      part.holes = holes;
      part.blocks = (part.mat === 'stone' || part.mat === 'ashlar') && this.nearWall(ctxW, part);
      this.wallFace(ctxW, part, holes, uoff);
      if (part.blocks) this.stones(ctxW, part, ops);
      for (const r of ops) if (r.v0 >= part.y0 - 1e-3 && r.v1 <= part.y1 + 1e-3) this.opening(ctxW, part, r, holes.includes(r));
    }
    if (clad) this.jetty(ctxW, parts);
    if (!e.party && det > 0.12) this.dampBase(ctxW, ops);
    if (!e.party && (kind === 'stone' || kind === 'render' || kind === 'chapel') && det > 0.3) this.quoins(ctxW, parts[0]);
    if (!e.party && kind === 'timber' && isFront && parts[1]) this.timbers(ctxW, parts[1], ops);
    if (!e.party && (kind === 'stone' || kind === 'render') && H.levels.length > 2 && rng.chance(0.35) && det > 0.15) this.stringCourse(ctxW, H.levels[1] - 0.12);
    // gutter + downpipe on eave edges
    if (!e.party && !e.isGable && H.roof && det > 0.12) this.gutter(ctxW);
    // lanterns
    if (!e.party && (e.street || e.lane) && L > 2) this.lanternSpot(ctxW);
  }

  // is any part of this wall within ~24 m of the camera path?
  nearWall(W, part) {
    const L = W.L; let y0 = Infinity, y1 = -Infinity; for (const p of part.P) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let u = 0; u <= L; u += Math.max(1, L / 6)) for (const v of [y0 + 1.5, (y0 + y1) / 2, y1]) { const p = this.W3(W, part.off, u, v, 0); if (this.ctx.distToFocus(p[0], p[1], p[2]) < 24) return true; }
    return false;
  }
  // individual irregular granite stones (2-6 cm proud, rounded edges, uneven faces) on a dark mortar bed
  stones(W, part, ops) {
    if (!this.stoneCount) this.stoneCount = 0;
    const { H, rng, L } = W; const S = H.style; const ash = part.mat === 'ashlar';
    const b = this.B.get('blocks'); const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    let y0 = Infinity, y1 = -Infinity; for (const p of part.P) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    y0 = Math.max(y0, part.y0 === -Infinity ? y0 : part.y0); y1 = Math.min(y1, part.y1);
    const gmin = Math.min(...W.e.gs) - 0.2;
    const blocked = (u0, u1, v0, v1) => ops.some((r) => u1 > r.u0 - 0.06 && u0 < r.u1 + 0.06 && v1 > r.v0 - 0.06 && v0 < r.v1 + 0.06);
    const tones = [[0.47, 0.44, 0.39], [0.52, 0.44, 0.34], [0.37, 0.36, 0.34], [0.58, 0.48, 0.33], [0.50, 0.38, 0.28], [0.60, 0.57, 0.51], [0.43, 0.40, 0.36]];
    let y = Math.max(gmin, Math.floor(y0 / 0.3) * 0.3);
    while (y < y1 - 0.05 && this.stoneCount < 30000) {
      const rh = ash ? rng.range(0.3, 0.45) : 0.2 + 0.35 * Math.pow(rng.next(), 1.4);
      let u = -rng.next() * 0.5;
      while (u < L && this.stoneCount < 30000) {
        const w = ash ? rng.range(0.45, 0.85) : 0.18 + 0.67 * Math.pow(rng.next(), 1.3);
        const ua = Math.max(u, 0.02), ub = Math.min(u + w, L - 0.02); u += w;
        if (ub - ua < 0.1) continue;
        const parts = !ash && rng.next() < 0.18 && rh > 0.32 ? [[y, y + rh / 2], [y + rh / 2, y + rh]] : [[y, y + rh]];
        for (const [va0, vb0] of parts) {
          const um = (ua + ub) / 2; const top = Math.min(W.topAt(ua), W.topAt(ub), y1);
          const va = va0 + 0.012, vb = Math.min(vb0 - 0.012, top - 0.03);
          if (vb - va < 0.08 || va < W.groundAtU(um) - 0.15) continue;
          if (blocked(ua, ub, va, vb)) continue;
          const c = this.W3(W, part.off, um, (va + vb) / 2, 0);
          if (this.ctx.distToFocus(c[0], c[1], c[2]) > 20) continue;
          const proud = rng.range(0.02, 0.06);
          const t0 = rng.pick(tones); const k = rng.range(0.8, 1.15);
          const col = [t0[0] * k * S.stoneTint[0], t0[1] * k * S.stoneTint[1], t0[2] * k * S.stoneTint[2]].map((x) => Math.pow(x, 2.2));
          // uneven face: small random tilt of the stone axes
          const tx = (rng.next() - 0.5) * 0.12, ty = (rng.next() - 0.5) * 0.12;
          const az = v3.norm(v3.add(n, v3.add(v3.mul(dir3, tx), [0, ty, 0])));
          const ax = v3.norm(v3.sub(dir3, v3.mul(az, v3.dot(dir3, az)))); const ay = v3.cross(az, ax);
          const hz = (proud + 0.04) / 2; const ctr = v3.add(c, v3.mul(n, proud - hz));
          const hx = (ub - ua) / 2 - 0.006 - rng.next() * 0.008, hy = (vb - va) / 2 - 0.004;
          const dF = this.ctx.distToFocus(c[0], c[1], c[2]);
          if (dF < 9) b.bevelBox(ctr, ax, ay, az, hx, hy, hz, Math.min(0.035, hx * 0.3, hy * 0.3) * (ash ? 0.5 : 1), col, false);
          else b.box(ctr, ax, ay, az, hx, hy, hz, col, ['nz'], 1);
          this.stoneCount++;
        }
      }
      y += rh;
    }
  }

  // dark damp band at the foot of the wall (multiply decal), greener on north faces, interrupted by doors/shops
  dampBase(W, ops) {
    const { e, L, rng } = W; const b = this.B.get('decal'); const n = [W.o[0], 0, W.o[1]];
    const north = W.o[1] < -0.4;
    const bot = north ? [0.62, 0.7, 0.55] : [0.66, 0.64, 0.6];
    const step = 0.5; let hb = rng.range(0.3, 0.6);
    for (let u = 0; u < L - 1e-3; u += step) {
      const u1 = Math.min(L, u + step);
      if (ops.some((r) => (r.kind === 'door' || r.kind === 'shop') && u1 > r.u0 - 0.02 && u < r.u1 + 0.02)) continue;
      const g0 = W.groundAtU(u), g1 = W.groundAtU(u1); const h0 = hb; hb = Math.max(0.25, Math.min(0.7, hb + (rng.next() - 0.5) * 0.12));
      const P = (uu, v) => this.W3(W, 0, uu, v, -0.005);
      const pts = [P(u, g0 - 0.1), P(u1, g1 - 0.1), P(u1, g1 + hb), P(u, g0 + h0)];
      const cs = [bot, bot, [1, 1, 1], [1, 1, 1]];
      const ids = pts.map((p, i) => b.vert(p, n, 0, 0, cs[i]));
      b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]);
    }
  }

  topProfile(H, e) {
    const L = e.L; const ts = [0, 1];
    if (H.roof) {
      const U = H.U, ev = H.roof.eaves;
      const lin = (j) => { const a2 = U[j], b2 = U[(j + 1) % U.length]; const oo = outward(a2, b2); const f = (x, z) => -((x - a2[0]) * oo[0] + (z - a2[1]) * oo[1]); const d0 = f(e.a[0], e.a[1]), d1 = f(e.b[0], e.b[1]); return [d0, d1 - d0]; };
      const Ls = ev.map(lin);
      for (let p = 0; p < Ls.length; p++) for (let q = p + 1; q < Ls.length; q++) { const [a0, a1] = Ls[p], [b0, b1] = Ls[q]; if (Math.abs(a1 - b1) > 1e-9) { const t = (b0 - a0) / (a1 - b1); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); } }
    }
    ts.sort((x, y) => x - y);
    const out = [];
    for (const t of ts) { const x = e.a[0] + (e.b[0] - e.a[0]) * t, z = e.a[1] + (e.b[1] - e.a[1]) * t; let y = H.roofH(x, z); if (!H.roof) y = H.eave + 0.45; out.push([t * L, y]); }
    return out;
  }

  // 2D wall polygon with holes -> triangles in 3D
  wallFace(W, part, holes, uoff) {
    const { a, dir, o, H } = W; const S = H.style;
    const b = this.B.get(part.mat);
    const col = part.blocks ? [0.22, 0.2, 0.18] : (part.mat === 'stone' || part.mat === 'ashlar') ? S.stoneTint : part.mat === 'render' ? S.renderTint : S.shingle;
    const contour = part.P.map((p) => new THREE.Vector2(p[0], p[1]));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    const hs = holes.map((r) => { const h = [new THREE.Vector2(r.u0, r.v0), new THREE.Vector2(r.u1, r.v0), new THREE.Vector2(r.u1, r.v1), new THREE.Vector2(r.u0, r.v1)]; return h; });
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, hs); } catch (err) { tris = THREE.ShapeUtils.triangulateShape(contour, []); hs.length = 0; }
    const all = contour.concat(...hs);
    const n = [o[0], 0, o[1]];
    const sc = part.mat === 'shingle' ? 1.35 : 1;
    const ids = all.map((p) => {
      const P = [a[0] + dir[0] * p.x + o[0] * part.off, p.y, a[1] + dir[1] * p.x + o[1] * part.off];
      return b.vert(P, n, (p.x + uoff) * sc, p.y * sc, col);
    });
    for (const t of tris) {
      // ensure the triangle faces outward
      const A = all[t[0]], Bq = all[t[1]], C = all[t[2]];
      const cr = (Bq.x - A.x) * (C.y - A.y) - (Bq.y - A.y) * (C.x - A.x);
      if (cr < 0) b.tri(ids[t[0]], ids[t[1]], ids[t[2]]); else b.tri(ids[t[0]], ids[t[2]], ids[t[1]]);
    }
  }
  // (u,v,depth) -> world; depth positive = into the wall from the part face
  W3(W, off, u, v, depth) { const { a, dir, o } = W; return [a[0] + dir[0] * u + o[0] * (off - depth), v, a[1] + dir[1] * u + o[1] * (off - depth)]; }

  // ------------------------------------------------------------------ opening layout
  layout(W) {
    const { H, e, L, topAt, groundMax, rng, isFront } = W; const S = H.style;
    const ops = [];
    if (L < 1.3) return ops;
    const lv = H.levels; const eave = H.eave;
    const exposedSide = !(e.street || e.lane || isFront);
    const margin = Math.min(0.75, L * 0.2);
    const avail = L - 2 * margin;
    const nb = Math.max(1, Math.floor(avail / S.bay));
    const sp = avail / nb;
    const centers = []; for (let j = 0; j < nb; j++) centers.push(margin + sp * (j + 0.5) + (rng.next() - 0.5) * 0.12);
    const chapel = S.kind === 'chapel';
    // ground floor
    const g0 = lv[0];
    if (chapel) {
      const c0 = L / 2; const w = 1.2;
      if (isFront) { const gm = groundMax(c0 - w / 2, c0 + w / 2); ops.push({ kind: 'door', u0: c0 - w / 2, u1: c0 + w / 2, v0: gm + 0.02, v1: gm + 2.6, arch: true }); }
      else if (L > 4) for (const c of centers) { const v0 = g0 + 1.6; ops.push({ kind: 'win', u0: c - 0.35, u1: c + 0.35, v0, v1: Math.min(v0 + 2.0, eave - 0.5), arch: true, lit: false }); }
      return ops.filter((r) => r.v1 > r.v0 + 0.5 && r.u0 > 0.15 && r.u1 < L - 0.15);
    }
    const shopFront = isFront && e.street;
    if (shopFront) {
      // one or two shop openings + maybe a house door
      let u = margin * 0.6; const end = L - margin * 0.6;
      while (u < end - 1.4) {
        const w = Math.min(end - u, rng.range(1.8, 3.4));
        if (w < 1.4) break;
        const gm = groundMax(u, u + w);
        const v0 = gm + 0.03, v1 = Math.min(g0 + S.gf - 0.25, (lv[1] ?? eave) - 0.55);
        if (v1 - v0 > 2.0) ops.push({ kind: 'shop', u0: u, u1: u + w, v0, v1, lit: true });
        u += w + rng.range(0.5, 1.0);
        if (rng.chance(0.3) && end - u > 1.2) { const gm2 = groundMax(u, u + 0.95); if ((lv[1] ?? eave) - 0.6 - gm2 > 2.1) ops.push({ kind: 'door', u0: u, u1: u + 0.95, v0: gm2 + 0.03, v1: gm2 + 2.15 }); u += 0.95 + rng.range(0.4, 0.8); }
      }
    } else if (!exposedSide || rng.chance(0.5)) {
      const di = (e.lane || isFront) && rng.chance(0.75) ? Math.floor(rng.next() * nb) : -1;
      centers.forEach((c, j) => {
        if (j === di) { const w = rng.range(0.9, 1.15); const gm = groundMax(c - w / 2, c + w / 2); const top = Math.min(gm + rng.range(2.0, 2.3), (lv[1] ?? eave) - 0.35); if (top - gm > 1.9) ops.push({ kind: 'door', u0: c - w / 2, u1: c + w / 2, v0: gm + 0.03, v1: top, arch: rng.chance(0.25) }); return; }
        if (exposedSide && rng.chance(0.4)) return;
        const w = S.winW * rng.range(0.85, 1.0), v0 = g0 + rng.range(0.95, 1.15), hgt = Math.min(S.winH, (lv[1] ?? eave) - v0 - 0.35);
        const gm = groundMax(c - w / 2, c + w / 2);
        if (v0 - gm > 0.35 && hgt > 0.6) ops.push({ kind: 'win', u0: c - w / 2, u1: c + w / 2, v0, v1: v0 + hgt });
      });
    }
    // upper floors
    for (let li = 1; li < lv.length; li++) {
      const y = lv[li], next = li + 1 < lv.length ? lv[li + 1] : eave;
      centers.forEach((c) => {
        if (exposedSide && rng.chance(0.35)) return;
        const w = S.winW * rng.range(0.92, 1.0);
        const v0 = y + rng.range(0.8, 0.95); let v1 = Math.min(v0 + S.winH * rng.range(0.95, 1.05), next - 0.3);
        if (!e.isGable) v1 = Math.min(v1, eave - 0.3);
        if (v1 - v0 < 0.6) return;
        const gm = groundMax(c - w / 2, c + w / 2);
        if (v0 - gm < 0.4) return;
        if (topAt(c - w / 2) < v1 + 0.25 || topAt(c + w / 2) < v1 + 0.25) return;
        ops.push({ kind: 'win', u0: c - w / 2, u1: c + w / 2, v0, v1, upper: true, li });
      });
    }
    // gable attic
    if (e.isGable) {
      let best = 0, bu = L / 2; for (let u = 0.5; u < L - 0.5; u += 0.25) { const t = topAt(u); if (t > best) { best = t; bu = u; } }
      const v0 = Math.max(eave + 0.15, (lv[lv.length - 1] ?? eave) + 0.8);
      const w = Math.min(0.9, S.winW * 0.85);
      const v1 = Math.min(v0 + 1.1, best - 0.9);
      if (v1 - v0 > 0.55 && topAt(bu - w / 2) > v1 + 0.2 && topAt(bu + w / 2) > v1 + 0.2 && v0 - groundMax(bu - w / 2, bu + w / 2) > 0.5 && !(exposedSide && rng.chance(0.5))) ops.push({ kind: 'win', u0: bu - w / 2, u1: bu + w / 2, v0, v1, upper: true, attic: true });
    }
    return ops.filter((r) => r.u0 > 0.12 && r.u1 < L - 0.12);
  }

  // ------------------------------------------------------------------ opening geometry
  opening(W, part, r, hasHole) {
    const { H, rng, det } = W; const S = H.style;
    const off = part.off;
    const stoneWall = (part.mat === 'stone' || part.mat === 'ashlar') || part.mat === 'render';
    const rd = r.kind === 'shop' ? 0.32 : stoneWall ? (r.kind === 'door' ? 0.38 : 0.3) : 0.14;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2;
    const revealMat = (part.mat === 'stone' || part.mat === 'ashlar') ? 'trim' : part.mat === 'render' ? 'render' : 'wood';
    const revealCol = (part.mat === 'stone' || part.mat === 'ashlar') ? S.stoneTint.map((x) => x * 0.55) : part.mat === 'render' ? S.renderTint : S.timber;
    const B = this.B;
    if (hasHole) {
      const rb = B.get(revealMat);
      face(rb, [P(r.u0, r.v0, 0), P(r.u0, r.v0, rd), P(r.u0, r.v1, rd), P(r.u0, r.v1, 0)], dir3, revealCol, (p) => [p[0] + p[2], p[1]]);
      face(rb, [P(r.u1, r.v0, 0), P(r.u1, r.v0, rd), P(r.u1, r.v1, rd), P(r.u1, r.v1, 0)], v3.mul(dir3, -1), revealCol, (p) => [p[0] + p[2], p[1]]);
      face(rb, [P(r.u0, r.v1, 0), P(r.u1, r.v1, 0), P(r.u1, r.v1, rd), P(r.u0, r.v1, rd)], [0, -1, 0], revealCol, (p) => [p[0], p[2]]);
      face(rb, [P(r.u0, r.v0, 0), P(r.u1, r.v0, 0), P(r.u1, r.v0, rd), P(r.u0, r.v0, rd)], [0, 1, 0], revealCol, (p) => [p[0], p[2]]);
    }
    const depth = hasHole ? rd : -0.015;
    if (r.kind === 'win') this.window(W, part, r, depth, hasHole);
    else if (r.kind === 'door') this.door(W, part, r, depth, hasHole);
    else if (r.kind === 'shop') this.shop(W, part, r, depth, hasHole);
    // stone surrounds
    if ((part.mat === 'stone' || part.mat === 'ashlar') && det > 0.15 && r.kind !== 'shop') {
      const tb = B.get('trim'); const tc = jit(S.stoneTint, rng, 0.08).map((x) => x * 0.52);
      // lintel
      const lh = r.arch ? 0.0 : rng.range(0.2, 0.28);
      if (lh > 0) tb.box(P(um, r.v1 + lh / 2, -0.012), dir3, UP, n, w / 2 + rng.range(0.12, 0.22), lh / 2, 0.03, tc);
      if (r.arch) this.archHead(W, part, r, tc);
      // jamb blocks (dressed) at close range
      if (det > 0.45) {
        let v = r.v0; let alt = 0;
        while (v < r.v1 - 0.05) {
          const bh = Math.min(r.v1 - v, rng.range(0.25, 0.4)); const bw = alt ? 0.18 : 0.3;
          for (const [u, s] of [[r.u0, -1], [r.u1, 1]]) tb.box(P(u + s * bw / 2, v + bh / 2, -0.008), dir3, UP, n, bw / 2, bh / 2 - 0.006, 0.02, jit(tc, rng, 0.06));
          v += bh; alt ^= 1;
        }
      }
    }
    // sill
    if (r.kind === 'win') {
      const sc = (part.mat === 'stone' || part.mat === 'ashlar') || part.mat === 'render' ? S.stoneTint.map((x) => x * 0.55) : S.timber;
      const sb = this.B.get((part.mat === 'stone' || part.mat === 'ashlar') || part.mat === 'render' ? 'trim' : 'wood');
      const sd = (hasHole ? rd * 0.6 : 0) + 0.07;
      sb.box(P(um, r.v0 - 0.04, (hasHole ? rd * 0.6 : 0) / 2 - 0.035 - 0.0), dir3, UP, n, w / 2 + 0.08, 0.04, sd / 2, sc);
    }
  }

  archHead(W, part, r, tc) {
    // segmental / pointed arch voussoirs above the opening (decorative, on the face)
    const tb = this.B.get('trim'); const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const w = r.u1 - r.u0, um = (r.u0 + r.u1) / 2; const R = w / 2 + 0.05; const N = 7;
    for (let i = 0; i < N; i++) {
      const t0 = Math.PI * i / N, t1 = Math.PI * (i + 1) / N; const tm = (t0 + t1) / 2;
      const c = this.W3(W, part.off, um + Math.cos(tm) * (R + 0.12), r.v1 - 0.05 + Math.sin(tm) * (R + 0.12) * 0.6, -0.012);
      const ax = v3.norm([dir3[0] * -Math.sin(tm), Math.cos(tm) * 0.6, dir3[2] * -Math.sin(tm)]);
      const ay = v3.norm(v3.cross(n, ax));
      tb.box(c, ax, ay, n, (R * Math.PI / N) / 2 - 0.01, 0.13, 0.03, jit(tc, this.rng, 0.05));
    }
  }

  // interior room behind a glazed opening: back wall, sides, ceiling, floor (+ curtains / furniture). emit = cd/m2 when lit
  room(W, part, r, gd, opts = {}) {
    const { rng, det } = W; const B = this.B.get('interior');
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const depth = opts.depth ?? rng.range(0.9, 1.8);
    const u0 = r.u0 - 0.25, u1 = r.u1 + 0.25, v0 = r.v0 - 0.9, v1 = r.v1 + 0.35;
    const d0 = gd, d1 = gd + depth;
    const lit = opts.lit; const lc = opts.lc || [1, 0.6, 0.3];
    const room = opts.roomCol || rng.pick([srgb(205, 190, 160), srgb(190, 170, 140), srgb(215, 205, 185), srgb(170, 175, 150), srgb(160, 120, 90), srgb(200, 180, 150)]);
    const em = lit ? (opts.emit ?? rng.range(20, 70)) / 0.3 : 0; // diffuse is dimmed to 0.3, emission compensates
    const tint = (c, k) => [c[0] * lc[0] * k, c[1] * lc[1] * k, c[2] * lc[2] * k];
    const q = (pts, nn, c, e) => { const ids = orientN(pts, nn).map((p) => B.vert(p, nn, p[0] + p[2], p[1], c, e)); B.tri(ids[0], ids[1], ids[2]); B.tri(ids[0], ids[2], ids[3]); };
    const dark = (c, k) => (lit ? tint(c, 0.3 * k) : v3.mul(c, 0.12 * k));
    q([P(u0, v0, d1), P(u1, v0, d1), P(u1, v1, d1), P(u0, v1, d1)], n, dark(room, 1), em * rng.range(0.7, 1));
    q([P(u0, v0, d0), P(u0, v0, d1), P(u0, v1, d1), P(u0, v1, d0)], dir3, dark(room, 0.85), em * 0.6);
    q([P(u1, v0, d0), P(u1, v0, d1), P(u1, v1, d1), P(u1, v1, d0)], v3.mul(dir3, -1), dark(room, 0.85), em * 0.6);
    q([P(u0, v1, d0), P(u1, v1, d0), P(u1, v1, d1), P(u0, v1, d1)], [0, -1, 0], dark(srgb(225, 220, 205), 1), em * 0.9);
    q([P(u0, v0, d0), P(u1, v0, d0), P(u1, v0, d1), P(u0, v0, d1)], UP, dark(srgb(110, 80, 60), 1), em * 0.25);
    if (det > 0.35 && !opts.shop && rng.chance(0.5)) {
      const ib = this.B.get('interior'); const fu = rng.range(u0 + 0.3, u1 - 0.3); const before = ib.vc;
      ib.box(P(fu, v0 + 0.45, d1 - 0.3), dir3, UP, n, rng.range(0.25, 0.5), 0.45, 0.25, dark(srgb(90, 60, 40), 0.8), null, 1);
      for (let k = before; k < ib.vc; k++) ib.ao[k] = em * 0.3;
    }
    // curtains (backlit when lit)
    if (det > 0.2 && (opts.curtains ?? rng.chance(lit ? 0.55 : 0.4))) {
      const cc = rng.pick([srgb(235, 228, 210), srgb(220, 200, 160), srgb(190, 70, 55), srgb(200, 185, 150), srgb(240, 240, 235)]);
      const w = r.u1 - r.u0; const half = rng.chance(0.3);
      for (const s of [-1, 1]) {
        const cw = half ? w * 0.5 : w * rng.range(0.18, 0.3);
        const cu0 = s < 0 ? r.u0 : r.u1 - cw, cu1 = cu0 + cw;
        q([P(cu0, r.v0, gd + 0.06), P(cu1, r.v0, gd + 0.06), P(cu1, r.v1, gd + 0.06), P(cu0, r.v1, gd + 0.06)], n, lit ? tint(cc, 0.3) : v3.mul(cc, 0.3), em * 0.5);
        if (half) break;
      }
    }
  }

  glassPane(W, part, u0, v0, u1, v1, gd) {
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const g = this.B.get('glassT'); const n = [W.o[0], 0, W.o[1]];
    face(g, [P(u0, v0, gd), P(u1, v0, gd), P(u1, v1, gd), P(u0, v1, gd)], n, [1, 1, 1], (p) => [p[0] + p[2], p[1]]);
  }

  window(W, part, r, depth, hole) {
    const { H, rng, det } = W; const S = H.style; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2, vm = (r.v0 + r.v1) / 2;
    const lit = rng.chance(r.attic ? 0.25 : 0.38);
    const lc = rng.pick(WARM);
    const gd = hole ? depth - 0.04 : -0.012;
    if (hole) { this.room(W, part, r, gd + 0.02, { lit, lc }); this.glassPane(W, part, r.u0, r.v0, r.u1, r.v1, gd); }
    else {
      const lcol = lit ? v3.mul(lc, rng.range(20, 60)) : [0, 0, 0];
      B.get('glass').quadF(P(r.u0, r.v0, gd), P(r.u1, r.v0, gd), P(r.u1, r.v1, gd), P(r.u0, r.v1, gd), lcol, null);
    }
    if (lit) this.lit.push({ p: P(um, vm, gd - 0.3), c: lc, kind: 'win' });
    const fb = B.get('wood'); const fc = S.frame; const ft = 0.055, fz = 0.03;
    const fd = gd - 0.025;
    if (det > 0.08) {
      fb.box(P(um, r.v1 - ft / 2, fd), dir3, UP, n, w / 2, ft / 2, fz, fc);
      fb.box(P(um, r.v0 + ft / 2, fd), dir3, UP, n, w / 2, ft / 2, fz, fc);
      fb.box(P(r.u0 + ft / 2, vm, fd), dir3, UP, n, ft / 2, h / 2, fz, fc);
      fb.box(P(r.u1 - ft / 2, vm, fd), dir3, UP, n, ft / 2, h / 2, fz, fc);
    }
    if (det > 0.2 && w > 0.55) fb.box(P(um, vm, fd + 0.005), dir3, UP, n, 0.035, h / 2 - ft, fz * 0.8, fc);
    if (det > 0.4) {
      const rows = Math.max(2, Math.round(h / rng.range(0.3, 0.4)));
      for (let k = 1; k < rows; k++) { const v = r.v0 + ft + (h - 2 * ft) * k / rows; fb.box(P(um, v, fd + 0.012), dir3, UP, n, w / 2 - ft, 0.012, 0.012, fc); }
      if (w > 0.9 && rng.chance(0.4)) for (const s of [-1, 1]) fb.box(P(um + s * w / 4, vm, fd + 0.012), dir3, UP, n, 0.012, h / 2 - ft, 0.012, fc);
    }
    if (S.shutters && det > 0.1 && (r.upper || W.rng.chance(0.5)) && !r.attic) {
      const sw = w / 2 + 0.02; const sc = jit(S.shutters, rng, 0.08);
      if (r.u0 - sw - 0.05 > 0.08 && r.u1 + sw + 0.05 < W.L - 0.08) {
        const sb = B.get('wood');
        for (const s of [-1, 1]) {
          const cu = s < 0 ? r.u0 - 0.03 - sw / 2 : r.u1 + 0.03 + sw / 2;
          sb.box(P(cu, vm, -0.025), dir3, UP, n, sw / 2, h / 2 + 0.03, 0.018, sc);
          if (det > 0.45) for (const v of [r.v0 + 0.15, r.v1 - 0.15]) sb.box(P(cu, v, -0.048), dir3, UP, n, sw / 2 - 0.02, 0.045, 0.008, v3.mul(sc, 0.9));
          if (det > 0.5) this.B.get('metal').box(P(s < 0 ? r.u0 - 0.06 : r.u1 + 0.06, r.v0 + 0.2, -0.05), dir3, UP, n, 0.04, 0.012, 0.01, IRON);
        }
      }
    }
    if (det > 0.15 && part.mat !== 'shingle') this.streak(W, part, um, r.v0 - 0.08, w + 0.1, rng.range(0.8, 2.2));
    if (S.flowers && r.upper && det > 0.12 && rng.chance(0.55) && !r.attic) {
      const bb = B.get('wood'); const bc = rng.pick([srgb(150, 60, 40), srgb(60, 70, 50), srgb(120, 100, 80)]);
      bb.box(P(um, r.v0 + 0.08, -0.17), dir3, UP, n, w / 2 + 0.02, 0.09, 0.1, bc);
      const pb = B.get('plant'); const leaf = srgb(48, 80, 36); const fl = rng.pick([srgb(200, 30, 40), srgb(230, 90, 140), srgb(240, 240, 235), srgb(220, 60, 40), srgb(160, 60, 160)]);
      const nn = det > 0.45 ? Math.round(w * 10) : Math.round(w * 3);
      for (let k = 0; k < nn; k++) {
        const u = r.u0 + (k + 0.5) / nn * w + (rng.next() - 0.5) * 0.05; const rr = det > 0.45 ? rng.range(0.05, 0.09) : 0.12;
        const c = P(u, r.v0 + 0.2 + rng.range(0, 0.08), -0.17 + (rng.next() - 0.5) * 0.12);
        pb.box(c, dir3, UP, n, rr, rr * 0.8, rr, rng.chance(0.55) ? fl : leaf);
        if (det > 0.45 && rng.chance(0.6)) pb.box(v3.add(c, [0, -0.12, 0]), dir3, UP, n, rr * 0.6, 0.1, rr * 0.5, leaf);
      }
    }
  }

  // multiply-blended dark streak decal on the wall face (top at v, length len)
  streak(W, part, u, v, w, len) {
    const b = this.B.get('decal'); const rng = W.rng;
    const P = (uu, vv) => this.W3(W, part.off, uu, vv, -0.004);
    const cols = 3; const n = [W.o[0], 0, W.o[1]];
    for (let k = 0; k < cols; k++) {
      const a0 = u - w / 2 + (w * k) / cols, a1 = a0 + w / cols; const L = len * rng.range(0.5, 1.1);
      const top = rng.range(0.7, 0.85);
      const pts = [P(a0, v), P(a1, v), P(a1 + 0.02, v - L), P(a0 - 0.02, v - L)];
      const cs = [top, top, 1, 1];
      const ids = pts.map((p, i) => b.vert(p, n, 0, 0, [cs[i], cs[i] * 0.995, cs[i] * 0.985]));
      b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]);
    }
  }

  door(W, part, r, depth, hole) {
    const { H, rng, det } = W; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2, vm = (r.v0 + r.v1) / 2;
    const dc = jit(rng.pick(DOOR_COL), rng, 0.08);
    const db = B.get('wood');
    const d = depth - 0.04;
    const glazed = det > 0.3 && rng.chance(0.45);
    const gv0 = r.v0 + h * 0.58, gv1 = r.v1 - 0.14;
    if (glazed) {
      db.quadF(P(r.u0, r.v0, d), P(r.u1, r.v0, d), P(r.u1, gv0, d), P(r.u0, gv0, d), dc, [[r.u0, r.v0], [r.u1, r.v0], [r.u1, gv0], [r.u0, gv0]]);
      db.quadF(P(r.u0, gv1, d), P(r.u1, gv1, d), P(r.u1, r.v1, d), P(r.u0, r.v1, d), dc, [[r.u0, gv1], [r.u1, gv1], [r.u1, r.v1], [r.u0, r.v1]]);
      db.quadF(P(r.u0, gv0, d), P(r.u0 + 0.14, gv0, d), P(r.u0 + 0.14, gv1, d), P(r.u0, gv1, d), dc, null);
      db.quadF(P(r.u1 - 0.14, gv0, d), P(r.u1, gv0, d), P(r.u1, gv1, d), P(r.u1 - 0.14, gv1, d), dc, null);
      this.room(W, part, { u0: r.u0 + 0.14, u1: r.u1 - 0.14, v0: gv0, v1: gv1 }, d + 0.02, { lit: rng.chance(0.5), lc: rng.pick(WARM), depth: 1.5, curtains: false });
      this.glassPane(W, part, r.u0 + 0.14, gv0, r.u1 - 0.14, gv1, d - 0.005);
    } else db.quadF(P(r.u0, r.v0, d), P(r.u1, r.v0, d), P(r.u1, r.v1, d), P(r.u0, r.v1, d), dc, [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]]);
    if (det > 0.3) {
      db.box(P(um, r.v1 - 0.04, d - 0.02), dir3, UP, n, w / 2, 0.04, 0.03, v3.mul(dc, 0.8));
      for (const s of [-1, 1]) db.box(P(um + s * (w / 2 - 0.04), vm, d - 0.02), dir3, UP, n, 0.04, h / 2, 0.03, v3.mul(dc, 0.8));
      if (!glazed) for (const v of [r.v0 + h * 0.3, r.v0 + h * 0.7]) db.box(P(um, v, d - 0.015), dir3, UP, n, w / 2 - 0.08, 0.05, 0.015, v3.mul(dc, 0.9));
      else db.box(P(um, (gv0 + gv1) / 2, d - 0.015), dir3, UP, n, 0.02, (gv1 - gv0) / 2, 0.015, v3.mul(dc, 0.85));
      B.get('metal').box(P(r.u1 - 0.12, r.v0 + 1.0, d - 0.04), dir3, UP, n, 0.015, 0.07, 0.02, srgb(60, 50, 30));
    }
    B.get('trim').bevelBox(P(um, r.v0 - 0.08, depth / 2 - 0.1), dir3, UP, n, w / 2 + 0.14, 0.1, depth / 2 + 0.12, 0.015, jit(srgb(118, 114, 108), rng, 0.08));
    this.doors.push({ W, part, r, H, n: [W.o[0], W.o[1]], dir: [W.dir[0], W.dir[1]], base: this.W3(W, part.off, um, r.v0, 0) });
  }

  shop(W, part, r, depth, hole) {
    const { H, rng, det } = W; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2;
    const sc = jit(rng.pick(SHOP_COL), rng, 0.08);
    const wood = B.get('wood');
    const d = Math.max(0.05, depth - 0.06);
    const riser = 0.55; const doorW = w > 2.2 ? 0.95 : 0;
    const lit = rng.chance(0.85); const lc = rng.pick(WARM);
    if (hole) {
      const bk = rng.range(1.8, 3.0);
      this.room(W, part, r, d + 0.03, { lit, lc, depth: bk, emit: rng.range(45, 110), shop: true, curtains: false, roomCol: rng.pick([srgb(220, 205, 175), srgb(200, 180, 150), srgb(235, 225, 205), srgb(170, 130, 95)]) });
      if (det > 0.3) {
        const gb = B.get("interior"); const em = lit ? 90 : 0;
        const shelfD = d + bk - 0.25;
        for (let s = 0; s < 4; s++) {
          const v = r.v0 + 0.55 + s * 0.48; if (v > r.v1 + 0.2) break;
          let k0 = gb.vc;
          gb.box(P(um, v, shelfD), dir3, UP, n, w / 2 + 0.2, 0.02, 0.2, lit ? srgb(140, 100, 70) : srgb(40, 30, 22), null, 1);
          for (let u = r.u0 - 0.1; u < r.u1 + 0.1; u += rng.range(0.1, 0.24)) {
            const gc = rng.pick([srgb(200, 40, 40), srgb(40, 80, 160), srgb(230, 200, 60), srgb(240, 240, 230), srgb(60, 140, 80), srgb(150, 90, 50), srgb(90, 140, 190), srgb(220, 120, 160)]);
            const gh = rng.range(0.05, 0.14);
            gb.box(P(u, v + 0.02 + gh, shelfD), dir3, UP, n, rng.range(0.03, 0.06), gh, rng.range(0.04, 0.08), lit ? v3.mul(gc, 0.8) : v3.mul(gc, 0.3), null, 1);
          }
          for (let k = k0; k < gb.vc; k++) gb.ao[k] = em * rng.range(0.5, 1);
        }
        const tb = gb.vc;
        gb.box(P(um + doorW / 2, r.v0 + 0.75, d + 0.45), dir3, UP, n, Math.max(0.1, (w - doorW) / 2 - 0.15), 0.03, 0.25, lit ? srgb(150, 110, 80) : srgb(40, 30, 22), null, 1);
        for (let u = r.u0 + doorW + 0.15; u < r.u1 - 0.15; u += rng.range(0.15, 0.3)) { const gc = rng.pick([srgb(200, 60, 50), srgb(60, 90, 160), srgb(240, 230, 210), srgb(200, 170, 60)]); gb.box(P(u, r.v0 + 0.85, d + 0.45 + rng.range(-0.1, 0.1)), dir3, UP, n, rng.range(0.04, 0.08), rng.range(0.03, 0.1), rng.range(0.04, 0.08), lit ? gc : v3.mul(gc, 0.3), null, 1); }
        for (let k = tb; k < gb.vc; k++) gb.ao[k] = em;
      }
      if (lit) this.lit.push({ p: P(um, r.v0 + h * 0.6, d - 0.6), c: lc, kind: 'shop', strong: true });
    }
    wood.box(P(um + doorW / 2, r.v0 + riser / 2, d + 0.03), dir3, UP, n, (w - doorW) / 2, riser / 2, 0.04, sc);
    if (hole) this.glassPane(W, part, r.u0 + doorW, r.v0 + riser, r.u1, r.v1, d + 0.02);
    else B.get('glass').quadF(P(r.u0, r.v0 + riser, -0.01), P(r.u1, r.v0 + riser, -0.01), P(r.u1, r.v1, -0.01), P(r.u0, r.v1, -0.01), lit ? v3.mul(lc, 120) : [0, 0, 0], null);
    if (doorW) {
      if (hole) this.glassPane(W, part, r.u0 + 0.08, r.v0 + 0.15, r.u0 + doorW - 0.08, r.v1 - 0.5, d + 0.06);
      wood.box(P(r.u0 + doorW, (r.v0 + r.v1) / 2, d), dir3, UP, n, 0.05, h / 2, 0.05, sc);
      for (const v of [r.v0 + 0.08, r.v1 - 0.46]) wood.box(P(r.u0 + doorW / 2, v, d + 0.06), dir3, UP, n, doorW / 2, 0.07, 0.03, sc);
    }
    const nm = Math.max(1, Math.round((w - doorW) / 0.9));
    for (let k = 0; k <= nm; k++) wood.box(P(r.u0 + doorW + (w - doorW) * k / nm, (r.v0 + riser + r.v1) / 2, d), dir3, UP, n, 0.035, (h - riser) / 2, 0.045, sc);
    wood.box(P(um, r.v1 - 0.45, d), dir3, UP, n, w / 2, 0.035, 0.045, sc);
    const fh = 0.42;
    wood.box(P(um, r.v1 + fh / 2, -0.06), dir3, UP, n, w / 2 + 0.18, fh / 2, 0.06, sc);
    wood.box(P(um, r.v1 + fh + 0.03, -0.09), dir3, UP, n, w / 2 + 0.24, 0.04, 0.09, v3.mul(sc, 0.8));
    for (const s of [-1, 1]) wood.box(P(um + s * (w / 2 + 0.1), (r.v0 + r.v1) / 2, -0.05), dir3, UP, n, 0.1, h / 2, 0.05, sc);
    if (det > 0.3) B.get('trim').box(P(um, r.v1 + fh / 2, -0.122), dir3, UP, n, w * rng.range(0.25, 0.4), 0.07, 0.004, rng.pick([srgb(220, 190, 110), srgb(235, 230, 215)]));
    let awn = 0;
    if (rng.chance(0.55)) {
      const fb = B.get('fabric'); const ac = jit(rng.pick(AWN_COL), rng, 0.06);
      const y0 = r.v1 + fh + 0.12, out = rng.range(0.8, 1.3), drop = out * rng.range(0.45, 0.7);
      const A0 = P(r.u0 - 0.1, y0, -0.12), A1 = P(r.u1 + 0.1, y0, -0.12), F0 = P(r.u0 - 0.1, y0 - drop, -0.12 - out), F1 = P(r.u1 + 0.1, y0 - drop, -0.12 - out);
      fb.quad(F0, F1, A1, A0, ac, null);
      const segs = Math.max(2, Math.round((w + 0.2) / 0.25));
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = (k + 1) / segs; const p0 = v3.lerp(F0, F1, t0), p1 = v3.lerp(F0, F1, t1);
        const dp = 0.22; const pm = v3.lerp(p0, p1, 0.5);
        fb.quad(v3.add(p0, [0, -dp * 0.75, 0]), v3.add(p1, [0, -dp * 0.75, 0]), p1, p0, v3.mul(ac, 0.92), null);
        fb.triangle(v3.add(p0, [0, -dp * 0.75, 0]), v3.add(pm, [0, -dp, 0]), v3.add(p1, [0, -dp * 0.75, 0]), v3.mul(ac, 0.92));
      }
      if (det > 0.3) for (const s of [0, 1]) { const u = s ? r.u1 + 0.05 : r.u0 - 0.05; this.B.get('metal').beam(P(u, y0 - drop * 0.9, -0.05), P(u, y0 - drop, -0.1 - out), UP, 0.02, 0.02, IRON); }
      awn = out;
    }
    if (rng.chance(0.75) && det > 0.08) this.sign(W, part, um + (rng.next() - 0.5) * w * 0.6, r.v1 + fh + rng.range(0.9, 1.4));
    this.shops.push({ W, part, r, H, n: [W.o[0], W.o[1]], dir: [W.dir[0], W.dir[1]], doorW, awn, lit, base: this.W3(W, part.off, um, r.v0, 0), w });
  }
  sign(W, part, u, v) {
    const { rng, det } = W; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (uu, vv, d) => this.W3(W, part.off, uu, vv, d);
    const out = rng.range(0.8, 1.15);
    const metal = B.get('metal');
    // bracket: top bar + diagonal strut + scrolls
    metal.beam(P(u, v, 0), P(u, v, -out), UP, 0.025, 0.035, IRON);
    metal.beam(P(u, v - 0.55, 0), P(u, v, -out * 0.75), UP, 0.02, 0.02, IRON);
    metal.box(P(u, v, 0.0), dir3, UP, n, 0.06, 0.12, 0.015, IRON);
    if (det > 0.35) {
      // scroll: spiral of short segments in the bracket plane
      let prev = null; const cx = -out * 0.45, cy = v - 0.18;
      for (let k = 0; k <= 14; k++) {
        const t = k / 14 * Math.PI * 2.4; const rr = 0.16 * (1 - k / 18);
        const pt = P(u, cy + Math.sin(t) * rr, cx + Math.cos(t) * rr);
        if (prev) metal.beam(prev, pt, dir3, 0.012, 0.012, IRON);
        prev = pt;
      }
    }
    // plate
    const pw = rng.range(0.45, 0.7), ph = rng.range(0.45, 0.7);
    const pc = jit(rng.pick([srgb(30, 40, 70), srgb(120, 30, 30), srgb(40, 70, 50), srgb(200, 170, 90), srgb(230, 225, 210), srgb(20, 20, 22)]), rng, 0.06);
    const cy = v - 0.1 - ph / 2;
    const cz = -out * 0.6;
    const shape = rng.pick(['disc', 'disc', 'rect', 'rect', 'shield', 'oval', 'flag']);
    const wb = B.get('wood');
    if (shape === 'disc' || shape === 'oval') {
      const seg = det > 0.4 ? 18 : 8; const c0 = P(u, cy, cz);
      const before = wb.vc;
      wb.cylinder(v3.add(c0, v3.mul(dir3, -0.02)), v3.add(c0, v3.mul(dir3, 0.02)), pw / 2, seg, pc, true);
      if (shape === 'oval') for (let k = before; k < wb.vc; k++) wb.p[k * 3 + 1] = cy + (wb.p[k * 3 + 1] - cy) * 1.35;
      if (det > 0.35) metal.cylinder(v3.add(c0, v3.mul(dir3, -0.025)), v3.add(c0, v3.mul(dir3, 0.025)), [pw / 2 + 0.02, pw / 2 + 0.02], seg, IRON, false);
    } else if (shape === 'shield') {
      const c0 = P(u, cy, cz); const pts = [[-0.5, 0.5], [0.5, 0.5], [0.5, 0.0], [0.0, -0.55], [-0.5, 0.0]];
      for (const s2 of [-1, 1]) {
        const P3 = pts.map(([a, b]) => v3.add(c0, v3.add(v3.add(v3.mul(n, a * pw), [0, b * ph, 0]), v3.mul(dir3, s2 * 0.02))));
        wb.convex(orientN(P3, v3.mul(dir3, s2)), pc, (q) => [q[0] + q[2], q[1]], v3.mul(dir3, s2));
      }
      wb.box(v3.add(c0, [0, ph * 0.5, 0]), n, UP, dir3, pw / 2 + 0.02, 0.03, 0.025, v3.mul(pc, 0.7));
    } else if (shape === 'flag') { // hanging banner
      const fb2 = B.get('fabric'); const c0 = P(u, cy, cz);
      const A0 = v3.add(c0, [0, ph / 2, 0]), A1 = v3.add(A0, v3.mul(n, -pw)), F1 = v3.add(A1, [0, -ph * 1.6, 0]), F0 = v3.add(A0, [0, -ph * 1.8, 0]);
      fb2.quad(A0, A1, F1, F0, pc, null);
      metal.beam(v3.add(A0, [0, 0.02, 0]), v3.add(A1, [0, 0.02, 0]), UP, 0.015, 0.015, IRON);
    } else wb.box(P(u, cy, cz), n, UP, dir3, pw / 2, ph / 2, 0.02, pc);
    // hanging rings
    for (const s of [-1, 1]) metal.beam(P(u, v, cz + s * pw * 0.3), P(u, cy + ph / 2, cz + s * pw * 0.3), UP, 0.01, 0.01, IRON);
    // pictogram: contrasting shape on both faces
    if (det > 0.2) {
      const ic = rng.pick([srgb(230, 200, 100), srgb(240, 235, 220), srgb(180, 40, 30), srgb(20, 20, 20)]);
      const shape = rng.int(0, 3);
      for (const s of [-1, 1]) {
        const off = v3.mul(dir3, s * 0.024);
        const c0 = v3.add(P(u, cy, cz), off);
        if (shape === 0) { // key
          metal.beam(v3.add(c0, v3.mul(n, -pw * 0.25)), v3.add(c0, v3.mul(n, pw * 0.25)), UP, 0.004, 0.05, ic);
          metal.cylinder(v3.add(c0, v3.add(v3.mul(n, -pw * 0.28), v3.mul(dir3, -0.003))), v3.add(c0, v3.add(v3.mul(n, -pw * 0.28), v3.mul(dir3, 0.003))), 0.08, 10, ic);
        } else if (shape === 1) { // goblet
          metal.cylinder(v3.add(c0, [0, -ph * 0.3, 0]), v3.add(c0, [0, ph * 0.05, 0]), [0.02, 0.02], 6, ic);
          metal.cylinder(v3.add(c0, [0, ph * 0.05, 0]), v3.add(c0, [0, ph * 0.3, 0]), [0.03, 0.12], 8, ic);
        } else if (shape === 2) { // fish
          metal.box(c0, n, UP, dir3, pw * 0.26, ph * 0.1, 0.004, ic);
          metal.triangle(v3.add(c0, v3.mul(n, pw * 0.22)), v3.add(c0, v3.add(v3.mul(n, pw * 0.36), [0, ph * 0.13, 0])), v3.add(c0, v3.add(v3.mul(n, pw * 0.36), [0, -ph * 0.13, 0])), ic);
        } else { // star/cross
          metal.box(c0, n, UP, dir3, pw * 0.28, 0.03, 0.004, ic); metal.box(c0, n, UP, dir3, 0.03, ph * 0.28, 0.004, ic);
        }
      }
    }
    this.signs++;
  }

  // ------------------------------------------------------------------ jetty (overhang between ground floor and cladding)
  jetty(W, parts) {
    const { H, rng, det, L } = W; const S = H.style; const B = this.B;
    const up = parts[1]; if (!up || S.jetty < 0.02) return;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const ys = W.ys, j = S.jetty;
    const P = (u, v, d) => this.W3(W, 0, u, v, d);
    const wood = B.get('wood'); const tc = S.timber;
    // soffit
    face(wood, [P(0, ys, 0), P(L, ys, 0), P(L, ys, -j), P(0, ys, -j)], [0, -1, 0], v3.mul(tc, 0.8), (p) => [p[0], p[2]]);
    // end caps
    const mat = up.mat === 'render' ? 'render' : 'shingle';
    const cb = B.get(mat); const cc = mat === 'render' ? S.renderTint : S.shingle;
    for (const [u, s] of [[0, -1], [L, 1]]) {
      const top = W.topAt(u);
      if (top > ys + 0.1) face(cb, [P(u, ys, 0), P(u, ys, -j), P(u, top, -j), P(u, top, 0)], v3.mul(dir3, s), cc, (p) => [p[0] + p[2], p[1]]);
    }
    // sill beam and corbels
    wood.box(P(L / 2, ys + 0.1, -j - 0.0), dir3, UP, n, L / 2, 0.11, 0.07, tc);
    if (det > 0.15) {
      const nc = Math.max(2, Math.round(L / 0.75));
      for (let k = 0; k <= nc; k++) {
        const u = 0.1 + (L - 0.2) * k / nc;
        // sloped corbel: two boxes stepped
        wood.box(P(u, ys - 0.12, -j * 0.5), dir3, UP, n, 0.07, 0.11, j * 0.5, v3.mul(tc, 0.9));
        if (det > 0.35) wood.box(P(u, ys - 0.3, -j * 0.25), dir3, UP, n, 0.06, 0.08, j * 0.25, v3.mul(tc, 0.85));
      }
    }
  }

  // ------------------------------------------------------------------ half-timbering on the upper part
  timbers(W, part, ops) {
    const { H, rng, det, L } = W; const S = H.style; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const off = part.off; const P = (u, v, d) => this.W3(W, off, u, v, d);
    const wood = B.get('wood'); const tc = S.timber; const t = 0.085, pz = 0.055;
    const lv = H.levels; const ys = W.ys;
    const bands = [];
    for (let li = 1; li < lv.length; li++) bands.push([lv[li], li + 1 < lv.length ? lv[li + 1] : H.eave]);
    // gable band(s) above the eave
    let topMax = 0; for (let u = 0; u <= L; u += 0.25) topMax = Math.max(topMax, W.topAt(u));
    if (topMax > H.eave + 0.6) bands.push([H.eave, topMax]);
    const win = ops.filter((r) => r.v0 >= ys - 1e-3);
    const tcj = () => jit(tc, rng, 0.06, 0.01);
    const studSp = rng.range(0.42, 0.62);
    const braced = rng.chance(0.6);
    for (const [b0, b1] of bands) {
      // horizontal plates where the wall exists
      const span = (y) => { let ua = null, ub = null; for (let u = 0; u <= L + 1e-6; u += 0.05) if (W.topAt(Math.min(u, L)) >= y + 0.05) { if (ua === null) ua = u; ub = Math.min(u, L); } return ua === null ? null : [ua, ub]; };
      const s0 = span(b0 + 0.09); if (!s0) continue;
      wood.box(P((s0[0] + s0[1]) / 2, b0 + 0.09, -pz), dir3, UP, n, (s0[1] - s0[0]) / 2, 0.09, pz + 0.01, tcj());
      // rails at window sill / lintel heights of this band
      const bw = win.filter((r) => r.v0 >= b0 && r.v1 <= b1 + 0.01);
      const rails = new Set();
      for (const r of bw) { rails.add(+(r.v0 - 0.06).toFixed(2)); rails.add(+(r.v1 + 0.06).toFixed(2)); }
      if (!bw.length && b1 - b0 > 1.2 && b0 < H.eave - 0.1) rails.add(+(b0 + (b1 - b0) * 0.45).toFixed(2));
      for (const y of rails) { const s = span(y + 0.06); if (!s) continue; wood.box(P((s[0] + s[1]) / 2, y, -pz), dir3, UP, n, (s[1] - s[0]) / 2, 0.06, pz, tcj()); }
      // posts: window jambs, corners, studs
      const posts = new Set([0.08, L - 0.08]);
      for (const r of bw) { posts.add(+(r.u0 - 0.06).toFixed(2)); posts.add(+(r.u1 + 0.06).toFixed(2)); }
      const blocked = (u, y) => bw.some((r) => u > r.u0 - 0.05 && u < r.u1 + 0.05 && y > r.v0 - 0.08 && y < r.v1 + 0.08);
      if (det > 0.12) for (let u = studSp; u < L - 0.1; u += studSp) posts.add(+u.toFixed(2));
      const sorted = [...posts].sort((x, y) => x - y);
      for (const u of sorted) {
        const top = Math.min(b1, W.topAt(u) - 0.08);
        if (top < b0 + 0.3) continue;
        // split around windows
        let y = b0 + 0.18; const segs = [];
        const cuts = bw.filter((r) => u > r.u0 - 0.05 && u < r.u1 + 0.05);
        if (cuts.length) { for (const r of cuts) { if (r.v0 - 0.12 > y + 0.1) segs.push([y, r.v0 - 0.12]); y = r.v1 + 0.12; } }
        if (top > y + 0.1) segs.push([y, top]);
        for (const [y0, y1] of segs) wood.box(P(u, (y0 + y1) / 2, -pz * 0.8), dir3, UP, n, t / 2, (y1 - y0) / 2, pz * 0.8, tcj());
      }
      // braces in panels below sill rails
      if (braced && det > 0.2) {
        for (let k = 0; k < sorted.length - 1; k++) {
          const ua = sorted[k], ub = sorted[k + 1]; if (ub - ua < 0.35 || ub - ua > 1.4) continue;
          const ya = b0 + 0.2, yb = Math.min(b1 - 0.1, ...[...rails].filter((y) => y > ya + 0.4));
          if (!isFinite(yb) || yb - ya < 0.4 || blocked((ua + ub) / 2, (ya + yb) / 2)) continue;
          if (W.topAt(ua) < yb + 0.1 || W.topAt(ub) < yb + 0.1) continue;
          if (rng.chance(0.45)) {
            const p0 = P(ua + 0.04, ya, -pz * 0.7), p1 = P(ub - 0.04, yb, -pz * 0.7);
            wood.beam(p0, p1, n, pz * 1.4, t * 0.9, tcj());
            if (rng.chance(0.35)) wood.beam(P(ub - 0.04, ya, -pz * 0.7), P(ua + 0.04, yb, -pz * 0.7), n, pz * 1.2, t * 0.9, tcj());
          }
        }
      }
    }
    // verge boards along the gable top
    const tops = this.topProfile(H, W.e);
    if (tops.length > 2) for (let k = 0; k < tops.length - 1; k++) {
      const [u0, y0] = tops[k], [u1, y1] = tops[k + 1];
      wood.beam(P(u0, y0 - 0.12, -pz * 1.5), P(u1, y1 - 0.12, -pz * 1.5), n, 0.05, 0.22, tcj());
    }
  }

  quoins(W, part) {
    const { H, rng, L } = W; const S = H.style; const B = this.B.get('trim');
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const tc = S.stoneTint.map((x) => x * (S.kind === 'render' ? 0.58 : 0.5));
    for (const [u, s] of [[0, 1], [L, -1]]) {
      let v = W.e.gl - 0.2; let alt = rng.int(0, 1);
      const top = Math.min(W.topAt(u), part.y1) - 0.05;
      while (v < top - 0.15) {
        const bh = Math.min(top - v, rng.range(0.26, 0.36)); const bw = alt ? rng.range(0.42, 0.55) : rng.range(0.24, 0.32);
        B.box(this.W3(W, 0, u + s * bw / 2, v + bh / 2, -0.012), dir3, UP, n, bw / 2, bh / 2 - 0.006, 0.02, jit(tc, rng, 0.07));
        v += bh; alt ^= 1;
      }
    }
  }

  stringCourse(W, y) {
    const { H, L } = W; const B = this.B.get('trim');
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    if (W.topAt(0) < y + 0.3 || W.topAt(L) < y + 0.3) return;
    B.box(this.W3(W, 0, L / 2, y, -0.03), dir3, UP, n, L / 2, 0.09, 0.05, H.style.stoneTint.map((x) => x * 0.5));
  }

  gutter(W) {
    const { H, e, rng, det, L } = W; const B = this.B.get('metal');
    const g = (H.gutters || []).find((q) => q.i === e.i); if (!g) return;
    const off = g.off; const y = H.eave - H.k * off - 0.1;
    const zinc = rng.chance(0.6) ? srgb(120, 122, 124) : srgb(120, 70, 45);
    const P = (u, d) => [e.a[0] + e.dir[0] * u + e.o[0] * d, y, e.a[1] + e.dir[1] * u + e.o[1] * d];
    const ext = off * 0.9;
    B.cylinder(P(-ext, off + 0.02), P(L + ext, off + 0.02), 0.065, det > 0.4 ? 10 : 6, zinc, true);
    // downpipe at one end
    if (rng.chance(0.75)) {
      const u = rng.chance(0.5) ? 0.25 : L - 0.25;
      const top = [e.a[0] + e.dir[0] * u + e.o[0] * (off + 0.02), y - 0.05, e.a[1] + e.dir[1] * u + e.o[1] * (off + 0.02)];
      const wallP = [e.a[0] + e.dir[0] * u + e.o[0] * 0.1, y - 0.45, e.a[1] + e.dir[1] * u + e.o[1] * 0.1];
      const g0 = W.groundAtU(u);
      B.cylinder(top, wallP, 0.045, 8, zinc, false);
      const bot = [wallP[0], g0 + 0.15, wallP[2]];
      B.cylinder(wallP, bot, 0.045, det > 0.4 ? 10 : 6, zinc, true);
      if (det > 0.4) for (let yy = g0 + 1.2; yy < wallP[1] - 0.4; yy += 1.8) B.box([wallP[0], yy, wallP[2]], [e.dir[0], 0, e.dir[1]], UP, [e.o[0], 0, e.o[1]], 0.06, 0.02, 0.06, IRON);
      B.cylinder(bot, [bot[0] + e.o[0] * 0.18, g0 + 0.05, bot[2] + e.o[1] * 0.18], 0.045, 8, zinc, true);
    }
  }

  lanternSpot(W) {
    const { H, e, L } = W;
    const step = 11;
    for (let u = 1.2; u < L - 1.0; u += 2.5) {
      const x = e.a[0] + e.dir[0] * u, z = e.a[1] + e.dir[1] * u;
      if (this.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < step)) continue;
      const y = Math.max(W.groundAtU(u) + 3.3, H.levels[0] + 3.1);
      if (y > H.eave - 0.4) continue;
      // avoid openings
      this.lanterns.push({ x, z, y, o: e.o, dir: e.dir, off: W.parts?.[0]?.off || 0, H });
    }
  }

  // flat roofs (terraces, low annexes)
  flatTop(H, edges) {
    const B = this.B; const y = H.eave;
    const P3 = H.U.map((p) => [p[0], y, p[1]]);
    B.get('trim').convex(orientN(P3, UP), srgb(80, 78, 74), (p) => [p[0], p[2]], UP);
    for (const e of edges) {
      if (e.party) continue;
      B.get('trim').box([(e.a[0] + e.b[0]) / 2 - e.o[0] * 0.15, y + 0.5, (e.a[1] + e.b[1]) / 2 - e.o[1] * 0.15], [e.dir[0], 0, e.dir[1]], UP, [e.o[0], 0, e.o[1]], e.L / 2, 0.05, 0.2, H.style.stoneTint.map((x) => x * 0.5));
    }
  }
}
