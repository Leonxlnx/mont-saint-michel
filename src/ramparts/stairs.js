// Stone stair flight hugging a wall: solid granite steps with worn nosings, masonry cheek below, iron handrail.
import { K } from './stone.js';

export function buildStair(gb, ctx, pts, o) {
  const a = pts[0], b = pts[1];
  const ya = ctx.site.groundAt(a[0], a[1]), yb = ctx.site.groundAt(b[0], b[1]);
  const lowP = ya < yb ? a : b, highP = ya < yb ? b : a; const y0 = Math.min(ya, yb), y1 = Math.max(ya, yb);
  const dx = highP[0] - lowP[0], dz = highP[1] - lowP[1]; const L = Math.hypot(dx, dz); const ax = dx / L, az = dz / L;
  const n = Math.max(2, Math.ceil((y1 - y0) / 0.175)); const rise = (y1 - y0) / n, run = L / n;
  const nx = -az, nz = ax; const hw = o.width / 2;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * run; const top = y0 + rise * (i + 1);
    const c = [lowP[0] + ax * t, 0, lowP[1] + az * t];
    const bot = y0 - 0.4;
    gb.box([c[0], (top + bot) / 2, c[2]], ax, az, run / 2 + 0.03, (top - bot) / 2, hw, [K.MONO, o.seed + i * 3.3, top + 2, y0], 'b',
      (ii, kk) => top - (ii > 0 ? 0.025 * (1 - Math.abs(kk) * 0.5) : 0)); // nosing worn down in the middle
  }
  // landing at the top
  if (pts.length > 2) {
    const c2 = pts[2]; const mx = (highP[0] + c2[0]) / 2, mz = (highP[1] + c2[1]) / 2; const l2 = Math.hypot(c2[0] - highP[0], c2[1] - highP[1]);
    if (l2 > 0.3) gb.box([mx, (y1 + y0 - 0.4) / 2, mz], (c2[0] - highP[0]) / l2, (c2[1] - highP[1]) / l2, l2 / 2 + 0.3, (y1 - y0 + 0.4) / 2, hw, [K.FLAG, o.seed + 99, y1 + 2, y0], 'b');
  }
  // iron handrail on the open side: posts + sloped rail
  const side = o.rail === 'left' ? 1 : -1; const I = [K.IRON, 3, 0, 0];
  const px = nx * side * (hw - 0.06), pz = nz * side * (hw - 0.06);
  for (let i = 0; i <= n; i += 3) {
    const t = Math.min(L, i * run + 0.15); const yt = y0 + rise * Math.min(n, i + 1);
    gb.box([lowP[0] + ax * t + px, yt + 0.5, lowP[1] + az * t + pz], ax, az, 0.018, 0.5, 0.018, I, 'b');
  }
  const ra = [lowP[0] + px, y0 + rise + 0.95, lowP[1] + pz], rb = [highP[0] + px, y1 + 0.95, highP[1] + pz];
  gb.box([(ra[0] + rb[0]) / 2, (ra[1] + rb[1]) / 2, (ra[2] + rb[2]) / 2], ax, az, L / 2, 0.02, 0.02, I, '', (ii) => (ii < 0 ? ra[1] : rb[1]) + 0.02, (ii) => (ii < 0 ? ra[1] : rb[1]) - 0.02);
}
