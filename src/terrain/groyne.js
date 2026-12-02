// Couesnon groyne (OSM man_made=groyne): a long revetment mound of angular granite blocks on the east bank of the
// river channel, covered in green-olive algae (R01 foreground). Instanced faceted blocks, high-res near the camera.
import * as THREE from 'three';
import { Noise } from '../core/noise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

function blockProto(rng, seg) {
  // seg 3/2/1 -> icosphere detail 3/2/1: rounded wave-worn granite boulder with a few fracture flats
  const g0 = new THREE.IcosahedronGeometry(0.5, seg);
  const g = mergeVertices(g0); g0.dispose();
  const p = g.attributes.position; const v = new THREE.Vector3();
  const cuts = [];
  const ang = rng.chance(0.85); // angular quarry block vs wave-rounded boulder
  const nc = ang ? 7 + Math.floor(rng.next() * 6) : 3 + Math.floor(rng.next() * 3);
  for (let i = 0; i < nc; i++) cuts.push({ n: new THREE.Vector3(rng.range(-1, 1), rng.range(-0.6, 1), rng.range(-1, 1)).normalize(), d: ang ? rng.range(0.2, 0.34) : rng.range(0.28, 0.4) });
  const sq = ang ? rng.range(0.3, 0.7) : rng.range(0.1, 0.4); // squareness
  const nz = new Noise(Math.floor(rng.next() * 1e6));
  const hit = new Int8Array(p.count).fill(-1);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // superellipsoid push toward a rounded box
    const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z); const m = Math.max(ax, ay, az) || 1;
    v.multiplyScalar(1 + sq * (0.5 / m - 1) * 0.6);
    // lumpy, irregular granite: big low-frequency bulges + medium knobs (before the fracture flats)
    const k = 0.09 * nz.simplex3(v.x * 1.3 + 3, v.y * 1.3, v.z * 1.3) + 0.06 * nz.simplex3(v.x * 2.9, v.y * 2.9, v.z * 2.9) + 0.03 * Math.abs(nz.simplex3(v.x * 6, v.y * 6, v.z * 6));
    v.multiplyScalar(1 + k);
    // fracture flats: planar faces with crisp edges (quarried blocks)
    for (let c = 0; c < cuts.length; c++) { const C = cuts[c]; const s2 = v.dot(C.n); if (s2 > C.d) { v.addScaledVector(C.n, (C.d - s2) * (ang ? 1.0 : 0.8)); hit[i] = c; } }
    const f = 0.012 * nz.simplex3(v.x * 9, v.y * 9, v.z * 9);
    v.multiplyScalar(1 + f);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // shade the fracture flats as flats (smooth normals round every edge off at this mesh density)
  const n = g.attributes.normal; const t = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    if (hit[i] < 0 || !ang) continue;
    t.fromBufferAttribute(n, i).lerp(cuts[hit[i]].n, 0.9).normalize(); n.setXYZ(i, t.x, t.y, t.z);
  }
  return g;
}

function catmull(pts, step) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]); const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function buildGroyne(ctx, hf, levels, { spur = false } = {}) {
  const pts = hf.groyne;
  if (!pts || pts.length < 2) return null;
  const rng = ctx.rng('groyne');
  const path = catmull(pts, 0.5);
  // cumulative length + tangents
  const P = path.map((p, i) => {
    const a = path[Math.max(i - 1, 0)], b = path[Math.min(i + 1, path.length - 1)];
    const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    return { x: p[0], z: p[1], tx: tx / l, tz: tz / l };
  });
  const NPROTO = 10;
  const hi = [], mid = [], lo = [];
  for (let i = 0; i < NPROTO; i++) { hi.push(blockProto(rng.fork('h' + i), 3)); mid.push(blockProto(rng.fork('h' + i), 2)); lo.push(blockProto(rng.fork('h' + i), 1)); }
  const inst = { hi: hi.map(() => []), mid: mid.map(() => []), lo: lo.map(() => []) };
  const bucket = (d) => (d < 30 ? inst.hi : d < 160 ? inst.mid : inst.lo);
  const nz = new Noise(77);
  const total = P.length;
  // walk along the path; blocks across the revetment (west = channel side, lower)
  for (let i = 0; i < total; i += 1) {
    const p = P[i];
    // normal pointing east (right of the path direction from the south end to the north)
    const nx = -p.tz, nzv = p.tx; // rotate tangent
    // across offsets: rows from the channel toe to the crest
    const rows = 13;
    for (let r = 0; r < rows + 5; r++) {
      const top = r >= rows; // second layer: blocks heaped on the crest between the first-layer ones
      if (!rng.chance(top ? 0.4 : 0.95)) continue;
      const off = top ? -0.6 + rng.range(-2.6, 2.6) : -5.6 + (r + rng.range(-0.5, 0.5)) * (8.2 / rows);
      const along = rng.range(-0.45, 0.45);
      const x = p.x + nx * off + p.tx * along, z = p.z + nzv * off + p.tz * along;
      const crest = 1 - Math.min(1, Math.abs(off + 0.6) / 4.6);
      const s = (0.32 + 0.9 * Math.pow(rng.next(), 1.6)) * (0.8 + 0.35 * crest);
      const g = hf.at(x, z);
      let y = g + s * rng.range(0.0, 0.25) + crest * 0.2 + 0.12 * nz.simplex2(x * 0.15, z * 0.15) + (top ? s * rng.range(0.2, 0.4) : 0);
      const sx = s * rng.range(0.8, 1.4), sy = s * rng.range(0.7, 1.15), sz = s * rng.range(0.75, 1.3);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(-0.75, 0.75), rng.range(0, Math.PI * 2), rng.range(-0.75, 0.75)));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
      const d = ctx.distToFocus(x, y, z);
      const k = rng.int(0, NPROTO - 1);
      const tone = rng.range(0, 1);
      bucket(d)[k].push({ m, tone, d });
    }
  }
  // R01 foreground: a short curved rubble spur from the groyne's west toe into the channel (tip pointing west),
  // ~1 m above mid-tide water. Built from the same blocks, two layers, tapering to the tip.
  if (spur) {
    const sp = catmull([[-44.0, 423.5], [-52.0, 422.2], [-59.0, 421.4], [-65.5, 420.4]], 0.18);
    const SL = sp.length;
    for (let i = 0; i < SL; i++) {
      const p = sp[i], q2 = sp[Math.min(i + 1, SL - 1)], o = sp[Math.max(i - 1, 0)];
      const tx = q2[0] - o[0], tz = q2[1] - o[1], l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l, nzv = tx / l; const u = i / (SL - 1);
      const hw = 1.5 * (1 - Math.pow(u, 3)) + 0.35; // narrow spit, pointed tip
      for (let layer = 0; layer < 2; layer++) {
        const rows = Math.max(2, Math.round(hw * 2 / 0.27));
        for (let r = 0; r < rows; r++) {
          if (!rng.chance(layer ? 0.15 : 0.5)) continue;
          const off = -hw + (r + rng.range(0.1, 0.9)) * (2 * hw / rows);
          const x = p[0] + nx * off + rng.range(-0.15, 0.15), z = p[1] + nzv * off + rng.range(-0.15, 0.15);
          const prof = 1 - Math.pow(Math.min(1, Math.abs(off) / hw), 2);
          const crestY = levels.river + 0.22 + 0.22 * Math.sqrt(prof) * (1 - 0.4 * u) + 0.04 * nz.simplex2(x * 0.4, z * 0.4);
          const s = (0.15 + 0.22 * Math.pow(rng.next(), 1.8)) * (layer ? 0.9 : 1.0);
          const g = hf.at(x, z);
          const y = Math.max(g - s * 0.1, crestY - s * (layer ? 0.3 : 0.5)); // half sunk in the sand spit
          const sx = s * rng.range(0.8, 1.4), sy = s * rng.range(0.5, 0.85), sz = s * rng.range(0.8, 1.3);
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(-0.45, 0.45), rng.range(0, Math.PI * 2), rng.range(-0.45, 0.45)));
          const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
          bucket(ctx.distToFocus(x, y, z))[rng.int(0, NPROTO - 1)].push({ m, tone: rng.next(), d: 0 });
        }
      }
    }
  }
  const mat = groyneMaterial(levels);
  const group = new THREE.Group(); group.name = 'groyne';
  {
    // dark rubble / silt fill under the blocks: no pale sand shows between them (the real mound is packed)
    const pos = [], idx = []; const NS = 14;
    for (let i = 0; i < P.length; i += 2) {
      const p = P[i]; const nx = -p.tz, nzv = p.tx;
      for (let k = 0; k <= NS; k++) {
        const off = -5.0 + 7.4 * k / NS; const crest = 1 - Math.min(1, Math.abs(off + 0.6) / 4.6);
        const x = p.x + nx * off, z = p.z + nzv * off; const g = hf.at(x, z);
        pos.push(x, g - 0.1 + 0.32 * Math.pow(crest, 0.8), z);
        if (i && k) { const b = (i / 2) * (NS + 1) + k, c = b - (NS + 1); idx.push(c - 1, b - 1, c, c, b - 1, b); }
      }
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); cg.computeVertexNormals();
    const cm = new THREE.Mesh(cg, coreMaterial(levels)); cm.name = 'groyne-core'; group.add(cm);
  }
  if (false) {
    const sp = catmull([[-44.0, 423.5], [-52.0, 422.2], [-59.0, 421.4], [-65.5, 420.4]], 0.5);
    const pos = [], idx = []; const NS = 10;
    for (let i = 0; i < sp.length; i++) {
      const p = sp[i], q2 = sp[Math.min(i + 1, sp.length - 1)], o = sp[Math.max(i - 1, 0)];
      const tx = q2[0] - o[0], tz = q2[1] - o[1], l = Math.hypot(tx, tz) || 1; const nx = -tz / l, nzv = tx / l; const u = i / (sp.length - 1);
      const hw = (3.4 * (1 - Math.pow(u, 3)) + 0.5) * 0.92, top = levels.river + 0.3 + 0.7 * (1 - 0.5 * u);
      for (let k = 0; k <= NS; k++) {
        const a = Math.PI * k / NS; const off = -Math.cos(a) * hw; const x = p[0] + nx * off, z = p[1] + nzv * off;
        const g = hf.at(x, z); pos.push(x, Math.max(g - 0.05, levels.river - 0.6 + (top - levels.river + 0.6) * Math.pow(Math.sin(a), 0.7)), z);
        if (i && k) { const b = i * (NS + 1) + k, c = b - (NS + 1); idx.push(c - 1, b - 1, c, c, b - 1, b); }
      }
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); cg.computeVertexNormals();
    const cm = new THREE.Mesh(cg, coreMaterial(levels)); group.add(cm);
  }
  let tris = 0, count = 0;
  const col = new THREE.Color();
  for (const [kind, arr, protos] of [['hi', inst.hi, hi], ['mid', inst.mid, mid], ['lo', inst.lo, lo]]) {
    for (let k = 0; k < NPROTO; k++) {
      const list = arr[k]; if (!list.length) continue;
      const im = new THREE.InstancedMesh(protos[k], mat, list.length);
      list.forEach((b, j) => { im.setMatrixAt(j, b.m); col.setRGB(b.tone, 0, 0); im.setColorAt(j, col); });
      im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
      tris += list.length * (protos[k].index ? protos[k].index.count : protos[k].attributes.position.count) / 3; count += list.length;
      void kind;
    }
  }
  return { group, tris, count };
}

function groyneMaterial(levels) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLvl = { value: levels.river };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying vec3 vGN; varying float vTone; varying vec3 vGL;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{ vec4 wq = modelMatrix * instanceMatrix * vec4(transformed, 1.0); vGW = wq.xyz; vGL = position;
  vGN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal); vTone = instanceColor.r; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGW; varying vec3 vGN; varying float vTone; varying vec3 vGL; uniform float uLvl;
float gh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float gn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z); }
float gf(vec3 p) { return gn(p) * 0.5 + gn(p * 2.03 + 1.7) * 0.25 + gn(p * 4.1 + 3.1) * 0.125 + gn(p * 8.3 + 5.3) * 0.0625; }
vec3 sRGBg(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }`)
      .replace('#include <map_fragment>', `
vec3 N = normalize(vGN);
float n1 = gf(vGW * 2.2), n2 = gf(vGW * 9.0 + 4.0), n3 = gf(vGL * 6.0 + vTone * 10.0);
// granite base with crystals
vec3 granite = mix(sRGBg(0.56, 0.55, 0.51), sRGBg(0.74, 0.73, 0.68), n2) * (0.8 + 0.35 * vTone);
// algae: everywhere below ~1.4 m above the water, thinner on tops; dark green-olive, slimy
float hAbove = vGW.y - uLvl;
float cover = smoothstep(2.6, 1.4, hAbove + (n1 - 0.5) * 1.2) * 0.85;
cover = max(cover, smoothstep(0.45, 0.7, n1 + 0.25 * (1.0 - N.y)) * 0.9);
cover *= 1.0 - smoothstep(0.8, 0.98, N.y) * smoothstep(0.62, 0.85, n3) * 0.5; // a few worn lighter tops
// bright moss cushions on the upward faces (target F01): yellow-green, velvety
float moss = smoothstep(0.25, 0.75, N.y) * smoothstep(0.36, 0.52, n1 + 0.15 * n2 + 0.12 * (vTone - 0.5)) * smoothstep(0.0, 0.6, hAbove);
moss *= smoothstep(0.24, 0.4, gf(vGW * 6.0 + 21.0) + 0.25 * (gf(vGW * 25.0) - 0.5)); // ragged cushions, bare granite between
vec3 algae = mix(sRGBg(0.16, 0.19, 0.09), sRGBg(0.25, 0.29, 0.14), n2);
algae = mix(algae, sRGBg(0.40, 0.43, 0.19), smoothstep(0.6, 0.85, n1) * 0.55); // dried olive
algae = mix(algae, sRGBg(0.13, 0.17, 0.07), smoothstep(0.5, 0.2, n3) * 0.5);
cover *= 0.25 + 0.45 * vTone;
vec3 col = mix(granite, algae * (0.7 + 0.6 * fract(vTone * 7.31)), cover);
col *= 0.78 + 0.4 * fract(vTone * 3.17);
col = mix(col, mix(sRGBg(0.27, 0.31, 0.12), sRGBg(0.44, 0.46, 0.20), n2) * (0.8 + 0.4 * n3), moss);
// wet dark undersides / sides (spray, last tide): darker and glossy
float side = 1.0 - smoothstep(-0.1, 0.55, N.y);
col *= mix(1.0, 0.75, side * (1.0 - moss));
// granite grain: feldspar speckle, dark pits, grey crust lichen blotches
col *= 0.55 + 0.9 * gf(vGW * 22.0 + 2.0) * (0.7 + 0.6 * gf(vGW * 70.0));
col *= mix(1.0, 0.4, smoothstep(0.56, 0.72, gf(vGW * 9.0 + 13.0))); // dark lichen / pitted weathering
col = mix(col, sRGBg(0.66, 0.66, 0.62), smoothstep(0.62, 0.74, gf(vGW * 16.0 + 31.0)) * 0.45 * (1.0 - moss)); // pale crust lichen
col *= 0.75 + 0.5 * gf(vGL * 3.0 + vTone * 17.0); // per-block mottling
col = mix(col, sRGBg(0.52, 0.52, 0.47), smoothstep(0.62, 0.75, gf(vGW * 5.0 + 7.0)) * (1.0 - moss) * 0.35);
// wet dark band near the waterline + silt stain at the toe
float wetb = smoothstep(0.7, 0.0, hAbove);
col *= mix(1.0, 0.7, wetb);
col = mix(col, sRGBg(0.30, 0.29, 0.26), smoothstep(0.3, -0.1, hAbove) * 0.5);
// packed mound: the lower part of every block sits in the shadowed, wet gaps between its neighbours
col *= 0.3 + 0.7 * smoothstep(-0.45, 0.15, vGL.y + 0.08 * (n1 - 0.5));
diffuseColor.rgb = col;
float gRough = mix(mix(0.9, 0.45, cover) - 0.28 * wetb * (1.0 - moss) + 0.3 * side, 0.85, moss);
`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, 0.12, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 bump = (vec3(gf(vGW * 14.0) - 0.5, gf(vGW * 14.0 + 4.0) - 0.5, gf(vGW * 14.0 + 9.0) - 0.5) * 0.9 + vec3(gf(vGW * 45.0) - 0.5, 0.0, gf(vGW * 45.0 + 2.0) - 0.5) * 0.5);
  vec3 nw = normalize(N + bump - N * dot(bump, N));
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz); }`);
  };
  mat.customProgramCacheKey = () => 'msm-groyne-v3';
  return mat;
}

function coreMaterial(levels) {
  // dark wet algae-covered rubble fill between the blocks
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.06, 0.06, 0.045, THREE.SRGBColorSpace), roughness: 0.95, side: THREE.DoubleSide });
  void levels;
  return m;
}
