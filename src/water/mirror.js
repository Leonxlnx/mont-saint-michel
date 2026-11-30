// Planar mirror shared by the water surfaces and the wet sand: renders the scene from the camera reflected in the
// horizontal plane y = level into a half-float target (mipmapped, so rough wet sand can sample a blurred copy).
// Updated lazily before each main render: once per camera pose / time (sub-pixel AA jitter reuses it).
// SSAO is switched off during the mirror render (screen-space AO belongs to the main view).
import * as THREE from 'three';
import { ATMO } from '../core/atmosphere.js';

export function getMirror(ctx) {
  if (ctx.registry.msmMirror) return ctx.registry.msmMirror;
  const r = ctx.renderer;
  const scale = ctx.quality === 'final' ? 0.75 : 0.6;
  const size = new THREE.Vector2(); r.getDrawingBufferSize(size);
  const W = Math.max(256, Math.round(size.x * scale)), H = Math.max(256, Math.round(size.y * scale));
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true;
  const cam = new THREE.PerspectiveCamera();
  const M = {
    level: 3.3, rt, texture: rt.texture, dummy, matrix: new THREE.Matrix4(), cam,
    uniforms: { uMirror: { value: rt.texture }, uMirrorMat: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 }, uMirrorLevel: { value: 3.3 } },
    hide: [], // objects hidden while rendering the mirror (the water surfaces themselves)
    key: '', busy: false, enabled: true,
  };
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const tmpV = new THREE.Vector3(), tmpT = new THREE.Vector3(), tmpU = new THREE.Vector3(), q = new THREE.Quaternion();

  M.update = (renderer, scene, camera) => {
    if (M.busy || !M.enabled || camera === cam) return;
    camera.updateMatrixWorld();
    const p = camera.position; camera.getWorldQuaternion(q);
    const key = [p.x.toFixed(3), p.y.toFixed(3), p.z.toFixed(3), q.x.toFixed(5), q.y.toFixed(5), q.z.toFixed(5), q.w.toFixed(5), camera.fov, ATMO.uMsmTime.value, M.level].join('|');
    if (key === M.key) return;
    M.key = key;
    M.busy = true;
    const L = M.level;
    // reflected camera (proper rotation; the projective lookup mirrors the image)
    cam.fov = camera.fov; cam.aspect = camera.aspect; cam.near = camera.near; cam.far = camera.far; cam.updateProjectionMatrix();
    cam.position.set(p.x, 2 * L - p.y, p.z);
    tmpV.set(0, 0, -1).applyQuaternion(q); // view dir
    tmpT.copy(p).add(tmpV); tmpT.y = 2 * L - tmpT.y;
    tmpU.set(0, 1, 0).applyQuaternion(q); tmpU.y = -tmpU.y;
    cam.up.copy(tmpU); cam.lookAt(tmpT); cam.updateMatrixWorld(true);
    // above the water only
    clip.set(new THREE.Vector3(0, 1, 0), -(L - 0.02));
    const prevClip = renderer.clippingPlanes, prevRT = renderer.getRenderTarget(), prevAO = ATMO.uMsmAOOn.value;
    const vis = M.hide.map((o) => o.visible); M.hide.forEach((o) => { o.visible = false; });
    M.uniforms.uMirror.value = dummy; // no feedback loop for materials sampling the mirror
    const prevOn = M.uniforms.uMirrorOn.value; M.uniforms.uMirrorOn.value = 0;
    ATMO.uMsmAOOn.value = 0;
    renderer.clippingPlanes = [clip];
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevRT);
    renderer.clippingPlanes = prevClip;
    ATMO.uMsmAOOn.value = prevAO;
    M.hide.forEach((o, i) => { o.visible = vis[i]; });
    M.uniforms.uMirror.value = rt.texture; M.uniforms.uMirrorOn.value = prevOn || 1;
    // camera projection may have been converted to reversed depth by the renderer; x/y rows are unaffected
    M.uniforms.uMirrorMat.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    M.uniforms.uMirrorLevel.value = L;
    M.busy = false;
  };

  // The mirror is rendered just before each main-scene render (top level, never nested inside another render:
  // a nested render would leave the renderer's global clipping state pointing at the mirror plane).
  const orig = r.render.bind(r);
  r.render = (scene, camera) => {
    if (scene === ctx.scene && camera !== cam && !M.busy) M.update(r, scene, camera);
    return orig(scene, camera);
  };
  ctx.registry.msmMirror = M;
  return M;
}

// GLSL: sample the mirror at a world position with a normal-based offset and a blur (lod) amount.
export const MIRROR_GLSL = /* glsl */ `
uniform sampler2D uMirror; uniform mat4 uMirrorMat; uniform float uMirrorOn, uMirrorLevel;
float msmMirrorW = 1.0; // coverage of the last lookup (0 where the reflected ray leaves the mirror image)
vec3 msmMirror(vec3 wp, vec2 offs, float lod) {
  vec4 c = uMirrorMat * vec4(wp.x, uMirrorLevel, wp.z, 1.0);
  vec2 uv = c.xy / c.w + offs;
  vec2 e = min(uv, 1.0 - uv);
  msmMirrorW = smoothstep(-0.01, 0.06, min(e.x, e.y));
  uv = clamp(uv, vec2(0.001), vec2(0.999));
  return textureLod(uMirror, uv, lod).rgb;
}
`;
