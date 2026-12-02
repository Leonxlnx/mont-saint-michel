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
  ['south-low', [5, 150, 4.0], [10, 88, 18], 20, 1.6e+06, 3100, true],
  ['south-east', [95, 150, 4.0], [24, 92, 6], 20, 5.5e+06, 3100, false],
  ['east-chatelet', [92, -18, 1.5], [40, 82, -12], 30, 1.50e+06, 3100, false],
  ['north-east-merveille', [95, -165, 3.0], [10, 70, -32], 24, 4.20e+06, 3100, false],
  ['north-merveille', [-12, -180, 3.0], [-8, 68, -30], 22, 4.60e+06, 3100, true],
  ['north-west', [-140, -140, 3.0], [-38, 70, -20], 22, 3.50e+06, 3100, false],
  ['west-terrace', [-190, 10, 3.0], [-45, 80, 4], 22, 4.20e+06, 3100, true],
  ['south-west', [-135, 150, 3.0], [-20, 84, 18], 24, 3.40e+06, 3100, false],
  ['spire-se', [30, 96, 26], [2, 150, 4], 6, 1.6e6, 3400, true],
  ['spire-nw', [-34, 92, -26], [2, 152, 4], 6, 0.5e6, 3400, false],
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
  const AIM = { 'spire-se': AB.spireTop && [AB.spireTop[0], AB.spireTop[1] - 34, AB.spireTop[2]], 'spire-nw': AB.spireTop && [AB.spireTop[0], AB.spireTop[1] - 30, AB.spireTop[2]], 'north-merveille': AB.merveilleNorthWall, 'north-east-merveille': AB.merveille,
    'west-terrace': AB.westTerrace, 'south-low': AB.logis, 'south-east': AB.choirCenter, 'east-chatelet': AB.chatelet, 'south-west': AB.naveFacade };
  for (const f of FLOODS) if (AIM[f[0]]) f[2] = AIM[f[0]].slice();
  // wide shots from the south half (F01/F02/F03/F07/F10): the south-facing floods cast the shadows (buttresses, window
  // reveals, terraces read in relief) instead of the north ones, which those cameras never see. Max 5 shadowed spots.
  const FC = ctx.focus.length ? ctx.focus[0] : null;
  const southWide = !!FC && FC.z > 150 && Math.hypot(FC.x, FC.z) > 250;
  const SOUTH_SH = new Set(['south-low', 'south-east', 'south-west', 'west-terrace', 'spire-se']);
  const closeD = FC ? Math.hypot(FC.x, FC.z) : 1e9;
  const closeSet = !FC ? null : closeD < 260 && FC.x > 60 && FC.z > -40 && FC.y > 30 ? new Set(['south-low', 'south-east', 'east-chatelet', 'spire-se'])
    : closeD < 420 && FC.z < -200 && FC.y > 60 ? new Set(['north-merveille', 'north-east-merveille', 'north-west', 'spire-nw']) : null;
  for (const [name, [lx, lz, lh], aim, ang, cd, k, shadow0] of FLOODS) {
    // close shots of the abbey (abbey2 builder): the floods on the camera side cast the shadows (buttresses, reveals)
    const shadow = southWide ? SOUTH_SH.has(name) : closeSet ? closeSet.has(name) : shadow0;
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
    const cR = kelvin(3600);
    for (let i = 0; i < 24; i++) {
      const b = (i / 24) * Math.PI * 2;
      const dx = Math.sin(b), dz = -Math.cos(b);
      // walk outward until the ground is low sand (outside the walls)
      let r = 90; while (r < 260 && site.groundAt(dx * r, dz * r) > 9) r += 4;
      r += 85; // farther out: even grazing wash instead of hot pools where the cone first meets the rock
      const pos = [dx * r, Math.max(site.groundAt(dx * r, dz * r), 3) + 1.2, dz * r];
      const jit = ((i * 37) % 11) / 10; // varied aims: patches of light with dark gaps, not a uniform wash
      const aim = [dx * r * (0.1 + 0.25 * jit), 28 + 30 * ((i * 5) % 7) / 6, dz * r * (0.1 + 0.25 * jit)];
      const dir = [aim[0] - pos[0], aim[1] - pos[1], aim[2] - pos[2]];
      const h = addLight({ pos, dir, angle: 14 + 8 * ((i * 3) % 4) / 3, penumbra: 1.0, color: [cR.r, cR.g, cR.b], intensity: 0 });
      soft.push({ h, base: 2.2e5 * (0.6 + 0.8 * ((i * 7) % 5) / 4), name: 'ring' + i });
    }
  }
  // wide shots (camera > 250 m from the mount): a chain of grazing floods along the outer ramparts, set out on the
  // sand and aimed at the wall faces that look toward the camera (the real walls read as a continuous pale lit band)
  const F0 = ctx.focus.length ? ctx.focus[0] : null;
  if (F0 && Math.hypot(F0.x, F0.z) > 250) {
    const c = kelvin(3300);
    const ctr = [35, 15];
    const walls = (site.osm.walls || []).filter((f) => f.t.barrier === 'city_wall' && f.pts && f.pts.length > 1);
    const samples = [];
    for (const f of walls) {
      const P = f.pts, S = f.surface || [];
      let acc = 0;
      for (let i = 0; i + 1 < P.length; i++) {
        const [ax, az] = P[i], [bx, bz] = P[i + 1]; const L = Math.hypot(bx - ax, bz - az);
        for (let s = (acc > 0 ? 38 - acc : 8); s < L; s += 38) {
          const t = s / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          const top = (S[i] ?? 20) * (1 - t) + (S[i + 1] ?? 20) * t;
          samples.push([x, z, top]);
        }
        acc = (acc + L) % 38;
      }
    }
    // per-shot trim (the per-shot tone curves compress the band very differently): F02 is backlit under a warm veil
    const RB = { F01: 0.4, F02: 1.8, F03: 0.6, F07: 0.25 };
    const rbGain = Number(ctx.params?.rbk ?? 1) * (RB[ctx.params?.shot] ?? 0.6);
    let nR = 0;
    for (const [x, z, top] of samples) {
      if (top > 32) continue; // inner terraces high on the rock: not the rampart band
      const ox = x - ctr[0], oz = z - ctr[1], ol = Math.hypot(ox, oz) || 1;
      const nx = ox / ol, nz = oz / ol;
      const tx = F0.x - x, tz = F0.z - z, tl = Math.hypot(tx, tz);
      if ((nx * tx + nz * tz) / tl < 0.25) continue; // wall face turned away from the camera
      const d = 48;
      const lx = x + nx * d, lz = z + nz * d;
      const gy = Math.max(site.groundAt(lx, lz), 3);
      const foot = Math.max(site.groundAt(x - nx * 2, z - nz * 2), gy);
      const pos = [lx, gy + 0.8, lz];
      const aim = [x, top + 4, z];
      const h = addLight({ pos, dir: [aim[0] - pos[0], aim[1] - pos[1], aim[2] - pos[2]], angle: 28, penumbra: 0.8, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: 1.6e6 * rbGain, name: 'rampart-band' });
      nR++;
    }
    console.log('[lights] rampart band floods', nR);
  }
  // wide shots: floods on the exposed granite faces that look toward the camera (rock reads as lit masses with dark
  // crevices instead of a dark flank). Points from the rock fields (rock module), thinned to ~30 m spacing.
  const RF = ctx.registry.rockFields;
  if (F0 && Math.hypot(F0.x, F0.z) > 250 && RF?.rock) {
    const c = kelvin(3400);
    const pts = [];
    const { W, H, x0, z0, px } = RF; const rk = RF.rock;
    for (let j = 0; j < H; j += 6) for (let i = 0; i < W; i += 6) {
      const k = j * W + i; if (rk.mask[k] < 0.5 || rk.slope[k] < 35) continue;
      const x = x0 + i * px, z = z0 + j * px, y = rk.R[k];
      if (y < 12) continue;
      const nx = rk.nx[k], nz = rk.nz[k], nl = Math.hypot(nx, nz) || 1;
      const tx = F0.x - x, tz = F0.z - z, tl = Math.hypot(tx, tz);
      const face = (nx * tx + nz * tz) / (nl * tl); if (face < 0.0) continue;
      pts.push({ x, z, y, nx: nx / nl, nz: nz / nl, s: (0.4 + face) * rk.slope[k] / 90 * (1 + y / 40) });
    }
    pts.sort((p, q) => q.s - p.s);
    const pick = [];
    for (const p of pts) { if (pick.length >= 10) break; if (pick.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 40)) pick.push(p); }
    const RK = { F01: 1.0, F02: 3.5, F03: 2.5, F07: 0.3 };
    const rg = Number(ctx.params?.rkk ?? 1) * (RK[ctx.params?.shot] ?? 1);
    for (const p of pick) {
      const d = 45; const lx = p.x + p.nx * d, lz = p.z + p.nz * d;
      const pos = [lx, Math.max(site.groundAt(lx, lz), 3) + 1.0, lz];
      const h = addLight({ pos, dir: [p.x - lx, p.y + 4 - pos[1], p.z - lz], angle: 26, penumbra: 0.9, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: 1.2e6 * rg, name: 'rock-face' });
    }
    console.log('[lights] rock face floods', pick.length, 'of', pts.length);
  }
  // wide south shots: grazing floods at the feet of the abbey walls that face the camera (real installation: lamps
  // hidden at the wall feet, so the masonry is brightest low down and fades upward, buttresses and reveals in relief)
  if (southWide) {
    const c = kelvin(3000);
    const cands = [];
    const AB_IDS = new Set([322437078, 322437049, 322437000, 322437048, 322436958, 777804811, 949676058, 777857363]);
    for (const k of ['buildings', 'parts']) for (const f of site.osm[k] || []) {
      if (!AB_IDS.has(f.id) || !f.pts || f.pts.length < 3) continue;
      const P = f.pts; let A = 0;
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; }
      const sgn = A > 0 ? 1 : -1; // outward normal side
      const top = f.h?.dsm_p90 ?? 85;
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 7) continue;
        let nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L; nx *= -sgn; nz *= -sgn;
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const tx = FC.x - mx, tz = FC.z - mz, tl = Math.hypot(tx, tz);
        const face = (nx * tx + nz * tz) / tl; if (face < 0.3) continue;
        // keep the outward point outside every abbey footprint (inner courtyard edges have no foot to light from)
        const ox = mx + nx * 3.5, oz = mz + nz * 3.5;
        const foot = site.groundAt(ox, oz);
        if (top - foot < 8) continue;
        cands.push({ L: L * face, pos: [ox, foot + 1.0, oz], aim: [mx - nx * 1.5, foot + (top - foot) * 0.55, mz - nz * 1.5], span: L });
      }
    }
    cands.sort((p, q) => q.L - p.L);
    let nF = 0;
    for (const q of cands.slice(0, 14)) {
      const dir = [q.aim[0] - q.pos[0], q.aim[1] - q.pos[1], q.aim[2] - q.pos[2]];
      const h = addLight({ pos: q.pos, dir, angle: Math.min(60, 25 + q.span), penumbra: 0.7, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: 3.0e5 * Number(ctx.params?.afk ?? 1), name: 'abbey-graze' });
      nF++;
    }
    console.log('[lights] abbey grazing floods', nF, 'of', cands.length);
  }
  // lanterns at the Porte du Roi (warm pools under and before the arch)
  {
    const c = kelvin(2300);
    for (const [pos, cd] of [[[44.5, 13.6, 115.6], 900], [[51.0, 14.6, 113.4], 600]]) {
      const h = addLight({ pos, color: [c.r, c.g, c.b], intensity: 0, range: 14 });
      soft.push({ h, base: cd * 0.4, name: 'gate-lantern' });
    }
  }
  // esplanade road lamps: warm spill on the salt marsh in front of the F07 camera
  {
    const c = kelvin(3000);
    for (const [pos, cd] of [[[-22, 10.5, 300], 9000], [[16, 10.5, 292], 9000], [[-4, 10.5, 270], 7000]]) {
      const h = addLight({ pos, color: [c.r, c.g, c.b], intensity: 0, range: 60 });
      soft.push({ h, base: cd * 0.35, name: 'esplanade-lamp' });
    }
  }
  // grazing floods at the feet of the east/south-east abbey walls (F06 view): strong relief between buttresses
  if (AB.chatelet || AB.choirCenter || AB.logis) {
    const c = kelvin(3000);
    const feet = [[60, 8, AB.choirCenter], [55, -12, AB.chatelet], [46, 26, AB.logis], [64, -28, AB.choirCenter]];
    for (const [fx, fz, aim] of feet) {
      if (!aim) continue;
      const gy = site.groundAt(fx, fz);
      const pos = [fx, gy + 1.0, fz];
      const dir = [aim[0] - fx, aim[1] + 12 - pos[1], aim[2] - fz];
      const h = addLight({ pos, dir, angle: 22, penumbra: 0.6, color: [c.r, c.g, c.b], intensity: 0 });
      soft.push({ h, base: 3.5e5, name: 'abbey-foot' });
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
    const k = (expo / LUX_PER_UNIT) * state.gain * on * (tod.floodBoost ?? 1);
    state.k = k;
    for (const s of lights) { s.intensity = s.userData.base * k; s.visible = on > 0.001; }
    for (const f of soft) f.h.setIntensity(f.base * k * (f.name.startsWith('ring') ? (tod.ringBoost ?? 1) : 1));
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
