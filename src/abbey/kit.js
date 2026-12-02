// Abbey geometry kit: merged-buffer batches + parametric architectural primitives.
// All primitives emit flat-shaded faces with automatic box-projected UVs in metres (divided by batch.uvScale),
// a per-vertex tint (colour multiplier) and a per-vertex baked AO value.
import * as THREE from 'three';

const UP = [0, 1, 0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const V = { sub, add, mul, dot, cross, norm };

// A local frame on the ground plane: origin (ox, oz), u axis = (ax, az) (unit), v axis = (-az, ax). y is world up.
export class Frame {
  constructor(ox, oz, ax, az) { const l = Math.hypot(ax, az); this.ox = ox; this.oz = oz; this.ax = ax / l; this.az = az / l; }
  static deg(ox, oz, deg) { const r = THREE.MathUtils.degToRad(deg); return new Frame(ox, oz, Math.cos(r), -Math.sin(r)); }
  p(u, y, v) { return [this.ox + this.ax * u - this.az * v, y, this.oz + this.az * u + this.ax * v]; }
  xz(u, v) { return [this.ox + this.ax * u - this.az * v, this.oz + this.az * u + this.ax * v]; }
  dir(du, dy, dv) { return [this.ax * du - this.az * dv, dy, this.az * du + this.ax * dv]; }
  sub(u0, v0, ang = 0) { // child frame at (u0,v0) rotated by ang degrees (ccw seen from above, toward -v)
    const [x, z] = this.xz(u0, v0); const r = THREE.MathUtils.degToRad(ang);
    const du = Math.cos(r), dv = -Math.sin(r);
    return new Frame(x, z, this.ax * du - this.az * dv, this.az * du + this.ax * dv);
  }
  toLocal(x, z) { const dx = x - this.ox, dz = z - this.oz; return [dx * this.ax + dz * this.az, -dx * this.az + dz * this.ax]; }
}
export const WORLD = new Frame(0, 0, 1, 0);

export class Batch {
  constructor(name, uvScale = 4) { this.name = name; this.uvScale = uvScale; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.ao = []; this.tint = [1, 1, 1]; this.aoV = 1; this.uvOff = [0, 0]; }
  get tris() { return this.pos.length / 9; }
  setTint(r, g, b) { this.tint = [r, g ?? r, b ?? r]; return this; }
  // raw triangle (points in world space), n = face normal, uv from box projection
  _uvOf(p, n) {
    let t;
    if (Math.abs(n[1]) > 0.985) t = [1, 0, 0]; else t = norm(cross(UP, n));
    const bt = cross(n, t);
    const s = 1 / this.uvScale;
    if (Math.abs(n[1]) <= 0.985) return [(dot(p, t) + this.uvOff[0]) * s, (dot(p, bt) + this.uvOff[1]) * s];
    return [(p[0] + this.uvOff[0]) * s, (p[2] + this.uvOff[1]) * s];
  }
  tri(a, b, c, ao) {
    let n = cross(sub(b, a), sub(c, a));
    const l = Math.hypot(n[0], n[1], n[2]); if (l < 1e-10) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const aoA = ao ? ao[0] : this.aoV, aoB = ao ? ao[1] : this.aoV, aoC = ao ? ao[2] : this.aoV;
    for (const [p, o] of [[a, aoA], [b, aoB], [c, aoC]]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
      const uv = this._uvOf(p, n); this.uv.push(uv[0], uv[1]);
      this.col.push(this.tint[0], this.tint[1], this.tint[2]); this.ao.push(o);
    }
  }
  // quad p0..p3 (any winding); `out` = desired outward direction (vector) or null (keep winding: ccw = front)
  quad(p0, p1, p2, p3, out, ao) {
    if (out) {
      const n = cross(sub(p1, p0), sub(p3, p0));
      if (dot(n, out) < 0) { const t = p1; p1 = p3; p3 = t; if (ao) ao = [ao[0], ao[3], ao[2], ao[1]]; }
    }
    this.tri(p0, p1, p2, ao ? [ao[0], ao[1], ao[2]] : null);
    this.tri(p0, p2, p3, ao ? [ao[0], ao[2], ao[3]] : null);
  }
  triO(a, b, c, out) { const n = cross(sub(b, a), sub(c, a)); if (out && dot(n, out) < 0) this.tri(a, c, b); else this.tri(a, b, c); }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aoBake', new THREE.Float32BufferAttribute(this.ao, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------ primitives (frame-local coordinates)
// oriented box: u0..u1, y0..y1, v0..v1 in frame F. opts.skip = set of faces to skip ('top','bottom','u0','u1','v0','v1')
export function box(B, F, u0, u1, y0, y1, v0, v1, opts = {}) {
  const P = (u, y, v) => F.p(u, y, v);
  const skip = opts.skip || '';
  const aoB = opts.aoBottom ?? B.aoV, aoT = opts.aoTop ?? B.aoV;
  const c = { x: (u0 + u1) / 2, z: (v0 + v1) / 2 };
  const side = (a, b, outDir) => B.quad(P(a[0], y0, a[1]), P(b[0], y0, b[1]), P(b[0], y1, b[1]), P(a[0], y1, a[1]), outDir, [aoB, aoB, aoT, aoT]);
  if (!skip.includes('u0')) side([u0, v0], [u0, v1], F.dir(-1, 0, 0));
  if (!skip.includes('u1')) side([u1, v0], [u1, v1], F.dir(1, 0, 0));
  if (!skip.includes('v0')) side([u0, v0], [u1, v0], F.dir(0, 0, -1));
  if (!skip.includes('v1')) side([u0, v1], [u1, v1], F.dir(0, 0, 1));
  if (!skip.includes('top')) B.quad(P(u0, y1, v0), P(u1, y1, v0), P(u1, y1, v1), P(u0, y1, v1), UP);
  if (!skip.includes('bottom') && opts.bottom) B.quad(P(u0, y0, v0), P(u1, y0, v0), P(u1, y0, v1), P(u0, y0, v1), [0, -1, 0]);
  void c;
}
// box with independent bottom heights at its 4 corners (follows terrain): y0s = [y(u0,v0), y(u1,v0), y(u1,v1), y(u0,v1)]
export function boxGround(B, F, u0, u1, y0s, y1, v0, v1, opts = {}) {
  const P = (u, y, v) => F.p(u, y, v);
  const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const outs = [F.dir(0, 0, -1), F.dir(1, 0, 0), F.dir(0, 0, 1), F.dir(-1, 0, 0)];
  const skip = opts.skip || '';
  const names = ['v0', 'u1', 'v1', 'u0'];
  for (let i = 0; i < 4; i++) {
    if (skip.includes(names[i])) continue;
    const a = pts[i], b = pts[(i + 1) % 4];
    B.quad(P(a[0], y0s[i], a[1]), P(b[0], y0s[(i + 1) % 4], b[1]), P(b[0], y1, b[1]), P(a[0], y1, a[1]), outs[i], [0.55, 0.55, 1, 1]);
  }
  if (!skip.includes('top')) B.quad(P(u0, y1, v0), P(u1, y1, v0), P(u1, y1, v1), P(u0, y1, v1), UP);
}
// vertical prism over a polygon (frame-local [u,v] list), walls + optional top cap
export function prism(B, F, poly, y0, y1, opts = {}) {
  const n = poly.length;
  let area = 0; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const cw = area < 0;
  const y0f = typeof y0 === 'function' ? y0 : () => y0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    // outward normal in local (u,v): for ccw polygon (in u,v with v "down"), outward = (dv, -du) rotated
    const du = b[0] - a[0], dv = b[1] - a[1];
    let on = cw ? [-dv, du] : [dv, -du];
    const out = F.dir(on[0], 0, on[1]);
    const ya = y0f(a[0], a[1]), yb = y0f(b[0], b[1]);
    B.quad(F.p(a[0], ya, a[1]), F.p(b[0], yb, b[1]), F.p(b[0], y1, b[1]), F.p(a[0], y1, a[1]), out, [opts.aoBottom ?? 0.6, opts.aoBottom ?? 0.6, 1, 1]);
  }
  if (opts.top !== false) {
    const tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const t of tris) B.triO(F.p(poly[t[0]][0], y1, poly[t[0]][1]), F.p(poly[t[1]][0], y1, poly[t[1]][1]), F.p(poly[t[2]][0], y1, poly[t[2]][1]), UP);
  }
}
// gabled roof over rectangle; ridge along u (axis='u') or v. Slopes into R (roof batch), gable triangles into W (wall batch).
export function gableRoof(R, W, F, u0, u1, v0, v1, yE, yR, opts = {}) {
  const o = opts.over ?? 0.35, oe = opts.overEnd ?? 0.15;
  if ((opts.axis || 'u') === 'u') {
    const vm = (v0 + v1) / 2;
    const ua = u0 - oe, ub = u1 + oe;
    const k = (yR - yE) / (vm - v0); const yo = yE - k * o;
    R.quad(F.p(ua, yo, v0 - o), F.p(ub, yo, v0 - o), F.p(ub, yR, vm), F.p(ua, yR, vm), F.dir(0, 1, -1));
    R.quad(F.p(ua, yo, v1 + o), F.p(ub, yo, v1 + o), F.p(ub, yR, vm), F.p(ua, yR, vm), F.dir(0, 1, 1));
    // underside (soffit) so the roof has thickness from below
    R.quad(F.p(ua, yo - 0.25, v0 - o), F.p(ub, yo - 0.25, v0 - o), F.p(ub, yo, v0 - o), F.p(ua, yo, v0 - o), F.dir(0, 0, -1));
    R.quad(F.p(ua, yo - 0.25, v1 + o), F.p(ub, yo - 0.25, v1 + o), F.p(ub, yo, v1 + o), F.p(ua, yo, v1 + o), F.dir(0, 0, 1));
    if (W && !opts.noGable0) W.triO(F.p(u0, yE, v0), F.p(u0, yE, v1), F.p(u0, yR, vm), F.dir(-1, 0, 0));
    if (W && !opts.noGable1) W.triO(F.p(u1, yE, v0), F.p(u1, yE, v1), F.p(u1, yR, vm), F.dir(1, 0, 0));
    if (opts.ridge) { const rr = opts.ridge; box(opts.ridge.B, F, ua, ub, yR - 0.05, yR + rr.h, vm - rr.w, vm + rr.w, { skip: '' }); }
  } else {
    const um = (u0 + u1) / 2;
    const va = v0 - oe, vb = v1 + oe;
    const k = (yR - yE) / (um - u0); const yo = yE - k * o;
    R.quad(F.p(u0 - o, yo, va), F.p(u0 - o, yo, vb), F.p(um, yR, vb), F.p(um, yR, va), F.dir(-1, 1, 0));
    R.quad(F.p(u1 + o, yo, va), F.p(u1 + o, yo, vb), F.p(um, yR, vb), F.p(um, yR, va), F.dir(1, 1, 0));
    R.quad(F.p(u0 - o, yo - 0.25, va), F.p(u0 - o, yo - 0.25, vb), F.p(u0 - o, yo, vb), F.p(u0 - o, yo, va), F.dir(-1, 0, 0));
    R.quad(F.p(u1 + o, yo - 0.25, va), F.p(u1 + o, yo - 0.25, vb), F.p(u1 + o, yo, vb), F.p(u1 + o, yo, va), F.dir(1, 0, 0));
    if (W && !opts.noGable0) W.triO(F.p(u0, yE, v0), F.p(u1, yE, v0), F.p(um, yR, v0), F.dir(0, 0, -1));
    if (W && !opts.noGable1) W.triO(F.p(u0, yE, v1), F.p(u1, yE, v1), F.p(um, yR, v1), F.dir(0, 0, 1));
    if (opts.ridge) { const rr = opts.ridge; box(opts.ridge.B, F, um - rr.w, um + rr.w, yR - 0.05, yR + rr.h, va, vb, { skip: '' }); }
  }
}
// hipped roof (ridge along the longer axis), pyramid if square
export function hipRoof(R, F, u0, u1, v0, v1, yE, yR, over = 0.35) {
  const du = u1 - u0, dv = v1 - v0; const h = yR - yE;
  const uu0 = u0 - over, uu1 = u1 + over, vv0 = v0 - over, vv1 = v1 + over;
  const k = h / (Math.min(du, dv) / 2); const yo = yE - k * over;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  let r0, r1;
  if (du >= dv) { const hl = (du - dv) / 2; r0 = F.p(um - hl, yR, vm); r1 = F.p(um + hl, yR, vm); }
  else { const hl = (dv - du) / 2; r0 = F.p(um, yR, vm - hl); r1 = F.p(um, yR, vm + hl); }
  const c00 = F.p(uu0, yo, vv0), c10 = F.p(uu1, yo, vv0), c11 = F.p(uu1, yo, vv1), c01 = F.p(uu0, yo, vv1);
  if (du >= dv) {
    R.quad(c00, c10, r1, r0, F.dir(0, 1, -1)); R.quad(c01, c11, r1, r0, F.dir(0, 1, 1));
    R.triO(c00, c01, r0, F.dir(-1, 1, 0)); R.triO(c10, c11, r1, F.dir(1, 1, 0));
  } else {
    R.quad(c00, c01, r1, r0, F.dir(-1, 1, 0)); R.quad(c10, c11, r1, r0, F.dir(1, 1, 0));
    R.triO(c00, c10, r0, F.dir(0, 1, -1)); R.triO(c01, c11, r1, F.dir(0, 1, 1));
  }
}
// lean-to roof: high edge at v=vHigh, low at v=vLow
export function leanTo(R, F, u0, u1, vHigh, vLow, yH, yL, over = 0.3) {
  const s = Math.sign(vLow - vHigh); const k = (yH - yL) / Math.abs(vLow - vHigh);
  const vl = vLow + s * over, yl = yL - k * over;
  R.quad(F.p(u0 - 0.1, yH, vHigh), F.p(u1 + 0.1, yH, vHigh), F.p(u1 + 0.1, yl, vl), F.p(u0 - 0.1, yl, vl), F.dir(0, 1, s));
  R.quad(F.p(u0 - 0.1, yl - 0.2, vl), F.p(u1 + 0.1, yl - 0.2, vl), F.p(u1 + 0.1, yl, vl), F.p(u0 - 0.1, yl, vl), F.dir(0, 0, s));
}
// regular n-gon prism / frustum around a world point (x,z), radius r0 at y0, r1 at y1; rot = angle offset
export function ngon(B, x, z, n, r0, r1, y0, y1, opts = {}) {
  const rot = opts.rot ?? 0;
  for (let i = 0; i < n; i++) {
    const a0 = rot + (i / n) * Math.PI * 2, a1 = rot + ((i + 1) / n) * Math.PI * 2;
    const p00 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], p10 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
    const p01 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1], p11 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
    const am = (a0 + a1) / 2; const out = [Math.cos(am), (r0 - r1) / Math.max(1e-3, y1 - y0), Math.sin(am)];
    if (r1 < 1e-4) B.triO(p00, p10, p01, out); else B.quad(p00, p10, p11, p01, out, opts.ao);
  }
  if (opts.top && r1 > 1e-4) for (let i = 0; i < n; i++) {
    const a0 = rot + (i / n) * Math.PI * 2, a1 = rot + ((i + 1) / n) * Math.PI * 2;
    B.triO([x, y1, z], [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1], [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1], UP);
  }
}
// pyramid / pinnacle: square shaft (half width w) y0..y1, then spire to y2; frame-oriented; optional crockets
export function pinnacle(B, F, u, v, w, y0, y1, y2, opts = {}) {
  box(B, F, u - w, u + w, y0, y1, v - w, v + w, { skip: 'bottom' });
  const g = opts.gableW ?? 0; // small gablets on the four faces at the shaft top
  const P = (du, y, dv) => F.p(u + du, y, v + dv);
  const w2 = w * 1.08;
  const t = P(0, y2, 0);
  const c = [P(-w2, y1, -w2), P(w2, y1, -w2), P(w2, y1, w2), P(-w2, y1, w2)];
  const outs = [F.dir(0, 0.5, -1), F.dir(1, 0.5, 0), F.dir(0, 0.5, 1), F.dir(-1, 0.5, 0)];
  for (let i = 0; i < 4; i++) B.triO(c[i], c[(i + 1) % 4], t, outs[i]);
  if (g > 0) {
    const gy = y1 + g;
    B.triO(P(-w, y1, -w - 0.01), P(w, y1, -w - 0.01), P(0, gy, -w - 0.01), F.dir(0, 0, -1));
    B.triO(P(-w, y1, w + 0.01), P(w, y1, w + 0.01), P(0, gy, w + 0.01), F.dir(0, 0, 1));
    B.triO(P(-w - 0.01, y1, -w), P(-w - 0.01, y1, w), P(-w - 0.01, gy, 0), F.dir(-1, 0, 0));
    B.triO(P(w + 0.01, y1, -w), P(w + 0.01, y1, w), P(w + 0.01, gy, 0), F.dir(1, 0, 0));
  }
  if (opts.crockets && opts.CB) {
    ngon(opts.CB, ...F.xz(u, v), 6, w * 0.32, 0, y2 - 0.05, y2 + w * 1.4, {}); ngon(opts.CB, ...F.xz(u, v), 6, w * 0.4, w * 0.4, y2 - w * 0.5, y2 - w * 0.2, {});
    const n = opts.crockets; const CB = opts.CB;
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1); const y = y1 + (y2 - y1) * f; const r = w2 * (1 - f);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = P(sx * (r + 0.06), y, sz * (r + 0.06)); const d = F.dir(sx, 0, sz);
        const s = (0.1 + 0.08 * (1 - f)) * Math.max(0.6, w / 0.4) * (opts.crocketScale ?? 1);
        CB.triO(add(q, [0, s * 1.4, 0]), add(q, mul(norm(cross(d, UP)), s)), add(q, mul(norm(d), s * 1.6)), d);
        CB.triO(add(q, [0, s * 1.4, 0]), add(q, mul(norm(d), s * 1.6)), add(q, mul(norm(cross(d, UP)), -s)), d);
      }
    }
  }
}
// arched opening outline (local 2D in the wall plane): returns points [s, y] for a round (k=0) or pointed (k>0) arch
export function archOutline(w, ySpring, rise, pointed = 0, seg = 8) {
  const pts = [[-w / 2, 0], [w / 2, 0], [w / 2, ySpring]];
  const r = w / 2;
  for (let i = 1; i < seg; i++) {
    const t = i / seg; const a = t * Math.PI;
    let s = Math.cos(a) * r, y = Math.sin(a) * rise;
    if (pointed) { const e = Math.sin(a); y = rise * Math.pow(e, 1 - pointed * 0.5) * (1 + pointed * 0.15 * (1 - Math.abs(Math.cos(a)))); }
    pts.push([s, ySpring + y]);
  }
  pts.push([-w / 2, ySpring]);
  return pts;
}
// window/opening on a wall face: wall plane given by frame F, face at v = vFace, outward = +v*sideSign.
// Glass (dark) panel slightly in front + a protruding stone surround (frame) + sill. s0 = centre along u.
export function windowOn(G, S, F, uC, vFace, side, w, y0, h, opts = {}) {
  const pointed = opts.pointed ?? 0; const rise = opts.round === false ? 0 : (opts.rise ?? w / 2);
  const ySpring = h - rise;
  const outl = rise > 0 ? archOutline(w, ySpring, rise, pointed, opts.seg ?? 8) : [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]];
  const dv = side * (opts.glassOff ?? 0.04);
  const out = F.dir(0, 0, side);
  const P = (s, y, off) => F.p(uC + s, y0 + y, vFace + off);
  // glass panel (fan from the centre)
  const cy = Math.min(h * 0.5, ySpring);
  const c = P(0, cy, dv);
  if (G && !opts.noGlass) for (let i = 0; i < outl.length; i++) { // ao attribute = 1 at the centre, 0 on the rim (lit windows glow from the core)
    const a = outl[i], b = outl[(i + 1) % outl.length]; const pa = P(a[0], a[1], dv), pb = P(b[0], b[1], dv);
    const n = cross(sub(pa, c), sub(pb, c)); if (dot(n, out) < 0) G.tri(c, pb, pa, [1, 0, 0]); else G.tri(c, pa, pb, [1, 0, 0]);
  }
  if (!S) return;
  const fw = opts.frame ?? Math.max(0.12, w * 0.1), fd = side * (opts.frameDepth ?? 0.12);
  // surround: ribbon around the outline
  for (let i = 0; i < outl.length; i++) {
    if (i === 0) continue; // no frame along the bottom (the sill replaces it)
    const a = outl[i], b = outl[(i + 1) % outl.length];
    const ea = expandPt(outl, i, fw), eb = expandPt(outl, (i + 1) % outl.length, fw);
    S.quad(P(a[0], a[1], fd), P(b[0], b[1], fd), P(eb[0], eb[1], fd), P(ea[0], ea[1], fd), out);
    S.quad(P(a[0], a[1], 0), P(b[0], b[1], 0), P(b[0], b[1], fd), P(a[0], a[1], fd), null);
    S.quad(P(ea[0], ea[1], 0), P(eb[0], eb[1], 0), P(eb[0], eb[1], fd), P(ea[0], ea[1], fd), null);
  }
  if (opts.sill !== false) {
    const sw = w / 2 + fw + 0.08, sd = side * (Math.abs(fd) + 0.1);
    const yS = y0 - 0.14;
    const q = (s, y, o) => F.p(uC + s, y, vFace + o);
    S.quad(q(-sw, yS + 0.14, 0), q(sw, yS + 0.14, 0), q(sw, yS + 0.14, sd), q(-sw, yS + 0.14, sd), UP);
    S.quad(q(-sw, yS, sd), q(sw, yS, sd), q(sw, yS + 0.14, sd), q(-sw, yS + 0.14, sd), out);
    S.quad(q(-sw, yS, 0), q(-sw, yS, sd), q(-sw, yS + 0.14, sd), q(-sw, yS + 0.14, 0), F.dir(-1, 0, 0));
    S.quad(q(sw, yS, 0), q(sw, yS, sd), q(sw, yS + 0.14, sd), q(sw, yS + 0.14, 0), F.dir(1, 0, 0));
  }
  if (opts.mullions && S) { // vertical mullions + transom inside the glass, slightly proud
    const m = opts.mullions; const mw = 0.07;
    for (let k = 1; k < m; k++) { const s = -w / 2 + (w * k) / m; box(S, F, uC + s - mw, uC + s + mw, y0, y0 + ySpring + rise * 0.6, vFace + Math.min(0, dv * 2), vFace + Math.max(0, dv * 2), { skip: 'bottom' }); }
  }
}
function expandPt(outl, i, d) {
  // offset polygon vertex outward (approx) by d using neighbour edge normals
  const n = outl.length; const p = outl[i], a = outl[(i - 1 + n) % n], b = outl[(i + 1) % n];
  const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]];
  const n1 = norm2([e1[1], -e1[0]]), n2 = norm2([e2[1], -e2[0]]);
  let m = norm2([n1[0] + n2[0], n1[1] + n2[1]]);
  const c = Math.max(0.5, m[0] * n1[0] + m[1] * n1[1]);
  // outline is ccw in (s,y): outward normal = (dy, -ds)
  return [p[0] + (m[0] * d) / c, p[1] + (m[1] * d) / c];
}
function norm2(a) { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; }

// balustrade along a frame-local line from (u0,v) to (u1,v): plinth, posts, rail. Posts only when `fine`.
export function balustrade(B, F, u0, u1, v, y, h = 1.0, t = 0.22, fine = true, spacing = 0.42) {
  box(B, F, u0, u1, y, y + 0.18, v - t / 2, v + t / 2, { skip: 'bottom' });
  box(B, F, u0, u1, y + h - 0.16, y + h, v - t / 2 - 0.04, v + t / 2 + 0.04, {});
  if (fine) {
    const n = Math.max(1, Math.round((u1 - u0) / spacing));
    for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n; const pw = i % 6 === 0 ? 0.13 : 0.055; box(B, F, u - pw, u + pw, y + 0.18, y + h - 0.16, v - t / 2 + 0.03, v + t / 2 - 0.03, { skip: 'bottom,top' }); }
  } else {
    box(B, F, u0, u1, y + 0.18, y + h - 0.16, v - t / 4, v + t / 4, { skip: 'bottom,top' });
  }
}
// flying buttress: from pier top P (local u,v at height yP) to wall point Q (yQ); cross-section w (wide) x d (deep)
export function flyer(B, F, uP, vP, yP, uQ, vQ, yQ, w = 0.45, d = 0.9, seg = 7) {
  const L = Math.hypot(uQ - uP, vQ - vP);
  const du = (uQ - uP) / L, dv = (vQ - vP) / L; const pu = -dv * w / 2, pv = du * w / 2;
  const top = [], bot = [];
  const E = L * 0.22;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg; const u = uP + (uQ - uP) * t, v = vP + (vQ - vP) * t;
    const yt = yP + (yQ - yP) * t;
    const depth = d + E * (1 - 4 * t * (1 - t));
    top.push([u, yt, v]); bot.push([u, yt - depth, v]);
  }
  for (let i = 0; i < seg; i++) {
    const a = top[i], b = top[i + 1], c = bot[i], e = bot[i + 1];
    const L0 = F.p(a[0] + pu, a[1], a[2] + pv), L1 = F.p(b[0] + pu, b[1], b[2] + pv), R0 = F.p(a[0] - pu, a[1], a[2] - pv), R1 = F.p(b[0] - pu, b[1], b[2] - pv);
    const l0 = F.p(c[0] + pu, c[1], c[2] + pv), l1 = F.p(e[0] + pu, e[1], e[2] + pv), r0 = F.p(c[0] - pu, c[1], c[2] - pv), r1 = F.p(e[0] - pu, e[1], e[2] - pv);
    B.quad(L0, L1, R1, R0, UP);
    B.quad(l0, l1, r1, r0, [0, -1, 0]);
    B.quad(l0, l1, L1, L0, F.dir(-dv, 0, du));
    B.quad(r0, r1, R1, R0, F.dir(dv, 0, -du));
  }
}
