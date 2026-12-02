// Facades: walls with openings (real holes + reveals), windows, doors, shopfronts, timber framing, cladding,
// shutters, sills, lintels, quoins, signs, awnings, flower boxes, gutters, downpipes, chimneys, dormers.
import * as THREE from 'three';
import { v3, srgb, jit, mixc } from './mesh.js';
import { clipHalf, outward } from './geom.js';
import { slateField } from './slates.js';
import { ShopGoods } from './shopgoods.js';

const UP = [0, 1, 0];
const WARM = [srgb(255, 160, 80), srgb(255, 150, 70), srgb(255, 172, 96), srgb(255, 140, 62), srgb(255, 182, 110), srgb(255, 155, 90)];
const LIGHTS = [srgb(255, 170, 90), srgb(255, 150, 70), srgb(255, 190, 120), srgb(255, 160, 100), srgb(250, 200, 150), srgb(255, 135, 60)];
const SHOP_COL = [srgb(96, 26, 24), srgb(110, 30, 28), srgb(84, 22, 26), srgb(100, 34, 30), srgb(40, 62, 50), srgb(32, 44, 70), srgb(70, 40, 30), srgb(30, 30, 32), srgb(85, 25, 45)];
const AWN_COL = [srgb(206, 192, 160), srgb(190, 172, 138), srgb(214, 202, 175), srgb(140, 64, 52), srgb(92, 104, 84), srgb(200, 184, 150)];
const DOOR_COL = [srgb(70, 50, 36), srgb(45, 66, 52), srgb(100, 36, 30), srgb(48, 56, 76), srgb(90, 72, 52), srgb(35, 35, 36)];
const IRON = srgb(22, 22, 24);

function face(b, pts, n, c, uvFn) { b.convex(orientN(pts, n), c, uvFn, n); }
function orientN(P, n) { let s = [0, 0, 0]; for (let i = 1; i < P.length - 1; i++) s = v3.add(s, v3.cross(v3.sub(P[i], P[0]), v3.sub(P[i + 1], P[0]))); return v3.dot(s, n) < 0 ? P.slice().reverse() : P; }

function W_ok(W, ops, u, v, bw, bh) { return !ops.some((r) => u + bw / 2 > r.u0 - 0.1 && u - bw / 2 < r.u1 + 0.1 && v + bh / 2 > r.v0 - 0.1 && v - bh / 2 < r.v1 + 0.1) && W.topAt(u) > v + bh; }

export class Facade {
  constructor(ctx, B, env) {
    this.ctx = ctx; this.B = B; this.env = env; this.site = ctx.site;
    this.lanterns = []; this.signs = 0; this.lit = []; this.shops = []; this.doors = []; this.rng = ctx.rng('village-facade'); this.goods = new ShopGoods(ctx);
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
    if (globalThis.__vilDbg2 && Math.hypot((e.a[0] + e.b[0]) / 2 - globalThis.__vilDbg2[0], (e.a[1] + e.b[1]) / 2 - globalThis.__vilDbg2[1]) < 9) console.log('WALL', H.F.id, H.ui, 'edge', e.i, 'L', L.toFixed(1), 'party', e.party, 'street', e.street, 'front', isFront, 'kind', H.style.kind, 'levels', H.levels.length, 'ops', ops.map((r) => r.kind + (r.upper ? 'U' : '')).join(','));
    // parts: [polygon, offset, material kind]
    const kind = S.kind;
    const clad = !e.party && isFront && (kind === 'timber' || kind === 'shingle') && H.levels.length >= (S.cladFrom ?? 1) + 1;
    const parts = [];
    const wallMat = e.party ? 'stone' : kind === 'render' ? 'render' : S.ashlar ? 'ashlar' : 'stone';
    if (clad) {
      const ys = H.levels[S.cladFrom ?? 1];
      const lower = clipHalf(poly, 0, 1, ys);
      if (lower.length >= 3) parts.push({ P: lower, off: 0, mat: wallMat, y0: -Infinity, y1: ys });
      // one part per jettied storey (multiJetty: each storey oversails the one below), the gable goes with the last one
      const cf = S.cladFrom ?? 1; const cuts = S.multiJetty ? H.levels.slice(cf) : [ys];
      for (let k = 0; k < cuts.length; k++) {
        const ya = cuts[k], yb = k + 1 < cuts.length ? cuts[k + 1] : Infinity;
        let q = clipHalf(poly, 0, -1, -ya); if (yb !== Infinity) q = clipHalf(q, 0, 1, yb);
        if (q.length >= 3) parts.push({ P: q, off: S.jetty * (k + 1), mat: kind === 'timber' ? 'render' : 'shingle', y0: ya, y1: yb, upper: true });
      }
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
      if (part.mat === 'render' && this.nearWall(ctxW, part) && !this.ctx.params?.nopatch) this.renderPatches(ctxW, part, ops);
      if (part.mat === 'shingle' && this.nearWall(ctxW, part)) {
        const n3 = [ctxW.o[0], 0, ctxW.o[1]], d3 = [ctxW.dir[0], 0, ctxW.dir[1]];
        const O = this.W3(ctxW, part.off, 0, 0, 0); const ys = part.y0 === -Infinity ? -1e9 : part.y0;
        let top = 0; for (const p of part.P) top = Math.max(top, p[1]);
        const wood = S.shingle[0] > S.shingle[2] * 1.02;
        slateField(this.B.get('blocks'), O, d3, [0, 1, 0], n3, 0, ctxW.L, Math.max(ys, top - 40), top,
          (u, v) => v >= ys && v <= ctxW.topAt(Math.min(Math.max(u, 0), ctxW.L)) - 0.03 && !ops.some((r) => u > r.u0 - 0.03 && u < r.u1 + 0.03 && v > r.v0 - 0.12 && v < r.v1 + 0.03),
          rng, { exp: rng.range(0.08, 0.1), w: rng.range(0.16, 0.22), tint: wood ? [1.25, 1.05, 0.85] : [1, 1, 1] });
      }
      for (const r of ops) if (r.v0 >= part.y0 - 1e-3 && r.v1 <= part.y1 + 1e-3) this.opening(ctxW, part, r, holes.includes(r));
    }
    if (clad) for (let k = 1; k < parts.length; k++) { ctxW.ys = parts[k].y0; this.jetty(ctxW, [parts[k - 1], parts[k]]); }
    ctxW.ys = parts[1]?.y0;
    // continuous painted wooden shopfront over the whole ground floor between shop openings (as in w043)
    const shops = ops.filter((r) => r.kind === 'shop');
    if (shops.length && ctxW.shopCol && (S.paintFront ?? rng.chance(0.7)) && det > 0.12) {
      const wood = this.B.get('wood'); const n3 = [ctxW.o[0], 0, ctxW.o[1]], d3 = [ctxW.dir[0], 0, ctxW.dir[1]];
      const top = Math.max(...shops.map((r) => r.v1 + (r.fh || 0.5))) + 0.05;
      const cuts = shops.map((r) => [r.u0 - 0.24, r.u1 + 0.24]).concat(ops.filter((r) => r.kind === 'door' && r.v0 < top).map((r) => [r.u0 - 0.02, r.u1 + 0.02])).sort((a, b) => a[0] - b[0]);
      let u = 0.04;
      const seg = (a, b) => {
        if (b - a < 0.08) return;
        const gl = Math.min(ctxW.groundAtU(a), ctxW.groundAtU(b)) - 0.05;
        if (top - gl < 0.5 || ctxW.topAt(a) < top || ctxW.topAt(b) < top) return;
        wood.box(this.W3(ctxW, 0, (a + b) / 2, (gl + top) / 2, -0.035), d3, UP, n3, (b - a) / 2, (top - gl) / 2, 0.035, ctxW.shopCol);
        if (det > 0.3 && b - a > 0.5) { // raised panels
          const np = Math.max(1, Math.round((b - a) / 0.7)); const pw = (b - a) / np;
          for (let k = 0; k < np; k++) for (const [v0, v1] of [[gl + 0.25, gl + 0.85], [gl + 1.05, top - 0.25]]) if (v1 - v0 > 0.3) wood.box(this.W3(ctxW, 0, a + pw * (k + 0.5), (v0 + v1) / 2, -0.078), d3, UP, n3, pw / 2 - 0.08, (v1 - v0) / 2, 0.008, v3.mul(ctxW.shopCol, 1.25));
        }
      };
      for (const [a, b] of cuts) { seg(u, a); u = Math.max(u, b); }
      seg(u, ctxW.L - 0.04);
    }
    if (!e.party && S.pent && shops.length && det > 0.25) this.pentRoof(ctxW, shops);
    if (!e.party && det > 0.12) this.dampBase(ctxW, ops);
    if (!e.party && S.board && (e.lane || e.street) && det > 0.3 && L > 3 && !S.boardDone) { // big hotel / shop name board on the wall (w009)
      S.boardDone = true;
      const wood = this.B.get('wood'), metal = this.B.get('metal'); const n3 = [ctxW.o[0], 0, ctxW.o[1]], d3 = [ctxW.dir[0], 0, ctxW.dir[1]];
      const bw = Math.min(1.9, L * 0.45), bh = 0.9; let u = -1, v = 0;
      for (const vv of [2.9, 3.4, 2.5]) { for (const fu of [0.6, 0.4, 0.75, 0.25]) { const uu = L * fu, v0 = Math.max(...ctxW.e.gs) + vv; if (W_ok(ctxW, ops, uu, v0, bw, bh)) { u = uu; v = v0; break; } } if (u > 0) break; }
      if (u > 0) {
        const bc = srgb(72, 44, 30);
        wood.box(this.W3(ctxW, 0, u, v, -0.05), d3, UP, n3, bw / 2, bh / 2, 0.04, bc);
        wood.box(this.W3(ctxW, 0, u, v, -0.092), d3, UP, n3, bw / 2 - 0.05, bh / 2 - 0.05, 0.004, v3.mul(bc, 1.3));
        for (let row = 0; row < 3; row++) { let lx = -bw / 2 + 0.15; const ly = v + 0.25 - row * 0.25; const big = row === 0 ? 1.5 : 1;
          while (lx < bw / 2 - 0.2) { const gw = rng.range(0.03, 0.07) * big; metal.box(this.W3(ctxW, 0, u + lx + gw / 2, ly, -0.1), d3, UP, n3, gw / 2, 0.07 * big, 0.004, srgb(235, 230, 215)); lx += gw + (rng.chance(0.18) ? 0.07 : 0.015); } }
        this.sign(ctxW, parts[0], Math.min(L - 0.4, u + bw / 2 + 0.6), v + 0.9);
        this.lanterns.push({ x: ctxW.a[0] + ctxW.dir[0] * (u - bw / 2 - 0.5), z: ctxW.a[1] + ctxW.dir[1] * (u - bw / 2 - 0.5), y: v - 0.6, o: ctxW.e.o, dir: ctxW.e.dir, off: 0, H });
      }
    }
    if (!e.party && (kind === 'stone' || kind === 'render' || kind === 'chapel') && det > 0.3) this.quoins(ctxW, parts[0]);
    if (!e.party && kind === 'timber' && isFront) for (const pp of parts.slice(1)) { ctxW.ys = pp.y0; this.timbers(ctxW, pp, ops); }
    if (!e.party && (kind === 'stone' || kind === 'render') && H.levels.length > 2 && rng.chance(0.35) && det > 0.15) this.stringCourse(ctxW, H.levels[1] - 0.12);
    // gutter + downpipe on eave edges
    if (!e.party && !e.isGable && H.roof && det > 0.12) this.gutter(ctxW);
    // lanterns
    if (!e.party && (e.street || e.lane) && L > 2 && !S.noLantern) this.lanternSpot(ctxW);
  }

  // is any part of this wall within ~24 m of the camera path?
  nearWall(W, part) {
    const L = W.L; let y0 = Infinity, y1 = -Infinity; for (const p of part.P) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let u = 0; u <= L; u += Math.max(1, L / 6)) for (const v of [y0 + 1.5, (y0 + y1) / 2, y1]) { const p = this.W3(W, part.off, u, v, 0); if (this.ctx.distToFocus(p[0], p[1], p[2]) < 22) return true; }
    return false;
  }
  // individual irregular granite stones (2-6 cm proud, rounded edges, uneven faces) on a dark mortar bed
  stones(W, part, ops) {
    if (!this.stoneCount) this.stoneCount = 0;
    const MAXS = 110000;
    const { H, rng, L } = W; const S = H.style; const ash = part.mat === 'ashlar';
    const b = this.B.get('blocks'); const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    let y0 = Infinity, y1 = -Infinity; for (const p of part.P) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    y0 = Math.max(y0, part.y0 === -Infinity ? y0 : part.y0); y1 = Math.min(y1, part.y1);
    const gmin = Math.min(...W.e.gs) - 0.2;
    const jm = (r) => (S.plainFront && r.kind === 'shop' ? [0.5, S.pent ? 0.1 : 0.36] : [0.04, 0.04]);
    const blocked = (u0, u1, v0, v1) => ops.some((r) => { const [mu, mv] = jm(r); return u1 > r.u0 - mu && u0 < r.u1 + mu && v1 > r.v0 - 0.04 && v0 < r.v1 + mv; });
    const below = (u0, u1, v) => ops.some((r) => r.kind === 'win' && u1 > r.u0 && u0 < r.u1 && v < r.v0 && v > r.v0 - 2.2);
    // granite: grey, grey-brown, warm ochre, rusty, dark (sRGB); house-level bias
    const tones = [[0.50, 0.49, 0.47], [0.54, 0.51, 0.46], [0.46, 0.45, 0.44], [0.57, 0.53, 0.46], [0.53, 0.47, 0.40], [0.40, 0.40, 0.39], [0.61, 0.59, 0.55], [0.51, 0.48, 0.43], [0.57, 0.49, 0.39]];
    const bias = rng.range(0.92, 1.06), warm = rng.range(-0.03, 0.02);
    const shopsP = ops.filter((r) => r.kind === 'shop'); const pentY = S.pent && shopsP.length ? Math.max(...shopsP.map((r) => r.v1)) + 0.55 : null;
    let y = Math.max(gmin, Math.floor(y0 / 0.3) * 0.3);
    while (y < y1 - 0.05 && this.stoneCount < MAXS) {
      const rh = (ash ? rng.range(0.22, 0.36) : 0.15 + 0.24 * Math.pow(rng.next(), 1.3)) * (S.stoneScale || 1);
      let u = -rng.next() * 0.4;
      while (u < L && this.stoneCount < MAXS) {
        const big = !ash && rng.chance(0.03);
        const w = (ash ? rng.range(0.3, 0.62) : big ? rng.range(0.5, 0.75) : 0.2 + 0.3 * Math.pow(rng.next(), 1.2)) * (S.stoneScale || 1);
        const ua = Math.max(u, 0.01), ub = Math.min(u + w, L - 0.01); u += w;
        if (ub - ua < 0.07) continue;
        const parts = !ash && !big && rng.next() < 0.22 && rh > 0.26 ? [[y, y + rh * rng.range(0.4, 0.6)], [null, y + rh]] : [[y, y + (big ? rh * rng.range(1.3, 1.8) : rh)]];
        if (parts[1]) parts[1][0] = parts[0][1];
        for (const [va0, vb0] of parts) {
          const um = (ua + ub) / 2; const top = Math.min(W.topAt(ua), W.topAt(ub), y1);
          const va = va0, vb = Math.min(vb0, top - 0.02);
          if (vb - va < 0.07 || va < W.groundAtU(um) - 0.15) continue;
          if (blocked(ua, ub, va, vb)) continue;
          const c = this.W3(W, part.off, um, (va + vb) / 2, 0);
          const dF = this.ctx.distToFocus(c[0], c[1], c[2]);
          if (dF > 22) continue;
          const t0 = rng.pick(tones); const k = rng.range(0.84, 1.1) * bias;
          let col = [t0[0] * k * (1 + warm), t0[1] * k, t0[2] * k * (1 - warm)];
          const hg = va - W.groundAtU(um);
          if (hg < 1.0) { const k = 0.62 + 0.38 * Math.max(0, hg) / 1.0 + (rng.next() - 0.5) * 0.08; col = [col[0] * k, col[1] * (k * 0.97 + 0.03), col[2] * k * 0.92]; } // damp, splashed foot
          if (rng.chance(0.07)) col = col.map((x) => x * rng.range(0.6, 0.78)); // sooty / weathered stones (local contrast)
          else if (rng.chance(0.08)) col = col.map((x) => x * rng.range(1.12, 1.25));
          if (below(ua, ub, va)) col = col.map((x) => x * 0.74); // rain streak under sills
          if (pentY !== null && vb > pentY - 1.0 && va < pentY + 0.45) col = col.map((x) => x * (va > pentY ? 0.72 : 0.85)); // shade + soot under / just above the pent roof
          { const g = (col[0] + col[1] + col[2]) / 3; col = col.map((x) => x * 0.65 + g * 0.35); }
          col = col.map((x, i) => Math.pow(x, 2.2) * S.stoneTint[i]);
          this._lich = rng.chance(S.lichen ?? 0.22) ? rng.range(0.25, 0.65) : 0;
          this._sqr = !!S.squareStones; this.stoneShape(b, W, part.off, ua, ub, va, vb, rng, col, dF, ash, n, dir3); this._sqr = false;
          this._lich = 0; this.stoneCount++;
        }
      }
      y += rh;
    }
  }

  // one irregular stone: jittered rounded outline, domed uneven face, sloped sides back to the mortar bed
  stoneShape(b, W, off, ua, ub, va, vb, rng, col, dF, ash, n, dir3) {
    const N = dF < 8 ? 12 : dF < 15 ? 8 : dF < 24 ? 6 : 5;
    const jt = ash ? 0.005 : rng.range(0.008, 0.018);       // joint half width
    const cu = (ua + ub) / 2, cv = (va + vb) / 2, ru = (ub - ua) / 2 - jt, rv = (vb - va) / 2 - jt;
    if (ru < 0.03 || rv < 0.03) return;
    const proud = ash ? rng.range(0.012, 0.022) : rng.range(0.015, 0.04);
    const sq = ash ? 12 : rng.range(3, 6);                 // squared rubble: rectangles with knocked corners
    const tilt = [(rng.next() - 0.5) * 0.03, (rng.next() - 0.5) * 0.03];
    const P = (u, v, d) => this.W3(W, off, u, v, -d);
    const depthAt = (fu, fv) => proud + tilt[0] * (fu - cu) / Math.max(ru, 0.05) + tilt[1] * (fv - cv) / Math.max(rv, 0.05);
    const ring = [], inner = [], skirt = [], mid = [];
    const e = Math.min(ash ? 0.008 : 0.014, ru * 0.15, rv * 0.15);
    // rounded-rectangle outline: per corner a quarter arc with its own radius (knocked corners on rubble)
    const pts = [];
    const per = dF < 6 ? 3 : 2;
    [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sy, q]) => {
      const rc = Math.min(ru, rv) * (ash ? rng.range(0.04, 0.1) : this._sqr ? rng.range(0.12, 0.32) : rng.range(0.3, 0.7));
      const ccx = cu + sx * (ru - rc) + (ash ? 0 : (rng.next() - 0.5) * 0.015), ccy = cv + sy * (rv - rc) + (ash ? 0 : (rng.next() - 0.5) * 0.015);
      for (let k = 0; k < per; k++) { const a = (q + k / (per - 1)) * Math.PI / 2; pts.push([ccx + Math.cos(a) * rc, ccy + Math.sin(a) * rc, Math.cos(a), Math.sin(a)]); }
    });
    for (const [u, v, ca, sa] of pts) {
      const fu = u - ca * e, fv = v - sa * e;
      ring.push({ p: P(fu, fv, depthAt(fu, fv) - (ash ? 0 : rng.next() * 0.006)), u: fu, v: fv, ca, sa });
      const iu = cu + (u - cu) * 0.55, iv = cv + (v - cv) * 0.55;
      inner.push({ p: P(iu, iv, depthAt(iu, iv) + (ash ? 0.001 : (rng.next() - 0.3) * 0.022)), u: iu, v: iv });
      const mu = cu + (u - cu) * 0.84, mv = cv + (v - cv) * 0.84;
      mid.push({ p: P(mu, mv, depthAt(mu, mv) + (ash ? 0.0005 : (rng.next() - 0.45) * 0.018)), u: mu, v: mv });
      skirt.push({ p: P(u + ca * 0.003, v + sa * 0.003, -0.01), u, v });
    }
    const NN = ring.length;
    const cn = P(cu, cv, depthAt(cu, cv) + (ash ? 0.002 : rng.range(0, 0.01)));
    const uv = (u, v) => [u * 0.9, v * 0.9];
    // flat-shaded rough face: each face triangle gets its own vertices and normal
    const tri = (A, B, C, colr) => {
      const nn = v3.norm(v3.cross(v3.sub(B, A), v3.sub(C, A)));
      const ids = [A, B, C].map((p) => b.vert(p, nn, p[0] * 0.9 + p[2] * 0.4, p[1] * 0.9, colr));
      b.tri(ids[0], ids[1], ids[2]);
    };
    for (let i = 0; i < NN; i++) {
      const j = (i + 1) % NN;
      let cs = col.map((x) => x * (0.94 + rng.next() * 0.12));
      if (this._lich && rng.chance(0.6)) cs = mixc(cs, rng.chance(0.8) ? [0.42, 0.42, 0.37] : [0.4, 0.34, 0.16], this._lich * rng.range(0.5, 1));
      tri(cn, inner[j].p, inner[i].p, cs);
      if (N >= 8 && !ash) { tri(inner[i].p, inner[j].p, mid[j].p, cs); tri(inner[i].p, mid[j].p, mid[i].p, cs); const cs2 = cs.map((x) => x * 0.93); tri(mid[i].p, mid[j].p, ring[j].p, cs2); tri(mid[i].p, ring[j].p, ring[i].p, cs2); }
      else { tri(inner[i].p, inner[j].p, ring[j].p, cs); tri(inner[i].p, ring[j].p, ring[i].p, cs); }
      tri(ring[i].p, ring[j].p, skirt[j].p, col.map((x) => x * 0.6)); tri(ring[i].p, skirt[j].p, skirt[i].p, col.map((x) => x * 0.6));
    }
    void uv; void dir3; void n;
  }

  // lime render near the camera: repaired patches (slightly proud, other tone), bulges, spalled spots showing the rubble
  renderPatches(W, part, ops) {
    const { H, rng, L } = W; const S = H.style; const b = this.B.get('render');
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    let y0 = Infinity, y1 = -Infinity; for (const p of part.P) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    y0 = Math.max(y0, part.y0 === -Infinity ? y0 : part.y0, Math.min(...W.e.gs)); y1 = Math.min(y1, part.y1);
    const np = Math.round(L * (y1 - y0) / 4);
    for (let k = 0; k < np; k++) {
      const pw = rng.range(0.25, 1.4), ph = rng.range(0.2, 1.0);
      const u = rng.range(0.1, Math.max(0.2, L - pw - 0.1)), v = rng.range(y0, Math.max(y0 + 0.1, y1 - ph - 0.1));
      if (ops.some((r) => u + pw > r.u0 - 0.15 && u < r.u1 + 0.15 && v + ph > r.v0 - 0.15 && v < r.v1 + 0.15)) continue;
      if (W.topAt(u) < v + ph + 0.1 || W.topAt(u + pw) < v + ph + 0.1) continue;
      const kind = rng.next();
      if (kind < 0.18) { // spalled: dark rubble showing through
        const dk = this.B.get('blocks'); const c0 = this.W3(W, part.off, u + pw / 2, v + ph / 2, -0.001);
        dk.box(c0, dir3, UP, n, pw * 0.4, ph * 0.35, 0.002, [0.1, 0.09, 0.08]);
        for (let j = 0; j < 4; j++) this.stoneShape(dk, W, part.off, u + pw * 0.1 + j * pw * 0.18, u + pw * 0.1 + (j + 1) * pw * 0.18, v + ph * 0.2, v + ph * 0.2 + rng.range(0.12, 0.25), rng, [0.12, 0.11, 0.1].map((x) => x * rng.range(0.8, 1.3)), 5, false, n, dir3);
        continue;
      }
      const tone = kind < 0.6 ? rng.range(0.9, 0.97) : rng.range(1.02, 1.07);
      const col = S.renderTint.map((x, i) => Math.min(1, x * tone * (i === 2 ? rng.range(0.95, 1.0) : 1)));
      const proud = kind < 0.6 ? rng.range(0.004, 0.012) : rng.range(0.015, 0.03); // repairs / bulges
      // irregular outline (8 points) as a thin raised slab
      const N = 8, cu = u + pw / 2, cv = v + ph / 2; const ring = [];
      for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; const r2 = rng.range(0.75, 1.0); ring.push([cu + Math.cos(a) * pw / 2 * r2, cv + Math.sin(a) * ph / 2 * r2]); }
      const c3 = this.W3(W, part.off, cu, cv, -proud * (kind < 0.6 ? 1 : 1.6));
      const cid = b.vert(c3, n, cu, cv, col);
      const ids = ring.map(([a2, b2]) => { const p3 = this.W3(W, part.off, a2, b2, -0.001); const tilt = v3.norm(v3.add(n, v3.mul(v3.norm(v3.sub(p3, c3)), -proud * 6))); return b.vert(p3, tilt, a2, b2, col); });
      for (let i = 0; i < N; i++) b.tri(cid, ids[(i + 1) % N], ids[i]);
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
    const col = part.blocks ? [0.44, 0.41, 0.36] : part.mat === 'shingle' && this.nearWall(W, part) ? [0.12, 0.12, 0.13] : (part.mat === 'stone' || part.mat === 'ashlar') ? S.stoneTint : part.mat === 'render' ? S.renderTint : S.shingle;
    if (globalThis.__vilDbg2 && part.mat === 'render' && Math.hypot(W.a[0] + W.dir[0] * W.L / 2 - 85, W.a[1] + W.dir[1] * W.L / 2 - 98) < 8) console.log('FACE', W.H.F.id, W.H.ui, W.e.i, part.mat, 'y', part.y0, part.y1, 'off', part.off, 'holes', holes.length, 'P', JSON.stringify(part.P.map((p) => p.map((v) => +v.toFixed(2)))));
    const contour = part.P.map((p) => new THREE.Vector2(p[0], p[1]));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    const hs = holes.map((r) => { const h = [new THREE.Vector2(r.u0, r.v0), new THREE.Vector2(r.u1, r.v0), new THREE.Vector2(r.u1, r.v1), new THREE.Vector2(r.u0, r.v1)]; return h; });
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, hs); } catch (err) { if (globalThis.__vilDbg2) console.log('TRIFAIL', W.H.F.id, err.message); tris = THREE.ShapeUtils.triangulateShape(contour, []); hs.length = 0; }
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
        const w = Math.min(end - u, rng.range(2.2, 4.4));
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
    const rd = r.kind === 'shop' ? (S.plainFront ? 0.32 : 0.12) : stoneWall ? (r.kind === 'door' ? 0.38 : 0.3) : 0.14;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2;
    const revealMat = (part.mat === 'stone' || part.mat === 'ashlar') ? 'stone' : part.mat === 'render' ? 'render' : 'wood';
    const revealCol = (part.mat === 'stone' || part.mat === 'ashlar') ? S.stoneTint.map((x) => x * 0.42) : part.mat === 'render' ? S.renderTint : S.timber;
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
    const { rng, det } = W; const B = this.B.get(opts.shop ? 'interiorShop' : 'interior');
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const depth = opts.depth ?? rng.range(0.9, 1.8);
    const u0 = r.u0 - 0.25, u1 = r.u1 + 0.25, v1 = r.v1 + 0.35;
    const d0 = gd, d1 = gd + depth;
    // floor above the terrain mesh, which rises inside footprints (interpolated DTM under the houses)
    const hAt = this.ctx.registry.terrain?.heightAt || ((x, z) => this.site.groundAt(x, z));
    let tmax = -Infinity;
    for (const fu of [0, 0.5, 1]) for (const fd of [0, 0.5, 1]) { const p = P(u0 + (u1 - u0) * fu, 0, d0 + (d1 - d0) * fd); tmax = Math.max(tmax, hAt(p[0], p[2])); }
    const v0 = Math.min(r.v0 - 0.02, Math.max(r.v0 - (opts.shop ? 0.02 : 0.9), tmax + 0.04));
    const lit = opts.lit; const lc = opts.lc || [1, 0.6, 0.3];
    const room = opts.roomCol || rng.pick([srgb(205, 190, 160), srgb(190, 170, 140), srgb(215, 205, 185), srgb(170, 175, 150), srgb(160, 120, 90), srgb(200, 180, 150)]);
    const em = lit ? (opts.emit ?? rng.range(50, 140)) / 0.3 : 0; // diffuse is dimmed to 0.3, emission compensates
    const tint = (c, k) => [c[0] * lc[0] * k, c[1] * lc[1] * k, c[2] * lc[2] * k];
    const q = (pts, nn, c, e) => { const ids = orientN(pts, nn).map((p) => B.vert(p, nn, p[0] + p[2], p[1], c, e)); B.tri(ids[0], ids[1], ids[2]); B.tri(ids[0], ids[2], ids[3]); };
    const dark = (c, k) => (lit ? tint(c, (opts.shop ? 0.16 : 0.3) * k) : v3.mul(c, 0.12 * k));
    q([P(u0, v0, d1), P(u1, v0, d1), P(u1, v1, d1), P(u0, v1, d1)], n, dark(room, 1), em * rng.range(0.7, 1) * (opts.shop ? 0.8 * (opts.backK ?? 1) : 1));
    const sk = opts.sideK ?? 1;
    q([P(u0, v0, d0), P(u0, v0, d1), P(u0, v1, d1), P(u0, v1, d0)], dir3, dark(room, (opts.shop ? 0.5 : 0.85) * sk), em * (opts.shop ? 0.3 : 0.6) * sk);
    q([P(u1, v0, d0), P(u1, v0, d1), P(u1, v1, d1), P(u1, v1, d0)], v3.mul(dir3, -1), dark(room, (opts.shop ? 0.5 : 0.85) * sk), em * (opts.shop ? 0.3 : 0.6) * sk);
    q([P(u0, v1, d0), P(u1, v1, d0), P(u1, v1, d1), P(u0, v1, d1)], [0, -1, 0], dark(opts.ceilCol || srgb(225, 220, 205), 1), em * 0.9 * (opts.ceilK ?? 1));
    if (opts.shop && lit && det > 0.25 && !opts.noPanels) { // ceiling light panels
      for (let lu = u0 + 0.5; lu < u1 - 0.3; lu += rng.range(0.7, 1.0)) for (const fd of [0.3, 0.7]) {
        const dd = d0 + depth * fd; const pts = [P(lu - 0.07, v1 - 0.01, dd - 0.07), P(lu + 0.07, v1 - 0.01, dd - 0.07), P(lu + 0.07, v1 - 0.01, dd + 0.07), P(lu - 0.07, v1 - 0.01, dd + 0.07)];
        q(pts, [0, -1, 0], [0.4, 0.37, 0.32], em * 30);
      }
    }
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

  glassPane(W, part, u0, v0, u1, v1, gd, bucket = 'glassT') {
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const g = this.B.get(bucket); const n = [W.o[0], 0, W.o[1]];
    face(g, [P(u0, v0, gd), P(u1, v0, gd), P(u1, v1, gd), P(u0, v1, gd)], n, [1, 1, 1], (p) => [p[0] + p[2], p[1]]);
  }

  window(W, part, r, depth, hole) {
    const { H, rng, det } = W; const S = H.style; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2, vm = (r.v0 + r.v1) / 2;
    const lit = rng.chance(r.attic ? 0.3 : (W.e.street ? (this.ctx.params?.shot === 'F05' ? 0.75 : 0.6) : 0.45));
    const lc = rng.pick(WARM);
    const gd = hole ? depth - 0.04 : -0.012;
    if (hole) { this.room(W, part, r, gd + 0.02, { lit, lc }); this.glassPane(W, part, r.u0, r.v0, r.u1, r.v1, gd); }
    else {
      const lcol = lit ? v3.mul(lc, rng.range(50, 130)) : [0, 0, 0];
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
    if (S.leaded && det > 0.3) { // leaded lights: diamond lattice of thin lead cames
      const lead = this.B.get('metal'); const lc2 = srgb(50, 50, 52); const st = 0.16;
      for (let k = -Math.ceil(h / st); k <= Math.ceil(w / st); k++) for (const sgn of [1, -1]) {
        // line u = r.u0 + k*st + sgn*(v - r.v0), clipped to the pane
        const pts = [];
        for (const [uu, vv] of [[r.u0, null], [r.u1, null], [null, r.v0], [null, r.v1]]) {
          let u2 = uu, v2 = vv;
          if (u2 === null) u2 = r.u0 + k * st + sgn * (v2 - r.v0); else v2 = r.v0 + (u2 - r.u0 - k * st) * sgn;
          if (u2 >= r.u0 - 1e-6 && u2 <= r.u1 + 1e-6 && v2 >= r.v0 - 1e-6 && v2 <= r.v1 + 1e-6) pts.push([u2, v2]);
        }
        if (pts.length >= 2) lead.beam(P(pts[0][0], pts[0][1], gd - 0.006), P(pts[1][0], pts[1][1], gd - 0.006), n, 0.006, 0.006, lc2);
      }
    }
    if (part.mat === 'render' && det > 0.2) { // painted moulded surround on rendered walls
      const tb = this.B.get('render'); const mc = S.renderTint.map((x) => Math.min(1, x * 1.06));
      for (const [cu2, cv2, hx, hy] of [[um, r.v1 + 0.07, w / 2 + 0.14, 0.07], [um, r.v0 - 0.05, w / 2 + 0.14, 0.05], [r.u0 - 0.07, vm, 0.07, h / 2 + 0.12], [r.u1 + 0.07, vm, 0.07, h / 2 + 0.12]]) tb.box(P(cu2, cv2, -0.012), dir3, UP, n, hx, hy, 0.018, mc);
    }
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
    if (globalThis.__vilDbg && Math.hypot(W.a[0] - 54, W.a[1] - 108) < 12) console.log('SHOP', W.H.F.id, W.H.ui, W.e.i, 'hole', hole, 'u', r.u0.toFixed(2), r.u1.toFixed(2), 'v', r.v0.toFixed(2), r.v1.toFixed(2), 'part', part.mat, part.y1, 'det', W.det.toFixed(2));
    const { H, rng, det } = W; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, d) => this.W3(W, part.off, u, v, d);
    const w = r.u1 - r.u0, h = r.v1 - r.v0, um = (r.u0 + r.u1) / 2;
    const sc = W.shopCol || (W.shopCol = H.style.shopCol ? jit(H.style.shopCol, rng, 0.03) : jit(rng.pick(SHOP_COL), rng, 0.08));
    r.fh = 0;
    const wood = B.get(H.style.plainFront ? 'paint' : 'wood');
    const d = Math.max(0.05, depth - 0.06);
    const riser = 0.55; const doorW = w > 2.2 ? 0.95 : 0;
    const lit = rng.chance(0.85) || !!H.style.shopKind; const lc = rng.pick([srgb(255, 214, 165), srgb(255, 222, 180), srgb(255, 205, 150), srgb(255, 230, 195)]);
    let sg = false;
    if (hole) {
      const bk = rng.range(2.6, 4.0);
      sg = det > 0.3 && !H.style.openShop && this.goods.wants(det, P(um, r.v0, 0)); // shopgoods.js: instanced realistic interior
      let sgBay = null; if (H.style.bayOut && det > 0.3) { const bf = this.ctx.params?.bayF ? +this.ctx.params.bayF : (H.style.bayFrac ?? 1); const ua0 = r.u0 + doorW + 0.06, ub0 = r.u1 - 0.04; sgBay = { ua: bf < 0 ? ub0 - (ub0 - ua0) * -bf : ua0, ub: bf > 0 ? ua0 + (ub0 - ua0) * bf : ub0 }; }
      W.sgShop = sg ? this.goods.shop({ P, dirW: W.dir, o: W.o, r, doorW, riser, gd: d + 0.03, bk, lit, lc, style: H.style, det, bay: sgBay }) : null;
      this.room(W, part, r, d + 0.03, { lit: lit || H.style.openShop, lc, depth: bk, emit: H.style.openShop ? 150 : H.style.plainFront ? 120 : rng.range(70, 110), shop: true, sideK: sg ? 0.55 : H.style.plainFront ? 0.6 : 1, backK: sg ? 0.36 : H.style.plainFront ? 0.7 : 1, noPanels: !!H.style.plainFront || sg, curtains: false, ceilK: sg ? 0.3 : 1, ceilCol: sg ? srgb(120, 92, 70) : null, roomCol: H.style.plainFront ? srgb(150, 104, 66) : rng.pick([srgb(120, 84, 56), srgb(100, 70, 48), srgb(140, 110, 80), srgb(90, 66, 50)]) });
      if (det > 0.3 && !sg) {
        const rng = this.grng || (this.grng = this.ctx.rng('village-goods'));
        const gb = B.get('interiorShop'); const em = lit ? 200 : 0;
        const MUTE = [srgb(110, 60, 36), srgb(150, 120, 80), srgb(170, 150, 110), srgb(96, 90, 66), srgb(150, 110, 60), srgb(80, 56, 40), srgb(190, 180, 160), srgb(120, 80, 50), srgb(60, 50, 40), srgb(160, 130, 90), srgb(130, 100, 70), srgb(200, 190, 170)];
        const mc = () => { const c = rng.pick(MUTE); return lit ? c : v3.mul(c, 0.3); };
        const gg = B.get('interiorGlass'); const tagG = (k0, e) => { const ri = rng.range(0.45, 1.05); for (let k = k0; k < gg.vc; k++) { const ny = gg.n[k * 3 + 1]; const hy = Math.min(1, Math.max(0, (gg.p[k * 3 + 1] - r.v0) / Math.max(0.5, r.v1 - r.v0))); gg.ao[k] = ri * e * (0.35 + 0.4 * Math.max(0, ny)) * (0.6 + 0.6 * hy); } };
        const tag = (k0, e) => { let it = rng.range(0.6, 1); for (let k = k0; k < gb.vc; k++) { if (rng.chance(0.03)) it = rng.range(0.35, 1); const ny = gb.n[k * 3 + 1], nf = gb.n[k * 3] * W.o[0] + gb.n[k * 3 + 2] * W.o[1]; const hy = Math.min(1, Math.max(0, (gb.p[k * 3 + 1] - r.v0) / Math.max(0.5, r.v1 - r.v0))); gb.ao[k] = e * it * (0.25 + 0.55 * Math.max(0, ny) + 0.4 * Math.max(0, nf) - 0.15 * Math.max(0, -ny)) * (0.55 + 0.6 * hy); } };
        const backD = d + bk - 0.22;
        const kind = H.style.shopKind || rng.pick(['shelves', 'shelves', 'clothes', 'cards']);
        let k0 = gb.vc;
        if (kind === 'clothes') { // rail of hanging clothes along the back + side
          gb.box(P(um, r.v0 + 1.75, backD - 0.25), dir3, UP, n, w / 2, 0.012, 0.012, srgb(60, 60, 62), null, 1);
          for (let u = r.u0 - 0.1; u < r.u1 + 0.1; u += rng.range(0.07, 0.12)) {
            const ch = rng.range(0.55, 0.95); gb.box(P(u, r.v0 + 1.72 - ch / 2, backD - 0.25 + rng.range(-0.04, 0.04)), dir3, UP, n, 0.012, ch / 2, rng.range(0.18, 0.24), mc(), null, 1);
          }
        } else if (kind === 'cards') { // wall of postcards / small prints in racks
          for (let row = 0; row < 7; row++) for (let u = r.u0 - 0.05; u < r.u1 + 0.05; u += 0.13) gb.box(P(u, r.v0 + 0.55 + row * 0.2, backD), dir3, UP, n, 0.055, 0.075, 0.004, v3.mul(mc(), rng.range(0.8, 1.2)), null, 1);
        } else for (let sh = 0; sh < 5; sh++) { // shelves of small varied items
          const v = r.v0 + 0.45 + sh * 0.38; if (v > r.v1 + 0.3) break;
          gb.box(P(um, v, backD), dir3, UP, n, w / 2 + 0.2, 0.015, 0.17, lit ? srgb(70, 52, 38) : srgb(35, 28, 22), null, 1);
          for (let u = r.u0 - 0.15; u < r.u1 + 0.15; u += rng.range(0.05, 0.12)) {
            const gh = rng.range(0.03, 0.11); const round = rng.chance(H.style.plainFront ? 0.9 : 0.4);
            if (round) { const rr = rng.range(0.025, 0.045); gb.cylinder(P(u, v + 0.015, backD + rng.range(-0.05, 0.05)), P(u, v + 0.015 + gh * 2, backD), [rr, rr * rng.range(0.4, 1)], 8, mc(), true); }
            else gb.box(P(u, v + 0.015 + gh, backD + rng.range(-0.06, 0.06)), dir3, UP, n, rng.range(0.015, 0.045), gh, rng.range(0.02, 0.06), mc(), null, 1);
          }
        }
        tag(k0, em);
        // counter with a few items and a display stand near the glass
        k0 = gb.vc;
        const cw = Math.max(0.3, (w - doorW) / 2 - 0.3);
        gb.box(P(um + doorW / 2, r.v0 + 0.45, d + 0.9), dir3, UP, n, cw, 0.45, 0.25, lit ? srgb(80, 56, 38) : srgb(30, 24, 20), null, 1);
        gb.box(P(um + doorW / 2, r.v0 + 0.92, d + 0.9), dir3, UP, n, cw + 0.03, 0.02, 0.28, lit ? srgb(90, 64, 44) : srgb(30, 24, 20), null, 1);
        for (let u = um + doorW / 2 - cw + 0.1; u < um + doorW / 2 + cw - 0.1; u += rng.range(0.12, 0.3)) gb.box(P(u, r.v0 + 0.99, d + 0.9 + rng.range(-0.12, 0.12)), dir3, UP, n, rng.range(0.03, 0.07), rng.range(0.03, 0.07), rng.range(0.03, 0.06), mc(), null, 1);
        tag(k0, em * 0.8);
        // shelving along both side walls (seen obliquely through the glass from the street)
        k0 = gb.vc;
        for (const side of [-1, 1]) {
          const su = side < 0 ? r.u0 - 0.25 + 0.14 : r.u1 + 0.25 - 0.14;
          for (let sv = r.v0 + 0.4; sv < r.v1 + 0.2; sv += H.style.plainFront ? rng.range(0.42, 0.48) : rng.range(0.34, 0.42)) {
            gb.box(P(su, sv, d + bk / 2), dir3, UP, n, 0.13, 0.012, bk / 2 - 0.1, lit ? srgb(66, 48, 34) : srgb(30, 24, 20), null, 1);
            if (H.style.plainFront) { // apothecary shelves: glass bottles with labels, lidded jars, blue-and-white bowls
              const dk = (dz) => 1.15 - 0.75 * Math.min(1, (dz - d) / bk);
              for (let dz = d + 0.25; dz < d + bk - 0.2; dz += rng.chance(0.2) ? rng.range(0.22, 0.4) : rng.range(0.07, 0.16)) {
                const y0 = sv + 0.012; let q = rng.next();
                if (q > 0.9) { const q2 = rng.next(); // extra shapes: stacked bowls, jug, tins, lavender, tall storage jar
                  if (q2 < 0.25) { for (let k = 0; k < rng.int(2, 4); k++) gb.cylinder(P(su, y0 + k * 0.03, dz), P(su, y0 + k * 0.03 + 0.03, dz), [0.05, 0.085], 14, rng.pick([srgb(230, 232, 238), srgb(80, 105, 165)]), true); dz += 0.05; }
                  else if (q2 < 0.45) { gb.cylinder(P(su, y0, dz), P(su, y0 + 0.16, dz), [0.06, 0.045], 12, srgb(225, 220, 205), true); gb.cylinder(P(su, y0 + 0.16, dz), P(su, y0 + 0.2, dz), [0.045, 0.055], 12, srgb(225, 220, 205), false); gb.box(P(su, y0 + 0.11, dz + 0.07), dir3, UP, n, 0.008, 0.04, 0.02, srgb(215, 210, 195)); }
                  else if (q2 < 0.65) { for (let k = 0; k < rng.int(1, 3); k++) gb.cylinder(P(su, y0 + k * 0.07, dz), P(su, y0 + k * 0.07 + 0.065, dz), 0.05, 12, rng.pick([srgb(150, 120, 60), srgb(110, 40, 30), srgb(60, 70, 60)]), true); }
                  else if (q2 < 0.85) { gb.cylinder(P(su, y0, dz), P(su, y0 + 0.14, dz), [0.04, 0.055], 10, srgb(200, 190, 170), true); for (let j = 0; j < 10; j++) { const a = rng.range(0, 6.28), t = rng.range(0.03, 0.12); const top = v3.add(P(su, y0 + rng.range(0.32, 0.45), dz), [Math.cos(a) * t, 0, Math.sin(a) * t]); gb.beam(P(su, y0 + 0.14, dz), top, UP, 0.005, 0.005, srgb(90, 110, 70)); gb.box(top, dir3, UP, n, 0.009, 0.04, 0.009, srgb(130, 100, 170)); } }
                  else { const g0 = gg.vc; gg.cylinder(P(su, y0, dz), P(su, y0 + 0.3, dz), [0.07, 0.075], 14, srgb(190, 180, 150), true); tagG(g0, em * 0.6); gb.cylinder(P(su, y0 + 0.3, dz), P(su, y0 + 0.33, dz), 0.07, 14, srgb(110, 90, 60), true); dz += 0.06; }
                  continue; }
                if (q < 0.55) { const sz = rng.chance(0.25) ? rng.range(1.3, 1.7) : rng.range(0.6, 1.1); const bh = rng.range(0.12, 0.22) * sz, br = rng.range(0.025, 0.042) * sz; const bc = rng.pick([srgb(120, 70, 24), srgb(80, 46, 20), srgb(46, 60, 34), srgb(150, 120, 80), srgb(140, 90, 36), srgb(60, 34, 22), srgb(170, 110, 40), srgb(40, 50, 60)]); const g0 = gg.vc;
                  gg.cylinder(P(su, y0, dz), P(su, y0 + bh, dz), br, 12, bc, true); gg.cylinder(P(su, y0 + bh, dz), P(su, y0 + bh + 0.04, dz), [br, br * 0.4], 12, bc, false); gg.cylinder(P(su, y0 + bh + 0.04, dz), P(su, y0 + bh + 0.09, dz), br * 0.35, 6, bc, true); tagG(g0, em * 0.6 * dk(dz));
                  if (rng.chance(0.5)) gb.cylinder(P(su, y0 + bh * 0.25, dz), P(su, y0 + bh * 0.6, dz), br * 1.04, 12, rng.pick([srgb(200, 185, 150), srgb(170, 150, 110), srgb(120, 50, 36)]), false); }
                else if (q < 0.8) { const jr = rng.range(0.04, 0.08), jh = rng.range(0.08, 0.22); const g0 = gg.vc; gg.cylinder(P(su, y0, dz), P(su, y0 + jh, dz), jr, 12, rng.pick([srgb(170, 160, 140), srgb(150, 120, 70), srgb(120, 84, 44), srgb(90, 70, 50)]), true); tagG(g0, em * 0.6 * dk(dz));
                  gb.cylinder(P(su, y0 + jh, dz), P(su, y0 + jh + 0.025, dz), jr * 0.95, 12, srgb(120, 95, 60), true); if (rng.chance(0.5)) gb.cylinder(P(su, y0 + jh * 0.3, dz), P(su, y0 + jh * 0.65, dz), jr * 1.03, 12, srgb(200, 190, 165), false); }
                else { const br2 = rng.range(0.08, 0.12); gb.cylinder(P(su, y0, dz), P(su, y0 + br2 * 0.6, dz), [br2 * 0.5, br2], 14, rng.pick([srgb(225, 228, 235), srgb(80, 105, 165), srgb(235, 235, 232)]), true); dz += 0.06; }
              }
              continue;
            }
            for (let dz = d + 0.2; dz < d + bk - 0.15; dz += rng.range(0.06, 0.12)) {
              const bh = rng.range(0.06, 0.2), br = rng.range(0.02, 0.045); const bc = mc();
              if (rng.chance(0.2)) { const pc = rng.pick([srgb(235, 232, 225), srgb(70, 100, 160), srgb(200, 190, 170)]); for (let pl = 0; pl < rng.int(3, 8); pl++) gb.cylinder(P(su, sv + 0.012 + pl * 0.012, dz), P(su, sv + 0.022 + pl * 0.012, dz), [0.06, 0.09], 10, lit ? pc : v3.mul(pc, 0.3), true); dz += 0.1; }
              else if (rng.chance(0.85)) { gb.cylinder(P(su, sv + 0.012, dz), P(su, sv + 0.012 + bh, dz), [br, br * (rng.chance(0.5) ? 0.4 : 0.9)], 6, bc, true); if (rng.chance(0.5)) gb.cylinder(P(su, sv + 0.012 + bh, dz), P(su, sv + 0.012 + bh + 0.06, dz), [br * 0.4, br * 0.3], 5, bc, true); }
              else gb.box(P(su, sv + 0.012 + bh / 2, dz), dir3, UP, n, rng.range(0.03, 0.08), bh / 2, rng.range(0.02, 0.05), bc, null, 1);
            }
          }
        }
        tag(k0, em * (H.style.plainFront ? 0.35 : 0.7));
        // window display right behind the glass: a low stand with dense small goods, and a few hanging items
        k0 = gb.vc;
        if (H.style.shopKind || rng.chance(0.7)) { // open shelving rack filling the window, goods facing the street
          const rd = d + 0.45;
          for (let sv = r.v0 + riser + 0.3; sv < r.v1 - 0.5; sv += rng.range(0.42, 0.48)) {
            gb.box(P(um + doorW / 2, sv, rd), dir3, UP, n, (w - doorW) / 2 - 0.1, 0.012, 0.13, lit ? srgb(78, 56, 40) : srgb(30, 24, 20), null, 1);
            for (let u = r.u0 + doorW + 0.1; u < r.u1 - 0.1; u += rng.range(0.09, 0.15)) {
              const zz = rd + rng.range(-0.08, 0.08); const kind2 = rng.next();
              if (H.style.plainFront && rng.chance(H.style.sparse ?? 0.3)) { u += 0.08; continue; }
              if (kind2 < 0.6) { // bottle: body + neck, glassy tones
                const bh = rng.range(0.16, 0.26), br = rng.range(0.035, 0.05); const bc = rng.pick([srgb(150, 96, 36), srgb(110, 66, 28), srgb(64, 74, 44), srgb(180, 160, 120), srgb(170, 116, 52), srgb(120, 40, 26), srgb(90, 50, 30), srgb(200, 140, 60)]);
                const g0 = gg.vc;
                gg.cylinder(P(u, sv + 0.012, zz), P(u, sv + 0.012 + bh, zz), br, 12, lit ? bc : v3.mul(bc, 0.3), true);
                gg.cylinder(P(u, sv + 0.012 + bh, zz), P(u, sv + 0.012 + bh + 0.05, zz), [br, br * 0.4], 12, lit ? bc : v3.mul(bc, 0.3), false);
                gg.cylinder(P(u, sv + 0.012 + bh + 0.05, zz), P(u, sv + 0.012 + bh + 0.1, zz), [br * 0.35, br * 0.35], 6, lit ? bc : v3.mul(bc, 0.3), true);
                tagG(g0, em * 0.65);
                if (rng.chance(0.7)) { const lb = rng.pick([srgb(225, 215, 185), srgb(130, 60, 45), srgb(230, 225, 210), srgb(200, 180, 140)]); gb.cylinder(P(u, sv + 0.012 + bh * 0.25, zz), P(u, sv + 0.012 + bh * 0.62, zz), br * 1.04, 10, lit ? lb : v3.mul(lb, 0.3), false); }
              } else if (kind2 < 0.9) { // jar / bowl
                const jr = rng.range(0.04, 0.07), jh = rng.range(0.07, 0.16); const jc = rng.pick([srgb(220, 214, 200), srgb(110, 130, 175), srgb(190, 160, 110), srgb(160, 110, 60), srgb(140, 120, 90)]);
                if (rng.chance(0.4)) { gb.cylinder(P(u, sv + 0.012, zz), P(u, sv + 0.012 + jh * 0.6, zz), [jr * 0.55, jr * 1.4], 12, lit ? jc : v3.mul(jc, 0.3), true); } else { gb.cylinder(P(u, sv + 0.012, zz), P(u, sv + 0.012 + jh, zz), [jr, jr], 10, lit ? jc : v3.mul(jc, 0.3), true); gb.cylinder(P(u, sv + 0.012 + jh, zz), P(u, sv + 0.03 + jh, zz), [jr * 0.9, jr * 0.9], 10, lit ? srgb(150, 120, 80) : v3.mul(jc, 0.2), true); }
              } else { const gh = rng.range(0.06, 0.15); gb.box(P(u, sv + 0.012 + gh, zz), dir3, UP, n, rng.range(0.012, 0.03), gh, rng.range(0.05, 0.09), mc(), null, 1); } // books / boxes
            }
          }
        }
        const dd = d + 0.22;
        if (H.style.plainFront && lit) { // table lamps with glowing pleated shades on the window stand
          for (let lu = r.u0 + doorW + 0.4; lu < r.u1 - 0.3; lu += rng.range(1.1, 1.6)) {
            const b0 = P(lu, r.v0 + riser, dd + 0.05); const k0 = gb.vc;
            gb.cylinder(b0, v3.add(b0, [0, 0.05, 0]), 0.07, 10, srgb(60, 44, 30), true);
            gb.cylinder(v3.add(b0, [0, 0.05, 0]), v3.add(b0, [0, 0.32, 0]), [0.018, 0.012], 8, srgb(150, 110, 50), false);
            tag(k0, em * 0.5); const k1 = gb.vc;
            gb.cylinder(v3.add(b0, [0, 0.28, 0]), v3.add(b0, [0, 0.46, 0]), [0.17, 0.09], 14, srgb(255, 214, 150), true);
            for (let k = k1; k < gb.vc; k++) gb.ao[k] = 1400;
          }
        }
        gb.box(P(um + doorW / 2, r.v0 + riser - 0.02, dd), dir3, UP, n, (w - doorW) / 2 - 0.05, 0.02, 0.16, lit ? srgb(150, 135, 115) : srgb(40, 36, 30), null, 1);
        for (let u = r.u0 + doorW + 0.06; u < r.u1 - 0.06; u += rng.range(0.05, 0.1)) {
          const gh = rng.range(0.04, 0.2);
          if (H.style.plainFront) { const jr = rng.range(0.04, 0.08); const jc = rng.pick([srgb(225, 222, 212), srgb(110, 130, 175), srgb(180, 140, 90), srgb(150, 96, 36)]); if (rng.chance(0.5)) gb.cylinder(P(u, r.v0 + riser, dd + rng.range(-0.08, 0.08)), P(u, r.v0 + riser + jr * 0.9, dd), [jr * 0.6, jr * 1.5], 12, lit ? jc : v3.mul(jc, 0.3), true); else gb.cylinder(P(u, r.v0 + riser, dd + rng.range(-0.08, 0.08)), P(u, r.v0 + riser + gh + 0.08, dd), [jr * 0.7, jr * 0.6], 10, lit ? jc : v3.mul(jc, 0.3), true); u += 0.06; continue; }
          gb.box(P(u, r.v0 + riser + gh, dd + rng.range(-0.1, 0.1)), dir3, UP, n, rng.range(0.02, 0.05), gh, rng.range(0.02, 0.05), mc(), null, 1);
        }
        for (let u = r.u0 + doorW + 0.15; u < (H.style.plainFront ? -1e9 : r.u1 - 0.15); u += rng.range(0.25, 0.45)) { // hanging items (bags, scarves, prints)
          const hl = rng.range(0.25, 0.6); gb.box(P(u, r.v1 - 0.15 - hl / 2, dd + 0.05), dir3, UP, n, rng.range(0.06, 0.15), hl / 2, 0.01, mc(), null, 1);
        }
        tag(k0, em * 0.65);
      }
      if (lit && det > 0.3 && !sg) { const gb2 = B.get('interiorShop'); for (let lu = r.u0 + doorW + 0.35; lu < r.u1 - 0.2; lu += 0.75) { const k0 = gb2.vc; gb2.cylinder(P(lu, r.v1 + 0.02, d + 0.35), P(lu, r.v1 - 0.06, d + 0.35), [0.05, 0.045], 10, [1, 0.85, 0.6], true); for (let k = k0; k < gb2.vc; k++) gb2.ao[k] = 2500; } }
      if (lit && !H.style.plainFront && W.e.street && this.ctx.params?.shot === 'F05') this.lit.push({ k: 0.2, p: P((r.u0 + r.u1) / 2, r.v1 + 0.9, -2.0), c: lc, kind: 'shop', dir: [-W.o[0] * 0.6, 0.8, -W.o[1] * 0.6] }); // warm wash up the timber storeys
      if (lit && H.style.pent) this.lit.push({ k: 0.45, p: P((r.u0 + r.u1) / 2, r.v1 - 0.5, -0.7), c: lc, kind: 'shop', strong: true, dir: [-W.o[0] * 0.45, 0.89, -W.o[1] * 0.45] }); // window glow washing the wall above
      if (lit && H.style.plainFront) for (const fu of (H.style.pent ? [-0.15, 1.15] : [-0.15, 1.15])) this.lit.push({ k: H.style.pent || fu > 1 ? 1 : 0.4, p: P(r.u0 + (r.u1 - r.u0) * fu, r.v1 - 0.2, -0.9), c: lc, kind: 'shop', strong: true, dir: [-W.o[0] * 0.95, -0.3, -W.o[1] * 0.95] }); // glow from the window onto its piers
      if (lit) this.lit.push({ p: P(um, r.v1 - 0.1, -0.35), c: lc, kind: 'shop', strong: true, dir: [W.o[0] * 0.55, -0.83, W.o[1] * 0.55] });
    }
    wood.box(P(um + doorW / 2, r.v0 + riser / 2, d + 0.03), dir3, UP, n, (w - doorW) / 2, riser / 2, 0.04, sc);
    const bay = !!(H.style.bayOut && hole && det > 0.3);
    if (hole && !H.style.openShop && !bay && !sg) this.glassPane(W, part, r.u0 + doorW, r.v0 + riser, r.u1, r.v1, d + 0.02, H.style.plainFront ? 'glassH' : 'glassT');
    else if (!hole) B.get('glass').quadF(P(r.u0, r.v0 + riser, -0.01), P(r.u1, r.v0 + riser, -0.01), P(r.u1, r.v1, -0.01), P(r.u0, r.v1, -0.01), lit ? v3.mul(lc, 120) : [0, 0, 0], null);
    if (doorW) {
      if (hole && H.style.plainFront && H.style.awnBig) { // solid panelled ox-blood door with a glazed upper panel, brass handle, letter plate (target's near-right door)
        const dd = d + 0.06, gv = r.v0 + (r.v1 - r.v0) * 0.52;
        wood.quadToward(P(r.u0 + 0.05, r.v0 + 0.02, dd), P(r.u0 + doorW - 0.05, r.v0 + 0.02, dd), P(r.u0 + doorW - 0.05, gv, dd), P(r.u0 + 0.05, gv, dd), v3.mul(n, -1).map((x) => -x), sc, null);
        for (const [v0, v1] of [[r.v0 + 0.12, r.v0 + 0.5], [r.v0 + 0.62, gv - 0.1]]) wood.box(P(r.u0 + doorW / 2, (v0 + v1) / 2, dd - 0.015), dir3, UP, n, doorW / 2 - 0.16, (v1 - v0) / 2, 0.012, v3.mul(sc, 1.25));
        wood.box(P(r.u0 + doorW / 2, gv, dd - 0.02), dir3, UP, n, doorW / 2 - 0.05, 0.04, 0.025, sc);
        this.glassPane(W, part, r.u0 + 0.12, gv + 0.04, r.u0 + doorW - 0.12, r.v1 - 0.5, dd + 0.01, 'glassH');
        const br = srgb(170, 130, 60); this.B.get('metal').box(P(r.u0 + doorW - 0.14, r.v0 + 1.0, dd - 0.05), dir3, UP, n, 0.012, 0.08, 0.025, br);
        this.B.get('metal').box(P(r.u0 + doorW / 2, r.v0 + 0.85, dd - 0.03), dir3, UP, n, 0.13, 0.025, 0.006, br);
      } else if (hole) this.glassPane(W, part, r.u0 + 0.08, r.v0 + 0.15, r.u0 + doorW - 0.08, r.v1 - 0.5, d + 0.06);
      wood.box(P(r.u0 + doorW, (r.v0 + r.v1) / 2, d), dir3, UP, n, 0.05, h / 2, 0.05, sc);
      for (const v of [r.v0 + 0.08, r.v1 - 0.46]) wood.box(P(r.u0 + doorW / 2, v, d + 0.06), dir3, UP, n, doorW / 2, 0.07, 0.03, sc);
    }
    if (bay) this.shopBay(W, part, r, doorW, sc, lit);
    const nm = bay ? -1 : Math.max(1, Math.round((w - doorW) / (H.style.plainFront ? 0.85 : 0.34)));
    for (let k = 0; k <= nm; k++) wood.box(P(r.u0 + doorW + (w - doorW) * k / nm, (r.v0 + riser + r.v1) / 2, d), dir3, UP, n, k === 0 || k === nm ? (H.style.plainFront ? 0.085 : 0.06) : (H.style.plainFront ? 0.055 : 0.016), (h - riser) / 2, H.style.plainFront ? 0.06 : (k === 0 || k === nm ? 0.03 : 0.01), sc);
    if (det > 0.25 && !bay) { const nr = H.style.plainFront ? 1 : Math.max(2, Math.round((h - riser - 0.45) / 0.4)); for (let k = 1; k < nr; k++) { const vv = r.v0 + riser + (h - riser - 0.45) * k / nr; wood.box(P(r.u0 + doorW + (w - doorW) / 2, vv, d), dir3, UP, n, (w - doorW) / 2, 0.014, 0.012, sc); } }
    wood.box(P(um, r.v1 - 0.45, d), dir3, UP, n, w / 2, 0.035, 0.045, sc);
    if (det > 0.3) { const nt = Math.max(2, Math.round((w - doorW) / 0.3)); for (let k = 1; k < nt; k++) wood.box(P(r.u0 + doorW + (w - doorW) * k / nt, r.v1 - 0.22, d), dir3, UP, n, 0.016, 0.22, 0.03, sc); }
    // painted wooden shopfront: fascia with moulded panel and lettering, cornice, pilasters with bases and capitals
    const fh = W.shopFh || (W.shopFh = rng.range(0.5, 0.8));
    const fz = rng.range(0.08, 0.16); r.fh = fh;
    const plain = H.style.plainFront;
    if (plain && det > 0.3 && (part.mat === 'stone' || part.mat === 'ashlar')) this.shopJambs(W, part, r);
    if (!plain) {
    wood.box(P(um, r.v1 + fh / 2, -fz / 2), dir3, UP, n, w / 2 + 0.22, fh / 2, fz / 2, sc);
    const ml = v3.mul(sc, 0.75), hi2 = v3.mul(sc, 1.25);
    if (det > 0.2) {
      // moulded panel frame (raised beads) on the fascia
      const pw = w / 2 - 0.05, ph = fh / 2 - 0.09, pc = P(um, r.v1 + fh / 2, -fz - 0.012);
      for (const [dx, dy, hx, hy] of [[0, ph, pw, 0.018], [0, -ph, pw, 0.018], [pw, 0, 0.018, ph], [-pw, 0, 0.018, ph]]) wood.box(v3.add(pc, v3.add(v3.mul(dir3, dx), [0, dy, 0])), dir3, UP, n, hx, hy, 0.014, hi2);
      // lettering-like shapes (no readable text): a centred line of glyph blocks in gilt or cream
      const gold = rng.pick([srgb(160, 130, 70), srgb(190, 182, 165), srgb(150, 118, 60), srgb(175, 170, 160)]);
      const nl = Math.max(5, Math.round(w * rng.range(3.2, 4.6))); const lh = Math.min(0.22, fh * 0.38);
      let lx = -nl * 0.055; const gl = B.get('metal');
      for (let k = 0; k < (this.ctx.params?.glyphs ? nl : 0); k++) {
        const gw = rng.range(0.03, 0.075); const space = rng.chance(0.15) ? 0.06 : 0.012;
        if (lx + gw > w / 2 - 0.2) break;
        const tall = rng.chance(0.2) ? 1.3 : 1; const yy = r.v1 + fh / 2 + (rng.next() - 0.5) * 0.01;
        gl.box(P(um + lx + gw / 2, yy, -fz - 0.02), dir3, UP, n, gw / 2, (lh * tall) / 2, 0.006, gold);
        if (det > 0.45 && rng.chance(0.5)) gl.box(P(um + lx + gw / 2, yy + lh * 0.1, -fz - 0.027), dir3, UP, n, gw * 0.25, lh * 0.32, 0.004, sc);
        lx += gw + space;
      }
    }
    // cornice: stepped mouldings
    wood.box(P(um, r.v1 + fh + 0.03, -fz - 0.03), dir3, UP, n, w / 2 + 0.3, 0.035, fz / 2 + 0.03, ml);
    wood.box(P(um, r.v1 + fh + 0.08, -fz - 0.05), dir3, UP, n, w / 2 + 0.34, 0.025, fz / 2 + 0.05, sc);
    wood.box(P(um, r.v1 - 0.02, -fz / 2 - 0.02), dir3, UP, n, w / 2 + 0.24, 0.025, fz / 2 + 0.02, ml);
    // pilasters
    for (const sgn of [-1, 1]) {
      const pu = um + sgn * (w / 2 + 0.11);
      wood.box(P(pu, (r.v0 + r.v1) / 2, -0.06), dir3, UP, n, 0.11, h / 2, 0.06, sc);
      wood.box(P(pu, r.v0 + 0.15, -0.075), dir3, UP, n, 0.13, 0.15, 0.075, ml);
      wood.box(P(pu, r.v1 - 0.1, -0.08), dir3, UP, n, 0.14, 0.08, 0.08, ml);
      if (det > 0.35) wood.box(P(pu, (r.v0 + r.v1) / 2 + 0.1, -0.125), dir3, UP, n, 0.05, h / 2 - 0.35, 0.008, hi2);
    }
    // raised panel on the stall riser
    if (det > 0.35) { const rc = P(um + doorW / 2, r.v0 + riser / 2, d - 0.015); wood.box(rc, dir3, UP, n, (w - doorW) / 2 - 0.08, riser / 2 - 0.08, 0.012, hi2); }
    }
    let awn = 0;
    if ((rng.chance(0.55) || H.style.awnBig) && H.style.awning !== false) {
      const fb = B.get('fabric'); const ac = H.style.awning || jit(rng.pick(AWN_COL), rng, 0.06);
      const y0 = r.v1 + fh + 0.12 + (H.style.awnBig ? 0.5 : 0), out = H.style.awnBig ? (rng.next(), 1.0) : rng.range(0.8, 1.3), drop = out * (H.style.awnBig ? 0.6 : rng.range(0.45, 0.7));
      const A0 = P(r.u0 - 0.1, y0, -0.12), A1 = P(r.u1 + 0.1, y0, -0.12), F0 = P(r.u0 - 0.1, y0 - drop, -0.12 - out), F1 = P(r.u1 + 0.1, y0 - drop, -0.12 - out);
      // canvas: stripes (or plain faded), sagging between the arms, faded towards the front edge, scalloped valance
      const striped = rng.chance(0.2) && !H.style.awnBig; const c2 = striped ? rng.pick([srgb(232, 226, 210), srgb(210, 200, 180)]) : v3.mul(ac, 0.85);
      const ns = Math.max(4, Math.round((w + 0.2) / (striped ? 0.18 : H.style.awnBig ? 0.08 : 0.3))), nd = H.style.awnBig ? 10 : 4;
      const AP = (t, sd) => { const a2 = v3.lerp(A0, A1, t), f2 = v3.lerp(F0, F1, t); const p = v3.lerp(a2, f2, sd); const sag = 0.14 * Math.sin(Math.PI * sd) * (0.5 + 0.5 * Math.sin(Math.PI * t)) + 0.03 * Math.sin(t * 37) * sd; return [p[0], p[1] - sag, p[2]]; };
      const fadeCol = (c, sd, t = 0.5) => { const f = 0.78 + 0.22 * Math.sin(t * 41 + Math.sin(t * 13) * 2) * Math.sin(t * 17); return c.map((x) => (x * (1 - 0.18 * sd) + 0.04 * sd) * f); };
      for (let k = 0; k < ns; k++) for (let j = 0; j < nd; j++) {
        const t0 = k / ns, t1 = (k + 1) / ns, s0 = j / nd, s1 = (j + 1) / nd;
        const base = striped && k % 2 ? c2 : ac;
        fb.quad(AP(t0, s1), AP(t1, s1), AP(t1, s0), AP(t0, s0), fadeCol(base, (s0 + s1) / 2, (t0 + t1) / 2), null);
      }
      const segs = Math.max(2, Math.round((w + 0.2) / 0.25));
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = (k + 1) / segs; const p0 = v3.lerp(F0, F1, t0), p1 = v3.lerp(F0, F1, t1);
        const dp = 0.2; const pm = v3.lerp(p0, p1, 0.5); const vc = fadeCol(striped && Math.floor(t0 * ns) % 2 ? c2 : ac, 1);
        fb.quad(v3.add(p0, [0, -dp * 0.7, 0]), v3.add(p1, [0, -dp * 0.7, 0]), p1, p0, vc, null);
        fb.triangle(v3.add(p0, [0, -dp * 0.7, 0]), v3.add(pm, [0, -dp, 0]), v3.add(p1, [0, -dp * 0.7, 0]), vc);
      }
      this.B.get('metal').beam(v3.add(F0, [0, -0.02, 0]), v3.add(F1, [0, -0.02, 0]), UP, 0.025, 0.025, IRON); // front rail
      this.B.get('metal').beam(v3.add(A0, [0, 0.03, 0]), v3.add(A1, [0, 0.03, 0]), UP, 0.05, 0.05, srgb(40, 40, 42)); // roller box
      if (det > 0.3) for (const s of [0, 1]) { const u = s ? r.u1 + 0.05 : r.u0 - 0.05; this.B.get('metal').beam(P(u, y0 - drop * 0.9, -0.05), P(u, y0 - drop, -0.1 - out), UP, 0.02, 0.02, IRON); }
      awn = out;
      if (H.style.awnBig && lit && this.ctx.params?.shot === 'F05') this.lit.push({ k: 0.8, p: P(um, y0 + 0.35, -0.45), c: srgb(255, 190, 120), kind: 'shop', dir: [W.o[0] * 0.25, 0.97, W.o[1] * 0.25] }); // wash up the storeys above the big awning
    }
    if (rng.chance(0.75) && det > 0.08 && !H.style.noSign) this.sign(W, part, um + (rng.next() - 0.5) * w * 0.6, r.v1 + fh + rng.range(0.9, 1.4));
    this.shops.push({ W, part, r, H, n: [W.o[0], W.o[1]], dir: [W.dir[0], W.dir[1]], doorW, awn, lit, base: this.W3(W, part.off, um, r.v0, 0), w });
    if (this.ctx.params?.f05dbg) { const b0 = this.W3(W, part.off, um, r.v0, 0); const dd = Math.hypot(b0[0] - 88.4, b0[2] - 97.3); if (dd < 16) console.log('F05SHOP', H.F.id, H.ui, 'e', W.e.i, 'at', b0.map((x) => x.toFixed(1)).join(','), 'd', dd.toFixed(1), 'awn', awn.toFixed(2), 'w', w.toFixed(2), 'kind', H.style.kind); }
  }
  // slate lean-to roof over the ground-floor shops: zinc gutter on its edge, carved oak brackets under it (F05 near left)
  pentRoof(W, shops) {
    const { H, rng, L } = W; const n = [W.o[0], 0, W.o[1]], d3 = [W.dir[0], 0, W.dir[1]];
    const y = Math.max(...shops.map((r) => r.v1)) + 0.55, out = 0.7, rise = 0.45;
    const u0 = 0.05, u1 = L - 0.05; if (W.topAt(u0) < y + rise + 0.2 || W.topAt(u1) < y + rise + 0.2) return;
    const P = (u, v, dd) => this.W3(W, 0, u, v, -dd);
    const slate = this.B.get('slate'), wood = this.B.get('wood'), metal = this.B.get('metal');
    const st = H.style.slateTint || srgb(70, 74, 80);
    slate.quadToward(P(u0, y, out), P(u1, y, out), P(u1, y + rise, 0), P(u0, y + rise, 0), v3.add(UP, n), st, [[0, 0], [u1 - u0, 0], [u1 - u0, 0.85], [0, 0.85]]);
    wood.quadToward(P(u0, y - 0.05, out), P(u1, y - 0.05, out), P(u1, y + rise - 0.05, 0), P(u0, y + rise - 0.05, 0), v3.sub([0, 0, 0], UP), v3.mul(H.style.timber, 0.45), null); // boarded soffit
    for (let ru = u0 + 0.2; ru < u1 - 0.1; ru += 0.42) wood.beam(P(ru, y - 0.1, out - 0.02), P(ru, y + rise - 0.1, 0.0), d3, 0.07, 0.1, v3.mul(H.style.timber, 0.6)); // rafters
    wood.box(P(L / 2, y - 0.08, out - 0.03), d3, UP, n, L / 2 - 0.05, 0.08, 0.03, v3.mul(H.style.timber, 0.9)); // fascia board
    const zinc = srgb(96, 98, 100);
    metal.cylinder(P(u0 - 0.1, y - 0.02, out + 0.08), P(u1 + 0.1, y - 0.02, out + 0.08), 0.085, 14, zinc, true);
    metal.cylinder(P(u0 - 0.1, y + 0.06, out + 0.15), P(u1 + 0.1, y + 0.06, out + 0.15), 0.012, 6, zinc, false); // rolled lip
    const pu = rng.chance(0.5) ? u0 + 0.25 : u1 - 0.25; const g0 = W.groundAtU(pu);
    metal.cylinder(P(pu, y - 0.05, out + 0.08), P(pu, y - 0.4, 0.12), 0.045, 8, zinc, false);
    metal.cylinder(P(pu, y - 0.4, 0.12), P(pu, g0 + 0.12, 0.12), 0.045, 10, zinc, true);
    const piers = []; for (const r of shops) piers.push(r.u0 - 0.3, r.u1 + 0.3);
    for (const u of piers) { if (u < 0.15 || u > L - 0.15) continue; // heavy diagonal oak strut with a carved foot, under the eave
      const tc = v3.mul(H.style.timber, 0.85);
      wood.beam(P(u, y - 1.15, 0.02), P(u, y - 0.02, out - 0.06), n, 0.13, 0.12, tc);
      wood.box(P(u, y - 1.25, 0.05), d3, UP, n, 0.08, 0.14, 0.05, v3.mul(tc, 0.9));
      wood.box(P(u, y - 0.1, out * 0.5), d3, UP, n, 0.07, 0.07, out * 0.5, tc); // joist under the pent
    }
  }

  // projecting shop-window bay (its glazed ends face up and down the lane): ox-blood frame, stall riser, cornice + lead cap,
  // stepped display of bottles / jars / ceramics inside, lit from above
  shopBay(W, part, r, doorW, sc, lit) {
    const { rng } = W; const B = this.B; const n = [W.o[0], 0, W.o[1]], d3 = [W.dir[0], 0, W.dir[1]];
    const P = (u, v, dd) => this.W3(W, part.off, u, v, dd);
    const wood = B.get('paint'), gb = B.get('interiorShop'), gg = B.get('interiorGlass');
    const ua0 = r.u0 + doorW + 0.06, ub0 = r.u1 - 0.04; const bf = this.ctx.params?.bayF ? +this.ctx.params.bayF : (W.H.style.bayFrac ?? 1);
    const ua = bf < 0 ? ub0 - (ub0 - ua0) * -bf : ua0, ub = bf > 0 ? ua0 + (ub0 - ua0) * bf : ub0, b = -(this.ctx.params?.bayD ? +this.ctx.params.bayD : 0.95);
    const v0 = r.v0, vr = r.v0 + 0.62, vt = r.v1 - 0.05, um = (ua + ub) / 2, hw = (ub - ua) / 2;
    const chip = (c) => (rng.chance(0.12) ? mixc(c, srgb(150, 120, 100), 0.35) : jit(c, rng, 0.06, 0.01));
    // stall riser (panelled), floor of the bay, cornice, lead-covered cap sloping back to the wall
    wood.box(P(um, (v0 + vr) / 2, b / 2), d3, UP, n, hw, (vr - v0) / 2, -b / 2, sc);
    for (const [cu, hx] of [[um, hw - 0.1]]) wood.box(P(cu, (v0 + vr) / 2, b - 0.012), d3, UP, n, hx, (vr - v0) / 2 - 0.1, 0.012, v3.mul(sc, 1.2));
    wood.box(P(um, vt + 0.12, b / 2 - 0.03), d3, UP, n, hw + 0.06, 0.13, -b / 2 + 0.05, sc);
    wood.box(P(um, vt + 0.27, b / 2 - 0.05), d3, UP, n, hw + 0.09, 0.03, -b / 2 + 0.08, v3.mul(sc, 0.8));
    this.B.get('metal').quadToward(P(ua - 0.09, vt + 0.3, b - 0.13), P(ub + 0.09, vt + 0.3, b - 0.13), P(ub + 0.09, vt + 0.55, 0), P(ua - 0.09, vt + 0.55, 0), v3.add(UP, v3.mul(n, 0.5)), srgb(70, 72, 76), null);
    // corner posts + front mullions + transoms (front and both ends)
    const post = (u, dd, hx = 0.045) => wood.box(P(u, (vr + vt) / 2, dd), d3, UP, n, hx, (vt - vr) / 2, 0.045, chip(sc));
    post(ua + 0.045, b + 0.045, 0.05); post(ub - 0.045, b + 0.045, 0.05); post(ua + 0.045, -0.04); post(ub - 0.045, -0.04);
    const nf = Math.max(1, Math.round((ub - ua) / 0.75)); for (let k = 1; k < nf; k++) post(ua + (ub - ua) * k / nf, b + 0.04, 0.03);
    const tv = vt - 0.42;
    wood.box(P(um, tv, b + 0.04), d3, UP, n, hw, 0.03, 0.035, sc);
    wood.box(P(um, vr + 0.03, b + 0.04), d3, UP, n, hw, 0.035, 0.045, sc);
    for (const ue of [ua + 0.03, ub - 0.03]) { wood.box(P(ue, tv, b / 2), d3, UP, n, 0.03, 0.03, -b / 2, sc); wood.box(P(ue, (tv + vt) / 2, b / 2), d3, UP, n, 0.025, (vt - tv) / 2, 0.015, sc);
      wood.box(P(ue, vr + 0.03, b / 2), d3, UP, n, 0.035, 0.035, -b / 2, sc); }
    // small panes in the top lights
    for (let k = 1; k < Math.round((ub - ua) / 0.25); k++) wood.box(P(ua + (ub - ua) * k / Math.round((ub - ua) / 0.25), (tv + vt) / 2, b + 0.04), d3, UP, n, 0.012, (vt - tv) / 2, 0.02, sc);
    // glass: front + two ends
    const gH = this.B.get('glassH');
    const bg = b + 0.045; // glass plane inside the posts (no z-fight with post faces)
    gH.quadToward(P(ua, vr, bg), P(ub, vr, bg), P(ub, vt, bg), P(ua, vt, bg), n, [1, 1, 1], null);
    for (const [ue, sgn] of [[ua + 0.045, -1], [ub - 0.045, 1]]) gH.quadToward(P(ue, vr, bg), P(ue, vr, 0), P(ue, vt, 0), P(ue, vt, bg), v3.mul(d3, sgn), [1, 1, 1], null);
    // stepped display inside the bay, goods lit by the shop light
    const em = lit ? 200 : 0; const tag = (bk, k0, e) => { for (let k = k0; k < bk.vc; k++) { const ny = bk.n[k * 3 + 1]; bk.ao[k] = e * (0.3 + 0.6 * Math.max(0, ny)) * rng.range(0.8, 1); } };
    const grng = this.grng || (this.grng = this.ctx.rng('village-goods'));
    if (W.sgShop) this.goods.bay(W.sgShop, { ua, ub, vr, vt, b }); // shopgoods.js
    for (let st = 0; st < (W.sgShop ? 0 : 3); st++) {
      const sv = vr + 0.06 + st * 0.5, sd = b + 0.18 + st * 0.12; if (sv > tv - 0.15) break;
      const k0 = gb.vc; gb.box(P(um, sv, sd), d3, UP, n, hw - 0.08, 0.012, 0.14, lit ? srgb(80, 58, 40) : srgb(30, 24, 20)); tag(gb, k0, em * 0.6);
      for (let u = ua + 0.12; u < ub - 0.1; u += grng.range(0.08, 0.14)) {
        const zz = sd + grng.range(-0.06, 0.06), y0 = sv + 0.012, q = grng.next();
        if (q < 0.45) { const bh = grng.range(0.14, 0.26), br = grng.range(0.03, 0.045); const bc = grng.pick([srgb(150, 96, 36), srgb(110, 66, 28), srgb(64, 74, 44), srgb(190, 175, 140), srgb(200, 150, 70), srgb(120, 40, 26)]); const g0 = gg.vc;
          gg.cylinder(P(u, y0, zz), P(u, y0 + bh, zz), br, 12, bc, true); gg.cylinder(P(u, y0 + bh, zz), P(u, y0 + bh + 0.04, zz), [br, br * 0.4], 12, bc, false); gg.cylinder(P(u, y0 + bh + 0.04, zz), P(u, y0 + bh + 0.09, zz), br * 0.35, 6, bc, true); tag(gg, g0, em * 0.55);
          const k1 = gb.vc; if (grng.chance(0.5)) gb.cylinder(P(u, y0 + bh * 0.25, zz), P(u, y0 + bh * 0.6, zz), br * 1.04, 12, grng.pick([srgb(190, 175, 140), srgb(130, 50, 36)]), false); tag(gb, k1, em * 0.45); }
        else if (q < 0.65) { const r0 = grng.range(0.05, 0.08); const g0 = gg.vc; gg.cylinder(P(u, y0, zz), P(u, y0 + r0 * 1.4, zz), [r0 * 0.7, r0], 12, grng.pick([srgb(200, 170, 110), srgb(160, 100, 50)]), false); gg.cylinder(P(u, y0 + r0 * 1.4, zz), P(u, y0 + r0 * 2.6, zz), [r0, r0 * 0.3], 12, grng.pick([srgb(200, 170, 110), srgb(160, 100, 50)]), true); tag(gg, g0, em * 0.55); } // decanter
        else if (q < 0.85) { const jr = grng.range(0.05, 0.08); const k1 = gb.vc; gb.cylinder(P(u, y0, zz), P(u, y0 + jr * 0.7, zz), [jr * 0.5, jr * 1.2], 14, grng.pick([srgb(170, 172, 180), srgb(70, 92, 150), srgb(150, 110, 70)]), true); tag(gb, k1, em * 0.45); u += 0.04; } // bowl
        else { const k1 = gb.vc; const vh = grng.range(0.1, 0.16); gb.cylinder(P(u, y0, zz), P(u, y0 + vh, zz), [0.035, 0.05], 10, srgb(140, 110, 80), true); // vase of lavender
          for (let j = 0; j < 9; j++) { const a = grng.range(0, 6.28), t = grng.range(0.05, 0.16); const top = v3.add(P(u, y0 + vh + grng.range(0.15, 0.3), zz), [Math.cos(a) * t, 0, Math.sin(a) * t]); gb.beam(P(u, y0 + vh, zz), top, UP, 0.005, 0.005, srgb(90, 110, 70)); gb.box(top, d3, UP, n, 0.008, 0.035, 0.008, srgb(130, 100, 170)); }
          tag(gb, k1, em * 0.6); }
      }
    }
    // a lamp hanging in the bay
    const k2 = gb.vc; gb.cylinder(P(um, vt - 0.05, b / 2), P(um, vt - 0.22, b / 2), [0.04, 0.12], 12, srgb(255, 214, 150), true); for (let k = k2; k < gb.vc; k++) gb.ao[k] = lit ? 1600 : 0;
    if (lit) this.lit.push({ p: P(um, vt - 0.3, b / 2), c: srgb(255, 200, 140), kind: 'shop', strong: true, dir: [W.o[0] * 0.3, -0.95, W.o[1] * 0.3] });
  }

  shopJambs(W, part, r) {
    const { rng, H } = W; const b = this.B.get('blocks'); const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const base = H.style.stoneTint.map((x) => x * 1.0);
    const jt = H.style.jambTone || [0.47, 0.44, 0.38]; const tone = () => { let c = jit(jt, rng, 0.16, 0.03); const g = (c[0] + c[1] + c[2]) / 3; c = c.map((x) => x * 0.8 + g * 0.2); return c.map((x, i) => Math.pow(x, 2.2) * base[i] / Math.max(0.2, base[i])); };
    let v = Math.min(r.v0, W.groundAtU(r.u0), W.groundAtU(r.u1)) - 0.05; let alt = rng.int(0, 1);
    const f5 = this.ctx.params?.shot === 'F05'; // F05: smaller, irregular rubble quoins, darker, as the target's near-right pier
    while (v < r.v1 + 0.05) {
      const bh = f5 ? rng.range(0.2, 0.34) : rng.range(0.3, 0.42);
      for (const [u, s] of [[r.u0, -1], [r.u1, 1]]) { const bw = f5 ? (alt ? 0.26 : 0.4) + rng.range(-0.08, 0.08) : (alt ? 0.32 : 0.5) + rng.range(-0.04, 0.04); const ua = s < 0 ? u - bw : u, ub = s < 0 ? u : u + bw;
        this._lich = rng.chance(0.6) ? rng.range(0.3, 0.6) : 0; this.stoneShape(b, W, part.off, ua, ub, v, v + bh, rng, f5 ? tone().map((x) => x * rng.range(0.55, 0.85)) : tone(), 3, false, n, dir3); this._lich = 0; }
      v += bh; alt ^= 1;
    }
    // lintel: long blocks over the opening
    let u = r.u0 - 0.35; while (u < r.u1 + 0.3 && !H.style.pent) { const bw = Math.min(r.u1 + 0.35 - u, rng.range(0.5, 0.8)); if (bw < 0.15) break; this.stoneShape(b, W, part.off, u, u + bw, r.v1 + 0.0, r.v1 + rng.range(0.32, 0.4), rng, tone().map((x) => x * 0.62), 3, true, n, dir3); u += bw; }
    this.B.get('wood').box(this.W3(W, part.off, (r.u0 + r.u1) / 2, r.v1 - 0.06, 0.02), dir3, UP, n, (r.u1 - r.u0) / 2 + 0.02, 0.09, 0.06, v3.mul(H.style.shopCol || srgb(92, 24, 22), 0.8)); // heavy frame head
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
    const pc = jit(rng.pick([srgb(60, 40, 30), srgb(120, 30, 30), srgb(50, 60, 50), srgb(140, 120, 80), srgb(200, 195, 180), srgb(20, 20, 22)]), rng, 0.06);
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
      if (shape === 9) for (const s2 of [-1, 1]) { // painted picture: figures / scene in bright colours
        const c0 = v3.add(P(u, cy, cz), v3.mul(dir3, s2 * 0.024));
        for (let k = 0; k < 9; k++) { const cc = rng.pick([srgb(230, 80, 60), srgb(70, 140, 210), srgb(240, 210, 80), srgb(120, 190, 90), srgb(200, 120, 200), srgb(245, 240, 230), srgb(240, 150, 60)]);
          metal.box(v3.add(c0, v3.add(v3.mul(n, (rng.next() - 0.5) * pw * 0.6), [0, (rng.next() - 0.5) * ph * 0.6, 0])), n, UP, dir3, rng.range(0.03, 0.08), rng.range(0.04, 0.12), 0.004, cc); }
      }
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
    const ys = W.ys, j = up.off - parts[0].off; const base = parts[0].off;
    const P = (u, v, d) => this.W3(W, base, u, v, d);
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
    if (det > 0.3) { // moulded bressummer: bead, fillet and cavetto runs along the jetty beam
      wood.box(P(L / 2, ys + 0.2, -j - 0.04), dir3, UP, n, L / 2, 0.025, 0.05, v3.mul(tc, 1.2));
      wood.box(P(L / 2, ys + 0.12, -j - 0.075), dir3, UP, n, L / 2, 0.018, 0.018, v3.mul(tc, 1.3));
      wood.box(P(L / 2, ys + 0.02, -j - 0.04), dir3, UP, n, L / 2, 0.02, 0.04, v3.mul(tc, 0.85));
    }
    if (det > 0.15) {
      const nc = Math.max(2, Math.round(L / 0.75));
      for (let k = 0; k <= nc; k++) {
        const u = 0.1 + (L - 0.2) * k / nc;
        // sloped corbel: two boxes stepped
        wood.box(P(u, ys - 0.12, -j * 0.5), dir3, UP, n, 0.07, 0.11, j * 0.5, v3.mul(tc, 0.9));
        if (det > 0.35) wood.box(P(u, ys - 0.3, -j * 0.25), dir3, UP, n, 0.06, 0.08, j * 0.25, v3.mul(tc, 0.85));
        if (det > 0.35) { wood.box(P(u, ys - 0.44, -j * 0.12), dir3, UP, n, 0.05, 0.06, j * 0.12, v3.mul(tc, 0.8)); wood.cylinder(P(u - 0.065, ys - 0.2, -j * 0.55), P(u + 0.065, ys - 0.2, -j * 0.55), 0.05, 8, v3.mul(tc, 0.95), true); } // carved corbel: stepped profile with a rolled nose
        if (det > 0.3 && k % 3 === 0 && W.topAt(u) > ys) { wood.beam(P(u, ys - 0.9, -0.02), P(u, ys - 0.12, -j - 0.02), n, 0.12, 0.1, v3.mul(tc, 0.8)); wood.box(P(u, ys - 1.0, -0.04), dir3, UP, n, 0.07, 0.12, 0.04, v3.mul(tc, 0.75)); }
      }
    }
  }

  // ------------------------------------------------------------------ half-timbering on the upper part
  timbers(W, part, ops) {
    const { H, rng, det, L } = W; const S = H.style; const B = this.B;
    const n = [W.o[0], 0, W.o[1]], dir3 = [W.dir[0], 0, W.dir[1]];
    const off = part.off; const P = (u, v, d) => this.W3(W, off, u, v, d);
    const wood = B.get('wood'); const tc = S.timber; const f05 = this.ctx.params?.shot === 'F05'; const t = f05 ? 0.19 : 0.14, pz = f05 ? 0.09 : 0.06;
    const lv = H.levels; const ys = W.ys;
    const bands = [];
    for (let li = 1; li < lv.length; li++) bands.push([lv[li], li + 1 < lv.length ? lv[li + 1] : H.eave]);
    // gable band(s) above the eave
    let topMax = 0; for (let u = 0; u <= L; u += 0.25) topMax = Math.max(topMax, W.topAt(u));
    if (topMax > H.eave + 0.6) bands.push([H.eave, topMax]);
    for (let k = bands.length - 1; k >= 0; k--) { const [b0, b1] = bands[k]; if (b1 <= part.y0 + 0.05 || b0 >= part.y1 - 0.05) bands.splice(k, 1); else bands[k] = [Math.max(b0, part.y0), Math.min(b1, part.y1)]; }
    const win = ops.filter((r) => r.v0 >= part.y0 - 1e-3 && r.v1 <= part.y1 + 1e-3);
    const tcj = () => jit(tc, rng, 0.06, 0.01);
    const studSp = rng.range(0.65, 1.0);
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
    if (tops.length > 2 && part.y1 === Infinity) for (let k = 0; k < tops.length - 1; k++) {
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
    const zinc = rng.chance(0.7) ? srgb(92, 95, 98) : srgb(52, 54, 56);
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
    const step = W.e.street ? 6.5 : 11;
    for (let u = 1.2; u < L - 1.0; u += 2.5) {
      const x = e.a[0] + e.dir[0] * u, z = e.a[1] + e.dir[1] * u;
      if (this.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < (H.style.lantern ? 3 : step))) continue;
      const y = Math.max(W.groundAtU(u) + 3.3, H.levels[0] + 3.1) + (W.e.street ? 0.75 : 0);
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
