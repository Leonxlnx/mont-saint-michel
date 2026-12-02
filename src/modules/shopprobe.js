// Shop-goods probe (shops builder): no geometry, only test views matching F05 film frame 100 for quick still checks.
//   node tools/render.mjs --test shopprobe --view 0 --params shot=F05 --spp 4 --w 1280 --h 720
// view 0 = frame 100 (no motion blur), 1 = near-left shop window close-up, 2 = near-right shop close-up
const POS = [88.12, 9.546, 97.013], TGT = [94.207, 12.019, 89.076];
const turn = (deg, dist = 10, dy = 0) => { const a = Math.atan2(TGT[2] - POS[2], TGT[0] - POS[0]) + (deg * Math.PI) / 180; return [POS[0] + Math.cos(a) * dist, POS[1] + dy, POS[2] + Math.sin(a) * dist]; };
export const testViews = [
  { pos: POS, target: TGT, fov: 58 },
  { pos: POS, target: turn(-48, 10, -1.6), fov: 34 },
  { pos: POS, target: turn(38, 10, -1.0), fov: 34 },
  { pos: POS, target: turn(-38, 10, -0.9), fov: 16 },
  { pos: POS, target: turn(30, 10, -0.2), fov: 16 },
  { pos: POS, target: turn(-44, 10, 0.6), fov: 24 },
  { pos: POS, target: [91.9, 9.0, 95.1], fov: 30 },
  { pos: POS, target: [87.4, 9.0, 93.1], fov: 30 },
];
export const testDeps = ['terrain', 'village'];
export async function build() { return null; }
