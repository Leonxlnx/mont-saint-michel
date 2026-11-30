// GPU texture baking: run a GLSL function over a square texture once, get a mipmapped THREE.Texture back.
//
//   import { bakeTexture } from '../core/texbake.js';
//   const albedo = bakeTexture(ctx.renderer, {
//     size: 2048,
//     glsl: `vec4 bake(vec2 uv) { float n = msm_fbm(uv * 8.0, 6); return vec4(vec3(0.5 + 0.3 * n), 1.0); }`,
//     uniforms: { uSeed: { value: 3 } },   // optional, declared automatically as float/vec*/sampler2D from the value type
//     colorSpace: 'srgb',                  // 'srgb' for albedo, 'linear' (default) for normal/roughness/height data
//     type: 'u8',                          // 'u8' (default) or 'half' / 'float' for height data
//     wrap: 'repeat',                      // 'repeat' (default) or 'clamp'
//   });
// NOISE_GLSL and COLOR_GLSL are available inside the snippet. For seamless tiling, sample periodic noise yourself
// (e.g. noise on a torus: msm_snoise(vec3(cos(a), sin(a), ...))) or use tile-friendly patterns.
// Baked textures are cached by key within a page: pass { key: 'stone-albedo' } to reuse.
import * as THREE from 'three';
import { NOISE_GLSL, COLOR_GLSL } from './glsl.js';

const cache = new Map();

function declare(uniforms) {
  let s = '';
  for (const [k, u] of Object.entries(uniforms || {})) {
    const v = u.value;
    const t = typeof v === 'number' ? 'float' : v?.isVector2 ? 'vec2' : v?.isVector3 || v?.isColor ? 'vec3' : v?.isVector4 ? 'vec4' : v?.isTexture ? 'sampler2D' : v?.isMatrix3 ? 'mat3' : v?.isMatrix4 ? 'mat4' : null;
    if (t) s += `uniform ${t} ${k};\n`;
  }
  return s;
}

export function bakeTexture(renderer, { size = 1024, width, height, glsl, uniforms = {}, colorSpace = 'linear', type = 'u8', wrap = 'repeat', key, anisotropy = 8 }) {
  if (key && cache.has(key)) return cache.get(key);
  const W = width || size, H = height || size;
  const ttype = type === 'half' ? THREE.HalfFloatType : type === 'float' ? THREE.FloatType : THREE.UnsignedByteType;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: ttype, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const wrapMode = wrap === 'clamp' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  rt.texture.wrapS = rt.texture.wrapT = wrapMode;
  rt.texture.anisotropy = anisotropy;
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: 'out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp float;\nin vec2 vUv; out vec4 outColor;\n${declare(uniforms)}\n${NOISE_GLSL}\n${COLOR_GLSL}\n${glsl}\nvoid main() { outColor = bake(vUv); }`,
    depthTest: false, depthWrite: false,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(prev);
  mat.dispose(); quad.geometry.dispose();
  const tex = rt.texture;
  // values written are stored as-is; tell three how to interpret them when sampling
  tex.colorSpace = colorSpace === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.userData.renderTarget = rt;
  if (key) cache.set(key, tex);
  return tex;
}

// Read a baked texture back to the CPU (e.g. to displace geometry with the same height pattern).
export function readTexture(renderer, tex) {
  const rt = tex.userData.renderTarget; if (!rt) throw new Error('not a baked texture');
  const isF = rt.texture.type !== THREE.UnsignedByteType;
  const buf = isF ? new Float32Array(rt.width * rt.height * 4) : new Uint8Array(rt.width * rt.height * 4);
  if (isF && rt.texture.type === THREE.HalfFloatType) {
    const tmp = new THREE.WebGLRenderTarget(rt.width, rt.height, { type: THREE.FloatType, depthBuffer: false });
    const m = new THREE.MeshBasicMaterial({ map: tex }); const s = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); s.add(q);
    renderer.setRenderTarget(tmp); renderer.render(s, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); renderer.readRenderTargetPixels(tmp, 0, 0, rt.width, rt.height, buf); renderer.setRenderTarget(null); tmp.dispose();
  } else renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
  return { data: buf, width: rt.width, height: rt.height };
}
