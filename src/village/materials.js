// Village materials. Albedo alpha = roughness, normal alpha = cavity (darkens albedo). World-space macro variation.
import * as THREE from 'three';
import { NOISE_GLSL } from '../core/glsl.js';

export const VIL = {
  uLit: { value: 0 },
  uShopLit: { value: 0 },        // window / lantern emission gain (0 day .. 1 night)
  uWet: { value: 0 },        // wet ground (dusk / night look)
  uGlassAlbedo: { value: new THREE.Color(0.018, 0.02, 0.022) },
  uSpill: { value: 0 },      // F05 only: soft warm practical spill on mid-distance facades / setts (set per shot in clutter.js)
};

function patch(mat, { roughA = true, cav = true, macro = 0, wet = 0, glass = false, emissiveVC = false, uvScale = null, streaks = 0, algae = 0, moss = 0, interior = false, glassT = false, shopLit = false, lichen = 0, glassF = false, chips = 0, far = null, spill = false } = {}) {
  const key = `vil2|${spill}|${far ? far.join(',') : ''}|${chips}|${glassF}|${lichen}|${roughA}|${cav}|${macro}|${wet}|${glass}|${emissiveVC}|${uvScale}|${streaks}|${algae}|${moss}|${interior}|${glassT}|${shopLit}`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = VIL.uLit; sh.uniforms.uShopLit = VIL.uShopLit; sh.uniforms.uWet = VIL.uWet; sh.uniforms.uGlassAlbedo = VIL.uGlassAlbedo; sh.uniforms.uSpill = VIL.uSpill;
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
    fs = fs.replace('#include <common>', '#include <common>\nvarying vec3 vVilW;\nvarying vec3 vVilN;\nuniform float uLit, uWet, uShopLit, uSpill;\nuniform vec3 uGlassAlbedo;\n' + (interior ? 'varying float vEmit;\n' : '') + NOISE_GLSL);
    if (roughA) fs = fs.replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
      #ifdef USE_MAP
        roughnessFactor *= texture2D(map, vMapUv).a;
      #endif
      ${far && far[3] ? 'roughnessFactor = mix(roughnessFactor, 0.42, smoothstep(140.0, 320.0, distance(vVilW, cameraPosition)));' : ''}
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
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.05, 1.03), salt * 0.5); }`;
    if (moss > 0) after += `{ float mn = smoothstep(0.5, 0.8, msm_vnoise(vVilW.xz * 1.3 + vVilW.y) * 0.65 + msm_vnoise(vVilW.xz * 6.0) * 0.35);
      float north = 0.35 + 0.65 * smoothstep(-0.1, 0.5, -vVilN.z);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.13, 0.05), mn * north * ${moss.toFixed(2)} * step(0.2, vVilN.y));
      float li = smoothstep(0.78, 0.86, msm_vnoise(vVilW.xz * 9.0 + vVilW.y * 3.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.47, 0.2), li * 0.5 * step(0.2, vVilN.y)); }`;
    if (lichen > 0) after += `{ float ln = msm_vnoise(vVilW.xz * 4.7 + vVilW.y * 4.3) * 0.45 + msm_vnoise(vVilW.xz * 14.0 + vVilW.y * 13.0) * 0.35 + msm_vnoise(vVilW.xz * 41.0 + vVilW.y * 37.0) * 0.2;
      float lm = smoothstep(0.62, 0.7, ln) * (1.0 - 0.6 * abs(vVilN.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.40, 0.35), lm * ${lichen.toFixed(2)});
      float gr = msm_vnoise(vVilW.xz * 70.0 + vVilW.y * 63.0) * 0.6 + msm_vnoise(vVilW.xz * 23.0 - vVilW.y * 19.0) * 0.4;
      diffuseColor.rgb *= 0.8 + 0.4 * gr; }`;
    if (chips > 0) after += `{ float cn = msm_vnoise(vVilW.xz * 11.0 + vVilW.y * 9.0) * 0.6 + msm_vnoise(vVilW.xz * 37.0 + vVilW.y * 41.0) * 0.4;
      float cm = smoothstep(0.66, 0.7, cn);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.1), cm * ${chips.toFixed(2)});
      diffuseColor.rgb *= 0.9 + 0.2 * msm_vnoise(vVilW.xz * 1.7 + vVilW.y * 1.3); }`;
    // far LOD look (wide shots, > ~150 m): [albedo gain, desaturation toward cool grey], blended in by camera distance
    if (far) after += `{ float vilFar = smoothstep(140.0, 320.0, distance(vVilW, cameraPosition));
      vec3 g = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * ${far[3] ? 'vec3(0.7, 0.92, 1.5)' : 'vec3(1.0, 0.96, 0.9)'};
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, g, ${far[1].toFixed(2)}) * ${far[0].toFixed(2)}, vilFar); }`;
    if (glass) after += `diffuseColor.rgb = uGlassAlbedo;`;
    fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + after);
    if (cav) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP
        diffuseColor.rgb *= mix(0.5, 1.0, texture2D(normalMap, vNormalMapUv).a);
      #endif`);
    // far LOD (wide dusk shots): warm spill of lanes, lamps and shopfronts on the house fronts, in patches
    if (far && far[2]) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float vf = smoothstep(140.0, 320.0, distance(vVilW, cameraPosition)) * (1.0 - abs(vVilN.y));
        float pg = smoothstep(0.35, 0.8, msm_vnoise(vVilW.xz * 0.09 + vVilW.y * 0.05) * 0.7 + msm_vnoise(vVilW.xz * 0.4 + vVilW.y * 0.3) * 0.3);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.45) * min(uLit, 0.0025) * ${far[2].toFixed(2)} * pg * vf; }`);
    if (spill) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float dc = distance(vVilW, cameraPosition); float dw = smoothstep(5.0, 13.0, dc) * (1.0 - smoothstep(40.0, 75.0, dc));
        float hy = 1.0 - smoothstep(2.0, 9.0, vVilW.y - cameraPosition.y + 1.6);
        float pg = 0.45 + 0.55 * smoothstep(0.3, 0.75, msm_vnoise(vVilW.xz * 0.25 + vVilW.y * 0.2));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.7, 0.42) * min(uLit, 0.0025) * uSpill * dw * (0.35 + 0.65 * hy) * pg * max(1.0 - abs(vVilN.y), step(0.5, vVilN.y)); }`);
    if (emissiveVC) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance = vColor.rgb * uLit * mix(1.0, 2.6, smoothstep(200.0, 420.0, distance(vVilW, cameraPosition)));`);
    if (interior) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance = vColor.rgb * vEmit * ${shopLit ? 'uShopLit' : 'uLit'} * mix(1.0, 2.6, smoothstep(200.0, 420.0, distance(vVilW, cameraPosition)));`);
    if (glassT) fs = fs.replace('#include <opaque_fragment>', `float vilFr = ${glassF ? 'pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 3.0)' : '0.0'};
      gl_FragColor = vec4(totalDiffuse * diffuseColor.a + totalSpecular * (1.0 + 2.5 * vilFr), max(diffuseColor.a, vilFr * 0.45));`);
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

export function makeMaterials(T) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  // UV conventions: geometry UVs in metres. Textures: masonry tile 3 m, slate 2 m, setts 2 m, wood 1 m, plaster 2 m.
  M.stone = patch(std({ map: T.masonry.albedo, normalMap: T.masonry.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.5, 1.5) }), { macro: 0.4, streaks: 0.3, algae: 0.6, uvScale: 1 / 4, far: [0.72, 0.7, 180] , spill: true});
  M.ashlar = patch(std({ map: T.ashlar.albedo, normalMap: T.ashlar.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.3, 1.3) }), { macro: 0.35, streaks: 0.3, algae: 0.5, uvScale: 1 / 4, far: [0.72, 0.7, 180] , spill: true});
  M.interior = patch(std({ roughness: 0.85, emissive: 0xffffff, envMapIntensity: 0.25 }), { roughA: false, cav: false, interior: true });
  M.interiorShop = patch(std({ roughness: 0.8, emissive: 0xffffff, envMapIntensity: 0.25 }), { roughA: false, cav: false, interior: true, shopLit: true });
  M.interiorGlass = patch(std({ roughness: 0.18, metalness: 0.0, emissive: 0xffffff, envMapIntensity: 0.9 }), { roughA: false, cav: false, interior: true, shopLit: true });
  M.bed = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.9 }), { macro: 0.3, uvScale: 1.5 });
  M.glassH = patch(std({ color: 0x0b0d0f, roughness: 0.02, metalness: 0.0, envMapIntensity: 1.6, transparent: true, opacity: 0.2, premultipliedAlpha: true, depthWrite: false, vertexColors: false }), { roughA: false, cav: false, glassT: true, glassF: true });
  M.paint = patch(std({ map: T.wood.albedo, roughness: 0.5 }), { roughA: false, cav: false, macro: 0.3 });
  M.glassT = patch(std({ color: 0x0b0d0f, roughness: 0.035, metalness: 0.0, envMapIntensity: 0.45, transparent: true, opacity: 0.12, premultipliedAlpha: true, depthWrite: false, vertexColors: false }), { roughA: false, cav: false, glassT: true });
  M.decal = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false });
  M.decal.userData.noAtmosphere = true;
  M.trim = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.95, normalScale: new THREE.Vector2(0.9, 0.9) }), { macro: 0.25, wet: 1, uvScale: 0.5, far: [0.75, 0.65, 180] , spill: true});
  M.render = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 1.0 }), { macro: 0.4, streaks: 0.42, algae: 0.8, uvScale: 0.5, far: [0.72, 0.65, 180] , spill: true});
  M.slate = patch(std({ map: T.slate.albedo, normalMap: T.slate.normal, roughness: 1.3, normalScale: new THREE.Vector2(1.3, 1.3) }), { macro: 0.3, moss: 0.55, uvScale: 0.5, far: [0.34, 0.9, 0, 1] });
  M.wood = patch(std({ map: T.wood.albedo, normalMap: T.wood.normal, roughness: 1.0 }), { macro: 0.35, streaks: 0.4, uvScale: 1 , spill: true});
  M.setts = patch(std({ map: T.setts.albedo, normalMap: T.setts.normal, roughness: 1.0, normalScale: new THREE.Vector2(1.4, 1.4) }), { macro: 0.3, wet: 1, uvScale: 0.5 });
  M.settInst = patch(new THREE.MeshStandardMaterial({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.52, envMapIntensity: 0.25, color: 0xffffff, normalScale: new THREE.Vector2(2.2, 2.2) }), { macro: 0.35, wet: 1, uvScale: 3 , spill: true});
  M.blocks = patch(std({ map: T.plaster.albedo, normalMap: T.plaster.normal, roughness: 0.92, normalScale: new THREE.Vector2(2.2, 2.2) }), { macro: 0.3, streaks: 0.25, algae: 0.6, uvScale: 1.3, lichen: 0.32 , spill: true});
  M.metal = patch(std({ roughness: 0.5, metalness: 0.65 }), { roughA: false, cav: false });
  M.glass = patch(std({ roughness: 0.07, metalness: 0.0, emissive: 0xffffff }), { roughA: false, cav: false, glass: true, emissiveVC: true });
  M.fabric = patch(std({ roughness: 0.9, side: THREE.DoubleSide, map: T.plaster.albedo, normalMap: T.plaster.normal, normalScale: new THREE.Vector2(0.6, 0.6) }), { roughA: false, cav: false, macro: 0.35, streaks: 0.3, uvScale: 1 });
  M.plant = patch(std({ roughness: 0.75 }), { roughA: false, cav: false });
  // scale textures where geometry UVs are metres
  return M;
}
