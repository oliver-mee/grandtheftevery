# Grand Theft Every: build spec (PRD)

**For the build agent.** This is the single source of truth. The research brief ([docs/research/brief.md](../research/brief.md)) has the sources, prior-art lessons, Context7 IDs and asset links. Read both fully before writing code, plus [AGENTS.md](../../AGENTS.md) for the repo rules and workflow. When this doc and your judgement disagree, follow this doc and note the conflict in docs/PROGRESS.md. When reuse makes a section of this doc obsolete, follow the reuse and note it in docs/PROGRESS.md.

> Moved from Proof to this repo on 2026-12-04; this repo copy is the source of truth. Revision 2026-12-04 applies Oliver's decisions on the combative review (see "Review decisions" at the end).

***

## 0. North star

A free, non-commercial community game: an original neon Miami-style open world in the browser, played from one Commons link. The code is open source in a public GitHub repo (GPL-3.0).

**Priority order, never violated:**

1. It boots and never crashes
2. It feels good to play (controls, camera, driving, shooting)
3. It looks good
4. Feature count

A finished, tight feature beats two half-done ones. **Nothing outside this doc ships as a player-facing feature.** Libraries, tools, assets and internal structure that serve a listed feature are always allowed.

### Reuse first (added 2026-12-04, overrides anything below that implies building from scratch)

Almost everything in this game has been built before. Building it again by hand is the slowest path and was the main failure of v0.1-v0.6.

* **Before writing any system or asset, search for an existing one:** the prior art in the brief §3, GitHub, npm and crates.io for code; 3D Asset Server first, then the brief §5, §8 and §10 for assets. Adopt, fork or vendor it with its licence notice. Write custom code or art only when nothing fits on licence or quality, and log a one-line reason under "Custom decisions" in PROGRESS.md.

* **Start from existing open-source code where it fits:** 2600th/Kinema (MIT: third-person controller, navcat crowds and navmesh, game-feel helpers, Tone.js music), bridge-mind/leonida (MIT: system layout, city structure, test harness), hxtnv/citygen (road profiles, zoning), plus the brief §7. Leonida and Kinema built their art in code too: use their **code** for structure and systems, never their art approach. miami-drive has no licence and ponlai is CC BY-NC: patterns only, no code.

* **No code-built art when a real asset exists:** cars, weapons, props, characters, sky, water normals, textures and sound effects come from real files. A primitive placeholder is allowed only with a row in the missing-assets list (§8) and a line under "Custom decisions" in PROGRESS.md.

* **Find every asset through the 3D Asset Server first** (Oliver's connected MCP, public server, brief §10): `search_assets` → `get_asset` (formats, licence) → download `selection.bundleUrl` with curl and unzip. Public assets beat making our own: they cost far fewer tokens. Base characters: Quaternius Universal Base Characters + Universal Animation Library 1 and 2 for the player; Microsoft Rocketbox (MIT) or Quaternius bases for peds and cops. Buildings: Quaternius Downtown City MegaKit plus other modular kits (Kenney City Kits, Quaternius Modular Street Pack).

* **Kiln** ([github.com/instruktlabs/kiln](https://github.com/instruktlabs/kiln), MIT, code to GLB with preview renders) **is the fallback model generator:** use it only when no public asset fits on licence or quality, and log why under "Custom decisions" (brief §10).

* **Assets the sandbox can't download** (Kenney and itch now download through the recipes in brief §8): try the browser tool. If that fails, add them to the tracked missing-assets list and ask Oliver to drop the files in. Work on something else while waiting; never substitute code-built art.

### Definition of done (v1.0)

* Boots in under 15 seconds on a MacBook Air (M-series, Chrome) and runs at 60fps on the Medium preset during the bench drive

* **Zero uncaught errors from our code** in a 10-minute scripted autotest. Known browser and driver messages (e.g. the headless WebGPU device drop) go in one allowlist file. The headless smoke test passes.

* Every feature in §5 works end to end, and every feature's acceptance test (§8) passes

* Saves survive reload, export to a file and import back

* Keyboard/mouse and gamepad both fully playable

* A credits screen lists every third-party asset and its licence

* The missing-assets list (§8) is empty

***

## 1. Verified platform facts (checked live on 2026-12-03)

These were true on the date shown. If a tool or download fails or succeeds against one of them, re-test once and update this section.

**Commons** (hosting). A test page served from a Commons share link ran in headless Chromium:

* **Real origin:** `https://commons.every.to`. **No CSP sandbox** was observed. Older notes saying Commons blocks storage and modules are out of date.

* These all worked: localStorage, sessionStorage, IndexedDB, cookies, `fetch`/XHR of files in the same space (relative paths), images (canvas not tainted), `fetch` from jsDelivr (CORS), blob-URL Web Workers, inline WebAssembly, WebGL2, WebGPU adapter, AudioContext, Gamepad API, Pointer Lock, Fullscreen.

* **SharedArrayBuffer is unavailable** (not cross-origin isolated), so no multithreaded WASM. Use single-threaded Rapier.

* localStorage is shared by **every** Commons space on that origin, so namespace all keys (see §4.7).

* Per-file limit is 64 MiB.

* The share URL comes back once, from `commons_sharing_enable`. Store it, and never re-enable sharing: that rotates the link and breaks it for everyone.

**Sandbox toolchain:**

* Node 22, Python Playwright 1.63 with Chromium (Rust 1.97 is installed but no longer used: v1 is TypeScript only)

* `npx ctx7` works with no login

* Network has a TLS-intercepting proxy, so use `ignore_https_errors` / `curl -k` for tests

* npm versions as of 2026-12-03: `three@0.187.0`, `@dimforge/rapier3d-compat@0.21.0`, `esbuild@0.28.2`

**What the agent can't verify:**

* Real Mac FPS: headless Chromium renders in software, so build the in-game benchmark (§4.9) and ask Oliver for numbers

* A physical gamepad: test with a mocked `navigator.getGamepads`, then ask for a human check

* Audio quality

**Agent model:**

* One background run does the whole build, sequentially. There are no parallel sub-agents.

* Phases (§7) are ordered by dependency and each ends in a working, published build.

* Every phase runs the Compound Engineering loop: ce-plan → ce-work → ce-code-review → ce-test-browser → ce-compound (see AGENTS.md).

* **The GitHub repo is the source of truth.** Push a branch after each working change. The durable workspace is a scratch cache: save it after every fix or about every 20 minutes (hydrate first), never only at phase end.

***

## 2. Identity

* **Game:** Grand Theft Every. The death screen says **WASTED**.

* **City:** **Everglade Bay**, a fictional Florida city (one constant in `/src/data`).

* **Rules:** no Rockstar/GTA assets, logos, fonts, music, map or place names (no "Vice City", no "Leonida"). In-world brands are Every products (§5.14, pending Every team OK, behind one `EVERY_BRANDING` flag that swaps to invented brands) plus invented brands. Ads drawn to canvas at load. No real people.

* **No extracted game data:** never use, decode or copy anything from GTA game files (models, textures, maps, road data, handling values, audio, names), including via reverse-engineering repos. Those repos are for general ideas only (see brief §6).

* **Tone:** grounded neon-Miami look, arcade handling. Fun beats simulation.

* **Platform:** desktop only (Mac first, Windows second). Chrome and Edge are the targets, and Safari is tested. No touch.

***

## 3. Architecture (Phase 1: the most important phase)

### 3.1 Stack

* **TypeScript**, bundled by **esbuild** into `game.js` (ES module, minified, source maps kept out of the published build)

* **Rendering:** `three@0.187` using `WebGPURenderer` (WebGPU, with automatic WebGL2 fallback) and **TSL** post-processing

* **Renderer selection:** Auto uses WebGPU only with a hardware adapter, otherwise WebGL2. WebGPU stays the default: it runs on Oliver's M-series Mac at Ultra, about 92 fps (2026-12-04). A settings menu offers Auto / WebGPU / WebGL (remembered). On a WebGPU device-lost event, switch to the WebGL backend automatically and resume at the same spot with a toast.

* **Physics:** `@dimforge/rapier3d-compat` (Rapier is Rust compiled to WASM, embedded as base64, single-threaded)

* **Simulation is TypeScript only (v1):** traffic, ped and police batch simulation runs in TS over typed arrays, one call per fixed tick. The Rust `gte-sim` crate was dropped: both versions take under 0.05 ms per tick (Rust about 1.5x faster on a proper bench), which is under 0.3% of a frame, so it isn't worth a second language and toolchain. Revisit WASM only if the bench shows simulation above 2 ms per frame on a MacBook Air.

* **AI:** navcat (MIT) navmesh and crowds for peds and cops on foot (recast-navigation-js only if navcat is too slow), with custom state machines on top. Remove Yuka (installed but unused, unmaintained since 2023).

* **Raycasts:** three-mesh-bvh for bullets, camera collision and line of sight

* **Audio:** Web Audio + Tone.js

* **Assets:** glTF (`.glb`) compressed with `gltf-transform` (meshopt geometry, KTX2/Basis textures) and loaded via GLTFLoader + KTX2Loader + MeshoptDecoder

* **Docs:** use Context7 (IDs in the brief §4) before using any API you aren't certain of

### 3.2 Repo layout

```
/src/core        loop, time, events, input, state, save, settings, debug, errors
/src/render      renderer, presets, post-fx, sky/day-night, weather, materials
/src/physics     Rapier wrapper, collision groups, queries
/src/world       city loader (TS generator), districts, streaming chunks, props, water
/src/entities    Player, Vehicle, Ped, Cop, Pickup
/src/systems     one folder per system: player, camera, vehicles, traffic, peds,
                 combat, health, heat, economy, jobs, safehouse, range, map, hud, audio, photo
/src/ui          HTML/CSS overlays (title, pause, map, HUD, garage, settings, credits)
/src/data        tunable tables: vehicles, weapons, prices, jobs, heat, presets
/assets          source assets + ASSETS.md (credits & licences)
/tools           asset pipeline, smoke test, bench, publish script
/tests           unit (vitest), autotests (in-browser), smoke
/docs            CHANGELOG.md, PROGRESS.md (per-system: works / known bugs / how to test),
                 product/ (this PRD), research/ (brief), plans/ (CE plans),
                 brainstorms/, solutions/ (solved problems)
AGENTS.md, STRATEGY.md, CONCEPTS.md at the root
```

### 3.3 Core runtime rules

* **Fixed-step simulation:** physics and game logic run at 60 Hz. Rendering interpolates. Clamp the frame delta to 100 ms.

* **System contract:** `init / update(dt) / fixedUpdate(dt) / dispose / save() / load(data)`, plus a declared list of dependencies. The registry boots systems in dependency order.

* **Fault isolation:** a system that throws gets logged (`[system:<id>]`), disabled for the session, and reported on the debug overlay. The game keeps running.

* **Events:** a typed event bus (`crime`, `vehicleStolen`, `playerDied`, `jobComplete`…). Systems never import each other's internals.

* **State:** one serialisable game state object, the only thing saves touch

* **Determinism:** one world seed (constant). The same seed always builds the same city. A unit test asserts this, plus that the road graph is connected.

* **Hard boundaries:**

  * Never parent gameplay entities to a world-root that can be hidden (Leonida's interior bug)

  * Interiors are separate scenes or always-visible groups

### 3.4 Debug & test harness (build before gameplay)

* **`window.__game`:** `debug.list()`, `debug.run(action, ...args)`. Actions include `time.set`, `player.teleport`, `vehicles.spawn`, `heat.set`, `money.add`, `core.errors`, `core.systems`, `core.perf`, `save.dump`.

* **URL params:**

  * `?systems=a,b` boots a subset of systems

  * `&actions=` runs debug actions after boot

  * `&autotest=<name>` runs a scripted test and logs `AUTOTEST PASS/FAIL`

  * `&bench` starts a fixed benchmark drive (§4.9)

  * `&perf` turns on the overlay

  * `&seed=`, `&preset=`, `&notitle`

  * `&view=` camera bookmark (position + orientation + time + weather). The F3 overlay has "Copy view" for exact repro screenshots.

* **F3 overlay:** FPS, frame time, draw calls, triangles, physics ms, AI ms, active systems, errors

* **Headless smoke test** (`tools/smoke.py`, Playwright):

  * Boots the built game locally and on the published Commons URL

  * Waits for `__game.ready`

  * Runs every autotest

  * Captures screenshots at day/night/rain

  * Fails on any uncaught error from our code (known browser/driver messages are in the allowlist)

  * **Cadence:** a 1-minute smoke on every change; the full suite at each minor version and before 1.0

### 3.5 Input

* Action map, not raw keys. Actions include `move`, `look`, `sprint`, `jump`, `interact`, `fire`, `aim`, `reload`, `weaponNext`, `accelerate`, `brake`, `handbrake`, `steer`, `horn`, `camera`, `map`, `pause`, `photo`.

* Keyboard/mouse and the standard Gamepad layout are both bound by default. Rebinding goes in settings.

* **Control schemes:** Keyboard & touchpad (default), Mouse & keyboard, Gamepad, auto-detected, each rebindable. A short context-triggered controls tutorial on first play (skippable, replayable).

* **Esc** pauses and goes back exactly one level in every menu; gamepad B back, A confirm.

* **Prompts** switch glyphs (keyboard vs pad) on the last device used

* **Pointer lock** on canvas click. Esc pauses.

* **Rumble** via `vibrationActuator` for crashes, gunfire and getting hit

* **Default bindings:**

| Action                          | Keyboard/mouse     | Gamepad           |
| :------------------------------ | :----------------- | :---------------- |
| Move                            | WASD               | Left stick        |
| Look / steer camera             | Mouse              | Right stick       |
| Sprint                          | Shift              | Left stick click  |
| Jump                            | Space              | A                 |
| Enter/exit vehicle              | F                  | Y                 |
| Aim / fire                      | Right / left mouse | LT / RT           |
| Reload                          | R                  | X                 |
| Next weapon                     | Wheel or 1-6       | RB / LB           |
| Throttle / brake                | W / S              | RT / LT           |
| Handbrake                       | Space              | B                 |
| Car camera (third/first person) | V                  | Right stick click |
| Map                             | M                  | Back/View         |
| Pause                           | Esc                | Start             |
| Photo mode                      | P                  | D-pad down        |

### 3.6 Asset pipeline (`tools/assets`)

1. Search the 3D Asset Server first (`search_assets` → `get_asset` → bundle URL; brief §10), then download from the sources in the brief §5, §8 and §10 (and any other free source found). For audio, fonts and textures not covered there, check free-for-creators. Kiln only as a last resort (see Reuse first). Prefer CLIs and APIs (Poly Haven, ambientCG, npm, GitHub releases). Kenney, Quaternius and free itch packs download from the sandbox with the brief §8 recipes; anything still out of reach goes on the missing-assets list (see Reuse first).
2. Record every asset in `ASSETS.md`: name, source URL, author, licence. Accept CC0, CC-BY, CC-BY-SA, CC-BY-NC and any free licence that allows non-commercial use with credit (the game is non-commercial). Reject only: licences that forbid redistribution (e.g. raw Mixamo files, Sketchfab Standard/Editorial), anything ripped from a commercial game, and anything without a clear licence.
3. Optimise with `gltf-transform`: meshopt, KTX2 (UASTC for normals, ETC1S for colour), max 2K textures (1K on Low).
4. Generate LODs (`gltf-transform simplify`) for buildings and cars.
5. Build a manifest with hashed filenames. Load lazily per district chunk.
6. **Budgets:** initial download ≤ 40 MB, total ≤ 250 MB, any single file ≤ 60 MB. The publish script measures them and fails if over. Kit textures: meshopt + KTX2 at 1K. HDRIs: 1K for lighting, 2K only on Ultra.

### 3.6b World data model (cut to the minimum on 2026-12-04)

* **One glTF per asset** (`.glb`, meshopt + KTX2 via gltf-transform), recorded in the asset manifest and ASSETS.md.

* **A JSON placement list per 200 m chunk:** asset id + position, rotation, scale. World data is placement lists, never baked meshes.

* **three.js LOD + BatchedMesh/InstancedMesh** for repeats (palms, lamps, kit pieces, parked cars).

* **navcat tiled navmesh** for peds and cops on foot, built at load from the chunk's walkable meshes. Vehicles use the road graph.

* **Road graph as JSON:** nodes + links with lanes per direction, speed class (freeway, highway, major, street, residential), road width/type, and flags (junction, signals, tunnel, elevated). Traffic, peds (crossings), the GPS and job placement all read this one graph.

* **Data tables stay in `/src/data`:** vehicles, weapons, presets, timecycle, radio, text (all strings in one keyed table). Colliders are simple shapes (box/capsule/convex) with a surface category (asphalt, concrete, sand, grass, metal, glass, wood, water) for sounds, decals and grip.

* **The asset "compiler" is one script:** it validates ids (every placement has an asset, every asset has an ASSETS.md row) and runs gltf-transform.

* Dropped from v1: super-LOD hierarchy, interior room systems, fragment archetypes, light extensions, tint palettes, a skinned clothing system.

### 3.7 Saves

* **Autosave** to localStorage under the key `gte:<spaceSlug>:save:v<N>` every 60 seconds, plus on entering the safehouse

* **Export/import:** "Save to file" downloads `grand-theft-every-save.json`, and "Load from file" uses a file picker

* **Schema** carries a version number, with migration functions. A corrupted save falls back to the last good copy, and the game tells the player.

* **Saved:** position, cash, owned vehicles + their customisation, weapons + ammo, safehouse tier, range high scores, settings, play time, stats

* **Not saved:** the active heat level and active jobs

### 3.8 Phase 1 exit criteria

* Empty city boots on WebGPU and on forced WebGL2

* Debug harness, smoke test, autotest runner, input layer, save/export/import, settings and the presets switch all work

* Published to Commons; the share link is posted in the Slack thread only (never in the repo or changelog)

***

## 4. Rendering, performance and graphics presets

### 4.1 Look

* Neon Miami at night and golden hour, pastel art-deco by day

* Palette: hot pink, cyan, sunset orange, palm green, deep blue

* PBR materials from ambientCG/Poly Haven, HDRI skies (Poly Haven), filmic tone mapping (AgX/ACES), LUT colour grade

### 4.2 Presets

| Preset | Target               | Resolution scale | Shadows            | Effects                                      |
| :----- | :------------------- | :--------------- | :----------------- | :------------------------------------------- |
| Low    | Any laptop, WebGL2   | 0.7              | One cascade, 1K    | FXAA, no post                                |
| Medium | MacBook Air, 60fps   | 0.85             | Two cascades, 2K   | TAA, bloom, fog, AO                          |
| High   | M-Pro / gaming PC    | 1.0              | Three cascades, 2K | Medium plus SSR on wet roads, god rays       |
| Ultra  | M-Max / high-end GPU | 1.0              | Three cascades, 4K | High plus SSGI (bounce light): the "RT look" |

* **Auto:** on first launch, run a hidden benchmark **after boot settles** (shaders compiled, no streaming) and pick the highest preset that measured at least 58 fps (or the display's refresh rate, if lower) **at that preset**, stepping up from Medium. Never extrapolate from one preset through cost ratios: frame rate is capped by the display, so a ratio can never reach High or Ultra. Re-run it when the version or GPU changes, and from Settings ("Re-detect"). Log `[render] auto preset` with the measured numbers.

* **Dynamic resolution** keeps the target frame rate

### 4.3 Performance techniques

* City streamed in chunks (e.g. 200 m) with LODs

* Instanced/BatchedMesh for buildings, props, palms, lamps, peds and parked cars

* Frustum and distance culling

* Billboard impostors for far buildings

* Limit shadow-casting lights (neon uses emissive + bloom, not real lights)

* **Real light budget:** ≤ 8 dynamic lights near the player, the rest are fake (emissive)

* **Physics budget:** ≤ 3 ms per frame. Sleep distant bodies. Only cars near the player get full raycast-vehicle physics; distant traffic is kinematic on the lane graph.

### 4.4 Day/night and weather (timecycle model from weather-study, MIT)

* **Timecycle:** a typed `WeatherDataset` in `/src/data`, not XML.

  * Each weather preset has keyframes over 24 hours: sun/sky colours, exposure, fog, cloud cover, wind, wetness, neon intensity

  * Values are eased between keyframes, with a modifier stack on top (e.g. interiors, tunnels, the safehouse)

  * Regions: GLOBAL plus URBAN (downtown gets more haze and neon bloom)

* **24-minute day.** The sun, moon, sky, exposure, street lamps and neon all switch on at dusk.

* **Weather states:** clear, cloudy, rain, storm. Weather blends smoothly over 20-60 seconds.

* **Rain:** wet roads (roughness down, SSR on High+), neon reflections, rain streaks that stop under cover, puddles

* **Storm:** lightning that lights the clouds and the water, thunder delayed by distance

* **Sky:** Poly Haven HDRIs per time band (night ones with stars), blended by the timecycle, plus three.js SkyMesh for the sun

* **Clouds:** vendored volumetric clouds from natural-disasters or ProceduralTerrains (both MIT, brief §7) on High/Ultra; a cloud layer texture on Low/Medium. Don't write our own raymarcher.

* Keep weather-study's timecycle data model (above). Don't port its renderer.

### 4.5 Photo mode

* Pauses the game

* Free camera within 30 m of the player

* FOV, exposure, depth of field, filter (LUT) and time-of-day sliders, plus "hide HUD"

* Saves a PNG

### 4.6 Water

* **From libraries, not custom:** three-stylized-water on Low/Medium; poseidon or web-ocean-3d FFT ocean on High/Ultra (all MIT, brief §7), including shoreline foam

* The player can't swim: deep water means WASTED after a few seconds. A swimming system is out of scope.

### 4.7 Storage namespace

* All localStorage keys start with `gte:<spaceSlug>:` because the origin is shared with other Commons spaces

### 4.8 Loading

* Title screen with a progress bar per boot step, time elapsed + estimated time left + current step name, `[boot]` console logs per step

* A watchdog names a stuck step and restarts on WebGL by itself

* Stream districts after the first one, without a second loading screen

### 4.9 Benchmark

* `&bench` drives a fixed 60-second route at a fixed time of day

* Reports average and 1% low FPS, plus frame time per pass

* Shows a "copy results" button so Oliver can paste them back

***

## 5. Gameplay systems (numbers are starting values, tune in `/src/data`)

### 5.1 World

* **City core:** about 3 × 3 km, so a corner-to-corner drive takes about 5 minutes with traffic. An autotest drive logs the time (roughly 4 to 7 minutes is fine); it doesn't gate a release. Oliver judges size by feel.

* **Districts:**

  * *Ocean Drive Strip:* beach, art-deco hotels, neon

  * *Downtown:* towers, glass

  * *Little Havana-style quarter:* original name, low-rise, murals

  * *Port & Docks:* containers, cranes

  * *Residential canals:* safehouse area

  * *Causeway to the Keys*

* **Outskirts:** endless procedural roads, swamp, highway and gas stations beyond the core, streamed and seeded by chunk coordinates

* **Roads:** lanes, sidewalks, junctions with traffic lights, lane markings, highway on-ramps (citygen approach)

* **Props:** palms, lamps, hydrants, benches, bins, parked cars. Breakable props (lamps, hydrants, fences) use physics.

### 5.2 Player (on foot)

* Rapier KinematicCharacterController with capsule, slope limit 45°, step 0.35 m, snap-to-ground

* **Speeds:** walk 1.8 m/s, run 5 m/s, sprint 7.5 m/s (stamina 8 seconds)

* Jump 1.2 m. Fall damage above 6 m.

* **Character models:** player from Quaternius Universal Base Characters; peds, cops and SWAT from Microsoft Rocketbox (MIT, 115 rigged avatars, converted to glTF with headless Blender) or Quaternius bases. Variety = picking avatars + tint, not a clothing system.

* **Animation:** Quaternius Universal Base Characters + Universal Animation Library 1 and 2 (UAL 2 adds 130+ moves: armed and melee combos, parkour; brief §10): idle, walk, run, sprint, jump, fall, land, aim, shoot, reload, melee, enter/exit car, hit, death

* One playable character with selectable outfits from the safehouse

### 5.3 Camera

* **Third person** over the shoulder, with collision via BVH raycast, soft follow and a sprint FOV bump

* **Aiming:** tighter offset, FOV 55

* **In vehicle:** chase camera, plus a first-person interior view (`V`)

* Camera shake on impacts and explosions, with a reduced-motion setting

### 5.4 Vehicles

* Rapier DynamicRayCastVehicleController per car: 4 wheels, suspension, arcade grip

* **Drift:** the handbrake lowers rear grip. Arcade assist: auto-countersteer and anti-flip with upright recovery.

* **Models:** real files, not code-built. Grounded look first: BlenderKit free cars, then Kenney Car Kit, Quaternius cars, Grab3D, 3DAssets.dev, Poly Haven, all found through 3D Asset Server (brief §10).

* **Data per model:** a handling record (mass, power, grip, brake, suspension, top speed), a spawn config with a weighted paint-colour list (district/time aware), a mod-kit parts list for the garage, and damage parts (bumpers, doors, hood). All values are original.

* **Classes v1** (all original designs/names):

| Class          | Notes                             |
| :------------- | :-------------------------------- |
| Compact        |                                   |
| Sedan          |                                   |
| Muscle         |                                   |
| Sports         |                                   |
| Supercar       |                                   |
| SUV            |                                   |
| Pickup         |                                   |
| Taxi           |                                   |
| Police cruiser |                                   |
| Motorbike      | Lean steering, crash ejects rider |

* **Boats** (speedboat, jet ski) only after all of §5 is done (Phase 6)

* **Damage:** health per car. Visible states: scratches and dents (material wear), dense smoke, fire, then explosion after 5 seconds. No detachable parts: damage doesn't need to be realistic.

* **Enter/exit:** walk to a door and press interact. An occupied car means a carjack animation and the driver flees. Locked parked cars take a 1-second break-in with an alarm.

* **Radio** plays while in a car (§5.12)

* **Respawn:** a stuck car can be reset (it costs heat-free time)

### 5.5 Traffic & pedestrians

* **Traffic:** cars on the lane graph with car-following, traffic lights, lane changes and honking. Kinematic when far away, physical when near or hit.

* **Traffic models are reused, not invented:** port the IDM car-following and MOBIL lane-change models from movsim/traffic-simulation-de (GPL-3.0, plain JS, fits our GPL repo; keep its notice) into the TypeScript batch sim. Our code only maps them onto the city's lane graph, lights and spawning: no browser traffic library does that part for a game.

* **Density by district and time of day.** Caps: 40 moving cars and 60 peds near the player on Medium.

* **Peds:** instanced, wander sidewalks, cross at crossings

* **Ped states:** idle, walk, flee, cower, call police, fight back (some), ragdoll when hit, get up

* **Ragdoll:** Rapier bodies with joints for the key bones (mattvb91/rapierjs-ragdoll pattern). When the body settles, fade into a get-up animation. No physics-to-animation blending.

### 5.6 Combat

* Hitscan via BVH raycasts (grenades use physics)

* Tracers, muzzle flash, impact decals and particles, light blood (no gore, no dismemberment)

* **Weapons:**

| Weapon  | Damage           | Rate (/s) | Magazine  | Range (m) | Price ($) |
| :------ | :--------------- | :-------- | :-------- | :-------- | :-------- |
| Bat     | 35               | 1.5       | n/a       | 2         | 100       |
| Pistol  | 25               | 4         | 12        | 50        | 500       |
| SMG     | 15               | 12        | 30        | 40        | 2,500     |
| Shotgun | 8×10 pellets     | 1         | 6         | 20        | 3,500     |
| Rifle   | 30               | 8         | 30        | 120       | 6,000     |
| Grenade | 150 (5 m radius) | n/a       | 5 carried | thrown    | 300 each  |

* Headshots deal 2× damage

* Soft lock-on for gamepad aim assist

* A weapon wheel (hold Q / LB) slows time to 30%

* **Slow-motion aim** (GTA 6-style ability): a meter fills on kills, and activating it slows time to 40% for 4 seconds. This is the one "extra" mechanic and it's part of the spec.

### 5.7 Health & WASTED

* Health 100, armour 0 to 100 (bought or found). Health regenerates to 50 if no damage is taken for 6 seconds.

* **On death:** slow-motion, desaturate, a big **WASTED** title, then respawn at the nearest hospital and lose 10% of cash (max $5,000)

* **On arrest (BUSTED):** respawn at the police station, lose 10% of cash and all weapons except the bat

### 5.8 Heat (5 stars)

* **Crimes add heat:**

| Crime                | Heat |
| :------------------- | :--- |
| Assault              | +5   |
| Car theft (seen)     | +10  |
| Shooting near people | +15  |
| Killing a ped        | +20  |
| Hitting a cop        | +30  |
| Killing a cop        | +60  |

* **Stars** at 20/50/90/140/200 heat

* **Response per star:** 1 star is one cruiser and foot cops. 2 stars adds more cruisers. 3 stars means cruisers ram and use roadblocks. 4 stars adds SWAT vans. 5 stars adds a helicopter with a spotlight (the helicopter is rendered + AI, not player-flyable).

* **Cooling down:** heat drains only after 4 seconds with no officer line of sight. The minimap shows the search area. Losing all stars takes 20 to 40 seconds out of sight, longer at higher stars.

* **Respray shop** (drive-in marker) clears 1 to 3 stars if no cop sees you enter. Costs $500.

### 5.9 Economy

* Starting cash $500

* **Income:**

  * Selling a stolen car at the chop shop pays 5 to 25% of the car's value, minus damage

  * Side jobs (§5.10)

  * Robbing stores: a hold-up at gunpoint takes 10 seconds and pays $300 to $1,500 for +40 heat

* **Spending:** weapons + ammo (gun store marker), armour, respray, car purchases/customisation (safehouse), safehouse tiers

### 5.10 Side jobs (no story missions)

* **Starting a job:** coloured markers on the map. Driving or walking into one starts it with a **Cora brief**: an email-style card summarising the target, pay and tips (no accept screen, no phone). Esc/B cancels.

* **Job types v1:**

  1. *Theft order:* steal a specific car class, deliver it under 25% damage. Pays $2,000 to $8,000.
  2. *Street race:* checkpoint race vs 3 AI. Pays $1,000 to $5,000 by position.
  3. *Robbery:* a store or armoured van, then lose the heat to get paid. Pays $3,000 to $12,000.
  4. *Getaway:* starts with 3 stars, reach the drop-off. Pays $4,000.
  5. *Hit:* take out an armed target with guards. Pays $5,000.

* **Rules:** failing costs nothing but time. Jobs refresh every in-game day, with 6 to 10 markers on the map at once.

### 5.11 Safehouse (one, three tiers)

* **Location:** a canal-front house in the residential district. The interior is a separate scene with a loading fade.

* **Tiers:**

| Tier | Price         | Garage                    | Unlocks                               |
| :--- | :------------ | :------------------------ | :------------------------------------ |
| 1    | Starting home | 2 cars                    | Range (pistol lane only)              |
| 2    | $25,000       | 4 cars                    | Full range                            |
| 3    | $100,000      | 8 cars, showroom lighting | Range challenge mode, outfit wardrobe |

* **Garage:** store any car you drive in, and buy cars from a catalogue (delivered to the garage)

* **Customisation** (applied live on a turntable):

  * Paint (primary/secondary, metallic/matte/pearl)

  * Wheels (8 designs)

  * Window tint (4 levels)

  * Performance (engine, brakes, suspension, tyres, 3 levels each)

  * Neon underglow

* **Shooting range** (basement, large):

  * At least 6 lanes, 50 m long, plus a 100 m rifle lane and a grenade pit

  * Pop-up targets

  * Free practice with infinite ammo, using any owned weapon

  * **Challenges:** timed runs per weapon (e.g. "Pistol: 20 targets"), scored on time + accuracy + headshots, with bronze/silver/gold medals

  * **High scores:** top 10 per challenge stored locally

  * **"Share score":** renders a 1200×630 PNG card (game logo, challenge, score, medal, date, player tag) and downloads it for posting in the community group. There is no online leaderboard.

### 5.12 Audio

* **Radio** (in cars only): 4 stations, music from files (brief §5: FreePD CC0, ccMixter CC-BY, itch CC0 synthwave), each with a short station jingle

  * *Neon FM:* synthwave

  * *Calor 98:* reggaeton / Latin

  * *Bassline:* Latin trap / electronic

  * *Every FM:* talk/music station: a DJ reading AI-news-style bits and ad breaks for Every products (§5.14). v1: text captions over music beds. Text-to-speech voice is a Later item. No real staff voices.

  * **Sources:** files only. Tone.js is for adaptive music layering (the Kinema pattern), not for generating tracks.

  * Next/previous station, plus a radio-off option

* **On foot:** district ambience (waves, traffic, crowds, nightlife), not music

* **SFX:** engine loops pitched by RPM, tyre squeal, crashes, glass, gunfire per weapon (with distance attenuation), footsteps by surface, UI clicks, police sirens with Doppler. All from files: Free Firearm Sound Library (CC0), Freesound CC0/CC-BY via Openverse, Kenney impact sounds, Meta Oculus footsteps (mapped to our surface categories). No synthesised SFX.

* **Mixer:** master, music, SFX, ambience sliders. Ducking during the WASTED screen.

### 5.13 UI

* **HUD** (fades after 5 seconds idle):

  * Health/armour arc

  * Cash

  * Heat stars

  * Minimap (rotating, job markers, GPS route)

  * Weapon + ammo

  * Speed in vehicles

* **Map overlay** (M):

  * Full-screen map with districts, markers (jobs, safehouse, shops, chop shop, respray, hospital)

  * Click or cursor to set a waypoint, and the GPS route follows on the minimap

  * Tabs: Map / Save & Load / Settings / Stats / Daily Jobs / Credits

* **Pause:** resume, map, settings, controls, save/load, credits, quit to title

* **Title:** Continue / New Game / Load from File / Settings / Credits

* Typography and colours are original: neon gradient logo, no GTA fonts

***

### 5.14 Community & Every features (no server needed)

* **Challenge links:**

  * After a range challenge or race, "Challenge a friend" builds a URL: `?challenge=<base64url JSON {type,id,seed,score,time,tag,version}>` + a checksum

  * Opening it loads straight into that exact challenge with the score to beat on screen. The result screen offers "Send back" (a new link).

  * Keep it under 300 characters. Reject a bad checksum or version politely.

* **Daily jobs:** the job board is seeded by the UTC date, so everyone gets the same 6-10 jobs that day. Show a "Daily" badge and the best local run per daily job.

* **What's new:** `version.json` + `CHANGELOG.md` bundled. On boot, if the version changed since the last visit (stored locally), show a short "What's new" card.

* **Every tie-ins** (all behind `EVERY_BRANDING`):

  * *Cora briefs:* job intro cards styled as Cora email summaries (§5.10)

  * *Billboards & storefronts:* ads for Cora, Spiral, Sparkle and Monologue across the city, drawn to canvas

  * *Every FM:* radio station (§5.12)

  * *Spiral news ticker:* a headline ticker (title screen, safehouse TV, occasional HUD toast) writing generated headlines about the player's exploits from templates + stats (e.g. "Supercar stolen on Ocean Drive, police baffled")

  * *Every HQ:* landmark tower downtown with a rooftop sign. Exterior only.

## 6. Content list

* **Cars:** 10 classes (§5.4) with 2 to 3 variants each from public car models (BlenderKit, Kenney, Quaternius, Grab3D; brief §10), re-materialed in the city palette

* **Characters:** player from Quaternius Universal Base Characters (6 bodies, 20 hairstyles); about 12 ped variants, cops and SWAT from Microsoft Rocketbox or Quaternius bases, picked + tinted. All found through the 3D Asset Server first.

* **Buildings and structures:** assembled from modular kits (Quaternius Downtown City MegaKit, re-materialed since its style is Boston/NYC; Kenney City Kits; Quaternius Modular Street Pack; other kits found through the 3D Asset Server), with Poly Haven / ambientCG materials. The generator only chooses and places kit pieces per zone; it does not model buildings in code. Physical areas (plazas, piers, parking, kerbs, stairs) also come from kits. Plus CC0 props. Several hand-placed landmarks: a pier, a lighthouse on the causeway, a stadium silhouette.

* **Shops** (all drive-in markers): gun store, chop shop, respray, hospital, police station, car dealer (catalogue in the safehouse), and 4 convenience stores to rob

***

## 7. Build phases (sequential; each ends with a published, playable build + changelog entry)

| Phase | Version | Status | Delivers |
| :---- | :------ | :----- | :------- |
| 1. Foundations | 0.1.0 | done | §3 complete + empty seeded city + presets + debug harness + saves + What's new |
| 2. Player & driving | 0.2.0 | done | On-foot controller, camera, animations, one car class fully tuned, enter/exit, first-person car view, bench |
| 3. Living city | 0.3.0 | done | All districts, props, day/night, weather, traffic + peds (TypeScript sim), ragdoll, all car classes + bike, damage, Every HQ + billboards |
| 4. Crime | 0.4.0 | done | Weapons, combat, health/WASTED/BUSTED, 5-star heat + police AI, respray, store robberies |
| 5. Progression | 0.5.0 | done | Economy, jobs (5 types) + Cora briefs + daily jobs, map overlay + GPS, safehouse tiers, garage + customisation, shooting range + share score + challenge links |
| Playtest fixes A | 0.6.0 | done | Loading progress + watchdog, Esc navigation, control schemes, tutorial, car-entry launch fix, black-cars fix, dev logs |
| Playtest fixes B | 0.6.1 (patch) | next | Oliver's 2026-12-04 playtest bugs: see the plan in docs/plans |
| 3a. Vertical slice | 0.7.0 (minor) | after 0.6.1 | **One district (Ocean Drive) at final quality before expanding:** real buildings and structures from kits with real variety, varied street widths and types, two or more real cars, real characters (Rocketbox/Quaternius), real SFX, HDRI sky with stars at night, water, post + LUT, on Medium at 60 fps. Audio and post work move here from Phase 6. |
| 3b. UI system | 0.8.0 (minor) | | Shared UI components for title, pause, settings, map, HUD; settings live only in Settings; map rework; dev-log toggle in Settings; NPCs drop small cash |
| 3c. City rollout | 0.9.0 (minor) | | Slice quality across every district: kit buildings, street hierarchy, props, characters |
| 6. Polish | 1.0.0 (major) | | Radio incl. Every FM, Spiral news ticker, photo mode, performance pass on all presets, credits, bug bash, missing-assets list empty. Then boats if all acceptance tests pass. |

**Inside each phase, work in this order:**

1. Data tables
2. Core logic with unit tests
3. Integration into the game
4. Autotest
5. Visual check (screenshots)
6. Perf check
7. Publish

**Don't start the next phase while the current one has a failing acceptance test or console error.**

**After each phase**, post to the thread:

* The Commons link

* What's new, in a few bullets

* Screenshots

* Known bugs

* One or two things Oliver should playtest by hand (gamepad, feel, real Mac FPS)

***

## 8. Acceptance tests (autotests unless marked "human")

* **Boot:** no console errors on WebGPU and on forced WebGL2. The title screen shows in under 15 seconds (headless, local).

* **City:** the same seed gives an identical road graph hash. The graph is connected. The corner-to-corner drive time is logged, not gating.

* **Controls:**

  * Every action fires from a keyboard event and from a mocked gamepad

  * Prompts switch with the last device

  * *Human:* real gamepad feel

* **Driving:** the car accelerates, brakes, reverses and drifts. Flip recovery works. No tunnelling through buildings at 200 km/h (raycast check).

* **Combat:**

  * Each weapon damages a target dummy by its table value

  * Headshot ×2

  * Reload works

  * The grenade's radius falloff is correct

* **Heat:** each crime adds its heat value. Stars match the thresholds. Heat drains only after 4 seconds out of line of sight. Respray clears stars.

* **Death/arrest:** WASTED and BUSTED apply the right cash loss and respawn points

* **Jobs:** each job type can be started by marker, completed and failed, and pays its range

* **Safehouse:**

  * Buying tiers unlocks the right features

  * Garage stores and retrieves cars with their customisation

  * Range challenges record high scores

  * Share card PNG downloads

* **Saves:**

  * Autosave + reload restores state

  * Export, clear storage, import restores state

  * A corrupt save recovers

* **Performance:**

  * The bench runs and reports numbers

  * Draw calls < 1,500 on Medium in downtown at night

  * *Human:* MacBook Air 60fps on Medium

***

* **Community & Every:**

  * A challenge link round-trips (create, open, beat, send back), and a tampered link is rejected

  * Two clients on the same date get identical daily jobs

  * The "What's new" card shows once per version

  * `EVERY_BRANDING=false` removes every Every name/logo

* **Asset guardrail (missing-assets list):** a test lists every car class, weapon, ped variant and building/structure type in `/src/data` that has no glTF model in the asset manifest, and every shipped asset with no `ASSETS.md` row. From Phase 2 to 0.9 it **reports a tracked list** (printed by the test and kept in docs/PROGRESS.md) and does not fail. A placeholder is allowed if its data entry carries `placeholder: true` and a target phase; the test fails only when that phase has passed. At v1.0 any entry fails the build.

## 9. Publishing

* **Hosting is Commons only** (not GitHub Pages). The repo oliver-mee/grandtheftevery is public: never commit tokenized Proof or Commons links.

* **One Commons space:** "Grand Theft Every". Enable sharing **once**, store the URL in agent memory and the Slack thread only (never in the repo, changelog or `version.json`), and never rotate it unless Oliver asks.

* **Upload:** `index.html`, `game.js`, `version.json`, `CHANGELOG.md`, `ASSETS.md` and the hashed assets folder

* **Version check:** a version number on the title screen, plus `version.json` so players see "new version available, refresh"

* **Verify the published URL:** run the smoke test against the live link before announcing it

***

## 10. Risks & mitigations

* **WebGPU bugs on Safari:** the WebGL2 path must be first-class. Test both every phase.

* **Code licences:** MIT, Apache-2.0, BSD, MPL-2.0, LGPL and GPL code may be reused with its notice. The repo is GPL-3.0, so GPL code fits (Apache-2.0 and MIT are compatible with it). **Never copy code or data from GTA reverse-engineering repos** or anything derived from Rockstar files (firtoz/leonida-unfolded, GTA6-Asset-Info, Lilpez etc.): that is a DMCA risk, not a licence one. Patterns only.

* **Asset licences:** no asset gets in without an `ASSETS.md` row. If unsure, leave it out. GPL-3.0 covers the code only: each asset keeps its own licence. BY-SA assets stay BY-SA when modified. BY-NC assets mean the game can never be sold. No ND assets.

* **Names:** rename any asset whose source name echoes a GTA vehicle, weapon or place (e.g. Phoenix, Stallion). Skip any model that directly copies a GTA design.

* **Scope creep:** anything not in this doc goes into a "Later" list in PROGRESS.md, not the build

* **Performance on Air:** profile every phase. Cut post-effects before cutting gameplay.

* **Download size:** respect the §3.6 budgets. Stream districts.

* **Every branding:** get an OK from the Every team before launch. `EVERY_BRANDING` swaps to invented brands in one change.

***

## 11. Out of scope (v1)

* Any server/backend (Commons is static hosting): no online leaderboards, accounts or multiplayer. Laravel Rust and other server frameworks don't apply.

* Multiplayer and online leaderboards

* Story missions, a second character

* Touch/mobile

* Swimming, flyable helicopter/planes

* Phone UI

* Real brands, Rockstar IP

***

## 12. Review decisions (2026-12-04)

Oliver's calls on the combative PRD review, applied in this revision:

1. Asset guardrail becomes a tracked missing-assets list; fails only at v1.0 (§8): **yes, applied**
2. Drop the Rust `gte-sim` crate for v1, TypeScript only (§3.1, §3.2, §7, §9, §10): **yes, applied**
3. Cut §3.6b to one glTF per asset + JSON placements per chunk + three.js LOD + navcat: **yes, applied**
4. Insert a one-district vertical slice as the next phase (§7, Phase 3a): **yes, applied**
5. WebGL2 default until WebGPU passes on his Mac: **no**. WebGPU stays the default (works on his Mac, Ultra about 92 fps). The auto preset bug is a 0.6.1 fix instead.
6. 3D Asset Server first for every asset; Rocketbox/Quaternius base characters; MegaKit and other kits for buildings: **yes, applied** (§0, §3.6, §5.2, §6)

Also applied: review item 2 (the Commons share link never goes in the repo or changelog), item 7 (reuse beats "nothing outside this doc"), item 8 (corrected reuse sources; leonida and Kinema code usable), items 9 and 10 (follow from decision 6), item 18 (repo is the source of truth), item 21 (v0.6.0 features now listed in §3.5 and §4.8). Kiln added as the fallback model generator.

**Second round (2026-12-04, evening):**

* 11 Sky, clouds and water from libraries: **yes, applied** (§4.4, §4.6)
* 12 SFX and music from files: **yes, applied** (§5.12)
* 16 error allowlist + 1-minute smoke, 17 drive time logged, 19 re-test facts, 20 licence scope, 22 renames, 23 measured budget: **yes, applied** (§0, §1, §3.4, §3.6, §5.1, §8, §10; Oliver left these to the agent)
* Question 7 (Sketchfab): **closed**. No Sketchfab; assets come through the 3D Asset Server.

* 13 Remove Yuka; navcat for people on foot; traffic reuses movsim's IDM + MOBIL models: **yes, applied** (§3.1, §5.5)
* 14 Ragdoll fades into a get-up animation (normal game practice): **yes, applied** (§5.5)
* 15 Damage is scratches, dents, dense smoke, fire and explosion; no detachable parts or debris: **yes, applied** (§5.4)

All review items are now decided.

