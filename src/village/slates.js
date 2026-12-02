// Individual slates (roofs and slate-hung walls near the camera): overlapping rows, half bond, each slate tilted out at
// its lower edge, its own width, tone and twist, chipped corners now and then, lichen spots on roofs.
import { v3, srgb } from './mesh.js';

const TONES = [[0.27, 0.29, 0.33], [0.31, 0.32, 0.35], [0.24, 0.25, 0.28], [0.34, 0.33, 0.33], [0.29, 0.31, 0.36], [0.36, 0.36, 0.38], [0.30, 0.29, 0.29]];
export const SLATE_STATS = { n: 0, max: 160000 };

// origin O (3D, lower-left of the field), U unit along rows, V unit up the field, N outward normal.
// inside(u, v) -> bool decides where slates go. opts: { exp (row exposure), w (mean width), tint [r,g,b] (linear mult), lichen }
export function slateField(b, O, U, V, N, u0, u1, v0, v1, inside, rng, opts = {}) {
  const exp = opts.exp ?? 0.12, wm = opts.w ?? 0.24, tint = opts.tint ?? [1, 1, 1];
  const lichen = opts.lichen ?? 0;
  const P = (u, v, d) => [O[0] + U[0] * u + V[0] * v + N[0] * d, O[1] + U[1] * u + V[1] * v + N[1] * d, O[2] + U[2] * u + V[2] * v + N[2] * d];
  let row = 0;
  for (let v = v0; v < v1 && SLATE_STATS.n < SLATE_STATS.max; v += exp, row++) {
    let u = u0 - (row % 2 ? wm * 0.5 : 0) - rng.next() * 0.04;
    while (u < u1 && SLATE_STATS.n < SLATE_STATS.max) {
      const w = wm * rng.range(0.8, 1.2);
      const a = u + 0.004, c = u + w - 0.004; u += w;
      const um = (a + c) / 2;
      if (!inside(um, v + exp * 0.5) || !inside(Math.max(a, u0), v) || !inside(Math.min(c, u1), v)) continue;
      const aa = Math.max(a, u0), cc = Math.min(c, u1); if (cc - aa < 0.04) continue;
      const lift = rng.range(0.008, 0.02), twist = (rng.next() - 0.5) * 0.012;
      const top = v + exp * 1.6;
      // tone
      const t = TONES[Math.floor(rng.next() * TONES.length)]; const k = rng.range(0.85, 1.15);
      let col = t.map((x, i) => Math.pow(x * k, 2.2) * tint[i]);
      if (lichen > 0 && rng.chance(lichen)) col = rng.chance(0.6) ? [0.35, 0.29, 0.1].map((x) => x * rng.range(0.7, 1.1)) : [0.25, 0.26, 0.22];
      const bl = P(aa, v, lift + twist), br = P(cc, v, lift - twist), tr = P(cc, top, 0.002), tl = P(aa, top, 0.002);
      // chipped lower corner
      const chip = rng.chance(0.08);
      const n = v3.norm(v3.cross(v3.sub(br, bl), v3.sub(tl, bl)));
      const nn = v3.dot(n, N) < 0 ? v3.mul(n, -1) : n;
      const ids = [bl, br, tr, tl].map((p, i) => b.vert(i === 0 && chip ? v3.add(p, v3.mul(V, 0.03)) : p, nn, p[0] * 0.7 + p[2] * 0.3, p[1], i < 2 ? col : col.map((x) => x * 0.8)));
      const cr = v3.cross(v3.sub(br, bl), v3.sub(tl, bl));
      if (v3.dot(cr, N) >= 0) { b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]); } else { b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]); }
      // lower edge (thickness, dark shadow line)
      const bl0 = P(aa, v, 0), br0 = P(cc, v, 0);
      const e = [bl0, br0, br, bl].map((p) => b.vert(p, v3.mul(V, -1), 0, 0, col.map((x) => x * 0.45)));
      const ce = v3.cross(v3.sub(br0, bl0), v3.sub(bl, bl0));
      if (v3.dot(ce, V) <= 0) { b.tri(e[0], e[1], e[2]); b.tri(e[0], e[2], e[3]); } else { b.tri(e[0], e[2], e[1]); b.tri(e[0], e[3], e[2]); }
      SLATE_STATS.n++;
    }
  }
}
