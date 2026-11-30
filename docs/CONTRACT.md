# Builder contract: Mont-Saint-Michel in three.js

Goal: a photoreal, ultra detailed recreation of Mont-Saint-Michel (island, abbey, ramparts, village, bay) rendered offline
in headless Chrome into a 1 minute film. The bar is "real life": a viewer should not be sure it is CG. Wide aerial and
ground shots at dusk / blue hour, and close shots walking through the narrow lanes. Everything is built in code: no
downloaded models, textures, HDRIs or image files. Procedural geometry + procedural textures baked on the GPU.

## Project layout (root D:\fabletests5.2\test1)

- `index.html`, `src/main.js` boot. `src/core/*` engine, pipeline, atmosphere, site data, noise, texture baker. Owner: lead. Do not edit.
- `src/modules/<name>.js` one file per module, entry `build(ctx)`. Put helpers in `src/<name>/` (your own folder).
- `src/world/shots.json` camera presets per reference shot (S01..S13). Owner: lead.
- `public/data/` real-world data (read only). `docs/plan_island.png` annotated plan (OSM over LiDAR hillshade).
- `cook/refs/` reference photos R01..R13 (+ `cook/refs/web/w*.jpg`, 115 more, index in `cook/refs/web/index.json`).
- `tools/render.mjs` headless renderer. `tools/plan_map.py` zoomed plan maps.

Only edit files you own. If you need a core change, describe it precisely in your report (or write a tiny shim inside
your own folder). Never touch other builders' modules.

## Coordinates and data

- Metres. Origin = abbey church. x = east, z = SOUTH (north is -z), y = height in metres NGF (sea level ~0).
- Island bare ground (LiDAR DTM, buildings removed): `ctx.site.groundAt(x, z)`. Surface with buildings/trees (DSM, 1 m
  source resolution): `ctx.site.surfaceAt(x, z)`. Use the DSM to get real roof/ridge/eave heights and wall tops.
- OSM features in local metres: `ctx.site.osm.{buildings, parts, rooms, walls, ways, areas, points, other}`.
  Each: `{ id, pts:[[x,z],..], closed, t:{osm tags}, h:{dsm_p50, dsm_p90, dsm_max, dtm_min, dtm_p50, edge_ground_min,
  edge_ground_max, area} }`; open lines have `ground:[y..]` (DTM) and `surface:[y..]` (DSM) per point.
  `ctx.site.byName('Tour Gabriel')`, `ctx.site.find('walls', f => f.t.barrier === 'city_wall')`.
- Plan maps: `python -I tools/plan_map.py out/plan.png x0 z0 x1 z1 pxPerMetre` draws OSM over the hillshaded DSM with
  labels (city walls red, retaining walls orange, walls yellow, steps cyan, streets blue, buildings white + DSM p90 height).
- Real numbers: rock summit ~80 m; abbey church floor ~78 m; the spire's archangel statue tip ~170 m; island ~960 m
  around; village houses 3 to 5 storeys climbing from ~9 m (Porte du Roi) to ~40 m (Grande Rue top near the church).
- Key places: Porte du Roi (45,115), Grande Rue (81,104)->(112,43)->(110,-3)->(97,-34) then steps up to the abbey,
  Église Saint-Pierre (97,-2), Tour Gabriel (-115,52), Tour du Nord (80,-79), Tour Basse (138,37), Tour Boucle bastion
  (130,-33), Chapelle Saint-Aubert (-128,-56) on a rock at the north-west foot, La Merveille block north of the church
  around (-40..40, -45..-10), Logis abbatiaux south (0..40, 10..35), Châtelet (48,-14).

## Engine API (ctx)

`ctx.THREE`, `ctx.scene`, `ctx.camera`, `ctx.renderer`, `ctx.site`, `ctx.add(obj, {shadows, receive})`,
`ctx.rng('label')` (RNG: next, range, int, pick, chance, normal, fork), `ctx.focus` (camera positions of the shot being
built), `ctx.distToFocus(x,y,z)`, `ctx.detail(x,y,z)` (1 near camera, ~0.05 far), `ctx.quality`, `ctx.tod`
`{sunEl, sunAz, night}` (night 0 = day, 1 = full night, lights on above ~0.3), `ctx.sunDir`, `ctx.onTod(fn)`,
`ctx.onUpdate(fn(t))`, `ctx.registry` (shared between modules), `ctx.stats`.

Module file contract:
```js
export async function build(ctx) { ... }            // create meshes, ctx.add(...)
export function update(ctx, t) { ... }               // optional animation (t seconds, deterministic)
export const testViews = [{ pos:[x,y,z], target:[x,y,z], fov: 40, tod:{ sunEl:-3, sunAz:300, night:0.6 } }];
export const testDeps = ['terrain'];                 // modules built with yours in test renders (sky always)
```
Build order: sky, terrain, water, rock, ramparts, village, abbey, vegetation, lights.

Shaders/materials: use `MeshStandardMaterial` / `MeshPhysicalMaterial` (they get aerial perspective + SSAO patched in
automatically, see `src/core/atmosphere.js`). `onBeforeCompile` on your materials is fine (the patch chains it). For a
custom `ShaderMaterial` include `ATMO_PARS_GLSL` and call `msmApplyAtmosphere(col, worldPos)`. GLSL noise: `NOISE_GLSL`
from `src/core/glsl.js` (msm_snoise, msm_fbm, msm_ridged, msm_worley, hashes). Textures: `bakeTexture()` from
`src/core/texbake.js` (GPU bake once at build, mipmapped, cached by key). Prefer baked tiling textures (albedo, normal,
roughness, AO) + world-space macro variation over expensive per-pixel noise in every frame. Baked per-vertex AO: add a
float attribute `aoBake` and set `material.userData.bakedAO = true`.

Lighting: the hero look is dusk / blue hour (sun 2 to 7 degrees below the horizon, see R01, R02, R03), warm sodium /
golden floodlights on the abbey and ramparts (lights module, owned by the lead) and warm lit windows, shopfronts and
lanterns in the village (owned by whoever builds them, emissive + intensity driven by `ctx.tod.night`). Also support a
plain daylight look (`?tod=day`) because several references are daylight and are used to check shape and materials.
Colour: pick albedos as real measured colours (granite ~ sRGB 120..150 grey-beige with lichen, slate roofs dark
blue-grey, wet sand darker and glossy). Never cartoon saturated, never grey and flat.

## Detail bar

Ultra detailed, real life. Nothing copy-pasted: vary every instance (size, colour, wear, tilt). Stone walls show
individual blocks with mortar, chipped edges, stains, lichen, moss in joints, rain streaks under ledges. Roofs show
individual slates, ridges, flashing, moss. Windows have frames, mullions, small panes, sills, depth. Silhouettes must
match the references and the LiDAR. Detail must hold at 1 m (alley shots, camera near 1.7 m) and read from 1 km.
Use `ctx.detail()` / `ctx.distToFocus()` to spend geometry where the camera is: a page is built per shot, so close
shots can afford millimetre detail locally while far parts stay light.

## Performance budget (AMD Radeon 780M integrated GPU, 62 GB RAM)

- Your module in any one shot: about 4 M triangles max (instancing counts per instance), build < 60 s, < 1.5 GB JS heap.
- Use InstancedMesh / merged geometry (`three/addons/utils/BufferGeometryUtils.js`), few draw calls (< 300 per module).
- Baked textures: up to ~12 per module, 2048 max (4096 only if it is the hero material).
- Final renders accumulate 30 to 60 sub-frames per frame, so cheap shaders matter.

## Testing (headless only)

```
node tools/render.mjs --test <module> --view 0 --spp 4                 # isolated: sky + testDeps + your module
node tools/render.mjs --shot S01 --only terrain,<module> --spp 4 --out out/<you>_S01.png
node tools/render.mjs --shot S07 --params "tod=day" --spp 4 --out out/<you>_S07_day.png
```
- Output defaults to `out/`. Name your files with your module prefix. Look at your renders with the Read tool and
  compare them side by side with the references (`cook/refs/R*.jpg`). Reduce size (`--w 960 --h 540`) for quick tests.
- GPU etiquette: renders share a lock (3 slots). Keep tests short (spp 2 to 6, <= 1600 px). Never open a visible
  browser window. Never run more than one render at a time yourself.
- Stay inside `D:\fabletests5.2\test1`. No global installs, no files on C:. Do not add npm packages.
- Watch the console output: shader compile errors and stats (`trianglesM`, `build_<module>_s`, `jsHeapMB`).

## Report (your final message)

What you built (one paragraph), files, triangle count and build time measured from a render log, which test renders
show it (paths), what is still weak compared to the references, and any core change you need.

## Lights: use addLight, not THREE.PointLight / SpotLight (added by lead)

Every three.js light adds unrolled code to every lit shader; with ~40 lights the GPU driver needs over a minute to
compile the first frame. Use the engine's many-light loop instead (same physical units: candela, inverse square,
evaluated in all Standard/Physical/Lambert materials, no shadows):
```js
import { addLight } from '../core/atmosphere.js';
const h = addLight({ pos: [x, y, z], color: [r, g, b] /* linear 0..1 */, intensity: 40 /* cd */, range: 25,
                     dir: [dx, dy, dz], angle: 35, penumbra: 0.4 });   // dir/angle optional (spot)
ctx.onTod((tod) => h.setIntensity(on(tod) * 40));
```
Up to 96 lights total in a page (lead's floodlights use ~10). Only the lead adds shadow-casting lights.

## Sun and floodlights (added by lead)

The lights module (lead) is always built last, also in `--test` and `--only` renders. It adds the sky's sun
(`ctx.sky.sunLight`, direct light with a 4096 shadow map fitted to the shot) and the floodlights in physical units
(candela converted with the sky exposure). Do not add your own sun. Daylight checks: `--params tod=day`.
