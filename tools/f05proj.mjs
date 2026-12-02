// project world points to F05 frame-100 screen coords: node tools/f05proj.mjs x,y,z ...
import fs from 'fs';
import * as THREE from 'three';
const shots = JSON.parse(fs.readFileSync('src/world/shots.json', 'utf8')); const s = shots.find((q) => q.id === 'F05');
const K = s.film.keys; const u = 100 / 195; let x = u; x = x * x * (3 - 2 * x) * 0.35 + x * 0.65;
const tt = K[0].t + (K[K.length - 1].t - K[0].t) * x; let i = 0; while (i < K.length - 2 && tt > K[i + 1].t) i++;
const a = K[Math.max(i - 1, 0)], b = K[i], c = K[i + 1], d = K[Math.min(i + 2, K.length - 1)]; const t = (tt - b.t) / (c.t - b.t);
const cr = (p0, p1, p2, p3) => p1.map((v, j) => 0.5 * (2 * v + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * v + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * v - 3 * p2[j] + p3[j]) * t * t * t));
const pos = cr(a.pos, b.pos, c.pos, d.pos), tg = cr(a.target, b.target, c.target, d.target);
const cam = new THREE.PerspectiveCamera(b.fov, 16 / 9, 0.05, 1000); cam.position.set(...pos); cam.lookAt(...tg); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
console.log('cam', pos.map((v) => v.toFixed(2)).join(','), 'target', tg.map((v) => v.toFixed(2)).join(','));
for (const arg of process.argv.slice(2)) { const p = new THREE.Vector3(...arg.split(',').map(Number)).project(cam); console.log(arg, '->', ((p.x + 1) / 2).toFixed(3), ((1 - p.y) / 2).toFixed(3), p.z < 1 ? '' : 'BEHIND'); }
