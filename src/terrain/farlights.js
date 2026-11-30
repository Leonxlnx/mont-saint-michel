// Tiny warm lights of the far villages, farms and roads along the Normandy / Brittany coasts at dusk and night
// (emissive points, intensity from ctx.tod.night). Aerial perspective applied like every other surface.
import * as THREE from 'three';
import { ATMO_PARS_GLSL, atmoUniforms } from '../core/atmosphere.js';

export function buildFarLights(ctx, hf) {
  const rng = ctx.rng('farlights');
  const site = ctx.site;
  const pos = [], col = [], siz = [];
  const land = (x, z) => site.bayAt(x, z);
  const villages = [];
  let tries = 0;
  while (villages.length < 170 && tries++ < 20000) {
    const r = rng.range(2600, 23000), a = rng.range(0, Math.PI * 2);
    const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const h = land(x, z);
    if (h < 7.6 || h > 120) continue;
    const sl = Math.abs(land(x + 50, z) - land(x - 50, z)) + Math.abs(land(x, z + 50) - land(x, z - 50));
    if (sl > 25) continue;
    villages.push({ x, z, n: Math.floor(rng.range(3, 1) + Math.pow(rng.next(), 2.2) * 60), rad: rng.range(60, 320) });
  }
  const push = (x, z, warm, s) => {
    const y = land(x, z) + rng.range(2, 7);
    pos.push(x, y, z);
    const c = warm > 0.85 ? [1.0, 0.85, 0.65] : warm > 0.25 ? [1.0, 0.62, 0.3] : [1.0, 0.5, 0.18];
    const k = rng.range(0.5, 1.4);
    col.push(c[0] * k, c[1] * k, c[2] * k); siz.push(s);
  };
  for (const v of villages) {
    for (let i = 0; i < v.n; i++) {
      const x = v.x + rng.normal() * v.rad, z = v.z + rng.normal() * v.rad;
      if (land(x, z) < 7.0) continue;
      push(x, z, rng.next(), rng.range(0.7, 1.3));
    }
  }
  // road lights between some neighbouring villages
  for (let i = 0; i < villages.length; i++) {
    if (!rng.chance(0.35)) continue;
    const a = villages[i]; let b = null, bd = 1e9;
    for (let j = 0; j < villages.length; j++) { if (j === i) continue; const d = Math.hypot(villages[j].x - a.x, villages[j].z - a.z); if (d < bd) { bd = d; b = villages[j]; } }
    if (!b || bd > 4000) continue;
    const n = Math.floor(bd / 90);
    for (let k = 1; k < n; k++) { const t = k / n; const x = a.x + (b.x - a.x) * t + rng.normal() * 6, z = a.z + (b.z - a.z) * t + rng.normal() * 6; if (land(x, z) > 7) push(x, z, 0.1, 0.8); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(siz, 1));
  const uni = { ...atmoUniforms(), uNight: { value: ctx.tod.night || 0 }, uPx: { value: ctx.renderer.getDrawingBufferSize(new THREE.Vector2()).y } };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec3 color; attribute float size; varying vec3 vC; varying vec3 vW; varying float vA; uniform float uPx;
void main() {
  vC = color; vW = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = -mv.z;
  float px = size * 3.0 * uPx * projectionMatrix[1][1] * 0.5 / d; // ~3 m lamp glow
  vA = clamp(px / 1.6, 0.05, 1.0);
  gl_PointSize = max(px, 1.6);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${ATMO_PARS_GLSL}
varying vec3 vC; varying vec3 vW; varying float vA; uniform float uNight;
void main() {
  vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
  float a = exp(-r * r * 4.0) * vA;
  if (a < 0.003) discard;
  vec3 col = vC * 14.0 * smoothstep(0.25, 0.75, uNight) * a;
  // atmosphere on an additive emitter: only the transmittance matters
  vec3 att = msmApplyAtmosphere(vec3(1.0), vW) - msmApplyAtmosphere(vec3(0.0), vW);
  gl_FragColor = vec4(col * att, 1.0);
}`,
  });
  mat.userData.noAtmosphere = true;
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 2;
  const group = new THREE.Group(); group.name = 'far-lights'; group.add(pts);
  ctx.onTod((tod) => { uni.uNight.value = tod.night || 0; });
  return { group, count: pos.length / 3 };
}
