// Global material patch: aerial perspective (height fog + Rayleigh-tinted haze, coloured by the sky module)
// and screen-space ambient occlusion on indirect light only. The engine calls patchScene() before rendering,
// so every built-in material (standard / physical / lambert / basic) gets it automatically.
//
// Custom ShaderMaterials can opt in:
//   uniforms: { ...atmoUniforms(), ... }
//   fragment: ATMO_PARS_GLSL at top, then  col = msmApplyAtmosphere(col, worldPos);  (worldPos in metres)
//
// A material can opt out with material.userData.noAtmosphere = true / material.userData.noSSAO = true.
// Baked per-vertex AO: geometry attribute `aoBake` (float 0..1) + material.userData.bakedAO = true -> multiplies the
// indirect light like SSAO does.
import * as THREE from 'three';

export const ATMO = {
  uMsmSunDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() },
  // height fog: extinction (1/m) at height uMsmFogH0, exponential falloff with height (1/m)
  uMsmFogDensity: { value: 0.00012 },
  uMsmFogH0: { value: 0.0 },
  uMsmFogFalloff: { value: 1.0 / 120.0 },
  // uniform haze (1/m) with per-channel weights (Rayleigh-ish: blue scatters more)
  uMsmHaze: { value: 0.000035 },
  uMsmHazeRGB: { value: new THREE.Vector3(0.55, 0.8, 1.25) },
  // inscatter radiance (linear HDR) looking toward the sun, away from it, and straight up
  uMsmInSun: { value: new THREE.Color(1.2, 0.7, 0.55) },
  uMsmInAway: { value: new THREE.Color(0.35, 0.38, 0.6) },
  uMsmInUp: { value: new THREE.Color(0.25, 0.3, 0.55) },
  uMsmFogOn: { value: 1.0 },
  // SSAO (screen space, computed once per frame by the pipeline)
  uMsmAO: { value: null },
  uMsmAOOn: { value: 0.0 },
  uMsmAOStrength: { value: 1.0 },
  uMsmInvRes: { value: new THREE.Vector2(1 / 1600, 1 / 900) },
  // global time (seconds, deterministic in offline renders) for animated shaders
  uMsmTime: { value: 0.0 },
};


// ---------------------------------------------------------------- cheap many-light loop
// Lights in uniform arrays evaluated by ONE dynamic loop in every lit material (no per-light unrolled code, so shader
// compile time does not grow with the light count). Same units as three.js punctual lights (candela, inverse square).
// Use for floodlights without shadows, lanterns, window spill. Up to MSM_MAX_LIGHTS.
//   const h = addLight({ pos:[x,y,z], color:[r,g,b] (linear), intensity: cd, range: m (0 = none),
//                        dir:[dx,dy,dz] (spot axis, optional), angle: deg (spot half angle), penumbra: 0..1 });
//   h.setIntensity(cd); h.setColor(r,g,b); h.setPos(x,y,z)
export const MSM_MAX_LIGHTS = 96;
export const LIGHTS = {
  uMsmNumLights: { value: 0 },
  uMsmLPos: { value: Array.from({ length: MSM_MAX_LIGHTS }, () => new THREE.Vector4()) },
  uMsmLDir: { value: Array.from({ length: MSM_MAX_LIGHTS }, () => new THREE.Vector4(0, -1, 0, -2)) },
  uMsmLCol: { value: Array.from({ length: MSM_MAX_LIGHTS }, () => new THREE.Vector4()) },
};
const lightRecs = [];
export function addLight({ pos, color = [1, 0.8, 0.6], intensity = 100, range = 0, dir = null, angle = null, penumbra = 0.3 }) {
  const i = LIGHTS.uMsmNumLights.value;
  if (i >= MSM_MAX_LIGHTS) { console.warn('addLight: MSM_MAX_LIGHTS reached'); return { setIntensity() {}, setColor() {}, setPos() {}, index: -1 }; }
  LIGHTS.uMsmNumLights.value = i + 1;
  const rec = { color: new THREE.Color(...color), intensity };
  const P = LIGHTS.uMsmLPos.value[i], D = LIGHTS.uMsmLDir.value[i], C = LIGHTS.uMsmLCol.value[i];
  P.set(pos[0], pos[1], pos[2], range);
  if (dir && angle) {
    const d = new THREE.Vector3(...dir).normalize(); const a = THREE.MathUtils.degToRad(angle);
    D.set(d.x, d.y, d.z, Math.cos(a)); C.w = Math.cos(a * (1 - penumbra));
  } else { D.set(0, -1, 0, -2); C.w = 1; }
  const upd = () => C.set(rec.color.r * rec.intensity, rec.color.g * rec.intensity, rec.color.b * rec.intensity, C.w);
  upd();
  const h = { index: i, setIntensity(v) { rec.intensity = v; upd(); }, setColor(r, g, b) { rec.color.setRGB(r, g, b); upd(); }, setPos(x, y, z) { P.set(x, y, z, P.w); } };
  lightRecs.push(h);
  return h;
}

const LIGHT_PARS = /* glsl */ `
uniform int uMsmNumLights;
uniform vec4 uMsmLPos[${MSM_MAX_LIGHTS}];
uniform vec4 uMsmLDir[${MSM_MAX_LIGHTS}];
uniform vec4 uMsmLCol[${MSM_MAX_LIGHTS}];
`;
const LIGHT_LOOP = /* glsl */ `
#ifdef RE_Direct
for (int li = 0; li < uMsmNumLights; li++) {
  vec4 mP = uMsmLPos[li]; vec4 mD = uMsmLDir[li]; vec4 mC = uMsmLCol[li];
  vec3 mlv = (viewMatrix * vec4(mP.xyz, 1.0)).xyz - geometryPosition;
  float mdist = length(mlv);
  IncidentLight mdl; mdl.direction = mlv / max(mdist, 1e-4);
  float matt = getDistanceAttenuation(mdist, mP.w, 2.0);
  if (mD.w > -1.5) { vec3 max_ = normalize((viewMatrix * vec4(mD.xyz, 0.0)).xyz); matt *= getSpotAttenuation(mD.w, mC.w, dot(-mdl.direction, max_)); }
  mdl.color = mC.rgb * matt; mdl.visible = matt > 0.0;
  if (mdl.visible) { RE_Direct(mdl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); }
}
#endif
`;

export function atmoUniforms() { return { ...ATMO }; }

export const ATMO_PARS_GLSL = /* glsl */ `
uniform vec3 uMsmSunDir;
uniform float uMsmFogDensity, uMsmFogH0, uMsmFogFalloff, uMsmHaze, uMsmFogOn;
uniform vec3 uMsmHazeRGB, uMsmInSun, uMsmInAway, uMsmInUp;
uniform float uMsmTime;
vec3 msmInscatterColor(vec3 v) {
  float mu = dot(v, uMsmSunDir);
  // horizontal colour blends from the anti-sun side to the sun side, with a forward-scatter lobe
  float side = 0.5 + 0.5 * dot(normalize(vec3(v.x, 0.0, v.z) + 1e-5), normalize(vec3(uMsmSunDir.x, 0.0, uMsmSunDir.z) + 1e-5));
  vec3 c = mix(uMsmInAway, uMsmInSun, smoothstep(0.0, 1.0, side * side));
  float lobe = pow(max(mu, 0.0), 8.0);
  c += uMsmInSun * lobe * 0.6;
  return mix(c, uMsmInUp, clamp(v.y * 1.5, 0.0, 1.0));
}
// returns colour after extinction + inscattering between camera and worldPos
vec3 msmApplyAtmosphere(vec3 col, vec3 worldPos) {
  if (uMsmFogOn < 0.5) return col;
  vec3 d = worldPos - cameraPosition; float L = length(d); vec3 v = d / max(L, 1e-4);
  float k = uMsmFogFalloff; float a = k * v.y * L;
  float shape = abs(a) > 1e-4 ? (1.0 - exp(-a)) / a : 1.0 - 0.5 * a;
  float odFog = uMsmFogDensity * exp(-k * (cameraPosition.y - uMsmFogH0)) * L * shape;
  vec3 od = vec3(odFog) + uMsmHaze * uMsmHazeRGB * L;
  vec3 T = exp(-od);
  return col * T + msmInscatterColor(v) * (1.0 - T);
}
`;

const AO_PARS = /* glsl */ `
uniform sampler2D uMsmAO; uniform float uMsmAOOn, uMsmAOStrength; uniform vec2 uMsmInvRes;
#ifdef MSM_BAKED_AO
varying float vMsmAoBake;
#endif
float msmSSAO() {
  float ao = 1.0;
  if (uMsmAOOn > 0.5) ao = mix(1.0, texture2D(uMsmAO, gl_FragCoord.xy * uMsmInvRes).r, uMsmAOStrength);
#ifdef MSM_BAKED_AO
  ao *= vMsmAoBake;
#endif
  return ao;
}
`;

const AO_FRAGMENT = /* glsl */ `
float ambientOcclusion = msmSSAO();
#ifdef USE_AOMAP
  ambientOcclusion *= ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
#endif
reflectedLight.indirectDiffuse *= ambientOcclusion;
#if defined( USE_CLEARCOAT )
  clearcoatSpecularIndirect *= ambientOcclusion;
#endif
#if defined( USE_SHEEN )
  sheenSpecularIndirect *= ambientOcclusion;
#endif
#if defined( STANDARD )
  float dotNVao = saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVao, ambientOcclusion, material.roughness );
#endif
`;

function patchShader(shader, material) {
  const atmo = !material.userData.noAtmosphere;
  const lit = material.isMeshStandardMaterial || material.isMeshLambertMaterial || material.isMeshPhongMaterial;
  const ssao = lit && !material.userData.noSSAO;
  for (const k in ATMO) shader.uniforms[k] = ATMO[k];
  for (const k in LIGHTS) shader.uniforms[k] = LIGHTS[k];
  let vs = shader.vertexShader, fs = shader.fragmentShader;
  if (atmo) {
    vs = vs.replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\nvarying vec3 vMsmWorldPos;');
    vs = vs.replace('#include <fog_vertex>', '#include <fog_vertex>\n{ mat3 msmR = mat3(viewMatrix); vMsmWorldPos = transpose(msmR) * (mvPosition.xyz - viewMatrix[3].xyz); }');
    fs = fs.replace('#include <fog_pars_fragment>', 'varying vec3 vMsmWorldPos;\n' + ATMO_PARS_GLSL);
    fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = msmApplyAtmosphere(gl_FragColor.rgb, vMsmWorldPos);');
  }
  if (lit && !material.userData.noMsmLights && !globalThis.__MSM_NOLOOP) {
    fs = fs.replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + LIGHT_PARS);
    fs = fs.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + LIGHT_LOOP);
  }
  if (ssao) {
    if (material.userData.bakedAO) {
      vs = '#define MSM_BAKED_AO\nattribute float aoBake;\nvarying float vMsmAoBake;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMsmAoBake = aoBake;');
      fs = '#define MSM_BAKED_AO\n' + fs;
    }
    fs = fs.replace('#include <aomap_pars_fragment>', '#include <aomap_pars_fragment>\n' + AO_PARS);
    fs = fs.replace('#include <aomap_fragment>', AO_FRAGMENT);
  }
  shader.vertexShader = vs; shader.fragmentShader = fs;
}

export function patchMaterial(m) {
  if (!m || m.__msmPatched || m.isShaderMaterial || m.isRawShaderMaterial) return;
  if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshBasicMaterial)) return;
  const inner = m.onBeforeCompile;
  const innerKey = m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null;
  const hasInner = inner && inner !== THREE.Material.prototype.onBeforeCompile;
  m.onBeforeCompile = function (shader, renderer) {
    if (hasInner) inner.call(this, shader, renderer);
    patchShader(shader, this);
  };
  const tag = 'msm3|' + (m.userData.noAtmosphere ? 'na' : 'a') + (m.userData.noSSAO ? 'ns' : 's') + (m.userData.bakedAO ? 'b' : '');
  m.customProgramCacheKey = () => tag + '|' + (hasInner ? inner.toString() : '') + '|' + (innerKey ? innerKey() : '');
  m.fog = true;
  m.__msmPatched = true;
  m.needsUpdate = true;
}

export function patchScene(scene) {
  scene.traverse((o) => {
    if (!o.material) return;
    if (Array.isArray(o.material)) o.material.forEach(patchMaterial); else patchMaterial(o.material);
  });
}
