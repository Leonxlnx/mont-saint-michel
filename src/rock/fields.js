// Shared raster fields over the island (0.5 m grid aligned with the LiDAR grids), computed once per page and cached
// in ctx.registry.rockFields. Used by rock.js and vegetation.js.
//   G   ground (DTM, buildings removed; blocky 5 m source on the island, so also Gs = smoothed)
//   S   surface (DSM, 1 m source)
//   B   building / wall mask (0/1, buffered)
//   isl island mask (ground above the beach)
//   chm canopy height (S - Gs) outside buildings
//   osm masks: bareRock, wood, heath, grass, garden
export function getFields(ctx) {
  if (ctx.registry.rockFields) return ctx.registry.rockFields;
  const t0 = performance.now();
  const site = ctx.site, dtm = site.dtm, dsm = site.dsm;
  const px = dtm.px;
  const i0 = Math.round((-170 - dtm.x0) / px), j0 = Math.round((-140 - dtm.z0) / px);
  const W = 680, H = 580;
  const x0 = dtm.x0 + i0 * px, z0 = dtm.z0 + j0 * px;
  const N = W * H;
  const G = new Float32Array(N), S = new Float32Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = (j0 + j) * dtm.w + (i0 + i);
    G[j * W + i] = dtm.data[k]; S[j * W + i] = dsm.data[k];
  }
  const F = { W, H, x0, z0, px, G, S };
  F.idx = (x, z) => { const i = Math.round((x - x0) / px), j = Math.round((z - z0) / px); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  F.sample = (A, x, z) => {
    let fx = (x - x0) / px, fz = (z - z0) / px;
    fx = Math.min(Math.max(fx, 0), W - 1.001); fz = Math.min(Math.max(fz, 0), H - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * W + ix;
    return (A[k] * (1 - tx) + A[k + 1] * tx) * (1 - tz) + (A[k + W] * (1 - tx) + A[k + W + 1] * tx) * tz;
  };
  F.blur = (A, r, passes = 2) => blur(A, W, H, r, passes);
  // smoothed ground (the island DTM is made of ~5 m bilinear blocks)
  F.Gs = blur(G, W, H, 4, 3);
  // building + wall mask
  const B = new Uint8Array(N);
  const toI = (x) => (x - x0) / px, toJ = (z) => (z - z0) / px;
  const fillPoly = (pts, M, val = 1) => {
    if (pts.length < 3) return;
    let zmin = Infinity, zmax = -Infinity;
    for (const p of pts) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
    const ja = Math.max(0, Math.floor(toJ(zmin))), jb = Math.min(H - 1, Math.ceil(toJ(zmax)));
    const xs = [];
    for (let j = ja; j <= jb; j++) {
      const z = z0 + j * px; xs.length = 0;
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
        const za = pts[a][1], zb = pts[b][1];
        if ((za > z) !== (zb > z)) xs.push(pts[a][0] + (z - za) / (zb - za) * (pts[b][0] - pts[a][0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const ia = Math.max(0, Math.ceil(toI(xs[k]))), ib = Math.min(W - 1, Math.floor(toI(xs[k + 1])));
        for (let i = ia; i <= ib; i++) M[j * W + i] = val;
      }
    }
  };
  const strokeLine = (pts, halfW, M, val = 1) => {
    for (let s = 0; s + 1 < pts.length; s++) {
      const [ax, az] = pts[s], [bx, bz] = pts[s + 1];
      const ia = Math.max(0, Math.floor(toI(Math.min(ax, bx) - halfW))), ib = Math.min(W - 1, Math.ceil(toI(Math.max(ax, bx) + halfW)));
      const ja = Math.max(0, Math.floor(toJ(Math.min(az, bz) - halfW))), jb = Math.min(H - 1, Math.ceil(toJ(Math.max(az, bz) + halfW)));
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz + 1e-9;
      for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) {
        const x = x0 + i * px, z = z0 + j * px;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2));
        const ex = ax + dx * t - x, ez = az + dz * t - z;
        if (ex * ex + ez * ez <= halfW * halfW) M[j * W + i] = val;
      }
    }
  };
  for (const k of ['buildings', 'parts', 'rooms']) for (const f of site.osm[k] || []) if (f.pts && f.pts.length > 2) { fillPoly(f.pts, B); strokeLine(f.closed ? [...f.pts, f.pts[0]] : f.pts, 0.8, B); }
  for (const f of site.osm.walls || []) {
    const b = f.t.barrier; if (!f.pts) continue;
    const hw = b === 'city_wall' ? 3.2 : b === 'retaining_wall' ? 1.4 : b === 'wall' ? 1.2 : 0;
    if (hw) strokeLine(f.pts, hw, B);
  }
  // man_made / tower / bridge areas
  for (const f of site.osm.areas || []) if (f.pts && (f.t.man_made === 'tower' || f.t.man_made === 'bridge' || f.t.amenity === 'shelter')) fillPoly(f.pts, B);
  F.B = B;
  // OSM landcover masks
  const mk = () => new Uint8Array(N);
  F.bareRock = mk(); F.wood = mk(); F.heath = mk(); F.grass = mk(); F.garden = mk(); F.coast = mk(); F.beach = mk();
  for (const f of site.osm.areas || []) {
    if (!f.pts || f.pts.length < 3) continue;
    const t = f.t, n = t.natural, l = t.landuse, le = t.leisure;
    if (n === 'bare_rock' || n === 'rock' && t.name !== 'Le Rocher') fillPoly(f.pts, F.bareRock);
    else if (n === 'wood' || l === 'forest') fillPoly(f.pts, F.wood);
    else if (n === 'heath' || n === 'scrub') fillPoly(f.pts, F.heath);
    else if (n === 'grassland' || l === 'grass' || l === 'village_green' || le === 'park') fillPoly(f.pts, F.grass);
    else if (le === 'garden') fillPoly(f.pts, F.garden);
    else if (n === 'coastline') fillPoly(f.pts, F.coast);
    else if (n === 'beach') fillPoly(f.pts, F.beach);
  }
  // island: inside the coastline polygon or ground well above the flats
  const isl = new Uint8Array(N);
  for (let k = 0; k < N; k++) isl[k] = F.coast[k] || G[k] > 6.5 ? 1 : 0;
  F.isl = isl;
  // canopy height model
  const chm = new Float32Array(N);
  for (let k = 0; k < N; k++) chm[k] = B[k] || !isl[k] ? 0 : Math.max(0, S[k] - Math.min(F.Gs[k], G[k]));
  F.chm = chm;
  ctx.registry.rockFields = F;
  console.log(`[rock] fields ${W}x${H} in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
  return F;
}

// separable box blur, `passes` times (approximates a Gaussian)
export function blur(A, W, H, r, passes = 2) {
  let src = Float32Array.from(A), tmp = new Float32Array(A.length);
  const n = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < H; j++) {
      const o = j * W; let s = 0;
      for (let i = -r; i <= r; i++) s += src[o + Math.min(W - 1, Math.max(0, i))];
      for (let i = 0; i < W; i++) {
        tmp[o + i] = s / n;
        s += src[o + Math.min(W - 1, i + r + 1)] - src[o + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < W; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += tmp[Math.min(H - 1, Math.max(0, j)) * W + i];
      for (let j = 0; j < H; j++) {
        src[j * W + i] = s / n;
        s += tmp[Math.min(H - 1, j + r + 1) * W + i] - tmp[Math.max(0, j - r) * W + i];
      }
    }
  }
  return src;
}

// Sun for builds without the lights module (isolated tests, --only lists): the sky module provides sky.sunLight but
// leaves adding it to the scene (with shadows) to the lights module. If lights will not be built, add it here.
export function ensureSun(ctx) {
  const THREE = ctx.THREE;
  let sun = null;
  ctx.scene.traverse((o) => { if (o.isDirectionalLight && !sun) sun = o; });
  if (sun) return sun;
  const P = ctx.params || {};
  let names = ['sky', 'terrain', 'water', 'rock', 'ramparts', 'village', 'abbey', 'vegetation', 'lights'];
  // mirrors src/main.js: tests and --only lists always keep the lights module (it owns the sun)
  if (P.only) names = names.filter((n) => P.only.split(',').includes(n) || n === 'sky' || n === 'lights');
  if (P.skip) names = names.filter((n) => !P.skip.split(',').includes(n));
  if (names.includes('lights')) return null;
  sun = ctx.sky?.sunLight || null;
  const own = !sun;
  if (own) { sun = new THREE.DirectionalLight(0xffffff, 3.0); sun.name = 'fallbackSun(rock)'; }
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const f = ctx.focus[0];
  const near = Math.hypot(f.x, f.z) < 260;
  const R = near ? 110 : 190;
  const cx = near ? THREE.MathUtils.clamp(f.x, -90, 90) : 0, cz = near ? THREE.MathUtils.clamp(f.z, -90, 90) : 0;
  const cam = sun.shadow.camera;
  cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.near = 100; cam.far = 3000; cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05;
  sun.target.position.set(cx, 30, cz);
  ctx.scene.add(sun.target);
  const place = (tod) => {
    const d = ctx.sunDir;
    sun.position.set(cx + d.x * 1500, 30 + d.y * 1500, cz + d.z * 1500);
    sun.target.updateMatrixWorld();
    if (own) {
      const el = tod.sunEl, k = THREE.MathUtils.smoothstep(el, -2, 8);
      sun.intensity = 3.2 * k;
      const warm = THREE.MathUtils.smoothstep(el, 2, 30);
      sun.color.setRGB(1.0, 0.72 + 0.24 * warm, 0.5 + 0.42 * warm);
      sun.visible = k > 0.001;
    }
  };
  place(ctx.tod);
  ctx.onTod(place);
  ctx.scene.add(sun);
  ctx.registry.testSun = sun;
  return sun;
}
