// Water levels (m NGF) chosen from the LiDAR so the R01 view matches: present-day DSM channel bed 0.7..2.2 m,
// bars 2.6..3.5, east sand bank 3.7..5.5, north flats ~2.0..2.3. Mid tide (default 2.45 m, R01): narrow river in its
// channel, mud banks and bars exposed and wet, the groyne well above the water. URL params tide=low|mid|high or water=<metres>.
export function waterLevels(ctx) {
  const tide = ctx.params?.tide || 'mid';
  if (ctx.params?.water) { const y = Number(ctx.params.water); return { river: y, sea: y, tide: 'custom' }; }
  if (tide === 'low') return { river: 2.2, sea: 2.2, tide };
  if (tide === 'high') return { river: 6.9, sea: 6.9, tide };
  return { river: 2.45, sea: 2.45, tide };
}
