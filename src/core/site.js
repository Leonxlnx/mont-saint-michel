// Real-world site data: IGN RGE ALTI elevation (terrain DTM + surface DSM, 0.5 m grid on the island, 25 m grid
// over the bay) and OpenStreetMap features, all in the local frame:
//   origin = abbey church (Lambert-93 367757.4, 6846813.8); x = east, z = south (so north = -z); y = metres NGF (~sea level 0).
// site.json layout (see tools/prep_site.py): { meta, buildings, parts, rooms, walls, ways, areas, points, other }
//   polygons/lines: { id, pts:[[x,z],...], closed, t:{osm tags}, h:{dsm_p50,dsm_p90,dsm_max,dtm_min,dtm_p50,edge_ground_min,edge_ground_max,area} }
//   open lines also carry ground:[y per pt] (DTM) and surface:[y per pt] (DSM).

class Grid {
  constructor(meta, buf) {
    this.w = meta.w; this.h = meta.h; this.x0 = meta.x0; this.z0 = meta.z0; this.px = meta.px;
    const u16 = new Uint16Array(buf);
    this.data = new Float32Array(u16.length);
    for (let i = 0; i < u16.length; i++) this.data[i] = meta.lo + u16[i] * meta.step;
    this.x1 = this.x0 + (this.w - 1) * this.px; this.z1 = this.z0 + (this.h - 1) * this.px;
  }
  inside(x, z, margin = 0) { return x >= this.x0 + margin && x <= this.x1 - margin && z >= this.z0 + margin && z <= this.z1 - margin; }
  // bilinear sample, clamped at the borders
  sample(x, z) {
    let fx = (x - this.x0) / this.px, fz = (z - this.z0) / this.px;
    fx = Math.min(Math.max(fx, 0), this.w - 1.001); fz = Math.min(Math.max(fz, 0), this.h - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz); const tx = fx - ix, tz = fz - iz;
    const d = this.data, w = this.w, i = iz * w + ix;
    return (d[i] * (1 - tx) + d[i + 1] * tx) * (1 - tz) + (d[i + w] * (1 - tx) + d[i + w + 1] * tx) * tz;
  }
  // bicubic (Catmull-Rom) sample: smoother for terrain meshes denser than the grid
  sampleCubic(x, z) {
    let fx = (x - this.x0) / this.px, fz = (z - this.z0) / this.px;
    fx = Math.min(Math.max(fx, 1), this.w - 3); fz = Math.min(Math.max(fz, 1), this.h - 3);
    const ix = Math.floor(fx), iz = Math.floor(fz); const tx = fx - ix, tz = fz - iz;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const d = this.data, w = this.w; const row = (r) => { const b = (iz + r) * w + ix; return cr(d[b - 1], d[b], d[b + 1], d[b + 2], tx); };
    return cr(row(-1), row(0), row(1), row(2), tz);
  }
}

export class Site {
  static async load(base = './public/data/') {
    const s = new Site();
    const [meta, site] = await Promise.all([fetch(base + 'grids.json').then((r) => r.json()), fetch(base + 'site.json').then((r) => r.json())]);
    const load = async (m) => new Grid(m, await fetch(base + m.file).then((r) => r.arrayBuffer()));
    [s.dtm, s.dsm, s.bay] = await Promise.all([load(meta.island_dtm), load(meta.island_dsm), load(meta.bay_dtm)]);
    s.meta = meta; s.osm = site;
    return s;
  }
  // Ground (bare terrain, buildings removed). Island grid near the mount, bay grid elsewhere, blended at the seam.
  groundAt(x, z) {
    const m = 25;
    if (this.dtm.inside(x, z, 0)) {
      const g = this.dtm.sampleCubic(x, z);
      const dx = Math.min(x - this.dtm.x0, this.dtm.x1 - x), dz = Math.min(z - this.dtm.z0, this.dtm.z1 - z);
      const e = Math.min(dx, dz);
      if (e >= m) return g;
      const t = Math.max(0, e) / m; return g * t + this.bay.sample(x, z) * (1 - t);
    }
    return this.bay.sample(x, z);
  }
  // Surface incl. buildings and trees (DSM, 1 m source resolution). Only valid on the island grid.
  surfaceAt(x, z) { return this.dsm.inside(x, z) ? this.dsm.sample(x, z) : this.groundAt(x, z); }
  bayAt(x, z) { return this.bay.sample(x, z); }
  // Find OSM features: site.find('buildings', f => f.t.name === 'Tour Gabriel')
  find(layer, pred) { return (this.osm[layer] || []).filter(pred); }
  byName(name) {
    const out = [];
    for (const k of ['buildings', 'parts', 'rooms', 'walls', 'ways', 'areas', 'points', 'other']) for (const f of this.osm[k] || []) if (f.t && f.t.name === name) out.push(f);
    return out;
  }
}
