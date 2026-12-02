// The abbey plan: every block placed from the LiDAR DSM (heights) and OSM footprints, in local frames.
// Church frame CH: origin = crossing tower centre (3.35, 3.05), u = church axis toward the choir (ENE), v = to the south.
import * as THREE from 'three';
import { Frame, WORLD, box, boxGround, prism, gableRoof, hipRoof, leanTo, ngon, pinnacle, windowOn, balustrade, flyer, V } from './kit.js';

export const CH = new Frame(3.35, 3.05, 0.9595, -0.2822);
export const MV = new Frame(5.0, -37.6, 0.9984, -0.057); // La Merveille: u along the north wall (east), v to the south

export function buildPlan(ctx, B, opt) {
  const site = ctx.site;
  const rng = ctx.rng('abbey-plan');
  const dtm = (x, z) => site.groundAt(x, z);
  // lowest ground under a frame-local rectangle (minus margin) -> wall foot
  const footMin = (F, u0, u1, v0, v1, m = 1.5) => {
    let lo = 1e9;
    const e = 2.5; for (let i = 0; i <= 7; i++) for (let j = 0; j <= 7; j++) { const [x, z] = F.xz(u0 - e + ((u1 - u0 + 2 * e) * i) / 7, v0 - e + ((v1 - v0 + 2 * e) * j) / 7); lo = Math.min(lo, dtm(x, z)); }
    return lo - m;
  };
  const S = B.stone, T = B.trim, R = B.roof, G = B.glass, L = B.lit, D = B.dark, CU = B.copper, AU = B.gold, PB = B.lead;
  const fine = opt.fine, spireFine = opt.spireFine;
  const litW = () => { const b = 0.5 + rng.next() * 0.9; L.setTint(b, b * (0.88 + 0.16 * rng.next()), b * (0.75 + 0.35 * rng.next())); return L; };
  const winLit = (p) => (rng.next() < p ? litW() : G);
  const tint = (b, k = 0.06) => { const t = 1 + (rng.next() - 0.5) * 2 * k; b.setTint(t * (1 + (rng.next() - 0.5) * 0.03), t, t * (1 + (rng.next() - 0.5) * 0.04)); b.uvOff = [rng.range(0, 40), rng.range(0, 40)]; };
  const reg = {};

  // ================================================================ CHURCH
  const F = CH;
  const FL = 79.0;
  // ---- nave (4 Romanesque bays) + aisles
  const nU0 = -30.5, nU1 = -6.3, nV = 6.5, nE = 95.2, nR = 102.4;
  const bays = [-30.5, -24.45, -18.4, -12.35, -6.3];
  tint(S);
  box(S, F, nU0, nU1, footMin(F, nU0, nU1, -nV, nV), nE, -nV, nV, { skip: 'top' });
  gableRoof(R, S, F, nU0 - 0.6, nU1, -nV, nV, nE + 0.25, nR, { axis: 'u', over: 0.25, overEnd: 0.1, noGable1: true });
  box(PB, F, nU0 - 0.5, nU1, nR - 0.05, nR + 0.22, -0.16, 0.16); // lead ridge
  // north aisle (v -12.5..-6.5) and south aisle (6.5..11.5): lean-to roofs
  const aN = -12.5, aS = 11.5, aTopN = 87.4, aTopS = 88.0, aHigh = 90.6;
  tint(S, 0.04);
  box(S, F, nU0, nU1, footMin(F, nU0, nU1, aN, -nV), aTopN, aN, -nV, { skip: 'top,v1' });
  box(S, F, nU0, nU1, footMin(F, nU0, nU1, nV, aS), aTopS, nV, aS, { skip: 'top,v0' });
  leanTo(R, F, nU0, nU1, -nV, aN, aHigh, aTopN + 0.15);
  leanTo(R, F, nU0, nU1, nV, aS, aHigh, aTopS + 0.15);
  // aisle end walls (west) up to the lean-to line
  S.triO(F.p(nU0, aTopN, aN), F.p(nU0, aHigh, -nV), F.p(nU0, aTopN, -nV), F.dir(-1, 0, 0));
  S.triO(F.p(nU0, aTopS, aS), F.p(nU0, aHigh, nV), F.p(nU0, aTopS, nV), F.dir(-1, 0, 0));
  // nave clerestory: windows, pilaster buttresses, cornice + balustrade
  for (let i = 0; i < 4; i++) {
    const uc = (bays[i] + bays[i + 1]) / 2;
    for (const sd of [-1, 1]) {
      windowOn(winLit(0.75), T, F, uc, sd * nV, sd, 1.5, aHigh + 0.6, 3.3, { frame: 0.18, frameDepth: 0.25 });
      windowOn(winLit(0.45), T, F, uc, sd < 0 ? aN : aS, sd, 1.4, 82.6, 3.4, { frame: 0.18, frameDepth: 0.25 }); // aisle windows
    }
  }
  for (const u of bays) for (const sd of [-1, 1]) {
    box(T, F, u - 0.55, u + 0.55, aHigh - 0.5, nE - 0.4, sd * nV - (sd < 0 ? 0.45 : 0), sd * nV + (sd > 0 ? 0.45 : 0), {});
    const vo = sd < 0 ? aN : aS; // aisle buttresses
    if (u > nU0 + 0.1) box(S, F, u - 0.65, u + 0.65, footMin(F, u - 1, u + 1, vo - 1.5, vo + 1.5), (sd < 0 ? aTopN : aTopS) - 0.6, vo - (sd < 0 ? 1.1 : 0), vo + (sd > 0 ? 1.1 : 0), {});
  }
  for (const sd of [-1, 1]) {
    box(T, F, nU0 - 0.2, nU1, nE - 0.35, nE + 0.05, sd * nV - 0.35, sd * nV + 0.35, {}); // cornice
    balustrade(T, F, nU0, nU1, sd * (nV - 0.05), nE + 0.05, 0.95, 0.24, fine);
    // corbel table under the cornice
    for (let u = nU0 + 0.4; u < nU1; u += 0.62) box(T, F, u - 0.12, u + 0.12, nE - 0.75, nE - 0.35, sd * nV - (sd < 0 ? 0.25 : 0), sd * nV + (sd > 0 ? 0.25 : 0), { skip: 'top' });
  }
  // ---- west facade (1780, classical): pilasters, door, window, pediment cornice, oculus
  {
    const uf = nU0 - 0.9;
    tint(T, 0.03);
    box(S, F, uf, nU0, footMin(F, uf, nU0, -nV - 0.6, nV + 0.6), nE + 0.3, -nV - 0.6, nV + 0.6, { skip: 'u1' });
    for (const v of [-nV - 0.3, -2.6, 2.6, nV + 0.3]) box(T, F, uf - 0.45, uf, FL + 0.6, nE + 0.1, v - 0.65, v + 0.65, {});
    box(T, F, uf - 0.75, uf, nE + 0.1, nE + 0.75, -nV - 1.0, nV + 1.0, {}); // entablature
    // raking cornices of the pediment
    const pk = nR - 0.2;
    for (const sd of [-1, 1]) {
      const a = F.p(uf - 0.6, nE + 0.75, sd * (nV + 1.0)), b = F.p(uf - 0.6, pk + 0.5, 0), c = F.p(uf + 0.3, pk + 0.5, 0), d = F.p(uf + 0.3, nE + 0.75, sd * (nV + 1.0));
      T.quad(a, b, c, d, [0, 1, 0]);
      T.quad(F.p(uf - 0.6, nE + 0.2, sd * (nV + 1.0)), F.p(uf - 0.6, pk, 0), b, a, F.dir(-1, 0, 0));
    }
    S.triO(F.p(uf, nE + 0.3, -nV - 0.6), F.p(uf, nE + 0.3, nV + 0.6), F.p(uf, pk, 0), F.dir(-1, 0, 0));
    windowOn(D, T, F, uf, 0, -1, 2.6, FL + 0.9, 5.4, { frame: 0.35, frameDepth: 0.3, sill: false, glassOff: 0.05 }); // portal
    windowOn(G, T, F, uf, 0, -1, 2.4, 87.6, 5.2, { frame: 0.3, frameDepth: 0.25 });
    for (const v of [-4.6, 4.6]) windowOn(G, T, F, uf, v, -1, 1.1, 86.2, 3.2, { frame: 0.2 });
    // oculus in the pediment
    ngonOnWall(G, T, F, uf - 0.03, 0, 98.9, 0.85, 14);
    // aisle facade ends
    for (const sd of [-1, 1]) windowOn(G, T, F, nU0 - 0.02, sd * 9.4, -1, 1.2, 82.6, 3.0, { frame: 0.18 });
  }
  // ---- crossing tower
  const tU0 = -6.3, tU1 = 6.0, tV = 5.6, tTop = 116.4;
  tint(S, 0.03);
  box(S, F, tU0, tU1, FL - 3, tTop, -tV, tV, { skip: 'top' });
  {
    // stages: string courses, clasping corner pilasters, windows, belfry openings, corbel table, cornice
    for (const y of [102.9, 108.7]) box(T, F, tU0 - 0.22, tU1 + 0.22, y, y + 0.32, -tV - 0.22, tV + 0.22, {});
    for (const [cu, cv] of [[tU0, -tV], [tU1, -tV], [tU1, tV], [tU0, tV]]) box(T, F, cu - 0.7, cu + 0.7, 102.9, tTop - 0.3, cv - 0.7, cv + 0.7, {});
    box(T, F, tU0 - 0.4, tU1 + 0.4, tTop - 0.35, tTop + 0.25, -tV - 0.4, tV + 0.4, {});
    box(T, F, tU0 - 0.6, tU1 + 0.6, tTop + 0.25, tTop + 0.45, -tV - 0.6, tV + 0.6, {}); // drip course
    box(T, F, tU0 - 0.25, tU1 + 0.25, tTop - 1.25, tTop - 1.05, -tV - 0.25, tV + 0.25, {}); // band under the corbels
    const faces = [{ ax: 'v', at: -tV, sd: -1, len: [tU0, tU1] }, { ax: 'v', at: tV, sd: 1, len: [tU0, tU1] }, { ax: 'u', at: tU0, sd: -1, len: [-tV, tV] }, { ax: 'u', at: tU1, sd: 1, len: [-tV, tV] }];
    for (const fc of faces) {
      const Fw = fc.ax === 'v' ? F : F.sub(fc.at, 0, -90);
      const vFace = fc.ax === 'v' ? fc.at : 0;
      const sd = fc.ax === 'v' ? fc.sd : (fc.sd > 0 ? 1 : -1);
      const mid = (fc.len[0] + fc.len[1]) / 2;
      const uOf = (k) => (fc.ax === 'v' ? mid + k : (fc.sd > 0 ? -1 : 1) * 0 + k);
      // the rotated frame for u faces: origin at (at,0), its u axis = original -v ... use a simple mapping:
      const FF = fc.ax === 'v' ? F : new Frame(...F.xz(fc.at, 0), F.dir(0, 0, 1)[0], F.dir(0, 0, 1)[2]);
      const vF = fc.ax === 'v' ? vFace : 0;
      const sdF = fc.ax === 'v' ? sd : -fc.sd; // in FF, +v points along -u of CH
      // lower stage: two arched windows
      for (const k of [-2.4, 2.4]) windowOn(G, T, FF, uOf(k), vF, sdF, 1.25, 103.8, 3.9, { frame: 0.18 });
      // belfry: three tall openings with colonnettes and archivolts
      for (const k of [-3.5, 0, 3.5]) {
        { const b = (ctx.params?.shot === 'F06' ? 0.12 : 0.45) + rng.next() * 0.3; L.setTint(b, b * 0.95, b * 0.9); } windowOn(L, T, FF, uOf(k), vF, sdF, 1.75, 109.3, 5.9, { frame: 0.22, frameDepth: 0.22, glassOff: 0.03 });
        windowOn(null, T, FF, uOf(k), vF, sdF, 2.25, 109.1, 6.3, { frame: 0.18, frameDepth: 0.38, sill: false, noGlass: true }); // outer order (archivolt)
        for (let y = 110.2; y < 114.6; y += 0.42) box(T, FF, uOf(k) - 0.8, uOf(k) + 0.8, y, y + 0.07, sdF > 0 ? vF + 0.05 : vF - 0.14, sdF > 0 ? vF + 0.14 : vF - 0.05, {}); // abat-sons
        for (const e of [-1.15, 1.15]) {
          const [cx, cz] = FF.xz(uOf(k) + e, vF + sdF * 0.22);
          ngon(T, cx, cz, 10, 0.16, 0.15, 109.2, 113.5, {});                     // colonnette shaft
          ngon(T, cx, cz, 8, 0.2, 0.27, 113.5, 113.95, { top: true });            // capital
          ngon(T, cx, cz, 8, 0.26, 0.2, 108.95, 109.2, {});                       // base
        }
        if (k < 3) box(T, FF, uOf(k) + 1.62, uOf(k) + 1.88, 108.9, 116.0, sdF > 0 ? vF : vF - 0.22, sdF > 0 ? vF + 0.22 : vF, {}); // lesene between bays
      }
      // corbel table
      for (let k = -5.4; k <= 5.41; k += 0.6) box(T, FF, uOf(k) - 0.11, uOf(k) + 0.11, tTop - 0.75, tTop - 0.35, vF - (sdF < 0 ? 0.28 : 0), vF + (sdF > 0 ? 0.28 : 0), { skip: 'top' });
      void Fw;
    }
    // broach roof: square base -> octagon
    const yb = tTop + 0.2, yt = 131.0, ro = 2.6;
    const c = [[tU0 - 0.55, -tV - 0.55], [tU1 + 0.55, -tV - 0.55], [tU1 + 0.55, tV + 0.55], [tU0 - 0.55, tV + 0.55]];
    const uc = (tU0 + tU1) / 2; const oct = []; for (let k = 0; k < 8; k++) { const a = (-112.5 + k * 45) * Math.PI / 180; oct.push([uc + Math.cos(a) * ro, Math.sin(a) * ro]); }
    // oct[0] at -112.5deg (toward -v), ...
    const P = (q, y) => F.p(q[0], y, q[1]);
    const cornerIdx = [[0, 7], [1, 2], [3, 4], [5, 6]]; // octagon vertices nearest each square corner (c0=-u-v, c1=+u-v, c2=+u+v, c3=-u+v)
    // corner c0 (-u,-v) at angle -135 -> oct vertices at -157.5 (k=7? ) handle generically by angle
    const angOf = (q) => Math.atan2(q[1], q[0] - uc);
    const octA = oct.map(angOf);
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4];
      const aa = angOf(a), ab = angOf(b);
      // octagon vertices between the two corner angles
      const between = []; for (let k = 0; k < 8; k++) { let d0 = octA[k] - aa; while (d0 < 0) d0 += Math.PI * 2; let span = ab - aa; while (span <= 0) span += Math.PI * 2; if (d0 < span) between.push([d0, k]); }
      between.sort((x, y) => x[0] - y[0]);
      const ks = between.map((x) => x[1]);
      const mid = [(a[0] + b[0]) / 2 - uc, (a[1] + b[1]) / 2]; const out = F.dir(mid[0], 1.2, mid[1]);
      // fan: a -> ks... -> b
      R.triO(P(a, yb), P(oct[ks[0]], yt), P(b, yb), out);
      for (let j = 0; j < ks.length - 1; j++) R.triO(P(oct[ks[j]], yt), P(oct[ks[j + 1]], yt), P(b, yb), out);
      R.triO(P(a, yb), P(oct[ks[0]], yt), P(a, yb), out);
    }
    // corner broaches (triangles from each square corner to its two nearest octagon vertices)
    for (let i = 0; i < 4; i++) {
      const a = c[i]; const aa = angOf(a);
      const near = octA.map((x, k) => { let d = Math.abs(((x - aa + Math.PI * 3) % (Math.PI * 2)) - Math.PI); return [d, k]; }).sort((x, y) => x[0] - y[0]).slice(0, 2).map((x) => x[1]);
      R.triO(P(a, yb), P(oct[near[0]], yt), P(oct[near[1]], yt), F.dir(a[0] - uc, 1, a[1]));
    }
    void cornerIdx;
    // lucarnes (dormers) on the four faces
    for (const [du, dv] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const rf = du !== 0 ? 6.0 : 5.6; // radial distance of the dormer front (sits on the broach slope)
      const Fd = F.sub(uc, 0, du !== 0 ? (du > 0 ? 0 : 180) : (dv > 0 ? -90 : 90)); // u axis = outward
      const w = 0.85, yb0 = 119.0, yw = 121.7, ya = 123.3;
      box(T, Fd, rf - 2.6, rf, yb0, yw, -w, w, {});
      // pointed front gable + slate roof
      T.triO(Fd.p(rf, yw, -w - 0.08), Fd.p(rf, yw, w + 0.08), Fd.p(rf, ya, 0), Fd.dir(1, 0, 0));
      for (const sd of [-1, 1]) R.quad(Fd.p(rf + 0.1, yw - 0.1, sd * (w + 0.2)), Fd.p(rf - 2.8, yw - 0.1, sd * (w + 0.2)), Fd.p(rf - 2.8, ya, 0), Fd.p(rf + 0.1, ya, 0), Fd.dir(0, 1, sd));
      // opening with louvres, finials on the gable
      const Fw = new Frame(...Fd.xz(rf, 0), ...(() => { const d = Fd.dir(0, 0, 1); return [d[0], d[2]]; })()); // u along the front, v = -outward
      windowOn(D, T, Fw, 0, -0.02, -1, 0.9, yb0 + 0.35, 2.3, { pointed: 1, frame: 0.12, frameDepth: 0.1, sill: false });
      for (let y = yb0 + 0.6; y < yb0 + 2.0; y += 0.24) box(T, Fw, -0.42, 0.42, y, y + 0.05, -0.12, 0.02, {});
      pinnacle(T, Fd, rf + 0.05, 0, 0.09, ya - 0.1, ya + 0.15, ya + 0.9, {});
      for (const sd of [-1, 1]) pinnacle(T, Fd, rf + 0.05, sd * (w + 0.05), 0.08, yw - 0.2, yw + 0.1, yw + 0.75, {});
    }
    // ---- copper lantern + spire + statue
    const [sx, sz] = F.xz(uc, 0);
    const ROT8 = Math.atan2(F.az, F.ax) + Math.PI / 8;
    reg.spireAxis = [sx, sz];
    const LS = 1.3; // lantern scale (F08 target reads a broad traceried lantern stage)
    ngon(T, sx, sz, 8, 2.15 * LS, 2.05 * LS, yt - 0.3, yt + 0.5, { rot: ROT8, top: true });
    ngon(AU, sx, sz, 8, 2.2 * LS, 2.2 * LS, yt + 0.45, yt + 0.62, { rot: ROT8 });
    // openwork lantern: a slender core you see through the arcade, 8 posts, traceried arches, crocketed gablets
    const lt = 138.0, rP = 1.8 * LS;
    ngon(T, sx, sz, 8, 0.72, 0.6, yt + 0.5, lt, { rot: ROT8 });
    ngon(D, sx, sz, 8, 1.5 * LS, 1.5 * LS, yt + 0.6, lt - 0.2, { rot: ROT8 });                    // dark interior skin behind the openings
    for (let y = yt + 0.9; y < yt + 4.6; y += 0.3) ngon(T, sx, sz, 8, 1.58 * LS, 1.58 * LS, y, y + 0.07, { rot: ROT8 }); // louvre slats
    // balustrade ring with quatrefoil eyes between the lantern pinnacles
    for (let k = 0; k < 8; k++) { const a0 = ROT8 + k * Math.PI / 4, a1 = a0 + Math.PI / 4; const p0 = [sx + Math.cos(a0) * 2.05 * LS, sz + Math.sin(a0) * 2.05 * LS], p1 = [sx + Math.cos(a1) * 2.05 * LS, sz + Math.sin(a1) * 2.05 * LS];
      const Fb = new Frame(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); const Wb = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      box(T, Fb, 0, Wb, lt + 0.7, lt + 0.85, -0.08, 0.08, {}); box(T, Fb, 0, Wb, lt + 1.45, lt + 1.6, -0.1, 0.1, {});
      for (let i = 0; i < 3; i++) ringOn(AU, Fb, (Wb * (i + 0.5)) / 3, lt + 1.15, 0.2, 0.05, 8); }
    for (let k = 0; k < 8; k++) {
      const a = ROT8 + k * Math.PI / 4;
      ngon(T, sx + Math.cos(a) * rP, sz + Math.sin(a) * rP, 6, 0.3, 0.27, yt + 0.6, lt, {});
      ngon(AU, sx + Math.cos(a) * rP, sz + Math.sin(a) * rP, 6, 0.2, 0.2, yt + 3.2, yt + 3.35, {}); // capitals
    }
    for (let k = 0; k < 8; k++) {
      const a0 = ROT8 + k * Math.PI / 4, a1 = ROT8 + (k + 1) * Math.PI / 4;
      const p0 = [sx + Math.cos(a0) * rP, sz + Math.sin(a0) * rP], p1 = [sx + Math.cos(a1) * rP, sz + Math.sin(a1) * rP];
      const W = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const Fo = new Frame(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
      const yS = yt + 3.35, rise = 1.6;
      archRibbon(T, Fo, W / 2, W * 0.72, yS, rise, 0.16, 0.2);
      for (const [q0, q1] of [[0, W * 0.15], [W * 0.85, W]]) box(T, Fo, q0, q1, yt + 0.6, lt, -0.16, 0.16, {});
      box(T, Fo, 0, W, yS + rise + 0.05, lt, -0.1, 0.1, {});
      box(T, Fo, W / 2 - 0.05, W / 2 + 0.05, yt + 0.6, yS + 0.55, -0.07, 0.07, {});
      archRibbon(T, Fo, W / 2 - W * 0.18, W * 0.34, yS - 0.1, 0.6, 0.06, 0.12);
      archRibbon(T, Fo, W / 2 + W * 0.18, W * 0.34, yS - 0.1, 0.6, 0.06, 0.12);
      ringOn(AU, Fo, W / 2, yS + 0.95, 0.24, 0.05, 10);
      box(T, Fo, 0, W, yt + 0.6, yt + 0.85, -0.12, 0.12, {});
      const gy0 = lt - 0.1, gy1 = lt + 1.9;
      const g0 = Fo.p(0.05, gy0, 0), g1 = Fo.p(W - 0.05, gy0, 0), g2 = Fo.p(W / 2, gy1, 0);
      for (const off of [-0.06, 0.06]) T.triO(Fo.p(0.05, gy0, off), Fo.p(W - 0.05, gy0, off), Fo.p(W / 2, gy1, off), Fo.dir(0, 0, Math.sign(off)));
      const [cx, cz] = [sx, sz];
      for (let i = 1; i <= 3; i++) { const t = i / 4; for (const e of [g0, g1]) { const q = V.add(V.mul(e, 1 - t), V.mul(g2, t)); knob(AU, q, V.norm([q[0] - cx, 0.6, q[2] - cz]), 0.2); } }
      ngon(T, ...Fo.xz(W / 2, 0), 4, 0.12, 0.11, gy1 - 0.6, gy1 + 0.2, {});
      ngon(AU, ...Fo.xz(W / 2, 0), 4, 0.14, 0.0, gy1 + 0.2, gy1 + 1.6, {});
      for (let i = 1; i <= 2; i++) for (let j = 0; j < 4; j++) { const b2 = j * Math.PI / 2 + Math.PI / 4; const [cx2, cz2] = Fo.xz(W / 2, 0); knob(AU, [cx2 + Math.cos(b2) * 0.1, gy1 + 0.2 + i * 0.45, cz2 + Math.sin(b2) * 0.1], V.norm([Math.cos(b2), 0.8, Math.sin(b2)]), 0.11); }
      knob(AU, Fo.p(W / 2, gy1 + 0.2, 0), [0, 1, 0], 0.16);
    }
    ngon(T, sx, sz, 8, 2.1 * LS, 1.9 * LS, lt, lt + 0.7, { rot: ROT8, top: true });
    ngon(AU, sx, sz, 8, 2.15 * LS, 2.15 * LS, lt + 0.55, lt + 0.72, { rot: ROT8 });
    for (let k = 0; k < 8; k++) {
      const a = ROT8 + k * Math.PI / 4; const x = sx + Math.cos(a) * 2.15 * LS, z = sz + Math.sin(a) * 2.15 * LS;
      ngon(T, x, z, 4, 0.3, 0.26, yt + 0.3, 140.0, { rot: a });
      ngon(AU, x, z, 4, 0.26, 0.26, 140.0, 140.25, { rot: a });
      ngon(T, x, z, 4, 0.3, 0.0, 140.25, 143.6, { rot: a });
      knob(AU, [x, 143.35, z], [0, 1, 0], 0.18);
      for (let i = 0; i < 3; i++) { const y = 140.5 + i * 0.85, r = 0.28 * (1 - (i + 0.5) / 4); for (let j = 0; j < 4; j++) { const b2 = a + Math.PI / 4 + j * Math.PI / 2; knob(AU, [x + Math.cos(b2) * r, y, z + Math.sin(b2) * r], V.norm([Math.cos(b2), 0.5, Math.sin(b2)]), 0.13); } }
      if (k % 2 === 1) {
        const g0 = [x, yt + 0.2, z], g1 = [sx + Math.cos(a) * 4.6, yt + 0.6, sz + Math.sin(a) * 4.6];
        limbTo(CU, g0, g1, 0.2, 0.11, 6); knob(CU, g1, V.norm([Math.cos(a), -0.3, Math.sin(a)]), 0.2);
      }
    }
    const n0 = 138.7, n1 = 160.0;
    const rad = (y) => { const t = (y - n0) / (n1 - n0); return 1.72 * (1 - t) + 0.12 * t - 0.1 * Math.sin(Math.PI * t); };
    for (let k = 0; k < 8; k++) {
      const a0 = ROT8 + k * Math.PI / 4, a1 = a0 + Math.PI / 4; const r0 = 1.76;
      const p0 = [sx + Math.cos(a0) * r0, sz + Math.sin(a0) * r0], p1 = [sx + Math.cos(a1) * r0, sz + Math.sin(a1) * r0];
      const Fn = new Frame(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); const Wn = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      for (const off of [-0.05, 0.05]) CU.triO(Fn.p(0, n0 + 0.1, off - 0.12), Fn.p(Wn, n0 + 0.1, off - 0.12), Fn.p(Wn / 2, n0 + 2.0, off - 0.12), Fn.dir(0, 0, Math.sign(off)));
      knob(AU, Fn.p(Wn / 2, n0 + 2.05, -0.12), V.norm([Fn.dir(0, 0, -1)[0], 1.2, Fn.dir(0, 0, -1)[2]]), 0.16);
      // niches: pointed arch ribbons stacked up the face, shrinking with the taper
      for (let j = 0; j < 7; j++) {
        const y = n0 + 2.6 + j * 2.45; const t = (y - n0) / (n1 - n0); const rr = rad(y) + 0.02;
        const q0 = [sx + Math.cos(a0) * rr, sz + Math.sin(a0) * rr], q1 = [sx + Math.cos(a1) * rr, sz + Math.sin(a1) * rr];
        const Fq = new Frame(q0[0], q0[1], q1[0] - q0[0], q1[1] - q0[1]); const Wq = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
        archRibbon(AU, Fq, Wq / 2, Wq * 0.62, y, 0.9, 0.05, 0.06);
        box(AU, Fq, Wq / 2 - 0.03, Wq / 2 + 0.03, y - 1.2, y + 0.4, -0.05, 0.03, {});
        for (const sd of [-1, 1]) box(AU, Fq, Wq / 2 + sd * Wq * 0.31 - 0.025, Wq / 2 + sd * Wq * 0.31 + 0.025, y - 1.3, y, -0.05, 0.03, {});
      }
    }
    const segs = 12;
    for (let i = 0; i < segs; i++) { const y0 = n0 + ((n1 - n0) * i) / segs, y1 = n0 + ((n1 - n0) * (i + 1)) / segs; ngon(CU, sx, sz, 8, rad(y0), rad(y1), y0, y1, { rot: ROT8 }); }
    for (const y of [147.6, 153.4]) { ngon(AU, sx, sz, 8, rad(y) + 0.03, rad(y) + 0.07, y, y + 0.08, { rot: ROT8 }); ngon(AU, sx, sz, 8, rad(y) + 0.07, rad(y + 0.2) + 0.02, y + 0.08, y + 0.2, { rot: ROT8 }); }
    for (let y = n0 + 0.7; y < n1 - 0.5; y += 0.85) for (let k = 0; k < 8; k++) {
      const a = ROT8 + k * Math.PI / 4; const r = rad(y);
      knob(AU, [sx + Math.cos(a) * r, y, sz + Math.sin(a) * r], V.norm([Math.cos(a), 0.7, Math.sin(a)]), 0.3 * (0.55 + 0.45 * (1 - (y - n0) / (n1 - n0))));
    }
    ngon(AU, sx, sz, 8, 0.12, 0.3, n1 - 0.2, n1 - 0.05, { rot: ROT8, top: true });
    // statue of Saint Michael (gilded): robe, torso, head, wings, raised sword, dragon at the feet
    statue(AU, sx, n1, sz, F);
    reg.spireTop = [sx, 165.8, sz];
    reg.statue = [sx, 162.8, sz];
    reg.towerTop = [sx, tTop, sz];
  }
  // stair turrets at the nave/transept corners
  for (const sd of [-1, 1]) {
    const [x, z] = F.xz(-7.7, sd * 7.1);
    ngon(S, x, z, 14, 1.75, 1.75, FL - 2, 104.2, {});
    ngon(T, x, z, 14, 1.95, 1.95, 104.2, 104.6, {});
    ngon(R, x, z, 14, 2.05, 0.0, 104.6, 109.6, {});
    for (let k = 0; k < 4; k++) { const [wx, wz] = [x, z]; void wx; void wz; }
  }
  // ---- transepts
  for (const sd of [-1, 1]) {
    const v0 = sd < 0 ? -19.5 : tV, v1 = sd < 0 ? -tV : 20.5;
    const tu0 = -6.6, tu1 = 6.0, tE = 94.0, tR = 99.4;
    tint(S, 0.04);
    box(S, F, tu0, tu1, footMin(F, tu0, tu1, v0, v1), tE, v0, v1, { skip: 'top' });
    gableRoof(R, S, F, tu0, tu1, v0, v1 + (sd < 0 ? 0 : 0), tE + 0.25, tR, { axis: 'v', over: 0.25, overEnd: 0.1, noGable0: sd > 0, noGable1: sd < 0 });
    box(PB, F, -0.16 + (tu0 + tu1) / 2, 0.16 + (tu0 + tu1) / 2, tR - 0.05, tR + 0.2, v0, v1);
    const vEnd = sd < 0 ? v0 : v1;
    for (const y of [89.2]) { box(T, F, tu0 - 0.22, tu1 + 0.22, y, y + 0.3, v0 - (sd < 0 ? 0.22 : 0), v1 + (sd > 0 ? 0.22 : 0), {}); }
    // corner buttresses with pinnacles
    for (const u of [tu0, tu1]) {
      box(S, F, u - 0.8, u + 0.8, footMin(F, u - 1, u + 1, vEnd - 2, vEnd + 2), tE + 0.6, vEnd - (sd < 0 ? 1.4 : 0), vEnd + (sd > 0 ? 1.4 : 0), {});
      pinnacle(T, F, u, vEnd + sd * 0.7, 0.45, tE + 0.6, tE + 2.4, tE + 5.2, { gableW: 0.6, crockets: fine ? 4 : 0, CB: T });
    }
    // gable end: big window (north: tall traceried, south: rose) + balustrade
    if (sd < 0) { L.setTint(0.55, 0.5, 0.45); windowOn(L, T, F, (tu0 + tu1) / 2, vEnd, -1, 3.4, 84.8, 7.6, { pointed: 1, frame: 0.3, frameDepth: 0.35, mullions: 3 }); }
    else { ngonOnWall(G, T, F, (tu0 + tu1) / 2, vEnd + 0.03, 91.2, 1.75, 20, 1); for (const k of [-1.1, 1.1]) windowOn(G, T, F, (tu0 + tu1) / 2 + k, vEnd, 1, 1.2, 84.0, 4.6, { frame: 0.18 }); }
    for (const u of [tu0, tu1]) balustrade(T, F.sub(u, v0, -90), 0, v1 - v0, 0, tE + 0.05, 0.95, 0.24, fine);
    // side windows of the transept arms
    for (const u of [tu0, tu1]) windowOn(G, T, F.sub(u, (v0 + v1) / 2, u === tu0 ? 90 : -90), 0, 0, -1, 1.5, 85.0, 4.2, { frame: 0.18 });
    for (const u of [tu0, tu1]) { const uu = u; const FF = F; void FF; box(T, F, uu - 0.3, uu + 0.3, tE - 0.35, tE + 0.05, v0, v1, {}); }
  }
  // ---- Gothic choir (1450-1521): main vessel, polygonal apse, ambulatory + chapels, flying buttresses, pinnacles
  {
    const c0 = 6.0, c1 = 21.6, cv = 5.6, cE = 104.0, cR = 111.0, rA = 5.6;
    const ang = [-90, -54, -18, 18, 54, 90].map((d) => (d * Math.PI) / 180);
    const apse = ang.map((a) => [c1 + Math.cos(a) * rA, Math.sin(a) * rA]);
    const poly = [[c0, -cv], ...apse, [c0, cv]];
    tint(S, 0.03);
    prism(S, F, poly, (u, v) => { const [x, z] = F.xz(u, v); return dtm(x, z) - 2; }, cE, { top: false });
    gableRoof(R, null, F, c0, c1, -cv, cv, cE + 0.3, cR, { axis: 'u', over: 0.25, overEnd: 0 });
    // apse roof: fan from the ridge end
    const rp = F.p(c1, cR, 0);
    const k = (cR - cE - 0.3) / cv; const o = 0.25;
    for (let i = 0; i < apse.length - 1; i++) {
      const a = apse[i], b = apse[i + 1];
      const ea = [c1 + (a[0] - c1) * (1 + o / rA), a[1] * (1 + o / rA)], eb = [c1 + (b[0] - c1) * (1 + o / rA), b[1] * (1 + o / rA)];
      R.triO(F.p(ea[0], cE + 0.3 - k * o, ea[1]), F.p(eb[0], cE + 0.3 - k * o, eb[1]), rp, F.dir((a[0] + b[0]) / 2 - c1, 1, (a[1] + b[1]) / 2));
    }
    box(PB, F, c0, c1, cR - 0.05, cR + 0.22, -0.16, 0.16);
    ngon(PB, ...[F.xz(c1, 0)].flat().slice(0, 1), F.xz(c1, 0)[1], 6, 0.3, 0.05, cR, cR + 2.2, {});
    // balustrade + cornice along the main vessel
    const edges = []; for (let i = 0; i < poly.length - 1; i++) edges.push([poly[i], poly[i + 1]]);
    for (const [a, b] of edges) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const Fe = new Frame(...F.xz(a[0], a[1]), ...(() => { const d = F.dir(b[0] - a[0], 0, b[1] - a[1]); return [d[0], d[2]]; })());
      // outward is -v of Fe if the polygon is ccw... determine by testing the centre
      const mid = F.p((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2); const cen = F.p(c0 + 6, 0, 0);
      const loc = Fe.toLocal(cen[0], cen[2]); const sdOut = loc[1] > 0 ? -1 : 1; void mid;
      box(T, Fe, -0.1, len + 0.1, cE - 0.4, cE + 0.02, sdOut < 0 ? -0.35 : -0.05, sdOut < 0 ? 0.05 : 0.35, {});
      balustrade(T, Fe, 0, len, sdOut * 0.05, cE, 1.0, 0.24, fine, 0.5);
      // clerestory windows: one per edge (straight part split in 3 bays)
      const nW = len > 10 ? 3 : 1;
      for (let w = 0; w < nW; w++) windowOn(ctx.params?.shot === 'F06' ? (rng.next() < 0.6 ? (L.setTint(...(() => { const b = 0.3 + rng.next() * 0.2; return [b, b * 1.15, b * 1.3]; })()), L) : G) : ((q) => { if (q === L) L.setTint(...L.tint.map((x) => x * 0.6)); return q; })(winLit(0.85)), T, Fe, (len * (w + 0.5)) / nW, 0, sdOut, Math.min(2.9, len / nW - 0.9), 95.0, 8.4, { pointed: 1, frame: 0.22, mullions: 3, frameDepth: 0.25 });
      // Flamboyant gablets (wimpergs) over the clerestory windows, piercing the balustrade, crocketed, with a finial
      for (let w = 0; w < nW; w++) {
        const uc = (len * (w + 0.5)) / nW, hw = Math.min(2.9, len / nW - 0.9) / 2 + 0.35, vo = sdOut * 0.32;
        const yb = cE - 1.6, ya = cE + 2.6;
        const pL = Fe.p(uc - hw, yb, vo), pR = Fe.p(uc + hw, yb, vo), pA = Fe.p(uc, ya, vo);
        T.triO(pL, pR, pA, Fe.dir(0, 0, sdOut));
        for (const sg of [-1, 1]) { // raking copings
          const a = Fe.p(uc + sg * hw, yb, vo + sdOut * 0.12), b = Fe.p(uc, ya, vo + sdOut * 0.12), a2 = Fe.p(uc + sg * hw, yb + 0.28, vo + sdOut * 0.12), b2 = Fe.p(uc, ya + 0.28, vo + sdOut * 0.12);
          T.quad(a, b, b2, a2, Fe.dir(0, 0, sdOut));
          for (let k = 1; k <= 3; k++) { const t = k / 4; const q = Fe.p(uc + sg * hw * (1 - t), yb + (ya - yb) * t + 0.3, vo + sdOut * 0.14);
            T.triO(q, V.add(q, [0, 0.34, 0]), V.add(q, Fe.dir(sg * 0.22, 0.1, 0)), Fe.dir(0, 0, sdOut)); } // crockets
        }
        pinnacle(T, Fe, uc, vo, 0.1, ya, ya + 0.3, ya + 1.3, {});
      }
    }
    // ambulatory + radiating chapels (outer ring)
    const rO = 12.9;
    const outer = [[c0 + 0.2, -13.4], [c1 - 2, -13.4], ...ang.slice(1, -1).map((a) => [c1 + Math.cos(a) * rO, Math.sin(a) * rO]), [c1 - 2, 13.4], [c0 + 0.2, 13.4]];
    const ringOuter = [[c0 + 0.2, -13.4], [c1 - 2, -13.4]];
    // chapels: each apse sector gets a polygonal chapel; model the outer wall as the polygon above
    const outerFull = [[c0, -cv], [c0, -13.4], ...outer.slice(1, -1), [c0, 13.4], [c0, cv]];
    void ringOuter;
    const ambTop = 90.6, ambHigh = 95.2;
    tint(S, 0.04);
    // outer walls of the ring
    for (let i = 1; i < outerFull.length - 2; i++) {
      const a = outerFull[i], b = outerFull[i + 1];
      const d = F.dir(b[0] - a[0], 0, b[1] - a[1]); const Fe = new Frame(...F.xz(a[0], a[1]), d[0], d[2]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const cen = F.p(c1, 0, 0); const loc = Fe.toLocal(cen[0], cen[2]); const sdOut = loc[1] > 0 ? -1 : 1;
      const foot = footMin(Fe, 0, len, sdOut < 0 ? -1 : 0, sdOut < 0 ? 0 : 1, 2.0);
      box(S, Fe, 0, len, foot, ambTop, sdOut < 0 ? -0.9 : 0, sdOut < 0 ? 0 : 0.9, {});
      const nW = Math.max(1, Math.round(len / 4.6));
      for (let w = 0; w < nW; w++) {
        windowOn(winLit(0.6), T, Fe, (len * (w + 0.5)) / nW, sdOut < 0 ? -0.9 : 0.9, sdOut, 1.7, 84.2, 5.2, { pointed: 1, frame: 0.16, mullions: 2 });
        if (foot < 74) windowOn(winLit(0.15), T, Fe, (len * (w + 0.5)) / nW, sdOut < 0 ? -0.9 : 0.9, sdOut, 1.2, Math.max(foot + 3, 73.5), 2.6, { frame: 0.15 }); // crypt level
      }
      balustrade(T, Fe, 0, len, sdOut * 0.5, ambTop, 0.85, 0.22, fine, 0.5);
      // roof of this ring sector: from the outer wall up to the main vessel wall
      const ia = i - 1 < 1 ? null : null; void ia;
    }
    // ring roof: lean-to quads between the inner (main vessel) polygon and the outer polygon
    const innerAt = (p) => { // nearest point on the main-vessel polygon (approx: radial for apse, perpendicular for straight)
      if (p[0] <= c1 - 0.01) return [p[0], Math.sign(p[1]) * cv];
      const a = Math.atan2(p[1], p[0] - c1); return [c1 + Math.cos(a) * rA, Math.sin(a) * rA];
    };
    const ringPts = outerFull.slice(1, -1);
    for (let i = 0; i < ringPts.length - 1; i++) {
      const a = ringPts[i], b = ringPts[i + 1]; const ia = innerAt(a), ib = innerAt(b);
      const pa = F.p(a[0], ambTop + 0.1, a[1]), pb = F.p(b[0], ambTop + 0.1, b[1]), qa = F.p(ia[0], ambHigh, ia[1]), qb = F.p(ib[0], ambHigh, ib[1]);
      const m = [(a[0] + b[0]) / 2 - c1, (a[1] + b[1]) / 2];
      PB.quad(pa, pb, qb, qa, F.dir(m[0] > 0 ? m[0] : 0, 3, m[1]));
    }
    // flying buttresses + pier pinnacles + wall pinnacles
    const anchors = [[11.2, -cv, -Math.PI / 2], [16.4, -cv, -Math.PI / 2], [c1, -cv, -Math.PI / 2], [11.2, cv, Math.PI / 2], [16.4, cv, Math.PI / 2], [c1, cv, Math.PI / 2]];
    for (const a of ang.slice(1, -1)) { /* apse vertices except ends */ }
    for (let i = 1; i < apse.length - 1; i++) anchors.push([apse[i][0], apse[i][1], Math.atan2(apse[i][1], apse[i][0] - c1)]);
    for (const [u, v, a] of anchors) {
      const du = Math.cos(a), dv = Math.sin(a);
      const pu = u + du * (rO - rA - 1.4), pv = v + dv * (rO - rA - 1.4);
      const Fp = new Frame(...F.xz(pu, pv), ...(() => { const d = F.dir(du, 0, dv); return [d[0], d[2]]; })());
      // outer pier
      box(S, Fp, -0.75, 0.75, footMin(Fp, -1, 1, -1, 1, 1), 100.6, -0.6, 0.6, {});
      // pier: tall crocketed spire over a gabled stage, ringed by four smaller pinnacles and a lower tier (the 'forest' of R12)
      box(T, Fp, -0.62, 0.62, 100.6, 104.8, -0.62, 0.62, {});
      pinnacle(T, Fp, 0, 0, 0.4, 104.8, 106.8, 113.2 + rng.range(-0.8, 0.8), { gableW: 0.8, crockets: 9, CB: T, crocketScale: 1.7 });
      for (const [a3, b3] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pinnacle(T, Fp, a3 * 0.62, b3 * 0.62, 0.17, 104.8, 106.0, 108.6 + rng.range(-0.4, 0.4), { crockets: 3, CB: T });
      for (const s3 of [-1, 1]) pinnacle(T, Fp, s3 * 0.95, 0, 0.24, 99.0, 101.6, 104.8 + rng.range(-0.3, 0.3), { gableW: 0.35, crockets: 4, CB: T });
      for (const s2 of [-1, 1]) pinnacle(T, Fp, 0, s2 * 0.9, 0.2, 99.6, 101.4, 104.0 + rng.range(-0.3, 0.3), { crockets: 3, CB: T });
      // two flyers (upper and lower) from the pier to the main wall
      const wu = u + du * 0.55, wv = v + dv * 0.55;
      flyer(T, F, pu - du * 0.6, pv - dv * 0.6, 100.2, wu, wv, 103.0, 0.5, 0.62, 10);
      { const mu = (pu + wu) / 2, mv = (pv + wv) / 2; pinnacle(T, F, mu, mv, 0.18, 101.4, 102.2, 104.4, { crockets: 2, CB: T }); }
      flyer(T, F, pu - du * 0.6, pv - dv * 0.6, 95.4, wu, wv, 97.4, 0.45, 0.55, 8);
      // wall buttress + pinnacle on the main vessel
      const Fw = new Frame(...F.xz(u, v), ...(() => { const d = F.dir(du, 0, dv); return [d[0], d[2]]; })());
      box(T, Fw, -0.2, 1.3, ambHigh - 0.5, cE + 0.6, -0.55, 0.55, {});
      if (Math.abs(Math.abs(v) - cv) < 0.01) opt.btr?.(F, u, v, Math.sign(v), 0.55, 1.5, ambHigh - 0.5, cE + 0.6); // shadow bands on the clerestory
      pinnacle(T, Fw, 0.3, 0, 0.32, cE + 0.6, cE + 2.8, cE + 8.2 + rng.range(-0.4, 0.6), { gableW: 0.6, crockets: 7, CB: T, crocketScale: 1.7 });
      // small pinnacles on the ring wall either side
      for (const s of [-1, 1]) {
        const qu = pu + du * 0.9 + -dv * s * 1.9, qv = pv + dv * 0.9 + du * s * 1.9;
        pinnacle(T, F, qu, qv, 0.28, ambTop + 0.8, ambTop + 2.0, ambTop + 4.2, { crockets: 4, CB: T });
      }
    }
    reg.choirCenter = F.p(15, 100, 0);
  }
  reg.churchCenter = F.p(-10, 95, 0);
  reg.naveFacade = F.p(nU0 - 1, 90, 0);
  reg.towerBelfry = F.p(0, 112, 0);

  // ================================================================ WEST TERRACE parapet (platform surface = terrain at ~80)
  {
    // terrace in CH frame: u -55..-31, v -18.5..12 (plus the Saut-Gautier wing to the south-west)
    const yT = 80.0;
    const line = [[-31.4, -17.4], [-52.5, -17.4], [-55.5, -13.0], [-57.5, -6.8], [-61.8, -5.8], [-62.2, 8.6], [-53.0, 9.6], [-45.8, 10.2]];
    const edges = []; for (let i = 0; i < line.length - 1; i++) edges.push([line[i], line[i + 1]]);
    const cen = F.p(-46, 0, -2);
    // paved floor of the terrace (granite slabs)
    const floorPoly = [...line, [-31.4, 10.2]];
    tint(T, 0.03);
    { const tris = THREE.ShapeUtils.triangulateShape(floorPoly.map((q) => new THREE.Vector2(q[0], q[1])), []);
      for (const t of tris) T.triO(F.p(floorPoly[t[0]][0], yT + 0.12, floorPoly[t[0]][1]), F.p(floorPoly[t[1]][0], yT + 0.12, floorPoly[t[1]][1]), F.p(floorPoly[t[2]][0], yT + 0.12, floorPoly[t[2]][1]), [0, 1, 0]); }
    tint(S, 0.05);
    edges.forEach(([a, b]) => {
      const d = F.dir(b[0] - a[0], 0, b[1] - a[1]); const Fe = new Frame(...F.xz(a[0], a[1]), d[0], d[2]);
      const so = Fe.toLocal(cen[0], cen[2])[1] > 0 ? -1 : 1;
      const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // buttresses, string course, blind arches and slit windows on the outer face
      for (let s = 3.2; s < L0 - 2; s += 6.4) {
        const ft = footMin(Fe, s - 1, s + 1, so < 0 ? -2.5 : 0, so < 0 ? 0 : 2.5, 1.5);
        if (yT - ft < 4) continue;
        const ym = ft + (yT - 1.5 - ft) * 0.55;
        box(S, Fe, s - 0.8, s + 0.8, ft, ym, so < 0 ? -2.3 : 0.9, so < 0 ? -0.9 : 2.3, {});
        box(S, Fe, s - 0.7, s + 0.7, ym, yT - 1.4, so < 0 ? -1.7 : 0.9, so < 0 ? -0.9 : 1.7, {});
        S.quad(Fe.p(s - 0.7, yT - 1.4, so * 1.7), Fe.p(s + 0.7, yT - 1.4, so * 1.7), Fe.p(s + 0.7, yT - 0.6, so * 0.9), Fe.p(s - 0.7, yT - 0.6, so * 0.9), Fe.dir(0, 1, so));
        const sm = s + 3.2;
        if (sm < L0 - 1.5) {
          const ft2 = footMin(Fe, sm - 1.5, sm + 1.5, so < 0 ? -1.5 : 0, so < 0 ? 0 : 1.5, 0);
          if (yT - ft2 > 9 && rng.next() < 0.6) windowOn(D, T, Fe, sm, so * 0.92, so, 2.6, ft2 + 1.2, 4.2, { frame: 0.35, frameDepth: 0.2, sill: false });
          if (yT - ft2 > 6) windowOn(rng.next() < 0.3 ? L : G, T, Fe, sm, so * 0.92, so, 0.5, yT - 5.5, 1.6, { frame: 0.12 });
        }
      }
      box(T, Fe, 0, L0, yT - 1.6, yT - 1.3, so < 0 ? -1.15 : -0.9, so < 0 ? 0.9 : 1.15, {});
      const len = L0;
      const n = Math.ceil(len / 3);
      for (let i = 0; i < n; i++) {
        const s0 = (len * i) / n, s1 = (len * (i + 1)) / n;
        const ys = [s0, s1].map((s) => { let lo = 1e9; for (const o of [-1.5, -0.5, 0.5, 1.5]) { const [x, z] = Fe.xz(s, o); lo = Math.min(lo, dtm(x, z)); } return lo - 2; });
        boxGround(S, Fe, s0, s1, [ys[0], ys[1], ys[1], ys[0]], yT - 0.1, -0.9, 0.9, { skip: 'top' });
        box(T, Fe, s0 - 0.3, s1 + 0.3, yT - 0.1, yT + 1.05, -0.35, 0.35, {});
        box(T, Fe, s0 - 0.32, s1 + 0.32, yT + 1.05, yT + 1.2, -0.42, 0.42, {});
      }
    });
    reg.westTerrace = F.p(-43, 80, -3);
  }
  return reg;
}

// round window (rose/oculus) on a wall plane of frame F: centre (u, y), face at v; side = outward sign along v
function ngonOnWall(G, T, F, u, v, y, r, n, side = -1) {
  // wall plane spanned by F.u (horizontal) and up; for the facade case (wall normal along -u) callers pass v-plane via side
  const out = side === 1 ? F.dir(0, 0, 1) : F.dir(-1, 0, 0);
  const P = (a, rr, off) => (side === 1 ? F.p(u + Math.cos(a) * rr, y + Math.sin(a) * rr, v + off) : F.p(u - off, y + Math.sin(a) * rr, v + Math.cos(a) * rr));
  const c = side === 1 ? F.p(u, y, v + 0.03) : F.p(u - 0.03, y, v);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    G.triO(c, P(a0, r, 0.03), P(a1, r, 0.03), out);
    T.quad(P(a0, r, 0.1), P(a1, r, 0.1), P(a1, r + 0.28, 0.1), P(a0, r + 0.28, 0.1), out);
    T.quad(P(a0, r, 0), P(a1, r, 0), P(a1, r, 0.1), P(a0, r, 0.1), null);
  }
  // tracery spokes
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const p0 = P(a, 0.25, 0.06), p1 = P(a, r, 0.06), q0 = P(a + 0.12, 0.25, 0.06), q1 = P(a + 0.05, r, 0.06); T.quad(p0, p1, q1, q0, out); }
}

// gilded Saint Michael (Fremiet, 1897) on top of the spire: striding on the dragon, wings raised high behind, sword held
// straight up. Built at ~1.15x life size so the silhouette reads in the F08 tilt-up.
function statue(AU, x, y0, z, F) {
  const K = 1.15;
  const P = (u, y, v) => [x + (F.ax * u - F.az * v) * K, y0 + (y - y0) * K, z + (F.az * u + F.ax * v) * K];
  const L = (p, q, a, b, n = 7) => limbTo(AU, p, q, a * K, b * K, n);
  ngon(AU, x, z, 10, 0.4 * K, 0.36 * K, y0, y0 + 0.3 * K, { top: true });                        // socle
  // dragon: coiled body, tail, raised head with jaws under the saint's foot
  L(P(-0.45, y0 + 0.4, -0.25), P(0.05, y0 + 0.5, 0.4), 0.16, 0.13); L(P(0.05, y0 + 0.5, 0.4), P(0.5, y0 + 0.38, 0.0), 0.13, 0.09);
  L(P(0.5, y0 + 0.38, 0.0), P(0.3, y0 + 0.35, -0.45), 0.09, 0.03);
  L(P(-0.45, y0 + 0.4, -0.25), P(-0.6, y0 + 0.95, 0.1), 0.14, 0.09); L(P(-0.6, y0 + 0.95, 0.1), P(-0.35, y0 + 1.1, 0.25), 0.09, 0.04);
  for (const sd of [-1, 1]) AU.quad(P(-0.2, y0 + 0.55, sd * 0.1), P(-0.55, y0 + 0.9, sd * 0.55), P(-0.75, y0 + 0.5, sd * 0.6), P(-0.35, y0 + 0.45, sd * 0.15), F.dir(0, 1, sd)); // dragon wings
  // legs: left stepping forward on the dragon, right planted
  L(P(0.25, y0 + 0.62, -0.14), P(0.12, y0 + 1.05, -0.12), 0.08, 0.11); L(P(0.12, y0 + 1.05, -0.12), P(0.0, y0 + 1.5, -0.1), 0.11, 0.14);
  L(P(-0.18, y0 + 0.42, 0.14), P(-0.08, y0 + 1.0, 0.12), 0.08, 0.11); L(P(-0.08, y0 + 1.0, 0.12), P(0.0, y0 + 1.5, 0.1), 0.11, 0.14);
  // armoured torso, skirt of the tunic, shoulders, neck, helmeted head with crest
  ngon(AU, ...P(0, 0, 0).filter((_, i) => i !== 1), 12, 0.36 * K, 0.22 * K, y0 + 1.35 * K, y0 + 1.75 * K, {});
  ngon(AU, ...P(0, 0, 0).filter((_, i) => i !== 1), 12, 0.22 * K, 0.3 * K, y0 + 1.75 * K, y0 + 2.45 * K, {});
  ngon(AU, ...P(0, 0, 0).filter((_, i) => i !== 1), 12, 0.3 * K, 0.12 * K, y0 + 2.45 * K, y0 + 2.62 * K, {});
  L(P(0, y0 + 2.4, -0.3), P(0, y0 + 2.4, 0.3), 0.11, 0.11, 8);                                      // shoulders
  L(P(0, y0 + 2.6, 0), P(0, y0 + 2.78, 0), 0.075, 0.075);
  L(P(0.01, y0 + 2.76, 0), P(0.02, y0 + 3.1, 0), 0.14, 0.11, 9);                                   // head
  L(P(0.02, y0 + 3.05, 0), P(-0.12, y0 + 3.38, 0), 0.08, 0.0, 6);                                  // crest
  // wings: four feather blades per side, raised high and swept back (the dominant silhouette)
  for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) {
    const r = 1 - k * 0.18;
    const root = P(-0.15, y0 + 2.35 - k * 0.08, sd * 0.18);
    const tip = P(-0.5 - k * 0.12, y0 + 2.4 + 2.1 * r, sd * (0.55 + 0.45 * r));
    const elbow = P(-0.4 - k * 0.1, y0 + 2.5 + 1.0 * r, sd * (0.95 + 0.25 * r));
    const low = P(-0.32 - k * 0.12, y0 + 1.45 + k * 0.2, sd * (0.3 + 0.12 * k));
    AU.quad(root, tip, elbow, low, F.dir(-0.3, 0, sd));
    AU.triO(tip, elbow, P(-0.55 - k * 0.1, y0 + 2.4 + 1.7 * r, sd * (1.0 + 0.3 * r)), F.dir(-0.3, 0, sd));
  }
  // right arm raised high, sword straight up with cross guard
  const sh = P(0.04, y0 + 2.4, 0.32), el = P(0.12, y0 + 2.85, 0.45), hand = P(0.1, y0 + 3.3, 0.38);
  L(sh, el, 0.09, 0.075); L(el, hand, 0.075, 0.06);
  ngon(AU, hand[0], hand[2], 8, 0.07 * K, 0.07 * K, hand[1] - 0.06, hand[1] + 0.14, { top: true });
  limbTo(AU, V.add(hand, [0, 0.14, 0]), V.add(hand, [0, 1.75 * K, 0]), 0.055 * K, 0.004, 4);       // blade
  limbTo(AU, V.add(hand, [-0.22 * K * F.ax, 0.16, -0.22 * K * F.az]), V.add(hand, [0.22 * K * F.ax, 0.16, 0.22 * K * F.az]), 0.035 * K, 0.035 * K, 5);
  // left arm forward and down toward the dragon
  L(P(0.04, y0 + 2.4, -0.32), P(0.3, y0 + 2.05, -0.42), 0.085, 0.07); L(P(0.3, y0 + 2.05, -0.42), P(0.45, y0 + 1.7, -0.35), 0.07, 0.055);
}

// cone between two points (limbs, gargoyles, crocket stems)
export function limbTo(B, p, q, w0, w1, n = 6) {
  const d = V.norm(V.sub(q, p)); let s = V.cross(d, [0, 1, 0]); if (Math.hypot(...s) < 0.1) s = [1, 0, 0]; s = V.norm(s);
  const t = V.norm(V.cross(d, s));
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const o0 = V.add(V.mul(s, Math.cos(a0)), V.mul(t, Math.sin(a0))), o1 = V.add(V.mul(s, Math.cos(a1)), V.mul(t, Math.sin(a1)));
    B.quad(V.add(p, V.mul(o0, w0)), V.add(p, V.mul(o1, w0)), V.add(q, V.mul(o1, w1)), V.add(q, V.mul(o0, w1)), V.add(o0, o1));
  }
}
// crocket: a curled leaf knob growing from q along direction o (size s metres)
export function knob(B, q, o, s) {
  const up = [0, 1, 0];
  const stem = V.add(q, V.mul(o, s * 0.9));
  limbTo(B, q, stem, s * 0.28, s * 0.36, 5);
  const head = V.add(stem, V.add(V.mul(o, s * 0.35), V.mul(up, s * 0.35)));
  limbTo(B, stem, head, s * 0.36, s * 0.3, 5);
  limbTo(B, head, V.add(head, V.add(V.mul(o, s * 0.15), V.mul(up, -s * 0.38))), s * 0.3, s * 0.05, 5);
  limbTo(B, V.sub(head, V.mul(up, s * 0.02)), V.add(head, V.mul(up, s * 0.22)), s * 0.3, 0.0, 5);
}
// two-centred pointed arch ribbon in a frame's u-y plane: centre uC, span w, springing yS, rise h, band bw, depth d
function archRibbon(B, F, uC, w, yS, h, bw, d) {
  const N = 10; const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N; const side = t <= 0.5 ? -1 : 1; const a = (t <= 0.5 ? t : 1 - t) * 2; // 0 springing .. 1 apex
    const x = uC + side * (w / 2) * Math.cos(a * Math.PI / 2) ** 0.8; const y = yS + h * Math.sin(a * Math.PI / 2);
    pts.push([x, y]);
  }
  const P = (x, y, v) => F.p(x, y, v);
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; const nx = (-dy / L) * bw / 2, ny = (dx / L) * bw / 2;
    for (const v of [-d / 2, d / 2]) B.quad(P(a[0] - nx, a[1] - ny, v), P(b[0] - nx, b[1] - ny, v), P(b[0] + nx, b[1] + ny, v), P(a[0] + nx, a[1] + ny, v), F.dir(0, 0, Math.sign(v)));
    B.quad(P(a[0] + nx, a[1] + ny, -d / 2), P(b[0] + nx, b[1] + ny, -d / 2), P(b[0] + nx, b[1] + ny, d / 2), P(a[0] + nx, a[1] + ny, d / 2), null);
    B.quad(P(a[0] - nx, a[1] - ny, -d / 2), P(b[0] - nx, b[1] - ny, -d / 2), P(b[0] - nx, b[1] - ny, d / 2), P(a[0] - nx, a[1] - ny, d / 2), null);
  }
}
// small ring (eye of the tracery) in a frame's u-y plane
function ringOn(B, F, uC, yC, r, t, n) {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    for (const v of [-0.05, 0.05]) B.quad(F.p(uC + Math.cos(a0) * r, yC + Math.sin(a0) * r, v), F.p(uC + Math.cos(a1) * r, yC + Math.sin(a1) * r, v), F.p(uC + Math.cos(a1) * (r + t), yC + Math.sin(a1) * (r + t), v), F.p(uC + Math.cos(a0) * (r + t), yC + Math.sin(a0) * (r + t), v), F.dir(0, 0, Math.sign(v)));
  }
}
