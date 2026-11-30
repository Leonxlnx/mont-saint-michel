// Tree and shrub positions from the LiDAR canopy height model (DSM - DTM outside buildings and walls):
// local maxima = tree tops, crown radius from the CHM profile, species from location (wood / gardens / OSM tree
// points with genus) and clustered noise. Shrubs on heath / scrub and low canopy.
import { Noise } from '../core/noise.js';
import { blur } from '../rock/fields.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function detectTrees(ctx, F) {
  const { W, H, x0, z0, px } = F, N = W * H;
  const rng = ctx.rng('veg-place');
  const noise = new Noise(5151);
  const C = blur(F.chm, W, H, 1, 1);
  // islands of canopy: exclude cells right next to buildings (roof edges leak into the CHM)
  const Bb = blur(Float32Array.from(F.B), W, H, 2, 1);
  const ok = new Uint8Array(N);
  // no trees in a band outside the city walls (DSM wall tops leak into the CHM) nor on the low sandy foot
  const cw = new Float32Array(N);
  for (const f of ctx.site.osm.walls || []) {
    if (f.t.barrier !== 'city_wall' || !f.pts) continue;
    for (let a = 0; a + 1 < f.pts.length; a++) {
      const [ax, az] = f.pts[a], [bx, bz] = f.pts[a + 1]; const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.5);
      for (let q = 0; q <= n; q++) { const k = F.idx(ax + (bx - ax) * q / n, az + (bz - az) * q / n); if (k >= 0) cw[k] = 1; }
    }
  }
  const cwb = blur(cw, W, H, 12, 1);
  for (let k = 0; k < N; k++) ok[k] = F.isl[k] && !F.B[k] && Bb[k] < 0.35 && cwb[k] < 0.02 && F.G[k] > 6.5 ? 1 : 0;
  const trees = [];
  for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) {
    const k = j * W + i; const h = C[k];
    if (h < 2.2 || !ok[k]) continue;
    const r = Math.round(Math.min(3.2, Math.max(1.4, 0.9 + 0.11 * h)) / px);
    let isMax = true;
    for (let dj = -r; dj <= r && isMax; dj++) for (let di = -r; di <= r; di++) {
      if (di * di + dj * dj > r * r || (di === 0 && dj === 0)) continue;
      const jj = j + dj, ii = i + di; if (jj < 0 || ii < 0 || jj >= H || ii >= W) continue;
      const v = C[jj * W + ii];
      if (v > h || (v === h && (dj < 0 || (dj === 0 && di < 0)))) { isMax = false; break; }
    }
    if (!isMax) continue;
    // crown radius: walk 12 directions until the canopy drops below 55 % of the top or rises again
    let rs = 0, cnt = 0;
    for (let a = 0; a < 12; a++) {
      const ca = Math.cos(a * Math.PI / 6), sa = Math.sin(a * Math.PI / 6);
      let d = 0.5, prev = h;
      for (; d < 9; d += 0.5) {
        const ii = Math.round(i + ca * d / px), jj = Math.round(j + sa * d / px);
        if (ii < 0 || jj < 0 || ii >= W || jj >= H) break;
        const v = C[jj * W + ii];
        if (v < h * 0.55 || v > prev + 0.6 || !ok[jj * W + ii]) break;
        prev = Math.min(prev, v);
      }
      rs += d; cnt++;
    }
    const x = x0 + i * px, z = z0 + j * px;
    trees.push({ x, z, h, r: Math.min(8, Math.max(1.2, rs / cnt)) });
  }
  // crowns must close the canopy: radius at least ~0.62 x the distance to the nearest neighbouring top
  {
    const cell = 6, grid = new Map();
    const keyOf = (x, z) => Math.floor(x / cell) + ':' + Math.floor(z / cell);
    trees.forEach((t, i) => { const kk = keyOf(t.x, t.z); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(i); });
    for (const t of trees) {
      let nn = 12;
      const cx = Math.floor(t.x / cell), cz = Math.floor(t.z / cell);
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (const i of grid.get((cx + dx) + ':' + (cz + dz)) || []) {
        const o = trees[i]; if (o === t) continue; nn = Math.min(nn, Math.hypot(o.x - t.x, o.z - t.z));
      }
      t.nn = nn;
      t.r = Math.min(8, Math.max(t.r * 1.1, 0.62 * nn, 0.22 * t.h));
    }
  }
  // classify and assign species
  const pts = (ctx.site.osm.points || []).filter((f) => f.t && f.t.natural === 'tree');
  const out = [], shrubs = [];
  for (const t of trees) {
    const k = F.idx(t.x, t.z);
    const garden = F.garden[k] || F.grass[k];
    const heath = F.heath[k];
    const n1 = noise.simplex2(t.x * 0.035, t.z * 0.035), n2 = noise.simplex2(t.x * 0.05 + 40, t.z * 0.05 - 7);
    const u = (n1 * 0.5 + 0.5) * 0.7 + rng.next() * 0.3;
    let sp;
    if (t.h < 3.2) { shrubs.push({ x: t.x, z: t.z, h: t.h, r: Math.min(2.5, t.r) }); continue; }
    if (t.h < 6.0) sp = heath && rng.chance(0.5) ? 'shrub' : 'small';
    else if (garden) sp = rng.pick(['lime', 'syc', 'holm', 'small', 'chestnut']);
    else {
      // north wood mix: holm oak (evergreen, dark), sycamore, oak, ash, a few pines on the rocky west / upper edges
      if (u < 0.3) sp = 'holm';
      else if (u < 0.52) sp = 'syc';
      else if (u < 0.72) sp = 'oak';
      else if (u < 0.9) sp = 'ash';
      else sp = n2 > 0.1 ? 'pine' : 'holm';
    }
    // OSM tree points (gardens): genus decides
    for (const p of pts) {
      const dx = p.p[0] - t.x, dz = p.p[1] - t.z;
      if (dx * dx + dz * dz < 9) {
        const g = p.t.genus || '';
        sp = g === 'Tilia' ? 'lime' : g === 'Aesculus' ? 'chestnut' : p.t.leaf_type === 'needleleaved' ? 'pine' : sp;
        p._used = true;
      }
    }
    out.push({ ...t, sp });
  }
  // OSM trees without a detected crown (small garden trees under the DSM resolution)
  for (const p of pts) {
    if (p._used) continue;
    const h = Math.max(4, (p.surface ?? 0) - (p.ground ?? 0));
    const g = p.t.genus || '';
    out.push({ x: p.p[0], z: p.p[1], h: Math.min(14, h), r: Math.min(5, 1.5 + 0.25 * h), sp: g === 'Tilia' ? 'lime' : g === 'Aesculus' ? 'chestnut' : p.t.leaf_type === 'needleleaved' ? 'pine' : 'small' });
  }
  // extra shrubs on heath / scrub, slopes outside the wood, rock ledges
  const step = 1.6;
  for (let z = z0; z < z0 + H * px; z += step) for (let x = x0; x < x0 + W * px; x += step) {
    const k = F.idx(x, z); if (k < 0 || !ok[k]) continue;
    const h = C[k];
    let p = 0;
    if (F.heath[k]) p = 0.35;
    else if (F.wood[k] && h < 3) p = 0.25;
    else if (h > 0.6 && h < 2.5 && !F.garden[k] && !F.grass[k]) p = 0.3;
    if (F.G[k] < 6.5) p = 0;
    if (!p || !rng.chance(p)) continue;
    shrubs.push({ x: x + rng.range(-0.7, 0.7), z: z + rng.range(-0.7, 0.7), h: Math.max(0.8, Math.min(2.6, h || rng.range(0.8, 1.8))), r: rng.range(0.7, 1.8) });
  }
  console.log(`[veg] detected ${trees.length} crowns -> ${out.length} trees, ${shrubs.length} shrubs`);
  return { trees: out, shrubs };
}
