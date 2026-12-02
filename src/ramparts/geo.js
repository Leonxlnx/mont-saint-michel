// Geometry accumulator for the ramparts: non-indexed triangles with position, normal, uv (metres) and aStone.
import * as THREE from 'three';

export function wuv(p, n) {
  if (Math.abs(n[1]) > 0.7) return [p[0], p[2]];
  let tx = -n[2], tz = n[0]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
  return [p[0] * tx + p[2] * tz, p[1]];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const V = { sub, cross, norm };

export class GB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.s = []; this.count = 0; }
  // one triangle; normals per vertex (or one face normal), uv per vertex (or world mapping), stone vec4
  tri(a, b, c, s, na, nb, nc, ua, ub, uc, deep = 0) {
    if (!na) { na = nb = nc = norm(cross(sub(b, a), sub(c, a))); }
    if (!ua) { const fn = norm(cross(sub(b, a), sub(c, a))); ua = wuv(a, fn); ub = wuv(b, fn); uc = wuv(c, fn); }
    // mortar bed behind geometric stones: recessed 8 mm and cut into small triangles (large coplanar triangles poke
    // through the stone faces with the logarithmic depth buffer)
    if ((Array.isArray(s[0]) ? s[0][0] : s[0]) === 11) {
      if (deep === 0) { const fn = norm(cross(sub(b, a), sub(c, a))); const r = 0.008; a = a.map((v, i) => v - fn[i] * r); b = b.map((v, i) => v - fn[i] * r); c = c.map((v, i) => v - fn[i] * r); }
      const L = Math.max(Math.hypot(...sub(a, b)), Math.hypot(...sub(b, c)), Math.hypot(...sub(c, a)));
      if (L > 0.7 && deep < 8) {
        const m = (p, q) => p.map((v, i) => (v + q[i]) / 2);
        const mab = m(a, b), mbc = m(b, c), mca = m(c, a), nab = m(na, nb), nbc = m(nb, nc), nca = m(nc, na), uab = m(ua, ub), ubc = m(ub, uc), uca = m(uc, ua);
        const S3 = Array.isArray(s[0]) ? s : [s, s, s]; const sab = m(S3[0], S3[1]), sbc = m(S3[1], S3[2]), sca = m(S3[2], S3[0]);
        this.tri(a, mab, mca, [S3[0], sab, sca], na, nab, nca, ua, uab, uca, deep + 1); this.tri(mab, b, mbc, [sab, S3[1], sbc], nab, nb, nbc, uab, ub, ubc, deep + 1);
        this.tri(mca, mbc, c, [sca, sbc, S3[2]], nca, nbc, nc, uca, ubc, uc, deep + 1); this.tri(mab, mbc, mca, [sab, sbc, sca], nab, nbc, nca, uab, ubc, uca, deep + 1);
        return;
      }
    }
    this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc); this.uv.push(...ua, ...ub, ...uc);
    const S = Array.isArray(s[0]) ? s : [s, s, s];
    this.s.push(...S[0], ...S[1], ...S[2]); this.count++;
  }
  // quad a,b,c,d counter-clockwise seen from the front side
  quad(a, b, c, d, s, ns, uvs) {
    if (ns && uvs) { this.tri(a, b, c, s, ns[0], ns[1], ns[2], uvs[0], uvs[1], uvs[2]); this.tri(a, c, d, s, ns[0], ns[2], ns[3], uvs[0], uvs[2], uvs[3]); return; }
    if (ns) { this.tri(a, b, c, s, ns[0], ns[1], ns[2]); this.tri(a, c, d, s, ns[0], ns[2], ns[3]); return; }
    // flat quad: one normal, consistent world uv
    const fn = norm(cross(sub(c, a), sub(d, b)));
    const u = [a, b, c, d].map((p) => wuv(p, fn));
    this.tri(a, b, c, s, fn, fn, fn, u[0], u[1], u[2]); this.tri(a, c, d, s, fn, fn, fn, u[0], u[2], u[3]);
  }
  // oriented box: centre c, along-axis (ax, az) unit horizontal, half sizes hx (along), hy (up), hz (across)
  // skip: string with faces to omit among 'b' bottom, 't' top, 'f' front (+across), 'k' back, 'l' left (-along), 'r' right
  box(c, ax, az, hx, hy, hz, s, skip = '', topY = null, botY = null) {
    const nx = -az, nz = ax; // across axis
    const P = (i, j, k) => [c[0] + ax * hx * i + nx * hz * k, (j > 0 ? (topY ? topY(i, k) : c[1] + hy) : (botY ? botY(i, k) : c[1] - hy)), c[2] + az * hx * i + nz * hz * k];
    const v = {};
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) v[`${i}${j}${k}`] = P(i, j, k);
    const g = (i, j, k) => v[`${i}${j}${k}`];
    const q = (a, b, c, d) => this.quad(d, c, b, a, s);
    if (!skip.includes('f')) q(g(-1, -1, 1), g(-1, 1, 1), g(1, 1, 1), g(1, -1, 1));
    if (!skip.includes('k')) q(g(1, -1, -1), g(1, 1, -1), g(-1, 1, -1), g(-1, -1, -1));
    if (!skip.includes('r')) q(g(1, -1, 1), g(1, 1, 1), g(1, 1, -1), g(1, -1, -1));
    if (!skip.includes('l')) q(g(-1, -1, -1), g(-1, 1, -1), g(-1, 1, 1), g(-1, -1, 1));
    if (!skip.includes('t')) q(g(-1, 1, 1), g(-1, 1, -1), g(1, 1, -1), g(1, 1, 1));
    if (!skip.includes('b')) q(g(-1, -1, -1), g(-1, -1, 1), g(1, -1, 1), g(1, -1, -1));
  }
  // add a THREE.BufferGeometry already in world space; uv by world mapping per face, stone constant
  addGeometry(geo, s, keepNormals = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i += 3) {
      const a = [P.getX(i), P.getY(i), P.getZ(i)], b = [P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1)], c = [P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2)];
      if (keepNormals && N) {
        const na = [N.getX(i), N.getY(i), N.getZ(i)], nb = [N.getX(i + 1), N.getY(i + 1), N.getZ(i + 1)], nc = [N.getX(i + 2), N.getY(i + 2), N.getZ(i + 2)];
        const fn = norm(cross(sub(b, a), sub(c, a)));
        this.tri(a, b, c, s, na, nb, nc, wuv(a, fn), wuv(b, fn), wuv(c, fn));
      } else this.tri(a, b, c, s);
    }
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aStone', new THREE.Float32BufferAttribute(this.s, 4));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------- 2D helpers
export function polyLen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
export function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function distToPoly(x, z, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}
export function polyArea(poly) { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function centroid(poly) { let x = 0, z = 0; for (const p of poly) { x += p[0]; z += p[1]; } return [x / poly.length, z / poly.length]; }
// resample a polyline at roughly `step` metres, keeping corners
export function resample(pts, step) {
  const out = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  // drop near-duplicates
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.05);
}
// ensure counter-clockwise in (x, z) with z south -> use signed area
export function ccw(poly) { return polyArea(poly) > 0 ? poly : poly.slice().reverse(); }
