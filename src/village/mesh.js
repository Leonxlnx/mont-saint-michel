// Village mesh builder: buckets of merged geometry (one per material), small vector helpers, primitives.
import * as THREE from 'three';

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  // p + a*s + b*t
  mad: (p, a, s, b, t) => [p[0] + a[0] * s + (b ? b[0] * t : 0), p[1] + a[1] * s + (b ? b[1] * t : 0), p[2] + a[2] * s + (b ? b[2] * t : 0)],
};

export class Bucket {
  constructor(name) { this.name = name; this.p = []; this.n = []; this.uv = []; this.c = []; this.ao = []; this.idx = []; this.vc = 0; this.tris = 0; }
  vert(p, n, u, v, c, ao = 1) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(u, v);
    this.c.push(c[0], c[1], c[2]); this.ao.push(ao);
    return this.vc++;
  }
  tri(a, b, c) { this.idx.push(a, b, c); this.tris++; }
  // planar quad p0..p3 (counter-clockwise seen from the front). uv: [[u,v] x4] or null (metres from p0 along edges)
  quad(p0, p1, p2, p3, c, uv, ao) {
    const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)));
    let U = uv;
    if (!U) { const w = v3.len(v3.sub(p1, p0)), h = v3.len(v3.sub(p3, p0)); U = [[0, 0], [w, 0], [w, h], [0, h]]; }
    const A = ao || [1, 1, 1, 1];
    const a = this.vert(p0, n, U[0][0], U[0][1], c, A[0]), b = this.vert(p1, n, U[1][0], U[1][1], c, A[1]);
    const d = this.vert(p2, n, U[2][0], U[2][1], c, A[2]), e = this.vert(p3, n, U[3][0], U[3][1], c, A[3]);
    this.tri(a, b, d); this.tri(a, d, e);
  }
  // flipped winding (for quads given in facade (u,v) order, whose natural normal points into the wall)
  quadF(p0, p1, p2, p3, c, uv, ao) { this.quad(p1, p0, p3, p2, c, uv ? [uv[1], uv[0], uv[3], uv[2]] : null, ao); }
  // quad whose normal is forced to face direction d
  quadToward(p0, p1, p2, p3, d, c, uv) { const n = v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)); if (v3.dot(n, d) >= 0) this.quad(p0, p1, p2, p3, c, uv); else this.quadF(p0, p1, p2, p3, c, uv); }
  triangle(p0, p1, p2, c, uv) {
    const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p2, p0)));
    const U = uv || [[0, 0], [1, 0], [0, 1]];
    const a = this.vert(p0, n, U[0][0], U[0][1], c), b = this.vert(p1, n, U[1][0], U[1][1], c), d = this.vert(p2, n, U[2][0], U[2][1], c);
    this.tri(a, b, d);
  }
  // convex planar polygon (array of 3D points, CCW from front), uvFn(p) -> [u,v]
  convex(pts, c, uvFn, nOverride) {
    if (pts.length < 3) return;
    let n = nOverride;
    if (!n) { let s = [0, 0, 0]; for (let i = 1; i < pts.length - 1; i++) s = v3.add(s, v3.cross(v3.sub(pts[i], pts[0]), v3.sub(pts[i + 1], pts[0]))); n = v3.norm(s); }
    const ids = pts.map((p) => { const uv = uvFn ? uvFn(p) : [p[0], p[2]]; return this.vert(p, n, uv[0], uv[1], c); });
    for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }
  // oriented box: centre o, unit axes ax, ay, az, half sizes hx, hy, hz. skip: set of faces to omit ('px','nx','py','ny','pz','nz')
  box(o, ax, ay, az, hx, hy, hz, c, skip, uvs = 1) {
    const P = (sx, sy, sz) => [o[0] + ax[0] * hx * sx + ay[0] * hy * sy + az[0] * hz * sz, o[1] + ax[1] * hx * sx + ay[1] * hy * sy + az[1] * hz * sz, o[2] + ax[2] * hx * sx + ay[2] * hy * sy + az[2] * hz * sz];
    const ox = (o[0] + o[2]) * 0.37, oy = o[1] * 0.5;
    const f = (key, a, b, cc, d, w, h) => { if (skip && skip.includes(key)) return; this.quad(a, b, cc, d, c, [[ox, oy], [ox + w * uvs, oy], [ox + w * uvs, oy + h * uvs], [ox, oy + h * uvs]]); };
    f('px', P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), 2 * hz, 2 * hy);
    f('nx', P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), 2 * hz, 2 * hy);
    f('py', P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), 2 * hx, 2 * hz);
    f('ny', P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), 2 * hx, 2 * hz);
    f('pz', P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), 2 * hx, 2 * hy);
    f('nz', P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), 2 * hx, 2 * hy);
  }
  // box between two points a->b (beam) with up hint; w = width (side), t = thickness (along up)
  beam(a, b, up, w, t, c, uvs = 1) {
    const d = v3.sub(b, a); const L = v3.len(d); if (L < 1e-4) return;
    const ax = v3.mul(d, 1 / L);
    let az = v3.cross(ax, up); if (v3.len(az) < 1e-4) az = v3.cross(ax, [1, 0, 0]); az = v3.norm(az);
    const ay = v3.cross(az, ax);
    this.box(v3.lerp(a, b, 0.5), ax, ay, az, L / 2, t / 2, w / 2, c, null, uvs);
  }
  // chamfered box (bevel b), flat-ish normals on chamfers
  bevelBox(o, ax, ay, az, hx, hy, hz, b, c, skipBottom = true) {
    const H = [hx, hy, hz], A = [ax, ay, az];
    const P = (s, k) => { // corner s (array of +-1), face axis k
      const q = [0, 0, 0];
      for (let i = 0; i < 3; i++) { const e = s[i] * (H[i] - (i === k ? 0 : b)); q[0] += A[i][0] * e; q[1] += A[i][1] * e; q[2] += A[i][2] * e; }
      return [o[0] + q[0], o[1] + q[1], o[2] + q[2]];
    };
    const N = (s, ks) => { let n = [0, 0, 0]; for (const k of ks) n = v3.add(n, v3.mul(A[k], s[k])); return v3.norm(n); };
    const uvOf = (p) => [p[0] + p[2] * 0.7, p[1] + p[2] * 0.3];
    const corners = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push([sx, sy, sz]);
    const addPoly = (pts, n) => { const ids = pts.map((p) => { const uv = uvOf(p); return this.vert(p, n, uv[0], uv[1], c); }); for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0], ids[i], ids[i + 1]); };
    // faces
    for (let k = 0; k < 3; k++) for (const sk of [-1, 1]) {
      if (skipBottom && k === 1 && sk === -1) continue;
      const i1 = (k + 1) % 3, i2 = (k + 2) % 3;
      const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, bb]) => { const s = [0, 0, 0]; s[k] = sk; s[i1] = a; s[i2] = bb; return s; });
      let pts = cs.map((s) => P(s, k));
      const n = v3.mul(A[k], sk);
      const cr = v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]));
      if (v3.dot(cr, n) < 0) pts = pts.reverse();
      addPoly(pts, n);
    }
    // edge chamfers: for each pair of axes (k,l) and signs
    for (let k = 0; k < 3; k++) for (let l = k + 1; l < 3; l++) {
      const m = 3 - k - l;
      for (const sk of [-1, 1]) for (const sl of [-1, 1]) {
        if (skipBottom && ((k === 1 && sk === -1) || (l === 1 && sl === -1))) continue;
        const s1 = [0, 0, 0], s2 = [0, 0, 0]; s1[k] = s2[k] = sk; s1[l] = s2[l] = sl; s1[m] = -1; s2[m] = 1;
        let pts = [P(s1, k), P(s2, k), P(s2, l), P(s1, l)];
        const n = N(s1, [k, l]);
        const cr = v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]));
        if (v3.dot(cr, n) < 0) pts = pts.reverse();
        addPoly(pts, n);
      }
    }
    // corner triangles
    for (const s of corners) {
      if (skipBottom && s[1] === -1) continue;
      let pts = [P(s, 0), P(s, 1), P(s, 2)];
      const n = N(s, [0, 1, 2]);
      const cr = v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]));
      if (v3.dot(cr, n) < 0) pts = pts.reverse();
      addPoly(pts, n);
    }
  }
  // cylinder from a to b, radius r (or [r0, r1]), seg segments, caps
  cylinder(a, b, r, seg, c, caps = true) {
    const d = v3.sub(b, a); const L = v3.len(d); if (L < 1e-5) return;
    const ax = v3.mul(d, 1 / L);
    let u = v3.cross(ax, [0, 1, 0]); if (v3.len(u) < 0.1) u = v3.cross(ax, [1, 0, 0]); u = v3.norm(u);
    const w = v3.cross(ax, u);
    const r0 = Array.isArray(r) ? r[0] : r, r1 = Array.isArray(r) ? r[1] : r;
    const base = this.vc;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2; const cs = Math.cos(t), sn = Math.sin(t);
      const n = [u[0] * cs + w[0] * sn, u[1] * cs + w[1] * sn, u[2] * cs + w[2] * sn];
      this.vert(v3.mad(a, n, r0), n, i / seg * 2 * Math.PI * r0, 0, c);
      this.vert(v3.mad(b, n, r1), n, i / seg * 2 * Math.PI * r0, L, c);
    }
    for (let i = 0; i < seg; i++) { const k = base + i * 2; this.tri(k, k + 2, k + 1); this.tri(k + 1, k + 2, k + 3); }
    if (caps) {
      for (const [p, rr, s] of [[a, r0, -1], [b, r1, 1]]) {
        if (rr <= 0) continue;
        const nn = v3.mul(ax, s); const cId = this.vert(p, nn, 0, 0, c); const ring = [];
        for (let i = 0; i < seg; i++) { const t = (i / seg) * Math.PI * 2; const q = v3.mad(p, u, Math.cos(t) * rr, w, Math.sin(t) * rr); ring.push(this.vert(q, nn, Math.cos(t) * rr, Math.sin(t) * rr, c)); }
        for (let i = 0; i < seg; i++) { if (s > 0) this.tri(cId, ring[i], ring[(i + 1) % seg]); else this.tri(cId, ring[(i + 1) % seg], ring[i]); }
      }
    }
  }
  // append a template BufferGeometry transformed by Matrix4 m, colour c
  addGeometry(g, m, c) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(m); const v = new THREE.Vector3();
    const base = this.vc;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m); const P = [v.x, v.y, v.z];
      v.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(nm).normalize(); const N = [v.x, v.y, v.z];
      this.vert(P, N, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, c);
    }
    if (g.index) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) this.tri(base + ix[i], base + ix[i + 1], base + ix[i + 2]); }
    else for (let i = 0; i < p.count; i += 3) this.tri(base + i, base + i + 1, base + i + 2);
  }
  geometry() {
    if (!this.vc) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aoBake', new THREE.Float32BufferAttribute(this.ao, 1));
    g.setIndex(this.vc > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export class Buckets {
  constructor() { this.map = new Map(); }
  get(name) { let b = this.map.get(name); if (!b) { b = new Bucket(name); this.map.set(name, b); } return b; }
}

// colour helpers (sRGB hex -> linear rgb array), jitter
export function lin(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
export function srgb(r, g, b) { const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace); return [c.r, c.g, c.b]; }
export function jit(c, rng, amt = 0.08, hueAmt = 0.03) {
  const k = 1 + (rng.next() - 0.5) * 2 * amt; const h = (rng.next() - 0.5) * 2 * hueAmt;
  return [Math.max(0, c[0] * k * (1 + h)), Math.max(0, c[1] * k), Math.max(0, c[2] * k * (1 - h))];
}
export function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
