// 2D polygon helpers in the (x, z) plane. Polygons are arrays of [x, z], not closed, positive area2 (see area2).
import * as THREE from 'three';

export function area2(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; }
export function centroid(P) {
  let cx = 0, cz = 0, A = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; const k = a[0] * b[1] - b[0] * a[1]; A += k; cx += (a[0] + b[0]) * k; cz += (a[1] + b[1]) * k; }
  if (Math.abs(A) < 1e-9) { let x = 0, z = 0; for (const p of P) { x += p[0]; z += p[1]; } return [x / P.length, z / P.length]; }
  return [cx / (3 * A), cz / (3 * A)];
}
// outward normal of edge a->b for a positive-area polygon
export function outward(a, b) { const dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; return [dz / L, -dx / L]; }

export function clean(pts, minLen = 0.25, minAngleDeg = 7) {
  let P = pts.map((p) => [p[0], p[1]]);
  if (P.length > 1 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-6) P.pop();
  if (area2(P) < 0) P.reverse();
  let changed = true;
  while (changed && P.length > 3) {
    changed = false;
    for (let i = 0; i < P.length && P.length > 3; i++) {
      const a = P[(i + P.length - 1) % P.length], b = P[i], c = P[(i + 1) % P.length];
      const d1 = Math.hypot(b[0] - a[0], b[1] - a[1]), d2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const cr = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / ((d1 * d2) || 1);
      const dt = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / ((d1 * d2) || 1);
      const ang = Math.abs(Math.atan2(cr, dt)) * 180 / Math.PI;
      if (d1 < minLen || ang < minAngleDeg) { P.splice(i, 1); changed = true; i--; }
    }
  }
  return P;
}

export function pointInPoly(x, z, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export function distSeg(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]; const L = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L));
  return Math.hypot(x - (a[0] + t * dx), z - (a[1] + t * dz));
}
export function distPolyEdge(x, z, P) { let d = Infinity; for (let i = 0; i < P.length; i++) d = Math.min(d, distSeg(x, z, P[i], P[(i + 1) % P.length])); return d; }
export function distPolyline(x, z, L) { let d = Infinity; for (let i = 0; i < L.length - 1; i++) d = Math.min(d, distSeg(x, z, L[i], L[i + 1])); return d; }

export function isConvex(P) {
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], c = P[(i + 2) % P.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cr < -1e-6) return false;
  }
  return true;
}

// clip convex (or any) polygon by half-plane n.p <= d  (keep side where dot(n,p) - d <= 0)
export function clipHalf(P, nx, nz, d) {
  const out = []; const n = P.length; if (!n) return out;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    const fa = nx * a[0] + nz * a[1] - d, fb = nx * b[0] + nz * b[1] - d;
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

// Hertel-Mehlhorn convex decomposition via earcut triangulation
export function convexParts(P) {
  if (isConvex(P)) return [P.slice()];
  const contour = P.map((p) => new THREE.Vector2(p[0], p[1]));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  let polys = tris.map((t) => { const q = [t[0], t[1], t[2]]; return area2(q.map((i) => P[i])) < 0 ? q.reverse() : q; });
  const convexIdx = (q) => isConvex(q.map((i) => P[i]));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
      const A = polys[i], B = polys[j];
      for (let a = 0; a < A.length; a++) {
        const a0 = A[a], a1 = A[(a + 1) % A.length];
        for (let b = 0; b < B.length; b++) {
          if (B[b] === a1 && B[(b + 1) % B.length] === a0) {
            // merge: A up to a0, then B from a0 around to a1
            const M = [];
            for (let k = 0; k < A.length; k++) M.push(A[(a + 1 + k) % A.length]); // starts a1 ... ends a0
            for (let k = 2; k < B.length; k++) M.push(B[(b + k) % B.length]);
            if (convexIdx(M)) { polys[i] = M; polys.splice(j, 1); merged = true; break outer; }
          }
        }
      }
    }
  }
  return polys.map((q) => q.map((i) => P[i]));
}

// minimum-area bounding rectangle axis of a polygon (rotating over edges)
export function principalAxis(P) {
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz); if (L < 0.3) continue;
    const ux = dx / L, uz = dz / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of P) { const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A - 1e-6) best = { A, ux, uz, u0, u1, v0, v1 };
  }
  // make u the long axis
  if (best && best.u1 - best.u0 < best.v1 - best.v0) {
    const { ux, uz, u0, u1, v0, v1 } = best;
    best = { A: best.A, ux: -uz, uz: ux, u0: v0, u1: v1, v0: -u1, v1: -u0 };
  }
  return best;
}

// intersection of lines p + t*d and q + s*e
export function lineX(p, d, q, e) {
  const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
  return [p[0] + d[0] * t, p[1] + d[1] * t];
}
// offset convex polygon edges outward by per-edge distances off[i]
export function outsetConvex(P, off) {
  const n = P.length; const L = [];
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n]; const o = outward(a, b); const k = off[i];
    L.push({ p: [a[0] + o[0] * k, a[1] + o[1] * k], d: [b[0] - a[0], b[1] - a[1]] });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const A = L[(i + n - 1) % n], B = L[i];
    const x = lineX(A.p, A.d, B.p, B.d);
    out.push(x || B.p);
  }
  return out;
}
export function polyLen(L) { let s = 0; for (let i = 0; i < L.length - 1; i++) s += Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]); return s; }
