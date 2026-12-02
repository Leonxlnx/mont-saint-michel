// Engine: renderer, scene, camera, site data, sky/environment, shots, offline pipeline.
//
// Modules (src/modules/<name>.js) export:
//   async build(ctx)          create meshes/lights, ctx.add(obj)
//   update(ctx, t)  optional  per-frame animation (t = seconds, deterministic)
//   testViews       optional  [{ pos:[x,y,z], target:[x,y,z], fov, tod:{sunEl,sunAz} }] for isolated test renders
//   testDeps        optional  other modules needed in test renders (e.g. ['terrain'])
//
// ctx members most modules need:
//   ctx.THREE, ctx.scene, ctx.camera, ctx.renderer, ctx.site (Site: groundAt, surfaceAt, osm features)
//   ctx.add(obj, { shadows: true, receive: true })   add to the scene (cast/receive shadow flags applied recursively)
//   ctx.rng(label)                                   deterministic RNG
//   ctx.focus                                        array of THREE.Vector3: camera positions of the shot being rendered
//   ctx.distToFocus(x, y, z)                         metres to the nearest focus point
//   ctx.detail(x, y, z)                              0..1 detail budget (1 near the camera, ~0.05 at 2 km)
//   ctx.quality                                      'preview' | 'high' | 'final'
//   ctx.tod                                          { sunEl, sunAz (compass deg, 0 = north, 90 = east), night 0..1 }
//   ctx.sunDir                                       THREE.Vector3 toward the sun
//   ctx.registry                                     shared data between modules (e.g. registry.lightSlots)
//   ctx.onUpdate(fn(t))                              animation hook
//   ctx.stats                                        counters (triangles, instances) shown in render logs
import * as THREE from 'three';
import { Site } from './site.js';
import { RNG } from './rng.js';
import { Pipeline, LOOK } from './pipeline.js';
import { ATMO, patchScene } from './atmosphere.js';
import { halton } from './rng.js';

export function sunDirFrom(elDeg, azDeg) {
  const el = THREE.MathUtils.degToRad(elDeg), az = THREE.MathUtils.degToRad(azDeg);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

export class Engine {
  constructor({ width, height, quality = 'preview', params }) {
    this.THREE = THREE;
    this.width = width; this.height = height; this.quality = quality; this.params = params;
    this.updates = []; this.registry = { lightSlots: [] }; this.stats = {};
    this.focus = [new THREE.Vector3(0, 60, 600)];
    this.tod = { sunEl: -3, sunAz: 300, night: 0.5 };
    this.sunDir = sunDirFrom(-3, 300);
    this.time = 0;

    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    document.body.appendChild(canvas);
    this.canvas = canvas;
    let renderer = null;
    const base = { canvas, antialias: false, alpha: false, stencil: false, depth: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' };
    try {
      renderer = new THREE.WebGLRenderer({ ...base, reversedDepthBuffer: true });
      if (!renderer.capabilities.reversedDepthBuffer) throw new Error('no EXT_clip_control');
      this.reversed = true;
    } catch (e) {
      console.warn('reversed depth unavailable (' + e.message + '), using logarithmic depth');
      renderer?.dispose();
      renderer = new THREE.WebGLRenderer({ ...base, logarithmicDepthBuffer: true });
      this.reversed = false;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = false;
    this.renderer = renderer;
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuInfo = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + (this.reversed ? ' | reversedZ' : ' | logZ');

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x000000, 0.0); // enables the fog chunks; the real fog is ATMO (atmosphere.js)
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.3, 80000);
    this.scene.add(this.camera);
    this.pipeline = new Pipeline(renderer, width, height, { reversed: this.reversed });
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  async init() { this.site = await Site.load(); }

  rng(label) { return new RNG(label); }
  onUpdate(fn) { this.updates.push(fn); }
  add(obj, { shadows = true, receive = true } = {}) {
    obj.traverse((o) => { if (o.isMesh || o.isInstancedMesh) { o.castShadow = o.castShadow || shadows; o.receiveShadow = o.receiveShadow || receive; } });
    this.scene.add(obj);
    return obj;
  }
  distToFocus(x, y, z) {
    let best = Infinity;
    for (const f of this.focus) { const dx = f.x - x, dy = f.y - y, dz = f.z - z; const d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
    return Math.sqrt(best);
  }
  detail(x, y, z) { const d = this.distToFocus(x, y, z); return THREE.MathUtils.clamp(40 / (d + 40), 0.03, 1); }

  setTod(tod) {
    this.tod = { sunEl: -3, sunAz: 300, night: 0.5, ...tod };
    this.sunDir = sunDirFrom(this.tod.sunEl, this.tod.sunAz);
    ATMO.uMsmSunDir.value.copy(this.sunDir);
    if (this.sky?.setTod) this.sky.setTod(this.tod, this);
    for (const fn of this.todHooks || []) fn(this.tod);
    this.renderer.shadowMap.needsUpdate = true;
  }
  onTod(fn) { (this.todHooks ||= []).push(fn); }

  buildEnvironment() {
    if (!this.sky?.envScene) return;
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(this.sky.envScene, 0, 1, 50000);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = this.sky.envIntensity ?? 1.0;
  }

  applyLook(look = {}) {
    for (const [k, v] of Object.entries(look)) {
      const u = LOOK[k];
      if (!u) { console.warn('unknown look key', k); continue; }
      if (Array.isArray(v) && Array.isArray(u.value)) u.value = v.slice(); else if (Array.isArray(v)) u.value.set(...v); else u.value = v;
    }
  }

  setCamera({ pos, target, fov, near, far, roll = 0 }) {
    const c = this.camera;
    c.position.set(...pos);
    c.up.set(0, 1, 0);
    c.lookAt(new THREE.Vector3(...target));
    if (roll) c.rotateZ(THREE.MathUtils.degToRad(roll));
    if (fov) c.fov = fov;
    if (near) c.near = near;
    if (far) c.far = far;
    c.aspect = this.width / this.height;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
  }

  setTime(t) {
    this.time = t;
    ATMO.uMsmTime.value = t;
    for (const fn of this.updates) fn(t);
  }

  // Render one image: camera(t) gives the camera state at time t (for motion blur within the shutter).
  // opts: { spp, shutter (fraction of a frame at 30 fps), aperture (lens radius m), focus (m), t0 (frame time), seed }
  renderImage(cameraAt, opts = {}) {
    const spp = opts.spp ?? 16, shutter = opts.shutter ?? 0, aperture = opts.aperture ?? 0, t0 = opts.t0 ?? 0;
    const fps = 30;
    patchScene(this.scene);
    // prepass + AO at the frame centre
    this.setCamera(cameraAt(t0));
    this.setTime(t0);
    this.renderer.shadowMap.needsUpdate = true;
    this.pipeline.computeAO(this.scene, this.camera, opts.seed ?? 0);
    const focus = opts.focus ?? this.camera.position.distanceTo(new THREE.Vector3(...cameraAt(t0).target));
    this.pipeline.renderAccumulated(this.scene, spp, (i, n) => {
      const u = (i + 0.5) / n;
      const t = t0 + (shutter > 0 ? (halton(i + 1, 5) - 0.5) * shutter / fps : 0);
      this.setCamera(cameraAt(t));
      if (shutter > 0) this.setTime(t);
      // AA: Gaussian-ish jitter (radius ~0.6 px)
      const a = halton(i + 1, 2), b = halton(i + 1, 3);
      const r = Math.sqrt(-2 * Math.log(1 - a * 0.999)) * 0.42, th = 2 * Math.PI * b;
      let lx = 0, ly = 0;
      if (aperture > 0) { const ra = Math.sqrt(halton(i + 1, 7)) * aperture, ta = 2 * Math.PI * halton(i + 1, 11); lx = Math.cos(ta) * ra; ly = Math.sin(ta) * ra; }
      Pipeline.jitterCamera(this.camera, this.width, this.height, r * Math.cos(th), r * Math.sin(th), lx, ly, focus);
      void u;
      return this.camera;
    }, opts.seed ?? 0);
    this.pipeline.finish(opts.seed ?? 0);
  }

  countStats() {
    let tris = 0, meshes = 0, inst = 0;
    this.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      const g = o.geometry; const n = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
      const k = o.isInstancedMesh ? o.count : 1; inst += o.isInstancedMesh ? o.count : 0;
      tris += n * k;
    });
    const info = this.renderer.info;
    this.stats.meshes = meshes; this.stats.instances = inst; this.stats.trianglesM = +(tris / 1e6).toFixed(2);
    this.stats.gpuGeometries = info.memory.geometries; this.stats.gpuTextures = info.memory.textures;
    if (performance.memory) this.stats.jsHeapMB = Math.round(performance.memory.usedJSHeapSize / 1048576);
    return this.stats;
  }
}

// Catmull-Rom camera path through keys [{t, pos, target, fov}] with smoothstep easing at both ends.
export function cameraPath(keys, ease = true) {
  const K = keys.slice().sort((a, b) => a.t - b.t);
  const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const cr = (p0, p1, p2, p3, t) => p1.map((v, i) => 0.5 * (2 * v + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * v + 4 * p2[i] - p3[i]) * t * t + (-p0[i] + 3 * v - 3 * p2[i] + p3[i]) * t * t * t));
  return (u) => {
    if (K.length === 1) return { ...K[0] };
    let x = Math.min(Math.max(u, 0), 1);
    if (ease) x = x * x * (3 - 2 * x) * 0.35 + x * 0.65; // gentle ease, never fully stops
    const tt = K[0].t + (K[K.length - 1].t - K[0].t) * x;
    let i = 0; while (i < K.length - 2 && tt > K[i + 1].t) i++;
    const a = K[Math.max(i - 1, 0)], b = K[i], c = K[i + 1], d = K[Math.min(i + 2, K.length - 1)];
    const s = (tt - b.t) / Math.max(c.t - b.t, 1e-6);
    return { ...b, pos: cr(a.pos, b.pos, c.pos, d.pos, s), target: cr(a.target, b.target, c.target, d.target, s), fov: b.fov + ((c.fov ?? b.fov) - b.fov) * s, roll: (b.roll || 0) + ((c.roll || 0) - (b.roll || 0)) * s, near: b.near, far: b.far, _lerp: lerp3 };
  };
}
