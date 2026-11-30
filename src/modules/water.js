// WATER: river + tide water surfaces with real planar reflections (shared mirror, src/water/mirror.js), Fresnel,
// a long-exposure smooth surface (very soft broad undulations, no ripple pattern), turbid silty body colour and
// shallow edges that fade into the wet sand below (depth from the terrain height grids).
// Levels are chosen from the DTM/DSM so the R01 view matches (river channel full, bars and flats wet) and exported
// as ctx.registry.water = { river, sea }.
import * as THREE from 'three';
import { getMirror, MIRROR_GLSL } from '../water/mirror.js';
import { GROUND_GLSL } from '../terrain/material.js';
import { NOISE_GLSL } from '../core/glsl.js';
import { waterLevels } from '../water/levels.js';

export async function build(ctx) {
  const levels = ctx.registry.water || waterLevels(ctx);
  ctx.registry.water = levels;
  const mirror = getMirror(ctx);
  mirror.level = levels.sea;
  mirror.uniforms.uMirrorOn.value = 1;

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, depthWrite: true });
  mat.userData.noSSAO = true;
  // terrain may be built after water (test deps order): resolve its height grids lazily at compile time
  const hasGround = () => !!ctx.registry.terrain;
  mat.onBeforeCompile = (sh) => {
    const U = { ...(hasGround() ? ctx.registry.terrain.groundUniforms : {}), ...mirror.uniforms, uLevel: { value: levels.sea } };
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWW; uniform float uLevel;
${NOISE_GLSL}
${hasGround() ? GROUND_GLSL : 'vec2 msmGround(vec2 xz) { return vec2(-10.0); }'}
${MIRROR_GLSL}
vec3 sRGBw(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }`)
      .replace('#include <map_fragment>', `
vec3 wp = vWW;
float camD = length(wp - cameraPosition);
vec2 gg = msmGround(wp.xz);
float depth = uLevel - gg.x;
// broad, very soft undulations (long exposure): low-frequency gradient only, fades with distance
vec2 q = wp.xz;
float e = 1.5;
float f0 = msm_fbm(q * 0.035, 3), fx = msm_fbm((q + vec2(e, 0.0)) * 0.035, 3), fz = msm_fbm((q + vec2(0.0, e)) * 0.035, 3);
vec2 grad = vec2(fx - f0, fz - f0) / e;
// faint flow streaks along the channel (stretched noise)
float st = msm_gnoise(vec2(q.x * 0.6, q.y * 0.04)) * 0.5 + msm_gnoise(vec2(q.x * 1.7, q.y * 0.11) + 3.0) * 0.25;
vec2 wn = grad * 0.9 + vec2(st, 0.0) * 0.012;
wn *= 1.0 - smoothstep(150.0, 900.0, camD) * 0.7;
// turbid silty water: brown-grey body; shallow -> the wet sand shows through (alpha)
vec3 body = mix(sRGBw(0.24, 0.22, 0.18), sRGBw(0.17, 0.16, 0.14), smoothstep(0.2, 1.5, depth));
diffuseColor.rgb = body;
float wa = smoothstep(0.0, 0.22, depth);
diffuseColor.a = wa;
vec3 wN = normalize(vec3(-wn.x, 1.0, -wn.y));
`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
if (uMirrorOn > 0.5) {
  vec3 mr = msmMirror(wp, wN.xz * 0.25, 0.6);
  radiance = mix(radiance, mr, msmMirrorW);
}
#endif`);
    if (!hasGround()) sh.fragmentShader = sh.fragmentShader.replace('float depth = uLevel - gg.x;', 'float depth = 2.0;');
  };
  mat.customProgramCacheKey = () => 'msm-water-v1' + (hasGround() ? 'g' : '');

  // one big plane at the level (terrain occludes it where higher); rings get coarser away from the mount
  const g = new THREE.PlaneGeometry(64000, 64000, 128, 128); g.rotateX(-Math.PI / 2);
  const plane = new THREE.Mesh(g, mat);
  plane.position.y = levels.sea;
  plane.renderOrder = 1;
  plane.receiveShadow = true; plane.castShadow = false;
  plane.frustumCulled = false;
  plane.name = 'water-sea';
  ctx.scene.add(plane);
  mirror.hide.push(plane);
  ctx.stats.water_tris = g.index.count / 3;
  return { plane, levels };
}

export const testViews = [
  // R01-like: from the groyne, looking north at the mount across the Couesnon
  { pos: [-60, 5.55, 430], target: [-69.6, 81.2, -69.9], fov: 67, tod: { sunEl: -2.5, sunAz: 300, night: 0.6 } },
  // low view along the channel west of the mount
  { pos: [-180, 4.5, 260], target: [-20, 20, -40], fov: 45, tod: { sunEl: 3, sunAz: 292, night: 0 } },
  // aerial over the flats, sunset
  { pos: [-700, 120, 900], target: [0, 10, 0], fov: 40, tod: { sunEl: 0.5, sunAz: 300, night: 0.1 } },
];
export const testDeps = ['terrain'];
