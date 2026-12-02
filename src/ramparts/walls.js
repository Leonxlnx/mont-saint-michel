// City walls (barrier=city_wall): LiDAR-fitted profile (foot, outer face, wall walk, parapet), crenellations with
// arrow slits, machicolations on stepped corbels, drains, loopholes and stairs on the walk.
// Other walls (barrier=wall / retaining_wall) and handrails.
import { GB, resample, pointInPoly } from './geo.js';
import { K } from './stone.js';
import { blockFace, blockBox } from './blocks.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function smooth(arr, r, iters = 1) {
  let a = arr.slice();
  for (let it = 0; it < iters; it++) {
    const b = a.slice();
    for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const j = i + k; if (j >= 0 && j < a.length) { s += a[j]; n++; } } b[i] = s / n; }
    a = b;
  }
  return a;
}
function percentileFilter(arr, r, q) {
  const out = arr.slice();
  for (let i = 0; i < arr.length; i++) {
    const w = []; for (let k = -r; k <= r; k++) { const j = i + k; if (j >= 0 && j < arr.length) w.push(arr[j]); }
    w.sort((a, b) => a - b); out[i] = w[Math.min(w.length - 1, Math.floor(q * (w.length - 1) + 0.5))];
  }
  return out;
}

// quad with explicit normal; flips the winding to agree with N
function quadN(gb, a, b, c, d, N, s, ua, ub, uc, ud) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const ns = Array.isArray(N[0]) ? N : [N, N, N, N];
  const dot = cr[0] * ns[0][0] + cr[1] * ns[0][1] + cr[2] * ns[0][2];
  const S = s.length === 4 && Array.isArray(s[0]) ? s : [s, s, s, s];
  if (dot >= 0) { gb.tri(a, b, c, [S[0], S[1], S[2]], ns[0], ns[1], ns[2], ua, ub, uc); gb.tri(a, c, d, [S[0], S[2], S[3]], ns[0], ns[2], ns[3], ua, uc, ud); }
  else { gb.tri(a, c, b, [S[0], S[2], S[1]], ns[0], ns[2], ns[1], ua, uc, ub); gb.tri(a, d, c, [S[0], S[3], S[2]], ns[0], ns[3], ns[2], ua, ud, uc); }
}
export { quadN };

// ------------------------------------------------------------------ analysis of a city wall line
export function analyseCityWall(site, pts, opts = {}) {
  const st = resample(pts, opts.step || 1.0);
  const n = st.length;
  if (n < 2) return null;
  const T = [], Nn = [], S = [0];
  for (let i = 0; i < n; i++) {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    T.push([tx, tz]); Nn.push([-tz, tx]);
    if (i > 0) S.push(S[i - 1] + Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]));
  }
  const dsm = (x, z) => site.surfaceAt(x, z), dtm = (x, z) => site.groundAt(x, z);
  // outward side: the lower one (vote over the whole line), unless forced
  let vote = 0;
  for (let i = 0; i < n; i++) { const p = st[i], q = Nn[i]; vote += Math.min(dsm(p[0] + q[0] * 5, p[1] + q[1] * 5), dtm(p[0] + q[0] * 5, p[1] + q[1] * 5)) - Math.min(dsm(p[0] - q[0] * 5, p[1] - q[1] * 5), dtm(p[0] - q[0] * 5, p[1] - q[1] * 5)); }
  let flip = vote > 0;
  if (opts.outward) { // a reference point that lies outside
    let v2 = 0; for (let i = 0; i < n; i++) { const p = st[i], q = Nn[i]; v2 += (opts.outward[0] - p[0]) * q[0] + (opts.outward[1] - p[1]) * q[1]; }
    flip = v2 < 0;
  }
  if (flip) for (const q of Nn) { q[0] = -q[0]; q[1] = -q[1]; }
  const top0 = [], outer = [], fo = [];
  for (let i = 0; i < n; i++) {
    const p = st[i], q = Nn[i];
    let mx = -1e9; for (let o = -1.5; o <= 2.51; o += 0.5) mx = Math.max(mx, dsm(p[0] + q[0] * o, p[1] + q[1] * o));
    let mn = 1e9; for (const o of [3.5, 5, 7, 9]) mn = Math.min(mn, dsm(p[0] + q[0] * o, p[1] + q[1] * o), dtm(p[0] + q[0] * o, p[1] + q[1] * o));
    top0.push(mx); outer.push(mn);
    const thr = mn + (mx - mn) * 0.5; let f = 4.0;
    for (let o = -1.0; o <= 5.0; o += 0.25) { if (dsm(p[0] + q[0] * o, p[1] + q[1] * o) < thr) { f = o - 0.2; break; } }
    // bare-ground drop (robust under trees): steepest outward descent of the DTM
    let best = 0, fd = null;
    for (let o = -1.5; o <= 4.0; o += 0.25) {
      const d = dtm(p[0] + q[0] * (o - 0.75), p[1] + q[1] * (o - 0.75)) - dtm(p[0] + q[0] * (o + 0.75), p[1] + q[1] * (o + 0.75));
      if (d > best) { best = d; fd = o; }
    }
    if (fd != null && best > 1.2 && !(f >= fd - 0.5 && f <= fd + 1.5)) f = fd + 0.3;
    fo.push(f);
  }
  const foS = smooth(fo.map((v) => clamp(v, opts.foMin ?? 0.2, opts.foMax ?? 3.2)), 3, 2);
  const topRaw = [], foot = [], inner = [];
  for (let i = 0; i < n; i++) {
    const p = st[i], q = Nn[i], f = foS[i];
    topRaw.push(Math.max(dsm(p[0] + q[0] * (f - 0.5), p[1] + q[1] * (f - 0.5)), dsm(p[0] + q[0] * (f - 0.9), p[1] + q[1] * (f - 0.9))));
    let mn = 1e9; for (const o of [0.6, 1.5, 2.5, 3.5]) mn = Math.min(mn, dtm(p[0] + q[0] * (f + o), p[1] + q[1] * (f + o)), dsm(p[0] + q[0] * (f + o), p[1] + q[1] * (f + o)));
    foot.push(mn);
    let mi = 1e9; for (const o of [3.6, 4.5, 5.5]) mi = Math.min(mi, dtm(p[0] + q[0] * (f - o), p[1] + q[1] * (f - o)));
    inner.push(mi);
  }
  let top = percentileFilter(topRaw, opts.topWin ?? 5, opts.topQ ?? 0.35);
  // walk classified as ground by the LiDAR (open walks): never below the bare ground just inside the parapet
  for (let i = 0; i < n; i++) {
    const p = st[i], q = Nn[i], f = foS[i];
    const gi = dtm(p[0] + q[0] * (f - 1.5), p[1] + q[1] * (f - 1.5));
    top[i] = Math.max(top[i], gi + 0.05 + 1.85);
    if (top[i] - 1.85 - gi < 1.5) top[i] = gi + 0.05 + 1.85;   // open walk classified as ground: follow it
    top[i] = Math.min(top[i], gi + 1.85 + 4.5);
  }
  top = smooth(top, 2, 2);
  const footS = smooth(percentileFilter(foot, 2, 0.3), 1, 1);
  const res = { st, T, N: Nn, S, fo: foS, top, foot: footS, inner: smooth(inner, 2, 1), len: S[n - 1] };
  return res;
}

// ------------------------------------------------------------------ city wall builder
// W: analysed wall (+ per-station clipping mask `keep`), opts: { mach, seed, crenel, rng, detail(x,y,z) }
export function buildCityWall(gb, W, o) {
  const n = W.st.length; const rng = o.rng; const seed = o.seed;
  const PT = 0.55;                       // parapet thickness
  const MERLON_H = 1.85;                 // walk -> merlon top
  const SILL = 0.95;                     // walk -> crenel sill
  const PROJ = o.mach ? 0.5 : 0;         // machicolation projection
  const st = W.st;
  // per station derived heights
  const yTop = [], yWalk = [], yFoot = [], yIn = [], fo = [], fi = [];
  for (let i = 0; i < n; i++) {
    let t = W.top[i]; const f = W.foot[i];
    t = clamp(t, f + (o.minH ?? 3.0), f + (o.maxH ?? 20));
    yTop.push(t); yWalk.push(t - MERLON_H); yFoot.push(f - 0.9);
    fo.push(W.fo[i]); fi.push(W.fo[i] - (o.thick ?? 2.9) - PROJ * 0);
    yIn.push(W.inner[i]);
  }
  const walkS = smooth(yWalk, 1, 2);
  for (let i = 0; i < n; i++) yWalk[i] = walkS[i];
  const P3 = (i, off, y) => [st[i][0] + W.N[i][0] * off, y, st[i][1] + W.N[i][1] * off];
  const N3 = (i, no, ny) => { const l = Math.hypot(no, ny) || 1; return [W.N[i][0] * no / l, ny / l, W.N[i][1] * no / l]; };
  const keep = W.keep || new Array(n).fill(true);
  const S = (i, kind) => [kind, seed, yTop[i], yFoot[i] + 0.9];

  // profile per station: list of [offset, y, kindOfEdgeStartingHere]
  const KB = o.kindBody ?? K.RAMPART;
  const open = W.open || new Array(n).fill(false);
  const prof = (i) => {
    const f = fo[i], yw = yWalk[i], ys = yWalk[i] + SILL, ft = yFoot[i];
    const batter = Math.min(0.9, 0.045 * Math.max(0, yw - ft));
    const P = [];
    if (o.mach) {
      const yPu = yw - 0.3;
      if (open[i]) P.push([f + batter, ft, KB], [f, yw - 0.6, KB], [f, yw, KB], [f, yw, KB], [f, yw, K.MONO], [f, yw, KB], [f, yw, K.FLAG]);
      else P.push([f + batter, ft, KB], [f, yPu - 1.1, KB], [f, yPu, KB], [f + PROJ, yPu, KB],
        [f + PROJ, ys, K.MONO], [f + PROJ - PT, ys + 0.06, KB], [f + PROJ - PT, yw, K.FLAG]);
    } else {
      if (open[i]) P.push([f + batter, ft, KB], [f, yw, K.MONO], [f, yw, KB], [f, yw, K.FLAG]);
      else P.push([f + batter, ft, KB], [f, ys, K.MONO], [f - PT, ys + 0.06, KB], [f - PT, yw, K.FLAG]);
    }
    const inner = Math.min(yIn[i] - 0.4, yw - 0.05);
    P.push([fi[i], yw, KB], [fi[i], inner, KB]);
    return P;
  };
  // extrude
  const profs = st.map((_, i) => prof(i));
  const nearRuns = {};
  for (let i = 0; i < n - 1; i++) {
    if (!keep[i] || !keep[i + 1]) continue;
    const A = profs[i], B = profs[i + 1];
    const steep = Math.abs(yWalk[i + 1] - yWalk[i]) / Math.max(0.2, W.S[i + 1] - W.S[i]) > 0.18;
    for (let k = 0; k < A.length - 1; k++) {
      const kind = A[k][2];
      const isWalk = kind === K.FLAG;
      if (isWalk && steep) continue; // stairs drawn separately
      const a0 = P3(i, A[k][0], A[k][1]), a1 = P3(i, A[k + 1][0], A[k + 1][1]);
      const b0 = P3(i + 1, B[k][0], B[k][1]), b1 = P3(i + 1, B[k + 1][0], B[k + 1][1]);
      const dA = [A[k + 1][0] - A[k][0], A[k + 1][1] - A[k][1]], dB = [B[k + 1][0] - B[k][0], B[k + 1][1] - B[k][1]];
      const nA = N3(i, dA[1], -dA[0]), nB = N3(i + 1, dB[1], -dB[0]);
      const horiz = Math.abs(dA[1]) < Math.abs(dA[0]) * 0.8;
      const uvf = (s, p, off) => (horiz ? [s, off] : [s, p[1]]);
      let qk = kind;
      if (o.near && !horiz && (kind === KB || kind === K.RAMPART || kind === K.ASHLAR || kind === 19) && Math.abs(dA[1]) > 0.15) {
        const mid = [(a0[0] + b1[0]) / 2, (a0[1] + b1[1]) / 2, (a0[2] + b1[2]) / 2];
        if (o.near(mid, 2)) { qk = K.MORTAR; (nearRuns[k] ||= []).push(i); }
      }
      quadN(gb, a0, b0, b1, a1, [nA, nB, nB, nA], [S(i, qk), S(i + 1, qk), S(i + 1, qk), S(i, qk)],
        uvf(W.S[i], a0, A[k][0]), uvf(W.S[i + 1], b0, B[k][0]), uvf(W.S[i + 1], b1, B[k + 1][0]), uvf(W.S[i], a1, A[k + 1][0]));
    }
    // stairs on the wall walk
    if (steep) {
      const ya = yWalk[i], yb = yWalk[i + 1]; const steps = Math.max(1, Math.ceil(Math.abs(yb - ya) / 0.19));
      const kIdx = A.findIndex((p) => p[2] === K.FLAG);
      const oOut = A[kIdx][0], oIn = A[kIdx + 1][0];
      const ax = W.T[i][0], az = W.T[i][1];
      const nx = W.N[i][0], nz = W.N[i][1];
      const mid = (oOut + oIn) / 2, half = Math.abs(oOut - oIn) / 2;
      const len = (W.S[i + 1] - W.S[i]) / steps;
      const yBot = Math.min(ya, yb) - 0.35;
      for (let s = 0; s < steps; s++) {
        const tm = (s + 0.5) / steps;
        const top = lerp(ya, yb, tm);
        const cx = lerp(st[i][0], st[i + 1][0], tm), cz = lerp(st[i][1], st[i + 1][1], tm);
        gb.box([cx + nx * mid, (top + yBot) / 2, cz + nz * mid], ax, az, len / 2 + 0.005, (top - yBot) / 2, half, [K.FLAG, seed + s * 0.7, yTop[i], yFoot[i] + 0.9], 'b');
      }
    }
  }
  // geometric stones on the faces near the camera
  for (const k of Object.keys(nearRuns).map(Number)) {
    const idx = nearRuns[k]; let r0 = 0;
    for (let r = 1; r <= idx.length; r++) {
      if (r < idx.length && idx[r] === idx[r - 1] + 1) continue;
      const i0 = idx[r0], i1 = idx[r - 1] + 1; r0 = r;
      const at = (s) => { let i = i0; while (i < i1 - 1 && W.S[i + 1] < s) i++; const t = clamp((s - W.S[i]) / Math.max(1e-6, W.S[i + 1] - W.S[i]), 0, 1); return [i, t]; };
      const edge = (s) => { const [i, t] = at(s); const A = profs[i], B = profs[i + 1];
        return { i, t, oA: lerp(A[k][0], B[k][0], t), yA: lerp(A[k][1], B[k][1], t), oB: lerp(A[k + 1][0], B[k + 1][0], t), yB: lerp(A[k + 1][1], B[k + 1][1], t),
          x: lerp(st[i][0], st[i + 1][0], t), z: lerp(st[i][1], st[i + 1][1], t), nx: lerp(W.N[i][0], W.N[i + 1][0], t), nz: lerp(W.N[i][1], W.N[i + 1][1], t) }; };
      const map = (s, y) => { const e = edge(s); const tt = clamp((y - e.yA) / ((e.yB - e.yA) || 1), 0, 1); const off = lerp(e.oA, e.oB, tt);
        let no = e.yB - e.yA, ny = -(e.oB - e.oA); const l = Math.hypot(no, ny) || 1; no /= l; ny /= l;
        const nl = Math.hypot(e.nx, e.nz) || 1;
        return { p: [e.x + e.nx / nl * off, y, e.z + e.nz / nl * off], n: [e.nx / nl * no, ny, e.nz / nl * no] }; };
      const yLo = (s) => { const e = edge(s); return Math.min(e.yA, e.yB); }, yHi = (s) => { const e = edge(s); return Math.max(e.yA, e.yB); };
      blockFace(gb, map, W.S[i0], W.S[i1], yLo, yHi, rng, (p) => o.near(p, 2), { yTop: yTop[i0], yBase: yFoot[i0] + 0.9, hMin: KB === K.ASHLAR ? 0.28 : 0.2, hMax: KB === K.ASHLAR ? 0.55 : 0.48, ...(o.blockOpts || {}) });
    }
  }
  // end caps
  for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
    if (!keep[i] || o.noCaps) continue;
    const Pp = profs[i];
    const dir = [st[i][0] - st[j][0], st[i][1] - st[j][1]]; const l = Math.hypot(dir[0], dir[1]) || 1;
    const Nc = [dir[0] / l, 0, dir[1] / l];
    const pts = Pp.map((p) => P3(i, p[0], p[1]));
    const c0 = P3(i, (Pp[0][0] + Pp[Pp.length - 1][0]) / 2, Math.min(Pp[0][1], Pp[Pp.length - 1][1]));
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c0[0] - a[0], c0[1] - a[1], c0[2] - a[2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const s = [KB, seed, yTop[i], yFoot[i] + 0.9];
      if (cr[0] * Nc[0] + cr[2] * Nc[2] >= 0) gb.tri(a, b, c0, s, Nc, Nc, Nc); else gb.tri(a, c0, b, s, Nc, Nc, Nc);
    }
  }

  // ---------------------------------------------------------------- crenellations
  const sample = (s) => { // interpolate station data at arc length s
    let i = 0; while (i < n - 2 && W.S[i + 1] < s) i++;
    const t = clamp((s - W.S[i]) / Math.max(1e-6, W.S[i + 1] - W.S[i]), 0, 1);
    return { i, t, x: lerp(st[i][0], st[i + 1][0], t), z: lerp(st[i][1], st[i + 1][1], t), nx: lerp(W.N[i][0], W.N[i + 1][0], t), nz: lerp(W.N[i][1], W.N[i + 1][1], t),
      ax: lerp(W.T[i][0], W.T[i + 1][0], t), az: lerp(W.T[i][1], W.T[i + 1][1], t), fo: lerp(fo[i], fo[i + 1], t), yw: lerp(yWalk[i], yWalk[i + 1], t), yt: lerp(yTop[i], yTop[i + 1], t),
      yf: lerp(yFoot[i], yFoot[i + 1], t), keep: keep[i] && keep[i + 1] && !open[i] && !open[i + 1] };
  };
  const mW = o.merlonW ?? (o.mach ? 1.7 : 1.45), cW = o.crenelW ?? (o.mach ? 0.62 : 0.72);
  const period = mW + cW;
  const L = W.len;
  const count = Math.floor((L - cW) / period);
  const startS = (L - count * period + cW) / 2;
  for (let m = 0; m < (o.noMerlons ? 0 : count); m++) {
    const s0 = startS + m * period, s1 = s0 + mW, sc = (s0 + s1) / 2;
    const A = sample(sc); if (!A.keep || !sample(s0).keep || !sample(s1).keep) continue;
    let ax = A.ax, az = A.az; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    let nx = A.nx, nz = A.nz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const outer = A.fo + PROJ, mid = outer - PT / 2;
    const yS = A.yw + SILL + 0.06, yT = A.yt + (rng.next() - 0.5) * 0.06;
    const c = [A.x + nx * mid, (yS + yT) / 2, A.z + nz * mid];
    const det = o.detail(c[0], c[1], c[2]);
    const sd = [KB, seed + m * 0.37, yT, A.yf + 0.9];
    // box uses across axis (-az, ax): make sure it matches the outward normal
    const sgn = (-az * nx + ax * nz) >= 0 ? 1 : -1;
    const bx = ax * sgn, bz = az * sgn; // along axis with across = outward
    const slit = det > 0.2 && (m % 2 === 1) && mW > 1.2;
    if (slit) {
      const g = 0.045, hw = mW / 2;
      const ys0 = yS + 0.25, ys1 = yT - 0.3;
      // left / right halves
      gb.box([c[0] - bx * (hw + g) / 2, c[1], c[2] - bz * (hw + g) / 2], bx, bz, (hw - g) / 2, (yT - yS) / 2, PT / 2, sd, 'b');
      gb.box([c[0] + bx * (hw + g) / 2, c[1], c[2] + bz * (hw + g) / 2], bx, bz, (hw - g) / 2, (yT - yS) / 2, PT / 2, sd, 'b');
      // above / below the slit
      gb.box([c[0], (ys1 + yT) / 2, c[2]], bx, bz, g + 0.002, (yT - ys1) / 2, PT / 2, sd, 'b');
      gb.box([c[0], (yS + ys0) / 2, c[2]], bx, bz, g + 0.002, (ys0 - yS) / 2, PT / 2, sd, 'b');
      // dark slit interior (splayed opening seen as darkness)
      gb.box([c[0], (ys0 + ys1) / 2, c[2]], bx, bz, g, (ys1 - ys0) / 2, PT / 2 - 0.06, [K.VOID, 0, 0, 0], 'bt');
    } else if (o.near && o.near(c)) {
      gb.box(c, bx, bz, mW / 2, (yT - yS) / 2, PT / 2, [K.MORTAR, sd[1], sd[2], sd[3]], 'b');
      blockBox(gb, c, bx, bz, mW / 2, (yT - yS) / 2, PT / 2, rng, () => true, { yTop: yT, yBase: A.yf + 0.9, proud: 0.015, hMin: 0.25, hMax: 0.5, wMin: 0.3, wMax: 0.7 });
    } else {
      gb.box(c, bx, bz, mW / 2, (yT - yS) / 2, PT / 2, sd, 'b');
    }
    // coping on the merlon (slightly proud, weathered)
    if (det > 0.12) {
      const ct = yT + 0.1;
      gb.box([c[0], (yT - 0.02 + ct) / 2, c[2]], bx, bz, mW / 2 + 0.03, (ct - yT + 0.02) / 2, PT / 2 + 0.035, [K.MONO, seed + m * 1.7, ct, A.yf + 0.9], 'b',
        (i, k) => ct - 0.04 * (k < 0 ? 1 : 0));
    }
  }
  // crenel sills: draw small coping slabs between merlons (proud sills) when near
  // ---------------------------------------------------------------- machicolation corbels
  if (o.mach) {
    const sp = o.corbelSpacing ?? 1.15;
    const nc = Math.floor(L / sp);
    for (let m = 0; m <= nc; m++) {
      const s = (L - nc * sp) / 2 + m * sp; const A = sample(s); if (!A.keep) continue;
      let ax = A.ax, az = A.az; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
      let nx = A.nx, nz = A.nz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const sgn = (-az * nx + ax * nz) >= 0 ? 1 : -1; const bx = ax * sgn, bz = az * sgn;
      const yPu = A.yw - 0.3;
      const det = o.detail(A.x, yPu, A.z);
      const tiers = det > 0.08 ? 3 : 1;
      for (let k = 0; k < tiers; k++) {
        const h = 1.1 / tiers; const y0 = yPu - 1.1 + h * k, y1 = y0 + h;
        const proj = tiers === 1 ? PROJ : PROJ * (k + 1) / 3 + 0.02;
        const c = [A.x + nx * (A.fo + proj / 2 - 0.05), (y0 + y1) / 2, A.z + nz * (A.fo + proj / 2 - 0.05)];
        gb.box(c, bx, bz, 0.17, h / 2 - 0.004, proj / 2 + 0.05, [K.MONO, seed + m * 0.13 + k, yPu, A.yf + 0.9], 'k');
      }
      // dark machicolation slot between corbels, under the parapet
      if (det > 0.05 && m < nc) {
        const B = sample(s + sp / 2);
        const c = [B.x + nx * (B.fo + 0.09), B.yw - 0.3 - 0.01, B.z + nz * (B.fo + 0.09)];
        gb.box(c, bx, bz, sp / 2 - 0.19, 0.012, 0.085, [K.VOID, 0, 0, 0], 'tk');
      }
    }
  }
  // ---------------------------------------------------------------- drains, loopholes
  const ndr = Math.floor(L / 13);
  for (let m = 0; m < ndr; m++) {
    const s = (m + 0.5 + (rng.next() - 0.5) * 0.4) * (L / ndr); const A = sample(s); if (!A.keep) continue;
    let nx = A.nx, nz = A.nz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    let ax = A.ax, az = A.az; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const det = o.detail(A.x, A.yw, A.z); if (det < 0.06) continue;
    // stone spout through the parapet at walk level
    const y = o.mach ? A.yw - 0.3 - 1.25 : A.yw + 0.05;
    const off = A.fo + 0.15;
    gb.box([A.x + nx * off, y, A.z + nz * off], nx, nz, 0.32, 0.09, 0.11, [K.MONO, seed + m, A.yt, A.yf + 0.9]);
    gb.box([A.x + nx * (off + 0.2), y + 0.06, A.z + nz * (off + 0.2)], nx, nz, 0.12, 0.035, 0.05, [K.VOID, 0, 0, 0], 'b');
  }
  const nlh = o.loopholes === false ? 0 : Math.floor(L / 17);
  for (let m = 0; m < nlh; m++) {
    const s = (m + 0.5 + (rng.next() - 0.5) * 0.6) * (L / nlh); const A = sample(s); if (!A.keep) continue;
    if (A.yw - A.yf < 5) continue;
    let nx = A.nx, nz = A.nz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    let ax = A.ax, az = A.az; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const sgn = (-az * nx + ax * nz) >= 0 ? 1 : -1; const bx = ax * sgn, bz = az * sgn;
    const y = lerp(A.yf + 2.5, A.yw - 2.0, rng.next());
    const tall = rng.chance(0.5);
    const w = tall ? 0.16 : 0.32, h = tall ? 0.7 : 0.38;
    const batterOff = 0.045 * Math.max(0, A.yw - y) * 0.98;
    const off = A.fo + batterOff + 0.012;
    const c = [A.x + nx * off, y, A.z + nz * off];
    gb.box(c, bx, bz, w / 2, h / 2, 0.012, [K.VOID, 0, 0, 0], 'k');
    const det = o.detail(c[0], c[1], c[2]);
    if (det > 0.15) { // dressed frame
      gb.box([c[0], y + h / 2 + 0.1, c[2]], bx, bz, w / 2 + 0.18, 0.1, 0.03, [K.MONO, seed + m * 3.1, A.yt, A.yf + 0.9], 'k');
      gb.box([c[0], y - h / 2 - 0.08, c[2]], bx, bz, w / 2 + 0.14, 0.08, 0.035, [K.MONO, seed + m * 2.3, A.yt, A.yf + 0.9], 'k');
    }
  }
  return { yTop, yWalk, fo, fi };
}

// ------------------------------------------------------------------ other walls
// kind: 'wall' (free standing), 'retaining' (face on the low side), 'parapet' (on top of a terrace edge)
export function buildMinorWall(gb, site, pts, o) {
  const st = resample(pts, 1.0); const n = st.length; if (n < 2) return 0;
  const T = [], Nn = [], S = [0];
  for (let i = 0; i < n; i++) {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    T.push([tx, tz]); Nn.push([-tz, tx]);
    if (i > 0) S.push(S[i - 1] + Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]));
  }
  const g = (x, z) => o.groundAt(x, z);
  const gA = [], gB = [], ds = [];
  for (let i = 0; i < n; i++) {
    const p = st[i], q = Nn[i];
    gA.push(Math.min(g(p[0] + q[0] * 1.2, p[1] + q[1] * 1.2), g(p[0] + q[0] * 2.0, p[1] + q[1] * 2.0)));
    gB.push(Math.min(g(p[0] - q[0] * 1.2, p[1] - q[1] * 1.2), g(p[0] - q[0] * 2.0, p[1] - q[1] * 2.0)));
    let mx = -1e9; for (const off of [-0.5, 0, 0.5]) mx = Math.max(mx, site.surfaceAt(p[0] + q[0] * off, p[1] + q[1] * off));
    ds.push(mx);
  }
  if (o.walkAt) { let on = 0; for (const p of st) if (o.walkAt(p[0], p[1]) != null) on++; if (on > n * 0.5) return 0; }
  const ga = smooth(gA, 1, 1), gbb = smooth(gB, 1, 1);
  // low side
  let vote = 0; for (let i = 0; i < n; i++) vote += ga[i] - gbb[i];
  const lowIsA = vote < 0;
  const thick = o.thick ?? (o.kind === 'retaining' ? 0.7 : 0.5);
  const yTop = [], yLow = [], yHigh = [];
  for (let i = 0; i < n; i++) {
    const lo = Math.min(ga[i], gbb[i]), hi = Math.max(ga[i], gbb[i]);
    let top;
    if (o.height) top = hi + o.height;
    else if (o.kind === 'retaining') {
      const drop = hi - lo;
      const par = drop > 1.6 ? 0.95 : drop > 0.6 ? 0.45 : 0.25;
      top = hi + clamp(ds[i] - hi, 0.15, par);
    } else top = clamp(ds[i], hi + 0.9, hi + 3.2);
    if (o.walkAt) { const w = o.walkAt(st[i][0], st[i][1]); if (w != null && w > hi - 0.5) top = Math.max(top, w + (o.height || 1.0)); }
    yTop.push(top); yLow.push(lo - 0.6); yHigh.push(o.kind === 'retaining' ? hi - 0.2 : lo - 0.6);
  }
  const yT = smooth(yTop, 1, 2);
  const sideLow = lowIsA ? 1 : -1;
  const P3 = (i, off, y) => [st[i][0] + Nn[i][0] * off, y, st[i][1] + Nn[i][1] * off];
  const N3 = (i, s) => [Nn[i][0] * s, 0, Nn[i][1] * s];
  const seed = o.seed;
  const kind = o.stone ?? K.RUBBLE;
  const nearIdx = [];
  for (let i = 0; i < n - 1; i++) {
    if (o.keep && (!o.keep(st[i]) || !o.keep(st[i + 1]))) continue;
    const half = thick / 2;
    const mid = [(st[i][0] + st[i + 1][0]) / 2, (yLow[i] + yT[i]) / 2, (st[i][1] + st[i + 1][1]) / 2];
    const isNear = !!(o.near && o.near(mid, 2));
    if (isNear) nearIdx.push(i);
    const kq = isNear ? K.MORTAR : kind;
    const sA = [kq, seed, yT[i], yLow[i] + 0.6], sB = [kq, seed, yT[i + 1], yLow[i + 1] + 0.6];
    const cap = 0.12;
    // low face
    const lo0 = P3(i, sideLow * half, yLow[i]), lo1 = P3(i + 1, sideLow * half, yLow[i + 1]);
    const lt0 = P3(i, sideLow * half, yT[i] - cap), lt1 = P3(i + 1, sideLow * half, yT[i + 1] - cap);
    quadN(gb, lo0, lo1, lt1, lt0, [N3(i, sideLow), N3(i + 1, sideLow), N3(i + 1, sideLow), N3(i, sideLow)], [sA, sB, sB, sA],
      [S[i], yLow[i]], [S[i + 1], yLow[i + 1]], [S[i + 1], yT[i + 1] - cap], [S[i], yT[i] - cap]);
    // high face
    const h0 = P3(i, -sideLow * half, yHigh[i]), h1 = P3(i + 1, -sideLow * half, yHigh[i + 1]);
    const ht0 = P3(i, -sideLow * half, yT[i] - cap), ht1 = P3(i + 1, -sideLow * half, yT[i + 1] - cap);
    if (yT[i] - cap > yHigh[i] + 0.02 || yT[i + 1] - cap > yHigh[i + 1] + 0.02)
      quadN(gb, h0, h1, ht1, ht0, [N3(i, -sideLow), N3(i + 1, -sideLow), N3(i + 1, -sideLow), N3(i, -sideLow)], [sA, sB, sB, sA],
        [S[i], yHigh[i]], [S[i + 1], yHigh[i + 1]], [S[i + 1], yT[i + 1] - cap], [S[i], yT[i] - cap]);
    // coping: slightly wider, chamfered top
    const cw = half + 0.04;
    const c0 = P3(i, sideLow * cw, yT[i] - cap), c1 = P3(i + 1, sideLow * cw, yT[i + 1] - cap);
    const c2 = P3(i + 1, -sideLow * cw, yT[i + 1] - cap), c3 = P3(i, -sideLow * cw, yT[i] - cap);
    const t0 = P3(i, sideLow * (cw - 0.05), yT[i]), t1 = P3(i + 1, sideLow * (cw - 0.05), yT[i + 1]);
    const t2 = P3(i + 1, -sideLow * (cw - 0.05), yT[i + 1]), t3 = P3(i, -sideLow * (cw - 0.05), yT[i]);
    const sc = [K.MONO, seed + i * 0.31, yT[i], yLow[i] + 0.6];
    const up = [0, 1, 0];
    quadN(gb, t0, t1, t2, t3, up, sc, [S[i], 0], [S[i + 1], 0], [S[i + 1], thick], [S[i], thick]);
    const nl = N3(i, sideLow), nh = N3(i, -sideLow);
    quadN(gb, c0, c1, t1, t0, [nl[0] * 0.8, 0.6, nl[2] * 0.8], sc, [S[i], yT[i] - cap], [S[i + 1], yT[i + 1] - cap], [S[i + 1], yT[i + 1]], [S[i], yT[i]]);
    quadN(gb, c3, c2, t2, t3, [nh[0] * 0.8, 0.6, nh[2] * 0.8], sc, [S[i], yT[i] - cap], [S[i + 1], yT[i + 1] - cap], [S[i + 1], yT[i + 1]], [S[i], yT[i]]);
    quadN(gb, c0, c1, P3(i + 1, sideLow * half, yT[i + 1] - cap), P3(i, sideLow * half, yT[i] - cap), [0, -1, 0], sc, [S[i], 0], [S[i + 1], 0], [S[i + 1], 0.04], [S[i], 0.04]);
    quadN(gb, c3, c2, P3(i + 1, -sideLow * half, yT[i + 1] - cap), P3(i, -sideLow * half, yT[i] - cap), [0, -1, 0], sc, [S[i], 0], [S[i + 1], 0], [S[i + 1], 0.04], [S[i], 0.04]);
  }
  // geometric stones on both faces near the camera
  if (nearIdx.length && o.rng) {
    let r0 = 0;
    for (let r = 1; r <= nearIdx.length; r++) {
      if (r < nearIdx.length && nearIdx[r] === nearIdx[r - 1] + 1) continue;
      const i0 = nearIdx[r0], i1 = nearIdx[r - 1] + 1; r0 = r;
      const at = (s2) => { let i = i0; while (i < i1 - 1 && S[i + 1] < s2) i++; return [i, clamp((s2 - S[i]) / Math.max(1e-6, S[i + 1] - S[i]), 0, 1)]; };
      for (const side of [sideLow, -sideLow]) {
        const map = (s2, y) => { const [i, t] = at(s2); const nx = lerp(Nn[i][0], Nn[i + 1][0], t), nz = lerp(Nn[i][1], Nn[i + 1][1], t); const l = Math.hypot(nx, nz) || 1;
          const off = side * thick / 2; return { p: [lerp(st[i][0], st[i + 1][0], t) + nx / l * off, y, lerp(st[i][1], st[i + 1][1], t) + nz / l * off], n: [nx / l * side, 0, nz / l * side] }; };
        const lo = (s2) => { const [i, t] = at(s2); return side === sideLow ? lerp(yLow[i], yLow[i + 1], t) : lerp(yHigh[i], yHigh[i + 1], t); };
        const hi = (s2) => { const [i, t] = at(s2); return lerp(yT[i], yT[i + 1], t) - 0.12; };
        blockFace(gb, map, S[i0], S[i1], lo, hi, o.rng, (p) => o.near(p, 2), { yTop: yT[i0], yBase: yLow[i0] + 0.6, hMin: 0.16, hMax: 0.38, wMin: 0.18, wMax: 0.55, proud: 0.02 });
      }
    }
  }
  // end caps
  for (const i of [0, n - 1]) {
    const j = i === 0 ? 1 : n - 2; const d = [st[i][0] - st[j][0], st[i][1] - st[j][1]]; const l = Math.hypot(d[0], d[1]) || 1;
    const Nc = [d[0] / l, 0, d[1] / l];
    const half = thick / 2 + 0.04;
    quadN(gb, P3(i, half, Math.min(yLow[i], yHigh[i])), P3(i, -half, Math.min(yLow[i], yHigh[i])), P3(i, -half, yT[i]), P3(i, half, yT[i]), Nc, [kind, seed, yT[i], yLow[i] + 0.6]);
  }
  return S[n - 1];
}

// handrail: iron rail on posts
export function buildHandrail(gb, pts, o) {
  const st = resample(pts, 1.2); const n = st.length;
  const s = [K.IRON, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const y = o.baseAt(st[i][0], st[i][1]);
    gb.box([st[i][0], y + 0.5, st[i][1]], 1, 0, 0.025, 0.5, 0.025, s, 'b');
    if (i < n - 1) {
      const y2 = o.baseAt(st[i + 1][0], st[i + 1][1]);
      const dx = st[i + 1][0] - st[i][0], dz = st[i + 1][1] - st[i][1]; const L = Math.hypot(dx, dz) || 1;
      const c = [(st[i][0] + st[i + 1][0]) / 2, (y + y2) / 2 + 1.0, (st[i][1] + st[i + 1][1]) / 2];
      gb.box(c, dx / L, dz / L, L / 2, 0.022, 0.022, s, '', (a) => (a < 0 ? y : y2) + 1.022, (a) => (a < 0 ? y : y2) + 0.978);
    }
  }
}
export { smooth, clamp, lerp, pointInPoly };
