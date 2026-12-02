// Small pebbles and shell fragments on a beach near the camera (F02 dressing): flattened low-poly stones,
// varied tone (grey granite, dark schist, pale shell), half sunk in the sand.
import * as THREE from 'three';

export function buildPebbles(ctx, hf, levels, { radius = 140, count = 9000 } = {}) {
  if (ctx.params?.shot !== 'F02') return null;
  const rng = ctx.rng('pebbles');
  const geo = new THREE.IcosahedronGeometry(0.5, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const im = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  let n = 0;
  for (let t = 0; t < count * 6 && n < count; t++) {
    const f = ctx.focus[rng.int(0, ctx.focus.length - 1)];
    const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * radius;
    const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
    const h = hf.at(x, z);
    if (h < levels.sea - 0.04 || h > levels.sea + 1.2) continue;
    const shell = rng.chance(0.35);
    const s = shell ? rng.range(0.015, 0.04) : rng.range(0.012, 0.07) * (rng.chance(0.1) ? 2 : 1);
    e.set(rng.range(-0.3, 0.3), rng.range(0, 6.28), rng.range(-0.3, 0.3)); q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, h + s * 0.15, z), q, new THREE.Vector3(s * rng.range(1, 1.6), s * (shell ? 0.25 : rng.range(0.45, 0.8)), s * rng.range(0.9, 1.4)));
    im.setMatrixAt(n, m);
    if (shell) col.setRGB(rng.range(0.7, 0.85), rng.range(0.66, 0.78), rng.range(0.6, 0.7), THREE.SRGBColorSpace);
    else { const g = rng.range(0.18, 0.5); col.setRGB(g * 1.02, g, g * 0.95, THREE.SRGBColorSpace); }
    im.setColorAt(n, col); n++;
  }
  im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  const g = new THREE.Group(); g.name = 'pebbles'; g.add(im);
  return { group: g, count: n };
}
