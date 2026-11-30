// Leaf and bark materials. Leaves: alpha-cut atlas (gamma-2 encoded), bent normals kept on both faces, sun
// translucency (light through the leaves when looking toward the sun), per-instance tint (instanceColor).
import * as THREE from 'three';

export function vegUniforms(ctx) {
  const U = { uVgSunCol: { value: new THREE.Color(0, 0, 0) }, uVgSunDir: { value: new THREE.Vector3(0, 1, 0) } };
  const upd = () => {
    const s = ctx.registry.sun;
    U.uVgSunDir.value.copy(ctx.sunDir);
    if (s) U.uVgSunCol.value.copy(s.color).multiplyScalar(s.intensity * (s.light && !s.light.visible ? 0 : 1));
    else U.uVgSunCol.value.setRGB(1, 0.95, 0.85).multiplyScalar(ctx.tod.sunEl > 0 ? 3 : 0);
  };
  upd(); ctx.onTod(upd);
  return U;
}

export function makeLeafMaterial(ctx, atlas, U, { transl = 0.22, key = 'leaf' } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  mat.userData.bakedAO = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.uniforms.uVgTransl = { value: transl };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVgW;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{ vec4 vgp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  vgp = instanceMatrix * vgp;
#endif
  vVgW = (modelMatrix * vgp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVgW; uniform vec3 uVgSunCol; uniform vec3 uVgSunDir; uniform float uVgTransl;')
      .replace('#include <map_fragment>', `
  vec4 vgTex = texture2D(map, vMapUv);
  vgTex.rgb *= vgTex.rgb;
  diffuseColor *= vgTex;`)
      .replace('#include <normal_fragment_begin>', `
  float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
  vec3 normal = normalize(vNormal);
  vec3 nonPerturbedNormal = normal;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  vec3 V = normalize(cameraPosition - vVgW);
  float back = pow(max(dot(-V, uVgSunDir), 0.0), 2.5);
  float occ = 1.0;
#ifdef MSM_BAKED_AO
  occ = smoothstep(0.25, 0.95, vMsmAoBake);
#endif
  // light scattered through the leaf blade (thin, green-yellow), strongest when the sun is behind the leaf
  vec3 tcol = diffuseColor.rgb * vec3(1.05, 1.25, 0.55);
  reflectedLight.directDiffuse += tcol * uVgSunCol * (0.08 + 0.92 * back) * uVgTransl * occ * RECIPROCAL_PI * 1.6;
}`);
  };
  mat.customProgramCacheKey = () => 'msm-veg-' + key;
  return mat;
}

export function makeBarkMaterial(ctx, barkTex) {
  const mat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.92, metalness: 0 });
  mat.userData.bakedAO = true;
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
  vec4 vgTex = texture2D(map, vMapUv);
  vgTex.rgb *= vgTex.rgb;
  diffuseColor *= vgTex;`);
  };
  mat.customProgramCacheKey = () => 'msm-bark';
  return mat;
}
