// Entry. URL params:
//   shot=S01            build for this shot (camera focus, time of day, look) and expose window.__renderShot(id)
//   test=<module>&view=N  build sky + module deps + module, camera from module.testViews[N]
//   only=a,b,c          restrict the module list (debug)
//   skip=a,b            drop modules (debug)
//   w, h, spp, quality  output size, samples per pixel, preview|high|final
//   tod=day|dusk|night or sunEl=..&sunAz=..   override time of day
//   mode=still|interactive
import * as THREE from 'three';
import { Engine, cameraPath } from './core/engine.js';
import { patchScene } from './core/atmosphere.js';

export const MODULES = ['sky', 'terrain', 'water', 'rock', 'ramparts', 'village', 'abbey', 'vegetation', 'lights'];
const params = Object.fromEntries(new URLSearchParams(location.search));
if (params.nolightloop) globalThis.__MSM_NOLOOP = true;
const SPP = { preview: 6, high: 24, final: 40 };
const TOD = { day: { sunEl: 35, sunAz: 200, night: 0 }, golden: { sunEl: 4, sunAz: 292, night: 0 }, sunset: { sunEl: 0.5, sunAz: 300, night: 0.1 },
  dusk: { sunEl: -3, sunAz: 302, night: 0.6 }, blue: { sunEl: -6.5, sunAz: 305, night: 0.9 }, night: { sunEl: -12, sunAz: 310, night: 1 } };

async function loadModule(name) {
  try { return await import(`./modules/${name}.js`); } catch (e) {
    if (String(e.message).includes('Failed to fetch') || String(e.message).includes('404')) { console.warn(`[main] module ${name} not present`); return null; }
    throw e;
  }
}

async function main() {
  const shots = await fetch('./src/world/shots.json').then((r) => r.json());
  const quality = params.quality || 'preview';
  let shot = params.shot ? shots.find((s) => s.id === params.shot) : null;
  let testMod = null, view = null;
  if (params.test) {
    testMod = await loadModule(params.test);
    if (!testMod) throw new Error('test module not found: ' + params.test);
    view = (testMod.testViews || [])[Number(params.view || 0)] || { pos: [300, 80, 300], target: [0, 40, 0], fov: 35 };
  }
  if (shot?.tod?.tide && !params.tide) params.tide = shot.tod.tide;
  const width = Number(params.w || shot?.w || 1600), height = Number(params.h || shot?.h || 900);
  const engine = new Engine({ width, height, quality, params });
  window.__engine = engine;
  window.__GPU_INFO = engine.gpuInfo;
  await engine.init();

  // focus points (LOD) = camera positions of the still + the film path
  const focus = [];
  if (shot) {
    focus.push(new THREE.Vector3(...shot.cam.pos));
    if (shot.film?.keys) { const p = cameraPath(shot.film.keys); for (let i = 0; i <= 12; i++) focus.push(new THREE.Vector3(...p(i / 12).pos)); }
  } else if (view) focus.push(new THREE.Vector3(...view.pos));
  if (focus.length) engine.focus = focus;
  let tod = { ...(TOD[shot?.tod?.preset] || TOD.dusk), ...(shot?.tod || {}), ...(view?.tod || {}) };
  if (params.tod) tod = { ...tod, ...TOD[params.tod] };
  if (params.sunEl) tod.sunEl = Number(params.sunEl);
  if (params.sunAz) tod.sunAz = Number(params.sunAz);
  engine.tod = tod;

  let names = MODULES.slice();
  // tests always include the lights module last: it owns the sun (direct light + shadows) and the floodlights
  if (testMod) names = ['sky', ...(testMod.testDeps || []), params.test, 'lights'].filter((v, i, a) => a.indexOf(v) === i);
  if (params.only) names = names.filter((n) => params.only.split(',').includes(n) || n === 'sky' || n === 'lights');
  if (params.skip) names = names.filter((n) => !params.skip.split(',').includes(n));
  const mods = {};
  for (const n of names) {
    const m = n === params.test ? testMod : await loadModule(n);
    if (!m) continue;
    const t0 = performance.now();
    const res = await m.build(engine);
    if (n === 'sky') engine.sky = res;
    if (m.update) engine.onUpdate((t) => m.update(engine, t));
    mods[n] = m;
    engine.stats['build_' + n + '_s'] = +((performance.now() - t0) / 1000).toFixed(2);
    console.log(`[main] built ${n} in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  }
  engine.setTod(tod);
  engine.buildEnvironment();
  if (shot?.look) engine.applyLook(shot.look);
  if (params.nocurves) engine.applyLook({ uCurveMix: 0 });
  if (view?.look) engine.applyLook(view.look);
  if (shot?.ao) Object.assign(engine.pipeline.ao, shot.ao);
  if (shot?.autoKey || params.autoKey) engine.pipeline.autoKey = Number(params.autoKey || shot.autoKey);
  if (view?.ao) Object.assign(engine.pipeline.ao, view.ao);
  // pre-compile every program in parallel (KHR_parallel_shader_compile) so the first image does not stall
  {
    const tc = performance.now();
    patchScene(engine.scene);
    const c0 = shot ? shot.cam : view;
    if (c0) engine.setCamera(c0);
    engine.renderer.setRenderTarget(engine.pipeline.rtScene);
    try { await engine.renderer.compileAsync(engine.scene, engine.camera); } catch (e) { console.warn('compileAsync failed', e.message); }
    engine.renderer.setRenderTarget(null);
    engine.stats.precompile_s = +((performance.now() - tc) / 1000).toFixed(2);
  }
  engine.countStats();
  window.__STATS = engine.stats;

  const spp = Number(params.spp || SPP[quality] || 8);
  const toPNG = () => engine.canvas.toDataURL('image/png');
  const camStatic = (c) => () => c;

  window.__renderShot = async (id) => {
    const s = shots.find((x) => x.id === id) || shot;
    if (params.timing) {
      // warm-up: compile every program first, then time one sub-frame and the full still separately
      const gl = engine.renderer.getContext();
      let t = performance.now(); engine.setCamera(s.cam); engine.renderer.compile(engine.scene, engine.camera); gl.finish();
      engine.stats.compile_s = +((performance.now() - t) / 1000).toFixed(2);
      t = performance.now(); engine.renderImage(camStatic(s.cam), { spp: 1 }); gl.finish();
      engine.stats.first_1spp_s = +((performance.now() - t) / 1000).toFixed(2);
      t = performance.now(); engine.renderImage(camStatic(s.cam), { spp: 1 }); gl.finish();
      engine.stats.second_1spp_s = +((performance.now() - t) / 1000).toFixed(2);
    }
    const t0 = performance.now();
    engine.renderImage(camStatic(s.cam), { spp, aperture: s.cam.aperture || 0, focus: s.cam.focus, t0: s.cam.t ?? 0 });
    engine.stats.render_s = +((performance.now() - t0) / 1000).toFixed(2);
    return toPNG();
  };
  window.__renderTest = async () => {
    const t0 = performance.now();
    engine.renderImage(camStatic(view), { spp, aperture: view.aperture || 0, focus: view.focus });
    engine.stats.render_s = +((performance.now() - t0) / 1000).toFixed(2);
    return toPNG();
  };
  // film frame: local time u in seconds within the shot
  window.__renderFilmFrame = async (id, tLocal, frameIndex, opts = {}) => {
    const s = shots.find((x) => x.id === id) || shot;
    const path = cameraPath(s.film.keys, s.film.ease !== false);
    const dur = s.film.dur;
    const camAt = (t) => path(t / dur);
    const t0 = performance.now();
    engine.renderImage(camAt, { spp: opts.spp || spp, shutter: opts.shutter ?? 0.5, aperture: s.film.aperture || 0, focus: s.film.focus, t0: tLocal, seed: frameIndex });
    engine.stats.render_s = +((performance.now() - t0) / 1000).toFixed(2);
    return opts.raw ? null : toPNG();
  };
  window.__READY = true;
  console.log('[main] ready', JSON.stringify(engine.stats));

  if (params.mode === 'interactive') {
    // simple preview loop: renders a cheap frame per animation frame (no accumulation)
    const loop = () => { if (shot) engine.renderImage(camStatic(shot.cam), { spp: 1 }); requestAnimationFrame(loop); };
    loop();
  }
}

main().catch((e) => { console.error(e); window.__RENDER_ERROR = String(e && (e.stack || e.message || e)); });
