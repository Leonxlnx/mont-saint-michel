// Street life without people: bunting and cables across the lanes, postcard racks, merchandise stands, flower pots,
// door canopies, benches, barrels, crates. Everything varied, kept clear of the camera positions.
import { VIL } from './materials.js';
import { v3, srgb, jit } from './mesh.js';
import { streetCorridors, SURFACE_LIFT, makeStreetSurface } from './corridors.js';

const UP = [0, 1, 0];
const IRON = srgb(22, 22, 24);
const PENNANT = [srgb(235, 235, 230), srgb(200, 30, 35), srgb(30, 60, 150), srgb(240, 200, 40), srgb(30, 120, 70), srgb(240, 120, 30)];

// hand-placed props for the film shot F05 (barrel by the near-left window, bench + planter on the right, as in its target)
function f05Props(ctx, B) {
  const surf = makeStreetSurface(ctx.site); const hAt0 = ctx.registry.terrain?.heightAt || ((x, z) => ctx.site.groundAt(x, z));
  const hAt = (x, z) => { const v = surf(x, z); return v === null ? hAt0(x, z) : v + 0.04 - SURFACE_LIFT; };
  const rng = ctx.rng('f05-props'); const wood = B.get('wood'), metal = B.get('metal'), plant = B.get('plant'), trim = B.get('trim');
  const C = [88.6, 97.4], F = [0.6, -0.8], R = [0.8, 0.6];
  const at = (fw, rt) => { const x = C[0] + F[0] * fw + R[0] * rt, z = C[1] + F[1] * fw + R[1] * rt; return [x, hAt(x, z) + SURFACE_LIFT + 0.03, z]; };
  const fd = [F[0], 0, F[1]], rd = [R[0], 0, R[1]];
  { // oak barrel: bulged staves, iron hoops
    const p = at(5.1, -2.4); const h = 0.98, r = 0.34, ns = 22;
    for (let k = 0; k < ns; k++) { const a0 = (k / ns) * Math.PI * 2, a1 = ((k + 1) / ns) * Math.PI * 2; const c = v3.mul(jit(srgb(92, 64, 42), rng, 0.15), 1);
      for (let j = 0; j < 6; j++) { const y0 = j / 6, y1 = (j + 1) / 6; const rr = (y) => r * (0.86 + 0.14 * Math.sin(Math.PI * y));
        const q = (a, y) => [p[0] + Math.cos(a) * rr(y), p[1] + y * h, p[2] + Math.sin(a) * rr(y)];
        wood.quadToward(q(a0, y0), q(a1 - 0.012, y0), q(a1 - 0.012, y1), q(a0, y1), [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], c, null); } }
    wood.cylinder(v3.add(p, [0, h - 0.04, 0]), v3.add(p, [0, h - 0.035, 0]), r * 0.85, 20, srgb(70, 50, 34), true);
    for (const t of [0.08, 0.3, 0.7, 0.92]) metal.cylinder(v3.add(p, [0, h * t - 0.025, 0]), v3.add(p, [0, h * t + 0.025, 0]), r * (0.87 + 0.14 * Math.sin(Math.PI * t)) + 0.006, 22, srgb(34, 32, 30), false);
  }
  { // bench along the right wall: thick worn planks on squat legs
    const p = at(6.6, 1.0); const L = 0.8;
    for (let k = 0; k < 2; k++) wood.box(v3.add(p, v3.add(v3.mul(rd, -0.1 + k * 0.17), [0, 0.46, 0])), fd, UP, rd, L, 0.035, 0.08, jit(srgb(112, 84, 58), rng, 0.08));
    for (const s of [-1, 1]) for (const t of [-1, 1]) wood.box(v3.add(p, v3.add(v3.add(v3.mul(fd, s * (L - 0.15)), v3.mul(rd, t * 0.12)), [0, 0.22, 0])), fd, UP, rd, 0.035, 0.22, 0.035, srgb(86, 62, 42));
    for (const s of [-1, 1]) wood.box(v3.add(p, v3.add(v3.mul(fd, s * (L - 0.15)), [0, 0.15, 0])), fd, UP, rd, 0.03, 0.025, 0.14, srgb(86, 62, 42));
  }
  for (const [bx, by, bz] of [[90.11, 12.0, 90.97], [92.02, 11.6, 88.66]]) { // hanging flower baskets on iron brackets from the left facades
    const c = [bx, by, bz]; const wallP = v3.add(c, v3.mul(rd, -1.1));
    metal.beam(v3.add(wallP, [0, 0.55, 0]), v3.add(c, [0, 0.55, 0]), UP, 0.02, 0.03, srgb(24, 24, 26));
    metal.beam(v3.add(wallP, [0, 0.1, 0]), v3.add(c, [0, 0.5, 0]), UP, 0.015, 0.015, srgb(24, 24, 26));
    for (const a of [0, 2.1, 4.2]) metal.beam(v3.add(c, [0, 0.55, 0]), v3.add(c, [Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2]), UP, 0.006, 0.006, srgb(24, 24, 26));
    wood.cylinder(v3.add(c, [0, -0.15, 0]), v3.add(c, [0, 0.05, 0]), [0.08, 0.24], 12, srgb(70, 60, 40), true);
    for (let j = 0; j < 90; j++) { const a = rng.range(0, 6.28), rr = rng.range(0.05, 0.3), y = rng.range(0.0, 0.22) * (1 - rr * 1.5);
      const fl = rng.chance(0.45); const col = fl ? rng.pick([srgb(190, 60, 120), srgb(220, 120, 170), srgb(235, 230, 230), srgb(170, 40, 90)]) : jit(srgb(50, 82, 36), rng, 0.25);
      plant.box(v3.add(c, [Math.cos(a) * rr, 0.05 + y, Math.sin(a) * rr]), fd, UP, rd, fl ? 0.035 : 0.05, fl ? 0.03 : 0.035, fl ? 0.035 : 0.05, col); }
    for (let j = 0; j < 14; j++) { const a = rng.range(0, 6.28); let p = v3.add(c, [Math.cos(a) * 0.22, 0.0, Math.sin(a) * 0.22]); const L = rng.range(0.25, 0.7);
      for (let k = 0; k < 5; k++) { const q = v3.add(p, [Math.cos(a) * 0.03, -L / 5, Math.sin(a) * 0.03]); plant.beam(p, q, rd, 0.04, 0.03, jit(srgb(44, 74, 32), rng, 0.2)); p = q; } }
  }
  { // hanging red banner with a white cross on an iron arm from the left facade
    const c = [93.31, 12.4, 87.13]; const wallP = v3.add(c, v3.mul(rd, -1.3)); const IR = srgb(24, 24, 26);
    metal.beam(wallP, v3.add(c, v3.mul(rd, 0.35)), UP, 0.025, 0.035, IR);
    metal.beam(v3.add(wallP, [0, -0.5, 0]), v3.add(c, v3.mul(rd, -0.3)), UP, 0.015, 0.015, IR);
    const bw = 0.32, bh = 0.62; const A0 = v3.add(c, v3.mul(rd, -bw)), A1 = v3.add(c, v3.mul(rd, bw));
    const red = srgb(120, 22, 24), wh = srgb(225, 220, 205);
    const pts = (u, v) => v3.add(v3.lerp(A0, A1, u), [0, -0.03 - v * bh, 0]);
    for (const s2 of [-1, 1]) { const off = v3.mul(fd, s2 * 0.006);
      const Q = (u0, v0, u1, v1, col, dz = 0) => { const o2 = v3.mul(fd, s2 * (0.006 + dz)); B.get('fabric').quadToward(v3.add(pts(u0, v0), o2), v3.add(pts(u1, v0), o2), v3.add(pts(u1, v1), o2), v3.add(pts(u0, v1), o2), v3.mul(fd, s2), col, null); };
      Q(0, 0, 1, 0.85, red); B.get('fabric').quadToward(v3.add(pts(0, 0.85), off), v3.add(pts(1, 0.85), off), v3.add(pts(0.5, 1), off), v3.add(pts(0.5, 1), off), v3.mul(fd, s2), red, null);
      Q(0.42, 0.15, 0.58, 0.72, wh, 0.002); Q(0.2, 0.3, 0.8, 0.42, wh, 0.002); }
  }
  for (const [fw, rt, rot] of [[6.7, -2.25, 0.1], [9.6, -2.3, -0.15]]) { // small worn wooden display tables along the left shops
    const p = at(fw, rt); const a = Math.atan2(fd[2], fd[0]) + rot; const ax = [Math.cos(a), 0, Math.sin(a)], az = [-Math.sin(a), 0, Math.cos(a)];
    const tw = 0.42, td = 0.28, th = 0.72; const wc = jit(srgb(118, 88, 60), rng, 0.08);
    wood.box(v3.add(p, [0, th, 0]), ax, UP, az, tw, 0.025, td, wc);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) wood.box(v3.add(p, v3.add(v3.add(v3.mul(ax, sx * (tw - 0.05)), v3.mul(az, sz * (td - 0.05))), [0, th / 2, 0])), ax, UP, az, 0.025, th / 2, 0.025, v3.mul(wc, 0.85));
    wood.box(v3.add(p, [0, 0.18, 0]), ax, UP, az, tw - 0.05, 0.015, td - 0.05, v3.mul(wc, 0.8));
    for (let k = 0; k < 5; k++) { const q = v3.add(p, v3.add(v3.mul(ax, rng.range(-0.3, 0.3)), v3.add(v3.mul(az, rng.range(-0.15, 0.15)), [0, th + 0.025, 0]))); const r0 = rng.range(0.03, 0.06);
      trim.cylinder(q, v3.add(q, [0, rng.range(0.06, 0.18), 0]), [r0, r0 * 0.8], 10, rng.pick([srgb(200, 190, 170), srgb(150, 110, 60), srgb(90, 105, 150)]), true); }
  }
  { // terracotta planter with a small shrub
    const p = at(5.5, 1.15); const r = 0.2;
    trim.cylinder(p, v3.add(p, [0, 0.42, 0]), [r * 0.75, r], 14, srgb(150, 78, 50), true);
    trim.cylinder(v3.add(p, [0, 0.38, 0]), v3.add(p, [0, 0.45, 0]), [r + 0.02, r + 0.02], 14, srgb(160, 84, 54), true);
    for (let k = 0; k < 7; k++) { const a0 = rng.range(0, 6.28); plant.beam(v3.add(p, [0, 0.42, 0]), v3.add(p, [Math.cos(a0) * 0.12, rng.range(0.7, 0.9), Math.sin(a0) * 0.12]), UP, 0.012, 0.012, srgb(60, 48, 34)); }
    for (let j = 0; j < 160; j++) { const a = rng.range(0, 6.28), rr = 0.2 * Math.sqrt(rng.next()), y = 0.5 + rng.range(0, 0.42) * (1 - rr * 2.2);
      const t = rng.range(0, 6.28), tl = rng.range(-0.6, 0.6); const ax = [Math.cos(t), tl, Math.sin(t)], az = [-Math.sin(t), 0, Math.cos(t)]; const ay = v3.norm(v3.cross(az, ax));
      plant.box(v3.add(p, [Math.cos(a) * rr, y, Math.sin(a) * rr]), v3.norm(ax), ay, az, 0.03, 0.004, 0.012, jit(srgb(70, 86, 52), rng, 0.25)); }
  }
}

export function buildClutter(ctx, B, facade) {
  VIL.uSpill.value = ctx.params?.shot === 'F05' ? 170 : 0; // warm practical spill on the mid-distance lane (target F05)
  if (ctx.params?.shot === 'F05') { f05Props(ctx, B);
    // the big lantern hanging mid-lane in the target (left facades, ~16 m up the street)
    const C = [88.6, 97.4], F = [0.6, -0.8], R = [0.8, 0.6]; const fw = 12, rt = -2.45;
    facade.lanterns.push({ x: C[0] + F[0] * fw + R[0] * rt, z: C[1] + F[1] * fw + R[1] * rt, y: 12.0, o: R, dir: F, off: 0, H: null }); }
  const rng = ctx.rng('village-clutter');
  const C = streetCorridors(ctx.site);
  const clear = (p, r = 1.3) => ctx.distToFocus(p[0], p[1], p[2]) > r;
  const fabric = B.get('fabric'), metal = B.get('metal'), wood = B.get('wood'), plant = B.get('plant'), trim = B.get('trim'), slate = B.get('slate');
  const sag = (a, b, s, n, fn) => { let prev = null; for (let k = 0; k <= n; k++) { const t = k / n; const p = v3.lerp(a, b, t); p[1] -= s * 4 * t * (1 - t); if (prev) fn(prev, p, t); prev = p; } };
  // ---------------------------------------------------------------- bunting + cables across streets and lanes
  // cables over the stair lanes
  for (const c of C) {
    if (c.kind !== 'steps' || c.pts.length < 4) continue;
    for (let i = 2; i < c.pts.length - 1; i += rng.int(6, 12)) {
      const p = c.pts[i]; const nx = -c.tan[i][1], nz = c.tan[i][0];
      const det = ctx.detail(p[0], c.profile[i] + 4, p[1]); if (det < 0.2) continue;
      const y = c.profile[i] + rng.range(3.4, 4.6), wl = c.wl[i] + 0.1, wr = c.wr[i] + 0.1;
      const A = [p[0] - nx * wl, y, p[1] - nz * wl], Bq = [p[0] + nx * wr, y + rng.range(-0.4, 0.4), p[1] + nz * wr];
      for (let k = 0; k < rng.int(1, 3); k++) sag(v3.add(A, [0, k * 0.06, 0]), v3.add(Bq, [0, k * 0.05, 0]), rng.range(0.2, 0.6), 10, (a, b) => metal.cylinder(a, b, 0.012, 4, IRON, false));
    }
  }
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
      if ((c.main && ctx.params?.shot !== 'F05') || (!c.main && rng.chance(0.5))) {
        // bunting
        const L = v3.len(v3.sub(Bq, A)); const np = Math.max(3, Math.round(L / 0.32));
        const colors = c.main ? [PENNANT[0], PENNANT[0], PENNANT[0], PENNANT[0], PENNANT[1], PENNANT[2]] : rng.chance(0.4) ? [PENNANT[0], PENNANT[1], PENNANT[2]] : PENNANT;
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
  const rng0 = rng;
  for (const S of facade.shops) {
    const det = ctx.detail(S.base[0], S.base[1], S.base[2]); if (det < 0.2) continue;
    if (S.H.style.plainFront) continue; // hand-dressed hero fronts
    const rng = ctx.rng('vclut' + Math.round(S.base[0] * 10) + '_' + Math.round(S.base[2] * 10)); void rng0;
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
        for (let j = 0; j < 7; j++) plant.box(v3.add(p, [(rng.next() - 0.5) * r * 1.6, r * 1.6 + rng.range(0.03, 0.2), (rng.next() - 0.5) * r * 1.6]), d, UP, n, 0.06, 0.05, 0.06, rng.chance(0.3) ? rng.pick([srgb(150, 50, 60), srgb(220, 215, 210), srgb(170, 100, 130)]) : srgb(46, 76, 34));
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
    if (rng.chance(D.H.style.board ? 1 : 0.35)) { // wall-mounted name board (lettering-like glyphs, no readable text)
      const bw = rng.range(0.9, 1.6), bh = rng.range(0.35, 0.6); const side = rng.chance(0.5) ? -1 : 1;
      const cu = side * (w / 2 + bw / 2 + 0.2), cv = r.v1 - r.v0 + rng.range(0.3, 0.9);
      const bc = jit(rng.pick([srgb(70, 40, 28), srgb(30, 40, 60), srgb(40, 55, 40), srgb(90, 30, 30)]), rng, 0.1);
      wood.box(P(cu, cv, 0.03), d, UP, n, bw / 2, bh / 2, 0.025, bc);
      wood.box(P(cu, cv, 0.058), d, UP, n, bw / 2 - 0.03, bh / 2 - 0.03, 0.004, v3.mul(bc, 1.4));
      const gold = rng.pick([srgb(225, 215, 190), srgb(210, 175, 100)]);
      for (let row = 0; row < rng.int(1, 3); row++) { let lx = -bw / 2 + 0.12; const ly = cv + bh * 0.22 - row * bh * 0.3; while (lx < bw / 2 - 0.15) { const gw = rng.range(0.025, 0.06); metal.box(P(cu + lx + gw / 2, ly, 0.066), d, UP, n, gw / 2, bh * 0.09, 0.004, gold); lx += gw + (rng.chance(0.18) ? 0.06 : 0.012); } }
    }
    if (rng.chance(0.25)) { // glazed menu / notice case beside the door
      const side = rng.chance(0.5) ? -1 : 1; const cu = side * (w / 2 + 0.45), cv = 1.35;
      wood.box(P(cu, cv, 0.05), d, UP, n, 0.32, 0.46, 0.05, srgb(60, 40, 30));
      plant.box(P(cu, cv, 0.101), d, UP, n, 0.27, 0.4, 0.003, rng.pick([srgb(235, 230, 215), srgb(220, 210, 190)]));
      for (let k = 0; k < 4; k++) plant.box(P(cu + rng.range(-0.15, 0.15), cv + 0.25 - k * 0.15, 0.105), d, UP, n, rng.range(0.06, 0.18), 0.03, 0.002, rng.pick([srgb(60, 60, 60), srgb(150, 40, 40), srgb(40, 70, 120)]));
      B.get('glassT').quadToward(P(cu - 0.29, cv - 0.43, 0.11), P(cu + 0.29, cv - 0.43, 0.11), P(cu + 0.29, cv + 0.43, 0.11), P(cu - 0.29, cv + 0.43, 0.11), n, [1, 1, 1], null);
    }
    if (rng.chance(0.3)) { // small slate canopy on wooden brackets
      const y = r.v1 - r.v0 + 0.25, out = 0.75;
      const A0 = P(-w / 2 - 0.25, y + 0.35, 0.02), A1 = P(w / 2 + 0.25, y + 0.35, 0.02), F1 = P(w / 2 + 0.25, y, out), F0 = P(-w / 2 - 0.25, y, out);
      slate.quadToward(F0, F1, A1, A0, v3.add(UP, n), D.H.style.slateTint, [[0, 0], [w + 0.5, 0], [w + 0.5, 0.85], [0, 0.85]]);
      for (const s of [-1, 1]) wood.beam(P(s * (w / 2 + 0.15), y - 0.4, 0), P(s * (w / 2 + 0.15), y - 0.02, out - 0.05), d, 0.06, 0.06, srgb(70, 50, 36));
    }
    if (rng.chance(0.6)) {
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
