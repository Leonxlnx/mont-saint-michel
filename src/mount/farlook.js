// Far-LOD look for the mount seen from 300-1000 m (film shots F01/F02/F03/F10). Chained onto other modules' materials
// with a camera-distance blend, so close shots (F04..F09) render exactly as before.
//   stone: block / patch tone mosaic (texture detail is lost in the mips at 0.2-0.5 m per pixel), greyer granite,
//          and at night floodlight that is strongest low on the walls (lamps sit at the wall feet) and fades upward
//   roof:  dark blue-grey slate instead of the sky-tinted lavender
import * as THREE from 'three';
import { NOISE_GLSL } from '../core/glsl.js';

export const MT = { uMtNight: { value: 0 }, uMtShift: { value: 0 }, uMtRockK: { value: 1 } };
// per-shot pull-in of the far-look blend (m): F07 sees the rock / abbey from 200-320 m at blue hour, where the near
// materials (moss-dark rock faces, cream walls) read wrong at 0.1-0.2 m per pixel
const SHIFT = { F07: 95 };
// per-shot far rock albedo trim (F10 night: the floods wash the pale far granite to cream; target rock reads dark grey)
const ROCKK = { F10: 0.45 };

export function trackNight(ctx) {
  const set = (tod) => { MT.uMtNight.value = THREE.MathUtils.smoothstep(tod.night ?? 0, 0.25, 0.7); };
  set(ctx.tod); ctx.onTod(set);
  MT.uMtShift.value = Number(ctx.params?.mtshift ?? SHIFT[ctx.params?.shot] ?? 0);
  MT.uMtRockK.value = Number(ctx.params?.mtrock ?? ROCKK[ctx.params?.shot] ?? 1);
}

function chain(mat, key, edit) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uMtNight = MT.uMtNight; sh.uniforms.uMtShift = MT.uMtShift; sh.uniforms.uMtRockK = MT.uMtRockK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMtW; varying vec3 vMtN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec4 mtp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mtp = instanceMatrix * mtp;
#endif
  vMtW = (modelMatrix * mtp).xyz; vec3 mtn = mat3(modelMatrix) * objectNormal; vMtN = mtn / max(length(mtn), 1e-5); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMtW; varying vec3 vMtN; uniform float uMtNight, uMtShift, uMtRockK;\n' +
      (sh.fragmentShader.includes('msm_vnoise') ? '' : NOISE_GLSL) +
      'float mtFarK(float a, float b) { return smoothstep(a - uMtShift, b - uMtShift, distance(vMtW, cameraPosition)); }\n');
    edit(sh);
  };
  mat.customProgramCacheKey = () => prevKey() + '|mt-' + key;
}

// o: { near, far } blend distances (m), dark (albedo gain far), grey (desaturation), mosaic (tone amplitude), grad (night height gradient)
export function farStone(mat, o = {}) {
  const near = (o.near ?? 330).toFixed(1), far = (o.far ?? 420).toFixed(1);
  const f = (v) => Number(v).toFixed(3);
  chain(mat, `stone${near}${far}${o.dark}${o.grey}${o.mosaic}${o.grad}${o.openings}`, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float mtF = mtFarK(${near}, ${far});
  if (mtF > 0.0) {
    vec3 p = vMtW; vec3 n = vMtN / max(length(vMtN), 1e-5);
    float hz = abs(n.x) > abs(n.z) ? p.z : p.x;
    float row = floor(p.y / 0.5);
    float blk = msm_hash12(vec2(floor(hz / 1.1 + row * 0.5), row));
    float pat = msm_vnoise(vec2(hz * 0.33, p.y * 0.45) + 3.7) * 0.65 + msm_vnoise(vec2(hz * 1.3, p.y * 0.21) + 9.1) * 0.35;
    float vband = msm_vnoise(vec2(hz * 0.9, p.y * 0.04) + 17.0);
    float tone = 1.0 + ${f(o.mosaic ?? 1)} * (0.16 * (blk - 0.5) + 0.42 * (pat - 0.5) - 0.22 * smoothstep(0.55, 0.85, vband));
    vec3 g = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(1.0, 0.97, 0.92);
    vec3 c = mix(diffuseColor.rgb, g, ${f(o.grey ?? 0.35)}) * ${f(o.dark ?? 0.82)} * max(tone, 0.3);
    // openings and buttress shadows read as a dark rhythm on the big walls from afar (the modelled ones are sparse)
    if (${o.openings ? '1' : '0'} == 1 && abs(n.y) < 0.3 && p.y > 48.0 && p.y < 104.0) {
      vec2 cell = vec2(hz / 4.6, (p.y - 1.3) / 6.2); vec2 ci = floor(cell); vec2 cf = fract(cell);
      float has = step(0.45, msm_hash12(ci + 0.37 * floor(hz / 37.0)));
      float win = has * step(abs(cf.x - 0.5), 0.17) * step(abs(cf.y - 0.45), 0.3);
      float but = step(abs(fract(hz / 9.2) - 0.5), 0.045) * (0.5 + 0.5 * msm_hash12(vec2(floor(hz / 9.2), 3.0)));
      c *= (1.0 - 0.92 * win) * (1.0 - 0.6 * but);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, c, mtF);
  }
}`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float mtF = mtFarK(${near}, ${far}) * uMtNight;
  // floods at the wall feet: bright low, fading up the walls (world height of the abbey walls ~50..110 m)
  float gy = mix(${f(1 + (o.grad ?? 0.35))}, ${f(1 - (o.grad ?? 0.35) * 1.2)}, smoothstep(${f(o.y0 ?? 52)}, ${f(o.y1 ?? 105)}, vMtW.y));
  reflectedLight.directDiffuse *= mix(1.0, gy, mtF);
}`);
  });
}

export function farRoof(mat, o = {}) {
  const near = (o.near ?? 330).toFixed(1), far = (o.far ?? 420).toFixed(1);
  const f = (v) => Number(v).toFixed(3);
  chain(mat, `roof${near}${far}${o.dark}${o.grey}`, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float mtF = mtFarK(${near}, ${far});
  vec3 g = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(0.78, 0.93, 1.28);
  float pat = msm_vnoise(vMtW.xz * 0.6 + vMtW.y * 0.3) - 0.5;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, g, ${f(o.grey ?? 0.7)}) * ${f(o.dark ?? 0.6)} * (1.0 + 0.3 * pat), mtF);
}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, ${f(o.rough ?? 0.45)}, mtFarK(${near}, ${far}));`);
  });
}

// leaves seen from afar at dusk: the crowns read lush yellow-green where the floods catch them (the warm 3000 K floods
// on the atlas green otherwise give a muddy brown). o: { gain, tint:[r,g,b] }
export function farLeaf(mat, o = {}) {
  const near = (o.near ?? 240).toFixed(1), far = (o.far ?? 360).toFixed(1);
  const t = o.tint ?? [0.95, 1.3, 0.55], g = (o.gain ?? 1.5).toFixed(3);
  const v = `vec3(${t.map((x) => Number(x).toFixed(3)).join(', ')})`;
  chain(mat, `leaf${near}${far}${g}${t}`, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float mtF = mtFarK(${near}, ${far});
  float pat = msm_vnoise(vMtW.xz * 0.35 + vMtW.y * 0.2);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * ${v} * ${g} * (0.75 + 0.5 * pat), mtF);
  // alpha-tested leaf cards thin out in the mips at distance (crowns read as bare twigs): restore the coverage
  diffuseColor.a *= mix(1.0, ${(o.cover ?? 2.2).toFixed(2)}, mtFarK(${(o.coverNear ?? 150).toFixed(1)}, ${(o.coverFar ?? 320).toFixed(1)}));
}`);
  });
}

// ramparts shared stone material (src/ramparts/stone.js, kind in vStone.x): from afar the rubble terrace / retaining
// walls on the rock read as flat cream planes; make them grey weathered masonry with tone patches. The outer city
// walls (kind 0/1) keep their pale granite but get block / patch variation so the band is not a flat strip.
export function farRamp(mat, o = {}) {
  const near = (o.near ?? 260).toFixed(1), far = (o.far ?? 360).toFixed(1);
  chain(mat, `ramp${near}${far}${o.v ?? 1}`, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float mtF = mtFarK(${near}, ${far});
  if (mtF > 0.0) {
    vec3 p = vMtW; vec3 n = vMtN / max(length(vMtN), 1e-5);
    float hz = abs(n.x) > abs(n.z) ? p.z : p.x;
    float kind = floor(vStone.x + 0.5);
    float rub = (kind == 4.0 || kind == 9.0 || kind == 2.0) ? 1.0 : 0.0;
    rub = max(rub, smoothstep(30.0, 38.0, p.y)); // walls high on the rock (terraces, abbey outworks), not the pale outer band
    float pat = msm_vnoise(vec2(hz * 0.3, p.y * 0.5) + 5.3) * 0.6 + msm_vnoise(vec2(hz * 1.1, p.y * 0.9) + 1.7) * 0.4;
    float vband = msm_vnoise(vec2(hz * 0.7, p.y * 0.05) + 31.0);
    float tone = 1.0 + 0.45 * (pat - 0.5) - 0.25 * smoothstep(0.55, 0.85, vband) * (1.0 - abs(n.y));
    vec3 g = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(1.0, 0.97, 0.92);
    vec3 cr = mix(diffuseColor.rgb, g, 0.6) * 0.55 * tone;    // rubble / terrace walls: grey, darker
    vec3 cw = diffuseColor.rgb * (0.85 + 0.3 * (tone - 1.0) + 0.15);   // city walls: keep pale, add variation
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(cw, cr, rub), mtF);
  }
}`);
  });
}

// granite rock skin from afar: grey granite masses (the warm floods + brown weathering read as mud at 0.3-0.6 m/px),
// paler sky/flood-facing tops and edges, dark crevices and overhangs. o: { gain, grey }
export function farRock(mat, o = {}) {
  const near = (o.near ?? 250).toFixed(1), far = (o.far ?? 380).toFixed(1);
  const f = (v) => Number(v).toFixed(3);
  chain(mat, `rock${near}${far}${o.gain}${o.grey}`, (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float mtF = mtFarK(${near}, ${far});
  if (mtF > 0.0) {
    vec3 n = vMtN / max(length(vMtN), 1e-5);
    vec3 g = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(1.0, 0.98, 0.95);
    float pat = msm_vnoise(vMtW.xz * 0.12 + vMtW.y * 0.1) * 0.6 + msm_vnoise(vMtW.xz * 0.5 + vMtW.y * 0.4) * 0.4;
    float edge = smoothstep(-0.2, 0.6, n.y) * 0.5 + 0.5 * smoothstep(0.3, 0.8, pat);
    float crev = 1.0 - smoothstep(-0.1, -0.5, n.y) * 0.6;
    vec3 c = mix(diffuseColor.rgb, g, ${f(o.grey ?? 0.55)}) * ${f(o.gain ?? 1.5)} * uMtRockK * (0.6 + 0.6 * edge) * crev;
    diffuseColor.rgb = mix(diffuseColor.rgb, c, mtF);
  }
}`);
  });
}
