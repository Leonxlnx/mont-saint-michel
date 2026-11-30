// CPU mirror of the GPU atmosphere extinction (km, 1/km): transmittance from the camera toward the sun,
// used for the direct sunlight colour handed to the lights module and for the sun disk.
const RG = 6360, RT = 6460;

export function cpuSunTransmittance(camH, mus, { rayS, mieE, mieH, ozA, mblE = 0, mblH = 0.7, soft = 0.0055 }) {
  const r = RG + camH;
  const rho = Math.sqrt(Math.max((r - RG) * (r + RG), 0));
  const cosH = -rho / r, sinH = RG / r;
  const x = (mus - cosH + sinH * soft) / (2 * sinH * soft);
  const vis = x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  if (vis <= 0) return [0, 0, 0];
  const mu = Math.max(mus, cosH + 2e-4);
  const disc = (RT - r) * (RT + r) + r * r * mu * mu;
  const d = Math.max(0, -r * mu + Math.sqrt(Math.max(disc, 0)));
  const N = 400; const dx = d / N; const od = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) * dx;
    const h = Math.max(Math.sqrt(t * t + 2 * r * mu * t + r * r) - RG, 0);
    const dR = Math.exp(-h / 8), dM = Math.exp(-h / mieH), dO = Math.max(0, 1 - Math.abs(h - 25) / 15);
    const dB = Math.exp(-h / mblH);
    for (let c = 0; c < 3; c++) od[c] += (rayS[c] * dR + mieE * dM + mblE * dB + ozA[c] * dO) * dx;
  }
  return od.map((v) => Math.exp(-v) * vis);
}
