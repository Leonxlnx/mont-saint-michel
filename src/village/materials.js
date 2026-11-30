// Village materials. Albedo alpha = roughness, normal alpha = cavity (darkens albedo). World-space macro variation.
import * as THREE from 'three';
import { NOISE_GLSL } from '../core/glsl.js';

export const VIL = {
  uLit: { value: 0 },        // window / lantern emission gain (0 day .. 1 night)
  uWet: { value: 0 },        // wet ground (dusk / night look)
  uGlassAlbedo: { value: new THREE.Color(0.018, 0.02, 0.022) },
};

function patch(mat, { roughA = true, cav = true, macro = 0, wet = 0, glass = false, emissiveVC = false, uvScale = null, streaks = 0, algae = 0, moss = 0, interior = false, glassT = false } = {}) {
  const key = `vil2|${roughA}|${cav}|${macro}|${wet}|${glass}|${emissiveVC}|${uvScale}|${streaks}|${algae}|${moss}|${interior}|${glassT}`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = VIL.uLit; sh.uniforms.uWet = VIL.uWet; sh.uniforms.uGlassAlbedo = VIL.uGlassAlbedo;
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = vs.replace('#include <common>', '#include <common>\nvarying vec3 vVilW;\nvarying vec3 vVilN;' + (interior ? '\nattribute float aoBake;\nvarying float vEmit;' : ''));
    vs = vs.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvVilN = normalize(mat3(modelMatrix) * objectNormal);' + (interior ? '\nvEmit = aoBake;' : ''));
    if (uvScale) vs = vs.replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_MAP
        vMapUv *= ${uvScale.toFixed(5)};
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv *= ${uvScale.toFixed(5)};
      #endif`);
    vs = vs.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
        vVilW = (modelMatrix * wp).xyz; }`);
    fs = fs.replace('#include <common>', '#include <common>\nvarying vec3 vVilW;\nvarying vec3 vVilN;\nuniform float uLit, uWet;\nuniform vec3 uGlassAlbedo;\n' + (interior ? 'varying float vEmit;\n' : '') + NOISE_GLSL);
    if (roughA) fs = fs.replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
      #ifdef USE_MAP
        roughnessFactor *= texture2D(map, vMapUv).a;
      #endif
      ${wet ? `roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.3, vilWet); roughnessFactor = mix(roughnessFactor, 0.05, vilPud);` : ''}`);
    let after = '';
    if (macro > 0) after += `{ float mn = msm_vnoise(vVilW.xz * 0.21 + vVilW.y * 0.17) - 0.5; float mn2 = msm_vnoise(vVilW.xz * 1.3 + vVilW.y * 0.9) - 0.5;
        diffuseColor.rgb *= 1.0 + ${macro.toFixed(2)} * (mn * 0.9 + mn2 * 0.35); }`;
    if (streaks > 0) after += `{ float s = msm_vnoise(vec2((vVilW.x + vVilW.z) * 5.0, vVilW.y * 0.25)); float s2 = msm_vnoise(vec2((vVilW.x - vVilW.z) * 9.0, vVilW.y * 0.4));
        diffuseColor.rgb *= 1.0 - ${streaks.toFixed(2)} * smoothstep(0.55, 0.9, s) * (0.6 + 0.4 * s2); }`;
    if (wet) after += `float vilWet = uWet * (0.55 + 0.45 * smoothstep(0.3, 0.7, msm_vnoise(vVilW.xz * 0.35)));
      float vilPud = uWet * smoothstep(0.66, 0.74, msm_vnoise(vVilW.xz * 0.45) * 0.7 + msm_vnoise(vVilW.xz * 2.1) * 0.3) * step(0.6, vVilN.y);
      diffuseColor.rgb *= mix(1.0, 0.6, vilWet) * mix(1.0, 0.75, vilPud);`;
    if (algae > 0) after += `{ float north = smoothstep(0.2, 0.9, -vVilN.z) * (1.0 - abs(vVilN.y));
      float an = smoothstep(0.35, 0.75, msm_vnoise(vVilW.xz * 0.9 + vVilW.y * 0.6) * 0.7 + msm_vnoise(vVilW.xz * 4.0 + vVilW.y * 3.0) * 0.3);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.78, 0.5), north * an * ${algae.toFixed(2)});
      float salt = smoothstep(0.72, 0.8, msm_vnoise(vVilW.xz * 1.7 + vVilW.y * 2.3)) * (1.0 - abs(vVilN.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), salt * 0.25); }`;
    if (moss > 0) after += `{ float mn = smoothstep(0.5, 0.8, msm_vnoise(vVilW.xz * 1.3 + vVilW.y) * 0.65 + msm_vnoise(vVilW.xz * 6.0) * 0.35);
      float north = 0.35 + 0.65 * smoothstep(-0.1, 0.5, -vVilN.z);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.13, 0.05), mn * north * ${moss.toFixed(2)} * step(0.2, vVilN.y));
      float li = smoothstep(0.78, 0.86, msm_vnoise(vVilW.xz * 9.0 + vVilW.y * 3.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.47, 0.2), li * 0.5 * step(0.2, vVilN.y)); }`;
    if (glass) after += `diffuseColor.rgb = uGlassAlbedo;`;
    fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + after);
    if (cav) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP
        diffuseColor.rgb *= mix(0.5, 1.0, texture2D(normalMap, vNormalMapUv).a);
      #endif`);
    if (emissiveVC) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance = vColor.rgb * uLit;`);
    if (interior) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance = vColor.rgb * vEmit * uLit;`);
    if (glassT) fs = fs.replace('#include <opaque_fragment>', `gl_FragColor = vec4(totalDiffuse * diffuseColor.a + totalSpecular, diffuseColor.a);`);
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

export function makeMaterials(T) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  // UV conventions: geometry UVs in metres. Textures: masonry tile 3 m, slate 2 m, setts 2 m, wood 1 m, plaster 2 m.
  M.stone = patch(std({ map: T.masonry.albedo, normalMap: T.masonry.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.5, 1.5) }), { macro: 0.4, streaks: 0.3, algae: 0.6, uvScale: 1 / 4 });
  M.ashlar = patch(std({ map: T.ashlar.albedo, normalMap: T.ashlar.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.3, 1.3) }), { macro: 0.35, streaks: 0.3, algae: 0.5, uvScale: 1 / 4 });
  M.interior = patch(std({ roughness: 0.85, emissive: 0xffffff, envMapIntensity: 0.25 }), { roughA: false, cav: false, interior: true });
  M.glassT = patch(std({ color: 0x0b0d0f, roughness: 0.035, metalness: 0.0, transparent: true, opacity: 0.2, premultipliedAlpha: true, depthWrite: false, vertexColors: false }), { roughA: false, cav: false, glassT: true });
  M.decal = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
  M.decal.userData.noAtmosphere = true;
  M.trim = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.95, normalScale: new THREE.Vector2(0.9, 0.9) }), { macro: 0.25, wet: 1, uvScale: 0.5 });
  M.render = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 1.0 }), { macro: 0.3, streaks: 0.3, algae: 0.5, uvScale: 0.5 });
  M.slate = patch(std({ map: T.slate.albedo, normalMap: T.slate.normal, roughness: 1.3, normalScale: new THREE.Vector2(1.3, 1.3) }), { macro: 0.3, moss: 0.55, uvScale: 0.5 });
  M.wood = patch(std({ map: T.wood.albedo, normalMap: T.wood.normal, roughness: 1.0 }), { macro: 0.15, uvScale: 1 });
  M.setts = patch(std({ map: T.setts.albedo, normalMap: T.setts.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.4, 1.4) }), { macro: 0.3, wet: 1, uvScale: 0.5 });
  M.settInst = patch(new THREE.MeshStandardMaterial({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.8, color: 0xffffff }), { macro: 0.2, wet: 1, uvScale: 2 });
  M.blocks = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.92, normalScale: new THREE.Vector2(1.6, 1.6) }), { macro: 0.25, streaks: 0.25, algae: 0.6, uvScale: 1.3 });
  M.metal = patch(std({ roughness: 0.5, metalness: 0.65 }), { roughA: false, cav: false });
  M.glass = patch(std({ roughness: 0.07, metalness: 0.0, emissive: 0xffffff }), { roughA: false, cav: false, glass: true, emissiveVC: true });
  M.fabric = patch(std({ roughness: 0.9, side: THREE.DoubleSide, map: T.plaster.albedo }), { roughA: false, cav: false, macro: 0.1, uvScale: 1 });
  M.plant = patch(std({ roughness: 0.75 }), { roughA: false, cav: false });
  // scale textures where geometry UVs are metres
  return M;
}
