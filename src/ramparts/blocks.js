// Geometric masonry near the camera: individual granite blocks with irregular sizes, rounded (two-step bevelled)
// weathered arrises, uneven faces and deep joints, laid on a recessed dark mortar bed (stone kind MORTAR).
// A face is described by a mapper (s, y) -> { p:[x,y,z], n:[nx,ny,nz] } over s in [s0, s1], y in [yLo(s), yHi(s)].
import { K } from './stone.js';

const STATS = { blocks: 0, max: 60000, dist: null };
export function blockStats() { return STATS; }

function triOut(gb, a, b, c, out, s) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (cr[0] * out[0] + cr[1] * out[1] + cr[2] * out[2] >= 0) gb.tri(a, b, c, s); else gb.tri(a, c, b, s);
}
const lerp = (a, b, t) => a + (b - a) * t;

// courses: rows of varied height; stones of varied width; some split; returns nothing, writes into gb
export function blockFace(gb, map, s0, s1, yLo, yHi, rng, near, o = {}) {
  if (s1 - s0 < 0.15) return;
  const kind = o.kind ?? K.BLOCK;
  const hMin = o.hMin ?? 0.2, hMax = o.hMax ?? 0.5, wMin = o.wMin ?? 0.25, wMax = o.wMax ?? 0.75;
  let ymin = Infinity, ymax = -Infinity;
  for (let s = s0; s <= s1 + 1e-6; s += Math.max(0.25, (s1 - s0) / 8)) { ymin = Math.min(ymin, yLo(Math.min(s, s1))); ymax = Math.max(ymax, yHi(Math.min(s, s1))); }
  // global course grid in absolute y so neighbouring faces line up roughly
  let y = Math.floor(ymin / 0.3) * 0.3;
  while (y < ymax && STATS.blocks < STATS.max) {
    const rh = lerp(hMin, hMax, Math.pow(rng.next(), 1.4));
    let s = s0 - rng.next() * wMax;
    while (s < s1 && STATS.blocks < STATS.max) {
      const w = lerp(wMin, wMax, Math.pow(rng.next(), 1.2)) * (rh > 0.4 ? 1.25 : 1);
      const sa = Math.max(s, s0), sb = Math.min(s + w, s1); s += w;
      if (sb - sa < 0.08) continue;
      const sc = (sa + sb) / 2;
      const lo = Math.max(y, yLo(sc)), hi = Math.min(y + rh, yHi(sc));
      if (hi - lo < 0.08) continue;
      const split = rng.next() < (o.split ?? 0.18) && hi - lo > 0.3;
      const parts = split ? [[lo, (lo + hi) / 2], [(lo + hi) / 2, hi]] : [[lo, hi]];
      for (const [ya, yb] of parts) {
        const C = map(sc, (ya + yb) / 2); if (!near(C.p)) continue;
        stone(gb, map, sa, sb, ya, yb, rng, kind, o);
      }
    }
    y += rh;
  }
}

export function setStoneDistance(fn) { STATS.dist = fn; }
// One weathered granite block as a pillowed height field over its face: rounded arrises (rounded-rect SDF), sunken
// chipped corners, pitted uneven face; the border sinks into the recessed mortar bed. Smooth normals.
export function stone(gb, map, sa, sb, ya, yb, rng, kind, o) {
  STATS.blocks++;
  const T = o.tight ? 0.45 : 1;                                       // tight: flat-faced ashlar with thin joints (gate front, F04)
  const gap = (0.004 + rng.next() * 0.007) * (o.tight ? 0.6 : 1);                            // half joint width
  const d = ((o.proud ?? 0.025) * 0.7 + 0.012 + rng.next() * 0.022) * (o.tight ? 0.62 : 1);           // face height above the mortar bed
  const rad = (0.018 + rng.next() * 0.03) * T;                              // weathered arris radius
  const s0 = sa + gap, s1 = sb - gap, y0 = ya + gap, y1 = yb - gap;
  const sc = (s0 + s1) / 2, yc = (y0 + y1) / 2, hw = (s1 - s0) / 2, hh = (y1 - y0) / 2;
  if (hw < 0.03 || hh < 0.03) return;
  const C = map(sc, yc); const N = C.n;
  const dist = STATS.dist ? STATS.dist(C.p) : 0;
  const fine = dist < 9;
  const nx = fine ? Math.max(4, Math.min(9, Math.round(hw * 2 / 0.07))) : 3, ny = fine ? Math.max(3, Math.min(7, Math.round(hh * 2 / 0.07))) : 2;
  const seed = rng.next() * 1000;
  const S = [kind, seed, o.yTop ?? yb + 3, o.yBase ?? ya - 3];
  const dome = !!o.dome;
  const r = dome ? Math.min(hw, hh) * 0.45 : Math.min(rad, hw * 0.9, hh * 0.9);
  const dd = dome ? 0.009 + rng.next() * 0.01 : d;
  const chip = [0, 1, 2, 3].map(() => (rng.next() < 0.35 ? 0.03 + rng.next() * 0.05 : 0));   // broken corners
  const tiltS = (rng.next() - 0.5) * 0.012, tiltY = (rng.next() - 0.5) * 0.012;
  const P = [], H = [];
  for (let j = 0; j <= ny; j++) {
    const row = [];
    for (let i = 0; i <= nx; i++) {
      const a = -1 + 2 * i / nx, b = -1 + 2 * j / ny;
      // edge rows exactly on the border, inner rows bunched toward the arris for a smooth rounding
      const ea = Math.sign(a) * Math.pow(Math.abs(a), 0.6), eb = Math.sign(b) * Math.pow(Math.abs(b), 0.6);
      const ls = ea * hw, ly = eb * hh;
      const qx = Math.abs(ls) - (hw - r), qy = Math.abs(ly) - (hh - r);
      const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      const e = -sdf;
      let h = e <= 0 ? -0.01 : -0.01 + (dd + 0.01) * Math.sqrt(1 - Math.pow(1 - Math.min(e / r, 1), 2));
      // corner chips
      const ci = (ls < 0 ? 0 : 1) + (ly < 0 ? 0 : 2); const cd = Math.hypot(hw - Math.abs(ls), hh - Math.abs(ly));
      if (!dome && chip[ci] > 0 && cd < chip[ci] * 2.2) h = Math.min(h, -0.01 + (d * 0.4) * (cd / (chip[ci] * 2.2)));
      // pitted, uneven face + slight tilt
      if (e > r * 0.5) h += (rng.next() - 0.5) * 0.008 + ls * tiltS + ly * tiltY;
      row.push([sc + ls, yc + ly]); H.push(h);
    }
    P.push(row);
  }
  const V3 = []; let k = 0;
  for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= nx; i++) { const q = P[j][i]; const m = map(q[0], q[1]); const h = H[k++]; row.push([m.p[0] + m.n[0] * h, m.p[1] + m.n[1] * h, m.p[2] + m.n[2] * h]); } V3.push(row); }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const NR = [];
  for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= nx; i++) {
    const du = sub(V3[j][Math.min(nx, i + 1)], V3[j][Math.max(0, i - 1)]), dv = sub(V3[Math.min(ny, j + 1)][i], V3[Math.max(0, j - 1)][i]);
    let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((x) => x / l);
    if (n[0] * N[0] + n[1] * N[1] + n[2] * N[2] < 0) n = n.map((x) => -x);
    row.push(n); } NR.push(row); }
  const uvOf = (p) => { if (Math.abs(N[1]) > 0.7) return [p[0], p[2]]; let tx = -N[2], tz = N[0]; const l = Math.hypot(tx, tz) || 1; return [(p[0] * tx + p[2] * tz) / l, p[1]]; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = V3[j][i], b = V3[j][i + 1], c = V3[j + 1][i + 1], dd = V3[j + 1][i];
    const na = NR[j][i], nb = NR[j][i + 1], nc = NR[j + 1][i + 1], nd = NR[j + 1][i];
    const e1 = sub(b, a), e2 = sub(c, a); const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * N[0] + cr[1] * N[1] + cr[2] * N[2] >= 0) { gb.tri(a, b, c, S, na, nb, nc, uvOf(a), uvOf(b), uvOf(c)); gb.tri(a, c, dd, S, na, nc, nd, uvOf(a), uvOf(c), uvOf(dd)); }
    else { gb.tri(a, c, b, S, na, nc, nb, uvOf(a), uvOf(c), uvOf(b)); gb.tri(a, dd, c, S, na, nd, nc, uvOf(a), uvOf(dd), uvOf(c)); }
  }
}

// planar rectangle mapper: origin o (bottom-left at s=0), horizontal unit u, outward normal n (horizontal)
export function planeMap(o, u, n) {
  return (s, y) => ({ p: [o[0] + u[0] * s, y, o[2] + u[2] * s], n });
}
// cover the 4 vertical faces of an oriented box (same parameters as GB.box) with stones
export function blockBox(gb, c, ax, az, hx, hy, hz, rng, near, o = {}, faces = 'fklr') {
  const nx = -az, nz = ax; const y0 = c[1] - hy, y1 = c[1] + hy;
  const F = [];
  if (faces.includes('f')) F.push({ o: [c[0] - ax * hx + nx * hz, 0, c[2] - az * hx + nz * hz], u: [ax, 0, az], n: [nx, 0, nz], L: 2 * hx });
  if (faces.includes('k')) F.push({ o: [c[0] + ax * hx - nx * hz, 0, c[2] + az * hx - nz * hz], u: [-ax, 0, -az], n: [-nx, 0, -nz], L: 2 * hx });
  if (faces.includes('r')) F.push({ o: [c[0] + ax * hx + nx * hz, 0, c[2] + az * hx + nz * hz], u: [-nx, 0, -nz], n: [ax, 0, az], L: 2 * hz });
  if (faces.includes('l')) F.push({ o: [c[0] - ax * hx - nx * hz, 0, c[2] - az * hx - nz * hz], u: [nx, 0, nz], n: [-ax, 0, -az], L: 2 * hz });
  for (const f of F) blockFace(gb, planeMap(f.o, f.u, f.n), 0, f.L, () => y0, () => y1, rng, near, o);
}
