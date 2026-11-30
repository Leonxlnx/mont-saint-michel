// Porte du Roi (king's gate) with the Logis du Roi (town hall) above it, see cook/refs/R09.jpg:
// pointed arch with dressed voussoirs, raised portcullis, drawbridge with its two lifting beams (fleches) and chains,
// projecting avant-corps with trefoil frieze, shield and wave relief, machicolation corbels, Logis with slate roof.
// Local frame: O = west face at the passage axis, U along the face (towards the south), V into the passage (east).
import * as THREE from 'three';
import { K } from './stone.js';
import { quadN } from './walls.js';
import { blockBox, blockFace } from './blocks.js';

export function buildGate(gb, ctx, o) {
  const O = [41.2, 116.3];
  const U = [0.262, 0.965], V = [0.965, -0.262];
  const g = 8.7;                      // threshold height
  const eave = 22.6, ridge = 25.9;
  const u0 = -4.4, u1 = 4.6, v1 = 7.9;
  const W = (u, y, v) => [O[0] + u * U[0] + v * V[0], y, O[1] + u * U[1] + v * V[1]];
  const rng = o.rng;
  let seedN = 0; const sd = (kind, top = eave, base = g) => [kind, 300 + (seedN++) * 7.13 + rng.next(), top, base];
  // box in local coords: u range, y range, v range
  const B = (ua, ub, ya, yb, va, vb, kind, skip = '', s = null) => {
    const c = W((ua + ub) / 2, (ya + yb) / 2, (va + vb) / 2);
    // front (+across) of GB.box = (-az, ax) of the along axis U = -V (west), so across extent maps to v
    if (kind === K.ASHLAR && o.near && o.near(c, Math.max(ub - ua, yb - ya, vb - va) / 2)) {
      const st = s || sd(kind);
      gb.box(c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, [K.MORTAR, st[1], st[2], st[3]], skip);
      const faces = 'fklr'.split('').filter((f) => !skip.includes(f)).join('');
      blockBox(gb, c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, rng, (p) => o.near(p, 2), { yTop: eave, yBase: g, hMin: 0.3, hMax: 0.58, wMin: 0.35, wMax: 0.85, proud: 0.02 }, faces);
      return;
    }
    gb.box(c, U[0], U[1], (ub - ua) / 2, (yb - ya) / 2, (vb - va) / 2, s || sd(kind), skip);
  };
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(-U[0], 0, -U[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(V[0], 0, V[1])).setPosition(O[0], 0, O[1]);
  const addShape = (shape, depth, v0, kind, curveSegments = 14) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments });
    geo.translate(0, 0, v0); geo.applyMatrix4(M);
    gb.addGeometry(geo, sd(kind));
  };
  // pointed arch: span 2*hs, springing at ys, radius R
  const hs = 1.7, ys = g + 2.9, R = 2.75; const cxo = R - hs; const apex = ys + Math.sqrt(R * R - cxo * cxo);
  const archPath = (path, s = 1, grow = 0) => { // in shape coords x = -u
    const r = R + grow, h = hs + grow;
    path.moveTo(-h * s, g - 0.6); path.lineTo(-h * s, ys);
    path.absarc(cxo * s, ys, r, Math.PI, Math.PI - Math.acos(cxo / r) * 0 - Math.atan2(Math.sqrt(r * r - cxo * cxo), cxo) - (Math.PI / 2 - Math.atan2(Math.sqrt(r * r - cxo * cxo), cxo)) * 0, true);
  };
  void archPath;
  const archPts = (grow = 0, n = 16) => { // list of [u, y] along the arch from left springer to right springer
    const r = R + grow; const pts = [];
    const aTop = Math.atan2(Math.sqrt(Math.max(0, r * r - cxo * cxo)), -cxo); // angle (from centre at +cxo) of the apex point (u=0)
    // left arc: centre (+cxo, ys), from angle PI (u = cxo - r) to aTop
    for (let i = 0; i <= n; i++) { const a = Math.PI + (aTop - Math.PI) * i / n; pts.push([cxo + Math.cos(a) * r, ys + Math.sin(-a + 2 * Math.PI) * 0 + Math.abs(Math.sin(a)) * r]); }
    // right arc mirrored
    for (let i = n - 1; i >= 0; i--) { const p = pts[i]; pts.push([-p[0], p[1]]); }
    return pts;
  };
  const archY = (u) => { const du = Math.abs(u) + cxo; return ys + Math.sqrt(Math.max(0, R * R - du * du)); };
  const holeShape = (grow = 0) => {
    const p = new THREE.Path(); const pts = archPts(grow);
    p.moveTo(-(-hs - grow), g - 0.7);
    for (const q of pts) p.lineTo(-q[0], q[1]);
    p.lineTo(-(hs + grow), g - 0.7); p.closePath();
    return p;
  };
  // ---------------------------------------------------------------- tunnel block (passage lining + vault)
  {
    const sh = new THREE.Shape();
    sh.moveTo(2.5, g - 0.8); sh.lineTo(-2.5, g - 0.8); sh.lineTo(-2.5, g + 6.4); sh.lineTo(2.5, g + 6.4); sh.closePath();
    sh.holes.push(holeShape(0));
    const gNear = !!(o.near && o.near(W(0, g + 3, 2), 6));
    addShape(sh, v1 - 0.9, 0.9, gNear ? K.MORTAR : K.ASHLAR);
    // front slab with the arch opening, projecting a little (v -0.15 .. 0.9)
    const fr = new THREE.Shape();
    fr.moveTo(2.5, g - 0.8); fr.lineTo(-2.5, g - 0.8); fr.lineTo(-2.5, g + 6.5); fr.lineTo(2.5, g + 6.5); fr.closePath();
    fr.holes.push(holeShape(0.55));
    addShape(fr, 1.05, -0.15, gNear ? K.MORTAR : K.ASHLAR);
    if (gNear) {
      const go = { yTop: eave, yBase: g, hMin: 0.3, hMax: 0.58, wMin: 0.35, wMax: 0.85, proud: 0.02 };
      // facade around the arch (keep clear of the voussoir ring)
      const R2 = R + 0.55 + 0.3;
      const clear = (p) => { const du = (p[0] - O[0]) * U[0] + (p[2] - O[1]) * U[1]; const d2 = Math.abs(du) + cxo; return Math.abs(du) > hs + 0.85 || p[1] > ys + Math.sqrt(Math.max(0, R2 * R2 - d2 * d2)) + 0.05; };
      const front = (s2, y) => ({ p: W(s2, y, -0.15), n: [-V[0], 0, -V[1]] });
      blockFace(gb, front, -2.5, 2.5, () => g - 0.8, () => g + 6.5, rng, (p) => clear(p) && o.near(p, 3), go);
      // passage lining up to the springing
      for (const sgn of [-1, 1]) {
        const side = (s2, y) => ({ p: W(sgn * hs, y, s2), n: [-U[0] * sgn, 0, -U[1] * sgn] });
        blockFace(gb, side, 0.9, v1, () => g - 0.6, () => ys, rng, (p) => o.near(p, 3), go);
      }
    }
    // voussoirs: ring between the arch and arch+0.55, cut into radial blocks
    const pts = archPts(0, 9), ptsO = archPts(0.55, 9);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], c = ptsO[i + 1], d = ptsO[i];
      const sh2 = new THREE.Shape(); sh2.moveTo(-a[0], a[1]); sh2.lineTo(-b[0], b[1]); sh2.lineTo(-c[0], c[1]); sh2.lineTo(-d[0], d[1]); sh2.closePath();
      const geo = new THREE.ExtrudeGeometry(sh2, { depth: 1.0, bevelEnabled: false });
      // shrink each voussoir slightly so the joints read
      const cxs = (-a[0] - b[0] - c[0] - d[0]) / 4, cys = (a[1] + b[1] + c[1] + d[1]) / 4;
      geo.translate(-cxs, -cys, 0); geo.scale(0.97, 0.97, 1); geo.translate(cxs, cys, -0.22);
      geo.applyMatrix4(M); gb.addGeometry(geo, sd(K.MONO));
    }
    // jamb stones (alternating long / short) up to the springing
    for (let y = g - 0.6, k = 0; y < ys - 0.05; k++) {
      const h = Math.min(0.42 + (k % 2) * 0.08, ys - y);
      for (const s of [-1, 1]) {
        const w = k % 2 ? 0.75 : 0.5;
        const ua = s < 0 ? -hs - w : hs, ub = s < 0 ? -hs : hs + w;
        B(ua, ub, y + 0.006, y + h - 0.006, -0.22, 0.6, K.MONO);
      }
      y += h;
    }
  }
  // ---------------------------------------------------------------- main masses
  B(u0, -2.5, g - 0.8, eave, 0, v1, K.ASHLAR);                 // north part
  B(2.5, u1, g - 0.8, eave, 0, v1, K.ASHLAR);                  // south part
  B(-2.5, 2.5, g + 6.4, eave, 0.9, v1, K.ASHLAR, 'b');           // above the vault
  // avant-corps over the arch
  const ac0 = g + 6.5, ac1 = g + 10.6;
  B(-2.3, 2.3, ac0, ac1, -0.6, 0.0, K.ASHLAR, '');
  B(-2.42, 2.42, ac0 - 0.25, ac0 + 0.05, -0.72, 0.0, K.MONO);    // base moulding
  // wave relief band (carved "flots")
  for (let i = 0; i < 14; i++) {
    const ua = -2.1 + i * 0.3; const ph = Math.sin(i * 1.3) * 0.06;
    B(ua, ua + 0.32, ac0 + 0.45 + ph, ac0 + 0.95 + ph, -0.7, -0.55, K.MONO);
  }
  // shield
  {
    const sh = new THREE.Shape();
    sh.moveTo(0.55, 0.45); sh.lineTo(-0.55, 0.45); sh.lineTo(-0.55, -0.05); sh.quadraticCurveTo(-0.5, -0.5, 0, -0.75); sh.quadraticCurveTo(0.5, -0.5, 0.55, -0.05); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 });
    geo.translate(0, ac0 + 2.4, -0.75); geo.applyMatrix4(M); gb.addGeometry(geo, sd(K.MONO));
  }
  // trefoil frieze: a row of small pointed arcades under a cornice
  for (let i = 0; i < 9; i++) {
    const uc = -2.0 + i * 0.5;
    const sh = new THREE.Shape();
    sh.moveTo(-(uc - 0.25), ac1 - 1.05); sh.lineTo(-(uc - 0.22), ac1 - 0.75); sh.quadraticCurveTo(-(uc - 0.12), ac1 - 0.62, -uc, ac1 - 0.52);
    sh.quadraticCurveTo(-(uc + 0.12), ac1 - 0.62, -(uc + 0.22), ac1 - 0.75); sh.lineTo(-(uc + 0.25), ac1 - 1.05); sh.lineTo(-(uc + 0.25), ac1 - 0.45); sh.lineTo(-(uc - 0.25), ac1 - 0.45); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false, curveSegments: 4 });
    geo.translate(0, 0, -0.68); geo.applyMatrix4(M); gb.addGeometry(geo, sd(K.MONO));
  }
  B(-2.36, 2.36, ac1 - 0.45, ac1 - 0.25, -0.72, 0, K.MONO);
  // corbels + upper projecting wall (machicolations)
  const yc0 = ac1, yc1 = ac1 + 1.2;
  for (let i = 0; i < 9; i++) {
    const uc = -4.0 + i * 1.04;
    for (let k = 0; k < 3; k++) {
      const proj = 0.36 + 0.3 * k;
      const ya = yc0 + k * 0.4, yb = ya + 0.4;
      B(uc - 0.18, uc + 0.18, ya + 0.005, yb - 0.005, -proj, 0, K.MONO, 'k');
    }
    if (i < 8) B(uc + 0.2, uc + 0.84, yc1 - 0.02, yc1 - 0.01, -0.9, -0.05, K.VOID, 'tk', [K.VOID, 0, 0, 0]);
  }
  B(u0, u1, yc1, eave, -1.0, 0, K.ASHLAR, 'k');
  B(u0, u1, eave - 0.3, eave, -1.12, 0.1, K.MONO, 'k');          // cornice
  // slots for the lifting beams and the beams themselves
  const pivotY = g + 7.4;
  for (const s of [-1, 1]) {
    const us = s * 2.75;
    B(us - 0.22, us + 0.22, g + 3.6, pivotY + 0.6, -0.02, 0.05, K.VOID, 'k', [K.VOID, 0, 0, 0]);
    // beam: from inside the slot (behind the facade) through the pivot, out and up
    const inner = W(us, g + 4.4, 0.6), outer = W(us * 1.12, g + 12.4, -5.6);
    beam(gb, inner, outer, 0.19, [K.WOOD, 500 + s, eave, g]);
    // chain from the outer end down to the bridge deck end
    const deckEnd = W(s * 1.75, g + 0.25, -2.4);
    beam(gb, W(us * 1.12, g + 12.2, -5.45), deckEnd, 0.025, [K.IRON, 0, 0, 0]);
    // iron strap at the pivot
    gb.box(W(us, pivotY, -0.05), U[0], U[1], 0.28, 0.06, 0.12, [K.IRON, 0, 0, 0]);
  }
  // drawbridge deck (lowered) over the ditch
  B(-1.75, 1.75, g - 0.05, g + 0.2, -2.45, -0.02, K.WOOD, '', [K.WOOD, 77, eave, g]);
  B(-1.95, -1.6, g - 0.5, g + 0.25, -2.45, -0.02, K.WOOD, '', [K.WOOD, 78, eave, g]);
  B(1.6, 1.95, g - 0.5, g + 0.25, -2.45, -0.02, K.WOOD, '', [K.WOOD, 79, eave, g]);
  // portcullis (raised): iron grid inside the arch, spikes at the bottom
  {
    const vP = 0.45, yb = ys + 0.55;
    for (let u = -hs + 0.18; u <= hs - 0.15; u += 0.34) {
      const yt = archY(u) - 0.02; if (yt < yb + 0.2) continue;
      gb.box(W(u, (yb + yt) / 2, vP), U[0], U[1], 0.035, (yt - yb) / 2, 0.035, [K.IRON, 0, 0, 0]);
      const tip = W(u, yb - 0.32, vP); const b0 = W(u - 0.045, yb, vP), b1 = W(u + 0.045, yb, vP);
      quadN(gb, b0, b1, tip, tip, [-V[0], 0, -V[1]], [K.IRON, 0, 0, 0]);
      quadN(gb, b1, b0, tip, tip, [V[0], 0, V[1]], [K.IRON, 0, 0, 0]);
    }
    for (let y = yb + 0.25; y < apex - 0.2; y += 0.42) {
      let ua = -hs, ub = hs;
      while (archY(ua) < y + 0.05 && ua < 0) ua += 0.02; ub = -ua;
      gb.box(W(0, y, vP), U[0], U[1], (ub - ua) / 2, 0.035, 0.045, [K.IRON, 0, 0, 0]);
    }
    // groove in the jambs
    for (const s of [-1, 1]) B(s * hs - 0.06, s * hs + 0.06, g - 0.5, ys, vP - 0.08, vP + 0.08, K.VOID, 'tb', [K.VOID, 0, 0, 0]);
  }
  // plaque "Porte et Logis du Roi"
  B(2.15, 3.35, g + 4.2, g + 4.55, -0.05, 0, K.IRON, 'k');
  // ---------------------------------------------------------------- Logis du Roi: windows, roof, chimney
  const windowW = (uc, yc, w, h, face) => { // face: 'w' west (v=-0.66), 'e' east (v=v1), 's' south (u=u1)
    if (face === 'w') {
      B(uc - w / 2, uc + w / 2, yc - h / 2, yc + h / 2, -1.03, -0.9, K.VOID, 'k', [K.VOID, 1, 0, 0]);
      B(uc - w / 2 - 0.15, uc + w / 2 + 0.15, yc - h / 2 - 0.16, yc - h / 2, -1.12, -0.9, K.MONO, 'k');
      B(uc - w / 2 - 0.12, uc + w / 2 + 0.12, yc + h / 2, yc + h / 2 + 0.2, -1.06, -0.9, K.MONO, 'k');
    } else if (face === 'e') {
      B(uc - w / 2, uc + w / 2, yc - h / 2, yc + h / 2, v1 - 0.05, v1 + 0.02, K.VOID, 'f', [K.VOID, 1, 0, 0]);
      B(uc - w / 2 - 0.15, uc + w / 2 + 0.15, yc - h / 2 - 0.16, yc - h / 2, v1 - 0.05, v1 + 0.12, K.MONO, 'f');
      B(uc - w / 2 - 0.12, uc + w / 2 + 0.12, yc + h / 2, yc + h / 2 + 0.2, v1 - 0.05, v1 + 0.08, K.MONO, 'f');
    } else {
      const c = W(u1 + 0.01, yc, uc); gb.box(c, V[0], V[1], w / 2, h / 2, 0.03, [K.VOID, 1, 0, 0]);
      gb.box(W(u1 + 0.06, yc - h / 2 - 0.08, uc), V[0], V[1], w / 2 + 0.15, 0.08, 0.08, sd(K.MONO));
    }
  };
  windowW(1.6, eave - 2.2, 0.55, 0.75, 'w');
  windowW(-3.3, eave - 3.8, 0.4, 0.6, 'w');
  for (const uc of [-3.0, 0.0, 3.0]) { windowW(uc, g + 9.5, 0.9, 1.4, 'e'); windowW(uc, g + 12.6, 0.9, 1.4, 'e'); }
  windowW(3.6, g + 11.0, 0.8, 1.3, 's'); windowW(5.8, g + 11.0, 0.8, 1.3, 's');
  // roof: ridge along U at v = 3.2, gable ends at u0 / u1 (slate)
  const vr = 3.2, ow = 0.35;
  const r0 = W(u0 - ow, ridge, vr), r1 = W(u1 + ow, ridge, vr);
  const ew0 = W(u0 - ow, eave - 0.05, -1.0 - ow), ew1 = W(u1 + ow, eave - 0.05, -1.0 - ow);
  const ee0 = W(u0 - ow, eave - 0.6, v1 + ow), ee1 = W(u1 + ow, eave - 0.6, v1 + ow);
  const roofQuad = (a, b, c, d, seed) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); n = n.map((x) => x / l); if (n[1] < 0) n = n.map((x) => -x);
    const L = Math.hypot(...e1), Hs = Math.hypot(...e2);
    quadN(gb, a, b, c, d, n, [K.SLATE, seed, ridge, eave], [0, Hs], [L, Hs], [L, 0], [0, 0]);
  };
  roofQuad(ew0, ew1, r1, r0, 11);
  roofQuad(ee1, ee0, r0, r1, 12);
  // gables (stone triangles) and the wall up to the gable
  for (const [uu, sgn] of [[u0, -1], [u1, 1]]) {
    const a = W(uu, eave, -1.0), b = W(uu, eave - 0.55, v1), c = W(uu, ridge - 0.25, vr);
    quadN(gb, a, b, c, c, [U[0] * sgn, 0, U[1] * sgn], sd(K.ASHLAR, ridge));
    quadN(gb, W(uu, eave, -1.0), W(uu, eave, v1), W(uu, eave - 0.55, v1), W(uu, eave - 0.55, v1), [U[0] * sgn, 0, U[1] * sgn], sd(K.ASHLAR, ridge));
  }
  // ridge tiles + chimney
  { const c = W((u0 + u1) / 2, ridge + 0.06, vr); gb.box(c, U[0], U[1], (u1 - u0) / 2 + ow, 0.09, 0.14, [K.SLATE, 13, ridge, eave]); }
  B(2.9, 3.7, eave, ridge + 1.6, 3.8, 4.5, K.ASHLAR);
  B(2.8, 3.8, ridge + 1.45, ridge + 1.65, 3.7, 4.6, K.MONO);
  // a wooden door into the Logis from the wall walk (south side)
  { const c = W(u1 + 0.02, g + 7.9, 1.2); gb.box(c, V[0], V[1], 0.5, 1.0, 0.03, [K.WOOD, 90, eave, g]); }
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
