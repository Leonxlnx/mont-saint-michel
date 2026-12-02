// SKY + ATMOSPHERE module.
// Contract: build(ctx) returns { mesh, envScene, envIntensity, setTod(tod, ctx) }
//   - mesh: sky dome (follows the camera, depthTest/depthWrite off, renderOrder -1000: always behind everything)
//   - envScene: dome with the same textures (no sun disk / stars) for the PMREM image-based lighting
//   - setTod(): bakes the physically based sky (Rayleigh + Mie + ozone, single + multiple scattering) and the cloud
//     layers into sky-view textures, then sets the ATMO aerial-perspective uniforms so distant terrain fades
//     exactly like the modelled atmosphere.
// Extra outputs: sky.sunLight (THREE.DirectionalLight, not added to the scene: the lights module may add it),
//   ctx.registry.sun = { dir, color, intensity } (display-linear units, matching the IBL), sky.exposure.
// Helpers live in src/sky/. Cloud set per shot: see src/sky/presets.js (tod.clouds, cloudCover, cloudSeed, ...).
import * as THREE from 'three';
import { ATMO } from '../core/atmosphere.js';
import { NOISE_GLSL } from '../core/glsl.js';
import { ATMO_HEAD, ATMO_FUNCS, TRANS_BAKE, MS_BAKE } from '../sky/atmo_glsl.js';
import { SKY_BAKE, FOG_BAKE, CLOUD_BAKE } from '../sky/sky_glsl.js';
import { CLOUD_SETS, shotSky, defaultClouds, defaultHaze, exposureKey } from '../sky/presets.js';
import { cpuSunTransmittance } from '../sky/cpu_atmo.js';

const SUN_RAD = 0.004650;          // angular radius of the sun (rad)
const STAR_MAG0 = 2.0e-11;         // irradiance of a magnitude 0 star relative to the extraterrestrial sun
const RAY_S = [5.802e-3, 13.558e-3, 33.1e-3];
const OZ_A = [2.25e-3 * 1.3, 1.75e-3 * 1.3, 0.17e-3 * 1.3];   // Chappuis band, between 680/550/440 nm and effective sRGB wavelengths; ~390 DU
const MIE_S = 3.996e-3, MIE_E = 4.44e-3;
const MBL_E = 0.016, MBL_H = 0.7;   // marine boundary layer at haze = 1 (extinction 1/km at sea level, scale height km)

const DOME_VS = /* glsl */ `
out vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const DOME_FS = /* glsl */ `
precision highp float;
in vec3 vDir; out vec4 outColor;
${NOISE_GLSL}
${ATMO_HEAD}
${ATMO_FUNCS}
uniform sampler2D uSkyTex, uCloudTex;
uniform float uLod, uDisk, uStarGain, uSunCos, uMsmTime, uWindH, uCloudOn, uDetail;
uniform vec3 uSunRad;
uniform vec2 uWind;
vec3 stars(vec3 d, float pix) {
  vec3 ad = abs(d); vec2 f; float face;
  if (ad.x >= ad.y && ad.x >= ad.z) { f = d.yz / ad.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (ad.y >= ad.z) { f = d.xz / ad.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { f = d.xy / ad.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  const float N = 360.0;
  vec2 g = (f * 0.5 + 0.5) * N;
  vec2 cell = floor(g); vec2 fr = g - cell;
  vec3 h = msm_hash33(vec3(cell, face * 37.0 + 11.0));
  const float P = 0.06;
  if (h.z > P) return vec3(0.0);
  float u = h.z / P;
  float mag = max(7.5 + 2.2 * log(max(u, 1e-7)) / log(10.0), -1.4);
  vec2 pos = 0.2 + 0.6 * h.xy;
  float cellAng = (2.0 / N) / (1.0 + dot(f, f));
  float ang = length(fr - pos) * cellAng;
  float sig = pix * 0.55;
  float E = pow(10.0, -0.4 * mag);
  float tt = fract(h.x * 13.7 + h.y * 7.1);
  vec3 tint = tt < 0.5 ? mix(vec3(0.78, 0.88, 1.12), vec3(1.0), tt * 2.0) : mix(vec3(1.0), vec3(1.12, 0.92, 0.72), tt * 2.0 - 1.0);
  return tint * E / (2.0 * PI * sig * sig) * exp(-ang * ang / (2.0 * sig * sig));
}
void main() {
  vec3 d = normalize(vDir);
  float pix = max(length(fwidth(d)), 2e-5);
  vec3 col = textureLod(uSkyTex, skyUV(d), uLod).rgb;
  float a = 1.0;
  if (d.y > 0.0 && uCloudOn > 0.5) {
    vec2 pp = d.xz / max(d.y, 1e-4) * uWindH - uWind * uMsmTime;
    vec3 dc = normalize(vec3(pp.x, uWindH, pp.y));
    vec4 c = textureLod(uCloudTex, skyUV(dc), uLod);
    a = clamp(c.a, 0.0, 1.0);
    // per-pixel edge detail (cloud-plane coordinates): erodes / thickens only partially transparent texels
    if (uDetail > 0.0 && d.y > 0.015 && a < 0.995 && a > 0.005) {
      vec2 q = pp * 40.0 + 7.3;
      float n = msm_vnoise(q) * 0.62 + msm_vnoise(q * 2.7 + 13.1) * 0.38 - 0.5;
      float edge = 4.0 * a * (1.0 - a) * smoothstep(0.06, 0.2, d.y);
      float a2 = clamp(a + n * uDetail * edge, 0.0, 1.0);
      c.rgb *= (1.0 - a2) / max(1.0 - a, 1e-3);
      a = a2;
    }
    col += c.rgb;
  }
  if (uDisk > 0.5) {
    float r0 = RG + uCamH;
    if (distToGround(r0, d.y) < 0.0) {
      vec3 Tv = transToTop(r0, d.y);
      float s = length(cross(d, uSunDir)) / ${SUN_RAD.toFixed(6)};
      if (dot(d, uSunDir) > 0.0 && s < 1.5) {
        float pw = max(pix / ${SUN_RAD.toFixed(6)}, 1e-3);
        float cov = 1.0 - smoothstep(1.0 - pw, 1.0 + pw, s);
        float m = sqrt(max(1.0 - min(s * s, 1.0), 0.0));
        float limb = 1.0 - 0.6 * (1.0 - m) - 0.1 * (1.0 - m) * (1.0 - m);
        col += min(uSunRad * Tv * limb * cov * a, vec3(mix(2500.0, 40000.0, smoothstep(0.02, 0.12, d.y))));
      }
      col += stars(d, pix) * Tv * a * uStarGain;
    }
  }
  outColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

const BAKE_VS = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

class Baker {
  constructor(renderer) {
    this.r = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  material(glsl, uniforms) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...uniforms, uSize: { value: new THREE.Vector2(1, 1) } },
      vertexShader: BAKE_VS,
      fragmentShader: `precision highp float;\nprecision highp int;\nuniform vec2 uSize;\nout vec4 outColor;\n${NOISE_GLSL}\n${ATMO_HEAD}\n${ATMO_FUNCS}\n${glsl}\nvoid main() { outColor = bake(gl_FragCoord.xy / uSize); }`,
      depthTest: false, depthWrite: false,
    });
  }
  run(mat, rt, tile = 0) {
    const r = this.r;
    mat.uniforms.uSize.value.set(rt.width, rt.height);
    this.quad.material = mat;
    const prev = r.getRenderTarget();
    if (!tile) {
      r.setRenderTarget(rt); r.render(this.scene, this.cam);
    } else {
      const gl = r.getContext();
      const gm = rt.texture.generateMipmaps;
      rt.texture.generateMipmaps = false;
      rt.scissorTest = true;
      const nx = Math.ceil(rt.width / tile), ny = Math.ceil(rt.height / tile);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (i === nx - 1 && j === ny - 1) rt.texture.generateMipmaps = gm;
        rt.scissor.set(i * tile, j * tile, Math.min(tile, rt.width - i * tile), Math.min(tile, rt.height - j * tile));
        r.setRenderTarget(rt); r.render(this.scene, this.cam);
        gl.flush();
      }
      rt.scissorTest = false;
      rt.scissor.set(0, 0, rt.width, rt.height);
    }
    r.setRenderTarget(prev);
  }
  read(rt) {
    const buf = new Float32Array(rt.width * rt.height * 4);
    this.r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
    return buf;
  }
}

function makeRT(w, h, type, { mips = false, wrapS = THREE.ClampToEdgeWrapping } = {}) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : (type === THREE.FloatType ? THREE.NearestFilter : THREE.LinearFilter),
    magFilter: type === THREE.FloatType ? THREE.NearestFilter : THREE.LinearFilter,
  });
  rt.texture.wrapS = wrapS; rt.texture.wrapT = THREE.ClampToEdgeWrapping;
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt;
}

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const num = (v, d) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

function resolveSky(tod, ctx) {
  const P = ctx.params || {};
  const shot = shotSky(P.shot);
  const pick = (k) => (P[k] !== undefined ? P[k] : tod[k] !== undefined ? tod[k] : shot[k]);
  const clouds = String(pick('clouds') || defaultClouds(tod.sunEl));
  return {
    clouds: CLOUD_SETS[clouds] ? clouds : 'clear',
    cloudCover: pick('cloudCover'), cloudSeed: num(pick('cloudSeed'), 1), cloudDir: num(pick('cloudDir'), 75),
    wind: num(pick('wind'), 6), windDir: num(pick('windDir'), 70), haze: num(pick('haze'), defaultHaze(tod.sunEl)),
    exposure: num(pick('skyExposure'), 1), skyRes: num(P.skyRes, 0),
  };
}

export async function build(ctx) {
  const renderer = ctx.renderer;
  const baker = new Baker(renderer);
  const HF = THREE.HalfFloatType;
  const CW = Number(ctx.params?.skyRes) || 4096;
  const transRT = makeRT(256, 64, HF);
  const msRT = makeRT(32, 32, HF);
  const skyRT = makeRT(2048, 1024, HF, { mips: true, wrapS: THREE.RepeatWrapping });
  const cloudRT = makeRT(CW, CW / 2, HF, { mips: true, wrapS: THREE.RepeatWrapping });
  const probeRT = makeRT(64, 32, THREE.FloatType);
  const probeCloudRT = makeRT(64, 32, THREE.FloatType);
  const fogRT = makeRT(32, 8, THREE.FloatType);

  // shared atmosphere uniforms
  const U = {
    uRayS: { value: new THREE.Vector3(...RAY_S) },
    uMieS: { value: MIE_S * 2.0 }, uMieE: { value: MIE_E * 2.0 }, uMieH: { value: 1.2 }, uMieG: { value: 0.78 },
    uOzA: { value: new THREE.Vector3(...OZ_A) },
    uMBL: { value: new THREE.Vector3(MBL_E * 0.92, MBL_E, MBL_H) },
    uSunE: { value: new THREE.Vector3(1.0, 0.985, 0.955) },
    uSunDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() },
    uCamH: { value: 0.006 },
    uSunSoft: { value: 0.0055 },
    uTransLUT: { value: transRT.texture },
    uMSLUT: { value: msRT.texture },
    uOne: { value: 1 },
  };
  const mTrans = baker.material(TRANS_BAKE, U);
  const mMS = baker.material(MS_BAKE, { ...U, uGroundAlb: { value: new THREE.Vector3(0.1, 0.1, 0.1) } });
  const mSky = baker.material(SKY_BAKE, { ...U, uExpo: { value: 1 }, uGroundAlb: { value: new THREE.Vector3(0.11, 0.105, 0.095) }, uSkyIrr: { value: new THREE.Vector3() }, uWet: { value: 0.55 }, uSteps: { value: 40 } });
  const mFog = baker.material(FOG_BAKE, { ...U, uFogD: { value: 20 } });
  const L4 = () => [0, 1, 2, 3].map(() => new THREE.Vector4());
  const CU = {
    uExpo: { value: 1 }, uNL: { value: 0 }, uLA: { value: L4() }, uLB: { value: L4() }, uLC: { value: L4() }, uLD: { value: L4() }, uLE: { value: L4() },
    uLUp: { value: new THREE.Vector3() }, uLHor: { value: new THREE.Vector3() }, uLGround: { value: new THREE.Vector3() }, uSunH: { value: new THREE.Vector2(1, 0) },
  };
  const mCloud = baker.material(CLOUD_BAKE, { ...U, ...CU, uDebug: { value: Number(ctx.params?.skydebug || 0) } });

  // dome (visible) + env dome
  const domeUniforms = (lod, disk) => ({
    ...U, uSkyTex: { value: skyRT.texture }, uCloudTex: { value: cloudRT.texture }, uLod: { value: lod }, uDisk: { value: disk },
    uStarGain: { value: 0 }, uSunCos: { value: Math.cos(SUN_RAD) }, uMsmTime: ATMO.uMsmTime, uWindH: { value: 2.5 },
    uWind: { value: new THREE.Vector2() }, uSunRad: { value: new THREE.Vector3() }, uCloudOn: { value: 1 }, uDetail: { value: disk ? 0.5 : 0 },
  });
  const domeMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DOME_VS, fragmentShader: DOME_FS, uniforms: domeUniforms(0, 1), side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
  const envMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DOME_VS, fragmentShader: DOME_FS, uniforms: domeUniforms(1.5, 0), side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
  domeMat.userData.noAtmosphere = true; envMat.userData.noAtmosphere = true;
  const geo = new THREE.SphereGeometry(1, 96, 48);
  const mesh = new THREE.Mesh(geo, domeMat);
  mesh.name = 'sky-dome';
  mesh.renderOrder = -1000; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.scale.setScalar(Math.min(cam.far * 0.5, 1e6)); mesh.updateMatrixWorld(); };
  ctx.scene.add(mesh);
  const envScene = new THREE.Scene();
  const envMesh = new THREE.Mesh(geo, envMat); envMesh.scale.setScalar(1000); envMesh.frustumCulled = false; envScene.add(envMesh);

  const sunLight = new THREE.DirectionalLight(0xffffff, 0);
  sunLight.name = 'sky-sun';

  let lastHaze = -1, lastMieH = -1;
  const sky = {
    mesh, envScene, envIntensity: 1.0, sunLight, exposure: 1, info: {},
    setTod(tod, c = ctx) {
      const t0 = performance.now();
      const prof = c.params?.skyprof ? (label) => { renderer.getContext().finish(); console.log('[sky] ' + label + ' ' + Math.round(performance.now() - t0) + ' ms'); } : () => {};
      const cfg = resolveSky(tod, c);
      const sunDir = c.sunDir.clone().normalize();
      U.uSunDir.value.copy(sunDir);
      const camY = c.focus?.[0]?.y ?? 5;
      U.uCamH.value = THREE.MathUtils.clamp(camY, 1.5, 3000) / 1000;
      const mieK = cfg.haze < 0.5 ? 0.35 : cfg.haze < 1.2 ? 1.0 : 2.2; U.uMieH.value = cfg.haze < 1.5 ? 1.2 : 1.6;
      U.uMieS.value = MIE_S * mieK; U.uMieE.value = MIE_E * mieK;
      U.uMBL.value.set(MBL_E * cfg.haze * 0.92, MBL_E * cfg.haze, MBL_H);
      // 1. LUTs (transmittance + multiple scattering), only when the aerosol load changes
      if (cfg.haze !== lastHaze || U.uMieH.value !== lastMieH) { baker.run(mTrans, transRT); prof('trans'); baker.run(mMS, msRT); prof('ms'); lastHaze = cfg.haze; lastMieH = U.uMieH.value; }
      // 2. probe: clear sky statistics in raw units
      mSky.uniforms.uExpo.value = 1; mSky.uniforms.uSkyIrr.value.set(0, 0, 0); mSky.uniforms.uSteps.value = 32;
      baker.run(mSky, probeRT);
      const pb = baker.read(probeRT); prof('probe');
      const st = { up: [0, 0, 0], upW: 0, hor: [0, 0, 0], horW: 0, irr: [0, 0, 0] };
      const PW = 64, PH = 32, dAz = 2 * Math.PI / PW, dv = 1 / PH;
      for (let j = PH / 2; j < PH; j++) {
        const x = ((j + 0.5) / PH - 0.5) * 2, el = x * x * Math.PI / 2;
        const dOm = Math.cos(el) * 2 * Math.PI * Math.abs(x) * dv * dAz;
        for (let i = 0; i < PW; i++) {
          const k = (j * PW + i) * 4;
          for (let ch = 0; ch < 3; ch++) { st.up[ch] += pb[k + ch] * dOm; st.irr[ch] += pb[k + ch] * Math.sin(el) * dOm; }
          st.upW += dOm;
          if (el < 0.16) { for (let ch = 0; ch < 3; ch++) st.hor[ch] += pb[k + ch] * dOm; st.horW += dOm; }
        }
      }
      const Lup = st.up.map((v) => v / st.upW), Lhor = st.hor.map((v) => v / Math.max(st.horW, 1e-9)), Esky = st.irr;
      const lumClear = Math.max(lum(...Lup), 1e-14);
      // direct sun (CPU integration of the same atmosphere)
      const sunT = cpuSunTransmittance(U.uCamH.value, sunDir.y, { rayS: RAY_S, mieE: U.uMieE.value, mieH: U.uMieH.value, ozA: OZ_A, mblE: U.uMBL.value.y, mblH: MBL_H, soft: U.uSunSoft.value });
      const sunE = U.uSunE.value;
      const sunIrr = [sunE.x * sunT[0], sunE.y * sunT[1], sunE.z * sunT[2]];
      const mus = Math.max(sunDir.y, 0);
      const Eg = [0, 1, 2].map((ch) => Esky[ch] + sunIrr[ch] * mus);
      // 3. cloud uniforms + low-res cloud probe (raw units): the exposure follows the actual (cloudy) sky halfway
      const layers = (CLOUD_SETS[cfg.clouds] || []).slice().sort((a, b) => a.h - b.h);
      const mainL = (CLOUD_SETS[cfg.clouds] || []).find((l) => !l.near1);
      const covScale = cfg.cloudCover !== undefined && mainL ? Number(cfg.cloudCover) / mainL.cover : 1;
      CU.uNL.value = layers.length;
      layers.forEach((l, k) => {
        const az = THREE.MathUtils.degToRad(cfg.cloudDir + (l.axisOff || 0));
        const ang = Math.atan2(-Math.cos(az), Math.sin(az));
        CU.uLA.value[k].set(l.h, l.thick, THREE.MathUtils.clamp(l.cover * covScale, 0, 1), l.sigma);
        CU.uLB.value[k].set(l.scale, l.stretch, ang, cfg.cloudSeed * 1.618 + k * 3.1);
        CU.uLC.value[k].set(l.type, l.soft, l.warp, l.lmax);
        CU.uLD.value[k].set(l.edge || 0, l.edgeW || 5, l.near0 || 0, l.near1 || 0);
        CU.uLE.value[k].set(l.bright ?? 1, l.g ?? 0.75, l.oct ?? 5, l.covVar ?? 0);
      });
      CU.uLUp.value.set(...Lup); CU.uLHor.value.set(...Lhor);
      CU.uLGround.value.set(...Eg.map((e) => e * 0.11 / Math.PI));
      const sh = new THREE.Vector2(sunDir.x, sunDir.z); if (sh.lengthSq() < 1e-8) sh.set(1, 0); sh.normalize();
      CU.uSunH.value.copy(sh);
      let lumUp = lumClear;
      if (layers.length) {
        CU.uExpo.value = 1;
        baker.run(mCloud, probeCloudRT);
        const cb = baker.read(probeCloudRT); prof('cloud-probe');
        let acc = 0, w = 0;
        for (let j = PH / 2; j < PH; j++) {
          const x = ((j + 0.5) / PH - 0.5) * 2, el = x * x * Math.PI / 2;
          const dOm = Math.cos(el) * Math.abs(x);
          for (let i = 0; i < PW; i++) { const k = (j * PW + i) * 4; acc += lum(pb[k] + cb[k], pb[k + 1] + cb[k + 1], pb[k + 2] + cb[k + 2]) * dOm; w += dOm; }
        }
        const lumCloudy = Math.max(acc / w, 1e-14);
        lumUp = Math.exp(Math.log(lumClear) * 0.5 + Math.log(lumCloudy) * 0.5);
      }
      const expo = exposureKey(tod.sunEl) * cfg.exposure * (mainL?.expo ?? 1) / lumUp;
      sky.exposure = expo;
      // 4. sky texture
      mSky.uniforms.uExpo.value = expo; mSky.uniforms.uSkyIrr.value.set(...Esky); mSky.uniforms.uSteps.value = 40;
      baker.run(mSky, skyRT, 1024); prof('sky');
      // 5. fog probe -> ATMO aerial perspective
      mFog.uniforms.uFogD.value = 20;
      baker.run(mFog, fogRT);
      const fb = baker.read(fogRT); prof('fog');
      fitAtmo(fb, sunDir, expo, U, cfg);
      // 6. clouds
      CU.uExpo.value = expo;
      if (layers.length) baker.run(mCloud, cloudRT, 512); prof('clouds');
      // 7. dome uniforms
      const mainH = mainL ? mainL.h : layers.length ? layers[0].h : 2.5;
      const wd = THREE.MathUtils.degToRad(cfg.windDir);
      for (const m of [domeMat, envMat]) {
        const u = m.uniforms;
        u.uCloudOn.value = layers.length ? 1 : 0;
        u.uWindH.value = mainH;
        u.uWind.value.set(Math.sin(wd), -Math.cos(wd)).multiplyScalar(cfg.wind / 1000);
        u.uStarGain.value = STAR_MAG0 * expo;
        const disk = expo / (Math.PI * SUN_RAD * SUN_RAD * (1 - 0.6 / 3 - 0.1 / 6));
        u.uSunRad.value.set(sunE.x * disk, sunE.y * disk, sunE.z * disk);
      }
      // 8. sun for the lights module (display-linear irradiance, same scale as the IBL)
      const sc = sunIrr.map((v) => v * expo);
      const mx = Math.max(...sc, 1e-12);
      sunLight.color.setRGB(sc[0] / mx, sc[1] / mx, sc[2] / mx, THREE.LinearSRGBColorSpace);
      const sunScale = mainL?.sunScale ?? 1;
      sunLight.intensity = mx * sunScale;
      sunLight.position.copy(sunDir).multiplyScalar(5000);
      sunLight.visible = sunDir.y > -0.02;
      c.registry.sun = { dir: sunDir.clone(), color: sunLight.color.clone(), intensity: mx * sunScale, light: sunLight, exposure: expo };
      sky.info = { clouds: cfg.clouds, expo: +expo.toPrecision(4), lumUp: +lumUp.toPrecision(4), lumClear: +lumClear.toPrecision(4), bake_ms: Math.round(performance.now() - t0), sun: sc.map((v) => +v.toFixed(4)) };
      c.stats.sky = sky.info;
      console.log('[sky] tod', JSON.stringify(tod), JSON.stringify(sky.info));
      console.log('[sky] atmo in', [ATMO.uMsmInSun, ATMO.uMsmInAway, ATMO.uMsmInUp].map((u) => u.value.toArray().map((v) => v.toFixed(4)).join(',')).join(' | '), 'Lup', Lup.map((v) => (v * expo).toFixed(4)).join(','), 'Lhor', Lhor.map((v) => (v * expo).toFixed(4)).join(','));
    },
  };
  return sky;
}

// Fit the three ATMO inscatter colours to the modelled asymptotic inscatter J = L / (1 - T) of near-ground paths,
// using the exact blend function of msmInscatterColor(); set the extinction to the model's sea-level coefficients.
function fitAtmo(fb, sunDir, expo, U, cfg) {
  const W = 32;
  const get = (row, i) => [fb[(row * W + i) * 4], fb[(row * W + i) * 4 + 1], fb[(row * W + i) * 4 + 2]];
  const sunAz = Math.atan2(sunDir.x, -sunDir.z), cosEl = Math.sqrt(Math.max(1 - sunDir.y * sunDir.y, 0));
  const A = [[0, 0], [0, 0]], B = [[0, 0, 0], [0, 0, 0]];
  const Jh = [];
  for (let i = 0; i < W; i++) {
    const az = (i + 0.5) / W * 2 * Math.PI;
    const L = get(0, i), T = get(4, i);
    const J = L.map((v, ch) => v / Math.max(1 - T[ch], 1e-4) * expo);
    Jh.push(J);
  }
  // robust: the narrow forward-scatter peak toward a low sun cannot be represented by the ATMO blend (it would
  // fog the whole sun-side half), so cap each azimuth at 2.2x the median luminance before fitting
  const lums = Jh.map((J) => lum(...J)).sort((a, b) => a - b);
  const cap = lums[W >> 1] * 2.2;
  for (let i = 0; i < W; i++) {
    const az = (i + 0.5) / W * 2 * Math.PI;
    const lj = lum(...Jh[i]); const J = lj > cap ? Jh[i].map((v) => v * cap / lj) : Jh[i];
    const dz = Math.cos(az - sunAz);
    const side = 0.5 + 0.5 * dz;
    const ss = side * side; const s = ss * ss * (3 - 2 * ss);
    const mu = cosEl * dz;
    const lobe = Math.pow(Math.max(mu, 0), 8) * 0.6;
    const a = 1 - s, b = s + lobe;
    A[0][0] += a * a; A[0][1] += a * b; A[1][1] += b * b;
    for (let ch = 0; ch < 3; ch++) { B[0][ch] += a * J[ch]; B[1][ch] += b * J[ch]; }
  }
  A[1][0] = A[0][1];
  const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  const away = [0, 0, 0], sun = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    away[ch] = Math.max((B[0][ch] * A[1][1] - B[1][ch] * A[0][1]) / det, 0);
    sun[ch] = Math.max((A[0][0] * B[1][ch] - A[1][0] * B[0][ch]) / det, 0);
  }
  const up = [0, 0, 0];
  for (let i = 0; i < W; i++) {
    const L = get(3, i), T = get(7, i);
    for (let ch = 0; ch < 3; ch++) up[ch] += L[ch] / Math.max(1 - T[ch], 1e-4) * expo / W;
  }
  ATMO.uMsmInSun.value.setRGB(...sun, THREE.LinearSRGBColorSpace);
  ATMO.uMsmInAway.value.setRGB(...away, THREE.LinearSRGBColorSpace);
  ATMO.uMsmInUp.value.setRGB(...up, THREE.LinearSRGBColorSpace);
  // extinction: Mie aerosols as the height fog (scale height uMieH), Rayleigh as the uniform haze
  const e1 = U.uMieE.value, e2 = U.uMBL.value.y;
  ATMO.uMsmFogDensity.value = (e1 + e2) / 1000;
  ATMO.uMsmFogH0.value = 0;
  ATMO.uMsmFogFalloff.value = 1 / (((e1 * U.uMieH.value + e2 * U.uMBL.value.z) / (e1 + e2)) * 1000);
  ATMO.uMsmHaze.value = 1e-5;
  ATMO.uMsmHazeRGB.value.set(U.uRayS.value.x / 1000 / 1e-5, U.uRayS.value.y / 1000 / 1e-5, U.uRayS.value.z / 1000 / 1e-5);
  ATMO.uMsmFogOn.value = 1;
  void cfg;
}

// test views: dusk glow west, Belt of Venus east, zenith, S01-like toward the island, blue hour, sunset band, day, night
const DUSK = { sunEl: -3, sunAz: 300, night: 0.6, clouds: 'streaks', cloudDir: 80, cloudSeed: 3 };
export const testViews = [
  { pos: [-60, 6, 430], target: [-926, 146, -70], fov: 60, tod: DUSK },
  { pos: [-60, 6, 430], target: [806, 146, 930], fov: 60, tod: DUSK },
  { pos: [-60, 6, 430], target: [-60, 1006, 420], fov: 100, tod: DUSK },
  { pos: [-60, 5.55, 430], target: [-171.62, 81.2, -57.37], fov: 67, tod: { sunEl: -2.5, sunAz: 300, night: 0.6, clouds: 'streaks', cloudDir: 80, cloudSeed: 3 } },
  { pos: [-1003.7, 8.32, 1114.7], target: [0, 55, 0], fov: 40, tod: { sunEl: -6, sunAz: 305, night: 0.9, clouds: 'broken', cloudDir: 130, cloudSeed: 7 } },
  { pos: [450, 150, 779.4], target: [0, 25, 0], fov: 50, tod: { sunEl: 0.3, sunAz: 300, night: 0.1, clouds: 'band', cloudDir: 60, cloudSeed: 2 } },
  { pos: [0, 6, 1300], target: [0, 200, 0], fov: 60, tod: { sunEl: 35, sunAz: 200, night: 0, clouds: 'fair' } },
  { pos: [0, 6, 1300], target: [0, 300, 0], fov: 70, tod: { sunEl: -12, sunAz: 310, night: 1, clouds: 'clear' } },
];
export const testDeps = ['terrain'];
