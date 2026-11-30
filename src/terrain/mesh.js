// Quadtree LOD terrain: patches of N x N cells, refined around ctx.focus (all camera positions of the shot),
// skirts hide the cracks between levels. Patches are merged per 2 km tile (few draw calls, frustum culling works).
import * as THREE from 'three';

const N = 32;

export function buildTerrainMesh(ctx, hf, { micro, k = 0.0075, kFlat = 0.03, minCell = 0.09, rootHalf = 32768 } = {}) {
  const focus = ctx.focus.map((f) => [f.x, f.y, f.z]);
  const leaves = [];
  const nodeDist = (cx, cz, half) => {
    let best = Infinity;
    for (const [fx, fy, fz] of focus) {
      const dx = Math.max(Math.abs(fx - cx) - half, 0), dz = Math.max(Math.abs(fz - cz) - half, 0);
      const dy = Math.max(fy - 6, 0) * 0.9;
      const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
      if (d < best) best = d;
    }
    return best;
  };
  const roughness = (cx, cz, half) => {
    // max deviation of a 5x5 sample from the bilinear patch through its corners
    const s = half * 2, xa = cx - half, za = cz - half;
    const c00 = hf.at(xa, za), c10 = hf.at(xa + s, za), c01 = hf.at(xa, za + s), c11 = hf.at(xa + s, za + s);
    let r = 0;
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
      const u = i / 4, v = j / 4; const b = (c00 * (1 - u) + c10 * u) * (1 - v) + (c01 * (1 - u) + c11 * u) * v;
      r = Math.max(r, Math.abs(hf.at(xa + u * s, za + v * s) - b));
    }
    return r;
  };
  const root = {};
  const visit = (cx, cz, half, depth, node = root) => {
    node.cx = cx; node.cz = cz; node.half = half;
    const cell = (half * 2) / N;
    const d = nodeDist(cx, cz, half);
    let split = cell > minCell && cell > k * d;
    if (split && d > 80 && cell < kFlat * d) {
      // flat ground (tidal flats, sea) can stay coarser far from the camera
      const rr = roughness(cx, cz, half);
      if (rr < 0.12 + cell * 0.02) split = false;
    }
    if (split && depth < 22) {
      const q = half / 2;
      node.k = [{}, {}, {}, {}];
      visit(cx - q, cz - q, q, depth + 1, node.k[0]); visit(cx + q, cz - q, q, depth + 1, node.k[1]);
      visit(cx - q, cz + q, q, depth + 1, node.k[2]); visit(cx + q, cz + q, q, depth + 1, node.k[3]);
    } else { node.leaf = true; node.cell = cell; leaves.push({ cx, cz, half, cell, d }); }
  };
  visit(0, 0, rootHalf, 0);
  const cellAt = (x, z) => {
    let n = root;
    if (Math.abs(x) > rootHalf || Math.abs(z) > rootHalf) return 0;
    while (!n.leaf) n = n.k[(x >= n.cx ? 1 : 0) + (z >= n.cz ? 2 : 0)];
    return n.cell;
  };

  // bucket leaves per 2 km tile, near/far split for shadow casting
  const buckets = new Map();
  for (const L of leaves) {
    const tx = Math.floor(L.cx / 2048), tz = Math.floor(L.cz / 2048);
    const near = L.d < 1500 ? 1 : 0;
    const key = tx + ',' + tz + ',' + near;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(L);
  }
  const out = [];
  let tris = 0;
  const M = N + 3; // heights incl. 1-cell border
  const hgt = new Float32Array(M * M);
  for (const [key, list] of buckets) {
    const nV = list.length * ((N + 1) * (N + 1) + 4 * (N + 1));
    const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), ao = new Float32Array(nV);
    const idx = new Uint32Array(list.length * N * N * 6), sidx = new Uint32Array(list.length * 4 * N * 12); let si = 0;
    let v = 0, ii = 0;
    for (const L of list) {
      const s = L.half * 2, xa = L.cx - L.half, za = L.cz - L.half, cell = L.cell;
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
        const x = xa + (i - 1) * cell, z = za + (j - 1) * cell;
        let y = hf.at(x, z);
        if (micro && cell < 0.6) y += micro(x, z, y, cell);
        hgt[j * M + i] = y;
      }
      // stitch: along edges facing a coarser neighbour, put in-between vertices on the neighbour's straight edge
      const eps = cell * 0.25;
      const sides = [[0, -1], [0, 1], [-1, 0], [1, 0]]; // top(j=0), bottom(j=N), left(i=0), right(i=N)
      for (let e = 0; e < 4; e++) {
        for (let t = 0; t <= N; t++) {
          const i = e < 2 ? t : (e === 2 ? 0 : N), j = e < 2 ? (e === 0 ? 0 : N) : t;
          const x = xa + i * cell + sides[e][0] * eps, z = za + j * cell + sides[e][1] * eps;
          const nc = cellAt(x, z); if (!(nc > cell * 1.5)) continue;
          const m = Math.round(nc / cell); const tt = t % m; if (tt === 0) continue;
          const t0 = t - tt, t1 = Math.min(N, t0 + m), f = tt / m;
          const idx = (tq) => { const ii = e < 2 ? tq : (e === 2 ? 0 : N), jj = e < 2 ? (e === 0 ? 0 : N) : tq; return (jj + 1) * M + ii + 1; };
          hgt[idx(t)] = hgt[idx(t0)] * (1 - f) + hgt[idx(t1)] * f;
        }
      }
      const base = v;
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const hj = j + 1, hi = i + 1;
        const y = hgt[hj * M + hi];
        pos[v * 3] = xa + i * cell; pos[v * 3 + 1] = y; pos[v * 3 + 2] = za + j * cell;
        const dx = (hgt[hj * M + hi + 1] - hgt[hj * M + hi - 1]) / (2 * cell), dz = (hgt[(hj + 1) * M + hi] - hgt[(hj - 1) * M + hi]) / (2 * cell);
        const inv = 1 / Math.sqrt(dx * dx + dz * dz + 1);
        nor[v * 3] = -dx * inv; nor[v * 3 + 1] = inv; nor[v * 3 + 2] = -dz * inv;
        // cheap cavity AO: below the local mean -> darker
        const mean = (hgt[hj * M + hi + 1] + hgt[hj * M + hi - 1] + hgt[(hj + 1) * M + hi] + hgt[(hj - 1) * M + hi]) * 0.25;
        ao[v] = Math.min(1, Math.max(0.55, 1 - Math.max(0, mean - y) / (cell * 0.8 + 0.05) * 0.5));
        v++;
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = base + j * (N + 1) + i, b = a + 1, c = a + (N + 1), d = c + 1;
        idx[ii++] = a; idx[ii++] = c; idx[ii++] = b; idx[ii++] = b; idx[ii++] = c; idx[ii++] = d;
      }
      // skirts
      const drop = cell * 2 + 0.4;
      const edges = [
        (t) => t, // top row j=0
        (t) => N * (N + 1) + (N - t), // bottom row reversed
        (t) => (N - t) * (N + 1), // left col reversed
        (t) => t * (N + 1) + N, // right col
      ];
      for (let e = 0; e < 4; e++) {
        const sb = v;
        for (let t = 0; t <= N; t++) {
          const src = base + edges[e](t);
          pos[v * 3] = pos[src * 3]; pos[v * 3 + 1] = pos[src * 3 + 1] - drop; pos[v * 3 + 2] = pos[src * 3 + 2];
          nor[v * 3] = nor[src * 3]; nor[v * 3 + 1] = nor[src * 3 + 1]; nor[v * 3 + 2] = nor[src * 3 + 2]; ao[v] = ao[src];
          v++;
        }
        for (let t = 0; t < N; t++) {
          const a = base + edges[e](t), b = base + edges[e](t + 1), c = sb + t, d = sb + t + 1;
          // double-sided via both windings (skirts are seen from either side)
          sidx[si++] = a; sidx[si++] = b; sidx[si++] = c; sidx[si++] = b; sidx[si++] = d; sidx[si++] = c;
          sidx[si++] = a; sidx[si++] = c; sidx[si++] = b; sidx[si++] = b; sidx[si++] = c; sidx[si++] = d;
        }
      }
    }
    // the skirt index count is 2x what was reserved per edge: reserve properly
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3));
    g.setAttribute('aoBake', new THREE.BufferAttribute(ao.subarray(0, v), 1));
    g.setIndex(new THREE.BufferAttribute(idx.subarray(0, ii), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    tris += (ii + si) / 3;
    // skirts in their own mesh: they must not cast shadows (thin shadow lines along patch edges)
    const sg = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'aoBake']) sg.setAttribute(k, g.attributes[k]);
    sg.setIndex(new THREE.BufferAttribute(sidx.subarray(0, si), 1)); sg.boundingSphere = g.boundingSphere; sg.boundingBox = g.boundingBox;
    out.push({ geometry: g, near: key.endsWith(',1') });
    out.push({ geometry: sg, near: false, skirt: true });
  }
  return { parts: out, tris, leaves: leaves.length };
}
