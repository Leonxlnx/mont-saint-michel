// Gateways through the outer walls: Porte de l'Avancee (outer entrance next to the Corps de Garde des Bourgeois) and
// Porte du Boulevard (vaulted passage of the barbican). Round-arched passages with dressed voussoirs and jambs,
// open oak gate leaves with iron straps, crenellated parapet with merlon caps, worn threshold stones.
import * as THREE from 'three';
import { K } from './stone.js';
import { quadN } from './walls.js';
import { blockFace } from './blocks.js';

// def: { c:[x,z], dir:[dx,dz] passage direction (outside -> inside), depth, width, gOut, gIn, top, hs (half span), ys0 (springing above gOut), merlons }
export function wallGate(gb, ctx, def, rng, near) {
  const l = Math.hypot(def.dir[0], def.dir[1]); const P = [def.dir[0] / l, def.dir[1] / l];
  const A = [P[1], -P[0]];                       // along the wall; X = Y x P = (pz, 0, -px) = A
  const W = (u, y, v) => [def.c[0] + A[0] * u + P[0] * v, y, def.c[1] + A[1] * u + P[1] * v];
  const d2 = def.depth / 2, hw = def.width / 2, top = def.top, gO = def.gOut, gI = def.gIn;
  const gMin = Math.min(gO, gI) - 0.8;
  let n = 0; const sd = (k) => [k, 700 + (n++) * 3.7 + rng.next(), top, gO];
  const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(A[0], 0, A[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(P[0], 0, P[1])).setPosition(def.c[0], 0, def.c[1]);
  const hs = def.hs, ys = gO + def.ys0, R = hs;   // round arch
  const archPts = (grow, m = 16) => { const pts = []; for (let i = 0; i <= m; i++) { const a = Math.PI - Math.PI * i / m; pts.push([Math.cos(a) * (R + grow), ys + Math.sin(a) * (R + grow)]); } return pts; };
  const archTop = ys + R;
  const isNear = near && near(W(0, gO + 2, 0), 10);
  // body with the passage (extruded through the wall)
  const sh = new THREE.Shape(); sh.moveTo(-hw, gMin); sh.lineTo(hw, gMin); sh.lineTo(hw, archTop + 1.4); sh.lineTo(-hw, archTop + 1.4); sh.closePath();
  const hp = new THREE.Path(); hp.moveTo(-hs, gMin + 0.1); for (const q of archPts(0)) hp.lineTo(q[0], q[1]); hp.lineTo(hs, gMin + 0.1); hp.closePath(); sh.holes.push(hp);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: def.depth, bevelEnabled: false, curveSegments: 16 }); geo.translate(0, 0, -d2); geo.applyMatrix4(M);
  gb.addGeometry(geo, sd(isNear ? K.MORTAR : K.ASHLAR));
  gb.box(W(0, (archTop + 1.4 + top) / 2, 0), A[0], A[1], hw, (top - archTop - 1.4) / 2, d2, sd(K.ASHLAR), 'b');
  // voussoirs + jambs on both faces
  for (const side of [-1, 1]) {
    const vF = side * d2;
    const pin = archPts(0, 11), pout = archPts(0.55, 11);
    for (let i = 0; i < pin.length - 1; i++) {
      const a = pin[i], b = pin[i + 1], c = pout[i + 1], dd = pout[i];
      const s2 = new THREE.Shape(); s2.moveTo(a[0], a[1]); s2.lineTo(b[0], b[1]); s2.lineTo(c[0], c[1]); s2.lineTo(dd[0], dd[1]); s2.closePath();
      const gv = new THREE.ExtrudeGeometry(s2, { depth: 0.7, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.018, bevelSegments: 1 });
      const cx = (a[0] + b[0] + c[0] + dd[0]) / 4, cy = (a[1] + b[1] + c[1] + dd[1]) / 4;
      gv.translate(-cx, -cy, 0); gv.scale(0.955, 0.955, 1); gv.translate(cx, cy, side > 0 ? vF - 0.62 : vF - 0.08); gv.applyMatrix4(M); gb.addGeometry(gv, sd(K.MONO));
    }
    const gF = side < 0 ? gO : gI;
    for (let y = gF - 0.4, k = 0; y < ys - 0.05; k++) {
      const h = Math.min(0.42 + (k % 2) * 0.08, ys - y);
      for (const s of [-1, 1]) {
        const w = k % 2 ? 0.7 : 0.46; const uc = s * (hs + w / 2);
        gb.box(W(uc, y + h / 2, vF - side * 0.3), A[0], A[1], w / 2 - 0.006, h / 2 - 0.006, 0.36, sd(K.MONO));
      }
      y += h;
    }
    // worn threshold slab
    gb.box(W(0, gF + 0.02, vF - side * 0.35), A[0], A[1], hs + 0.1, 0.1, 0.45, [K.FLAG, 900 + side, top, gF], 'b', (i, k) => gF + 0.12 - 0.035 * (1 - Math.abs(i) * 0.6) * (k * side > 0 ? 1 : 0.6));
    if (isNear) {
      const nrm = [P[0] * side, 0, P[1] * side];
      const clear = (p) => { const du = (p[0] - def.c[0]) * A[0] + (p[2] - def.c[1]) * A[1]; return Math.abs(du) > hs + 0.75 || p[1] > ys + Math.sqrt(Math.max(0, (R + 0.75) ** 2 - du * du)) + 0.05; };
      blockFace(gb, (s, y) => ({ p: W(s * side, y, vF), n: nrm }), -hw, hw, () => gF - 0.5, () => archTop + 1.4, rng, (p) => clear(p) && near(p, 3), { yTop: top, yBase: gF, hMin: 0.26, hMax: 0.5, wMin: 0.3, wMax: 0.8, proud: 0.02 });
    }
  }
  if (isNear) for (const s of [-1, 1]) blockFace(gb, (t, y) => ({ p: W(s * hs, y, t), n: [-A[0] * s, 0, -A[1] * s] }), -d2 + 0.7, d2 - 0.7, () => Math.min(gO, gI) - 0.3, () => ys, rng, (p) => near(p, 3), { yTop: top, yBase: gO, hMin: 0.26, hMax: 0.5, wMin: 0.3, wMax: 0.8, proud: 0.02 });
  // paved floor through the passage (hides the interpolated ground under the vault)
  quadN(gb, W(-hs, gO + 0.05, -d2), W(hs, gO + 0.05, -d2), W(hs, gI + 0.05, d2), W(-hs, gI + 0.05, d2), [0, 1, 0], [K.FLAG, 970, top, gO]);
  // open oak gate leaves folded against the passage walls, iron straps, pintles
  for (const s of [-1, 1]) {
    const v0 = -d2 + 0.75, leafW = hs - 0.05, hgt = ys - gO + 0.4;
    const c = W(s * (hs - 0.09), gO + hgt / 2, v0 + leafW / 2);
    gb.box(c, P[0], P[1], leafW / 2, hgt / 2, 0.06, [K.WOOD, 950 + s, top, gO]);
    for (const yy of [gO + 0.4, gO + hgt / 2, gO + hgt - 0.4]) gb.box(W(s * (hs - 0.16), yy, v0 + leafW / 2), P[0], P[1], leafW / 2 - 0.05, 0.04, 0.012, [K.IRON, 0, 0, 0]);
  }
  // parapet: merlons with weathered caps on the outer edge
  if (def.merlons) {
    const mW = 1.25, cW = 0.65, nM = Math.floor((def.width + cW) / (mW + cW));
    const start = -((nM * (mW + cW) - cW) / 2);
    for (let i = 0; i < nM; i++) {
      const uc = start + i * (mW + cW) + mW / 2;
      gb.box(W(uc, top + 0.8, -d2 + 0.28), A[0], A[1], mW / 2, 0.8, 0.28, sd(K.ASHLAR), 'b');
      gb.box(W(uc, top + 1.65, -d2 + 0.28), A[0], A[1], mW / 2 + 0.04, 0.06, 0.32, sd(K.MONO), 'b', (a, k) => top + 1.71 - (k > 0 ? 0.05 : 0));
    }
    gb.box(W(0, top + 0.05, 0), A[0], A[1], hw, 0.05, d2, [K.FLAG, 960, top, gO], 'b');
  }
  return { ring: [W(-hw, 0, -d2), W(hw, 0, -d2), W(hw, 0, d2), W(-hw, 0, d2)].map((p) => [p[0], p[2]]) };
}
void quadN;
