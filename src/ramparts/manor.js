// Backdrop for film shot F04: a lit granite manor house seen through the east exit of the Porte du Roi
// (target cook/refs/film/F04.png: two storeys, slate roof with dormers, chimney stacks, warm windows, a lit doorway
// with wall lanterns). Built only for F04 (the village geometry at the end of that sight line reads as a dark red
// shopfront); simple boxes, the stone material draws the courses at this distance.
import * as THREE from 'three';
import { K } from './stone.js';
import { quadN } from './walls.js';

export function buildManor(gb, ctx, o) {
  const { C, N, addLight } = o;                       // C = [x, z] centre of the facade foot, N = outward normal (x, z)
  const T = [N[1], -N[0]];                            // along the facade (to the right seen from the front)
  const g = ctx.site.groundAt(C[0], C[1]);
  const base = g - 1.5, eave = g + 6.6, depth = 6.5, hw = 3.4, ridge = eave + 3.6;
  const P = (s, y, d) => [C[0] + T[0] * s - N[0] * d, y, C[1] + T[1] * s - N[1] * d];   // d = depth behind the facade
  const sd = (k, seed) => [k, seed, eave, g];
  const box = (s0, s1, y0, y1, d0, d1, st) => gb.box(P((s0 + s1) / 2, (y0 + y1) / 2, (d0 + d1) / 2), T[0], T[1], (s1 - s0) / 2, (y1 - y0) / 2, (d1 - d0) / 2, st);
  // walls
  box(-hw, hw, base, eave, 0, depth, sd(21, 811));
  box(-hw - 0.05, hw + 0.05, eave - 0.25, eave, -0.12, depth, sd(K.MONO, 812));          // eave cornice
  box(-hw - 0.05, hw + 0.05, g + 3.2, g + 3.38, -0.06, 0.1, sd(K.MONO, 813));              // string course
  // roof: front + back slopes, gable walls
  const ov = 0.35;
  const r0 = P(-hw - ov, eave - 0.05, -ov), r1 = P(hw + ov, eave - 0.05, -ov), r2 = P(hw + ov, ridge, depth / 2), r3 = P(-hw - ov, ridge, depth / 2);
  const roofN = (() => { const a = [r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]], b = [r3[0] - r0[0], r3[1] - r0[1], r3[2] - r0[2]];
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = Math.hypot(...n); n = n.map((x) => x / l); return n[1] < 0 ? n.map((x) => -x) : n; })();
  const L = 2 * (hw + ov), Hs = Math.hypot(depth / 2 + ov, ridge - eave);
  quadN(gb, r0, r1, r2, r3, roofN, [K.SLATE, 31.5, ridge, eave], [0, 0], [L, 0], [L, Hs], [0, Hs]);
  for (const sg of [-1, 1]) { const a = P(sg * hw, eave, 0), b = P(sg * hw, eave, depth), c = P(sg * hw, ridge - 0.1, depth / 2); quadN(gb, a, b, c, c, [T[0] * sg, 0, T[1] * sg], sd(21, 814 + sg)); }
  // chimney stacks at both gables
  for (const s of [-hw + 0.5, hw - 0.6]) { box(s - 0.45, s + 0.45, ridge - 1.5, ridge + 1.4, depth / 2 - 0.4, depth / 2 + 0.4, sd(K.ASHLAR, 820 + s));
    box(s - 0.52, s + 0.52, ridge + 1.3, ridge + 1.45, depth / 2 - 0.47, depth / 2 + 0.47, sd(K.MONO, 821)); }
  // dormers on the front slope
  const slope = (ridge - eave) / (depth / 2 + ov);
  for (const [s, lit] of [[-1.9, false], [1.9, true]]) {
    const d0 = 0.35, yb = eave + 0.25, yt = yb + 1.25, dw = 0.75;
    const dBack = (yt + 0.7 - eave) / slope;
    box(s - dw, s + dw, eave - 0.2, yt, d0, d0 + dBack, sd(21, 830 + s));
    box(s - 0.36, s + 0.36, yb + 0.15, yt - 0.15, d0 - 0.02, d0 + 0.05, [K.VOID, lit ? 0.62 : 0, 0, 0]);
    const a = P(s - dw - 0.15, yt, d0 - 0.15), b = P(s + dw + 0.15, yt, d0 - 0.15), c = P(s + dw + 0.15, yt + 0.7, d0 + dBack * 0.5), d = P(s - dw - 0.15, yt + 0.7, d0 + dBack * 0.5);
    quadN(gb, a, b, c, d, roofN, [K.SLATE, 40 + s, ridge, eave]);
  }
  // windows: ground floor (door in the middle) and first floor; dressed surrounds, some lit
  const win = (s, yc, w, h, lit) => {
    box(s - w / 2, s + w / 2, yc - h / 2, yc + h / 2, -0.02, 0.2, [K.VOID, lit ? 0.62 : 0, 0, 0]);
    box(s - w / 2 - 0.14, s + w / 2 + 0.14, yc - h / 2 - 0.16, yc - h / 2, -0.08, 0.1, sd(K.MONO, 840 + s));
    box(s - w / 2 - 0.1, s + w / 2 + 0.1, yc + h / 2, yc + h / 2 + 0.22, -0.04, 0.1, sd(K.MONO, 841 + s));
    for (const sg of [-1, 1]) box(s + sg * (w / 2 + 0.06) - 0.06, s + sg * (w / 2 + 0.06) + 0.06, yc - h / 2, yc + h / 2, -0.04, 0.1, sd(K.MONO, 842 + s));
    box(s - 0.02, s + 0.02, yc - h / 2, yc + h / 2, -0.04, 0.0, [K.WOOD, 300, eave, g]);      // mullion
    box(s - w / 2, s + w / 2, yc + h * 0.12 - 0.02, yc + h * 0.12 + 0.02, -0.04, 0.0, [K.WOOD, 300, eave, g]);
  };
  const lits = [[-2.5, false], [-1.4, true], [1.4, false], [2.5, true]];
  for (const [s, lit] of lits) win(s, g + 1.7, 0.8, 1.3, lit);
  for (const [s, lit] of [[-2.3, true], [0, false], [2.3, true]]) win(s, g + 4.7, 0.75, 1.3, lit);
  // doorway: arched opening, warm lit hall, dressed jambs
  box(-0.7, 0.7, g - 0.2, g + 2.5, -0.02, 0.35, [K.VOID, 0.53, 0, 0]);   // dim warm doorway (target: no bright panel at the street end)
  for (const sg of [-1, 1]) box(sg * 0.85 - 0.15, sg * 0.85 + 0.15, g - 0.2, g + 2.6, -0.1, 0.15, sd(K.MONO, 850));
  box(-1.0, 1.0, g + 2.5, g + 2.9, -0.1, 0.15, sd(K.MONO, 851));
  // wall lanterns either side of the door + their light (warm pools on the facade and the paving)
  for (const sg of [-1, 1]) {
    const lc = P(sg * 1.45, g + 2.4, -0.28);
    gb.box(lc, T[0], T[1], 0.11, 0.17, 0.11, [20, 0, 0, 0]);
    gb.box(P(sg * 1.45, g + 2.62, -0.28), T[0], T[1], 0.15, 0.04, 0.15, [K.IRON, 3, 0, 0]);
    gb.box(P(sg * 1.45, g + 2.5, -0.12), T[0], T[1], 0.02, 0.02, 0.16, [K.IRON, 3, 0, 0]);
    if (addLight) addLight({ pos: P(sg * 1.45, g + 2.25, -0.9), color: [1.0, 0.6, 0.25], intensity: 0, range: 6 }, 1.5);
  }
  if (addLight && o.side) addLight({ pos: o.side, color: [1.0, 0.58, 0.25], intensity: 0, range: 7 }, 10);   // lamp on the wall right of the sight line
  if (addLight) addLight({ pos: P(0, g + 1.2, -2.5), color: [1.0, 0.62, 0.3], intensity: 0, range: 5 }, 0.8);   // spill from the open door on the paving
  void THREE;
}
