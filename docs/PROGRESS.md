# Progress (per system: works / known bugs / how to test)

This repository is the source of record from v0.5.0 on.

## Current state (resume here)
- Released line: v0.6.0 = Step A (Oliver's v0.5 playtest fixes). Next: Phase 6 per PRD §7 (audio/radio incl. Every FM, Spiral ticker, photo mode, perf pass on all presets, UI polish, credits, bug bash; boats only if everything else passes), shipping as further minors, ending at v1.0.0.
- Source of record: GitHub repo (import PR + one release branch per minor, see CONTRIBUTING). Phase 6 sources already in the tree (audio, photo, ticker, MRT post effects) stay gated by version.json "phase" (5 now) except the renderer effects, which are live per preset.

## v0.6.0: Step A (playtest fixes)
| System | Works | Known bugs | How to test |
|---|---|---|---|
| boot progress + watchdog | per-step bar, elapsed + ETA + step name, [boot] logs, watchdog names a stuck step and restarts on WebGL, Auto remembers | WebGPU hang root cause unconfirmed (precompile stall is the likely one, now never blocks) | autotest boot_progress; smoke WATCHDOG check; ?bootstall=<step>&bootwatchdog=2500 |
| Esc / back navigation | Esc pause/resume, one level back everywhere, gamepad A/B/D-pad, pointer-lock first Esc | none known | autotest esc_navigation |
| control schemes | Keyboard & touchpad (default), Mouse & keyboard, Gamepad; auto-detect; per-scheme rebinding; prompts follow scheme | wheel detection is heuristic (pick the scheme in Settings if wrong); real pad untested | autotest control_schemes, controls; unit tests input.test.ts |
| controls tutorial | 10 context-triggered steps, skip, replay | none known | autotest tutorial_flow; Settings > Controls > Replay |
| car entry | walk-around path, any side, no launch | none known | autotest enter_ten_cars |
| car close-up rendering | HDR sanitise + roughness floor | black-up-close fix unconfirmed on a real Mac | autotest car_closeup_not_black |
| plaza by spawn | offices, fountain, trees, kiosks, bandstand | none known | fly to (257, -130) |
| dev logs | [boot] [perf] [shader] [fx] [gpu] [physics] [asset] [error] [input] | none known | open the console; ?quiet mutes [perf] |

## Phase 1: foundations
| System | Works | Known bugs | How to test |
|---|---|---|---|
| core (loop, events, registry, state) | yes | none known | autotest faults |
| renderer + presets | WebGPU/WebGL2, auto, fallback, presets, dynamic res | TAA/AO/SSR/god rays/SSGI not yet implemented (phase 6) | Settings > Graphics; autotest presets, renderer |
| world (citygen) | seeded graph, districts, blocks, massing | buildings are placeholder boxes until phase 3 | autotest city |
| input | keyboard/mouse, gamepad, prompts, rebinding | real pad untested (needs human) | autotest controls |
| saves | autosave, file export/import, recovery | none known | autotest saves |
| debug harness | __game, URL params, F3 | none known | F3, ?autotest=all |

## Phase 2: player & driving
| System | Works | Known bugs | How to test |
|---|---|---|---|
| player | move speeds, jump, fall damage, enter/exit, break-in | no carjack yet (no NPC drivers until phase 3); exit only under 40 km/h | autotests player_speeds, jump, fall_damage, enter_exit |
| camera | third person, aim, collision, car chase, first person, shake | FP interior is basic | autotests camera_collision, car_cameras |
| vehicles | Coastline sedan, drift, flip recovery, CCD | only one class until phase 3; no damage yet | autotests car_drive, drift, flip_recovery, no_tunnelling |
| bench | &bench 60 s route | GPU per-pass timing not exposed by the browser; reports CPU frame/physics ms | &bench |

## Phase 3: living city
| System | Works | Known bugs | How to test |
|---|---|---|---|
| world grammar + landmarks | 6 districts, HQ, pier, lighthouse, stadium, port, canals | buildings are boxes with details, no interiors | F3 + fly around; autotest branding |
| timecycle + weather | day/night, 4 weathers, rain, wet, lightning | no volumetric clouds; thunder sound in phase 6 | autotest day_night_weather; actions weather.set:storm |
| traffic (gte-sim) | lanes, lights, IDM, spawn/despawn, kinematic near, carjack | no lane changes; no traffic in outskirts | autotests traffic_moves, traffic_lights, gte_sim_rust, carjack |
| peds | wander, cross, flee/cower, knocked down, get up | single-body ragdoll | autotests peds_react, ped_hit |
| damage | health, smoke, fire, explode, detach parts | no deformation | autotest damage_explosion |
| water | drowning, sinking cars | no swimming animation | autotest water_drowning |
| outskirts | streamed chunks | flat terrain | autotest outskirts_stream |

## Phase 4: crime
| System | Works | Known bugs | How to test |
|---|---|---|---|
| combat | 6 weapons, headshots, reload, grenades, wheel, slow-mo, lock-on | held weapon attaches to the hand bone only if the rig names it; no drive-by | autotests weapons_damage, headshot, reload, grenade_falloff; actions combat.give:rifle |
| health | armour, regen, WASTED | none known | autotests health_regen_armour, wasted_busted |
| heat + police | crimes, stars, LOS drain, cruisers, foot, roadblocks, SWAT, heli, bust | cops can get stuck on corners | autotests heat_values, heat_los_drain; action heat.set:150 |
| places | respray, gun store, robberies, hospitals, police | none known | autotests respray, robbery_gunstore |
| HUD | arc, cash, stars, weapon, minimap | job markers/GPS in phase 5 | play |

## Phase 5: progression
| System | Works | Known bugs | How to test |
|---|---|---|---|
| jobs | 5 types, markers, briefs, daily seed, pay/fail | race AI uses the simple autopilot (can crash) | autotests job_*, daily_board; action jobs.start:0 |
| map + GPS | overlay, tabs, waypoint, route | route follows nodes, not lanes | autotest map_gps; press M |
| economy | chop shop, gun store, catalogue | none known | autotest chop_shop |
| safehouse | tiers, garage, customisation, wardrobe | rooms connected by markers | autotests safehouse_tiers, garage_store_retrieve |
| range + links | challenges, medals, top 10, PNG, links | none known | autotest range_challenge; vitest challenge |

## Later (outside current phase)
- (nothing parked yet)
