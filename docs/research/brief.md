# Grand Theft Every: research brief

Reference material behind the build spec ([docs/product/PRD.md](../product/PRD.md)). This doc holds the research only. Every decision lives in the PRD.

> Moved from Proof to this repo on 2026-12-04; this repo copy is the source of truth. Facts are as of the dates shown in each section: if a download or tool now behaves differently, re-test once and update the section.

## 1. GTA 6: features worth borrowing (as mechanics only)

GTA 6 launched Nov 19, 2026 without online play, and a PC date is not set yet ([Techloy](https://www.techloy.com/gta-6-online-release-date/), [The Optimist](https://theoptimist.news/gta-6-pc-unofficial-release-date/)).

* **Setting:** a neon, Miami-inspired metropolis with beaches, nightlife, a port, a downtown skyline, the Keys and wetlands ([GTABase map](https://www.gtabase.com/gta-6/map/), [GTA6 Bible](https://gta6bible.com/map/))

* **Wanted levels:** wanted stars plus a Criminal Profile that remembers how you play ([GTAside](https://gtaside.com/games/gta6/gameplay/))

* **Robberies:** disguises and getaway vehicles, plus a slow-motion aim ability ([allthings.how](https://allthings.how/gta-6-gameplay-reveal-the-new-features-and-hidden-details-explained/))

* **Economy:** new car-theft tools, money and fences ([GTAside](https://gtaside.com/games/gta6/gameplay/))

* **Activities:** races, gym, pool, mini golf and more ([GTABase](https://www.gtabase.com/grand-theft-auto-6/))

* **Radio:** six previewed stations ([GTA6Gang](https://gta6gang.com/pages/gta6-confirmed-features.html))

## 2. IP notes

* "Grand Theft Auto" is Take-Two's trademark. No registration was found for "Grand Theft" alone or for "Wasted".

* Take-Two enforces hard on "Vice City": a [sandwich-shop complaint](https://www.thegamer.com/take-two-trademark-complaint-gta-vice-city-stories-sales/), a [Vice City Audio opposition](https://ttabvue.uspto.gov/ttabvue/v?pno=91297348), [26 new filings in Oct 2026](https://wisevoter.com/world/us/2026/11/28/take-two-files-gta-vice-city-trademarks), and 7,000+ fan projects taken down ([GamesRadar](https://www.gamesradar.com/games/grand-theft-auto/gta-6-pc-commercial-release-mentioned-by-take-two-as-it-justifies-taking-down-over-7-000-unofficial-projects-trying-to-beat-rockstar-to-the-punch/)).

* So: our own city name, brands and art. No Rockstar logos, fonts, music, map or place names.

## 3. Prior art on GitHub: what to copy (patterns), what to avoid

* **[bridge-mind/leonida](https://github.com/bridge-mind/leonida)** (MIT, 715★). GTA-6-style sandbox on Three.js + Rapier, 2×2 km city, six districts.

  * *Adopt:* one folder per system, and a system that throws gets disabled while the game keeps running. Also: debug actions on `window.__game`, URL params to boot a subset of systems (`?systems=`, `&actions=`, `&autotest=`), a headless smoke test that writes screenshots and logs, and data tables for tuning.

  * *Avoid:* its README admits "very little hands-on play-testing". It also has a known bug where the player is invisible inside interiors (parented to a hidden world root), and its cars are arcade single-body physics with no wheel suspension.

* **[mrdibre/miami-drive](https://github.com/mrdibre/miami-drive).** South Beach from OpenStreetMap, three.js WebGPU + TSL, Rapier.

  * *Adopt:* raycast car (tyres, suspension, ABS/TCS), TAA + AO + SSGI + SSR, three quality presets, a `?bench` fixed benchmark drive, a keyboard/gamepad control table, an ASSETS.md credits file, headless Blender scripts that prep models, and enforced module-boundary rules.

* **[appleweiping/overdrive-city](https://github.com/appleweiping/overdrive-city).** Procedural city, jobs, police, day/night in plain JS.

  * *Adopt:* one tile grid drives collision, police line of sight, traffic and job placement. Heat drains only after 4 seconds with no officer line of sight. Drifting is one grip parameter. A seeded city plus a Node test proves the seed still builds a connected city. Jobs are coloured beacons you drive into.

* **[2600th/Kinema](https://github.com/2600th/Kinema)** (MIT). Three.js WebGPU + Rapier + navcat + Tone.js.

  * *Adopt:* a tuned third-person controller, vehicles, "game feel" (camera shake, hit-stop), adaptive music with Tone.js, WebGPU-first with WebGL fallback, and gamepad support.

* **[hxtnv/citygen](https://github.com/hxtnv/citygen)** (MIT). Seeded procedural street networks, junction geometry, lane markings, zoned blocks, lots and instanced buildings.

  * *Adopt:* the road cross-section profiles and the zoning-by-distance approach.

* **[billpwchan/neon-zenith](https://github.com/billpwchan/neon-zenith).** A rain-soaked neon city on three.js WebGPU.

  * *Adopt:* a building "grammar" (towers with crowns/setbacks), fictional ad screens drawn to canvas at load (no image files, no real brands), and rain that is tinted by neon and stops under awnings.

* **[HuberyLL/ponlai](https://github.com/HuberyLL/ponlai).** A cinematic render pipeline on three.js WebGPU built for AI agents to iterate on.

  * *Adopt:* reproducible paused frames for screenshot comparison, per-pass GPU timing, a frame graph, auto exposure, LUT grading, bloom, TAA, dynamic resolution.

* **[Faizankhan17623/OpenCity](https://github.com/Faizankhan17623/Gta-Clone).** A GTA-style browser game with a 5-star wanted system and procedural sound. A scope reference only.

## 4. Tech references (Context7 library IDs, checked 2026-12-03)

Use with `npx ctx7 docs <id> "<question>"`.

* **Three.js:** `/mrdoob/three.js`. WebGPURenderer falls back to WebGL2 automatically, and `forceWebGL:true` forces it. SSGI example: `webgpu_postprocessing_ssgi` (MRT pass + `ssgi` + `traa` nodes). BatchedMesh + LOD + BVH: `webgl_batch_lod_bvh`. Compressed glTF: GLTFLoader + KTX2Loader + MeshoptDecoder.

* **Rapier:** `/dimforge/rapier.js`. `world.createVehicleController(chassis)` gives a DynamicRayCastVehicleController (`addWheel`, `updateVehicle(dt)`). `world.createCharacterController(offset)` gives a KinematicCharacterController. In `rapier3d-compat`, the WASM is embedded as base64, so call `await RAPIER.init()` first.

* **Others:**

  * `/gkjohnson/three-mesh-bvh`: fast raycasts for bullets and camera collision

  * `/mugen87/yuka`: steering, path following, state machines for AI

  * `/goldfire/howler.js`: optional audio wrapper

  * `/pmndrs/postprocessing`: WebGL-path effects

  * `/wasm-bindgen/wasm-bindgen`: `--target web` without a bundler

## 5. Free assets (licence noted, credit everything anyway)

**3D and textures**

* [Kenney](https://kenney.nl/assets/car-kit) (CC0): car kit, city kits, props, UI, audio. Some packs are on itch.

* [Quaternius](https://quaternius.com/packs/universalanimationlibrary.html) (CC0): Universal Base Characters + Universal Animation Library 1 and 2 (Mixamo-compatible rigs).

* [Poly Haven](https://polyhaven.com/license) (CC0): HDRIs (61 night HDRIs), PBR textures, models. Its public API (`api.polyhaven.com`) works from the sandbox.

* [ambientCG](https://ambientcg.com) (CC0): 2,000+ PBR materials (asphalt, concrete, road). Its API (`ambientcg.com/api/v2`) works from the sandbox.

* [Grab3D](https://grab3d.com/) (CC0): city builder pack (203 models), cars.

* [three.js example models](https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/): check each file's licence.

* **Avoid Mixamo:** it needs an Adobe login and forbids redistributing raw files. Use the Quaternius equivalents.

**Sound effects**

* [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) (CC0)

* [OpenGameArt CC0 SFX](https://opengameart.org/content/cc0-sound-effects)

* [racing engine loops](https://opengameart.org/content/racing-car-engine-sound-loops) (CC0)

* [Sonniss GDC bundles](https://gdc.sonniss.com/) (royalty-free, commercial OK)

* Kenney audio packs (CC0)

**Music**

* CC0: [Four Retro Synthwave Tracks](https://newc-42.itch.io/spacewave), [itch CC0 music collection](https://itch.io/c/7822176/cc0-music), [FreePD mirror](https://github.com/0lhi/FreePD) (the original site is closed)

* [Nihilore synthwave](http://www.nihilore.com/synthwave): Creative Commons with attribution

* **Fallback:** procedural stations generated with Tone.js. No files, no licence risk.

## 6. GTA 6 reverse-engineering repos (ideas only, checked 2026-12-03)

Hard rule: nothing extracted from GTA game files (models, textures, maps, values, audio, names) goes into our game. These repos inform design only. Take-Two is actively issuing DMCA takedowns in this space (trackers listed in the awesome list keep a DMCA log).

* **[awesome-gta6-reverse-engineering](https://github.com/Ahmet-Dedeler/awesome-gta6-reverse-engineering)** (Context7: `/ahmet-dedeler/awesome-gta6-reverse-engineering`). An index of archive explorers, texture/audio decoders, console translation layers, PS5 payloads, save editors, launchers. **Off-limits for the build**, except the two visualizers below. Useful glossary for reading the other repos.

* **[weather-study](https://github.com/Ahmet-Dedeler/weather-study)** (MIT, Context7: `/ahmet-dedeler/weather-study`). An original WebGL2 weather engine: raymarched volumetric clouds, ocean reflection/refraction, lightning that lights clouds and water, 4K capture.

  * *Adopt:* its timecycle model. A typed `WeatherDataset` with presets, eased samples over 24 hours, a modifier stack, and GLOBAL/URBAN regions. Its values are original.

  * It can be reused with credit. Port it to TSL so it runs on both backends.

* **[firtoz/leonida-unfolded](https://github.com/firtoz/leonida-unfolded)** (GPL-3.0). A browser viewer that needs your own game files. Its sample-island mode is procedural. **Don't copy its code** (GPL).

  * *Adopt as patterns:* Auto renderer selection (WebGPU only with a capable hardware adapter, else WebGL), a "WebGPU stopped → switch to WebGL" recovery that resumes at the same view, a remembered renderer choice, and "Copy view" camera bookmarks.

* **[GTA6-Asset-Info](https://github.com/zhangheng815323856/GTA6-Asset-Info)** (GPL-3.0 docs, a mirror of TrinitronClient's repo, Context7: `/zhangheng815323856/gta6-asset-info`). Notes on GTA VI file formats. Docs only, no game files.

  * *General ideas only:*

    * Vehicles are built from parts + damage parts + mod-kit parts, with spawn configs and weighted paint-colour lists, plus handling records as data

    * The world splits into placements, interiors, collision, navmesh, lights and a road graph

    * Radio stations are data

  * **Copy no values, names or structures verbatim.**

***

## 7. Added 2026-12-04: repos to fork, vendor or study

Checked 2026-12-04 by opening each repo (licence file read directly, last commit from the repo's commit feed, stars from GitHub search where available). Every repo below downloads from the sandbox as a zip via codeload.github.com or file by file via raw\.githubusercontent.com. The GitHub REST API is rate-limited from the sandbox, so don't script against it.

### 7.1 Corrections to §3 (re-check of the original prior art)

* **bridge-mind/leonida:** MIT, ★717, active. Its README says all art is built from code ("no downloaded assets"), so take its system layout and harness only, never its art approach.

* **2600th/Kinema:** MIT, last commit 2026-12-03. Its buggy and drone are also modelled in code. Take the character controller, navcat crowd setup, game-feel helpers and Tone.js adaptive music; not its vehicles.

* **mrdibre/miami-drive:** **no licence file** (none in the repo or package.json), so it is all rights reserved. Do not copy its code. Read its docs/guide for decisions, and use its public/assets/ASSETS.md as a shopping list (Microsoft Rocketbox peds, Sketchfab CC-BY palms/hydrant/bench/bin, Poly Haven textures). Its cars are real Ferraris: skip those (trademarks).

* **hxtnv/citygen:** MIT, active 2026-11-29. Confirmed.

* **billpwchan/neon-zenith:** MIT, active 2026-11-27. Confirmed.

* **HuberyLL/ponlai:** the licence is **CC BY-NC**, not a code licence and not GPL-compatible. Patterns only, no code.

* **appleweiping/overdrive-city:** MIT. Confirmed. Also all code-built art.

* **Faizankhan17623/Gta-Clone:** no licence. Scope reference only.

### 7.2 New: whole games to mine

* **[pranshuparmar/neon-mayhem](https://github.com/pranshuparmar/neon-mayhem)** (Apache-2.0, active 2026-12-03). A complete 1986 neon-Miami open world in plain JS + three.js r128: six-star heat with roadblocks and spike strips, jobs, buyable homes, boats, helicopter, and three radio stations synthesised live with Web Audio. *Take:* heat escalation tables, job designs, the synthesised radio approach. Port, don't vendor (r128 is old). Skip its borrowed cheat words.

* **[pattssun/GTA-Times-Square](https://github.com/pattssun/GTA-Times-Square)** (MIT code, ★15, active 2026-12-01). Driving + shooting, weapon wheel, 8 weapons, first/third person, MakeHuman CC0 characters, Poly Haven materials. *Take:* weapon wheel and weapon switching code, its CREDITS.md source list. *Avoid:* its title art (GTA-styled, all rights reserved).

* **[depixeled-chris/gta7](https://github.com/depixeled-chris/gta7)** (MIT, ★22). *Take:* steering-behaviour police that lead, intercept and fan out; the synthesised engine note.

* **[StarKnightt/island](https://github.com/StarKnightt/island)** (MIT, three r186 WebGPU/TSL, Vite). The closest match to our stack for rendering and asset pipeline: KTX2 textures, meshopt glTF, Ogg sounds, FFT ocean, quality presets, GPU timing, a scripted screenshot/perf harness. *Take:* its asset build scripts and post chain.

### 7.3 New: libraries and systems by topic

| Need                          | Repo                                                                                             | Licence                          | Activity         | What to take                                                                                                            |
| :---------------------------- | :----------------------------------------------------------------------------------------------- | :------------------------------- | :--------------- | :---------------------------------------------------------------------------------------------------------------------- |
| Player controller + car entry | [hh-hang/three-player-controller](https://github.com/hh-hang/three-player-controller)            | MIT                              | ★327, 2026-10-30 | 1st/3rd person, BVH camera collision, vehicle enter/exit, foot IK (npm)                                                 |
| Navmesh + crowds              | [isaac-mason/navcat](https://github.com/isaac-mason/navcat)                                      | MIT                              | ★311, 2026-12-02 | Tiled navmesh, JSON-serialisable, crowd agents (npm navcat)                                                             |
| Navmesh (WASM)                | [isaac-mason/recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js)          | MIT                              | ★446, 2026-10-30 | Fallback if navcat is too slow on big tiles                                                                             |
| Shooter bot AI                | [Mugen87/dive](https://github.com/Mugen87/dive)                                                  | MIT                              | ★96, 2022        | Goal-driven combat AI, weapon choice, cover (Yuka). Yuka itself is unmaintained since 2023                              |
| Ragdoll                       | [mattvb91/rapierjs-ragdoll](https://github.com/mattvb91/rapierjs-ragdoll)                        | README says MIT, no LICENSE file | ★25              | Bone-to-body mapping for a glTF rig with Rapier joints. Ask the author to add the file, or reimplement from the pattern |
| Active ragdoll                | [junjun612/advanced-ragdoll](https://github.com/junjun612/advanced-ragdoll)                      | none                             | 2026-10-28       | Reference only (hit reactions, get-up)                                                                                  |
| FFT ocean (TSL)               | [owenyuwono/poseidon](https://github.com/owenyuwono/poseidon)                                    | MIT                              | ★326             | GPU FFT waves on WebGPU/TSL                                                                                             |
| Ocean + shore                 | [2600th/web-ocean-3d](https://github.com/2600th/web-ocean-3d)                                    | MIT                              | ★70, 2026-11-20  | Shore break, foam, water optics in TSL                                                                                  |
| Cheap water                   | [norio/three-stylized-water](https://github.com/norio/three-stylized-water)                      | MIT                              | ★82              | TSL stylised water: good Low/Medium preset                                                                              |
| Clouds + storms               | [Token-Gremlin/natural-disasters](https://github.com/Token-Gremlin/natural-disasters)            | MIT                              | ★313             | Volumetric clouds, weather, multi-cascade ocean                                                                         |
| Clouds + water                | [ZyFou/ProceduralTerrains](https://github.com/ZyFou/ProceduralTerrains)                          | MIT                              | ★755             | Volumetric clouds, water                                                                                                |
| Clouds (WebGL)                | FarazzShaikh/three-volumetric-clouds                                                             | none, archived                   | ★124             | Reference only                                                                                                          |
| Post / LUT                    | three.js TSL nodes + examples/luts                                                               | MIT repo                         | active           | bloom, TRAA, SSGI, SSR, lut3D; the .CUBE files' origin isn't stated, so verify before shipping                          |
| Post (WebGL path)             | [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing)                                | Zlib                             | 2026-11-01       | Only if a WebGL-only effect is missing                                                                                  |
| Procedural SFX                | [maximilianfeix/plinkfx](https://github.com/maximilianfeix/plinkfx)                              | MIT, sounds CC0                  | ★135             | 274 UI/game sounds as code (npm)                                                                                        |
| Engine sound                  | [geoffmyers/engine-sound-lab](https://github.com/geoffmyers/engine-sound-lab)                    | GPL-3.0 (fits our GPL repo)      | 2026-11-21       | Engine note from cylinder layout and RPM                                                                                |
| Realistic humans              | [microsoft/Microsoft-Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)                | MIT                              | 2022             | 115 rigged avatars + 417 animations (FBX, convert with headless Blender)                                                |
| Kenney starter kits           | [KenneyNL/Starter-Kit-Racing](https://github.com/KenneyNL/Starter-Kit-Racing), City-Builder, FPS | MIT code, CC0 models             | 2026             | GLB cars incl. a motorcycle, downloadable file by file                                                                  |
| Quaternius as GLB             | [trebeljahr/quaternius-showcase](https://github.com/trebeljahr/quaternius-showcase)              | MIT code, CC0 models             | 2026-11-11       | 1,513 Quaternius models as individual .glb files                                                                        |

**Searched, nothing worth vendoring:** traffic/lane simulation (only zero-star IDM + MOBIL demos: write IDM car-following ourselves, it's a few formulas), minimap/GPS (build on our road graph), pmndrs/ecctrl (React Three Fiber only).

## 8. Added 2026-12-04: asset sources and how they download

All tested from the sandbox today with a real download.

| Source                      | Licence                                                           | Best for us                                                                                                                                          | Method                                                                                                                                                                            | Result                                                                                                                                                           |
| :-------------------------- | :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kenney                      | CC0                                                               | Car Kit (police, taxi, sedan, SUV, ambulance, fire truck, wheels as separate nodes), City Kits, Blaster Kit, impact/UI sounds                        | Two-step: load the asset page with a cookie jar, read data-download-id, GET kenney.nl/download-link/<id> with the same cookies, then fetch the signed URL                         | **Works** (11 packs, 1-10 MB each). The old 403 was the direct zip link                                                                                          |
| Kenney mirror (GitHub)      | CC0                                                               | Older packs (car kit v1.4 etc.)                                                                                                                      | raw\.githubusercontent.com (ETdoFresh/kenney.nl, last update 2020)                                                                                                                | Works, but outdated                                                                                                                                              |
| Quaternius (itch.io)        | CC0                                                               | Downtown City MegaKit (235 MB, 697 files), Universal Base Characters (129 MB), Ultimate Gun Pack, Modular Street Pack, Realistic Car Pack            | itch free-download flow: page csrf token, POST /download\_url, read upload id, POST /file/<id>?source=view\_game\&as\_props=1\&after\_download\_lightbox=true, fetch returned URL | **Works** (5 packs tested)                                                                                                                                       |
| itch.io (any free/CC0 pack) | per pack                                                          | CC0 music, SFX                                                                                                                                       | Same itch flow                                                                                                                                                                    | Works                                                                                                                                                            |
| Poly Haven                  | CC0                                                               | 61 night HDRIs, PBR textures, props (fire hydrant, road barriers, street seating, lamps, trees)                                                      | api.polyhaven.com/files/<id> or polydown CLI                                                                                                                                      | **Works**                                                                                                                                                        |
| ambientCG                   | CC0                                                               | Asphalt, concrete, plaster, tiles                                                                                                                    | ambientcg.com/api/v2/full\_json then /get?file=<id>\_1K-JPG.zip                                                                                                                   | **Works**                                                                                                                                                        |
| Sketchfab                   | per model (CC0/CC-BY/BY-SA/BY-NC; reject ND, Standard, Editorial) | DanielZhabotinsky's \~40 fictional retro cars (police, taxi, ambulance, sports, SUV), Downtown and Brownstone building sets, all CC-BY, 15-26k faces | Search API open; download API needs an account token                                                                                                                              | **Search works, download blocked** (no token). Requested via Hermes. Some of those car names echo GTA model names (Phoenix, Stallion): rename everything in-game |
| Poly Pizza                  | CC0/CC-BY                                                         | Mostly re-hosts of Kenney/Quaternius/Google Poly                                                                                                     | Site 403, API needs key                                                                                                                                                           | Blocked, and not needed                                                                                                                                          |
| OpenGameArt                 | per file                                                          | Free Firearm Sound Library (CC0), engine loops                                                                                                       | Direct file URLs                                                                                                                                                                  | **Works**                                                                                                                                                        |
| Freesound                   | CC0/CC-BY                                                         | Sirens, engines, ambience, footsteps                                                                                                                 | Previews (128 kbps MP3) through the Openverse API with no key: api.openverse.org/v1/audio/?q=...\&license=cc0,by. Originals need a Freesound API key/OAuth                        | **Previews work**                                                                                                                                                |
| Meta Open Sound             | CC0 + CC-BY 4.0                                                   | Oculus Audio Pack: footsteps on six surfaces, doors, ambience loops                                                                                  | GitHub raw (facebookincubator/Meta-open-sound)                                                                                                                                    | Works                                                                                                                                                            |
| FreePD (mirror)             | CC0                                                               | Music beds (Electronic, Upbeat)                                                                                                                      | GitHub raw from 0lhi/FreePD, branch stream                                                                                                                                        | Works                                                                                                                                                            |
| ccMixter                    | CC-BY / BY-NC per track                                           | Reggaeton, trap, synthwave                                                                                                                           | ccmixter.org/api/query?f=json\&tags=...\&lic=by, download with a Referer: <https://ccmixter.org/> header                                                                          | **Works** (403 without the Referer)                                                                                                                              |
| Internet Archive            | per item                                                          | CC music (3,364 CC "synthwave" items, many ND/NC)                                                                                                    | advancedsearch API + direct files                                                                                                                                                 | Works; filter out ND                                                                                                                                             |
| Microsoft Rocketbox         | MIT                                                               | 115 realistic peds/cops + 417 animations                                                                                                             | GitHub zip                                                                                                                                                                        | Works                                                                                                                                                            |
| three.js examples           | MIT repo                                                          | waternormals.jpg, LUT files                                                                                                                          | raw\.githubusercontent.com                                                                                                                                                        | Works                                                                                                                                                            |
| Sonniss GDC bundles         | royalty-free, no resale as a library                              | Pro SFX                                                                                                                                              | Site 403                                                                                                                                                                          | Blocked. Also check whether its terms allow raw files in a public repo before using                                                                              |
| Smithsonian / NASA          | CC0                                                               | Not relevant to a Miami city                                                                                                                         | API key (DEMO\_KEY works)                                                                                                                                                         | Skip                                                                                                                                                             |
| Free Music Archive          | per track                                                         | Music                                                                                                                                                | Site up; no simple API                                                                                                                                                            | Prefer ccMixter/FreePD                                                                                                                                           |

**Mixamo:** still avoid raw files (no redistribution). Rocketbox and Quaternius cover the same need.

## 9. Added 2026-12-04: CLI and tool chain (all tested in the sandbox)

* **gltf-transform** (npx @gltf-transform/cli): inspect, optimize, meshopt, webp, simplify. Kenney police car 208 KB to 33 KB with meshopt + webp.

* **gltfpack** (npx gltfpack): one-shot compression, same car to 29 KB.

* **KTX-Software 4.4.2** (GitHub release tarball, Linux x86-64): provides ktx/toktx. Put its bin on PATH and its lib on LD\_LIBRARY\_PATH, then gltf-transform etc1s/uastc works.

* **Blender headless:** pip install bpy (5.0.1, matches the sandbox's Python 3.11, 374 MB wheel). Use it to convert FBX (Rocketbox, some Quaternius) to glTF, split car parts, bake LODs.

* **polydown** (pip): batch Poly Haven downloader by category and size.

* **Poly Haven / ambientCG / Openverse / ccMixter / Sketchfab search APIs:** plain HTTP, no key, as in §8.

* **soundfetch** ([Losera/soundfetch](https://github.com/Losera/soundfetch), MIT): licence-aware CLI for Openverse and Freesound.

* **Avoid seryi882/sketchfab-cli** and similar viewer scrapers: they pull files the author didn't mark downloadable. Use the official download API with a token.

* **Suggested repo scripts:** a fetch script per source (Kenney two-step, itch flow, Poly Haven, ambientCG, Openverse) that writes assets/source/<pack>/ plus a LICENSE and an ASSETS.md row, then one optimise step (gltf-transform + ktx). These recipes replace "ask Hermes" for everything except token-gated sources.

## 10. Added 2026-12-04: asset search and extra sources

Rule: public assets first. Making our own art costs far more tokens than downloading it.

1. **[3D Asset Server](https://github.com/arielshad/3d-asset-server)** (MIT, public server [3d.shep.bot](https://3d.shep.bot)): one search across 28 asset sites, each result with its licence and whether it downloads directly. Connected as Oliver's "3D Asset Server" custom MCP (tested 2026-12-04). Use it as the first step for every asset: search\_assets, then get\_asset, then download its bundle zip in the sandbox. Over the public server its own download tool is off; the bundle link does the same job. Its Sketchfab results are search-only (Sketchfab downloads need a login).

2. **[Kiln](https://github.com/instruktlabs/kiln)** (MIT, npm CLI/SDK): turns code into GLB models, with preview renders and checks. **Last resort only:** use it when no public asset fits on licence or quality, and log the reason under "Custom decisions" in PROGRESS.md.

3. **[Universal Animation Library 2](https://quaternius.itch.io/universal-animation-library-2)** (Quaternius, CC0): 130+ animations, including armed and melee combos and parkour, with and without root motion. Same rig as UAL 1 and the base characters. Downloads through the itch flow in §8.

4. **[Universal Base Characters](https://quaternius.itch.io/universal-base-characters)** (CC0): 6 bodies, 20 hairstyles, about 13k triangles each. Replaces the mannequin for the player and peds. **[Downtown City MegaKit](https://quaternius.itch.io/downtown-city-megakit)** (CC0, glTF): 300+ modular building and street pieces for downtown. Its style is Boston/NYC, so re-material it with the city palette.

5. **[BlenderKit](https://www.blenderkit.com)** (free assets royalty free; paid ones need a key): the most realistic free cars without Sketchfab (e.g. BMW E30, Ford Bronco). Direct GLB download through 3D Asset Server. Also for cars: Kenney Car Kit, Quaternius Cars Pack and Public Transport Pack, Grab3D 1960s cars, 3DAssets.dev, Poly Haven (all CC0).

6. **[free-for-creators](https://github.com/skyzhao1223/free-for-creators)**: a list of 226 free resources, each with its licence. Use it to find audio, fonts and textures not covered above.

**Maybe:** [Polyfork](https://github.com/lucas-martinic/polyfork-catalog) (3,820 low-poly models, meshes CC BY 4.0, credit needed): filler props only.

**Not needed:** the Sketchfab MCP (needs a key and self-hosting) and Thrixel (paid AI generation).

