// Street life without people: bunting and cables across the lanes, postcard racks, merchandise stands, flower pots,
// door canopies, benches, barrels, crates. Everything varied, kept clear of the camera positions.
import { v3, srgb, jit } from './mesh.js';
import { streetCorridors, SURFACE_LIFT } from './corridors.js';

const UP = [0, 1, 0];
const IRON = srgb(22, 22, 24);
const PENNANT = [srgb(235, 235, 230), srgb(200, 30, 35), srgb(30, 60, 150), srgb(240, 200, 40), srgb(30, 120, 70), srgb(240, 120, 30)];

export function buildClutter(ctx, B, facade) {
  const rng = ctx.rng('village-clutter');
  const C = streetCorridors(ctx.site);
  const clear = (p, r = 1.3) => ctx.distToFocus(p[0], p[1], p[2]) > r;
  const fabric = B.get('fabric'), metal = B.get('metal'), wood = B.get('wood'), plant = B.get('plant'), trim = B.get('trim'), slate = B.get('slate');
  const sag = (a, b, s, n, fn) => { let prev = null; for (let k = 0; k <= n; k++) { const t = k / n; const p = v3.lerp(a, b, t); p[1] -= s * 4 * t * (1 - t); if (prev) fn(prev, p, t); prev = p; } };
  // ---------------------------------------------------------------- bunting + cables across streets and lanes
  for (const c of C) {
    if (c.kind === 'steps') continue;
    const n = c.pts.length; if (n < 6) continue;
    const every = c.main ? rng.range(9, 14) : rng.range(12, 20);
    let next = rng.range(2, every);
    for (let i = 0; i < n; i++) {
      const s = i * 0.5; if (s < next) continue; next = s + every * rng.range(0.7, 1.3);
      const p = c.pts[i]; const nx = -c.tan[i][1], nz = c.tan[i][0];
      const wl = c.wl[i], wr = c.wr[i]; if (wl + wr > 7.5 || wl < 0.6 || wr < 0.6) continue;
      const det = ctx.detail(p[0], c.profile[i] + 4, p[1]); if (det < 0.12) continue;
      const y = c.profile[i] + rng.range(4.3, 5.6);
      const A = [p[0] - nx * wl, y + rng.range(-0.3, 0.3), p[1] - nz * wl], Bq = [p[0] + nx * wr, y + rng.range(-0.3, 0.3), p[1] + nz * wr];
      if (c.main || rng.chance(0.5)) {
        // bunting
        const L = v3.len(v3.sub(Bq, A)); const np = Math.max(3, Math.round(L / 0.32));
        const colors = rng.chance(0.4) ? [PENNANT[0], PENNANT[1], PENNANT[2]] : PENNANT;
        sag(A, Bq, rng.range(0.2, 0.45), np, (a, b, t) => {
          metal.cylinder(a, b, 0.004, 3, srgb(220, 220, 215), false);
          const col = jit(colors[Math.floor(rng.next() * colors.length)], rng, 0.05);
          const m = v3.lerp(a, b, 0.5); const tip = [m[0] + (rng.next() - 0.5) * 0.04, m[1] - rng.range(0.22, 0.3), m[2] + (rng.next() - 0.5) * 0.04];
          fabric.triangle(v3.lerp(a, b, 0.08), v3.lerp(a, b, 0.92), tip, col);
        });
      }
      // a few black cables (power / lighting) slightly lower or higher
      const nc = rng.int(0, 2);
      for (let k = 0; k < nc; k++) {
        const dy = rng.range(-0.8, 0.8); const A2 = v3.add(A, [0, dy, 0]), B2 = v3.add(Bq, [0, dy + rng.range(-0.3, 0.3), 0]);
        sag(A2, B2, rng.range(0.15, 0.5), 10, (a, b) => metal.cylinder(a, b, 0.009, 4, IRON, false));
      }
    }
  }
  // ---------------------------------------------------------------- shop clutter
  for (const S of facade.shops) {
    const det = ctx.detail(S.base[0], S.base[1], S.base[2]); if (det < 0.2) continue;
    const n = [S.n[0], 0, S.n[1]], d = [S.dir[0], 0, S.dir[1]];
    const g = S.base[1];
    const at = (u, out) => [S.base[0] + d[0] * u + n[0] * out, g, S.base[2] + d[2] * u + n[2] * out];
    const roll = rng.next();
    if (roll < 0.22) { // postcard rack
      const u = (rng.chance(0.5) ? -1 : 1) * (S.w / 2 - 0.35); const p = at(u, 0.45);
      if (!clear(p, 1.2)) continue;
      metal.cylinder(p, v3.add(p, [0, 1.45, 0]), 0.02, 6, srgb(60, 60, 62));
      metal.cylinder(p, v3.add(p, [0, 0.03, 0]), 0.22, 10, srgb(40, 40, 42));
      for (let tier = 0; tier < 4; tier++) {
        const y = 0.6 + tier * 0.22;
        for (let f = 0; f < 4; f++) {
          const a = (f / 4) * Math.PI * 2 + tier * 0.3; const ax = [Math.cos(a), 0, Math.sin(a)], az = [-Math.sin(a), 0, Math.cos(a)];
          for (let k = -1; k <= 1; k++) {
            const cp = v3.add(p, [ax[0] * 0.13 + az[0] * k * 0.11, y, ax[2] * 0.13 + az[2] * k * 0.11]);
            plant.box(cp, az, UP, ax, 0.05, 0.075, 0.004, v3.mul(rng.pick([srgb(70, 110, 150), srgb(170, 150, 120), srgb(60, 80, 110), srgb(190, 170, 140), srgb(110, 130, 160), srgb(140, 90, 70)]), 0.8));
          }
        }
      }
    } else if (roll < 0.55) { // merchandise table with crates / baskets
      const u = (rng.chance(0.5) ? -1 : 1) * Math.max(0, S.w / 2 - 0.7); const p = at(u, 0.5);
      if (!clear(p, 1.4)) continue;
      const tw = rng.range(0.45, 0.7), td = 0.3, th = rng.range(0.75, 0.9);
      wood.box(v3.add(p, [0, th, 0]), d, UP, n, tw, 0.02, td, srgb(120, 90, 60));
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) wood.box(v3.add(p, v3.add(v3.mul(d, a * (tw - 0.04)), [n[0] * b * (td - 0.04), th / 2, n[2] * b * (td - 0.04)])), d, UP, n, 0.02, th / 2, 0.02, srgb(100, 75, 50));
      for (let k = 0; k < rng.int(2, 4); k++) {
        const cu = (rng.next() - 0.5) * (tw * 1.5); const cp = v3.add(p, v3.add(v3.mul(d, cu), [0, th + 0.08, 0]));
        wood.box(cp, d, UP, n, 0.14, 0.06, 0.12, srgb(170, 130, 90));
        for (let j = 0; j < 6; j++) plant.box(v3.add(cp, [(rng.next() - 0.5) * 0.2, 0.08, (rng.next() - 0.5) * 0.15]), d, UP, n, 0.03, 0.025, 0.03, rng.pick([srgb(200, 40, 40), srgb(230, 200, 60), srgb(240, 240, 230), srgb(60, 120, 180), srgb(180, 120, 60)]));
      }
    } else if (roll < 0.85) { // flower pots
      for (let k = 0; k < rng.int(1, 3); k++) {
        const p = at((rng.next() - 0.5) * S.w, 0.3 + rng.next() * 0.2); if (!clear(p, 1.0)) continue;
        const r = rng.range(0.12, 0.2);
        trim.cylinder(p, v3.add(p, [0, r * 1.6, 0]), [r * 0.75, r], 10, jit(srgb(165, 85, 55), rng, 0.1), true);
        for (let j = 0; j < 7; j++) plant.box(v3.add(p, [(rng.next() - 0.5) * r * 1.6, r * 1.6 + rng.range(0.03, 0.2), (rng.next() - 0.5) * r * 1.6]), d, UP, n, 0.06, 0.05, 0.06, rng.chance(0.4) ? rng.pick([srgb(210, 40, 50), srgb(240, 230, 230), srgb(230, 120, 170)]) : srgb(50, 85, 38));
      }
    } else { // barrel or crates
      const p = at((rng.chance(0.5) ? -1 : 1) * (S.w / 2 + 0.2), 0.4); if (!clear(p, 1.2)) continue;
      if (rng.chance(0.5)) {
        const r = 0.28, h = 0.85;
        wood.cylinder(p, v3.add(p, [0, h, 0]), [r * 0.92, r * 0.92], 14, srgb(110, 80, 55), true);
        wood.cylinder(v3.add(p, [0, h * 0.25, 0]), v3.add(p, [0, h * 0.75, 0]), [r, r], 14, srgb(115, 85, 58), false);
        for (const t of [0.1, 0.35, 0.65, 0.9]) metal.cylinder(v3.add(p, [0, h * t - 0.02, 0]), v3.add(p, [0, h * t + 0.02, 0]), r * (t > 0.2 && t < 0.8 ? 1.01 : 0.94), 14, srgb(40, 38, 36), false);
      } else {
        for (let k = 0; k < rng.int(1, 3); k++) wood.box(v3.add(p, [0, 0.16 + k * 0.32, 0]), d, UP, n, rng.range(0.25, 0.32), 0.15, 0.2, jit(srgb(150, 115, 80), rng, 0.1));
      }
    }
  }
  // ---------------------------------------------------------------- door canopies, pots and benches near doors
  for (const D of facade.doors) {
    const det = ctx.detail(D.base[0], D.base[1], D.base[2]); if (det < 0.25) continue;
    const n = [D.n[0], 0, D.n[1]], d = [D.dir[0], 0, D.dir[1]];
    const r = D.r; const w = r.u1 - r.u0;
    const P = (u, v, out) => [D.base[0] + d[0] * u + n[0] * out, D.base[1] + v, D.base[2] + d[2] * u + n[2] * out];
    if (rng.chance(0.3)) { // small slate canopy on wooden brackets
      const y = r.v1 - r.v0 + 0.25, out = 0.75;
      const A0 = P(-w / 2 - 0.25, y + 0.35, 0.02), A1 = P(w / 2 + 0.25, y + 0.35, 0.02), F1 = P(w / 2 + 0.25, y, out), F0 = P(-w / 2 - 0.25, y, out);
      slate.quadToward(F0, F1, A1, A0, v3.add(UP, n), D.H.style.slateTint, [[0, 0], [w + 0.5, 0], [w + 0.5, 0.85], [0, 0.85]]);
      for (const s of [-1, 1]) wood.beam(P(s * (w / 2 + 0.15), y - 0.4, 0), P(s * (w / 2 + 0.15), y - 0.02, out - 0.05), d, 0.06, 0.06, srgb(70, 50, 36));
    }
    if (rng.chance(0.3)) {
      const p = P((rng.chance(0.5) ? -1 : 1) * (w / 2 + 0.3), 0, 0.25); if (clear(p, 1.0)) {
        const rr = rng.range(0.14, 0.22);
        trim.cylinder(p, v3.add(p, [0, rr * 1.5, 0]), [rr * 0.7, rr], 10, jit(srgb(160, 82, 52), rng, 0.1), true);
        for (let j = 0; j < 8; j++) plant.box(v3.add(p, [(rng.next() - 0.5) * rr * 1.5, rr * 1.5 + rng.range(0.03, 0.3), (rng.next() - 0.5) * rr * 1.5]), d, UP, n, 0.06, 0.06, 0.06, rng.chance(0.3) ? rng.pick([srgb(200, 50, 60), srgb(245, 240, 240)]) : srgb(45, 80, 35));
      }
    }
  }
  // benches on wider lanes
  for (const c of C) {
    if (c.kind === 'steps') continue;
    for (let i = 4; i < c.pts.length - 4; i += 37) {
      if (c.wl[i] + c.wr[i] < 3.2 || !rng.chance(0.5)) continue;
      const p0 = c.pts[i]; const nx = -c.tan[i][1], nz = c.tan[i][0]; const side = rng.chance(0.5) ? 1 : -1; const off = (side > 0 ? c.wr[i] : c.wl[i]) - 0.35;
      const p = [p0[0] + nx * side * off, c.profile[i] + SURFACE_LIFT, p0[1] + nz * side * off];
      if (ctx.detail(p[0], p[1], p[2]) < 0.25 || !clear(p, 1.5)) continue;
      const t = [c.tan[i][0], 0, c.tan[i][1]], nn = [nx * side, 0, nz * side];
      for (let k = 0; k < 4; k++) wood.box(v3.add(p, [0, 0.45, 0]).map((v, j) => v + nn[j] * (-0.18 + k * 0.1)), t, UP, nn, 0.75, 0.018, 0.04, srgb(120, 85, 55));
      for (let k = 0; k < 2; k++) wood.box(v3.add(p, [0, 0.7 + k * 0.12, 0]).map((v, j) => v + nn[j] * 0.22), t, UP, nn, 0.75, 0.04, 0.015, srgb(120, 85, 55));
      for (const s of [-1, 1]) metal.box(v3.add(p, v3.add(v3.mul(t, s * 0.6), [0, 0.22, 0])), t, UP, nn, 0.025, 0.22, 0.22, IRON);
    }
  }
}
