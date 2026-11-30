// Floodlighting of the abbey, spire and ramparts (dusk / blue hour / night), owned by the lead.
// Real installation: warm-white LED floods hidden at the foot of the walls and on terraces, grazing the granite upward;
// the spire and archangel lit from the choir roofs. Lights fade in with ctx.tod.night (0.25 .. 0.7).
// 4 shadowed three.js SpotLights (each adds unrolled shader code = slow driver compile); the rest use addLight().
// Max 6 shadowed lights (16 texture units per fragment shader on ANGLE/D3D11). Shadow maps are static (renderer.shadowMap.autoUpdate = false) and refreshed once per rendered image.
import * as THREE from 'three';
import { addLight } from '../core/atmosphere.js';

// Kelvin -> linear RGB (approximation, normalised to max 1)
export function kelvin(k) {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = new THREE.Color(Math.min(255, Math.max(0, r)) / 255, Math.min(255, Math.max(0, g)) / 255, Math.min(255, Math.max(0, b)) / 255);
  c.convertSRGBToLinear();
  const m = Math.max(c.r, c.g, c.b); return c.multiplyScalar(1 / m);
}

// [name, light pos (x, z, height above ground), aim (x, y, z), angle deg, intensity (cd, before global gain), kelvin, shadow]
const FLOODS = [
  ['south-low', [8, 72, 1.5], [10, 88, 18], 34, 2.25e+06, 2200, true],
  ['south-east', [62, 52, 1.5], [24, 92, 6], 32, 2.00e+06, 2200, false],
  ['east-chatelet', [92, -18, 1.5], [40, 82, -12], 30, 1.50e+06, 2200, false],
  ['north-east-merveille', [70, -95, 1.0], [10, 70, -32], 30, 3.00e+06, 2200, false],
  ['north-merveille', [-10, -110, 1.0], [-8, 68, -30], 30, 3.25e+06, 2200, true],
  ['north-west', [-85, -80, 1.0], [-38, 70, -20], 30, 2.50e+06, 2200, false],
  ['west-terrace', [-120, 10, 1.0], [-45, 80, 4], 30, 3.00e+06, 2200, true],
  ['south-west', [-80, 75, 1.5], [-20, 84, 18], 32, 2.50e+06, 2200, false],
  ['spire-se', [30, 96, 26], [2, 150, 4], 9, 1.6e6, 3400, true],
  ['spire-nw', [-34, 92, -26], [2, 152, 4], 9, 1.2e6, 3400, false],
  // ramparts band, grazing from outside at the tide line
  ['ramparts-s', [40, 175, 0.5], [55, 16, 112], 42, 0.4e5, 2500, false],
  ['ramparts-se', [175, 110, 0.5], [125, 18, 70], 42, 0.4e5, 2500, false],
  ['ramparts-e', [195, 0, 0.5], [137, 20, 0], 40, 0.4e5, 2500, false],
  ['gabriel', [-150, 110, 0.5], [-115, 18, 52], 38, 0.35e5, 2500, false],
];

export async function build(ctx) {
  const site = ctx.site;
  const group = new THREE.Group(); group.name = 'floodlights';
  const lights = [];
  const sizeFor = (q) => (q === 'final' ? 2048 : q === 'high' ? 2048 : 1024);
  const soft = [];
  // aim points from the abbey builder where available
  const AB = ctx.registry.abbey || {};
  const AIM = { 'spire-se': AB.spireTop, 'spire-nw': AB.spireTop, 'north-merveille': AB.merveilleNorthWall, 'north-east-merveille': AB.merveille,
    'west-terrace': AB.westTerrace, 'south-low': AB.logis, 'south-east': AB.choirCenter, 'east-chatelet': AB.chatelet, 'south-west': AB.naveFacade };
  for (const f of FLOODS) if (AIM[f[0]]) f[2] = AIM[f[0]].slice();
  for (const [name, [lx, lz, lh], aim, ang, cd, k, shadow] of FLOODS) {
    const gy = site.groundAt(lx, lz);
    const pos = new THREE.Vector3(lx, Math.max(gy, 4) + lh, lz);
    if (!shadow) {
      // cheap many-light loop (no shadow): see addLight in core/atmosphere.js
      const dir = new THREE.Vector3(...aim).sub(pos).normalize();
      const c = kelvin(k);
      const h = addLight({ pos: pos.toArray(), dir: dir.toArray(), angle: ang, penumbra: 0.55, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: cd, name });
      continue;
    }
    const s = new THREE.SpotLight(kelvin(k), cd, 0, THREE.MathUtils.degToRad(ang), 0.55, 2);
    s.name = 'flood-' + name;
    s.position.copy(pos);
    s.target.position.set(...aim);
    s.userData.base = cd;
    s.castShadow = true;
    s.shadow.mapSize.set(sizeFor(ctx.quality), sizeFor(ctx.quality));
    s.shadow.camera.near = 5; s.shadow.camera.far = 400;
    s.shadow.bias = -0.0002; s.shadow.normalBias = 0.05; s.shadow.radius = 3;
    group.add(s); group.add(s.target);
    lights.push(s);
  }
  ctx.scene.add(group);
  // the gilded archangel and needle: two narrow spots from the tower parapets (abbey builder positions)
  if (AB.statue && AB.towerBelfry) {
    const st = AB.statue, tb = AB.towerBelfry;
    for (const [ox, oz, cd, oy] of [[14, 10, 2.5e5, 4], [-12, -9, 1.6e5, 4], [26, 18, 0.8e5, 46]]) {
      const pos = [tb[0] + ox, tb[1] + oy, tb[2] + oz];
      const dir = [st[0] - pos[0], st[1] - pos[1], st[2] - pos[2]];
      const c = kelvin(3600);
      const h = addLight({ pos, dir, angle: 7, penumbra: 0.5, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: cd, name: 'statue' });
    }
  }
  // ring of warm grazing floods at the island foot: rock, ramparts and village slopes (sodium-warm, like R03/R13)
  {
    const cR = kelvin(3000);
    for (let i = 0; i < 24; i++) {
      const b = (i / 24) * Math.PI * 2;
      const dx = Math.sin(b), dz = -Math.cos(b);
      // walk outward until the ground is low sand (outside the walls)
      let r = 90; while (r < 260 && site.groundAt(dx * r, dz * r) > 9) r += 4;
      r += 30;
      const pos = [dx * r, Math.max(site.groundAt(dx * r, dz * r), 3) + 1.2, dz * r];
      const aim = [dx * r * 0.45, 30 + 10 * Math.max(0, -dz), dz * r * 0.45];
      const dir = [aim[0] - pos[0], aim[1] - pos[1], aim[2] - pos[2]];
      const h = addLight({ pos, dir, angle: 36, penumbra: 0.9, color: [cR.r, cR.g, cR.b], intensity: 0 });
      soft.push({ h, base: 0.6e5 * (0.6 + 0.8 * ((i * 7) % 5) / 4), name: 'ring' + i });
    }
  }
  // lanterns at the Porte du Roi (warm pools under and before the arch)
  {
    const c = kelvin(2300);
    for (const [pos, cd] of [[[44.5, 13.6, 115.6], 900], [[37.5, 12.4, 117.6], 700], [[51.0, 14.6, 113.4], 600]]) {
      const h = addLight({ pos, color: [c.r, c.g, c.b], intensity: 0, range: 14 });
      soft.push({ h, base: cd * 0.4, name: 'gate-lantern' });
    }
  }
  const state = { gain: 0.3 };
  ctx.registry.floodlights = { lights, soft, state };
  // Sun (direct light) from the sky module: owned here so there is exactly one, with a shadow box fitted to the shot.
  const sun = ctx.sky?.sunLight || null;
  if (sun) {
    const far = ctx.focus.length ? ctx.focus[0] : new THREE.Vector3(0, 40, 600);
    const near = far.distanceTo(new THREE.Vector3(0, 40, 0)) < 220;
    const centre = near ? far.clone() : new THREE.Vector3(0, 40, 0);
    const R = near ? 70 : 280;
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.left = -R; sun.shadow.camera.right = R; sun.shadow.camera.top = R; sun.shadow.camera.bottom = -R;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 12000;
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = near ? 0.03 : 0.25; sun.shadow.radius = 2;
    sun.target.position.copy(centre);
    ctx.scene.add(sun); ctx.scene.add(sun.target);
    state.sunCentre = centre;
  }
  // Physical units: the sky module expresses radiance/irradiance relative to the extraterrestrial sun (= 1, ~127 500 lx)
  // and then multiplies by its exposure. A flood of I candela gives I/d^2 lux, so in display units: I * expo / 127500.
  const LUX_PER_UNIT = 127500;
  const apply = (tod) => {
    const on = THREE.MathUtils.smoothstep(tod.night ?? 0, 0.25, 0.7);
    const expo = ctx.registry.sun?.exposure ?? 1;
    const k = (expo / LUX_PER_UNIT) * state.gain * on;
    state.k = k;
    for (const s of lights) { s.intensity = s.userData.base * k; s.visible = on > 0.001; }
    for (const f of soft) f.h.setIntensity(f.base * k);
    if (sun) {
      sun.position.copy(ctx.sunDir).multiplyScalar(3000).add(state.sunCentre);
      sun.visible = ctx.sunDir.y > -0.02;
    }
  };
  ctx.onTod(apply);
  apply(ctx.tod);
  return { lights, state };
}

export const testDeps = ['terrain', 'rock', 'ramparts', 'village', 'abbey'];
export const testViews = [
  { pos: [-256, 3, 705], target: [0, 62, 0], fov: 28, tod: { sunEl: -7, sunAz: 305, night: 0.9 } },
  { pos: [300, 40, -500], target: [0, 70, 0], fov: 30, tod: { sunEl: -7, sunAz: 305, night: 0.9 } },
];
