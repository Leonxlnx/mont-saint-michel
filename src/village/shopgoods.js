// Shop goods: realistic shop interiors for the near shops (F05 Grande Rue). Lathe-profiled glass bottles (wine,
// burgundy, apothecary, cider, flasks, vials) with labels and caps, lidded jars, glazed jugs and pitchers, blue-and-white
// bowls and plate stacks, tins, books, boxes, lavender bunches; wooden shelving with grain, counters, pendant lamps and
// ceiling spots. Everything is instanced (one InstancedMesh per prototype and LOD). Interior light = a few real
// addLight spots (glints on glass, pools on counters) + a per-instance fill emission computed from the shop's lamps
// (falloff with distance, occlusion under shelf boards), so the shop reads as lit by its own lamps, not flat.
// Hooks: Facade.shop() calls goods.shop(...) for near shops; village build calls goods.finish(group).
import * as THREE from 'three';
import { addLight, ATMO } from '../core/atmosphere.js';
import { NOISE_GLSL } from '../core/glsl.js';
import { VIL } from './materials.js';
import { srgb, mixc } from './mesh.js';

// parts: 0 glass, 1 label/print, 2 cap/metal, 3 glaze, 4 blue-and-white, 5 wood, 6 paper/page block, 7 lamp glow, 8 dried plant
const P_GLASS = 0, P_LABEL = 1, P_CAP = 2, P_GLAZE = 3, P_DELFT = 4, P_WOOD = 5, P_PAPER = 6, P_GLOW = 7, P_PLANT = 8;

// ------------------------------------------------------------------ geometry builder
class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.part = []; this.vc = []; this.idx = []; this.nv = 0; }
  v(p, n, u, v, part, c = [1, 1, 1]) { this.p.push(...p); this.n.push(...n); this.uv.push(u, v); this.part.push(part); this.vc.push(...c); return this.nv++; }
  // lathe: profile [[r, y, part], ..] bottom to top (outer surface; may fold back for inner surfaces)
  lathe(prof, seg, { y0 = 0, x0 = 0, z0 = 0, col } = {}) {
    // run-normalised v per part run
    const segN = []; // 2D normals per segment
    for (let i = 0; i < prof.length - 1; i++) { const dr = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1]; const l = Math.hypot(dr, dy); segN.push(l < 1e-7 ? null : [dy / l, -dr / l]); }
    const smooth = (i, side) => { // normal at point i for segment side (i-1 -> i or i -> i+1)
      const a = segN[i - 1], b = segN[i]; const own = side < 0 ? a : b;
      const other = side < 0 ? b : a; if (!other) return own;
      if (own[0] * other[0] + own[1] * other[1] < 0.72) return own;
      const s = [own[0] + other[0], own[1] + other[1]]; const l = Math.hypot(s[0], s[1]); return [s[0] / l, s[1] / l];
    };
    // arc length within part runs for v
    const arc = new Array(prof.length).fill(0);
    let acc = 0; for (let i = 1; i < prof.length; i++) { const l = Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]); if (l < 1e-7 || prof[i][2] !== prof[i - 1][2]) acc = 0; else acc += l; arc[i] = acc; }
    // run totals (backward)
    const tot = new Array(prof.length).fill(0); let cur = 0; for (let i = prof.length - 1; i >= 0; i--) { if (i === prof.length - 1 || arc[i + 1] === 0) cur = arc[i]; tot[i] = cur; }
    for (let i = 0; i < prof.length - 1; i++) {
      const sn = segN[i]; if (!sn) continue;
      const part = prof[i + 1][2];
      const na = smooth(i, 1) || sn, nb = smooth(i + 1, -1) || sn;
      const va = tot[i + 1] > 0 ? (prof[i][2] === part ? arc[i] : 0) / tot[i + 1] : 0, vb = tot[i + 1] > 0 ? arc[i + 1] / tot[i + 1] : 1;
      const base = this.nv; const c = col ? col(prof[i + 1], i) : [1, 1, 1];
      for (let k = 0; k <= seg; k++) {
        const t = (k / seg) * Math.PI * 2;
        // u = 0.5 faces -z (the street side when the prototype faces the viewer)
        const u = k / seg;
        const ax = Math.sin(t), az = Math.cos(t);
        this.v([x0 + ax * prof[i][0], y0 + prof[i][1], z0 + az * prof[i][0]], [ax * na[0], na[1], az * na[0]], u, va, part, c);
        this.v([x0 + ax * prof[i + 1][0], y0 + prof[i + 1][1], z0 + az * prof[i + 1][0]], [ax * nb[0], nb[1], az * nb[0]], u, vb, part, c);
      }
      for (let k = 0; k < seg; k++) { const a = base + k * 2, b = a + 1, c2 = a + 2, d = a + 3; this.idx.push(a, c2, b, b, c2, d); }
    }
    return this;
  }
  // axis-aligned box (centre c, half sizes h), per-face parts {px,nx,py,ny,pz,nz}; uv per face 0..1
  box(c, h, parts, col = [1, 1, 1]) {
    const F = [['px', [1, 0, 0], [0, 0, -1], [0, 1, 0]], ['nx', [-1, 0, 0], [0, 0, 1], [0, 1, 0]], ['py', [0, 1, 0], [1, 0, 0], [0, 0, -1]], ['ny', [0, -1, 0], [1, 0, 0], [0, 0, 1]], ['pz', [0, 0, 1], [1, 0, 0], [0, 1, 0]], ['nz', [0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    for (const [k, n, a, b] of F) {
      const part = typeof parts === 'number' ? parts : (parts[k] ?? parts.def ?? 0);
      if (part < 0) continue;
      const P = (s, t) => [0, 1, 2].map((i) => c[i] + n[i] * h[i] + a[i] * s * h[i] + b[i] * t * h[i]);
      const base = this.nv;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.v(P(s, t), n, (s + 1) / 2, (t + 1) / 2, part, col);
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return this;
  }
  // tube along a polyline (handles, stems)
  tube(path, r, seg, part, col = [1, 1, 1]) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1]; const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d); const t = d.map((x) => x / l);
      let s = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; let u = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]]; const lu = Math.hypot(...u); u = u.map((x) => x / lu);
      const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      const base = this.nv;
      for (let k = 0; k <= seg; k++) { const an = k / seg * Math.PI * 2; const nn = [0, 1, 2].map((j) => u[j] * Math.cos(an) + w[j] * Math.sin(an));
        this.v([0, 1, 2].map((j) => a[j] + nn[j] * r), nn, k / seg, 0, part, col); this.v([0, 1, 2].map((j) => b[j] + nn[j] * r), nn, k / seg, 1, part, col); }
      for (let k = 0; k < seg; k++) { const q = base + k * 2; this.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('aVCol', new THREE.Float32BufferAttribute(this.vc, 3));
    g.setIndex(this.idx); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------ prototypes (metres, origin bottom centre, label faces -z)
const sphereProf = (r, cy, t0, t1, n, part) => { const o = []; for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n; o.push([r * Math.sin(t), cy - r * Math.cos(t), part]); } return o; };
const PROTOS = {
  wine: (s) => new Geo().lathe([[0, 0.004, 0], [0.03, 0.0, 0], [0.035, 0.002, 0], [0.037, 0.008, 0], [0.037, 0.07, 0], [0.037, 0.07, 1], [0.037, 0.165, 1], [0.037, 0.165, 0], [0.037, 0.198, 0], [0.034, 0.212, 0], [0.026, 0.224, 0], [0.017, 0.234, 0], [0.0145, 0.245, 0], [0.0145, 0.252, 0], [0.0152, 0.252, 2], [0.0152, 0.3, 2], [0.012, 0.302, 2], [0, 0.302, 2]], s),
  burg: (s) => new Geo().lathe([[0, 0.004, 0], [0.035, 0, 0], [0.04, 0.008, 0], [0.04, 0.06, 0], [0.0402, 0.06, 1], [0.0402, 0.145, 1], [0.04, 0.145, 0], [0.039, 0.168, 0], [0.034, 0.192, 0], [0.025, 0.218, 0], [0.017, 0.24, 0], [0.0145, 0.255, 0], [0.0152, 0.255, 2], [0.0152, 0.3, 2], [0, 0.302, 2]], s),
  apoth: (s) => new Geo().lathe([[0, 0.003, 0], [0.043, 0, 0], [0.045, 0.03, 0], [0.0455, 0.03, 1], [0.0455, 0.085, 1], [0.045, 0.085, 0], [0.045, 0.098, 0], [0.034, 0.117, 0], [0.018, 0.125, 0], [0.018, 0.137, 0], [0.008, 0.143, 0], [0.019, 0.15, 0], [0.019, 0.16, 0], [0, 0.168, 0]], s),
  apothT: (s) => new Geo().lathe([[0, 0.003, 0], [0.026, 0, 0], [0.03, 0.006, 0], [0.03, 0.04, 0], [0.0305, 0.04, 1], [0.0305, 0.12, 1], [0.03, 0.12, 0], [0.03, 0.15, 0], [0.022, 0.168, 0], [0.012, 0.174, 0], [0.011, 0.19, 0], [0.0115, 0.19, 2], [0.0125, 0.205, 2], [0, 0.207, 2]], s),
  flask: (s) => new Geo().lathe([...sphereProf(0.058, 0.058, 0.25, 2.55, 12, 0).map((p, i) => (i === 0 ? [p[0], p[1], 0] : p)), [0.014, 0.17, 0], [0.013, 0.215, 0], [0.017, 0.22, 0], [0.0135, 0.226, 2], [0.0135, 0.24, 2], [0, 0.242, 2]].map((p, i) => (i === 0 ? [0, 0.0, 0] : p)), s),
  cider: (s) => new Geo().lathe([[0, 0.004, 0], [0.04, 0, 0], [0.045, 0.01, 0], [0.045, 0.05, 0], [0.0455, 0.05, 1], [0.0455, 0.135, 1], [0.045, 0.135, 0], [0.045, 0.16, 0], [0.04, 0.19, 0], [0.026, 0.215, 0], [0.018, 0.235, 0], [0.018, 0.25, 0], [0.02, 0.25, 2], [0.02, 0.262, 2], [0.012, 0.268, 2], [0, 0.268, 2]], s),
  calva: (s) => new Geo().lathe([[0, 0.004, 0], [0.03, 0, 0], [0.032, 0.008, 0], [0.032, 0.06, 0], [0.0325, 0.06, 1], [0.0325, 0.15, 1], [0.032, 0.15, 0], [0.032, 0.2, 0], [0.026, 0.225, 0], [0.012, 0.245, 0], [0.011, 0.29, 0], [0.0118, 0.29, 2], [0.0125, 0.325, 2], [0, 0.326, 2]], s),
  square: () => new Geo().lathe([[0, 0.004, 0], [0.05, 0, 0], [0.052, 0.008, 0], [0.052, 0.05, 0], [0.0525, 0.05, 1], [0.0525, 0.14, 1], [0.052, 0.14, 0], [0.052, 0.17, 0], [0.04, 0.19, 0], [0.016, 0.2, 0], [0.015, 0.225, 0], [0.017, 0.225, 2], [0.017, 0.25, 2], [0, 0.25, 2]], 4),
  jam: (s) => new Geo().lathe([[0, 0.003, 0], [0.036, 0, 0], [0.04, 0.01, 0], [0.042, 0.03, 0], [0.0425, 0.03, 1], [0.0425, 0.065, 1], [0.042, 0.065, 0], [0.04, 0.082, 0], [0.034, 0.09, 0], [0.036, 0.09, 2], [0.036, 0.1, 2], [0.052, 0.078, 9], [0.054, 0.08, 9], [0.04, 0.1, 9], [0.03, 0.106, 9], [0, 0.107, 9]], Math.max(8, s)),
  vial: (s) => new Geo().lathe([[0, 0.002, 0], [0.014, 0, 0], [0.015, 0.004, 0], [0.015, 0.02, 0], [0.0155, 0.02, 1], [0.0155, 0.05, 1], [0.015, 0.05, 0], [0.015, 0.062, 0], [0.008, 0.07, 0], [0.008, 0.074, 0], [0.0085, 0.074, 2], [0.009, 0.09, 2], [0, 0.09, 2]], s),
  jar: (s) => new Geo().lathe([[0, 0.003, 0], [0.046, 0, 0], [0.05, 0.006, 0], [0.05, 0.03, 0], [0.0505, 0.03, 1], [0.0505, 0.08, 1], [0.05, 0.08, 0], [0.05, 0.098, 0], [0.044, 0.106, 0], [0.047, 0.106, 2], [0.047, 0.124, 2], [0.04, 0.129, 2], [0, 0.13, 2]], s),
  jarTall: (s) => new Geo().lathe([[0, 0.003, 0], [0.05, 0, 0], [0.055, 0.008, 0], [0.055, 0.06, 0], [0.0555, 0.06, 1], [0.0555, 0.15, 1], [0.055, 0.15, 0], [0.055, 0.21, 0], [0.05, 0.222, 0], [0.056, 0.224, 0], [0.056, 0.232, 0], [0.03, 0.24, 0], [0.016, 0.255, 0], [0.02, 0.268, 0], [0, 0.27, 0]], s),
  potPh: (s) => new Geo().lathe([[0, 0, 3], [0.042, 0, 3], [0.046, 0.012, 3], [0.052, 0.04, 4], [0.055, 0.08, 4], [0.051, 0.125, 4], [0.042, 0.142, 3], [0.04, 0.152, 3], [0.047, 0.152, 3], [0.046, 0.164, 3], [0.03, 0.172, 3], [0.012, 0.178, 3], [0.014, 0.19, 3], [0, 0.192, 3]], s),
  jug: (s) => { const g = new Geo().lathe([[0, 0.004, 3], [0.045, 0, 3], [0.052, 0.01, 3], [0.068, 0.05, 3], [0.072, 0.09, 3], [0.064, 0.14, 3], [0.05, 0.17, 3], [0.046, 0.19, 3], [0.05, 0.205, 3], [0.047, 0.207, 3], [0.041, 0.19, 3], [0.03, 0.17, 3], [0, 0.16, 3]], s);
    const H = []; for (let i = 0; i <= 8; i++) { const t = -1.2 + 2.4 * i / 8; H.push([0.06 + 0.04 * Math.cos(t), 0.12 + 0.065 * Math.sin(t), 0]); } return g.tube(H, 0.009, 6, 3); },
  pitcher: (s) => { const g = new Geo().lathe([[0, 0.004, 4], [0.04, 0, 4], [0.046, 0.012, 4], [0.058, 0.06, 4], [0.058, 0.1, 4], [0.048, 0.15, 4], [0.05, 0.19, 3], [0.056, 0.21, 3], [0.053, 0.212, 3], [0.045, 0.19, 3], [0, 0.18, 3]], s);
    const H = []; for (let i = 0; i <= 8; i++) { const t = -1.3 + 2.6 * i / 8; H.push([0.05 + 0.045 * Math.cos(t), 0.13 + 0.06 * Math.sin(t), 0]); } return g.tube(H, 0.008, 6, 3); },
  bowl: (s) => new Geo().lathe([[0, 0.004, 4], [0.03, 0, 4], [0.032, 0.008, 4], [0.048, 0.014, 4], [0.066, 0.032, 4], [0.076, 0.055, 4], [0.073, 0.057, 4], [0.063, 0.036, 4], [0.042, 0.018, 4], [0, 0.013, 4]], s),
  bowlS: (s) => { const g = new Geo(); for (let k = 0; k < 4; k++) g.lathe([[0, 0.004, 4], [0.03, 0, 4], [0.032, 0.008, 4], [0.048, 0.014, 4], [0.066, 0.032, 4], [0.076, 0.055, 4], [0.073, 0.057, 4], [0.063, 0.036, 4], [0.042, 0.018, 4], [0, 0.013, 4]].map(([r, y, p]) => [r * (1 - k * 0.07), y * (1 - k * 0.05), p]), s, { y0: k * 0.017 }); return g; },
  plates: (s) => { const g = new Geo(); for (let k = 0; k < 7; k++) g.lathe([[0, 0.002, 4], [0.05, 0, 4], [0.052, 0.004, 4], [0.08, 0.007, 4], [0.11, 0.019, 4], [0.108, 0.021, 4], [0.078, 0.01, 4], [0, 0.008, 4]], s, { y0: k * 0.0115 }); return g; },
  plate: (s) => new Geo().lathe([[0, 0.002, 4], [0.05, 0, 4], [0.052, 0.004, 4], [0.08, 0.007, 4], [0.11, 0.019, 4], [0.108, 0.021, 4], [0.078, 0.01, 4], [0, 0.008, 4]], s),
  cup: (s) => { const g = new Geo().lathe([[0, 0.003, 4], [0.025, 0, 4], [0.03, 0.006, 4], [0.04, 0.04, 4], [0.042, 0.06, 4], [0.039, 0.061, 4], [0.036, 0.04, 4], [0, 0.008, 4]], s); const H = []; for (let i = 0; i <= 6; i++) { const t = -1.3 + 2.6 * i / 6; H.push([0.04 + 0.018 * Math.cos(t), 0.035 + 0.016 * Math.sin(t), 0]); } return g.tube(H, 0.005, 5, 4); },
  tin: (s) => new Geo().lathe([[0, 0, 2], [0.075, 0, 2], [0.076, 0.004, 2], [0.076, 0.004, 1], [0.076, 0.055, 1], [0.078, 0.055, 2], [0.078, 0.072, 2], [0.07, 0.075, 2], [0, 0.075, 2]], s),
  tinTall: (s) => new Geo().lathe([[0, 0, 2], [0.04, 0, 2], [0.041, 0.004, 2], [0.041, 0.004, 1], [0.041, 0.13, 1], [0.042, 0.13, 2], [0.042, 0.15, 2], [0, 0.152, 2]], s),
  vase: (s) => new Geo().lathe([[0, 0, 3], [0.032, 0, 3], [0.042, 0.03, 3], [0.046, 0.08, 3], [0.034, 0.12, 3], [0.028, 0.14, 3], [0.034, 0.155, 3], [0.03, 0.157, 3], [0.02, 0.14, 3], [0, 0.13, 3]], s),
  candle: (s) => new Geo().lathe([[0, 0, 3], [0.022, 0, 3], [0.022, 0.09, 3], [0.018, 0.094, 3], [0, 0.094, 3]], s),
  box: () => new Geo().box([0, 0.5, 0], [0.5, 0.5, 0.5], { def: P_LABEL, py: P_CAP, ny: -1 }),
  book: () => new Geo().box([0, 0.5, 0], [0.5, 0.5, 0.5], { nz: P_LABEL, pz: P_LABEL, px: P_PAPER, nx: P_LABEL, py: P_PAPER, ny: -1 }),
  board: () => new Geo().box([0, 0, 0], [0.5, 0.5, 0.5], P_WOOD),
  shade: (s) => new Geo().lathe([[0, 0.0, 7], [0.06, 0.0, 7], [0.06, 0.0, 2], [0.11, 0.0, 2], [0.07, 0.07, 2], [0.025, 0.11, 2], [0.012, 0.115, 2], [0.006, 0.12, 2], [0.006, 0.9, 2], [0, 0.9, 2]], s),
  spot: (s) => new Geo().lathe([[0, 0, 7], [0.04, 0, 7], [0.04, 0, 2], [0.048, 0, 2], [0.05, 0.004, 2], [0.05, 0.075, 2], [0.03, 0.09, 2], [0.006, 0.095, 2], [0.006, 0.8, 2], [0, 0.8, 2]], s),
  bulb: (s) => new Geo().lathe([[0, 0, 7], [0.06, 0.0, 7], [0.06, 0.0, 2], [0.085, 0.0, 2], [0.085, 0.006, 2], [0.07, 0.03, 2], [0, 0.03, 2]], s),
  tlamp: (s) => new Geo().lathe([[0, 0, 2], [0.06, 0, 2], [0.06, 0.02, 2], [0.02, 0.03, 2], [0.012, 0.06, 2], [0.012, 0.3, 2], [0, 0.3, 2]], s).lathe([[0, 0.262, 7], [0.16, 0.26, 7], [0.155, 0.27, 7], [0.09, 0.44, 7], [0.088, 0.45, 7], [0.0, 0.45, 7]], s),
  bulbS: (s) => new Geo().lathe([...sphereProf(0.024, 0.024, 0.0, 2.7, 6, 7), [0.009, 0.05, 2], [0.009, 0.066, 2], [0.002, 0.068, 2], [0.002, 0.5, 2], [0, 0.5, 2]], Math.max(6, s)),
  towel: () => new Geo().box([0, 0.5, 0], [0.5, 0.5, 0.5], 9),
  cards: () => new Geo().box([0, 0.5, 0], [0.5, 0.5, 0.5], { nz: 10, pz: 10, def: P_WOOD }),
  wall: () => new Geo().box([0, 0, 0], [0.5, 0.5, 0.5], 11),
  gshelf: () => new Geo().box([0, 0, 0], [0.5, 0.5, 0.5], P_GLASS),
  lavender: () => { const g = new Geo(); for (let i = 0; i < 26; i++) { const a = i * 2.39996, t = 0.02 + 0.07 * Math.sqrt(i / 26); const top = [Math.cos(a) * t, 0.3 + 0.08 * ((i * 7919) % 13) / 13, Math.sin(a) * t]; g.tube([[0, 0, 0], [top[0] * 0.5, top[1] * 0.5, top[2] * 0.5], top], 0.0018, 3, P_PLANT, [0.2, 0.26, 0.14]); const h2 = [top[0] * 1.1, top[1] + 0.085, top[2] * 1.1]; g.tube([top, h2], 0.0095, 4, P_PLANT, [0.36, 0.24, 0.55]); } return g; },
  bunch: () => { const g = new Geo(); for (let i = 0; i < 18; i++) { const a = i * 2.39996, t = 0.015 + 0.05 * Math.sqrt(i / 18); const bot = [Math.cos(a) * t, -0.32 - 0.06 * ((i * 31) % 7) / 7, Math.sin(a) * t]; g.tube([[0, 0, 0], bot], 0.002, 3, P_PLANT, [0.5, 0.48, 0.3]); g.tube([bot, [bot[0] * 1.05, bot[1] - 0.05, bot[2] * 1.05]], 0.006, 4, P_PLANT, i % 3 ? [0.45, 0.33, 0.6] : [0.7, 0.62, 0.4]); } g.tube([[0, 0.01, 0], [0, -0.04, 0]], 0.012, 6, P_PLANT, [0.55, 0.45, 0.3]); return g; },
};

// ------------------------------------------------------------------ material
function makeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uShopLit = VIL.uShopLit;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aPart; attribute vec2 aUv; attribute vec3 aVCol; attribute vec3 aC0; attribute vec3 aC1; attribute vec3 aC2; attribute vec2 aFill;
varying float vPart; varying vec2 vSgUv; varying vec3 vSgVC, vC0, vC1, vC2, vSgN, vSgObj, vSgW; varying vec2 vFill;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
#endif
  vSgW = (modelMatrix * wp).xyz; }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vPart = aPart; vSgUv = aUv; vSgVC = aVCol; vC0 = aC0; vC1 = aC1; vC2 = aC2; vFill = aFill; vSgObj = position;
{ vec3 sn = objectNormal;
#ifdef USE_INSTANCING
  sn = mat3(instanceMatrix) * sn;
#endif
  vSgN = normalize(mat3(modelMatrix) * sn); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uShopLit;
varying float vPart; varying vec2 vSgUv; varying vec3 vSgVC, vC0, vC1, vC2, vSgN, vSgObj, vSgW; varying vec2 vFill;
${NOISE_GLSL}
float sgPart; float sgRough; float sgGlass; vec3 sgEmit; const vec3 sgWarm = vec3(1.0, 0.7, 0.42);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  sgPart = floor(vPart + 0.5); sgRough = 0.5; sgGlass = 0.0; sgEmit = vec3(0.0);
  vec3 base = vC0; float seed = fract(vFill.y); bool sgBot = vFill.y > 1.5;
  vec2 uv = vSgUv;
  if (sgPart < 0.5) { base = vC0; sgRough = 0.06; sgGlass = 1.0;
    float lvl = 0.1 + 0.11 * fract(seed * 7.13); // liquid level (object metres): empty glass above it
    if (vSgObj.y > lvl && vSgObj.y < 0.4) { sgGlass = 0.4; base = mix(vec3(dot(vC0, vec3(0.33))), vC0, 0.3) * 0.35 + 0.02; } }
  else if (sgPart < 1.5 && sgBot && (fract(seed * 13.7) < 0.18 || uv.y > 0.55 + 0.45 * fract(seed * 5.3) || abs(fract(uv.x + seed * 0.1) - 0.5) > 0.2 + 0.3 * fract(seed * 3.1))) { // no / shorter / narrower label: bare glass
    base = vC0; sgRough = 0.06; sgGlass = 1.0; }
  else if (sgPart < 1.5) { // printed label: paper colour, border lines, title block and small text rows on the front half
    base = vC1; sgRough = 0.7;
    float fr = abs(fract(uv.x + seed * 0.1) - 0.5) * 2.0; // 0 at the front (u = 0.5 + ..)
    float front = 1.0 - smoothstep(0.3, 0.36, fr);
    float border = (step(abs(uv.y - 0.1), 0.018) + step(abs(uv.y - 0.9), 0.018)) * front;
    float title = step(abs(uv.y - 0.62), 0.08) * step(fr, 0.24);
    float tx = msm_hash12(vec2(floor(fr * 9.0), floor(uv.y * 14.0) + seed * 13.0));
    float rows = step(0.2, uv.y) * step(uv.y, 0.46) * step(0.5, fract(uv.y * 14.0)) * step(0.35, tx) * step(fr, 0.2);
    float ink = clamp(border * 0.8 + title * 0.75 + rows * 0.22, 0.0, 1.0);
    base = mix(base, vC2 * 0.6, ink * 0.85);
  }
  else if (sgPart < 2.5) { base = vC2; sgRough = 0.32; }
  else if (sgPart < 3.5) { base = vC0 * vSgVC; sgRough = 0.22; base *= 0.92 + 0.16 * msm_vnoise(vSgObj.xy * 90.0 + seed * 9.0); }
  else if (sgPart < 4.5) { // blue-and-white faience: rim bands, a line, floral sprigs
    float v = uv.y; float u = uv.x;
    float band = step(0.86, v) * step(v, 0.96) + step(abs(v - 0.74), 0.012) + step(abs(v - 0.18), 0.015);
    float pet = sin(u * 6.2832 * 7.0 + seed * 5.0) * sin(v * 3.1416 * 5.0);
    float flo = smoothstep(0.55, 0.75, pet) * step(0.25, v) * step(v, 0.7);
    float sp = step(0.82, msm_hash12(floor(vec2(u * 60.0, v * 22.0)) + seed));
    float b = clamp(band + flo + sp * 0.6 * step(0.25, v) * step(v, 0.7), 0.0, 1.0);
    base = mix(vC0, vC1, b * 0.9); sgRough = 0.18;
  }
  else if (sgPart < 5.5) { // wood with grain
    float g = msm_vnoise(vec2(vSgObj.x * 6.0 + seed * 3.0, (vSgObj.y + vSgObj.z) * 46.0 + seed * 11.0));
    float g2 = msm_vnoise(vec2(vSgObj.x * 1.5 + seed, (vSgObj.y + vSgObj.z) * 9.0));
    float rings = smoothstep(0.35, 0.65, fract(g * 4.0 + g2 * 2.0));
    base = vC0 * (0.72 + 0.28 * rings) * (0.85 + 0.3 * g2); sgRough = 0.55 - 0.15 * rings;
  }
  else if (sgPart < 6.5) { base = vC1 * vec3(1.0, 0.97, 0.9); sgRough = 0.85; base *= 0.85 + 0.15 * step(0.5, fract(uv.y * 40.0)); }
  else if (sgPart < 7.5) { base = vec3(0.0); sgRough = 0.9; sgEmit = vC0 * vFill.x * uShopLit; }
  else if (sgPart < 8.5) { base = vSgVC * vC0; sgRough = 0.9; }
  else if (sgPart < 9.5) { // gingham cloth cap
    float ga = step(0.5, fract(vSgObj.x * 70.0)), gb = step(0.5, fract(vSgObj.z * 70.0));
    if (abs(vSgN.y) < 0.5) { ga = step(0.5, fract(vSgObj.x * 7.0)); gb = step(0.5, fract(vSgObj.y * 10.0)) * step(0.5, fract(seed * 3.0)) + ga * step(fract(seed * 3.0), 0.5); }
    base = mix(vec3(0.85, 0.82, 0.76), vC2, clamp((ga + gb) * 0.5, 0.0, 1.0)); sgRough = 0.9; }
  else if (sgPart < 10.5) { // postcard rack: grid of printed cards in wire pockets (vC2.xy = columns, rows)
    vec2 g = uv * vC2.xy; vec2 id = floor(g); vec2 f = fract(g);
    float h1 = msm_hash12(id + seed * 31.0), h2 = msm_hash12(id * 1.7 + 5.0 + seed * 17.0), h3 = msm_hash12(id * 2.3 + 9.0 + seed * 7.0);
    float inCard = step(0.07, f.x) * step(f.x, 0.93) * step(0.03, f.y) * step(f.y, 0.92);
    float inPic = step(0.13, f.x) * step(f.x, 0.87) * step(0.09, f.y) * step(f.y, 0.86);
    vec2 q = (f - vec2(0.13, 0.09)) / vec2(0.74, 0.77);
    vec3 sky = mix(vec3(0.22, 0.42, 0.72), vec3(0.8, 0.46, 0.22), step(0.62, h1)); sky = mix(sky, vec3(0.06, 0.09, 0.24), step(0.86, h1));
    vec3 gnd = mix(vec3(0.56, 0.48, 0.34), vec3(0.2, 0.36, 0.3), step(0.5, h2)); gnd = mix(gnd, vec3(0.5, 0.14, 0.12), step(0.86, h2));
    float hor = 0.22 + 0.22 * h3;
    vec3 pic = q.y > hor ? mix(sky, vec3(0.86, 0.8, 0.7), (1.0 - q.y) * 0.55) : gnd * (0.65 + 0.7 * q.y / hor);
    float mont = step(q.y - hor, 0.5 * (1.0 - abs(q.x - 0.45 - 0.1 * h2) / (0.2 + 0.16 * h3))) * step(hor, q.y) * step(0.3, fract(h1 * 7.3));
    pic = mix(pic, mix(vec3(0.14, 0.12, 0.12), vec3(0.62, 0.5, 0.36), step(0.5, fract(h2 * 5.1))) * (0.7 + 0.5 * (q.y - hor)), mont);
    if (fract(h3 * 9.7) < 0.14) pic = mix(vec3(0.84, 0.8, 0.7), vec3(0.2, 0.18, 0.2), step(0.5, fract(q.y * 9.0)) * step(0.15, q.x) * step(q.x, 0.4 + 0.5 * msm_hash12(id + floor(q.y * 9.0)))); // text card
    base = mix(vC0, mix(vec3(0.74, 0.7, 0.62), mix(vec3(dot(pic, vec3(0.33))), pic, 1.5) * 1.3, inPic), inCard);
    base *= 0.62 + 0.38 * smoothstep(0.98, 0.7, f.y); // shadow of the pocket above
    base = mix(base, vC0 * 1.6, step(f.y, 0.2) * step(abs(fract(f.x * 3.0) - 0.5), 0.06) * 0.0 + step(abs(f.y - 0.16), 0.012) * 0.7); // wire across the pocket
    sgRough = 0.3; }
  else { // plaster wall: lighter towards the lamps, darker at the skirting, blotchy
    float n = msm_vnoise(vSgW.xz * 3.0 + vSgW.y * 2.3), n2 = msm_vnoise(vSgW.xz * 17.0 + vSgW.y * 19.0);
    float t = (vC2.y > 0.5 ? vSgObj.z : vSgObj.x) + 0.5; float px = (fract(t * vC2.x + 0.5 * vC2.z) - 0.5) * 2.0;
    float vy = smoothstep(-0.5, 0.36, vSgObj.y); // downlight scallops: parabolic pools under each ceiling lamp
    float pool = exp(-px * px * (2.2 + 7.0 * vy * vy)) * pow(vy, 1.6) * (1.0 - 0.6 * smoothstep(0.36, 0.5, vSgObj.y));
    vec3 wc = vC0 * (0.8 + 0.25 * n + 0.07 * n2); sgRough = 0.92;
    float hx = (vSgW.x + vSgW.z) * 0.9;
    if (vSgObj.y < -0.2) { // dark boarded wainscot with a cap rail
      float bx = fract(hx * 6.0); float gr = msm_vnoise(vec2(hx * 6.0, vSgW.y * 40.0));
      wc = vC0 * vec3(0.3, 0.22, 0.16) * (0.75 + 0.35 * gr) * (0.55 + 0.45 * smoothstep(0.0, 0.07, bx) * smoothstep(1.0, 0.93, bx));
      wc *= 1.0 + 0.5 * smoothstep(-0.215, -0.2, vSgObj.y); sgRough = 0.5;
    } else if (vSgObj.y < 0.3) { // framed prints and enamel signs hung on the plaster
      vec2 pc = vec2(hx * 1.5, vSgW.y * 1.7 + seed * 3.0); vec2 pid = floor(pc), pf = fract(pc) - 0.5;
      float ph = msm_hash12(pid + seed * 19.0), ph2 = msm_hash12(pid * 1.3 + 7.0 + seed), ph3 = msm_hash12(pid * 2.1 + 3.0);
      vec2 hs = vec2(0.24 + 0.14 * ph2, 0.26 + 0.12 * ph3); vec2 dd = abs(pf + (vec2(ph3, ph2) - 0.5) * 0.12);
      if (ph > 0.38 && dd.x < hs.x && dd.y < hs.y) {
        vec2 q = dd / hs; float fr = step(0.84, max(q.x, q.y)), mt = step(0.62, max(q.x, q.y));
        vec3 pic = mix(vec3(0.5, 0.36, 0.22), vec3(0.2, 0.3, 0.42), step(0.5, ph2)); pic = mix(pic, vec3(0.5, 0.14, 0.1), step(0.8, ph3));
        pic *= 0.9 + 1.0 * msm_vnoise(pf * 9.0 + pid * 3.0); pic = mix(pic, vec3(0.1, 0.09, 0.08), step(pf.y + 0.1 * sin(pf.x * 9.0 + ph * 6.0), -0.02) * 0.7);
        wc = fr > 0.5 ? mix(vec3(0.1, 0.07, 0.05), vec3(0.5, 0.36, 0.14), step(0.6, ph3)) * (0.7 + 0.6 * step(0.92, max(q.x, q.y)))
           : (mt > 0.5 && ph2 > 0.3 ? vec3(0.72, 0.68, 0.58) : pic); sgRough = 0.35;
      } else wc *= 1.0 - 0.25 * smoothstep(hs.x + 0.05, hs.x, dd.x) * smoothstep(hs.y + 0.06, hs.y, dd.y) * step(0.38, ph); // soft shadow round the frame
    }
    base = wc * (0.2 + 1.7 * pool); }
  diffuseColor.rgb = base;
}`)
      .replace('#include <lights_fragment_end>', 'iblIrradiance *= 0.0; radiance *= 0.0;' + String.fromCharCode(10) + '#include <lights_fragment_end>') // no sky light inside the shop
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = sgRough;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>' + String.fromCharCode(10) + 'if (sgPart < 6.5 || sgPart > 7.5) totalEmissiveRadiance *= mix(1.0, ambientOcclusion, 0.9);') // contact shadows on the lamp fill (engine SSAO)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 vdir = normalize(vViewPosition);
  float ndv = clamp(abs(dot(normal, vdir)), 0.0, 1.0);
  float up = clamp(vSgN.y, -1.0, 1.0);
  if (sgPart > 6.5 && sgPart < 7.5) totalEmissiveRadiance = sgEmit;
  else if (sgGlass > 0.05) { // light transmitted through the liquid / glass from the lamps behind and above
    float rim = pow(1.0 - ndv, 2.5);
    totalEmissiveRadiance = sgGlass > 0.5 ? diffuseColor.rgb * (0.35 + 0.65 * diffuseColor.rgb / max(max(diffuseColor.r, diffuseColor.g), 0.05)) * vFill.x * uShopLit * sgWarm * (0.1 + 0.6 * pow(ndv, 2.0) + 0.35 * rim)
      : (diffuseColor.rgb * 0.25 + vec3(0.16, 0.12, 0.09) * rim) * vFill.x * uShopLit * sgWarm * 1.2;
    diffuseColor.rgb *= 0.1;
  } else totalEmissiveRadiance = diffuseColor.rgb * vFill.x * uShopLit * sgWarm * (0.45 + 0.4 * max(up, 0.0) - 0.25 * max(-up, 0.0)) * (sgPart > 0.5 && sgPart < 1.5 ? 0.8 : 1.0);
  // glints: reflections of the shop's lamps (a bright source above-front and one at the side) on glossy goods
  if (sgPart < 0.5 || (sgPart > 1.5 && sgPart < 4.5)) {
    vec3 V = normalize(cameraPosition - vSgW); vec3 Nw = normalize(vSgN); vec3 R = reflect(-V, Nw);
    vec3 Vh = normalize(vec3(V.x, 0.0, V.z)); vec3 Sd = vec3(Vh.z, 0.0, -Vh.x);
    float pw = sgPart < 0.5 ? 45.0 : 25.0;
    float gl = pow(max(dot(R, normalize(Vh * 0.55 + Sd * 0.7 + vec3(0.0, -V.y + 0.06, 0.0))), 0.0), pw) * 3.4
             + pow(max(dot(R, normalize(Vh * 0.6 - Sd * 0.6 + vec3(0.0, -V.y + 0.1, 0.0))), 0.0), pw * 1.5) * 1.0
             + pow(max(dot(R, vec3(0.0, 1.0, 0.0)), 0.0), 25.0) * 0.5;
    float gk = sgPart < 0.5 ? 1.0 : (sgPart < 2.5 ? 0.7 : 0.45);
    totalEmissiveRadiance += vec3(1.0, 0.8, 0.6) * gl * gk * min(vFill.x, 260.0) * uShopLit;
  }
}`);
  };
  m.customProgramCacheKey = () => 'shopgoods9';
  return m;
}

// ------------------------------------------------------------------ palettes
const C = {
  glass: [srgb(150, 84, 26), srgb(110, 56, 18), srgb(190, 128, 50), srgb(210, 160, 80), srgb(200, 150, 70), srgb(170, 110, 40), srgb(60, 70, 40), srgb(90, 36, 18), srgb(200, 176, 120), srgb(230, 200, 140)],
  wineGlass: [srgb(36, 48, 24), srgb(70, 36, 16), srgb(150, 90, 30), srgb(190, 130, 50), srgb(210, 170, 100), srgb(100, 40, 20), srgb(180, 120, 50)],
  label: [srgb(222, 208, 172), srgb(228, 220, 198), srgb(204, 184, 140), srgb(176, 150, 110), srgb(214, 198, 160), srgb(196, 172, 128), srgb(232, 226, 210), srgb(120, 40, 32), srgb(150, 30, 28), srgb(30, 44, 90), srgb(40, 80, 56), srgb(190, 150, 50), srgb(24, 24, 26)],
  ink: [srgb(30, 28, 26), srgb(120, 30, 26), srgb(160, 120, 50), srgb(30, 40, 70)],
  cap: [srgb(176, 136, 60), srgb(130, 28, 24), srgb(28, 28, 28), srgb(170, 132, 92), srgb(150, 150, 146), srgb(60, 20, 20), srgb(196, 160, 90)],
  cork: [srgb(176, 136, 92), srgb(150, 112, 74), srgb(190, 156, 110)],
  glaze: [srgb(236, 232, 222), srgb(226, 214, 188), srgb(120, 84, 54), srgb(170, 164, 148), srgb(90, 60, 40), srgb(70, 96, 120), srgb(150, 60, 40), srgb(200, 180, 140)],
  delftW: [srgb(222, 218, 206), srgb(214, 208, 190), srgb(228, 224, 212)],
  delftB: [srgb(40, 62, 130), srgb(30, 50, 110), srgb(50, 76, 150)],
  tin: [srgb(130, 40, 32), srgb(50, 56, 76), srgb(176, 140, 70), srgb(214, 198, 160), srgb(70, 84, 64), srgb(190, 184, 170), srgb(160, 120, 60)],
  book: [srgb(84, 40, 30), srgb(52, 70, 52), srgb(40, 48, 74), srgb(150, 120, 70), srgb(110, 30, 28), srgb(60, 44, 34), srgb(190, 176, 140)],
  box: [srgb(200, 180, 140), srgb(180, 150, 110), srgb(230, 222, 200), srgb(150, 40, 34), srgb(60, 80, 110), srgb(120, 90, 60)],
  content: [srgb(200, 130, 40), srgb(150, 80, 26), srgb(220, 190, 120), srgb(120, 40, 30), srgb(90, 60, 30), srgb(230, 220, 190), srgb(170, 110, 50)],
};

const BOTTLES = new Set(['wine', 'burg', 'cider', 'calva', 'square', 'apoth', 'apothT', 'vial', 'flask']);
const LODS = { hi: 13, lo: 7 };

export class ShopGoods {
  constructor(ctx) {
    this.ctx = ctx; this.rng = ctx.rng('shopgoods'); this.items = new Map(); this.shops = []; this.lampCands = [];
    this.enabled = !ctx.params?.oldgoods;
  }
  wants(det, base) { if (!this.enabled) return false; const d = this.ctx.distToFocus(base[0], base[1] + 1.2, base[2]); return d < (+this.ctx.params?.sgDist || 28); }

  // record one instance: proto name, local frame position (u,v,d) via F, rotation about y (rad, 0 = label to street), scale, colours
  put(F, name, u, v, d, { rot = 0, s = 1, sx, sy, sz, c0 = [1, 1, 1], c1 = [1, 1, 1], c2 = [1, 1, 1], cover = 1, seed, tilt = 0, tiltAx = 0, lod, flat = 0 } = {}) {
    const lo = lod || (F.far ? 'lo' : 'hi');
    if (F.thin && !lod && this.rng.next() < F.thin) return;
    const key = name + '|' + lo;
    let L = this.items.get(key); if (!L) { L = { name, lod: lo, list: [] }; this.items.set(key, L); }
    if (F.warm && name !== 'cards') { c0 = [c0[0], c0[1] * 0.84, c0[2] * 0.62]; c1 = [c1[0], c1[1] * 0.84, c1[2] * 0.62]; }
    const p = F.P(u, v, d); if (F.gs) { s *= F.gs; if (sx != null) sx *= F.gs; if (sy != null) sy *= F.gs; if (sz != null) sz *= F.gs; }
    L.list.push({ p, yaw: F.yaw + rot, s: [sx ?? s, sy ?? s, sz ?? s], c0, c1, c2, cover, shop: F.id, seed: seed ?? this.rng.next(), tilt, tiltAx, fill: null, flat, fillOverride: F.glowFill });
  }

  // one shop interior. P(u,v,d) facade transform (d into the shop), dir/o: wall direction and outward normal (x,z)
  shop({ P, dirW, o, r, doorW, riser, gd, bk, lit, lc, style, det, wood, bay }) {
    const rng = this.rng.fork ? this.rng.fork('s' + this.shops.length) : this.rng;
    const id = this.shops.length;
    // yaw so that local -z of a prototype faces the street (outward normal o)
    const yaw = Math.atan2(-o[0], -o[1]);
    const base = P((r.u0 + r.u1) / 2, r.v0, 0);
    const dist = this.ctx.distToFocus(base[0], base[1] + 1.2, base[2]);
    const F = { P, yaw, id, warm: dist > 7, far: dist > 4.5, thin: dist > 20 ? 0.55 : dist > 12 ? 0.45 : dist > 8 ? 0.2 : 0 }; const deep = dist < 8, sides = dist < 13;
    const S = { id, F, lamps: [], lit, lc, amb: lit ? 1 : 0, dist, rng, P, o };
    this.shops.push(S);
    const rnd = (a, b) => rng.range(a, b), pick = (a) => rng.pick(a), chance = (p) => rng.chance(p);
    const woodC = wood || pick([srgb(92, 74, 54), srgb(106, 86, 62), srgb(80, 64, 48), srgb(114, 94, 70), srgb(88, 70, 52)]);
    const uA = r.u0 + doorW + 0.04, uB = r.u1 - 0.04; // window span
    const winV0 = r.v0 + riser, winV1 = r.v1;
    const theme = style.plainFront ? 'apoth' : pick(['epicerie', 'epicerie', 'crockery', 'apoth', 'mixed']);
    S.theme = theme;
    const board = (u0, u1, v, d0, d1, th = 0.022, c = woodC, cv = 1) => { // in ~0.45 m pieces so the lamp-pool fill varies along the shelf
      const n = Math.max(1, Math.round(Math.abs(u1 - u0) / 0.45)), w = (u1 - u0) / n;
      for (let i = 0; i < n; i++) { const um = u0 + w * (i + 0.5);
        this.put(F, 'board', um, v - th / 2, (d0 + d1) / 2, { sx: Math.abs(w) + 0.002, sy: th, sz: Math.abs(d1 - d0), c0: c, lod: 'hi', cover: cv });
        this.put(F, 'board', um, v - th - 0.012, Math.min(d0, d1) + 0.008, { sx: Math.abs(w) + 0.002, sy: 0.03, sz: 0.016, c0: c.map((x) => x * 0.8), lod: 'hi', cover: cv * 0.8 }); } }; // + front lip
    const post = (u, v0, v1, d0, d1, w = 0.035, c = woodC) => { for (const dd of [d0 + w / 2, d1 - w / 2]) this.put(F, 'board', u, (v0 + v1) / 2, dd, { sx: w, sy: v1 - v0, sz: w, c0: c, lod: 'hi' }); };

    // --- goods generator for a shelf segment: fills [u0,u1] at height v, depth d (front row) .. d+dep
    let GF = F;
    const shelfGoods = (u0, u1, v, d, dep, cover, mix, maxH = 0.32) => {
      let u = u0 + rnd(0.0, 0.05);
      while (u < u1 - 0.03) {
        const k = mix(); let w = 0.08;
        const jitd = () => d + rnd(0.02, Math.max(0.03, dep - 0.06));
        const rot = rnd(-0.5, 0.5);
        if (k === 'gap') { u += rnd(0.05, 0.18); continue; }
        if (k === 'wine' || k === 'burg' || k === 'cider' || k === 'calva' || k === 'square') {
          const n = chance(0.5) ? rng.int(2, 5) : 1; const gc = pick(C.wineGlass); const lb = pick(C.label), cp = pick(C.cap); const s = rnd(0.85, 1.05) * Math.min(1, maxH / 0.31);
          const bw = k === 'square' ? 0.11 : k === 'calva' ? 0.068 : 0.083; const r45 = k === 'square' ? Math.PI / 4 : 0;
          for (let i = 0; i < n && u < u1 - 0.03; i++) { this.put(GF, k, u + bw / 2 * s, v, d + 0.05 + (i % 2) * 0.012, { rot: rot * (r45 ? 0.2 : 1) + r45 + rnd(-0.2, 0.2) * (r45 ? 0.3 : 1), s, c0: k === 'square' || k === 'calva' ? pick(C.glass) : gc, c1: lb, c2: cp, cover }); u += bw * s + 0.004; }
          if (dep > 0.2 && chance(0.6)) for (let i = 0; i < n; i++) this.put(GF, k, u - bw * s * (i + 0.5), v, d + 0.15, { rot: rnd(-3, 3) * (r45 ? 0 : 1) + r45, s, c0: gc, c1: lb, c2: cp, cover: cover * 0.7 });
          if (chance(0.3)) tagAt(u - bw * s * n / 2, v, d);
          u += rnd(0.005, 0.03); continue;
        }
        if (k === 'apoth' || k === 'apothT' || k === 'vial') {
          const n = rng.int(1, 4); const gc = pick(C.glass); const lb = pick([C.label[0], C.label[1], C.label[2], C.label[7]]), cp = pick(C.cap); const s = rnd(0.85, 1.25) * (k === 'vial' ? 1 : Math.min(1, maxH / 0.2));
          const wd = (k === 'apoth' ? 0.092 : k === 'apothT' ? 0.062 : 0.032) * s;
          for (let i = 0; i < n && u < u1 - 0.03; i++) { this.put(GF, k, u + wd / 2, v, jitd(), { rot: rnd(-0.3, 0.3), s, c0: chance(0.3) ? pick(C.glass) : gc, c1: lb, c2: cp, cover }); u += wd + 0.006; }
          u += rnd(0.0, 0.03); continue;
        }
        if (k === 'flask') { const s = rnd(0.8, 1.15) * Math.min(1, maxH / 0.24); this.put(GF, 'flask', u + 0.06 * s, v, jitd(), { s, c0: pick(C.glass), c1: pick(C.label), c2: pick(C.cork), cover }); u += 0.125 * s; continue; }
        if (k === 'jar' || k === 'jarTall') { const n = rng.int(1, 4); const cc = pick(C.content); const lb = pick(C.label), cp = pick([C.cap[0], C.cap[4], srgb(200, 60, 50), srgb(230, 226, 214)]); const s = rnd(0.85, 1.1);
          const wd = (k === 'jar' ? 0.102 : 0.112) * s;
          for (let i = 0; i < n && u < u1 - 0.03; i++) { this.put(GF, k, u + wd / 2, v, jitd(), { rot: rnd(-0.4, 0.4), s, c0: cc, c1: lb, c2: cp, cover }); u += wd + 0.005; } continue; }
        if (k === 'potPh') { const s = rnd(0.8, 1.05); this.put(GF, 'potPh', u + 0.056 * s, v, jitd(), { s, rot: rnd(-0.3, 0.3), c0: pick(C.delftW), c1: pick(C.delftB), cover }); u += 0.12 * s; continue; }
        if (k === 'jug' || k === 'pitcher') { const s = rnd(0.8, 1.2) * Math.min(1, maxH / 0.22); this.put(GF, k, u + 0.07 * s, v, jitd(), { s, rot: rnd(-1.2, 1.2) + (chance(0.5) ? Math.PI / 2 : -Math.PI / 2), c0: k === 'jug' ? pick(C.glaze) : pick(C.delftW), c1: pick(C.delftB), cover }); u += 0.16 * s; continue; }
        if (k === 'bowlS' || k === 'bowl') { const s = rnd(0.85, 1.15); this.put(GF, k, u + 0.08 * s, v, jitd(), { s, rot: rnd(0, 6.28), c0: chance(0.75) ? pick(C.delftW) : pick(C.glaze), c1: pick(C.delftB), cover }); u += 0.165 * s; continue; }
        if (k === 'plates') { const s = rnd(0.85, 1.1); this.put(GF, 'plates', u + 0.11 * s, v, d + Math.max(0.12, dep * 0.5), { s, rot: rnd(0, 6.28), c0: pick(C.delftW), c1: pick(C.delftB), cover }); u += 0.23 * s; continue; }
        if (k === 'plateUp') { // plate standing upright against the back, facing the street
          const s = rnd(0.8, 1.05); this.put(GF, 'plate', u + 0.11 * s, v + 0.105 * s + 0.005, d + dep - 0.03, { s, tilt: -1.35, c0: pick(C.delftW), c1: pick(C.delftB), cover }); u += 0.2 * s; continue; }
        if (k === 'cup') { const n = rng.int(2, 4); const cc = pick(C.delftW), bc = pick(C.delftB); for (let i = 0; i < n; i++) { this.put(GF, 'cup', u + 0.045, v, jitd(), { rot: rnd(0, 6.28), c0: cc, c1: bc, cover }); u += 0.09; } continue; }
        if (k === 'tin') { const n = chance(0.4) ? 2 : 1; const tc = pick(C.tin); const c1 = chance(0.5) ? tc : pick(C.label); for (let i = 0; i < n; i++) this.put(GF, 'tin', u + 0.078, v + i * 0.075, jitd(), { rot: rnd(-0.6, 0.6), c0: tc, c1, c2: tc.map((x) => x * 0.9), cover }); u += 0.165; continue; }
        if (k === 'tinTall') { const n = rng.int(1, 3); const tc = pick(C.tin); for (let i = 0; i < n; i++) { this.put(GF, 'tinTall', u + 0.043, v, jitd(), { rot: rnd(-0.6, 0.6), c0: tc, c1: chance(0.5) ? tc : pick(C.label), c2: pick([C.cap[0], C.cap[4], tc]), cover }); u += 0.09; } continue; }
        if (k === 'box') { const bw = rnd(0.08, 0.2), bh = Math.min(maxH, rnd(0.05, 0.16)), bd = rnd(0.06, Math.max(0.07, Math.min(0.2, dep - 0.02))); const bc = pick(C.box);
          const n = chance(0.4) ? 2 : 1; for (let i = 0; i < n; i++) this.put(GF, 'box', u + bw / 2, v + i * bh, d + 0.02 + bd / 2, { sx: bw, sy: bh, sz: bd, rot: rnd(-0.1, 0.1), c0: bc, c1: bc, c2: chance(0.5) ? bc : pick(C.label), cover }); u += bw + 0.01; continue; }
        if (k === 'books') { const n = rng.int(4, 12); const lean = chance(0.3); for (let i = 0; i < n && u < u1 - 0.02; i++) { const bh = Math.min(maxH, rnd(0.16, 0.26)), bw = rnd(0.018, 0.045), bd = rnd(0.11, 0.16); const bc = pick(C.book);
            this.put(GF, 'book', u + bw / 2, v, d + 0.02 + bd / 2, { sx: bw, sy: bh, sz: bd, rot: rnd(-0.05, 0.05), c0: bc, c1: bc, c2: pick([srgb(180, 150, 80), srgb(220, 210, 190)]), tilt: lean && i === n - 1 ? 0.25 : 0, tiltAx: 1, cover }); u += bw + 0.002; } u += 0.02; continue; }
        if (k === 'lavender') { this.put(GF, 'vase', u + 0.05, v, jitd(), { c0: pick(C.glaze), cover }); this.put(GF, 'lavender', u + 0.05, v + 0.13, jitd(), { s: rnd(0.8, 1.1) * Math.min(1, maxH / 0.45), rot: rnd(0, 6.28), c0: [1, 1, 1], cover }); u += 0.13; continue; }
        if (k === 'jam') { const n = rng.int(2, 6); const cc = pick(C.content), lb = pick(C.label), cl = pick([srgb(160, 30, 30), srgb(150, 36, 30), srgb(40, 60, 120), srgb(50, 100, 60), srgb(190, 140, 50)]);
          for (let i = 0; i < n && u < u1 - 0.03; i++) { this.put(GF, 'jam', u + 0.045, v + (i >= 3 && chance(0.4) ? 0.107 : 0), jitd(), { rot: rnd(-0.6, 0.6), s: rnd(0.92, 1.05), c0: chance(0.3) ? pick(C.content) : cc, c1: lb, c2: cl, cover }); u += 0.09; }
          if (chance(0.4)) tagAt(u - 0.1, v, d); continue; }
        if (k === 'candle') { const n = rng.int(2, 5); const cc = pick([srgb(236, 228, 210), srgb(220, 200, 150), srgb(150, 40, 40)]); for (let i = 0; i < n; i++) { this.put(GF, 'candle', u + 0.025, v, jitd(), { sy: rnd(0.8, 1.6), c0: cc, cover }); u += 0.05; } continue; }
        u += w;
      }
    };
    function tagAt(u, v, d) { const c = pick([srgb(232, 226, 210), srgb(240, 236, 226), srgb(220, 200, 150)]); F.put(u, v + 0.002, d + 0.004, c); }
    F.put = (u, v, d, c) => this.put(GF, 'box', u, v, d, { sx: 0.055, sy: 0.034, sz: 0.003, tilt: -0.35, c0: c, c1: c, c2: srgb(40, 36, 32), cover: 1.1 });
    const W = (pairs) => { const tot = pairs.reduce((s, p) => s + p[1], 0); return () => { let x = rng.next() * tot; for (const [k, w] of pairs) { x -= w; if (x <= 0) return k; } return pairs[0][0]; }; };
    const MIX = {
      apoth: W([['apoth', 5], ['apothT', 4], ['square', 1], ['vial', 2], ['flask', 2], ['jar', 3], ['potPh', 1], ['wine', 1], ['burg', 1], ['bowlS', 1], ['lavender', 0.6], ['gap', 1.4], ['tinTall', 1]]),
      epicerie: W([['wine', 3], ['burg', 2], ['cider', 3], ['jam', 3], ['calva', 1.5], ['square', 1], ['jar', 3], ['jarTall', 1.5], ['tin', 3], ['tinTall', 2], ['box', 2], ['apoth', 1], ['gap', 1.2], ['bowlS', 0.6], ['jug', 0.8]]),
      crockery: W([['bowlS', 3], ['bowl', 2], ['plates', 3], ['plateUp', 2], ['jug', 3], ['pitcher', 3], ['cup', 2], ['potPh', 2], ['vase', 1], ['gap', 1], ['lavender', 0.6]]),
      mixed: W([['wine', 2], ['cider', 2], ['jam', 1.5], ['calva', 1], ['jar', 2], ['tin', 2], ['bowlS', 2], ['jug', 2], ['pitcher', 1], ['books', 1.5], ['box', 1.5], ['apoth', 1.5], ['candle', 1], ['gap', 1.2], ['plateUp', 1]]),
    };
    const mixF = MIX[theme];
    // goods generated in a frame scaled by gs about (u0, v, d): larger merchandise that still packs correctly
    const scaledGoods = (gs, u0, u1, v, d, dep, cover, mix, maxH) => {
      GF = { ...F, gs, P: (uu, vv, dd) => P(u0 + (uu - u0) * gs, v + (vv - v) * gs, d + (dd - d) * gs) };
      shelfGoods(u0, u0 + (u1 - u0) / gs, v, d, dep / gs, cover, mix, maxH / gs); GF = F; };
    const gsW = dist < 9 ? 1.32 : 1.2;
    const heroMix = W([['wine', 3], ['burg', 2.5], ['calva', 3], ['cider', 2], ['square', 2], ['apoth', 2.5], ['apothT', 2.5], ['flask', 2], ['jarTall', 1.5], ['jar', 1], ['jam', 1], ['potPh', 0.8], ['lavender', 0.7]]);
    const winMix = () => (rng.next() < (dist < 4.6 ? 0.16 : 0.26) ? 'gap' : dist < 4.6 && theme !== 'crockery' ? heroMix() : mixF());
    const lowMix = W([['bowlS', 3], ['jug', 2], ['pitcher', 2], ['plates', 2], ['jarTall', 2], ['potPh', 1.5], ['tin', 1.5], ['lavender', 1], ['books', 1], ['gap', 1.5]]);

    const nearLow = W([['bowlS', 4], ['bowl', 2], ['pitcher', 2], ['jug', 1.5], ['plates', 2], ['potPh', 2], ['lavender', 1.5], ['jarTall', 1], ['gap', 1]]);
    // ---- window display rack right behind the glass (goods face the street)
    const rd0 = gd + 0.1, rd1 = gd + 0.42;
    const rackTop = winV1 - rnd(0.35, 0.6);
    let rA = uA, rB = uB; if (bay) { if (bay.ua - uA > uB - bay.ub) rB = bay.ua - 0.08; else rA = bay.ub + 0.08; }
    S.glass = bay ? null : { u0: uA - 0.04, u1: uB + 0.04, v0: winV0, v1: winV1, d: gd - 0.01 };
    if (rB - rA > 0.35) {
    const uA = rA, uB = rB; // eslint-disable-line no-shadow
    const nLev = Math.max(2, Math.min(5, Math.round((rackTop - winV0 - 0.25) / rnd(0.44, 0.52))));
    const levs = []; for (let i = 0; i < nLev; i++) levs.push(winV0 + 0.28 + (rackTop - winV0 - 0.28) * i / Math.max(1, nLev - 1));
    // sill / display base board
    board(uA, uB, winV0 + 0.01, gd + 0.03, rd1 + 0.05, 0.03, woodC.map((x) => x * 1.1));
    const posts = Math.max(1, Math.round((uB - uA) / 1.0));
    for (const k of [0, posts]) { const u = uA + 0.03 + (uB - uA - 0.06) * k / posts; post(u, winV0, rackTop + 0.03, rd0, rd1, 0.03); } // end posts only (hidden by the frame): no grid look
    const glassShelves = chance(0.35);
    for (let i = 0; i < levs.length; i++) {
      const v = levs[i];
      if (glassShelves && i > 0) this.put(F, 'gshelf', (uA + uB) / 2, v - 0.006, (rd0 + rd1) / 2, { sx: uB - uA - 0.06, sy: 0.01, sz: rd1 - rd0, c0: srgb(70, 62, 50), lod: 'hi', cover: 0.35 });
      const cover = Math.pow(0.78, levs.length - 1 - i) * (glassShelves ? 1.3 : 1);
      if (!(glassShelves && i > 0)) board(uA + 0.01, uB - 0.01, v, rd0, rd1, 0.024, woodC, cover);
      const clear = i < levs.length - 1 ? levs[i + 1] - v - 0.04 : 0.34;
      scaledGoods(gsW, uA + 0.05, uB - 0.05, v, rd0, rd1 - rd0, cover, winMix, clear);
    }
    if (lit && (style.plainFront || chance(0.6))) { // table lamp with a glowing pleated shade on the top shelf of the window display
      const u = rnd(uA + 0.25, uB - 0.25), v = levs[levs.length - 1], dd = rd0 + 0.16, sc = rnd(1.0, 1.25);
      this.put(F, 'tlamp', u, v, dd, { s: sc, c0: srgb(255, 176, 100), c2: srgb(150, 110, 50), lod: 'hi' }); S.lamps.push({ p: P(u, v + 0.36 * sc, dd), w: 0.9 });
    }
    // bottom: on the display base, larger ceramics / jugs / stacked bowls, plus a few items right at the glass
    scaledGoods(gsW, uA + 0.06, uB - 0.06, winV0 + 0.025, gd + 0.06, 0.32, 0.65, dist < 4.6 ? nearLow : lowMix, Math.max(0.2, levs[0] - winV0 - 0.06));
    }

    // ---- interior: back wall shelving, side shelving, counter
    { // timber panelling on the side walls and the back wall (vertical boards, grain, lamp falloff), over the flat room shell
      const pc = pick([srgb(196, 140, 104), srgb(180, 128, 96), srgb(204, 150, 112), srgb(170, 124, 96)]), H0 = r.v0 - 0.02, H1 = r.v1 + 0.35, HM = (H0 + H1) / 2;
      for (const su of [r.u0 - 0.235, r.u1 + 0.235]) this.put(F, 'wall', su, HM, gd + bk / 2, { sx: 0.02, sy: H1 - H0, sz: bk - 0.06, c0: pc, c2: [Math.max(2, Math.round(bk / 0.75)), 1, rnd(0, 1)], lod: 'hi', cover: 0.22, flat: 1 });
      this.put(F, 'wall', (r.u0 + r.u1) / 2, HM, gd + bk - 0.02, { sx: r.u1 - r.u0 + 0.5, sy: H1 - H0, sz: 0.02, c0: pc, c2: [Math.max(2, Math.round((r.u1 - r.u0 + 0.5) / 0.8)), 0, rnd(0, 1)], lod: 'hi', cover: 0.18, flat: 1 });
      // dark timber skirting / dado rail on the back wall
      this.put(F, 'board', (r.u0 + r.u1) / 2, H0 + 0.45, gd + bk - 0.035, { sx: r.u1 - r.u0 + 0.5, sy: 0.9, sz: 0.02, c0: woodC.map((x) => x * 0.6), lod: 'hi', cover: 0.4 });
    }
    // postcard / print racks standing in the window of the souvenir shops (cards in wire pockets, facing the street)
    if (dist > 4.6 && uB - uA > 0.9 && chance(0.85)) {
      const n = uB - uA > 1.8 && chance(0.6) ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const w = rnd(0.42, 0.7), h = Math.min(winV1 - winV0 - 0.3, rnd(0.95, 1.4)); const cols = Math.max(3, Math.round(w / 0.14)), rows = Math.max(4, Math.round(h / 0.2));
        const u = n === 1 ? rnd(uA + w / 2 + 0.05, uB - w / 2 - 0.05) : (i ? uB - w / 2 - rnd(0.04, 0.2) : uA + w / 2 + rnd(0.04, 0.2));
        // turned towards the walker coming up the street (like a real spinner / easel rack), not flat to the glass
        const v0c = winV0 + rnd(0.12, 0.3); const pc0 = P(u, v0c, gd + 0.2); const fo = this.ctx.focus; const fc = fo && fo.length ? fo[Math.floor(fo.length / 2)] : null;
        let rot = rnd(-0.12, 0.12); if (fc) { let dy = Math.atan2(-(fc.x - pc0[0]), -(fc.z - pc0[2])) - yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; rot = Math.max(-0.95, Math.min(0.95, dy)) + rnd(-0.08, 0.08); }
        this.put(F, 'cards', u, v0c, gd + 0.05 + 0.5 * w * Math.abs(Math.sin(rot)), { sx: w, sy: h, sz: 0.03, rot, c0: pick([srgb(30, 30, 32), srgb(60, 56, 50), srgb(90, 84, 76)]), c2: [cols, rows, 0], cover: 0.6, flat: 1, lod: 'hi' });
      }
    }
    const dB = gd + bk - 0.05; // back wall
    const bU0 = r.u0 - 0.2, bU1 = r.u1 + 0.2;
    const bTop = r.v1 + 0.2; const nb = Math.round((bTop - r.v0 - 0.3) / rnd(0.36, 0.42));
    if (deep) for (let k = 0; k <= Math.round((bU1 - bU0) / 0.9); k++) post(bU0 + (bU1 - bU0) * k / Math.round((bU1 - bU0) / 0.9), r.v0, bTop, dB - 0.3, dB, 0.04);
    for (let i = 0; i <= nb && deep; i++) {
      const v = r.v0 + 0.3 + (bTop - r.v0 - 0.3) * i / nb;
      board(bU0, bU1, v, dB - 0.3, dB, 0.025, woodC, 0.3 + 0.3 * i / nb);
      if (i < nb) shelfGoods(bU0 + 0.03, bU1 - 0.03, v, dB - 0.28, 0.26, 0.35 + 0.35 * i / nb, mixF, (bTop - r.v0 - 0.3) / nb - 0.04);
    }
    // side walls: shelves along the depth (seen obliquely)
    for (const side of [0, 1]) {
      if (bk < 1.2 || !sides) break;
      const su = side ? r.u1 + 0.25 - 0.16 : r.u0 - 0.25 + 0.16;
      const sd0 = gd + 0.47, sd1 = dB - 0.03;
      if (sd1 - sd0 < 0.4) continue;
      for (let v = r.v0 + 0.35; v < r.v1 + 0.1; v += rnd(0.42, 0.5)) {
        this.put(F, 'board', su, v - 0.0125, (sd0 + sd1) / 2, { sx: 0.3, sy: 0.025, sz: sd1 - sd0, c0: woodC, lod: 'hi', cover: 0.8 });
        // goods along the depth: use a rotated local frame (u = depth)
        const G = { P: (uu, vv, dd) => P(su + (side ? -dd : dd), vv, uu), yaw: side ? Math.atan2(dirW[0], dirW[1]) : Math.atan2(-dirW[0], -dirW[1]), id, far: F.far, warm: F.warm, gs: 1.25 };
        this.put(F, 'board', su + (side ? -0.142 : 0.142), v - 0.037, (sd0 + sd1) / 2, { sx: 0.016, sy: 0.03, sz: sd1 - sd0, c0: woodC.map((x) => x * 0.8), lod: 'hi', cover: 0.7 });
        this._sideShelf(G, sd0 + 0.04, sd1 - 0.04, v, 0.24, 1.0, dist < 4.6 ? heroMix : mixF, rng);
      }
    }
    // counter with a few items (on the door side if any, else across the middle)
    if (bk > 1.6) {
      const cu0 = r.u0 + 0.2, cu1 = Math.min(r.u1 - 0.2, cu0 + rnd(1.0, 1.8)); const cd = gd + Math.min(bk - 0.9, rnd(1.0, 1.5));
      this.put(F, 'board', (cu0 + cu1) / 2, r.v0 + 0.45, cd, { sx: cu1 - cu0, sy: 0.9, sz: 0.5, c0: woodC.map((x) => x * 0.8), lod: 'hi' });
      this.put(F, 'board', (cu0 + cu1) / 2, r.v0 + 0.915, cd, { sx: cu1 - cu0 + 0.06, sy: 0.03, sz: 0.56, c0: woodC.map((x) => x * 1.15), lod: 'hi' });
      shelfGoods(cu0 + 0.1, cu1 - 0.1, r.v0 + 0.93, cd - 0.08, 0.26, 1.2, mixF, 0.3);
      // raised display tier at the back of the counter
      board(cu0 + 0.1, cu1 - 0.1, r.v0 + 1.2, cd + 0.1, cd + 0.28, 0.022, woodC, 1.1);
      for (const pu of [cu0 + 0.12, cu1 - 0.12]) this.put(F, 'board', pu, r.v0 + 1.06, cd + 0.19, { sx: 0.025, sy: 0.28, sz: 0.025, c0: woodC, lod: 'hi' });
      shelfGoods(cu0 + 0.12, cu1 - 0.12, r.v0 + 1.2, cd + 0.1, 0.18, 1.1, mixF, 0.3);
      if (lit) { // pendant over the counter, hanging low enough to be seen through the door glass
        const u = (cu0 + cu1) / 2, lv = Math.min(r.v1 - 0.12, r.v0 + 1.95);
        this.put(F, 'shade', u, lv, cd, { s: 1.25, c0: srgb(255, 214, 160), c2: pick([srgb(40, 38, 34), srgb(150, 120, 60), srgb(90, 30, 26)]), lod: 'hi' }); S.lamps.push({ p: P(u, lv - 0.04, cd), w: 1.2 });
      }
    }
    // lamps: pendants over the window rack / counter + ceiling spots near the glass
    const ceil = r.v1 + 0.35;
    // ceiling joists (dark oak) running from the front wall to the back, and a beam along the front
    { const jc = woodC.map((x) => x * 0.55); for (let u = r.u0 - 0.15; u < r.u1 + 0.2; u += rnd(0.42, 0.55)) this.put(F, 'board', u, ceil - 0.07, gd + bk / 2, { sx: 0.09, sy: 0.13, sz: bk, c0: jc, lod: 'hi', cover: 0.5 });
      this.put(F, 'board', (r.u0 + r.u1) / 2, ceil - 0.1, gd + 0.12, { sx: r.u1 - r.u0 + 0.5, sy: 0.2, sz: 0.2, c0: jc, lod: 'hi', cover: 0.6 }); }
    if (lit) {
      const nl = Math.max(1, Math.round((uB - uA) / 1.1));
      for (let i = 0; i < nl; i++) {
        const u = uA + (uB - uA) * (i + 0.5) / nl, d = gd + rnd(0.3, 0.6);
        const hang = Math.max(0.25, Math.min(ceil - r.v1 + 0.14, ceil - rackTop - 0.12)); // bottom just below the window head: visible from the street
        if (chance(0.55)) { this.put(F, 'shade', u, ceil - hang - 0.0, d, { sy: (hang + 0.12) / 0.9 > 1 ? 1 : 1, c0: srgb(255, 214, 160), c2: pick([srgb(30, 30, 30), srgb(150, 120, 60), srgb(60, 56, 50)]), glowFill: 1, lod: 'hi' }); S.lamps.push({ p: P(u, ceil - hang - 0.03, d), w: 1.0 }); }
        else { const sv = r.v1 - rnd(0.06, 0.14); this.put(F, 'spot', u, sv, d - 0.1, { sx: 1.7, sz: 1.7, c0: srgb(255, 226, 184), c2: pick([srgb(200, 196, 190), srgb(40, 38, 36), srgb(170, 140, 80)]), lod: 'hi' }); S.lamps.push({ p: P(u, sv - 0.03, d - 0.1), w: 0.9 }); }
      }
      // interior lamps over the back shelves
      for (let u = r.u0 + 0.4; u < r.u1 - 0.2; u += rnd(0.9, 1.3)) { const d = dB - 0.6; this.put(F, 'bulb', u, ceil - 0.03, d, { s: 1.5, c0: srgb(255, 220, 170), c2: srgb(200, 196, 190), lod: 'hi' }); S.lamps.push({ p: P(u, ceil - 0.06, d), w: 0.7 }); }
    }
    // hanging dried flower bunches from a rail near the glass
    if (chance(0.5)) for (let u = uA + 0.2; u < uB - 0.15; u += rnd(0.18, 0.35)) this.put(F, 'bunch', u, ceil - rnd(0.05, 0.12), gd + 0.12, { rot: rnd(0, 6.28), s: rnd(0.7, 1.1), c0: [0.7, 0.6, 0.55], cover: 0.4 });
    if (theme !== 'apoth' && !style.plainFront && chance(0.6)) { const tc = [srgb(150, 36, 32), srgb(36, 56, 110), srgb(200, 160, 60), srgb(60, 100, 70), srgb(30, 34, 60)];
      for (let u = uA + 0.2; u < uB - 0.2; u += rnd(0.3, 0.42)) { const h = rnd(0.34, 0.5); this.put(F, 'towel', u, r.v1 - 0.04 - h, gd + 0.07, { sx: rnd(0.2, 0.27), sy: h, sz: 0.012, rot: rnd(-0.25, 0.25), c0: srgb(226, 218, 200), c1: srgb(226, 218, 200), c2: pick(tc), cover: 0.55, flat: 1, lod: 'hi' }); } }
    if (lit && !style.plainFront && chance(0.7)) { // row of small bare filament bulbs hanging at the window head (warm sparkle seen from far down the street)
      const bv = Math.min(r.v1 - 0.16, rackTop + 0.3), sp = rnd(0.32, 0.5); for (let u = uA + rnd(0.12, 0.3); u < uB - 0.1; u += sp) { const dv = rnd(-0.07, 0.07); this.put(F, 'bulbS', u, bv + dv, gd + 0.09, { s: 1.5, c0: srgb(255, 190, 110), c2: srgb(30, 28, 26), lod: 'hi' }); if (chance(0.34)) S.lamps.push({ p: P(u, bv + dv, gd + 0.09), w: 0.22 }); } }
    S.shelfGoods = shelfGoods; S.mixF = mixF; S.board = board; S.woodC = woodC;
    return S;
  }

  // projecting bay window display (facade shopBay): three stepped boards with goods, lit by the bay lamp
  bay(S, { ua, ub, vr, vt, b }) {
    const rng = S.rng;
    for (let st = 0; st < 3; st++) {
      const sv = vr + 0.06 + st * 0.48, sd = b + 0.2 + st * 0.13; if (sv > vt - 0.2) break;
      S.board(ua + 0.06, ub - 0.06, sv, sd - 0.14, sd + 0.14, 0.024);
      S.shelfGoods(ua + 0.1, ub - 0.1, sv, sd - 0.12, 0.26, 0.85 + 0.15 * st, S.mixF, Math.min(0.42, vt - sv - 0.1));
    }
    if (S.lit) S.lamps.push({ p: S.P((ua + ub) / 2, vt - 0.3, b / 2), w: 1.2 });
    void rng;
    S.bayGlass = { ua, ub, vr, vt, b };
  }

  // shelf running along the depth on a side wall; G is a frame where u = depth
  _sideShelf(G, d0, d1, v, dep, cover, mixF, rng) {
    let dd = d0;
    while (dd < d1) {
      const k = mixF(); if (k === 'gap') { dd += rng.range(0.05, 0.2); continue; }
      const gs = G.gs || 1; const name = ['wine', 'burg', 'cider', 'calva', 'square', 'jam', 'apoth', 'apothT', 'jar', 'jarTall', 'jug', 'pitcher', 'bowlS', 'potPh', 'tin', 'tinTall', 'vial', 'flask'].includes(k) ? k : 'jar';
      const wd = gs * { calva: 0.07, square: 0.11, jam: 0.09, wine: 0.08, burg: 0.085, cider: 0.095, apoth: 0.095, apothT: 0.065, jar: 0.105, jarTall: 0.115, jug: 0.15, pitcher: 0.14, bowlS: 0.16, potPh: 0.115, tin: 0.16, tinTall: 0.09, vial: 0.035, flask: 0.12 }[name];
      const glassy = ['wine', 'burg', 'cider', 'calva', 'square', 'apoth', 'apothT', 'vial', 'flask'].includes(name);
      const c0 = name === 'wine' || name === 'burg' || name === 'cider' ? rng.pick(C.wineGlass) : glassy ? rng.pick(C.glass) : name === 'jar' || name === 'jarTall' || name === 'jam' ? rng.pick(C.content) : name.startsWith('tin') ? rng.pick(C.tin) : rng.pick(name === 'jug' ? C.glaze : C.delftW);
      this.put(G, name, dd + wd / 2, v, rng.range(-0.03, 0.03), { rot: rng.range(-0.4, 0.4) + (name === 'square' ? Math.PI / 4 : 0), c0, c1: name === 'bowlS' || name === 'pitcher' || name === 'potPh' ? rng.pick(C.delftB) : rng.pick(C.label), c2: rng.pick(C.cap), cover, lod: 'lo' });
      dd += wd + rng.range(0.0, 0.02);
    }
  }

  // dust / grime on the shop glass: multiply overlay just outside the pane (edges, bottom, streaks, smudges)
  _grime(group) {
    const pos = [], uv = [], sz = [], idx = []; let nv = 0;
    const quad = (A, B, Cc, D, w, h) => { for (const [p, t] of [[A, [0, 0]], [B, [1, 0]], [Cc, [1, 1]], [D, [0, 1]]]) { pos.push(...p); uv.push(...t); sz.push(w, h); } idx.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3); nv += 4; };
    for (const S of this.shops) {
      const g = S.glass; if (g) { const P = S.P; quad(P(g.u0, g.v0, g.d), P(g.u1, g.v0, g.d), P(g.u1, g.v1, g.d), P(g.u0, g.v1, g.d), g.u1 - g.u0, g.v1 - g.v0); }
    }
    if (!nv) return 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sz, 2)); geo.setIndex(idx);
    // shop glass: clean float glass (env + lantern reflections through the engine light loop, Fresnel-weighted) with a
    // lit diffuse layer of dust and grime (edges, bottom, streaks, haze) that catches the street light
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b6052, roughness: 0.05, metalness: 0, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uShopLit = VIL.uShopLit;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 aSize; varying vec2 vGUv; varying vec2 vGSz; varying vec3 vGW;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
vGUv = uv; vGSz = aSize; vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uShopLit; varying vec2 vGUv; varying vec2 vGSz; varying vec3 vGW; float sgGr;
` + NOISE_GLSL)
        .replace('#include <color_fragment>', `#include <color_fragment>
        { vec2 m = vGUv * vGSz; float e = min(min(m.x, vGSz.x - m.x), min(m.y, vGSz.y - m.y));
          float n1 = msm_vnoise(vGW.xz * 9.0 + vGW.y * 7.0), n2 = msm_vnoise(vec2((vGW.x + vGW.z) * 23.0, vGW.y * 3.0));
          float n3 = msm_vnoise(vec2((vGW.x - vGW.z) * 41.0, vGW.y * 37.0)), n4 = msm_vnoise(vGW.xz * 2.1 + vGW.y * 1.7);
          float edge = exp(-e / 0.05) * (0.55 + 0.45 * n1) + exp(-m.y / 0.14) * 0.5 * (0.5 + 0.5 * n2);
          float streak = smoothstep(0.6, 0.9, n2) * 0.1 * smoothstep(0.0, 0.5, 1.0 - vGUv.y);
          float haze = 0.045 + 0.05 * n4 + 0.03 * smoothstep(0.55, 0.8, n3);
          sgGr = clamp(edge * 0.55 + streak + haze, 0.0, 0.8); diffuseColor.a = sgGr; }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.04, 0.5, sgGr);`)
        .replace('#include <opaque_fragment>', `float sgF = 0.04 + 0.96 * pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 5.0);
        vec3 sgBack = vec3(1.0, 0.72, 0.45) * uShopLit * 34.0 * (0.6 + 0.4 * vGUv.y); // interior light scattered by the dust
        vec3 sgVeil = vec3(0.5, 0.57, 0.7) * uShopLit * 5.0 * (0.35 + 0.65 * msm_vnoise(vGW.xz * 1.3 + vGW.y * 0.9)) * (0.25 + 0.75 * vGUv.y * vGUv.y) * min(0.6 + 2.0 * sgF, 1.1); // dusk sky / street glow reflected in the pane
        float sgSt = smoothstep(0.58, 0.9, msm_vnoise(vec2((vGW.x + vGW.z) * 1.9, vGW.y * 0.3))) * (0.6 + 0.4 * msm_vnoise(vGW.xz * 11.0 + vGW.y * 13.0));
        sgVeil += vec3(1.0, 0.66, 0.36) * uShopLit * 8.0 * sgSt * min(0.35 + 3.0 * sgF, 1.0); // soft upright reflections of the lit fronts opposite
        gl_FragColor = vec4((totalDiffuse + sgBack * diffuseColor.rgb) * sgGr + totalSpecular * (1.0 - sgGr * 0.5) + sgVeil, sgGr + (1.0 - sgGr) * (0.16 + sgF * 0.6));`);
    };
    mat.customProgramCacheKey = () => 'shopglass8';
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'shopgoods-glass'; mesh.renderOrder = 1; group.add(mesh);
    // reflection of the lit street: one cube capture at the middle of the shot's camera path, taken on the first frame
    const F = this.ctx.focus; const fc = F && F.length ? F[Math.floor(F.length / 2)] : null;
    if (fc && !this.ctx.params?.sgNoRefl) {
      const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      const cam = new THREE.CubeCamera(0.2, 600, rt); cam.position.set(fc.x, fc.y, fc.z);
      mat.envMap = rt.texture; mat.envMapIntensity = 1.0;
      let done = false; const ctx = this.ctx;
      ctx.onUpdate(() => {
        if (done) return; done = true;
        const ao = ATMO.uMsmAOOn.value; ATMO.uMsmAOOn.value = 0; mesh.visible = false;
        cam.update(ctx.renderer, ctx.scene);
        mesh.visible = true; ATMO.uMsmAOOn.value = ao;
      });
    }
    return idx.length / 3;
  }

  // build instanced meshes, compute fills, allocate interior lights
  finish(group) {
    const THREEm = THREE; const ctx = this.ctx;
    const mat = makeMaterial();
    let tris = 0; const m4 = new THREEm.Matrix4(), q = new THREEm.Quaternion(), qt = new THREEm.Quaternion(), e = new THREEm.Euler();
    const fillOf = (it) => {
      const S = this.shops[it.shop]; if (!S.lit) return 0;
      let f = 12 * S.amb;
      for (const L of S.lamps) { const dx = it.p[0] - L.p[0], dy = it.p[1] + 0.1 - L.p[1], dz = it.p[2] - L.p[2]; const d2 = dx * dx + dy * dy + dz * dz; const cosd = Math.max(0.25, -dy / Math.sqrt(d2 + 1e-6)); f += 70 * L.w * cosd / (d2 + 0.12); }
      return f * it.cover * (1 - 0.22 * Math.min(1, Math.max(0, (S.dist - 5) / 6))); // distant windows: fewer items, keep the glow
    };
    for (const [, L] of this.items) {
      const geo = PROTOS[L.name](LODS[L.lod]).geometry();
      const N = L.list.length; if (!N) continue;
      const im = new THREEm.InstancedMesh(geo, mat, N);
      const a0 = new Float32Array(N * 3), a1 = new Float32Array(N * 3), a2 = new Float32Array(N * 3), af = new Float32Array(N * 2);
      L.list.forEach((it, i) => {
        q.setFromAxisAngle(new THREEm.Vector3(0, 1, 0), it.yaw);
        if (it.tilt) { e.set(it.tiltAx ? 0 : it.tilt, 0, it.tiltAx ? it.tilt : 0); qt.setFromEuler(e); q.multiply(qt); }
        m4.compose(new THREEm.Vector3(...it.p), q, new THREEm.Vector3(...it.s));
        im.setMatrixAt(i, m4);
        a0.set(it.c0, i * 3); a1.set(it.c1, i * 3); a2.set(it.c2, i * 3);
        const isGlow = L.name === 'bulbS' || L.name === 'shade' || L.name === 'bulb' || L.name === 'tlamp' || L.name === 'spot';
        af[i * 2] = isGlow ? (this.shops[it.shop].lit ? (L.name === 'tlamp' ? 46 : L.name === 'bulbS' ? 1100 : 600) : 0) : fillOf(it); af[i * 2 + 1] = it.seed + (BOTTLES.has(L.name) ? 2 : 0);
      });
      geo.setAttribute('aC0', new THREEm.InstancedBufferAttribute(a0, 3));
      geo.setAttribute('aC1', new THREEm.InstancedBufferAttribute(a1, 3));
      geo.setAttribute('aC2', new THREEm.InstancedBufferAttribute(a2, 3));
      geo.setAttribute('aFill', new THREEm.InstancedBufferAttribute(af, 2));
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox?.();
      im.castShadow = false; im.receiveShadow = true; im.frustumCulled = true; im.name = 'shopgoods-' + L.name + '-' + L.lod;
      group.add(im); tris += (geo.index.count / 3) * N; (this._tstat ||= []).push([L.name + '/' + L.lod, N, Math.round((geo.index.count / 3) * N / 1000)]);
    }
    tris += this._grime(group);
    // interior lights: lamps of the nearest lit shops
    const MAXL = +(ctx.params?.sgLights ?? 14);
    const cands = [];
    for (const S of this.shops) if (S.lit) for (const L of S.lamps) cands.push({ p: L.p, w: L.w, d: ctx.distToFocus(L.p[0], L.p[1], L.p[2]) });
    cands.sort((a, b) => a.d - b.d);
    const lights = [];
    for (const c of cands.slice(0, MAXL)) {
      if (c.d > 30) break;
      const h = addLight({ pos: c.p, color: [1.0, 0.62, 0.32], intensity: 0, range: 4.5, dir: [0, -1, 0], angle: 70, penumbra: 0.6 });
      lights.push({ h, base: 120 * c.w });
    }
    const apply = (tod) => {
      const night = tod.night ?? 0; const on = THREEm.MathUtils.smoothstep(night, 0.28, 0.6);
      const expo = ctx.registry.sun?.exposure; const k = expo ? Math.min(expo * 1e-5, 0.02) : 0.004 + 0.02 * night;
      const g = ctx.registry.village?.state?.gain ?? 1;
      for (const L of lights) L.h.setIntensity(L.base * (on * 0.6 + (1 - on) * 0.0) * k * g * (ctx.params?.sgL ? +ctx.params.sgL : 1));
    };
    ctx.onTod(apply); apply(ctx.tod);
    let n = 0; for (const [, L] of this.items) n += L.list.length;
    console.log('[shopgoods] ktris', (this._tstat || []).sort((a, b) => b[2] - a[2]).slice(0, 14).map((x) => x.join(':')).join(' '));
    for (const S of this.shops) if (S.dist < 14) console.log('[shopgoods] shop', S.id, S.theme, 'dist', S.dist.toFixed(1), 'lit', S.lit, 'lamps', S.lamps.length, 'glass', !!S.glass, 'bay', !!S.bayGlass);
    console.log(`[shopgoods] ${this.shops.length} shops, ${n} items, ${this.items.size} meshes, ${(tris / 1e6).toFixed(2)} Mtris, ${lights.length} lights`);
    ctx.stats.shopgoods_tris_M = +(tris / 1e6).toFixed(2);
    return tris;
  }
}
