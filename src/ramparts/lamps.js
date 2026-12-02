// Night lamps of the wide shots (F07 blue hour, F10 night): wall-mounted lanterns at the foot of the outer city walls
// (warm pools fanning up and down the masonry, the bright heads read as a dotted line of lamps along the rampart base
// and are mirrored in the wet sand / sea), plus the small lamps along the passerelle railing.
// Visible heads are additive point sprites (no light cost); only the lanterns on the wall faces that look toward the
// camera get an addLight (budget: ~20 of the 96 many-lights).
import * as THREE from 'three';
import { ATMO_PARS_GLSL, atmoUniforms, addLight } from '../core/atmosphere.js';

const on = (tod) => THREE.MathUtils.smoothstep(tod.night ?? 0, 0.25, 0.7);

// pts: [{ p:[x,y,z], s: size m, k: brightness, c:[r,g,b] }]
export function lampSprites(ctx, pts, name = 'lamp-heads') {
  const pos = [], col = [], siz = [];
  for (const q of pts) { pos.push(...q.p); const c = q.c || [1.0, 0.72, 0.42]; col.push(c[0] * q.k, c[1] * q.k, c[2] * q.k); siz.push(q.s); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(siz, 1));
  const uni = { ...atmoUniforms(), uOn: { value: on(ctx.tod) }, uPx: { value: ctx.renderer.getDrawingBufferSize(new THREE.Vector2()).y } };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec3 color; attribute float size; varying vec3 vC; varying vec3 vW; varying float vA; uniform float uPx;
void main() {
  vC = color; vW = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float px = size * uPx * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
  vA = clamp(px / 2.0, 0.08, 1.0);          // sub-pixel heads keep their energy (fewer, brighter pixels)
  gl_PointSize = max(px, 2.0);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${ATMO_PARS_GLSL}
varying vec3 vC; varying vec3 vW; varying float vA; uniform float uOn;
void main() {
  vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
  float a = (exp(-r * r * 9.0) + 0.25 * exp(-r * r * 2.5)) * vA;
  if (a < 0.002) discard;
  vec3 att = msmApplyAtmosphere(vec3(1.0), vW) - msmApplyAtmosphere(vec3(0.0), vW);
  gl_FragColor = vec4(vC * uOn * a * att, 1.0);
}`,
  });
  mat.userData.noAtmosphere = true;
  const pts3 = new THREE.Points(g, mat); pts3.frustumCulled = false; pts3.renderOrder = 3; pts3.name = name;
  ctx.onTod((tod) => { uni.uOn.value = on(tod); });
  return pts3;
}

// stations: per wall [{ x, z, nx, nz, foot, top }] at 1 m steps along the outer face (n = outward)
export function buildWallLamps(ctx, walls) {
  const F0 = ctx.focus.length ? ctx.focus[0] : null;
  if (!F0 || Math.hypot(F0.x, F0.z) < 250) return null; // wide shots only
  const shot = ctx.params?.shot;
  const GAIN = { F07: 1.0, F10: 1.0 }[shot] ?? 0.7;
  const rng = ctx.rng('wall-lamps');
  const heads = [], lit = [];
  for (const W of walls) {
    let next = rng.range(4, 14);
    for (let i = 0; i < W.length; i++) {
      if (i < next) continue;
      const s = W[i];
      next = i + rng.range(12, 19);
      if (s.foot > 14 || s.top - s.foot < 4) continue; // walls standing on the sand / esplanade only
      const tx = F0.x - s.x, tz = F0.z - s.z, tl = Math.hypot(tx, tz);
      const face = (s.nx * tx + s.nz * tz) / tl;
      if (face < -0.2) continue;
      const y = s.foot + rng.range(2.2, 3.2);
      const p = [s.x + s.nx * 0.35, y, s.z + s.nz * 0.35];
      heads.push({ p, s: 0.9, k: 260 * GAIN, c: [1.0, 0.66, 0.36] });
      if (face > 0.15) lit.push({ p, face, d: tl, n: [s.nx, s.nz] });
    }
  }
  // the lanterns that light their wall: nearest the camera first (the far side reads by its heads only)
  lit.sort((a, b) => a.d - b.d);
  const c = [1.0, 0.62, 0.32];
  const hs = [];
  for (const q of lit.slice(0, 22)) {
    const h = addLight({ pos: [q.p[0] + q.n[0] * 0.25, q.p[1], q.p[2] + q.n[1] * 0.25], color: c, intensity: 0, range: 22 });
    hs.push(h);
  }
  // low granite faces between the walls and the village that look toward the camera (F07: the big south face under
  // the west village reads as a dark moss wall without them; the real ones are washed warm from floods on the sand)
  const rf = [];
  const RF = ctx.registry.rockFields;
  if (RF?.rock) {
    const { W, H, x0, z0, px } = RF; const rk = RF.rock; const cand = [];
    for (let j = 0; j < H; j += 3) for (let i = 0; i < W; i += 3) {
      const k = j * W + i; if (rk.mask[k] < 0.5 || rk.slope[k] < 30) continue;
      const x = x0 + i * px, z = z0 + j * px, y = rk.R[k];
      if (y < 6 || y > 38) continue;
      const nl = Math.hypot(rk.nx[k], rk.nz[k]) || 1, nx = rk.nx[k] / nl, nz = rk.nz[k] / nl;
      const tx = F0.x - x, tz = F0.z - z, tl = Math.hypot(tx, tz);
      const face = (nx * tx + nz * tz) / tl; if (face < 0.35) continue;
      cand.push({ x, z, y, nx, nz, s: face * rk.slope[k] / tl });
    }
    cand.sort((a, b) => b.s - a.s);
    const pick = [];
    for (const p of cand) { if (pick.length >= 6) break; if (pick.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 22)) pick.push(p); }
    for (const p of pick) {
      const lx = p.x + p.nx * 16, lz = p.z + p.nz * 16;
      const pos = [lx, Math.max(ctx.site.groundAt(lx, lz), 4) + 0.8, lz];
      const h = addLight({ pos, dir: [p.x - lx, p.y + 5 - pos[1], p.z - lz], angle: 32, penumbra: 0.9, color: [1.0, 0.7, 0.42], intensity: 0 });
      rf.push(h);
    }
    console.log('[ramparts] rock foot floods', pick.length, 'of', cand.length);
  }
  const LUX = 127500;
  const apply = (tod) => {
    const expo = ctx.registry.sun?.exposure ?? 1;
    const k = on(tod) * expo / LUX * 0.3 * (tod.floodBoost ?? 1) * GAIN;
    for (const h of hs) h.setIntensity(6000 * k * Number(ctx.params?.wlk ?? 1));
    for (const h of rf) h.setIntensity(3.6e5 * k * Number(ctx.params?.rfk ?? 1));
  };
  ctx.onTod(apply); apply(ctx.tod);
  const group = new THREE.Group(); group.name = 'wall-lamps';
  group.add(lampSprites(ctx, heads));
  console.log('[ramparts] wall lamps', heads.length, 'lit', hs.length);
  return group;
}
