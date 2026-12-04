# Changelog

## 0.6.1 (Oliver's 2026-12-04 playtest fixes, patch)
- Auto preset: measured after boot settles (no long frames for 1.5 s), at each candidate preset, stepping up from Medium while the preset holds min(58, refresh - 2) fps average with a 95th-percentile frame inside 80% of that. The old 5 s run at Medium with cost ratios could never pick High or Ultra on a 60 Hz screen. Re-runs on a new version or GPU adapter, and from Settings > Graphics > Re-detect. Every step is logged as [render] auto preset.
- Dynamic resolution ignores a flat browser cap (for example Chrome energy saver at 30 fps) instead of dropping to x0.60.
- Character jitter: the player stalled for one physics step every 2-4 m. Root cause: the grounded player pushed down into the floor at 2 m/s, Rapier's character controller reported a toi=0 floor hit and zeroed the whole move. Grounded now means no downward push (snap-to-ground keeps the feet down). The walk/run clip now follows the input, not the per-step speed, so a hitch can't flip the animation. Pedestrians and traffic cars are drawn interpolated between fixed steps (they jumped every other frame at 120 Hz).
- Minimap: heading-up in the car (it was rotating the wrong way) and on foot, refreshed at 30 Hz; the arrow shows the way you or the car face.
- Bat: no aim camera, crosshair or aim pose with a melee weapon.
- Police: cops carry a pistol (1-2 stars), SMG (3-4) or rifle (5, and SWAT) in the hand, and only firearms shoot. Root cause of the bats: the player and the pedestrian template shared one glTF scene, so every cop cloned the player's held bat.
- Map overlay: fills its window, no scrollbar; the canvas is sized to the space left at screen resolution; wheel and pinch over the map never zoom the page; touchpad deltas are scaled and clamped (a mouse notch still zooms about 15%).
- Cars on top: a parked car is never spawned into occupied space (a crashed car or the player); parked cars near your car become real while you drive, so crashes hit a real car instead of passing through; untouched ones go back to being scenery when you leave.
- Narrow streets (stopgap until street types in 0.7.0): parked cars on one side only, flush with the kerb, and both traffic lanes shift away with a 0.25 m gap.
- Marker rings render both faces (visible from inside).
- SSGI on Ultra uses the GI output (getGINode) and is on again on WebGPU; the TSL rename warnings are gone (packNormalToRGB / unpackRGBToNormal).
- Dev logs: every channel on in every build including Commons, listed at boot; [asset] now logs each model load.
- Removed the unused Yuka dependency.
- Tests: 9 new unit tests (auto preset picker at 60/120 Hz, browser cap, minimap maths, map wheel zoom) and 11 new in-game autotests (smooth motion at a simulated 120 Hz, auto preset fast clock, minimap heading-up, bat no aim, police no bats, map window, no cars on top, narrow-street parking, double-sided markers, Ultra effects all on, and no_system_errors, which runs last and fails if any system threw during the run).

## 0.6.0 (Oliver's v0.5 playtest fixes)
- Loading: the bar moves through every boot step (no more 35% to 85% jump), with "0:12 elapsed · ~0:08 left" and the current step under it. The ETA learns from the last boot on this device.
- Loading can't hang any more. Every step has a watchdog: a stuck step is named on screen and in the console; on WebGPU the game restarts on WebGL by itself (or right away with "Retry with WebGL") and Auto stays on WebGL on that device until you pick WebGPU in Settings. Shader precompile no longer blocks loading at all (most likely cause of the Mac hang: on a real GPU the precompile could stall; whatever is left now compiles while you play).
- Esc pauses and resumes, and goes back exactly one level in Settings, sub-menus, the map, rebind capture and the What's New card. Esc / B back, Enter / A forward, D-pad moves focus. The browser's first Esc (which only releases the mouse) still pauses and can't double-toggle.
- Control schemes in Settings > Controls: Keyboard & touchpad (default: look with one finger or the arrow keys, two-finger swipe orbits, hold E to aim, click or J to fire, X / Z to cycle weapons, no right-drag or wheel needed), Mouse & keyboard, Gamepad. Auto picks Gamepad when you use a pad and Mouse & keyboard when it sees mouse-wheel notches; a picked scheme persists and overrides auto. Rebinding per scheme (including gamepad buttons); prompts follow the active scheme.
- Controls tutorial on first play for the active scheme (move, camera, sprint, jump, enter, drive, exit, aim/shoot, map, pause), context-triggered, skip with Backspace or the pause menu, replay from Settings > Controls or the pause menu.
- Car entry bug: pressing F from the wrong side moved the player's (immovable) collision capsule straight through the car to the driver door, which flung the car 20-40 m and wrecked it. You now walk round to the driver door from any side, and the capsule ignores cars while you get in. New cars also spawn with their wheels on the ground (no drop damage).
- Cars going black up close (WebGL, Mac): the HDR image is now sanitised before post-processing and the clear-coat / glass get a roughness floor, so a near-mirror highlight can't overflow into Inf/NaN and spread black through bloom, AO and TAA. Likely cause, not yet confirmed on a real Mac.
- Key presses tapped on a frame without a physics step (120 Hz screens) were lost; presses are now held until the simulation sees them.
- Plaza by the spawn: framed by mid-rise offices, with a fountain, tree-lined paths, planters with palms, kiosks with a café terrace, a bandstand, food trucks, benches and lamps (instanced, about 12 extra draw calls).
- Dev logs on by default: [boot] per step with duration, %, backend + adapter, preset, files and MB; slow-step warnings over 3 s; [perf] every 10 s (fps, 1% low, long frames over 50 ms with cause); [shader], [fx], [gpu] (device lost / uncaptured errors), [physics] (NaN, launches, teleports, contained), [asset], [error] with context. Add ?quiet to mute [perf].
- Fixes: God rays crashed when the preset changed (shadow map not ready yet).
- Fixes: cars knocked over street lamps they never touched (anything within 2.3 m of the car's centre broke), littering roads with debris; now only props the car body reaches break.
- Tests: the corner-to-corner drive (PRD 4.5-5.5 min) is measured on empty roads, where it is repeatable (4.1 min, a little under target); a second test drives the same route through traffic and only has to get across the city. The test driver now rejoins its route after being knocked off it.
- Tests: 7 new unit tests (boot progress/ETA, watchdog, wheel detection, settings migration) and 6 new in-game autotests (enter 10 cars, close-up render, Esc navigation, control schemes, tutorial, boot progress), plus a watchdog check in the smoke runner.

## 0.5.0 (phase 5: progression)
- Job board seeded by the UTC date (6-10 markers, identical for everyone on the same day, Daily badge, best local time per daily job); finished jobs come back next in-game day.
- Five job types, each started by walking or driving into its marker with a Cora brief card (Esc / B cancels): theft order (deliver the requested car under 25% damage, $2,000-8,000), street race (checkpoint race vs 3 AI, $5,000/3,000/2,000/1,000 by position), robbery (hold up a store then lose the heat, $3,000-12,000), getaway (starts at 3 stars, reach the drop-off, $4,000), hit (armed target + guards, $5,000). Failing costs nothing.
- Chop shop on the port: stolen cars pay 5-25% of value, scaled by damage.
- Map overlay (M): districts, roads, every marker, click to set a waypoint, GPS route on the minimap; tabs Map / Save & Load / Settings / Stats / Daily Jobs / Credits. Pause menu gained Map.
- Safehouse on the Canal Isles: interior is a separate scene with a loading fade; living room (computer for tiers + car catalogue, bed to save, wardrobe at tier 3), garage (2/4/8 cars), basement range. Drive a car into the garage door to store it; drive stored cars out.
- Customisation on a turntable, applied live: primary/secondary paint, metallic/matte/pearl, 8 wheel designs, 4 tint levels, engine/brakes/suspension/tyres (3 levels each, real handling changes), neon underglow.
- Range: 6 lanes x 50 m + 100 m rifle lane + grenade pit, pop-up targets, free practice with infinite ammo (pistol lane only at tier 1), five timed challenges with bronze/silver/gold, top-10 scores per challenge, 1200x630 share-score PNG, challenge links (<300 chars, checksummed; opening one loads straight into the challenge with the score to beat; Send back makes a new link).
- Save: garage cars keep their customisation; range scores and stats persist.
- PRD notes: the range, garage and house are reached through interior markers (teleport between rooms) rather than modelled stairs; race challenge links show the time to beat but don't auto-start the race.

## 0.4.0 (phase 4: crime)
- Weapons as data (bat 35, pistol 25, SMG 15, shotgun 8x10, rifle 30, grenade 150 / 5 m): hitscan through the crosshair against the static BVH, peds, cops, vehicles; headshots x2; reloads; bat melee cone; physics grenades with a 2.5 s fuse and linear damage falloff.
- Tracers, muzzle flash light, impact decals and sparks, light blood (no gore).
- Weapon wheel (hold Q / LB) slows time to 30%; slow-motion aim (C / D-pad left) at 40% for 4 s once three kills fill the meter; gamepad soft lock-on (9 degree cone).
- Health 100 + armour 100 (armour absorbs first), regen to 50 after 6 s without damage.
- WASTED: slow-motion, greyscale, big title, respawn at the nearest hospital, lose 10% cash (max $5,000). BUSTED: police station, 10% cash, weapons except the bat confiscated.
- Heat: every crime in the table (assault 5, seen car theft 10, shooting near people 15, killing a ped 20, hitting a cop 30, killing a cop 60, robbery 40), stars at 20/50/90/140/200. Drains only after 4 s without police line of sight, losing all stars takes 20-40 s.
- Police by star: foot cops + cruisers (1), more cruisers (2), ramming + roadblocks (3), SWAT vans (4), helicopter with spotlight (5). Cops chase, deploy from cars, shoot at 3+ stars or when you're armed, and arrest you if you stand still next to them.
- Places: Fresh Coat Respray (drive in unseen, $500, clears 1-3 stars), Gulf Arms gun store (weapons, ammo, armour), four stores to rob (10 s hold-up, $300-1,500, +40 heat), two hospitals, two police stations.
- HUD: health/armour arc, cash, stars (flash while you're unseen), weapon + ammo, slow-mo meter, speed, rotating minimap with roads, places, police blips and the search area. Fades after 5 s idle.
- Save schema v2 (health, armour, magazines, heat) with a migration from v1.
- PRD notes: armour price is my starting value ($250, PRD gives none). Cops on foot steer with simple obstacle sliding, no navmesh.

## 0.3.0 (phase 3: living city)
- District building grammar: setback towers with crowns (Downtown), art-deco hotels with neon fins and eyebrow ledges (Ocean Drive Strip), shops with awnings (Las Palmitas), warehouses, containers and gantry cranes (Port & Docks), houses on real canals (Canal Isles), the Keys island.
- Landmarks: Every HQ tower with rooftop sign, pier, lighthouse on the causeway, stadium silhouette. Billboards drawn on canvas for Cora, Spiral, Sparkle, Monologue plus invented local brands; EVERY_BRANDING=false swaps every Every name for invented ones.
- Props: street lamps (nearest 6 get real lights at night), palms, hydrants (spray when hit), benches, bins, traffic lights driven by the simulation, zebra crossings, parked-car filler that turns into real (mostly locked) cars when you walk up.
- Day/night + weather as data (timecycle keys, eased, modifier stack, GLOBAL/URBAN regions): 24-minute day, sun, moon, stars, clear/cloudy/rain/storm with 20-60 s blends, rain streaks that stop under roofs, wet glossy roads with puddles, lightning.
- Traffic + pedestrians on gte-sim: Rust crate compiled to WASM (wasm-bindgen) with a matching TypeScript reference; both measured at boot on the same workload and the faster is used (this build: Rust 0.026 ms/tick vs TS 0.040 ms/tick). Cars follow lanes with IDM car-following, stop at red lights, avoid the player; peds wander sidewalks, cross streets, flee or cower.
- Near the player traffic cars get kinematic colliders; when hit or carjacked they become full physical cars and the driver flees.
- Vehicles: 10 models (Pico, Coastline, Brawler, Riptide, Vanta GT, Mangrove, Gator, Coastline Cab, Bay Patrol Cruiser, Wasp 600 motorbike with lean; hard crashes throw the rider off).
- Damage: per-car health, paint loses gloss, bumpers/hood detach, smoke below 45%, fire below 18%, explosion 5 s later (pushes cars, knocks peds, hurts the player).
- Water is real: land is built from roads, blocks, beach and islands; everything else is sea, bay or canal. Deep water on foot = drown after 4 s (phase 4 turns this into WASTED; until then you're put back on the nearest street).
- Outskirts: endless procedural 200 m chunks west of the core (country roads, a highway, swamp, ponds, gas stations), seeded by chunk coordinates.
- Fixes: kinematic colliders were moved tens of metres in one step and launched cars; crash damage is now capped per impact.
- PRD notes: ped ragdoll is simplified to one tumbling physics body + fall animation, not jointed bones. Corner-to-corner drive with traffic measures 5.9 min (target 4.5-5.5); shrinking the core to 2.7 km made it slower because crashes dominate, so the core stays 3 x 3 km and the drive-time test fails only outside 4-7 min. Outskirts have no traffic yet. Volumetric clouds (High+) are not in; all presets use the sky's cloud layer.

## 0.2.0 (phase 2: player & driving)
- Player on foot: Rapier kinematic character controller (capsule, 45° slopes, 0.35 m steps, snap-to-ground), walk 1.8 / run 5 / sprint 7.5 m/s with 8 s stamina, 1.2 m jump, fall damage above 6 m (emits playerDamaged; health arrives in phase 4).
- Animated character: Quaternius Universal Animation Library mannequin (CC0), idle/walk/run/sprint/jump/fall/land/aim/shoot/reload/melee/enter/hit/death/drive clips, outfit tint hook.
- Third-person camera: over-the-shoulder, BVH collision against static world geometry (three-mesh-bvh), sprint FOV bump, aim view (FOV 55), shake with reduced-motion setting.
- Vehicle: Coastline sedan fully tuned on Rapier DynamicRayCastVehicleController (4 wheels, suspension, arcade grip), handbrake drift, auto-countersteer, anti-flip + upright recovery, CCD (no tunnelling at 200 km/h).
- Enter/exit at the driver door, locked parked cars take a 1 s break-in, chase camera + first-person car view (V / RS).
- Bench: &bench drives a fixed 60 s route at 21:00 and shows average + 1% low FPS with Copy results.
- Ground collision is now 800 m tiles: one 8 km cuboid broke the character controller's precision (player sank into the ground).
- Hashed asset manifest in the build (assets/<name>.<hash>.<ext>).
- PRD notes: cars are procedural original designs built in code (CC0 kit downloads are blocked from the build sandbox); a CC0 kit swap stays possible through the vehicle tables. Corner-to-corner drive measured at 4.53 min by the test driver (up to 90 km/h, no traffic yet); re-checked with traffic in phase 3.

## 0.1.0 (phase 1: foundations)
- Seeded city generator for Everglade Bay: road graph (lanes, speed classes, street names, causeway), districts, blocks, building massing. Same seed always builds the same, connected graph (unit + autotest).
- three.js WebGPURenderer with auto backend choice (WebGPU only on a hardware adapter, else WebGL2), manual override in settings, automatic WebGL fallback on device loss that resumes in place.
- Quality presets Low/Medium/High/Ultra with auto-pick benchmark and dynamic resolution.
- Rapier physics (single-threaded WASM), static colliders with surface categories.
- Core: fixed 60 Hz loop, typed event bus, system registry with dependency order and fault isolation, single serialisable state.
- Debug harness: window.__game, URL params (systems, actions, autotest, perf, seed, preset, notitle, view), F3 overlay with Copy view.
- Input: action map, keyboard/mouse + standard gamepad, prompt glyphs follow last device, key rebinding, rumble hook.
- Saves: namespaced autosave every 60 s, save/load file, versioned schema with migrations, corrupt-save recovery.
- Title screen with progress bar, pause menu, settings, credits, What's new card, new-version notice.
- PRD conflicts/notes: Medium/High presets currently ship bloom + FXAA only; TAA, AO, SSR, god rays and SSGI are scheduled for the phase 6 performance pass.
