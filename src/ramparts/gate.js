// Porte du Roi (king's gate) with the Logis du Roi (town hall) above it.
// References: cook/refs/R09.jpg, cook/refs/streets/w010 w014 w053 (west face) and w022 (east face on the Grande Rue).
// West face: low pointed arch with chamfered voussoirs and raised portcullis, deep vertical slots for the lifting beams,
// projecting avant-corps (corbelled base, wave relief, shield between two pinnacled colonnettes, trefoil frieze),
// machicolation corbels, Logis wall with two small openings, slate roof; drawbridge with lattice railings and chains,
// postern door, plaque, cross-shaped loophole. East face: round arch, string course, two shields, Gothic niche with
// a statue of the Virgin, small-paned windows with flower boxes, flag.
// Local frame: O = west face at the passage axis, U along the face (towards the south), V into the passage (east).
import * as THREE from 'three';
import { K } from './stone.js';
import { quadN } from './walls.js';
import { blockBox, blockFace, stone } from './blocks.js';

export const GATE = { O: [41.2, 116.3], U: [0.262, 0.965], V: [0.965, -0.262], g: 8.7, vS: 0.42 };   // vS: depth of the west arch (thin ring, target F04)
// floor height of the Porte du Roi passage at world (x, z), or null outside it (used to sink the terrain mesh)
export function passageFloorAt(x, z) {
  const { O, U, V, g } = GATE; const dx = x - O[0], dz = z - O[1];
  const u = dx * U[0] + dz * U[1], v = dx * V[0] + dz * V[1];
  if (Math.abs(u) > 2.0 || v < -0.3 || v > 8.3) return null;
  const yB = GATE.yB ?? 11.03; const vS = GATE.vS; return v < vS ? g + 0.07 : g + 0.07 + (yB - g - 0.07) * Math.min(1, (v - vS) / (7.9 - vS));
}

export function buildGate(gb, ctx, o) {
  const { O, U, V, g, vS } = GATE;
  const E = g + 12.6, ridge = 24.9;            // eave, ridge
  const u0 = -4.4, u1 = 4.6, v1 = 7.9;
  const ge = 11.0;                              // street level at the east end
  const W = (u, y, v) => [O[0] + u * U[0] + v * V[0], y, O[1] + u * U[1] + v * V[1]];
  const rng = o.rng;
  let seedN = 0; const sd = (kind, top = E, base = g) => [kind, 300 + (seedN++) * 7.13 + rng.next(), top, base];
  const IRON = [K.IRON, 0, 0, 0], VOID = [K.VOID, 0, 0, 0];
  const bo = { yTop: E, yBase: g, hMin: 0.24, hMax: 0.56, wMin: 0.3, wMax: 1.0, proud: 0.018, kind: 21, split: 0.3, tight: true };
  const boP = { ...bo, hMin: 0.2, hMax: 0.4, wMin: 0.3, wMax: 0.72, proud: 0.03, kind: 15 };   // small rubble lining the passage
  // local rectangles [u0, u1, y0, y1, vFace] kept free of geometric stones (carvings, niche, windows)
  const EXCL = [[0.2, 1.3, g + 6.9, g + 11.0, 7.9], [-1.2, 0.1, g + 8.9, g + 10.45, 7.9], [-1.1, 0.1, g + 11.2, g + 12.6, 7.9], [-2.3, 2.3, g + 6.5, g + 6.85, 7.9]];
  const toLocal = (p) => { const dx = p[0] - O[0], dz = p[2] - O[1]; return [dx * U[0] + dz * U[1], p[1], dx * V[0] + dz * V[1]]; };
  const free = (p) => { const l = toLocal(p); return !EXCL.some((r) => l[0] > r[0] && l[0] < r[1] && l[1] > r[2] && l[1] < r[3] && Math.abs(l[2] - r[4]) < 0.4); };
  // box in local coords: u range, y range, v range; near the camera ashlar becomes real stones on mortar
  const B = (ua, ub, ya, yb, va, vb, kind, skip = '', s = null, blk = bo) => {
    const c = W((ua + ub) / 2, (ya + yb) / 2, (va + vb) / 2);
    if ((kind === K.ASHLAR || kind === K.RUBBLE) && o.near && o.near(c, Math.max(ub - ua, yb - ya, vb - va) / 2)) {
      const st = s || sd(kind);
      mortarBox(gb, c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, [K.MORTAR, st[1], st[2], st[3]], skip);
      const faces = 'fklr'.split('').filter((f) => !skip.includes(f)).join('');
      blockBox(gb, c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, rng, (p) => o.near(p, 2) && free(p), blk, faces);
      return;
    }
    gb.box(c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, s || sd(kind), skip);
  };
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-U[0], 0, -U[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(V[0], 0, V[1])).setPosition(O[0], 0, O[1]);
  const addShape = (shape, depth, v0, kind, curveSegments = 16, bevel = null) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: !!bevel, ...(bevel || {}), curveSegments });
    geo.translate(0, 0, v0); geo.applyMatrix4(M);
    gb.addGeometry(geo, sd(kind));
  };
  // ---- arches: span 2*hs, springing ys, rise h (two-centred, concentric rings with `grow`)
  const arch = (hs, ys, h) => { const R = (h * h + hs * hs) / (2 * hs); return { hs, ys, h, R, cx: R - hs }; };
  const archPts = (A, grow = 0, n = 14) => {
    const r = A.R + grow; const pts = [];
    const aTop = Math.atan2(Math.sqrt(Math.max(0, r * r - A.cx * A.cx)), -A.cx);
    for (let i = 0; i <= n; i++) { const a = Math.PI + (aTop - Math.PI) * i / n; pts.push([A.cx + Math.cos(a) * r, A.ys + Math.abs(Math.sin(a)) * r]); }
    for (let i = n - 1; i >= 0; i--) { const p = pts[i]; pts.push([-p[0], p[1]]); }
    return pts;
  };
  const archY = (A, u, grow = 0) => { const r = A.R + grow; const du = Math.abs(u) + A.cx; return A.ys + Math.sqrt(Math.max(0, r * r - du * du)); };
  const hole = (A, grow, yBot) => { const p = new THREE.Path(); const pts = archPts(A, grow); p.moveTo(A.hs + grow, yBot); for (const q of pts) p.lineTo(-q[0], q[1]); p.lineTo(-(A.hs + grow), yBot); p.closePath(); return p; };
  const rect = (ua, ub, ya, yb) => { const s = new THREE.Shape(); s.moveTo(-ua, ya); s.lineTo(-ub, ya); s.lineTo(-ub, yb); s.lineTo(-ua, yb); s.closePath(); return s; };
  const voussoirs = (A, ring, vA, depth, n, kind = K.MONO) => {
    const pin = archPts(A, 0, n), pout = archPts(A, ring, n);
    for (let i = 0; i < pin.length - 1; i++) {
      const a = pin[i], b = pin[i + 1], c = pout[i + 1], d = pout[i];
      const s2 = new THREE.Shape(); s2.moveTo(-a[0], a[1]); s2.lineTo(-b[0], b[1]); s2.lineTo(-c[0], c[1]); s2.lineTo(-d[0], d[1]); s2.closePath();
      const geo = new THREE.ExtrudeGeometry(s2, { depth, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 1 });
      const cxs = (-a[0] - b[0] - c[0] - d[0]) / 4, cys = (a[1] + b[1] + c[1] + d[1]) / 4;
      geo.translate(-cxs, -cys, 0); geo.scale(0.955, 0.955, 1); geo.translate(cxs, cys, vA);
      geo.applyMatrix4(M); gb.addGeometry(geo, sd(kind));
    }
  };
  const jambs = (A, y0, vA, vB, kJ = K.MONO) => {
    for (let y = y0, k = 0; y < A.ys - 0.05; k++) {
      const h = Math.min(0.4 + (k % 2) * 0.1, A.ys - y);
      for (const s of [-1, 1]) {
        const w = k % 2 ? 0.72 : 0.48;
        const ua = s < 0 ? -A.hs - w : A.hs, ub = s < 0 ? -A.hs : A.hs + w;
        const c = W((ua + ub) / 2, y + h / 2, (vA + vB) / 2);
        if (kJ === 23 && o.near && o.near(c, 1)) {   // weathered jamb stone: dark bed box + pillowed front and reveal faces
          mortarBox(gb, c, U[0], U[1], (ub - ua) / 2, h / 2, (vB - vA) / 2, [K.MORTAR, 7, E, g], '');
          const jo = { proud: 0.03, yTop: E, yBase: g, tight: true };
          stone(gb, (t, yy) => ({ p: W(t, yy, vA), n: [-V[0], 0, -V[1]] }), ua, ub, y, y + h, rng, 23, jo);
          const ue = s < 0 ? ub : ua; stone(gb, (t, yy) => ({ p: W(ue, yy, t), n: [-U[0] * s, 0, -U[1] * s] }), vA, vB, y, y + h, rng, 23, jo);
        } else B(ua, ub, y + 0.008, y + h - 0.008, vA, vB, kJ);
      }
      y += h;
    }
  };
  const near = (p, m = 0) => !!(o.near && o.near(p, m));
  const gNear = near(W(0, g + 3, 2), 8);

  // ================================================================ masses
  const A0 = arch(1.65, g + 2.6, 2.0);          // west arch (two-centred, pointed)
  const A1 = arch(1.72, g + 3.1, 2.2);           // passage vault + east arch (higher: the street rises)
  // west front slab with the arch (v 0 .. 0.9)
  { const s = rect(-2.35, 2.35, g - 0.8, g + 5.3); s.holes.push(hole(A0, 0, g - 0.7)); if (gNear) addShape(s, vS - 0.02, 0.02, 21); else addShape(s, vS, 0, K.ASHLAR); }
  // passage lining + vault (v 0.9 .. v1)
  { const s = rect(-2.35, 2.35, g - 0.8, g + 6.5); s.holes.push(hole(A1, 0, g - 0.7)); addShape(s, v1 - vS, vS, 24); }
  B(-2.35, 2.35, g + 5.3, g + 6.5, 0, vS, K.ASHLAR, 'b');
  B(-2.35, 2.35, g + 6.5, E, 0, v1, K.ASHLAR, 'b', null, { ...bo, hMin: 0.22, hMax: 0.44, wMin: 0.3, wMax: 0.8, proud: 0.02 });
  // piers and slot columns
  B(u0, -2.8, g - 0.8, E, 0, v1, K.ASHLAR);
  B(2.8, u1, g - 0.8, E, 0, v1, K.ASHLAR);
  for (const s of [-1, 1]) {
    const ua = s < 0 ? -2.8 : 2.35, ub = s < 0 ? -2.35 : 2.8;
    B(ua, ub, g - 0.8, g + 6.5, 0, v1, K.ASHLAR);              // under the slot
    B(ua, ub, g + 6.5, g + 10.45, 0.55, v1, K.ASHLAR, 'b');    // slot back (recessed)
    B(ua, ub, g + 10.45, E, 0, v1, K.ASHLAR, 'b');
    B(ua - 0.01, ub + 0.01, g + 6.46, g + 6.56, -0.02, 0.56, K.MONO);   // slot sill
  }
  if (gNear) {
    // stones on the west slab around the arch and in the passage
    const clear = (p) => { const du = (p[0] - O[0]) * U[0] + (p[2] - O[1]) * U[1]; return Math.abs(du) > A0.hs + 0.6 || p[1] > archY(A0, du, 0.6) + 0.02; };
    blockFace(gb, (s2, y) => ({ p: W(s2, y, 0), n: [-V[0], 0, -V[1]] }), -2.35, 2.35, () => g - 0.8, () => g + 5.3, rng, (p) => clear(p) && near(p, 3), bo);
    const clearE = (p) => { const du = (p[0] - O[0]) * U[0] + (p[2] - O[1]) * U[1]; return Math.abs(du) > A1.hs + 0.8 || p[1] > archY(A1, du, 0.8) + 0.05; };
    blockFace(gb, (s2, y) => ({ p: W(-s2, y, v1), n: [V[0], 0, V[1]] }), -2.35, 2.35, () => ge - 0.8, () => g + 6.5, rng, (p) => clearE(p) && near(p, 3), bo);
    for (const sgn of [-1, 1]) {
      blockFace(gb, (s2, y) => ({ p: W(sgn * A1.hs, y, s2), n: [-U[0] * sgn, 0, -U[1] * sgn] }), vS, v1, () => g - 0.6, () => A1.ys, rng, (p) => near(p, 3), boP);
      blockFace(gb, (s2, y) => ({ p: W(sgn * A0.hs, y, s2), n: [-U[0] * sgn, 0, -U[1] * sgn] }), 0.04, vS - 0.04, () => g - 0.6, () => A0.ys, rng, (p) => near(p, 3), bo);
    }
  }
  // paved passage floor rising from the drawbridge to the Grande Rue; every vertex stays above the real terrain mesh
  // (ctx.registry.terrain.heightAt) so the interpolated ground under the building never shows through
  {
    const th = ctx.registry.terrain?.heightAt || ((x, z) => ctx.site.groundAt(x, z));
    const exitG = ((p) => ctx.site.groundAt(p[0], p[2]))(W(0, 0, v1 + 1.0));
    const yA = g + 0.07, yB = Math.min(ge + 0.03, exitG + 0.05), NV = 20, NU = 6; GATE.yB = yB;
    const grid = [];
    for (let i = 0; i <= NV; i++) {
      const vv = -0.05 + i * (v1 + 0.1) / NV; const hw2 = vv < vS ? A0.hs : A1.hs; const row = [];
      const ramp = vv < vS ? yA : yA + (yB - yA) * (vv - vS) / (v1 - vS);
      for (let j = 0; j <= NU; j++) {
        const uu = -hw2 + 2 * hw2 * j / NU; const p = W(uu, 0, vv);
        const y = ramp + 0.012 * Math.sin(uu * 7.0 + vv * 3.0) * Math.sin(vv * 5.0); void th; void p;
        row.push(W(uu, y, vv));
      }
      grid.push(row);
    }
    for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) {
      const k = -0.05 + (i + 0.5) * (v1 + 0.1) / NV > vS ? 14 : K.FLAG;
      quadN(gb, grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j], [0, 1, 0], [k, 66 + i, E, g]);
    }
    for (const j of [0, NU]) for (let i = 0; i < NV; i++) { const a2 = grid[i][j], b2 = grid[i + 1][j]; quadN(gb, a2, b2, [b2[0], b2[1] - 1, b2[2]], [a2[0], a2[1] - 1, a2[2]], [U[0] * (j ? -1 : 1), 0, U[1] * (j ? -1 : 1)], [15, 67, E, g]); }
  }
  // rounded geometric cobbles on the passage floor near the camera (wet, reflecting the lanterns)
  if (gNear) {
    const fy = (vv) => (vv < vS ? g + 0.07 : g + 0.07 + ((GATE.yB ?? ge) - g - 0.07) * Math.min(1, (vv - vS) / (v1 - vS)));
    // irregular packing: jittered rows (staggered), each cobble a squarish dome with its own size, aspect and rotation
    const sp = 0.15; let row = 0;
    for (let vv = 0.02; vv < v1 + 0.02; vv += sp * (0.84 + 0.16 * rng.next()), row++) {
      const hw2 = (vv < vS ? A0.hs : A1.hs) - 0.06; const off = (row % 2) * sp * 0.5 + rng.next() * 0.05;
      for (let uu = -hw2 + off; uu < hw2; uu += sp * (0.95 + 0.25 * rng.next())) {
        const cu = uu + (rng.next() - 0.5) * 0.035, cv = vv + (rng.next() - 0.5) * 0.04;
        if (Math.abs(cu) > hw2 + 0.02) continue;
        cobble(gb, W, fy, cu, cv, 0.066 + rng.next() * 0.03, 0.06 + rng.next() * 0.02, (rng.next() - 0.5) * 0.5, 0.008 + rng.next() * 0.009, [22, rng.next() * 1000, E, g - 2]);
      }
    }
    // thin water film between the cobbles (fills the joints, mirrors the lanterns as long streaks; kind 25)
    { const NVf = 48, NUf = 8;
      for (let i = 0; i < NVf; i++) for (let j = 0; j < NUf; j++) {
        const va = 0.0 + i * (v1 + 0.02) / NVf, vb = va + (v1 + 0.02) / NVf; const hw2 = (va < vS ? A0.hs : A1.hs) - 0.02;
        const ua = -hw2 + 2 * hw2 * j / NUf, ub = ua + 2 * hw2 / NUf; const P2 = (u, v) => W(u, fy(v) + 0.0035, v);
        quadN(gb, P2(ua, va), P2(ub, va), P2(ub, vb), P2(ua, vb), [0, 1, 0], [25, 5, E, g - 2]);
      } }
  }
  // worn granite threshold under the west arch (dished in the middle by centuries of feet)
  gb.box(W(0, g + 0.02, 0.3), U[0], U[1], A0.hs + 0.05, 0.1, 0.42, [K.FLAG, 61, E, g], 'b', (i, k) => g + 0.12 - (Math.abs(i) < 0.5 ? 0 : 0) - 0.03 * (1 - Math.abs(i)));
  // west arch: voussoirs (chamfered) + jambs + portcullis groove
  voussoirs(A0, 0.55, -0.06, vS + 0.05, 10, 23);
  jambs(A0, g - 0.6, -0.1, vS - 0.03, 23);
  // ================================================================ avant-corps
  const ac0 = g + 5.3, ac1 = g + 9.35, aw = 2.3, ad = -0.72;
  B(-aw, aw, ac0 + 0.35, ac1, ad, 0, K.ASHLAR, 'f', null, { ...bo, hMin: 0.3, hMax: 0.5 });
  gb.box(W(0, (ac0 + 0.35 + ac1) / 2, ad / 2), U[0], U[1], aw, (ac1 - ac0 - 0.35) / 2, -ad / 2, sd(K.ASHLAR), 'bklrt');
  // corbelled base: sloped course from the wall face out to the panel front
  {
    const a = W(-aw, ac0, 0), b = W(aw, ac0, 0), c = W(aw, ac0 + 0.35, ad), d = W(-aw, ac0 + 0.35, ad);
    const n = [-V[0] * 0.43, -0.9, -V[1] * 0.43];
    for (let i = 0; i < 6; i++) { // individual sloped stones with joints
      const t0 = i / 6 + 0.003, t1 = (i + 1) / 6 - 0.003; const L = (p, q, t) => p.map((x, j) => x + (q[j] - x) * t);
      quadN(gb, L(a, b, t0), L(a, b, t1), L(d, c, t1), L(d, c, t0), n, sd(gNear ? 21 : K.MONO));
    }
    for (const s of [-1, 1]) { const uu = s * aw; quadN(gb, W(uu, ac0, 0), W(uu, ac0 + 0.35, 0), W(uu, ac0 + 0.35, ad), W(uu, ac0 + 0.35, ad), [U[0] * s, 0, U[1] * s], sd(K.MONO)); }
  }
  // wave relief ("les flots"): three carved blocks of wavy ribs
  for (let b3 = 0; b3 < 3; b3++) {
    const ua = -2.0 + b3 * 1.36, ub = ua + 1.3;
    for (let r = 0; r < 4; r++) {
      const y = ac0 + 0.55 + r * 0.12;
      for (let i = 0; i < 9; i++) {
        const uu = ua + (i + 0.5) * (ub - ua) / 9; const ph = Math.sin(uu * 3.1 + r * 1.7 + b3) * 0.045;
        B(uu - 0.075, uu + 0.075, y + ph, y + ph + 0.1, ad - 0.12, ad, 16);
      }
    }
  }
  // shield between two pinnacled colonnettes
  {
    const sh = new THREE.Shape();
    sh.moveTo(0.42, 0.42); sh.lineTo(-0.42, 0.42); sh.lineTo(-0.42, 0.0); sh.quadraticCurveTo(-0.4, -0.38, 0, -0.62); sh.quadraticCurveTo(0.4, -0.38, 0.42, 0.0); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.035, bevelSegments: 2 });
    geo.translate(0, ac0 + 2.35, ad - 0.1); geo.applyMatrix4(M); gb.addGeometry(geo, sd(16));
    for (const s of [-1, 1]) {
      const uu = s * 1.85;
      B(uu - 0.07, uu + 0.07, ac0 + 1.25, ac0 + 3.1, ad - 0.09, ad, 16);
      const tip = W(uu, ac0 + 3.55, ad - 0.05); const b0 = W(uu - 0.1, ac0 + 3.1, ad - 0.1), b1 = W(uu + 0.1, ac0 + 3.1, ad - 0.1), b2 = W(uu + 0.1, ac0 + 3.1, ad), b3 = W(uu - 0.1, ac0 + 3.1, ad);
      quadN(gb, b0, b1, tip, tip, [-V[0], 0.3, -V[1]], sd(16)); quadN(gb, b1, b2, tip, tip, [U[0], 0.3, U[1]], sd(16)); quadN(gb, b3, b0, tip, tip, [-U[0], 0.3, -U[1]], sd(16));
      B(uu - 0.12, uu + 0.12, ac0 + 1.1, ac0 + 1.26, ad - 0.12, ad, 16);
    }
  }
  // trefoil frieze under a moulded cornice
  for (let i = 0; i < 8; i++) {
    const uc = -1.95 + i * 0.557, w2 = 0.27, yb = ac1 - 0.78;
    const sh = new THREE.Shape();
    sh.moveTo(-(uc - w2), yb); sh.lineTo(-(uc - w2 + 0.03), yb + 0.18); sh.quadraticCurveTo(-(uc - 0.13), yb + 0.3, -uc, yb + 0.42);
    sh.quadraticCurveTo(-(uc + 0.13), yb + 0.3, -(uc + w2 - 0.03), yb + 0.18); sh.lineTo(-(uc + w2), yb); sh.lineTo(-(uc + w2), yb + 0.52); sh.lineTo(-(uc - w2), yb + 0.52); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false, curveSegments: 5 });
    geo.translate(0, 0, ad - 0.06); geo.applyMatrix4(M); gb.addGeometry(geo, sd(16));
    // little pendant cusp between arcs
    const cusp = W(uc + w2, yb - 0.06, ad - 0.05); B(uc + w2 - 0.03, uc + w2 + 0.03, yb - 0.08, yb + 0.05, ad - 0.07, ad, 16);
    void cusp;
  }
  B(-aw - 0.06, aw + 0.06, ac1 - 0.26, ac1 - 0.1, ad - 0.12, 0, 16);
  // ================================================================ machicolation corbels + band + upper wall
  const yc0 = ac1, yc1 = ac1 + 1.08;
  const corb = (uc, projMax, kind = 17) => {
    for (let k = 0; k < 3; k++) {
      const proj = projMax * (0.42 + 0.29 * k); const ya = yc0 + k * 0.36, yb2 = ya + 0.36;
      B(uc - 0.17, uc + 0.17, ya + 0.006, yb2 - 0.006, -proj, 0.1, kind, 'k');
      if (k === 0) { // rounded (quarter-round) underside of the lowest stone
        const a = W(uc - 0.17, ya + 0.006, -proj), b = W(uc + 0.17, ya + 0.006, -proj), c = W(uc + 0.17, ya - 0.14, -proj * 0.45), d = W(uc - 0.17, ya - 0.14, -proj * 0.45);
        quadN(gb, a, b, c, d, [-V[0] * 0.7, -0.7, -V[1] * 0.7], sd(kind));
        quadN(gb, d, c, W(uc + 0.17, ya - 0.2, 0), W(uc - 0.17, ya - 0.2, 0), [-V[0] * 0.3, -0.95, -V[1] * 0.3], sd(kind));
      }
    }
  };
  for (const uc of [-2.2, -1.32, -0.44, 0.44, 1.32, 2.2]) corb(uc, ad - 0.12 < 0 ? 0.95 : 0.9);
  for (const uc of [-3.85, -3.15, 3.2, 3.95]) corb(uc, 0.55);
  B(-2.62, 2.62, yc1, yc1 + 0.28, -1.0, 0, K.MONO, 'k');
  B(u0, -2.62, yc1, yc1 + 0.24, -0.62, 0, K.MONO, 'k');
  B(2.62, u1, yc1, yc1 + 0.24, -0.62, 0, K.MONO, 'k');
  B(-2.62, 2.62, yc1 + 0.28, E, -0.82, 0, K.ASHLAR, 'k');       // projecting parapet-wall over the machicolations
  // dark machicolation openings between the corbels (seen from below)
  for (let i = 0; i < 5; i++) { const ua = -2.2 + i * 0.88 + 0.19, ub = ua + 0.5; B(ua, ub, yc1 - 0.02, yc1 - 0.005, -0.7, -0.05, K.VOID, 'tk', VOID); }
  // small openings in the Logis wall (w014 / w053)
  const opening = (uc, yc, w, h, vFace) => {
    B(uc - w / 2, uc + w / 2, yc - h / 2, yc + h / 2, vFace - 0.03, vFace + 0.25, K.VOID, 'k', VOID);
    B(uc - w / 2 - 0.12, uc + w / 2 + 0.12, yc - h / 2 - 0.14, yc - h / 2, vFace - 0.06, vFace + 0.2, K.MONO, 'k');
    B(uc - w / 2 - 0.16, uc + w / 2 + 0.16, yc + h / 2, yc + h / 2 + 0.2, vFace - 0.05, vFace + 0.2, K.MONO, 'k');
  };
  opening(-1.55, E - 1.25, 0.16, 0.62, -0.82);
  opening(1.35, E - 1.0, 0.5, 0.5, -0.82);
  // eave cornice
  B(u0 - 0.05, u1 + 0.05, E - 0.18, E, -1.0, v1 + 0.15, K.MONO, '');
  // ================================================================ drawbridge, beams, chains, railings
  const deckL = 4.3;
  B(-1.68, 1.68, g - 0.12, g + 0.1, -deckL, -0.02, K.WOOD, '', [K.WOOD, 77, E, g]);
  for (let i = 0; i < 18; i++) { const vv = -deckL + i * deckL / 18; B(-1.7, 1.7, g + 0.1, g + 0.12, vv + 0.01, vv + deckL / 18 - 0.012, K.WOOD, 'b', [K.WOOD, 80 + i * 3.3, E, g]); }
  B(-1.7, 1.7, g + 0.1, g + 0.135, -1.15, -0.02, K.FLAG, 'b', [K.FLAG, 61, E, g]);   // worn stone apron in front of the threshold (target)
  for (const s of [-1, 1]) B(s * 1.5 - 0.14, s * 1.5 + 0.14, g - 0.55, g - 0.12, -deckL, 0, K.WOOD, '', [K.WOOD, 79 + s, E, g]);
  // iron straps across the deck and the hinge plates at the threshold
  for (const vv of [-1.6, -2.9, -4.05]) for (const s of [-1, 1]) B(s * 0.9 - 0.7, s * 0.9 + 0.7, g + 0.12, g + 0.13, vv - 0.04, vv + 0.04, K.IRON, 'b', IRON);
  // railings (posts, rails, lattice infill) on both sides
  for (const s of [-1, 1]) {
    const uu = s * 1.78; const s6 = [K.WOOD, 250 + s, E, g];
    for (let k = 0; k <= 4; k++) { const vv = -deckL + 0.08 + k * (deckL - 0.16) / 4; B(uu - 0.08, uu + 0.08, g - 0.1, g + 0.9, vv - 0.08, vv + 0.08, K.WOOD, 'b', [K.WOOD, 230 + k * 7.3 + s, E, g]); }
    B(uu - 0.075, uu + 0.075, g + 0.86, g + 0.98, -deckL, 0, K.WOOD, '', [K.WOOD, 260 + s, E, g]);
    for (const yy of [g + 0.56, g + 0.16]) B(uu - 0.05, uu + 0.05, yy - 0.055, yy + 0.055, -deckL, 0, K.WOOD, '', s6);
    const LI = [K.IRON, 3, 0, 0];
    for (let k = 0; k < 22; k++) { // diagonal wrought-iron lattice between the lower rails (target: diamond grille)
      const vv = -deckL + 0.05 + k * 0.2;
      if (vv + 0.3 <= -0.02) { beam(gb, W(uu, g + 0.22, vv), W(uu, g + 0.5, vv + 0.3), 0.009, LI); beam(gb, W(uu, g + 0.5, vv), W(uu, g + 0.22, vv + 0.3), 0.009, LI); }
    }
    gb.box(W(uu, g + 0.36, -deckL / 2), V[0], V[1], deckL / 2, 0.16, 0.004, [K.VOID, 0, 0, 0], 'tb');
  }
  // beams (fleches): inner end up in the slot, pivot at the facade, outer end over the end of the bridge
  for (const s of [-1, 1]) {
    const us = s * 2.57;
    const inner = W(us, g + 5.4, 0.45), outer = W(us, g + 6.55, -deckL - 0.25);
    beam(gb, inner, outer, 0.16, [K.WOOD, 500 + s, E, g]);
    // iron cap + eye at the outer end, strap at the pivot
    const tip = W(us, g + 6.55, -deckL - 0.12);
    gb.box(tip, U[0], U[1], 0.19, 0.19, 0.12, IRON);
    gb.box(W(us, g + 6.05, -0.15), U[0], U[1], 0.2, 0.06, 0.2, IRON);
    // chain from the tip down to the outer corner of the deck
    chain(gb, W(us * 0.995, g + 6.35, -deckL - 0.12), W(s * 1.62, g + 0.2, -deckL + 0.12), 0.1, 0.016);
  }
  // ================================================================ portcullis (raised) + groove, postern, plaque, loophole
  {
    // raised portcullis hung just behind the west arch, in the taller vault: its top is cut by the front arch (target)
    // raised portcullis hanging in the groove of the front arch (target: it fills the pointed head of the arch)
    const vP = 0.03, yb = A0.ys + 0.8, IRON = [K.IRON, 4, 0, 0];   // dark rusty wrought iron
    const ayc = (u) => archY(A0, u, 0.06);
    const bars = []; for (let u = -A0.hs + 0.2; u <= A0.hs - 0.15; u += 0.315) bars.push(u);
    for (const u of bars) {
      const yt = ayc(u); if (yt < yb + 0.15) continue;
      gb.box(W(u, (yb + yt) / 2, vP), U[0], U[1], 0.062, (yt - yb) / 2, 0.038, IRON);
      const tip = W(u, yb - 0.5, vP); const b0 = W(u - 0.062, yb, vP), b1 = W(u + 0.062, yb, vP), b2 = W(u, yb, vP - 0.04), b3 = W(u, yb, vP + 0.04);
      quadN(gb, b0, b1, tip, tip, [-V[0], 0, -V[1]], IRON); quadN(gb, b1, b0, tip, tip, [V[0], 0, V[1]], IRON);
      quadN(gb, b2, b3, tip, tip, [U[0], 0, U[1]], IRON); quadN(gb, b3, b2, tip, tip, [-U[0], 0, -U[1]], IRON);
    }
    for (let y = yb + 0.04; y < A0.ys + A0.h - 0.2; y += 0.44) {
      let ua = -A0.hs; while (archY(A0, ua) < y + 0.06 && ua < 0) ua += 0.01;
      gb.box(W(0, y, vP + 0.05), U[0], U[1], -ua, 0.075, 0.02, IRON);
      for (const u of bars) if (Math.abs(u) < -ua - 0.02) gb.box(W(u, y, vP - 0.045), U[0], U[1], 0.022, 0.022, 0.008, IRON);   // rivet heads
    }
  }
  // two old iron-clad gate leaves folded back against the passage walls just behind the arch (dark vertical strips in the target)
  if (ctx.params?.leaves !== '0') for (const sg of [-1, 1]) {
    const LF = [K.IRON, 0, 0, 0];
    gb.box(W(sg * (A1.hs - 0.05), (g + A0.ys + 0.35) / 2, vS + 0.14), U[0], U[1], 0.035, (A0.ys + 0.35 - g) / 2, 0.075, LF);
    for (const yy of [g + 0.5, g + 1.4, g + 2.3]) gb.box(W(sg * (A1.hs - 0.09), yy, vS + 0.14), U[0], U[1], 0.012, 0.035, 0.085, LF);   // straps
  }
  // postern door in the south pier (w053): stone frame, recessed oak door with iron studs
  {
    const ua = 3.25, ub = 4.1, yt = g + 2.25;
    for (let k = 0; k < 5; k++) { const pa = ua + k * (ub - ua) / 5 + 0.006, pb = ua + (k + 1) * (ub - ua) / 5 - 0.006; B(pa, pb, g - 0.05, yt - 0.01, 0.25 + (k % 2) * 0.008, 0.32, K.WOOD, '', [K.WOOD, 610 + k * 13.7, E, g]); }
    B(ua, ub, g - 0.05, yt, 0.3, 0.34, K.VOID, '', VOID);
    B(ua, ub, g - 0.05, yt, -0.01, 0.25, K.VOID, 'fb', VOID);
    B(ua - 0.22, ub + 0.22, yt, yt + 0.36, -0.06, 0.3, 23);
    for (const uu of [ua - 0.11, ub + 0.11]) B(uu - 0.11, uu + 0.11, g - 0.05, yt, -0.04, 0.3, 23);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) gb.box(W(ua + 0.15 + i * 0.27, g + 0.25 + j * 0.36, 0.245), U[0], U[1], 0.018, 0.018, 0.01, IRON);
    B(ua + 0.02, ub - 0.02, g + 0.55, g + 0.6, 0.235, 0.25, K.IRON, '', IRON);
    B(ua + 0.02, ub - 0.02, g + 1.75, g + 1.8, 0.235, 0.25, K.IRON, '', IRON);
    B(-0.15 + 4.05, 4.08, g - 0.12, g + 0.02, -0.45, 0.25, K.MONO);    // worn step
  }
  if (ctx.params?.shot !== 'F04') B(1.55, 2.4, g + 3.95, g + 4.32, -0.04, 0, K.IRON, 'k', [K.IRON, 1, 0, 0]);   // plaque "Porte et Logis du Roi"
  // cross-shaped loophole with oillet in the south pier (w014 right)
  { const uc = 3.75, yc = g + 7.0; B(uc - 0.04, uc + 0.04, yc - 0.6, yc + 0.6, -0.02, 0.3, K.VOID, 'k', VOID); B(uc - 0.22, uc + 0.22, yc + 0.1, yc + 0.17, -0.02, 0.3, K.VOID, 'k', VOID); B(uc - 0.09, uc + 0.09, yc - 0.72, yc - 0.55, -0.02, 0.3, K.VOID, 'k', VOID); }
  // copper downpipe at the north corner, CCTV camera, cables and iron rings (w010 / w014)
  {
    const CU = [K.IRON, 2, 0, 0];
    beam(gb, W(u0 + 0.18, E - 0.1, -0.12), W(u0 + 0.18, g - 0.2, -0.12), 0.05, CU);
    for (let y = g + 1.0; y < E - 0.5; y += 1.8) gb.box(W(u0 + 0.18, y, -0.07), U[0], U[1], 0.07, 0.03, 0.07, [K.IRON, 0, 0, 0]);
    gb.box(W(u0 + 0.18, E - 0.12, -0.3), U[0], U[1], 0.12, 0.1, 0.25, CU);
    // camera housing on a bracket
    const cam = W(-3.3, g + 5.2, -0.45); gb.box(cam, V[0], V[1], 0.2, 0.08, 0.08, [K.RENDER, 50, 0, 0]);
    beam(gb, W(-3.3, g + 5.2, 0), W(-3.3, g + 5.15, -0.3), 0.025, [K.IRON, 0, 0, 0]);
    // loose cables along the pier and across to the lamp
    const cab = (a2, b2, d) => { let pv = a2; for (let i = 1; i <= 14; i++) { const t = i / 14; const p = [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t - d * 4 * t * (1 - t), a2[2] + (b2[2] - a2[2]) * t]; beam(gb, pv, p, 0.01, [K.IRON, 0, 0, 0]); pv = p; } };
    cab(W(-3.0, g + 5.15, -0.06), W(-3.0, g + 1.0, -0.06), 0.0);
    cab(W(-3.0, g + 4.9, -0.06), W(-1.95, g + 3.6, -0.1), 0.15);
    cab(W(-4.2, g + 6.2, -0.1), W(-2.95, g + 5.2, -0.08), 0.12);
    // iron rings (old tethering rings) on both piers
    for (const [uu, yy] of [[-3.6, g + 1.25], [3.0, g + 1.2], [-3.9, g + 4.4]]) {
      gb.box(W(uu, yy, -0.04), U[0], U[1], 0.04, 0.04, 0.05, [K.IRON, 0, 0, 0]);
      const c0 = W(uu, yy - 0.1, -0.09); for (let k = 0; k < 8; k++) { const a0 = k / 8 * Math.PI * 2, a1 = (k + 1) / 8 * Math.PI * 2; beam(gb, W(uu + Math.cos(a0) * 0.09, yy - 0.12 + Math.sin(a0) * 0.09, -0.09), W(uu + Math.cos(a1) * 0.09, yy - 0.12 + Math.sin(a1) * 0.09, -0.09), 0.012, [K.IRON, 0, 0, 0]); }
      void c0;
    }
  }
  // iron hooks / old cable brackets on the north pier
  for (const yy of [g + 3.4, g + 6.2]) { gb.box(W(-3.4, yy, -0.06), U[0], U[1], 0.03, 0.03, 0.08, IRON); gb.box(W(-3.4, yy + 0.06, -0.13), U[0], U[1], 0.03, 0.07, 0.02, IRON); }
  // ================================================================ east face on the Grande Rue (w022)
  {
    const vE = v1;
    voussoirs(A1, 0.7, vE - 0.6, 0.66, 7, 15);
    jambs(A1, ge - 0.6, vE - 0.55, vE + 0.06);
    B(u0 - 0.02, u1 + 0.02, g + 6.55, g + 6.82, vE - 0.1, vE + 0.2, K.MONO);          // string course
    // two carved shields
    for (const [uc, yc] of [[0.75, g + 7.55], [0.75, g + 8.35]]) {
      const sh = new THREE.Shape();
      sh.moveTo(0.28, 0.28); sh.lineTo(-0.28, 0.28); sh.lineTo(-0.28, 0); sh.quadraticCurveTo(-0.27, -0.26, 0, -0.42); sh.quadraticCurveTo(0.27, -0.26, 0.28, 0); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 2 });
      geo.translate(-uc, yc, vE + 0.03); geo.applyMatrix4(M); gb.addGeometry(geo, sd(K.MONO));
    }
    // Gothic niche with the Virgin
    {
      const uc = 0.75, y0 = g + 9.0, y1 = g + 10.45;
      B(uc - 0.42, uc + 0.42, y0 - 0.18, y0, vE - 0.05, vE + 0.16, K.MONO);
      for (const s of [-1, 1]) B(uc + s * 0.33 - 0.09, uc + s * 0.33 + 0.09, y0, y1, vE - 0.05, vE + 0.1, K.MONO);
      B(uc - 0.24, uc + 0.24, y0, y1 - 0.1, vE - 0.28, vE - 0.22, K.RENDER);
      const sh = new THREE.Shape(); // pointed head of the niche
      sh.moveTo(0.42, 0); sh.lineTo(-0.42, 0); sh.lineTo(-0.42, 0.5); sh.lineTo(0, 0.78); sh.lineTo(0.42, 0.5); sh.closePath();
      const hl = new THREE.Path(); hl.moveTo(0.24, -0.01); hl.lineTo(0.24, 0.2); hl.quadraticCurveTo(0.2, 0.42, 0, 0.52); hl.quadraticCurveTo(-0.2, 0.42, -0.24, 0.2); hl.lineTo(-0.24, -0.01); hl.closePath(); sh.holes.push(hl);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false, curveSegments: 6 }); geo.translate(-uc, y1 - 0.12, vE - 0.22); geo.applyMatrix4(M); gb.addGeometry(geo, sd(K.MONO));
      // statue: robe (blue-white render), head
      const st = [K.RENDER, 31, E, g];
      const prof = new THREE.LatheGeometry([new THREE.Vector2(0.0, 0), new THREE.Vector2(0.17, 0), new THREE.Vector2(0.15, 0.35), new THREE.Vector2(0.12, 0.75), new THREE.Vector2(0.1, 0.92), new THREE.Vector2(0.06, 0.98), new THREE.Vector2(0.075, 1.07), new THREE.Vector2(0.05, 1.15), new THREE.Vector2(0.0, 1.17)], 10);
      const pp = W(uc, y0 + 0.02, vE - 0.12); prof.translate(pp[0], pp[1], pp[2]); gb.addGeometry(prof, st, true);
    }
    // windows with small panes, oak frames and flower boxes
    const win = (uc, yc, w, h) => {
      B(uc - w / 2, uc + w / 2, yc - h / 2, yc + h / 2, vE - 0.25, vE - 0.18, K.VOID, '', [K.VOID, 1, 0, 0]);
      const fr = [K.WOOD, 700 + uc, E, g];
      for (const s of [-1, 1]) B(uc + s * (w / 2 - 0.03) - 0.035, uc + s * (w / 2 - 0.03) + 0.035, yc - h / 2, yc + h / 2, vE - 0.2, vE - 0.14, K.WOOD, '', fr);
      B(uc - w / 2, uc + w / 2, yc + h / 2 - 0.07, yc + h / 2, vE - 0.2, vE - 0.14, K.WOOD, '', fr);
      B(uc - w / 2, uc + w / 2, yc - h / 2, yc - h / 2 + 0.07, vE - 0.2, vE - 0.14, K.WOOD, '', fr);
      for (let i = 1; i < 3; i++) B(uc - w / 2 + i * w / 3 - 0.015, uc - w / 2 + i * w / 3 + 0.015, yc - h / 2, yc + h / 2, vE - 0.19, vE - 0.16, K.WOOD, '', fr);
      for (let i = 1; i < 4; i++) B(uc - w / 2, uc + w / 2, yc - h / 2 + i * h / 4 - 0.015, yc - h / 2 + i * h / 4 + 0.015, vE - 0.19, vE - 0.16, K.WOOD, '', fr);
      B(uc - w / 2 - 0.12, uc + w / 2 + 0.12, yc - h / 2 - 0.16, yc - h / 2, vE - 0.25, vE + 0.12, K.MONO);
      B(uc - w / 2 - 0.1, uc + w / 2 + 0.1, yc + h / 2, yc + h / 2 + 0.24, vE - 0.25, vE + 0.06, K.MONO);
      for (const s of [-1, 1]) B(uc + s * (w / 2 + 0.07) - 0.07, uc + s * (w / 2 + 0.07) + 0.07, yc - h / 2, yc + h / 2, vE - 0.25, vE + 0.04, K.MONO);
      // flower box: dark planter with greenery
      B(uc - w / 2 + 0.02, uc + w / 2 - 0.02, yc - h / 2 + 0.02, yc - h / 2 + 0.2, vE + 0.12, vE + 0.32, K.IRON, '', IRON);
      for (let i = 0; i < 7; i++) gb.box(W(uc - w / 2 + 0.1 + i * (w - 0.2) / 6, yc - h / 2 + 0.27, vE + 0.22), U[0], U[1], 0.06, 0.09, 0.06, [K.WOOD, 900 + i, E, g]);
    };
    win(-0.55, g + 9.65, 0.78, 1.0);
    win(-0.45, g + 11.9, 0.72, 0.9);
    // flag on a slanted pole
    beam(gb, W(-1.55, g + 10.2, vE + 0.05), W(-1.85, g + 13.8, vE + 1.2), 0.025, IRON);
    const fl = W(1.85, g + 13.5, vE + 1.15);
    for (let i = 0; i < 3; i++) { const c = W(-1.9, g + 13.1, vE + 1.15 + 0.23 + i * 0.36); gb.box(c, V[0], V[1], 0.18, 0.42, 0.006, [K.RENDER, 40 + i, 0, 0]); }
    void fl;
  }
  // ================================================================ lanterns: one hanging from the vault, one on a bracket near the east exit
  {
    const lantern = (c, scale = 1) => {
      const I = [K.IRON, 0, 0, 0], G = [20, 0, 0, 0];
      gb.box([c[0], c[1], c[2]], U[0], U[1], 0.13 * scale, 0.2 * scale, 0.13 * scale, G);
      for (const [a, b2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) gb.box([c[0] + (U[0] * a + V[0] * b2) * 0.135 * scale, c[1], c[2] + (U[1] * a + V[1] * b2) * 0.135 * scale], U[0], U[1], 0.012, 0.21 * scale, 0.012, I);
      gb.box([c[0], c[1] - 0.22 * scale, c[2]], U[0], U[1], 0.06 * scale, 0.02, 0.06 * scale, I);
      const tip = [c[0], c[1] + 0.42 * scale, c[2]];
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b2]) => [c[0] + (U[0] * a + V[0] * b2) * 0.19 * scale, c[1] + 0.2 * scale, c[2] + (U[1] * a + V[1] * b2) * 0.19 * scale]);
      for (let k2 = 0; k2 < 4; k2++) quadN(gb, q[k2], q[(k2 + 1) % 4], tip, tip, [q[k2][0] + q[(k2 + 1) % 4][0] - 2 * c[0], 0.8, q[k2][2] + q[(k2 + 1) % 4][2] - 2 * c[2]], I);
    };
    // no hanging lantern in the vault (target): an unseen warm source high in the vault + the bracket lantern near the exit
    const vc = W(0.3, A1.ys + 0.7, 4.4);
    if (o.addLight && ctx.params?.shot === 'F04') o.addLight({ pos: W(-0.9, (GATE.yB ?? ge) + 1.15, 7.3), color: [1.0, 0.52, 0.18], intensity: 0, range: 9 }, 4);   // low source at the exit: long wet streak on the setts toward the camera (target)
    if (o.addLight && ctx.params?.shot === 'F04') o.addLight({ pos: W(2.5, g + 1.9, -2.6), color: [1.0, 0.8, 0.6], intensity: 0, range: 3.4 }, 1.1);   // south rail + pier foot (target: pale weathered timber)
    if (o.addLight && ctx.params?.shot === 'F04') o.addLight({ pos: W(-2.4, g + 3.6, -4.0), color: [1.0, 0.76, 0.5], intensity: 0, range: 8 }, 2.6);   // soft warm bounce on the Poulard flank + north pier (target: left wall reads warm grey-brown)
    if (o.addLight) o.addLight({ pos: W(0, A0.ys - 0.3, 2.3), color: [1.0, 0.48, 0.13], intensity: 0, range: 4.5 }, 2);   // spill on the west arch soffit, jambs and threshold
    if (o.addLight) o.addLight({ pos: W(0, g + 1.7, 0.7), color: [1.0, 0.48, 0.13], intensity: 0, range: 3.6 }, 3);   // passage glow on the threshold and the bridge end
    if (o.addLight) o.addLight({ pos: vc, color: [1.0, 0.48, 0.13], intensity: 0, range: 6.5 }, 12);
    if (o.addLight) o.addLight({ pos: W(0, A1.ys + 1.6, 4.3), color: [1.0, 0.55, 0.2], intensity: 0, range: 8, dir: [0, -1, 0], angle: 50, penumbra: 0.6 }, 4.5);   // floor pool down the passage
    if (o.addLight) o.addLight({ pos: W(A1.hs - 0.4, A1.ys + 0.1, 5.0), color: [1.0, 0.48, 0.13], intensity: 0, range: 5.0 }, 4);
    const yL = (GATE.yB ?? ge) + 2.35; const wc = W(-A1.hs + 0.42, yL, 6.9); lantern(wc, 0.85);
    if (o.addLight) o.addLight({ pos: W(-A1.hs + 0.55, (GATE.yB ?? ge) + 0.9, 5.2), color: [1.0, 0.55, 0.22], intensity: 0, range: 3.4 }, 2.2);   // lantern pool on the wet setts along the left wall
    if (o.addLight) o.addLight({ pos: W(-A1.hs + 0.5, yL - 0.1, 6.75), color: [1.0, 0.5, 0.15], intensity: 0, range: 1.8 }, 2);   // hot spot of the lantern on its wall
    beam(gb, W(-A1.hs + 0.02, yL + 0.5, 6.9), [wc[0], wc[1] + 0.4, wc[2]], 0.02, [K.IRON, 0, 0, 0]);
    gb.box(W(-A1.hs + 0.03, yL + 0.45, 6.9), U[0], U[1], 0.03, 0.12, 0.08, [K.IRON, 0, 0, 0]);
    if (o.addLight) o.addLight({ pos: W(-A1.hs + 1.05, yL - 0.35, 5.9), color: [1.0, 0.48, 0.13], intensity: 0, range: 6.5 }, 6.5);
  }
  // ================================================================ bunting with pennants and a cable across the facade (w010)
  {
    const sag = (a, b, t, d) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - d * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    const a = W(-4.6, g + 7.45, -1.7), b = W(4.8, g + 7.2, -1.5), N = 24;
    let prev = a;
    for (let i = 1; i <= N; i++) { const p = sag(a, b, i / N, 0.75); beam(gb, prev, p, 0.008, [K.RENDER, 3, 0, 0]); prev = p; }
    for (let i = 1; i < 10; i++) {
      const t = i / 10 - 0.03, p = sag(a, b, t, 0.75), q = sag(a, b, t + 0.055, 0.75);
      const tip = [(p[0] + q[0]) / 2 - V[0] * 0.04, (p[1] + q[1]) / 2 - 0.72, (p[2] + q[2]) / 2 - V[1] * 0.04];
      const n = [-V[0], 0, -V[1]]; const sd2 = [13, i * 0.618 * 3 + 0.1, 0, 0];
      quadN(gb, p, q, tip, tip, n, sd2, [0, 1], [1, 1], [0.5, 0], [0.5, 0]);
      quadN(gb, q, p, tip, tip, [V[0], 0, V[1]], sd2, [0, 1], [1, 1], [0.5, 0], [0.5, 0]);
    }
    // power / lighting cable sagging across under the bunting
    const c0 = W(-4.6, g + 6.4, -0.9), c1 = W(4.7, g + 6.9, -0.6); prev = c0;
    for (let i = 1; i <= N; i++) { const p = sag(c0, c1, i / N, 0.5); beam(gb, prev, p, 0.012, IRON); prev = p; }
  }
  // ================================================================ roof (slate) with gables and chimney
  const vr = 3.4, ow = 0.32;
  const ew0 = W(u0 - ow, E - 0.05, -0.82 - ow), ew1 = W(u1 + ow, E - 0.05, -0.82 - ow);
  const ee0 = W(u0 - ow, E - 0.05, v1 + ow), ee1 = W(u1 + ow, E - 0.05, v1 + ow);
  const r0 = W(u0 - ow, ridge, vr), r1 = W(u1 + ow, ridge, vr);
  const roofQuad = (a, b, c, d, seed) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); n = n.map((x) => x / l); if (n[1] < 0) n = n.map((x) => -x);
    const L = Math.hypot(...e1), Hs = Math.hypot(...e2);
    quadN(gb, a, b, c, d, n, [K.SLATE, seed, ridge, E], [0, Hs], [L, Hs], [L, 0], [0, 0]);
  };
  roofQuad(ew0, ew1, r1, r0, 11);
  roofQuad(ee1, ee0, r0, r1, 12);
  for (const [uu, sgn] of [[u0, -1], [u1, 1]]) {
    const a = W(uu, E, -0.82), b = W(uu, E, v1), c = W(uu, ridge - 0.25, vr);
    quadN(gb, a, b, c, c, [U[0] * sgn, 0, U[1] * sgn], sd(K.ASHLAR, ridge));
  }
  { const c = W((u0 + u1) / 2, ridge + 0.06, vr); gb.box(c, U[0], U[1], (u1 - u0) / 2 + ow, 0.09, 0.14, [K.SLATE, 13, ridge, E]); }
  B(2.9, 3.7, E, ridge + 1.5, 4.0, 4.7, K.ASHLAR);
  B(2.8, 3.8, ridge + 1.35, ridge + 1.55, 3.9, 4.8, K.MONO);
}

// iron chain: alternating oval links (each as four thin bars) from a to b
function chain(gb, a, b, link, wire) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const L = Math.hypot(...d); const ax = d.map((x) => x / L);
  let s1 = [ax[1] * 0 - ax[2] * 1, ax[2] * 0 - ax[0] * 0, ax[0] * 1 - ax[1] * 0]; if (Math.hypot(...s1) < 0.1) s1 = [1, 0, 0];
  let l = Math.hypot(...s1); s1 = s1.map((x) => x / l);
  let s2 = [ax[1] * s1[2] - ax[2] * s1[1], ax[2] * s1[0] - ax[0] * s1[2], ax[0] * s1[1] - ax[1] * s1[0]]; l = Math.hypot(...s2); s2 = s2.map((x) => x / l);
  const n = Math.floor(L / (link * 0.78));
  const S = [K.IRON, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * link * 0.78; const c = [a[0] + ax[0] * t, a[1] + ax[1] * t, a[2] + ax[2] * t];
    const side = i % 2 ? s1 : s2; const hw = link * 0.32, hl = link * 0.5;
    const P = (p, q) => [c[0] + ax[0] * p + side[0] * q, c[1] + ax[1] * p + side[1] * q, c[2] + ax[2] * p + side[2] * q];
    beam(gb, P(-hl, -hw), P(hl, -hw), wire, S); beam(gb, P(-hl, hw), P(hl, hw), wire, S);
    beam(gb, P(-hl, -hw), P(-hl, hw), wire, S); beam(gb, P(hl, -hw), P(hl, hw), wire, S);
  }
}

function beam(gb, a, b, r, s) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const L = Math.hypot(...d);
  const ax = d.map((x) => x / L);
  // orthonormal frame
  let up = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let s1 = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]]; let l = Math.hypot(...s1); s1 = s1.map((x) => x / l);
  let s2 = [ax[1] * s1[2] - ax[2] * s1[1], ax[2] * s1[0] - ax[0] * s1[2], ax[0] * s1[1] - ax[1] * s1[0]]; l = Math.hypot(...s2); s2 = s2.map((x) => x / l);
  const P = (t, i, j) => [a[0] + d[0] * t + (s1[0] * i + s2[0] * j) * r, a[1] + d[1] * t + (s1[1] * i + s2[1] * j) * r, a[2] + d[2] * t + (s1[2] * i + s2[2] * j) * r];
  const faces = [[[1, -1], [1, 1], s1], [[1, 1], [-1, 1], s2], [[-1, 1], [-1, -1], s1.map((x) => -x)], [[-1, -1], [1, -1], s2.map((x) => -x)]];
  for (const [p, q, n] of faces) {
    quadN(gb, P(0, ...p), P(1, ...p), P(1, ...q), P(0, ...q), n, s, [0, 0], [L, 0], [L, r * 2], [0, r * 2]);
  }
  quadN(gb, P(1, 1, 1), P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), ax, s);
}

// mortar bed behind geometric stones: recessed 12 mm and cut into <= 0.6 m pieces (with the logarithmic depth buffer,
// large coplanar triangles poke through the stone faces)
function mortarBox(gb, c, ax, az, hx, hy, hz, st, skip) {
  const r = 0.012; hx = Math.max(0.01, hx - r); hz = Math.max(0.01, hz - r);
  const nx = -az, nz = ax;
  const nU = Math.max(1, Math.ceil(2 * hx / 0.6)), nY = Math.max(1, Math.ceil(2 * hy / 0.6)), nV = Math.max(1, Math.ceil(2 * hz / 0.6));
  for (let i = 0; i < nU; i++) for (let j = 0; j < nY; j++) for (let k = 0; k < nV; k++) {
    let sk = skip;
    if (i > 0) sk += 'l'; if (i < nU - 1) sk += 'r'; if (j > 0) sk += 'b'; if (j < nY - 1) sk += 't'; if (k > 0) sk += 'k'; if (k < nV - 1) sk += 'f';
    if (k > 0 && k < nV - 1 && j > 0 && j < nY - 1 && i > 0 && i < nU - 1) continue;
    const ou = -hx + (2 * i + 1) * hx / nU, oy = -hy + (2 * j + 1) * hy / nY, ov = -hz + (2 * k + 1) * hz / nV;
    gb.box([c[0] + ax * ou + nx * ov, c[1] + oy, c[2] + az * ou + nz * ov], ax, az, hx / nU, hy / nY, hz / nV, st, sk);
  }
}

// one wet granite cobble: squarish dome (rounded-square outline, p = 3) with half sizes ra x rb, rotated by rot in the
// floor plane, height dd, rim sunk 12 mm into the bed; local frame u (across) / v (along the passage), floor height fy(v)
function cobble(gb, W, fy, cu, cv, ra, rb, rot, dd, S) {
  const NS = 14, NR = 5, cr = Math.cos(rot), sr = Math.sin(rot);
  const hs = S[1] * 7.31; const jit = (i) => 1 + 0.18 * Math.sin(hs + i * 2.399) * Math.cos(hs * 0.7 + i * 1.3);   // irregular outline
  const tilt = [Math.sin(hs * 3.1) * 0.06, Math.cos(hs * 2.3) * 0.06];
  const P = (t, th) => {
    const c = Math.cos(th), s = Math.sin(th); const k = jit(Math.round(th / (Math.PI * 2) * NS)) / Math.pow(Math.pow(Math.abs(c), 3.6) + Math.pow(Math.abs(s), 3.6), 1 / 3.6);
    const a = c * k * ra * t, b = s * k * rb * t; const u = cu + a * cr - b * sr, v = cv + a * sr + b * cr;
    const tt = Math.min(t, 0.985); const q4 = 1 - Math.pow(tt, 2.6); const h = -0.012 + (dd + 0.012) * Math.sqrt(q4) + tilt[0] * a + tilt[1] * b;
    const dh = (dd + 0.012) * 1.3 * Math.pow(tt, 1.6) / Math.sqrt(q4);          // slope along the radius (per unit t)
    const rl = Math.hypot(c * k * ra, s * k * rb); let gu = (c * k * ra * cr - s * k * rb * sr) / rl, gv = (c * k * ra * sr + s * k * rb * cr) / rl;
    const sl = dh / rl; const n0 = [gu * sl, 1, gv * sl]; const p = W(u, fy(v) + h, v); const p2 = W(u + n0[0], 0, v + n0[2]); const o = W(u, 0, v);
    const n = [p2[0] - o[0], 1, p2[2] - o[2]]; const l = Math.hypot(...n);
    return { p, n: n.map((x) => x / l), uv: [p[0], p[2]] };
  };
  const ring = [];
  for (let r = 0; r <= NR; r++) { const t = r / NR; const row = []; for (let i = 0; i < NS; i++) row.push(P(t, (i / NS) * Math.PI * 2)); ring.push(row); }
  for (let r = 0; r < NR; r++) for (let i = 0; i < NS; i++) {
    const a = ring[r][i], b = ring[r][(i + 1) % NS], c = ring[r + 1][(i + 1) % NS], d = ring[r + 1][i];
    if (r > 0) gb.tri(a.p, c.p, b.p, S, a.n, c.n, b.n, a.uv, c.uv, b.uv);
    gb.tri(a.p, d.p, c.p, S, a.n, d.n, c.n, a.uv, d.uv, c.uv);
  }
}
