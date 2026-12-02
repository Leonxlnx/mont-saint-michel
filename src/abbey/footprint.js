// Built footprint of the abbey (buildings, terraces, courts, outer walls), usable WITHOUT ctx so modules built before
// the abbey (rock, vegetation, village) can keep their geometry off the abbey walls:
//   import { abbeyIsInside } from '../abbey/footprint.js';
//   if (abbeyIsInside(x, z, 2)) { /* no rock skin / trees here, or keep them below the DTM */ }
import { CH, MV } from './plan.js';

const RECTS = [[CH, -63, 35, -23.5, 21], [MV, -35, 37.5, -3, 23.5]];
// south front (Logis abbatiaux facade line) + east blocks (Belle-Chaise, Chatelet, Tour Perrine) + Tour des Corbins
const POLYS = [[[-37.5, 25.9], [-21.3, 33.4], [-6.4, 39.3], [11.4, 33.3], [21.2, 28.6], [36.2, 24.0], [47.6, 9.6], [52.4, -9.0], [51.6, -19.0], [44.5, -24.0], [45.2, -30.0], [38.0, -30.0], [3, 3]]];

function inPoly(x, z, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function inside0(x, z) {
  for (const [F, u0, u1, v0, v1] of RECTS) { const [u, v] = F.toLocal(x, z); if (u > u0 && u < u1 && v > v0 && v < v1) return true; }
  for (const P of POLYS) if (inPoly(x, z, P)) return true;
  return false;
}
// true if (x, z) is within `margin` metres of the abbey's built footprint
export function abbeyIsInside(x, z, margin = 0) {
  if (inside0(x, z)) return true;
  if (margin <= 0) return false;
  for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; if (inside0(x + Math.cos(a) * margin, z + Math.sin(a) * margin)) return true; }
  return false;
}
