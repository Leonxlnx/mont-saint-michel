// North (La Merveille), south (Logis abbatiaux), east (Belle-Chaise, Chatelet, Tour Perrine) blocks and the abbey's
// outer retaining walls. Heights from the LiDAR DSM, footprints from OSM / DSM edges.
import * as THREE from 'three';
import { Frame, WORLD, box, boxGround, prism, gableRoof, hipRoof, leanTo, ngon, pinnacle, windowOn, balustrade } from './kit.js';
import { CH, MV } from './plan.js';

export function buildNorthSouth(ctx, B, opt) {
  const site = ctx.site; const rng = ctx.rng('abbey-blocks');
  const dtm = (x, z) => site.groundAt(x, z);
  const footMin = (F, u0, u1, v0, v1, m = 1.5) => {
    let lo = 1e9;
    const e = 2.5; for (let i = 0; i <= 7; i++) for (let j = 0; j <= 7; j++) { const [x, z] = F.xz(u0 - e + ((u1 - u0 + 2 * e) * i) / 7, v0 - e + ((v1 - v0 + 2 * e) * j) / 7); lo = Math.min(lo, dtm(x, z)); }
    return lo - m;
  };
  const S = B.stone, T = B.trim, R = B.roof, G = B.glass, L = B.lit, D = B.dark, PB = B.lead;
  const fine = opt.fine;
  const tint = (b, k = 0.06) => { const t = 1 + (rng.next() - 0.5) * 2 * k; b.setTint(t * (1 + (rng.next() - 0.5) * 0.04), t, t * (1 + (rng.next() - 0.5) * 0.05)); b.uvOff = [rng.range(0, 40), rng.range(0, 40)]; };
  const litW = () => { const b = 0.5 + rng.next() * 0.9; L.setTint(b, b * (0.88 + 0.16 * rng.next()), b * (0.75 + 0.35 * rng.next())); return L; };
  const glassOr = (p) => (rng.next() < Math.min(0.92, p * (Number(ctx.params?.ablf ?? 1.7))) ? litW() : G);
  const reg = {};
  const groundFn = (F) => (u, v) => { const [x, z] = F.xz(u, v); return dtm(x, z) - 1.5; };
  // window rows on a straight facade (frame Fe: u along the wall, wall face at v = vF, outward side sd)
  const rows = (Fe, u0, u1, vF, sd, foot, top, spec) => {
    for (const r of spec) {
      if (r.y < foot + 1.5 || r.y + r.h > top - 0.8) continue;
      const n = Math.max(1, Math.floor((u1 - u0) / r.step));
      for (let i = 0; i < n; i++) {
        if (r.skip && rng.next() < r.skip) continue;
        const u = u0 + ((u1 - u0) * (i + 0.5)) / n + (r.jit ? rng.range(-r.jit, r.jit) : 0);
        const tS = T.tint.slice(); { const b = 1.22 + rng.range(-0.06, 0.06); T.setTint(b * 1.02, b, b * 0.94); } // pale dressed-stone surrounds
        windowOn(glassOr(r.lit ?? 0.3), T, Fe, u, vF, sd, r.w, r.y, r.h, { round: r.round ?? false, pointed: r.pointed ?? 0, frame: r.frame ?? 0.28, frameDepth: r.fd ?? 0.3, mullions: r.mull ?? 0, rise: r.rise });
        T.setTint(...tS);
      }
    }
  };

  // ================================================================ LA MERVEILLE (north)
  {
    const F = MV;
    // --- west part: Cellier / Salle des Chevaliers / Cloitre (u -34.5..-0.3), cloister on top
    const wTop = 84.6, floorC = 79.4;
    const westPoly = [[-34.5, 0], [-0.3, 0], [-0.3, 22.5], [-29.5, 22.5], [-29.5, 9.8], [-34.5, 9.8]];
    tint(S, 0.05);
    prism(S, F, westPoly, groundFn(F), wTop, { top: false });
    // cloister: garth floor, galleries (lean-to roofs + double colonnades), outer parapet cap
    const g0 = [-24.3, 5.2], g1 = [-7.6, 18.7], gw = 3.4;
    // floor of the whole top
    const capY = floorC;
    const fl = (a, b) => S.quad(F.p(a[0], capY, a[1]), F.p(b[0], capY, a[1]), F.p(b[0], capY, b[1]), F.p(a[0], capY, b[1]), [0, 1, 0]);
    fl([-34.5, 0], [-0.3, 9.8]); fl([-29.5, 9.8], [-0.3, 22.5]);
    box(T, F, -34.5, -0.3, wTop - 0.1, wTop + 0.25, -0.15, 0.6, {});
    // galleries: four lean-tos from the outer ring to the garth
    const oU0 = g0[0] - gw, oU1 = g1[0] + gw, oV0 = g0[1] - gw, oV1 = g1[1] + gw;
    const gy = 82.9, gH = 85.2;
    // inner walls of the outer ring (back walls of the galleries) rise to gH
    box(S, F, oU0 - 0.6, oU0, capY, gH, oV0 - 0.6, oV1 + 0.6, { skip: 'bottom' });
    box(S, F, oU1, oU1 + 0.6, capY, gH, oV0 - 0.6, oV1 + 0.6, { skip: 'bottom' });
    box(S, F, oU0, oU1, capY, gH, oV0 - 0.6, oV0, { skip: 'bottom' });
    box(S, F, oU0, oU1, capY, gH, oV1, oV1 + 0.6, { skip: 'bottom' });
    // roofs (slate) sloping toward the garth
    R.quad(F.p(oU0, gH, oV0), F.p(oU1, gH, oV0), F.p(g1[0] + 0.3, gy, g0[1] - 0.3), F.p(g0[0] - 0.3, gy, g0[1] - 0.3), [0, 1, 0]);
    R.quad(F.p(oU0, gH, oV1), F.p(oU1, gH, oV1), F.p(g1[0] + 0.3, gy, g1[1] + 0.3), F.p(g0[0] - 0.3, gy, g1[1] + 0.3), [0, 1, 0]);
    R.quad(F.p(oU0, gH, oV0), F.p(oU0, gH, oV1), F.p(g0[0] - 0.3, gy, g1[1] + 0.3), F.p(g0[0] - 0.3, gy, g0[1] - 0.3), [0, 1, 0]);
    R.quad(F.p(oU1, gH, oV0), F.p(oU1, gH, oV1), F.p(g1[0] + 0.3, gy, g1[1] + 0.3), F.p(g1[0] + 0.3, gy, g0[1] - 0.3), [0, 1, 0]);
    // garth lawn with a stone border
    { const LW = B.lawn; const a = [g0[0] + 0.3, g0[1] + 0.3], b = [g1[0] - 0.3, g1[1] - 0.3];
      LW.setTint(1, 1, 1); LW.quad(F.p(a[0], capY + 0.06, a[1]), F.p(b[0], capY + 0.06, a[1]), F.p(b[0], capY + 0.06, b[1]), F.p(a[0], capY + 0.06, b[1]), [0, 1, 0]); }
    // colonnades: staggered double rows of colonnettes + arcade band
    const step = fine ? 0.8 : 1.6;
    const colRow = (a, b, off) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.round(len / step);
      for (let i = 0; i <= n; i++) {
        const t = i / n; const u = a[0] + (b[0] - a[0]) * t, v = a[1] + (b[1] - a[1]) * t;
        for (const o of [-0.25, 0.25]) { const [x, z] = F.xz(u + (a[1] === b[1] ? (o > 0 ? step / 2 : 0) : off * o), v + (a[0] === b[0] ? (o > 0 ? step / 2 : 0) : off * o)); ngon(T, x, z, 6, 0.09, 0.09, capY, gy - 0.6, {}); }
      }
      // arcade band on top
      const d = F.dir(b[0] - a[0], 0, b[1] - a[1]); const Fe = new Frame(...F.xz(a[0], a[1]), d[0], d[2]);
      box(T, Fe, -0.3, len + 0.3, gy - 0.6, gy, -0.4, 0.4, {});
      if (fine) for (let i = 0; i < n; i++) windowOn(D, null, Fe, (len * (i + 0.5)) / n, -0.42, -1, step * 0.7, gy - 0.6 - 0.01, 0.01, {});
    };
    colRow([g0[0], g0[1]], [g1[0], g0[1]], 1); colRow([g0[0], g1[1]], [g1[0], g1[1]], 1);
    colRow([g0[0], g0[1]], [g0[0], g1[1]], 1); colRow([g1[0], g0[1]], [g1[0], g1[1]], 1);
    // --- east part: Aumonerie / Salle des Hotes / Refectoire (u -0.3..36.5), steep slate roof
    const eU0 = -0.3, eU1 = 36.4, eV = 13.2, eE = 86.3, eR = 92.9;
    tint(S, 0.05);
    box(S, F, eU0, eU1, footMin(F, eU0, eU1, 0, eV), eE, 0, eV, { skip: 'top' });
    gableRoof(R, S, F, eU0, eU1, 0, eV, eE + 0.25, eR, { axis: 'u', over: 0.3, overEnd: 0.2, ridge: { B: PB, w: 0.14, h: 0.22 } });
    box(T, F, eU0, eU1, eE - 0.35, eE + 0.05, -0.3, eV + 0.3, { skip: 'bottom' });
    // string courses marking the three storeys of La Merveille (north face, both blocks) + corbelled cornice
    for (const y of [66.6, 77.8]) { box(T, F, -34.5, eU1, y, y + 0.32, -0.3, 0, {}); }
    for (let u = -34.2; u < eU1; u += 0.7) box(T, F, u - 0.12, u + 0.12, eE - 0.95, eE - 0.35, -0.32, 0, { skip: 'top' });
    // gable pinnacle turret at the east end (north corner) + Tour des Corbins at the south-east corner
    pinnacle(T, F, eU1 + 0.2, 0.6, 1.05, eE - 6, eE + 4.5, eR + 7.5, { gableW: 1.0, crockets: fine ? 5 : 0, CB: T });
    {
      // Tour des Corbins: a stout drum tower with a corbelled parapet and a slate cone (reads round in F06)
      const [x, z] = [42.2, -27.0]; const Ft = new Frame(x, z, F.ax, F.az);
      const rT = 4.5, ft = footMin(Ft, -rT, rT, -rT, rT);
      ngon(S, x, z, 20, rT, rT, ft, 88.6, {});
      for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; ngon(T, x + Math.cos(a) * (rT + 0.12), z + Math.sin(a) * (rT + 0.12), 4, 0.13, 0.13, 87.6, 88.6, {}); }
      ngon(T, x, z, 20, rT + 0.35, rT + 0.35, 88.6, 89.2, {});
      ngon(R, x, z, 20, rT + 0.5, 0.05, 89.2, 97.6, {});
      ngon(T, x, z, 6, 0.08, 0.02, 97.4, 99.0, {});
      for (let k = 0; k < 4; k++) { const a = -0.3 + k * 0.55; const Fw = new Frame(x + Math.cos(a) * rT, z + Math.sin(a) * rT, -Math.sin(a), Math.cos(a));
        if (k === 1 || k === 2) { const b = 0.3 + rng.next() * 0.3; L.setTint(b, b * 0.9, b * 0.85); windowOn(L, T, Fw, 0, 0, -1, 0.95, 75.5, 9.0, { pointed: 1, frame: 0.22, frameDepth: 0.35, mullions: 2 }); }
        else for (const [y, h, p] of [[68.5, 1.8, 0.4], [76, 2.0, 0.5], [83, 2.2, 0.6]]) if (y > ft + 1.5) windowOn(glassOr(p), T, Fw, 0, 0, -1, 0.55, y, h, { frame: 0.14, frameDepth: 0.2 });
        if (61 > ft + 1.5) windowOn(glassOr(0.3), T, Fw, 0, 0, -1, 0.55, 61, 1.6, { frame: 0.14, frameDepth: 0.2 }); }
      reg.tourCorbins = [x, 92, z];
    }
    // --- north wall buttresses (from the OSM footprint teeth in the west, regular spacing in the east)
    const btr = [[-31.4, 1.3], [-25.5, 5.3], [-19.3, 1.2], [-15.6, 1.7], [-11.6, 1.5], [-6.5, 2.2]];
    for (let u = 3.1; u < eU1 - 1; u += 4.55) btr.push([u, 1.6]);
    btr.push([eU1 - 0.6, 2.0]);
    const tintSave = S.tint.slice();
    for (const [u, w] of btr) {
      { const b = 1.16 + rng.range(-0.05, 0.05); S.setTint(b * 1.02, b, b * 0.95); } // buttress faces: paler, fresher stone (read as light piers)
      const top = u < -0.3 ? wTop - 0.5 : eE - 0.4;
      const foot = footMin(F, u - w / 2, u + w / 2, -2.6, 0, 1.5);
      const h = top - foot; const y1 = foot + h * 0.42, y2 = foot + h * 0.76;
      opt.btr?.(F, u, 0, -1, w / 2, 2.2, foot, top);
      const steps = [[foot, y1, 2.5, 0], [y1, y2, 1.95, 0.08], [y2, top, 1.4, 0.16]];
      for (const [ya, yb, d, inset] of steps) {
        box(S, F, u - w / 2 + inset, u + w / 2 - inset, ya, yb, -d, 0, {});
        const dn = d - 0.55;
        S.quad(F.p(u - w / 2 + inset, yb, -d), F.p(u + w / 2 - inset, yb, -d), F.p(u + w / 2 - inset, yb + 0.75, -Math.max(dn, 0)), F.p(u - w / 2 + inset, yb + 0.75, -Math.max(dn, 0)), F.dir(0, 1, -1));
        S.triO(F.p(u - w / 2 + inset, yb, -d), F.p(u - w / 2 + inset, yb + 0.75, -Math.max(dn, 0)), F.p(u - w / 2 + inset, yb, -Math.max(dn, 0)), F.dir(-1, 0, 0));
        S.triO(F.p(u + w / 2 - inset, yb, -d), F.p(u + w / 2 - inset, yb + 0.75, -Math.max(dn, 0)), F.p(u + w / 2 - inset, yb, -Math.max(dn, 0)), F.dir(1, 0, 0));
      }
    }
    S.setTint(...tintSave);
    // --- windows on the north face: Refectoire (tall narrow lancets), Salle des Hotes, Aumonerie; Chevaliers, Cellier
    const bayEdges = btr.map((b) => b[0]).sort((a, b) => a - b);
    for (let i = 0; i < bayEdges.length - 1; i++) {
      const a = bayEdges[i] + 1.1, b = bayEdges[i + 1] - 1.1; if (b - a < 1) continue;
      const c = (a + b) / 2;
      const footHere = footMin(F, a, b, -1, 0.5, 0);
      if (c > 0) {
        for (const k of [-1, 1]) windowOn(glassOr(0.3), T, F, c + k * (b - a) / 4.4, 0, -1, Math.min(0.85, (b - a) * 0.25), 80.8, 3.2, { pointed: 0.6, frame: 0.18, frameDepth: 0.3 });
        windowOn(glassOr(0.36), T, F, c, 0, -1, Math.min(1.8, (b - a) * 0.64), 71.6, 4.6, { round: true, rise: 0.8, frame: 0.24, frameDepth: 0.35, mullions: 2 });
        if (footHere < 60) windowOn(glassOr(0.1), T, F, c, 0, -1, 0.9, 62.0, 2.6, { frame: 0.14 });
      } else {
        windowOn(glassOr(0.4), T, F, c, 0, -1, Math.min(1.8, (b - a) * 0.55), 69.5, 6.4, { pointed: 1, frame: 0.16, mullions: 2 });
        if (footHere < 57) windowOn(G, T, F, c, 0, -1, 0.5, 59.0, 2.0, { frame: 0.12 });
        // cloister north wall: small square openings
        windowOn(D, T, F, c, 0, -1, 0.7, 80.6, 1.6, { frame: 0.12 });
      }
    }
    // south face of the refectory (above the lower buildings) and east gable
    rows(F, eU0 + 2, eU1 - 2, eV, 1, 80, eE, [{ y: 81.0, h: 4.0, w: 0.55, step: 2.6, pointed: 1, lit: 0.2 }]);
    {
      const Fe = F.sub(eU1, eV, 90); // east gable wall: u along -v, outward +u of MV
      void Fe;
      const Fg = new Frame(...F.xz(eU1, 0), F.dir(0, 0, 1)[0], F.dir(0, 0, 1)[2]); // u along MV +v, outward = MV +u = Fg -v
      { L.setTint(0.4, 0.36, 0.32); windowOn(L, T, Fg, eV / 2, 0, -1, 2.6, 77.5, 9.2, { pointed: 1, frame: 0.32, frameDepth: 0.4, mullions: 3 }); }
      for (const k of [-3.6, 3.6]) { const b = 0.3 + rng.next() * 0.25; L.setTint(b, b * 0.9, b * 0.85); windowOn(L, T, Fg, eV / 2 + k, 0, -1, 1.1, 74.0, 9.6, { pointed: 1, frame: 0.24, frameDepth: 0.35, mullions: 2 }); }
      windowOn(glassOr(0.3), T, Fg, eV / 2, 0, -1, 1.4, 71.5, 4.6, { pointed: 1, frame: 0.16 });
      rows(Fg, 1.5, eV - 1.5, 0, -1, footMin(F, eU1 - 1, eU1 + 1, 0, eV, 0), eE, [{ y: 62, h: 2.4, w: 0.9, step: 4.5, lit: 0.2 }]);
      // west face of the west block
      const Fw = new Frame(...F.xz(-34.5, 0), F.dir(0, 0, 1)[0], F.dir(0, 0, 1)[2]); // outward = MV -u = Fw +v
      rows(Fw, 1.0, 9.0, 0, 1, footMin(F, -35, -34, 0, 9.8, 0), wTop, [{ y: 70, h: 5, w: 1.3, step: 4.5, pointed: 1, lit: 0.2 }, { y: 60, h: 2.0, w: 0.6, step: 4.5 }]);
      // the three great arches of the cloister's west gallery (the unbuilt chapter-house openings)
      for (const k of [2.0, 4.9, 7.8]) windowOn(G, T, Fw, k, 0, 1, 2.1, 79.9, 3.9, { pointed: 1, frame: 0.3, frameDepth: 0.25, mullions: 2 });
    }
    // between the refectory and the church: kitchens / chapelle Sainte-Madeleine (lower, flat lead roofs)
    {
      const Fk = MV; const u0 = 0.5, u1 = 28.0, v0 = eV, v1 = 23.0;
      box(S, Fk, u0, u1, footMin(Fk, u0, u1, v0, v1), 84.2, v0, v1, { skip: 'top' });
      PB.quad(Fk.p(u0, 84.2, v0), Fk.p(u1, 84.2, v0), Fk.p(u1, 85.2, v1), Fk.p(u0, 85.2, v1), [0, 1, 0]);
      box(T, Fk, u0, u1, 84.2, 85.0, v0 + 0.1, v0 + 0.6, {});
      rows(Fk.sub(u1, v0, -90), 1.0, v1 - v0 - 1, 0, -1, 60, 84, [{ y: 78.5, h: 3.2, w: 1.0, step: 3.3, pointed: 1, lit: 0.25 }, { y: 72, h: 2.4, w: 0.8, step: 3.3 }]);
    }
    reg.merveille = F.p(5, 82, 6);
    reg.merveilleNorthWall = F.p(5, 70, -2);
  }

  // ================================================================ north-west Romanesque block (Promenoir, Aquilon) + cistern court
  {
    const F = CH;
    const u0 = -31.2, u1 = -6.8, v0 = -23.0, v1 = -12.4;
    tint(S, 0.06);
    box(S, F, u0, u1, footMin(F, u0, u1, v0, v1), 85.2, v0, v1, { skip: 'top' });
    PB.quad(F.p(u0, 85.2, v0), F.p(u1, 85.2, v0), F.p(u1, 86.0, v1), F.p(u0, 86.0, v1), [0, 1, 0]);
    box(T, F, u0 - 0.1, u1, 85.0, 85.9, v0 - 0.15, v0 + 0.45, {});
    rows(F, u0 + 1, u1 - 1, v0, -1, footMin(F, u0, u1, v0 - 1, v0, 0), 85, [{ y: 81.2, h: 2.4, w: 0.9, step: 3.4, round: true, lit: 0.1 }]);
  }

  // ================================================================ LOGIS ABBATIAUX (south): tall sheer walls, small windows, slate roofs, chimneys
  {
    const blocks = [
      { a: [-6.4, 39.3], b: [11.4, 33.3], depth: 12.5, eave: 85.4, ridge: 90.2, big: true },
      { a: [11.4, 33.3], b: [21.2, 28.6], depth: 13.0, eave: 83.4, ridge: 87.2 },
      { a: [21.2, 28.6], b: [36.2, 24.0], depth: 10.5, eave: 84.4, ridge: 88.6 },
      { a: [-21.3, 33.4], b: [-6.4, 33.0], depth: 11.0, eave: 82.6, ridge: 86.0 },
      { a: [-37.5, 25.9], b: [-21.3, 33.4], depth: -10.0, eave: 85.6, ridge: 89.4 }, // Chapelle Saint-Etienne / Infirmerie wing
    ];
    // slender square stair tower between the west wing and the Logis (seen in R12), and a projecting tower-block on the main Logis
    {
      const Ft = new Frame(-21.6, 33.0, 0.97, -0.24);
      box(S, Ft, -1.4, 1.4, footMin(Ft, -1.4, 1.4, -1.4, 1.4), 88.6, -1.4, 1.4, { skip: 'top' });
      hipRoof(R, Ft, -1.4, 1.4, -1.4, 1.4, 88.7, 92.4, 0.25);
      rows(Ft, -0.8, 0.8, 1.4, 1, 60, 88.6, [{ y: 66, h: 1.2, w: 0.4, step: 2 }, { y: 72, h: 1.2, w: 0.4, step: 2 }, { y: 78, h: 1.2, w: 0.4, step: 2 }, { y: 84, h: 1.3, w: 0.45, step: 2, lit: 0.5 }]);
      const Fp = new Frame(-6.4, 39.3, 11.4 + 6.4, 33.3 - 39.3); // main Logis facade, +v = south (outward)
      for (const [u0, u1, ex, eav, rid] of [[1.0, 7.4, 1.6, 86.2, 91.4], [12.2, 16.6, 1.2, 85.0, 89.6]]) {
        box(S, Fp, u0, u1, footMin(Fp, u0, u1, 0, ex), eav, -3, ex, { skip: 'top' });
        gableRoof(R, S, Fp, u0, u1, -3, ex, eav + 0.2, rid, { axis: 'v', over: 0.3, overEnd: 0.25, noGable0: true });
        box(T, Fp, u0 - 0.15, u1 + 0.15, eav - 0.3, eav + 0.1, -3, ex + 0.15, {});
        rows(Fp, u0 + 0.6, u1 - 0.6, ex, 1, 58, eav, [{ y: 77.6, h: 3.8, w: 1.15, step: 1.6, pointed: 0, round: true, lit: 0.5, frame: 0.18 }, { y: 72.2, h: 2.4, w: 1.0, step: 2.2, lit: 0.3 }, { y: 67.0, h: 1.8, w: 0.8, step: 2.6, lit: 0.2 }, { y: 62.5, h: 1.2, w: 0.6, step: 3.2 }]);
      }
    }
    for (const bl of blocks) {
      const dx = bl.b[0] - bl.a[0], dz = bl.b[1] - bl.a[1]; const len = Math.hypot(dx, dz);
      // frame: u along the facade, v pointing INTO the building (north); facade at v = 0, outward = -v
      let F = new Frame(bl.a[0], bl.a[1], dx, dz);
      let dep = bl.depth;
      // frame v axis = (-az, ax); for an eastward facade that points south: flip with negative depth
      const vIn = F.dir(0, 0, 1); const inward = vIn[2] < 0 ? 1 : -1; // inward = toward the north (smaller z)
      const v0 = inward > 0 ? 0 : -Math.abs(dep), v1 = inward > 0 ? Math.abs(dep) : 0;
      if (bl.depth < 0) { /* the SW wing faces south-west: depth measured to the north-east */ }
      tint(S, 0.07);
      const foot = footMin(F, 0, len, v0, v1, 1.5);
      box(S, F, 0, len, foot, bl.eave, v0, v1, { skip: 'top' });
      hipRoof(R, F, 0, len, v0, v1, bl.eave + 0.2, bl.ridge, 0.35);
      { const dep2 = Math.abs(v1 - v0) / 2, vm = (v0 + v1) / 2; if (len > 2 * dep2) box(PB, F, dep2, len - dep2, bl.ridge - 0.06, bl.ridge + 0.2, vm - 0.14, vm + 0.14, {}); }
      box(T, F, -0.15, len + 0.15, bl.eave - 0.3, bl.eave + 0.15, v0 - 0.2, v1 + 0.2, {});
      // facade windows: 5 floors of small openings, irregular
      const vF = inward > 0 ? v0 : v1, sd = inward > 0 ? -1 : 1;
      const ff = footMin(F, 0, len, vF - 1, vF + 1, 0);
      rows(F, 1.2, len - 1.2, vF, sd, ff, bl.eave, [
        { y: 80.0, h: 2.6, w: 1.3, step: 2.6, jit: 0.15, skip: 0.08, lit: 0.5, round: true, rise: 0.65 },
        { y: 75.6, h: 2.8, w: 1.3, step: 2.6, jit: 0.15, skip: 0.1, lit: 0.5, round: true, rise: 0.65 },
        { y: 71.4, h: 2.7, w: 1.25, step: 2.8, jit: 0.2, skip: 0.15, lit: 0.45, round: true, rise: 0.62 },
        { y: 67.2, h: 2.2, w: 1.0, step: 3.0, jit: 0.3, skip: 0.25, lit: 0.35, round: true, rise: 0.5 },
        { y: 63.0, h: 1.9, w: 0.9, step: 3.0, jit: 0.4, skip: 0.3, lit: 0.3, round: true, rise: 0.45 },
        { y: 58.6, h: 1.6, w: 0.8, step: 3.4, jit: 0.4, skip: 0.35, lit: 0.25 },
        { y: 54.4, h: 1.4, w: 0.7, step: 3.8, jit: 0.5, skip: 0.45, lit: 0.2 },
      ]);
      // projecting buttress-towers along the facade
      const nb = Math.max(1, Math.round(len / 5.2));
      for (let i = 0; i <= nb; i++) {
        const u = Math.min(len - 0.7, Math.max(0.7, (len * i) / nb)); const w = rng.range(1.2, 1.6);
        const bt = footMin(F, u - w, u + w, vF - 2, vF + 1, 1.5);
        const top = bl.eave - rng.range(0.6, 2.5); const ym = bt + (top - bt) * rng.range(0.45, 0.6);
        const o1 = 1.7, o2 = 1.1; opt.btr?.(F, u, vF, sd, w / 2, 1.5, bt, top); const tS = S.tint.slice(); { const b = 1.32 + rng.range(-0.05, 0.05); S.setTint(b * 1.02, b, b * 0.93); }
        box(S, F, u - w / 2, u + w / 2, bt, ym, sd < 0 ? vF - o1 : vF, sd < 0 ? vF : vF + o1, {});
        box(S, F, u - w / 2 + 0.1, u + w / 2 - 0.1, ym, top, sd < 0 ? vF - o2 : vF, sd < 0 ? vF : vF + o2, {});
        S.quad(F.p(u - w / 2, ym, vF + sd * o1), F.p(u + w / 2, ym, vF + sd * o1), F.p(u + w / 2, ym + 0.7, vF + sd * o2), F.p(u - w / 2, ym + 0.7, vF + sd * o2), F.dir(0, 1, sd));
        S.quad(F.p(u - w / 2 + 0.1, top, vF + sd * o2), F.p(u + w / 2 - 0.1, top, vF + sd * o2), F.p(u + w / 2 - 0.1, top + 0.9, vF), F.p(u - w / 2 + 0.1, top + 0.9, vF), F.dir(0, 1, sd));
        S.setTint(...tS);
      }
      // string courses across the facade
      for (const y of [70.0, 78.6]) if (y > ff + 2 && y < bl.eave - 2) box(T, F, 0, len, y, y + 0.28, sd < 0 ? vF - 0.22 : vF, sd < 0 ? vF : vF + 0.22, {});
      // dormers (lucarnes) on the facade slope
      {
        const inS = -sd; // direction into the building along v
        const nd = Math.floor(len / 4.2);
        for (let i = 0; i < nd; i++) {
          if (rng.next() < 0.3) continue;
          const u = (len * (i + 0.5)) / nd; const w = 0.62;
          const vf = vF + inS * 0.6, vb = vF + inS * 2.6;
          const yb = bl.eave + 0.25, yt = yb + 1.5;
          const Fd = new Frame(...F.xz(u, 0), F.ax, F.az);
          box(T, Fd, -w, w, yb - 0.4, yt, Math.min(vf, vb), Math.max(vf, vb), {});
          gableRoof(R, T, Fd, -w, w, Math.min(vf, vb) - (inS < 0 ? 0.15 : 0), Math.max(vf, vb) + (inS > 0 ? 0.15 : 0), yt, yt + 0.85, { axis: 'v', over: 0.12, overEnd: 0.1, noGable0: inS < 0, noGable1: inS > 0 });
          windowOn(rng.next() < 0.4 ? L : G, null, Fd, 0, vf, sd, 0.6, yb + 0.15, 1.0, {});
        }
      }
      // chimneys
      const nc = 1 + Math.floor(len / 9);
      for (let i = 0; i < nc; i++) {
        const u = rng.range(1.5, len - 1.5), v = (v0 + v1) / 2 + rng.range(-1.5, 1.5);
        const hgt = bl.ridge + rng.range(0.6, 2.0);
        box(S, F, u - 0.5, u + 0.5, bl.eave, hgt, v - 0.35, v + 0.35, {});
        box(T, F, u - 0.6, u + 0.6, hgt, hgt + 0.18, v - 0.45, v + 0.45, {});
      }
      // gable-end small windows on the short sides
      for (const ue of [0, len]) {
        const Fs = new Frame(...F.xz(ue, 0), F.dir(0, 0, 1)[0], F.dir(0, 0, 1)[2]);
        rows(Fs, Math.min(v0, v1) + 1.2, Math.max(v0, v1) - 1.2, 0, ue === 0 ? 1 : -1, footMin(F, ue - 1, ue + 1, v0, v1, 0), bl.eave, [{ y: 76.4, h: 1.7, w: 0.9, step: 3.5, skip: 0.3, lit: 0.3 }, { y: 70, h: 1.5, w: 0.8, step: 4, skip: 0.5 }]);
      }
    }
    // stair turrets (OSM stairs_tower)
    for (const [x, z, top] of [[3.4, 36.3, 86.4], [28.4, 13.8, 86.0]]) {
      ngon(S, x, z, 14, 1.55, 1.55, dtm(x, z) - 1.5, top, {});
      ngon(T, x, z, 14, 1.72, 1.72, top, top + 0.3, {});
      ngon(R, x, z, 14, 1.85, 0, top + 0.3, top + 4.2, {});
    }
    reg.logis = [10, 75, 34];
  }

  // ================================================================ EAST: Belle-Chaise, Chatelet, Tour Perrine, east Logis
  {
    const osm = (id) => site.osm.buildings.find((b) => b.id === id) || site.osm.parts.find((b) => b.id === id);
    const W = WORLD;
    const polyOf = (f) => { const p = f.pts.slice(); if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop(); return p; };
    const crenel = (poly, y, h = 0.9, merlon = 0.8, gap = 0.6) => {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.4) continue;
        const Fe = new Frame(a[0], a[1], b[0] - a[0], b[1] - a[1]);
        box(T, Fe, 0, len, y, y + 0.35, -0.3, 0.3, {});
        for (let s = 0.2; s + merlon <= len; s += merlon + gap) box(T, Fe, s, s + merlon, y + 0.35, y + 0.35 + h, -0.28, 0.28, {});
      }
    };
    // Belle-Chaise (flat lead roof behind a parapet at ~80)
    const bc = osm(322437000);
    if (bc) {
      const p = polyOf(bc); tint(S, 0.05);
      prism(S, W, p, (x, z) => dtm(x, z) - 1.5, 80.0, { top: false });
      const tris = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
      for (const t of tris) PB.triO([p[t[0]][0], 79.6, p[t[0]][1]], [p[t[1]][0], 79.6, p[t[1]][1]], [p[t[2]][0], 79.6, p[t[2]][1]], [0, 1, 0]);
      const simple = [[33.1, -9.5], [52.0, -8.7], [50.5, 3.4], [43.6, 1.8], [35.7, 2.1], [30.3, 1.5], [28.8, -1.6]];
      crenel(simple.slice().reverse(), 80.0, 0.0, 0.8, 0.6);
      // big pointed windows of the Salle des Gardes / Belle-Chaise east face
      const Fe = new Frame(52.0, -8.7, 50.5 - 52.0, 3.4 + 8.7);
      // east face (outward = -v of Fe): Salle des Gardes / Belle-Chaise: tall pointed windows over two rows of arched ones,
      // buttresses between bays, string courses
      for (const u of [2.2, 6.0, 9.8]) windowOn(glassOr(0.7), T, Fe, u, 0, -1, 1.5, 72.6, 5.0, { pointed: 1, frame: 0.2, frameDepth: 0.25, mullions: 2 });
      rows(Fe, 0.8, 11.4, 0, -1, 56, 80, [{ y: 67.8, h: 2.4, w: 0.95, step: 1.9, lit: 0.6, round: true, rise: 0.47 }, { y: 63.4, h: 2.2, w: 0.9, step: 1.9, lit: 0.5, round: true, rise: 0.45 }, { y: 59.6, h: 1.6, w: 0.7, step: 2.5, lit: 0.3 }]);
      for (const u of [0.2, 4.1, 7.9, 11.9]) { const ft = footMin(Fe, u - 0.5, u + 0.5, -2, 0, 1.5); opt.btr?.(Fe, u, 0, -1, 0.5, 1.3, ft, 77.8); box(S, Fe, u - 0.5, u + 0.5, ft, 77.8, -1.3, 0, {}); S.quad(Fe.p(u - 0.5, 77.8, -1.3), Fe.p(u + 0.5, 77.8, -1.3), Fe.p(u + 0.5, 79.2, 0), Fe.p(u - 0.5, 79.2, 0), Fe.dir(0, 1, -1)); }
      for (const y of [66.8, 71.6, 78.6]) box(T, Fe, -0.2, 12.4, y, y + 0.28, -0.25, 0, {});
      // south face of Belle-Chaise (toward the Logis court) and the Salle des Gardes front
      const Fs2 = new Frame(30.3, 1.5, 43.4 - 30.3, 2.0 - 1.5);
      rows(Fs2, 1, 12.5, 0, 1, 60, 80, [{ y: 74.0, h: 3.2, w: 1.1, step: 2.6, lit: 0.55, pointed: 1 }, { y: 69.0, h: 2.2, w: 0.9, step: 2.6, lit: 0.45, round: true, rise: 0.45 }, { y: 65.0, h: 1.6, w: 0.7, step: 3.2, lit: 0.3 }]);
      // flamboyant gable crowning Belle-Chaise toward the Chatelet (seen from the east)
      reg.belleChaise = [44, 76, -3];
    }
    // Chatelet: gatehouse with two corbelled turrets ("bombardes") flanking the gate, machicolations, crenellations
    const chp = osm(322437046);
    if (chp) {
      const p = polyOf(chp); tint(S, 0.04);
      prism(S, W, p, (x, z) => dtm(x, z) - 1.5, 73.2, { top: false });
      const tris = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
      for (const t of tris) PB.triO([p[t[0]][0], 72.9, p[t[0]][1]], [p[t[1]][0], 72.9, p[t[1]][1]], [p[t[2]][0], 72.9, p[t[2]][1]], [0, 1, 0]);
      crenel([[43.8, -17.7], [51.4, -18.8], [52.3, -11.0], [52.0, -8.7], [44.4, -9.4]].reverse(), 73.2, 0.9);
      // gate facade faces east at x ~ 51.8: two round turrets with machicolations and slate cones
      const Fe = new Frame(51.4, -18.8, 52.3 - 51.4, -11.0 + 18.8); // u from south to north, outward east = -v? check below
      const outE = Fe.dir(0, 0, 1)[0] > 0 ? 1 : -1;
      for (const u of [2.2, 5.6]) {
        const [x, z] = Fe.xz(u, outE * 1.2);
        const yb = 61.5;
        ngon(S, x, z, 12, 0.6, 1.45, yb - 1.5, yb + 1.2, {}); // corbelled base
        ngon(S, x, z, 12, 1.45, 1.45, yb + 1.2, 74.0, {});
        for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; ngon(T, x + Math.cos(a) * 1.5, z + Math.sin(a) * 1.5, 4, 0.12, 0.12, 73.0, 74.0, {}); }
        ngon(T, x, z, 12, 1.7, 1.7, 74.0, 74.4, {});
        ngon(R, x, z, 12, 1.75, 0, 74.4, 78.6, {});
        reg['chateletTurret' + (u < 4 ? 'S' : 'N')] = [x, 72, z];
      }
      windowOn(D, T, Fe, 3.9, 0, outE, 2.6, 58.0, 4.2, { frame: 0.4, frameDepth: 0.35, sill: false }); // gate arch
      // machicolation corbels across the facade
      for (let u = 0.4; u < 7.6; u += 0.7) box(T, Fe, u - 0.14, u + 0.14, 71.6, 72.4, outE > 0 ? 0 : -0.5, outE > 0 ? 0.5 : 0, {});
      box(T, Fe, 0, 7.8, 72.4, 73.2, outE > 0 ? 0 : -0.55, outE > 0 ? 0.55 : 0, {});
      reg.chatelet = [48, 68, -14];
    }
    // Tour Perrine
    const tp = osm(322437071);
    if (tp) {
      const c = [45.0, 5.4]; const Ft = new Frame(c[0], c[1], 1, -0.35);
      tint(S, 0.05);
      box(S, Ft, -3.0, 3.0, footMin(Ft, -3, 3, -2.6, 2.6), 80.6, -2.6, 2.6, { skip: 'top' });
      hipRoof(R, Ft, -3.0, 3.0, -2.6, 2.6, 80.8, 84.6, 0.3);
      rows(Ft, -2.2, 2.2, 2.6, 1, 58, 80.6, [{ y: 77, h: 1.6, w: 0.7, step: 2.5, lit: 0.4 }, { y: 72.5, h: 1.5, w: 0.7, step: 2.5, lit: 0.3 }, { y: 68, h: 1.4, w: 0.6, step: 2.5 }]);
      reg.tourPerrine = [c[0], 80, c[1]];
    }
    // east Logis (between Belle-Chaise and the main Logis)
    const le = osm(322437048);
    if (le) {
      { const Fx = new Frame(43.4, 2.0, 33.3 - 43.4, 18.5 - 2.0); // v = (-az, ax) points east-north-east = outward? test below
        const out = Fx.dir(0, 0, 1)[0] > 0 ? 1 : -1;
        const L2 = Math.hypot(10.1, 16.5);
        rows(Fx, 0.8, L2 - 0.8, 0, out, 58, 83, [{ y: 79.0, h: 2.4, w: 1.1, step: 3.2, lit: 0.3, round: true, rise: 0.5, skip: 0.2 }, { y: 74.8, h: 2.4, w: 1.1, step: 3.2, lit: 0.25, round: true, rise: 0.5, skip: 0.25 }, { y: 70.4, h: 2.0, w: 0.9, step: 3.6, lit: 0.2, round: true, rise: 0.4, skip: 0.3 }, { y: 66.2, h: 1.6, w: 0.75, step: 4.0, lit: 0.12, skip: 0.4 }]);
        for (const y of [73.9, 78.2]) box(T, Fx, 0, L2, y, y + 0.26, out > 0 ? 0 : -0.24, out > 0 ? 0.24 : 0, {}); }
      const F = new Frame(29.3, 12.6, 35.7 - 29.3, 2.1 - 12.6); // along the west side, toward the north-east
      const len = Math.hypot(35.7 - 29.3, 2.1 - 12.6);
      tint(S, 0.06);
      box(S, F, 0, len, footMin(F, 0, len, -9.5, 0), 83.0, -9.5, 0, { skip: 'top' });
      hipRoof(R, F, 0, len, -9.5, 0, 83.2, 87.0, 0.3);
      rows(F, 1, len - 1, -9.5, -1, footMin(F, 0, len, -10.5, -9, 0), 83, [{ y: 79.0, h: 2.3, w: 1.0, step: 2.4, lit: 0.55, round: true, rise: 0.48 }, { y: 75.0, h: 2.3, w: 1.0, step: 2.4, lit: 0.5, round: true, rise: 0.48 }, { y: 70.6, h: 1.9, w: 0.9, step: 2.8, lit: 0.35 }, { y: 66, h: 1.5, w: 0.7, step: 3.2, lit: 0.2 }]);
    }
  }

  // ================================================================ outer retaining walls / foundations of the abbey (OSM 'Abbaye' lines)
  {
    const lines = site.osm.walls.filter((w) => w.t && w.t.name === 'Abbaye du Mont Saint-Michel');
    const bldPolys = [322437000, 322437046, 322437071, 322437048, 322437049].map((id) => (site.osm.buildings.find((b) => b.id === id) || {}).pts).filter(Boolean);
    const pip = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
    const nearBld = (x, z) => { for (const P of bldPolys) for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (pip(x + dx, z + dz, P)) return true; return false; };
    tint(S, 0.08);
    const dsmAt = (x, z) => site.surfaceAt(x, z);
    for (const w of lines) {
      const pts = w.pts;
      // sample the line every ~2.5 m: foot (lowest DTM nearby) and top (median DSM across the wall)
      const samp = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.3) continue;
        const Fe = new Frame(a[0], a[1], b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / 2.5));
        for (let k = 0; k < n; k++) {
          const s0 = (len * k) / n, s1 = (len * (k + 1)) / n, sm = (s0 + s1) / 2;
          let lo = 1e9; const hs = [];
          for (const o of [-2.5, -1, 0, 1, 2.5]) { const [x, z] = Fe.xz(sm, o); lo = Math.min(lo, dtm(x, z)); }
          for (const o of [-1.2, -0.4, 0.4, 1.2]) { const [x, z] = Fe.xz(sm, o); hs.push(dsmAt(x, z)); }
          hs.sort((p, q) => p - q);
          if (hs[2] > 81.5) continue; // building facade: modelled separately
          { const [x, z] = Fe.xz(sm, 0); const m = MV.toLocal(x, z); if (m[0] > -37 && m[0] < 40 && m[1] > -4.5 && m[1] < 25) continue; }
          { const [x, z] = Fe.xz(sm, 0); if (nearBld(x, z)) continue; } // facades of the east/south buildings are modelled with their windows
          samp.push({ Fe, s0, s1, lo, top: Math.min(hs[2], 81.0) });
        }
      }
      // smooth the tops along the line (running max over +-2 samples, then quantise) so the crest reads as masonry courses
      // median over +-4 samples (~10 m) then 1 m courses: long level crests instead of jagged stumps
      const tops = samp.map((s, i) => { const w = []; for (let j = Math.max(0, i - 4); j <= Math.min(samp.length - 1, i + 4); j++) w.push(samp[j].top); w.sort((p, q) => p - q); return Math.round(w[w.length >> 1]); });
      samp.forEach((s, i) => {
        const top = tops[i];
        if (top - s.lo < 4) return;
        const y0s = [s.s0, s.s1].map((u) => { let l2 = 1e9; for (const o of [-1.5, 0, 1.5]) { const [x, z] = s.Fe.xz(u, o); l2 = Math.min(l2, dtm(x, z)); } return l2 - 1.5; });
        boxGround(S, s.Fe, s.s0 - 0.05, s.s1 + 0.05, [y0s[0], y0s[1], y0s[1], y0s[0]], top, -1.0, 1.0, {});
        box(T, s.Fe, s.s0 - 0.05, s.s1 + 0.05, top, top + 0.3, -1.1, 1.1, {});
      });
    }
  }
  return reg;
}
