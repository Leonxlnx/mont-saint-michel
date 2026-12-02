// Towers: round / polygonal bodies with batter, machicolation corbel rings, crenellated or plain parapets,
// paved platforms, conical slate roofs, turrets (Tour Gabriel), echauguettes.
import * as THREE from 'three';
import { resample, polyArea, centroid, pointInPoly } from './geo.js';
import { buildCityWall, quadN, smooth } from './walls.js';
import { K } from './stone.js';

export function circle(cx, cz, r, n = 48, a0 = 0, a1 = Math.PI * 2) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
export function cleanRing(pts) {
  let r = pts.slice();
  if (r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 0.05) r.pop();
  r = r.filter((p, i) => Math.hypot(p[0] - r[(i + 1) % r.length][0], p[1] - r[(i + 1) % r.length][1]) > 0.12);
  return polyArea(r) > 0 ? r : r.reverse();
}
// outward normals of a CCW ring (signed area > 0 in x,z)
function ringNormals(ring) {
  const n = ring.length; const N = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
    const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2];
    let nx = n1[0] + n2[0], nz = n1[1] + n2[1]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    N.push([nx, nz]);
  }
  return N;
}
export function offsetRing(ring, d) {
  const N = ringNormals(ring);
  return ring.map((p, i) => {
    const n = ring.length; const a = ring[(i - 1 + n) % n], c = ring[(i + 1) % n];
    const e1 = [p[0] - a[0], p[1] - a[1]]; const l1 = Math.hypot(...e1) || 1;
    const n1 = [e1[1] / l1, -e1[0] / l1]; const cosH = Math.max(0.35, n1[0] * N[i][0] + n1[1] * N[i][1]);
    void c; return [p[0] + N[i][0] * d / cosH, p[1] + N[i][1] * d / cosH];
  });
}

// ring statistics from the LiDAR
export function ringHeights(site, ring, q = 0.85) {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const inner = offsetRing(ring, -0.6); const vals = [];
  for (let x = x0; x <= x1; x += 0.5) for (let z = z0; z <= z1; z += 0.5) if (pointInPoly(x, z, inner)) vals.push(site.surfaceAt(x, z));
  vals.sort((a, b) => a - b);
  const pick = (t) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(t * (vals.length - 1)))] : NaN;
  const outer = offsetRing(ring, 2.0); const og = [];
  for (const p of resample([...outer, outer[0]], 1.0)) og.push(Math.min(site.groundAt(p[0], p[1]), site.surfaceAt(p[0], p[1])));
  og.sort((a, b) => a - b);
  return { top: pick(q), p50: pick(0.5), max: pick(1), foot: og[Math.floor(og.length * 0.1)] ?? 0, footMed: og[Math.floor(og.length * 0.5)] ?? 0 };
}

// Build a tower as a closed "wall" with the rampart profile, plus platform cap and optional roof.
// def: { ring, yFoot, yTop, mach, noMerlons, openNear:[polylines] (no parapet where the ring meets a wall), roof:{type:'cone', h, overhang}, seed }
export function buildTower(gb, ctx, def, rng) {
  const ring = def.ring; const n = ring.length;
  const closed = [...ring, ring[0]];
  const st = resample(closed, def.step || 0.7);
  const m = st.length;
  // normals: outward, smooth for round towers, split at sharp corners handled by the resampling (corner points shared)
  const T = [], N = [], S = [0];
  for (let i = 0; i < m; i++) {
    const a = st[i === 0 ? m - 2 : i - 1], b = st[i === m - 1 ? 1 : i + 1];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    T.push([tx, tz]); N.push([tz, -tx]);
    if (i > 0) S.push(S[i - 1] + Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]));
  }
  const keep = st.map(() => true);
  const top = st.map(() => def.yTop), foot = st.map(() => def.yFoot);
  const inner = st.map(() => def.yTop - 1.9);
  const W = { st, T, N, S, fo: st.map(() => 0), top, foot, inner, len: S[m - 1], keep };
  // stations where the ring runs along a wall line: no parapet there (the wall walk enters the platform)
  if (def.cityLines && !def.allClosed) {
    W.open = st.map((p) => def.cityLines.every((pl) => distPolyline(p[0], p[1], pl) > 1.3));
  }
  const res = buildCityWall(gb, W, { mach: def.mach, seed: def.seed, rng, detail: (x, y, z) => ctx.detail(x, y, z), thick: def.thick ?? 1.6,
    minH: 1, maxH: 60, noMerlons: def.noMerlons, merlonW: def.merlonW, crenelW: def.crenelW, noCaps: true, kindBody: def.kind ?? K.ASHLAR, loopholes: def.loopholes, corbelSpacing: def.corbelSpacing, near: def.near, blockOpts: def.blockOpts });
  // rounded string course (torus) below the parapet (Tour du Roi, w053)
  if (def.torus) {
    const yt = def.torus.y, r = def.torus.r ?? 0.17; const ringO = offsetRing(ring, 0.02);
    const Nr = ringO.map((p, i) => { const q = ringO[(i + 1) % ringO.length], a = ringO[(i - 1 + ringO.length) % ringO.length]; let nx = q[1] - a[1], nz = -(q[0] - a[0]); const l = Math.hypot(nx, nz) || 1; return [nx / l, nz / l]; });
    let u = 0; const segs = 6;
    for (let i = 0; i < ringO.length; i++) {
      const j = (i + 1) % ringO.length; const L = Math.hypot(ringO[j][0] - ringO[i][0], ringO[j][1] - ringO[i][1]);
      for (let k = 0; k < segs; k++) {
        const a0 = -Math.PI / 2 + Math.PI * k / segs, a1 = -Math.PI / 2 + Math.PI * (k + 1) / segs;
        const P = (idx, a) => [ringO[idx][0] + Nr[idx][0] * Math.cos(a) * r, yt + Math.sin(a) * r, ringO[idx][1] + Nr[idx][1] * Math.cos(a) * r];
        const Nn = (idx, a) => [Nr[idx][0] * Math.cos(a), Math.sin(a), Nr[idx][1] * Math.cos(a)];
        quadN(gb, P(i, a0), P(j, a0), P(j, a1), P(i, a1), [Nn(i, a0), Nn(j, a0), Nn(j, a1), Nn(i, a1)], [K.MONO, def.seed + i * 0.37, def.yTop, def.yFoot], [u, yt + a0 * r], [u + L, yt + a0 * r], [u + L, yt + a1 * r], [u, yt + a1 * r]);
      }
      u += L;
    }
  }
  // windows with iron grilles and dressed frames, facing given directions
  const cR = centroid(ring);
  const rayHit = (dx, dz) => { let best = null; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ez = b[1] - a[1]; const den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - cR[0]) * ez - (a[1] - cR[1]) * ex) / den, s2 = ((a[0] - cR[0]) * dz - (a[1] - cR[1]) * dx) / den;
    if (t > 0 && s2 >= 0 && s2 <= 1 && (!best || t < best)) best = t; } return best; };
  for (const w of def.windows || []) {
    const l = Math.hypot(w.dir[0], w.dir[1]); const dx = w.dir[0] / l, dz = w.dir[1] / l; const t = rayHit(dx, dz); if (!t) continue;
    const p = [cR[0] + dx * t, cR[1] + dz * t]; const ax = -dz, az = dx; // along the wall
    const at = (off, y) => [p[0] + dx * off, y, p[1] + dz * off];
    const S = [K.MONO, def.seed + w.y, def.yTop, def.yFoot];
    gb.box(at(-0.2, w.y), ax, az, w.w / 2, w.h / 2, 0.25, [K.VOID, 1, 0, 0], 'f');
    gb.box(at(0.02, w.y + w.h / 2 + 0.13), ax, az, w.w / 2 + 0.16, 0.13, 0.1, S);
    gb.box(at(0.03, w.y - w.h / 2 - 0.09), ax, az, w.w / 2 + 0.14, 0.09, 0.12, S);
    for (const sg of [-1, 1]) gb.box([p[0] + ax * sg * (w.w / 2 + 0.08) + dx * 0.01, w.y, p[1] + az * sg * (w.w / 2 + 0.08) + dz * 0.01], ax, az, 0.08, w.h / 2, 0.1, S);
    const I = [K.IRON, 0, 0, 0];
    for (let k = 1; k < 4; k++) gb.box([p[0] + ax * (-w.w / 2 + k * w.w / 4) - dx * 0.06, w.y, p[1] + az * (-w.w / 2 + k * w.w / 4) - dz * 0.06], ax, az, 0.014, w.h / 2, 0.014, I);
    for (let k = 1; k < 5; k++) gb.box([p[0] - dx * 0.06, w.y - w.h / 2 + k * w.h / 5, p[1] - dz * 0.06], ax, az, w.w / 2, 0.014, 0.014, I);
  }
  if (def.spout) { // projecting stone gargoyle / spout at the torus
    const l = Math.hypot(...def.spout.dir); const dx = def.spout.dir[0] / l, dz = def.spout.dir[1] / l; const t = rayHit(dx, dz);
    if (t) { const p = [cR[0] + dx * t, cR[1] + dz * t]; gb.box([p[0] + dx * 0.55, def.spout.y, p[1] + dz * 0.55], dx, dz, 0.7, 0.13, 0.13, [K.MONO, def.seed + 9, def.yTop, def.yFoot]); }
  }
  // platform: polygon cap at walk level
  const yWalk = def.yTop - 1.85;
  const thick = def.thick ?? 1.6;
  if (def.noMerlons) addCap(gb, offsetRing(ring, (def.mach ? 0.5 : 0) - 0.5), yWalk + 0.95 + 0.06, [K.FLAG, def.seed, def.yTop, def.yFoot]);
  else addCap(gb, offsetRing(ring, -thick + 0.05), yWalk - 0.002, [K.FLAG, def.seed, def.yTop, def.yFoot]);
  // roof
  if (def.roof) {
    const yE = def.noMerlons ? yWalk + 0.95 + 0.06 : def.yTop;
    const c = centroid(ring);
    const r0 = def.roof.ring || offsetRing(ring, (def.mach ? 0.5 : 0) + (def.roof.overhang ?? 0.25));
    cone(gb, r0, c, yE - 0.05, def.roof.h, def.seed, def.roof.ridge);
  }
  return res;
}

function distPolyline(x, z, pl) {
  let best = Infinity;
  for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[i], b = pl[i + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}
export { distPolyline };

// flat polygon cap (triangulated with THREE.ShapeUtils), facing up
export function addCap(gb, ring, y, s, down = false) {
  const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const up = down ? [0, -1, 0] : [0, 1, 0];
  for (const t of tris) {
    const a = [ring[t[0]][0], y, ring[t[0]][1]], b = [ring[t[1]][0], y, ring[t[1]][1]], c = [ring[t[2]][0], y, ring[t[2]][1]];
    quadTri(gb, a, b, c, up, s);
  }
}
function quadTri(gb, a, b, c, N, s) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cy = e1[2] * e2[0] - e1[0] * e2[2];
  const uv = (p) => [p[0], p[2]];
  if (cy * N[1] >= 0) gb.tri(a, b, c, s, N, N, N, uv(a), uv(b), uv(c)); else gb.tri(a, c, b, s, N, N, N, uv(a), uv(c), uv(b));
}

// conical (or pyramidal) slate roof over a ring: apex above centre; ridge > 0 adds a lead finial
export function cone(gb, ring, c, y0, h, seed, finial = true) {
  const n = ring.length; const apex = [c[0], y0 + h, c[1]];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const A = [a[0], y0, a[1]], B = [b[0], y0, b[1]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const na = coneN(a, c, h), nb = coneN(b, c, h);
    const slA = Math.hypot(Math.hypot(a[0] - c[0], a[1] - c[1]), h), slB = Math.hypot(Math.hypot(b[0] - c[0], b[1] - c[1]), h);
    const S5 = [K.SLATE, seed, y0 + h, y0];
    // uv: u = arc at the eave scaled toward the apex, v = slant distance from the apex (rows parallel to the eave)
    const ua = [s, slA], ub = [s + L, slB], uapex = [s + L / 2, 0];
    const nap = [(na[0] + nb[0]) / 2, (na[1] + nb[1]) / 2, (na[2] + nb[2]) / 2];
    // split each gore into 3 rows to keep the slate pattern scale near the apex reasonable
    const rows = 4; let prevA = A, prevB = B, pua = ua, pub = ub;
    for (let r = 1; r <= rows; r++) {
      const t = r / rows;
      const Ar = [A[0] + (apex[0] - A[0]) * t, A[1] + (apex[1] - A[1]) * t, A[2] + (apex[2] - A[2]) * t];
      const Br = [B[0] + (apex[0] - B[0]) * t, B[1] + (apex[1] - B[1]) * t, B[2] + (apex[2] - B[2]) * t];
      const wr = (1 - t);
      const uAr = [s + L / 2 - L / 2 * wr, slA * (1 - t)], uBr = [s + L / 2 + L / 2 * wr, slB * (1 - t)];
      if (r === rows) { quadN(gb, prevA, prevB, apex, apex, [na, nb, nap, nap], S5, pua, pub, uapex, uapex); }
      else quadN(gb, prevA, prevB, Br, Ar, [na, nb, nb, na], S5, pua, pub, uBr, uAr);
      prevA = Ar; prevB = Br; pua = uAr; pub = uBr;
    }
    // eave underside
    s += L;
  }
  if (finial) {
    gb.box([apex[0], apex[1] + 0.35, apex[2]], 1, 0, 0.05, 0.6, 0.05, [K.IRON, seed, 0, 0], 'b');
    gb.box([apex[0], apex[1] - 0.05, apex[2]], 1, 0, 0.16, 0.18, 0.16, [K.IRON, seed, 0, 0], 'b');
  }
}
function coneN(p, c, h) {
  const dx = p[0] - c[0], dz = p[1] - c[1]; const r = Math.hypot(dx, dz) || 1;
  const nx = dx / r * h, ny = r, nz = dz / r * h; const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// simple cylinder body (turrets): from y0 to y1, radius r, kind
export function cylinder(gb, cx, cz, r, y0, y1, seg, s, capTop = false) {
  let u = 0;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0 = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
    quadN(gb, [p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], [n0, n1, n1, n0], s, [u, y0], [u + L, y0], [u + L, y1], [u, y1]);
    u += L;
  }
  if (capTop) addCap(gb, circle(cx, cz, r, seg).reverse().reverse(), y1, s);
}
