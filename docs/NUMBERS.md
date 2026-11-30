# Honest numbers

- Model: Claude Opus 5.5 as lead, with Opus 5.5 subagents (Fable weekly limit was exhausted). Built with the cook skill.
- Wall time: about 17 h from the first message (00:54) to the encoded film (17:45), including a 4.5 h session outage. Final render 4 h 38 min.
- Subagents: 6 builders (sky, terrain + water, abbey, village, ramparts, rock + vegetation), up to 6 in parallel in round 1, then at most 2; 4 critic runs.
- Code: about 11854 lines (JavaScript, GLSL in JS, Python tools).
- References: 1 user photo, 1 user grade clip, 13 photos from Wikimedia Commons (not redistributed).
- Data: IGN RGE ALTI 0.5 m grids for the island, 25 m for the bay; OpenStreetMap features.
- Render: 2560x1440, 30 fps, 1800 frames, 16 jittered sub-frames per frame, on an integrated AMD Radeon 780M (headless Chrome, ANGLE D3D11). ~6-16 s per frame.
- Scene: about 4-7 M triangles per shot, ~60 baked procedural textures, up to 96 lights in a single shader loop.
- Critic scores (fresh-context, round 2 stills, raw): composition ~60, light ~50, color ~50, materials ~38, detail ~33 out of 100 against real photographs; film preview 1 rated 5.0/10 before the last two polish rounds. The 99% bar was not reached.
