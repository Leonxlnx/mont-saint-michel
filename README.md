# Mont-Saint-Michel, in code

A recreation of Mont-Saint-Michel in three.js, rendered offline in headless Chrome into a one-minute film:
dusk on the Couesnon, sunset over the bay, the Porte du Roi, the Grande Rue at blue hour, the lit roofs, the spire
and its archangel, and the floodlit Mount at night.

Every mesh, texture, shader and light is generated in code. No models, no image textures, no HDRIs.
The island's layout comes from real open data: IGN RGE ALTI elevation (terrain and surface models) and
OpenStreetMap footprints, walls and streets, used as a map.

## Run

```
npm install
node tools/serve.mjs            # http://127.0.0.1:5173/?shot=S01&mode=interactive
node tools/render.mjs --shot S01 --spp 16                      # one still -> out/S01.png
node tools/render-video.mjs --shots all --w 2560 --h 1440 --spp 16 --out frames/final
python tools/encode.py frames/final film.mp4 16
```

Rendering is fully offline: each frame accumulates 16 jittered sub-frames (anti-aliasing, motion blur),
screen-space AO, aerial perspective from a physically based sky (Rayleigh, Mie, ozone), bloom, halation,
AgX tone mapping and a film grade.

## How it is built

- `src/core/` engine, offline pipeline, atmosphere patch and a many-light loop (cheap floodlights and lanterns)
- `src/modules/` sky, terrain + bay, water, rock, ramparts, village, abbey, vegetation, lights
- `src/world/shots.json` stills matched to reference photos and the ten film shots
- `tools/prep_site.py` turns the IGN grids and OSM data into `public/data/`

## Credits

- Music: Claude Debussy, "La Cathédrale engloutie", performed by Ivan Ilić (2006), CC BY 3.0, via Wikimedia Commons.
- Elevation: IGN RGE ALTI (Licence Ouverte / Etalab).
- Map data: © OpenStreetMap contributors (ODbL).
- Reference photos used during development came from Wikimedia Commons and are not part of this repository.
- three.js (MIT), puppeteer-core (Apache-2.0).

## Numbers

See `docs/NUMBERS.md` (filled in after the final render).
