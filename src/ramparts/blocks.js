// Geometric masonry near the camera: individual granite blocks with irregular sizes, rounded (two-step bevelled)
// weathered arrises, uneven faces and deep joints, laid on a recessed dark mortar bed (stone kind MORTAR).
// A face is described by a mapper (s, y) -> { p:[x,y,z], n:[nx,ny,nz] } over s in [s0, s1], y in [yLo(s), yHi(s)].
import { K } from './stone.js';

const STATS = { blocks: 0, max: 70000 };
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
  const kind = o.kind ?? K.MONO;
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
      const split = rng.next() < 0.18 && hi - lo > 0.3;
      const parts = split ? [[lo, (lo + hi) / 2], [(lo + hi) / 2, hi]] : [[lo, hi]];
      for (const [ya, yb] of parts) {
        const C = map(sc, (ya + yb) / 2); if (!near(C.p)) continue;
        stone(gb, map, sa, sb, ya, yb, rng, kind, o);
      }
    }
    y += rh;
  }
}

function stone(gb, map, sa, sb, ya, yb, rng, kind, o) {
  STATS.blocks++;
  const gap = 0.007 + rng.next() * 0.008;                   // half joint width
  const d = (o.proud ?? 0.025) + rng.next() * 0.035;         // how far the face stands out of the mortar bed
  const bev = 0.018 + rng.next() * 0.035;                    // weathered arris
  const sc = (sa + sb) / 2, yc = (ya + yb) / 2;
  const C = map(sc, yc); const N = C.n;
  const seed = rng.next() * 1000;
  const S = [kind, seed, o.yTop ?? yb + 3, o.yBase ?? ya - 3];
  // corners in face coordinates (s, y), each jittered so no stone is a perfect rectangle
  const j = () => (rng.next() - 0.5) * 0.02;
  const cs = [[sa + gap + j(), ya + gap + j()], [sb - gap + j(), ya + gap + j()], [sb - gap + j(), yb - gap + j()], [sa + gap + j(), yb - gap + j()]];
  const at = (s, y, off) => { const m = map(s, y); return [m.p[0] + m.n[0] * off, m.p[1] + m.n[1] * off, m.p[2] + m.n[2] * off]; };
  const inset = (k, t) => { const p = cs[k]; return [lerp(p[0], sc, t), lerp(p[1], yc, t)]; };
  const wS = sb - sa, hY = yb - ya; const rel = Math.min(wS, hY);
  const t1 = Math.min(0.45, bev * 0.45 / rel), t2 = Math.min(0.48, bev / rel);
  const dz = [0, 1, 2, 3].map(() => d + (rng.next() - 0.5) * 0.016); // uneven face
  const r0 = cs.map((p) => at(p[0], p[1], -0.015));
  const r1 = [0, 1, 2, 3].map((k) => { const q = inset(k, t1); return at(q[0], q[1], dz[k] - bev * 0.45); });
  const r2 = [0, 1, 2, 3].map((k) => { const q = inset(k, t2); return at(q[0], q[1], dz[k]); });
  // slight central bulge (pillowed face)
  const ctr = at(sc + (rng.next() - 0.5) * 0.05, yc + (rng.next() - 0.5) * 0.04, d + 0.006 + rng.next() * 0.012);
  const side = (k) => { const a = cs[k], b = cs[(k + 1) % 4]; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const P = at(m[0], m[1], 0), Q = at(sc, yc, 0); return [P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]]; };
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4; const sd = side(k);
    const out1 = [sd[0] + N[0] * 0.02, sd[1] + N[1] * 0.02, sd[2] + N[2] * 0.02];
    triOut(gb, r0[k], r0[k2], r1[k2], out1, S); triOut(gb, r0[k], r1[k2], r1[k], out1, S);
    const out2 = [sd[0] * 0.5 + N[0] * 0.1, sd[1] * 0.5 + N[1] * 0.1, sd[2] * 0.5 + N[2] * 0.1];
    triOut(gb, r1[k], r1[k2], r2[k2], out2, S); triOut(gb, r1[k], r2[k2], r2[k], out2, S);
    triOut(gb, r2[k], r2[k2], ctr, N, S);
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
