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
    const U = { ...(hasGround() ? ctx.registry.terrain.groundUniforms : {}), ...mirror.uniforms, uLevel: { value: levels.sea }, uChop: { value: levels.chop ?? 0.15 } };
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWW; uniform float uLevel, uChop;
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
diffuseColor.a = max(wa, smoothstep(0.7, 1.0, uChop)); // night sea: no wet-sand mirror showing through the shallows
vec3 wN = normalize(vec3(-wn.x, 1.0, -wn.y));
`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
if (uMirrorOn > 0.5) {
  // vertical streaks: micro-facets stretch reflections along the view (7 taps in mirror-image y)
  float sk = 0.010 + 0.02 * smoothstep(60.0, 900.0, camD);
  vec3 mr = vec3(0.0); float ws = 0.0, cw = 0.0;
  for (int k = -3; k <= 3; k++) {
    float fk = float(k); float w = exp(-fk * fk * 0.22);
    float jit = msm_gnoise(vec2(wp.x * 0.9 + fk * 3.1, wp.z * 0.05)) * 0.35;
    // wave bands (crests across the view) shift the reflection up/down per band -> broken, streaky reflection
    float band = msm_gnoise(vec2(wp.x * 0.04 + fk * 0.7, wp.z * 0.9)) + 0.5 * msm_gnoise(vec2(wp.x * 0.11, wp.z * 2.3 + fk));
    mr += msmMirror(wp, wN.xz * 0.25 + vec2(0.0, (fk + jit) * sk * (1.0 + 2.5 * uChop) + band * 0.035 * uChop), 0.6 + uChop) * w; ws += w; cw += msmMirrorW * w;
  }
  mr /= ws; cw /= ws;
  // wave facets: with chop only the facets tilted toward the lights reflect them -> dashes and streaks, not a mirror
  // in reflected-image space: at grazing angles one pixel row spans tens of metres of sea, so the wave pattern
  // must live where the reflection is seen (image rows), not on the ground plane
  vec4 fcc = uMirrorMat * vec4(wp.x, uLevel, wp.z, 1.0); vec2 fu = fcc.xy / fcc.w;
  // long horizontal wavelets (crests across the view) rather than short sparkles
  float facet = smoothstep(0.05, 0.55, msm_gnoise(vec2(fu.x * 9.0, fu.y * 210.0)) + 0.45 * msm_gnoise(vec2(fu.x * 30.0 + 4.0, fu.y * 520.0)));
  float cv = saturate(dot(normalize(cameraPosition - wp), vec3(0.0, 1.0, 0.0)));
  float kc = smoothstep(0.7, 1.0, uChop); // night sea (F10): rows of short horizontal glints, Fresnel falloff
  if (kc > 0.0) {
    // night sea: the swell breaks the mirror into horizontal bands of short glints (rows); each row reflects the
    // scene from a slightly different height (no averaging), so the lamp columns stay aligned but broken.
    float B = smoothstep(-0.05, 0.45, msm_gnoise(vec2(fu.x * 2.0 + 0.7, fu.y * 16.0 + 0.6 * msm_gnoise(vec2(fu.x * 3.0, 1.0)))));
    float D = smoothstep(0.05, 0.5, msm_gnoise(vec2(fu.x * 14.0, fu.y * 230.0)) + 0.45 * msm_gnoise(vec2(fu.x * 50.0 + 4.0, fu.y * 520.0)));
    float rowId = floor(fu.y * 230.0 + 1.2 * msm_gnoise(vec2(fu.x * 5.0, fu.y * 30.0)));
    float r1 = msm_hash12(vec2(rowId, floor(fu.x * 60.0 + 10.0 * msm_hash12(vec2(rowId, 3.0)))));
    // each row returns light from a random height between its own mirror point and the horizon: the hot sources at
    // the mount's foot (lamps, lit wall feet) smear down into broken vertical columns
    vec2 hd = normalize(wp.xz - cameraPosition.xz);
    vec4 hc = uMirrorMat * vec4(cameraPosition.x + hd.x * 20000.0, uMirrorLevel, cameraPosition.z + hd.y * 20000.0, 1.0);
    float dyH = hc.y / hc.w - fu.y;
    float r2 = msm_hash12(vec2(rowId * 1.7, 9.0));
    vec3 m2 = msmMirror(wp, vec2(0.0, dyH * mix(0.45, 1.0, r1 * r1) + (r2 - 0.5) * 0.006), 0.0);
    // at night the swell only returns the hot sources (lamps, flood-lit wall feet) as glints; the dimmer mass of the
    // mount stays a faint warm sheen -> broken lamp columns, not a mirror image of the mount
    vec4 mcc = uMirrorMat * vec4(wp.x, uMirrorLevel, wp.z, 1.0); vec2 muv = clamp(mcc.xy / mcc.w, 0.001, 0.999);
    float avgL = dot(textureLod(uMirror, muv, 7.0).rgb, vec3(0.2126, 0.7152, 0.0722)) + 1e-5;
    float lL = dot(m2, vec3(0.2126, 0.7152, 0.0722));
    m2 *= 0.12 + 0.88 * smoothstep(1.2 * avgL, 5.0 * avgL, lL);
    float fall = 1.0 - smoothstep(0.035, 0.13, cv);
    mr = mix(mr, m2 * (0.04 + 1.1 * B * D) * fall, kc);
  }
  mr *= mix(1.0, 0.015 + 1.6 * facet * facet, uChop * 0.95 * (1.0 - kc));
  // dusk swell at mid chop (F02): long crests across the view; the faces toward the camera reflect the dark lower
  // sky / far shore (dark bands), the backs the bright sky (golden bands)
  float kd = smoothstep(0.2, 0.3, uChop) * (1.0 - smoothstep(0.6, 0.8, uChop));
  if (kd > 0.0) {
    vec2 vd = normalize(wp.xz - cameraPosition.xz); float dd = dot(wp.xz - cameraPosition.xz, vd), da = dot(wp.xz - cameraPosition.xz, vec2(-vd.y, vd.x));
    float wv = msm_gnoise(vec2(da * 0.025, dd * 0.22)) + 0.45 * msm_gnoise(vec2(da * 0.07 + 3.0, dd * 0.6));
    float band = smoothstep(-0.25, 0.25, wv);
    mr *= mix(1.0, 0.18 + 1.12 * band, kd * (1.0 - smoothstep(250.0, 900.0, camD)));
  }
  float gz = 1.0 - cv;
  float fres = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
  radiance = mix(radiance, mr * mix(1.25 + 1.2 * gz * gz * gz, 1.4 * fres, kc), cw); // sheen of silty water (calibrated to the film targets)
}
#endif`);
    if (!hasGround()) sh.fragmentShader = sh.fragmentShader.replace('float depth = uLevel - gg.x;', 'float depth = 2.0;');
  };
  mat.customProgramCacheKey = () => 'msm-water-v2' + (hasGround() ? 'g' : '');

  // one big plane at the level (terrain occludes it where higher); rings get coarser away from the mount
  const g = new THREE.PlaneGeometry(140000, 140000, 256, 256); g.rotateX(-Math.PI / 2);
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
