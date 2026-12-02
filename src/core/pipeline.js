// Offline render pipeline.
//   1. prepass (no jitter) -> depth texture -> screen-space AO (two radii, depth-aware blur) -> ATMO.uMsmAO
//   2. N sub-frames: sub-pixel AA jitter, thin-lens DOF, shutter time (motion blur) -> HalfFloat HDR -> summed into Float32
//   3. average -> bloom (mip chain) + halation (warm wide glow) -> exposure -> AgX -> grade -> vignette -> grain -> canvas
// The grade lives in LOOK (uniforms). Shots override values via engine.applyLook({...}).
import * as THREE from 'three';
import { ATMO } from './atmosphere.js';
import { halton } from './rng.js';

const FSQ_VS = /* glsl */ `out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const LOOK = {
  uExposure: { value: 1.0 },            // linear multiplier before tone mapping
  uWB: { value: new THREE.Vector3(1, 1, 1) }, // white balance gains (linear)
  uBloom: { value: 0.03 },             // bloom mix
  uBloomTint: { value: new THREE.Vector3(1.0, 0.92, 0.85) },
  uHalation: { value: 0.045 },           // warm halo around bright lights (film halation)
  uHalationTint: { value: new THREE.Vector3(1.0, 0.38, 0.16) },
  uHalationThreshold: { value: 1.2 },
  uContrast: { value: 1.15 },           // slope at the pivot in display space
  uPivot: { value: 0.42 },
  uSaturation: { value: 1.06 },
  uVibrance: { value: 0.15 },
  uLift: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
  uGamma: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
  uGain: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
  uShadowTint: { value: new THREE.Vector3(-0.010, 0.0, 0.028) },   // added in shadows (teal-navy)
  uHighlightTint: { value: new THREE.Vector3(0.018, 0.008, -0.03) }, // added in highlights (warm)
  uBlackLevel: { value: 0.035 },        // lifted black like V01 (p02 ~ 12/255)
  uVignette: { value: 0.3 },
  uGrain: { value: 0.025 },
  uGrainSize: { value: 1.2 },
  uCA: { value: 0.0006 },               // chromatic aberration (fraction of width at the corners)
  uSeed: { value: 0.0 },
  // per-shot matched tone curves (display space, 33 samples each, identity by default), strength 0..1
  uCurveR: { value: Array.from({ length: 33 }, (_, i) => i / 32) },
  uCurveG: { value: Array.from({ length: 33 }, (_, i) => i / 32) },
  uCurveB: { value: Array.from({ length: 33 }, (_, i) => i / 32) },
  uCurveMix: { value: 0.0 },
};

function fsMat(fs, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FSQ_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra });
}

const AO_FS = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D tDepth; uniform mat4 uProjInv; uniform vec2 uRes; uniform float uReversed, uFocalPx;
uniform float uRadiusS, uRadiusL, uIntensity, uFrame;
vec3 vpos(vec2 uv) { float d = texture(tDepth, uv).r; float z = uReversed > 0.5 ? d : d * 2.0 - 1.0; vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, z, 1.0); return p.xyz / p.w; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float d0 = texture(tDepth, vUv).r;
  bool sky = uReversed > 0.5 ? d0 <= 0.0 : d0 >= 1.0;
  if (sky) { outColor = vec4(1.0); return; }
  vec2 px = 1.0 / uRes;
  vec3 P = vpos(vUv);
  vec3 r = vpos(vUv + vec2(px.x, 0.0)), l = vpos(vUv - vec2(px.x, 0.0)), t = vpos(vUv + vec2(0.0, px.y)), b = vpos(vUv - vec2(0.0, px.y));
  vec3 dx = abs(r.z - P.z) < abs(P.z - l.z) ? r - P : P - l;
  vec3 dy = abs(t.z - P.z) < abs(P.z - b.z) ? t - P : P - b;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, -P) < 0.0) N = -N;
  float dist = -P.z;
  float noise = ign(gl_FragCoord.xy + uFrame * 7.0);
  float occS = 0.0, occL = 0.0, wS = 0.0, wL = 0.0;
  const int DIRS = 12; const int STEPS = 5;
  for (int i = 0; i < DIRS; i++) {
    float ang = (float(i) + noise) * 6.2831853 / float(DIRS);
    vec2 dir = vec2(cos(ang), sin(ang));
    for (int pass = 0; pass < 2; pass++) {
      float R = pass == 0 ? uRadiusS : uRadiusL;
      float rpx = clamp(R * uFocalPx / dist, 1.5, 260.0);
      for (int j = 0; j < STEPS; j++) {
        float s = (float(j) + fract(noise * 13.7 + float(i) * 0.37)) / float(STEPS);
        s = s * s;
        vec2 uv = vUv + dir * rpx * max(s, 1.0 / rpx) * px;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
        vec3 S = vpos(uv); vec3 v = S - P; float d2 = dot(v, v);
        float o = max(dot(N, v) * inversesqrt(d2 + 1e-6) - 0.08, 0.0);
        float fall = clamp(1.0 - d2 / (R * R), 0.0, 1.0);
        if (pass == 0) { occS += o * fall; wS += 1.0; } else { occL += o * fall; wL += 1.0; }
      }
    }
  }
  float aoS = 1.0 - clamp(occS / max(wS, 1.0) * 2.2 * uIntensity, 0.0, 1.0);
  float aoL = 1.0 - clamp(occL / max(wL, 1.0) * 1.8 * uIntensity, 0.0, 1.0);
  float ao = aoS * mix(1.0, aoL, 0.8);
  outColor = vec4(ao, -P.z, 0.0, 1.0);
}`;

const AO_BLUR_FS = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D tAO; uniform vec2 uDir; uniform vec2 uRes;
void main() {
  vec2 c = texture(tAO, vUv).rg; float sum = c.r, w = 1.0;
  for (int i = -6; i <= 6; i++) {
    if (i == 0) continue;
    vec2 s = texture(tAO, vUv + uDir * float(i) / uRes).rg;
    float wd = exp(-abs(s.g - c.g) / (0.03 * c.g + 0.02)) * exp(-float(i * i) / 18.0);
    sum += s.r * wd; w += wd;
  }
  outColor = vec4(sum / w, c.g, 0.0, 1.0);
}`;

const COPY_FS = /* glsl */ `precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D tSrc; uniform float uScale; void main() { outColor = texture(tSrc, vUv) * uScale; }`;

// 13-tap downsample (with luminance-weighted first pass to avoid fireflies)
const DOWN_FS = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst, uThreshold;
vec3 s(vec2 o) { return texture(tSrc, vUv + o * uTexel).rgb; }
vec3 kw(vec3 c) { return uFirst > 0.5 ? c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.25) : c; }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2)), d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2)), j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 col = kw(e) * 0.125 + kw(a + c + g + i) * 0.03125 + kw(b + d + f + h) * 0.0625 + kw(j + k + l + m) * 0.125;
  if (uFirst > 0.5) { float L = dot(col, vec3(0.2126, 0.7152, 0.0722)); col *= max(L - uThreshold, 0.0) / max(L, 1e-4); }
  outColor = vec4(col, 1.0);
}`;
const UP_FS = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 outColor; uniform sampler2D tSrc; uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uRadius;
void main() {
  vec2 r = uTexel * uRadius;
  vec3 c = texture(tSrc, vUv + vec2(-r.x, r.y)).rgb + 2.0 * texture(tSrc, vUv + vec2(0, r.y)).rgb + texture(tSrc, vUv + r).rgb
         + 2.0 * texture(tSrc, vUv + vec2(-r.x, 0)).rgb + 4.0 * texture(tSrc, vUv).rgb + 2.0 * texture(tSrc, vUv + vec2(r.x, 0)).rgb
         + texture(tSrc, vUv - r).rgb + 2.0 * texture(tSrc, vUv + vec2(0, -r.y)).rgb + texture(tSrc, vUv + vec2(r.x, -r.y)).rgb;
  outColor = vec4(c / 16.0 + texture(tPrev, vUv).rgb, 1.0);
}`;

const FINAL_FS = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D tHDR, tBloom, tHalo; uniform vec2 uRes;
uniform float uExposure, uBloom, uHalation, uContrast, uPivot, uSaturation, uVibrance, uBlackLevel, uVignette, uGrain, uGrainSize, uCA, uSeed;
uniform float uCurveR[33], uCurveG[33], uCurveB[33], uCurveMix;
float curve(float x, int ch) { x = clamp(x, 0.0, 1.0) * 32.0; int i = int(min(floor(x), 31.0)); float f = x - float(i);
  if (ch == 0) return mix(uCurveR[i], uCurveR[i + 1], f); if (ch == 1) return mix(uCurveG[i], uCurveG[i + 1], f); return mix(uCurveB[i], uCurveB[i + 1], f); }
uniform vec3 uWB, uBloomTint, uHalationTint, uLift, uGamma, uGain, uShadowTint, uHighlightTint;
// AgX (Troy Sobotka), fitted polynomial version (Benjamin Wrensch, MIT)
vec3 agxContrast(vec3 x) { vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 agx(vec3 c) {
  const mat3 m = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  c = m * c; c = clamp(log2(max(c, 1e-10)), -12.47393, 4.026069); c = (c + 12.47393) / 16.49999; return agxContrast(c);
}
vec3 agxEotf(vec3 c) {
  const mat3 mi = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  return pow(max(mi * c, 0.0), vec3(2.2));
}
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 lin2srgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 cuv = vUv - 0.5;
  float ca = uCA * dot(cuv, cuv) * 4.0;
  vec3 hdr;
  hdr.r = texture(tHDR, vUv - cuv * ca).r; hdr.g = texture(tHDR, vUv).g; hdr.b = texture(tHDR, vUv + cuv * ca).b;
  hdr += texture(tBloom, vUv).rgb * uBloom * uBloomTint;
  hdr += texture(tHalo, vUv).rgb * uHalation * uHalationTint;
  hdr *= uExposure * uWB;
  // tone map in display space (AgX gives the filmic roll-off; we output sRGB-encoded 0..1)
  vec3 c = agx(hdr);             // AgX log-encoded, already perceptual
  c = agxEotf(c);                // linear display
  c = lin2srgb(c);               // display-referred perceptual 0..1
  // contrast S-curve around the pivot, endpoints preserved
  vec3 lo = uPivot * pow(clamp(c / uPivot, 0.0, 1.0), vec3(uContrast));
  vec3 hi = 1.0 - (1.0 - uPivot) * pow(clamp((1.0 - c) / (1.0 - uPivot), 0.0, 1.0), vec3(uContrast));
  c = mix(lo, hi, step(uPivot, c));
  // lift / gamma / gain
  c = pow(max(c * uGain + uLift * (1.0 - c), 0.0), 1.0 / uGamma);
  // split toning by luminance
  float L = luma(c);
  c += uShadowTint * (1.0 - smoothstep(0.0, 0.55, L)) + uHighlightTint * smoothstep(0.35, 1.0, L);
  // saturation + vibrance
  L = luma(c);
  float sat = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  c = mix(vec3(L), c, uSaturation + uVibrance * (1.0 - sat));
  // black level (film fade)
  c = uBlackLevel + c * (1.0 - uBlackLevel);
  // matched per-shot curves (fitted to the target frame by tools/fitcurves.py)
  if (uCurveMix > 0.0) c = mix(c, vec3(curve(c.r, 0), curve(c.g, 1), curve(c.b, 2)), uCurveMix);
  // vignette (smooth, aspect-correct)
  vec2 v = cuv * vec2(uRes.x / uRes.y, 1.0);
  c *= mix(1.0, smoothstep(1.25, 0.25, length(v)), uVignette);
  // grain: luminance-weighted, strongest in the mids
  vec2 g = floor(gl_FragCoord.xy / uGrainSize);
  float n = (hash(g + uSeed * 17.0) + hash(g * 1.7 + uSeed * 31.0) - 1.0);
  c += n * uGrain * (0.35 + 0.65 * (1.0 - abs(L * 2.0 - 1.0)));
  // dither
  c += (hash(gl_FragCoord.xy + uSeed) - 0.5) / 255.0;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class Pipeline {
  constructor(renderer, width, height, opts = {}) {
    this.renderer = renderer;
    this.w = width; this.h = height;
    this.reversed = !!opts.reversed;
    const depthTex = new THREE.DepthTexture(width, height, THREE.FloatType);
    depthTex.format = THREE.DepthFormat;
    this.rtScene = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: true, depthTexture: depthTex, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rtAccum = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rtAvg = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rtAO = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rtAO2 = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
    // bloom chain
    this.mips = [];
    let w = width, h = height;
    for (let i = 0; i < 7; i++) {
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      this.mips.push({ down: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }),
        up: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) });
    }
    this.blank = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mAO = fsMat(AO_FS, { tDepth: { value: depthTex }, uProjInv: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(width, height) }, uReversed: { value: this.reversed ? 1 : 0 }, uFocalPx: { value: 1000 }, uRadiusS: { value: 0.8 }, uRadiusL: { value: 6.0 }, uIntensity: { value: 1.0 }, uFrame: { value: 0 } });
    this.mAOBlur = fsMat(AO_BLUR_FS, { tAO: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uRes: { value: new THREE.Vector2(width, height) } });
    this.mAdd = fsMat(COPY_FS, { tSrc: { value: null }, uScale: { value: 1 } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.mCopy = fsMat(COPY_FS, { tSrc: { value: null }, uScale: { value: 1 } });
    this.mDown = fsMat(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 0 } });
    this.mUp = fsMat(UP_FS, { tSrc: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } });
    this.mFinal = fsMat(FINAL_FS, { tHDR: { value: null }, tBloom: { value: null }, tHalo: { value: null }, uRes: { value: new THREE.Vector2(width, height) }, ...LOOK });
    this.ao = { radiusS: 0.8, radiusL: 6.0, intensity: 1.0, enabled: true };
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.qScene, this.qCam);
  }

  // camera jitter: offset the projection by (jx, jy) pixels and the eye by (lx, ly) metres on the lens plane
  // keeping the focus plane fixed. Call camera.updateProjectionMatrix() before.
  static jitterCamera(camera, w, h, jx, jy, lx, ly, focus) {
    const e = camera.projectionMatrix.elements;
    if (lx || ly) {
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      camera.position.addScaledVector(right, lx).addScaledVector(up, ly);
      camera.updateMatrixWorld(true);
      e[8] -= e[0] * lx / focus; e[9] -= e[5] * ly / focus;
    }
    e[8] += 2 * jx / w; e[9] += 2 * jy / h;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  computeAO(scene, camera, frameIndex = 0) {
    const r = this.renderer;
    ATMO.uMsmAOOn.value = 0;
    r.setRenderTarget(this.rtScene); r.clear(); r.render(scene, camera);
    if (!this.ao.enabled) return;
    const u = this.mAO.uniforms;
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    u.uFocalPx.value = camera.projectionMatrix.elements[5] * this.h * 0.5;
    u.uRadiusS.value = this.ao.radiusS; u.uRadiusL.value = this.ao.radiusL; u.uIntensity.value = this.ao.intensity; u.uFrame.value = frameIndex;
    this.pass(this.mAO, this.rtAO);
    this.mAOBlur.uniforms.tAO.value = this.rtAO.texture; this.mAOBlur.uniforms.uDir.value.set(1, 0); this.pass(this.mAOBlur, this.rtAO2);
    this.mAOBlur.uniforms.tAO.value = this.rtAO2.texture; this.mAOBlur.uniforms.uDir.value.set(0, 1); this.pass(this.mAOBlur, this.rtAO);
    ATMO.uMsmAO.value = this.rtAO.texture;
    ATMO.uMsmInvRes.value.set(1 / this.w, 1 / this.h);
  }

  // setSub(i, n) must position the camera / scene for sub-frame i of n (time, lens, jitter) and return the camera.
  renderAccumulated(scene, n, setSub, frameIndex = 0) {
    const r = this.renderer;
    r.setRenderTarget(this.rtAccum); r.setClearColor(0x000000, 0); r.clear(true, false, false);
    ATMO.uMsmAOOn.value = this.ao.enabled ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const cam = setSub(i, n);
      r.setRenderTarget(this.rtScene); r.clear(); r.render(scene, cam);
      this.mAdd.uniforms.tSrc.value = this.rtScene.texture; this.mAdd.uniforms.uScale.value = 1 / n;
      this.pass(this.mAdd, this.rtAccum);
    }
    ATMO.uMsmAOOn.value = 0;
  }

  finish(seed = 0) {
    // average -> half float, bloom chain
    this.mCopy.uniforms.tSrc.value = this.rtAccum.texture; this.mCopy.uniforms.uScale.value = 1;
    this.pass(this.mCopy, this.rtAvg);
    let src = this.rtAvg;
    for (let i = 0; i < this.mips.length; i++) {
      const t = this.mips[i].down;
      this.mDown.uniforms.tSrc.value = src.texture; this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.mDown.uniforms.uFirst.value = i === 0 ? 1 : 0; this.mDown.uniforms.uThreshold.value = i === 0 ? 0.0 : 0;
      this.pass(this.mDown, t); src = t;
    }
    // upsample: bloom = sum of all levels (tight), halation = deep levels only (wide)
    let prev = this.blank;
    for (let i = this.mips.length - 1; i >= 0; i--) {
      const m = this.mips[i];
      this.mUp.uniforms.tSrc.value = m.down.texture; this.mUp.uniforms.tPrev.value = prev.texture;
      this.mUp.uniforms.uTexel.value.set(1 / m.down.width, 1 / m.down.height); this.mUp.uniforms.uRadius.value = 1.0;
      this.pass(this.mUp, m.up); prev = m.up;
    }
    // auto exposure (once per page, so film shots stay stable): log-average luminance of a small mip -> key
    if (this.autoKey > 0 && this.autoExpo === undefined) {
      const m = this.mips[4].down; const buf = new Float32Array(m.width * m.height * 4);
      const tmp = new THREE.WebGLRenderTarget(m.width, m.height, { type: THREE.FloatType, depthBuffer: false });
      this.mCopy.uniforms.tSrc.value = m.texture; this.mCopy.uniforms.uScale.value = 1; this.pass(this.mCopy, tmp);
      this.renderer.readRenderTargetPixels(tmp, 0, 0, m.width, m.height, buf); tmp.dispose();
      let acc = 0, n = 0;
      for (let i = 0; i < buf.length; i += 4) { const L = 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]; if (L > 0) { acc += Math.log(L + 1e-5); n++; } }
      const avg = Math.exp(acc / Math.max(n, 1));
      this.autoExpo = THREE.MathUtils.clamp(this.autoKey / Math.max(avg, 1e-5), 0.25, 8);
    }
    const f = this.mFinal.uniforms;
    f.tHDR.value = this.rtAvg.texture;
    if (this.autoExpo !== undefined) { this._manualExpo ??= LOOK.uExposure.value; LOOK.uExposure.value = this._manualExpo * this.autoExpo; } f.tBloom.value = this.mips[0].up.texture; f.tHalo.value = this.mips[2].up.texture;
    LOOK.uSeed.value = seed;
    this.renderer.setRenderTarget(null);
    this.pass(this.mFinal, null);
  }
}
