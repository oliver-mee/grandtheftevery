---
title: "Oliver's 2026-12-04 playtest notes: allocation to releases"
type: fix
status: active
date: 2026-12-04
artifact_contract: ce-unified-plan/v1
artifact_readiness: requirements-only
product_contract_source: playtest-notes
origin: Oliver's playtest of v0.6.0 on his M-series Mac (Chrome, WebGPU), plus his Chrome console log
---

# Playtest notes (v0.6.0): what goes where

Requirements only. Before building a release, run ce-plan on this file to deepen the release's section into an implementation-ready plan, then ce-work, ce-code-review, ce-test-browser, ce-compound (AGENTS.md).

Semver: fix = patch, feature = minor (CONTRIBUTING). Releases follow the PRD §7 phase table.

## Summary

| # | Note | Kind | Release |
|---|---|---|---|
| 1 | Auto settings chose WebGPU + Low; he runs Ultra comfortably | fix | 0.6.1 |
| 2 | Characters jitter walking/running (player and NPCs) | fix | 0.6.1 |
| 3 | Driving: minimap icon faces the wrong way, map does not follow like a normal game | fix | 0.6.1 |
| 4 | You can "aim" the baseball bat | fix | 0.6.1 |
| 5 | Police shoot with baseball bats | fix | 0.6.1 |
| 6a | Map: does not fill its window, browser scrollbar shows, map zoom and page zoom happen together, touchpad zoom far too sensitive | fix | 0.6.1 |
| 6b | Map duplicates Settings with a worse layout; settings stay in Settings; settings menu, map, title screen etc. share UI components | feature | 0.8.0 (Phase 3b) |
| 7 | Crashing into a car spawned two more cars on top; entering a car with a passenger spawned more cars on top | fix | 0.6.1 |
| 8a | Dev logs: all logs on always, including on Commons | fix (config) | 0.6.1 |
| 8b | Settings toggle to turn dev logs on/off | feature | 0.8.0 (Phase 3b) |
| 9 | Asset pass incl. physical areas and structures: much more building variety and fidelity (they look coded) | feature | 0.7.0 (Phase 3a slice), then 0.9.0 city-wide |
| 10a | NPC cars glitch through parked cars downtown (streets too narrow) | fix (mitigation) | 0.6.1 |
| 10b | Varied street widths and types like a real city | feature | 0.7.0 in the slice district, 0.9.0 city-wide |
| 11 | Mission/shop marker circles one-sided (invisible from inside) | fix | 0.6.1 |
| 12 | Night sky needs stars | feature | 0.7.0 (Phase 3a) |
| 13 | NPCs drop a small amount of cash | feature | 0.8.0 (Phase 3b) |
| 14 | SSGI broken on WebGPU + TSL deprecation warnings | fix | 0.6.1 |

## 0.6.1 (patch): playtest fixes B

1. **Auto preset.** Measure after boot settles, at the candidate preset, stepping up from Medium; respect the display refresh cap; re-run on version/adapter change and from Settings "Re-detect". Also stop dynamic resolution dropping to x0.60 when the browser caps the tab at a flat 30 fps. Diagnosis: docs/solutions/performance-issues/auto-preset-picks-low-on-fast-macs.md. Check: unit test of the picker with 60 Hz and 120 Hz frame clocks; Oliver's log shows a High or Ultra pick.
2. **Character jitter.** Likely the fixed 60 Hz simulation rendered at 90-120 fps without interpolating character transforms (cars may already interpolate), or the camera following the unsmoothed physics position. Confirm with a frame-by-frame position trace before fixing (ce-debug). Check: autotest that rendered character positions change monotonically while walking at 120 Hz render rate.
3. **Minimap while driving.** Player/car icon points along the heading; map rotates with the camera heading (heading-up) and keeps the player centred, like a normal open-world game. Check: autotest turning the car 90 degrees rotates the minimap 90 degrees and the icon stays up.
4. **Bat aiming.** Melee weapons have no aim mode: no aim camera, no crosshair, no aim pose. Aim input with the bat does nothing (or a heavy swing later, not now).
5. **Police with bats.** Police loadouts never include melee as a ranged weapon; a cop holding a bat swings in melee range only, and armed response uses pistol/SMG/rifle per star level. Check: autotest at 1-5 stars, no cop fires a bat.
6. **Map window bugs (6a).** Map fills its overlay; no page scrollbar while it is open (body overflow hidden); wheel and pinch on the map call preventDefault so the page never zooms; touchpad pinch/scroll deltas scaled down and clamped (mouse wheel notches unchanged). Check: Oliver on touchpad.
7. **Cars spawning on top.** Find every spawn path triggered by a crash or by entering an occupied car (passenger ejection, carjack flee, traffic to physical conversion) and make spawns check occupied space; a traffic car converted to physical must reuse its own body, never add a new one. Check: autotest crash into a car and enter a car with a passenger; car count near the player does not increase.
8. **Dev logs (8a).** Every log channel on by default everywhere, including the published Commons build; ?quiet still mutes [perf].
9. **Narrow-street mitigation (10a).** Until street types land: no parked cars on links narrower than lane width x lanes + parked-car width; traffic keeps a lateral gap from parked cars. Check: downtown autotest, no traffic overlap with parked cars for 60 s.
10. **One-sided markers.** Marker cylinders render both faces (DoubleSide) or use a shader that is visible from inside. Check: screenshot from inside a marker.
11. **SSGI + TSL warnings.** Use the SSGI node's GI output (getGINode) instead of getTextureNode; rename directionToColor/colorToDirection to packNormalToRGB/unpackRGBToNormal. Diagnosis: docs/solutions/runtime-errors/ssgi-webgpu-gettexturenode-and-tsl-renames.md. Check: [fx] on Ultra lists ssgi as on; no THREE.TSL warnings.

Exit: unit tests + full smoke green on WebGL2 and WebGPU, a [boot]/[perf] log from Oliver's Mac.

## 0.7.0 (minor): Phase 3a vertical slice (PRD §7)

One district (Ocean Drive) at final quality before expanding. From this list:
- **Asset pass incl. physical areas and structures (9):** buildings and structures from kits (Downtown City MegaKit, Kenney City Kits, Quaternius Modular Street Pack, others via the 3D Asset Server), with enough variety that no two neighbouring buildings match; plazas, piers, kerbs, stairs, parking from kits. Generator places kit pieces only.
- **Street widths and types (10b):** road graph carries a road type and width (boulevard, avenue, street, residential, alley, one-way); lane count and parked-car allowance follow the type. Slice district first.
- **Stars at night (12):** there are no sky asset files in the repo yet (the sky is built in code), so use a public night HDRI (Poly Haven via the 3D Asset Server) blended by the timecycle and/or a star field on the existing sky dome. Stars fade in at dusk.

## 0.8.0 (minor): Phase 3b UI system

- **Shared UI components (6b):** one component set (panel, tabs, list, slider, toggle, key hint) used by title, pause, Settings, map and HUD. Settings live only in Settings; the map overlay keeps Map, Save & Load, Stats, Daily Jobs, Credits, with Settings as a link.
- **Dev-log toggle (8b)** in Settings (default on for now).
- **NPC cash drops (13):** peds drop a small cash pickup ($5-40) when knocked out or killed; heat rules unchanged.

## 0.9.0 (minor): Phase 3c city rollout
- Slice quality (assets, street hierarchy) across all districts (9, 10b city-wide).

## Open questions
- Whether to start the vertical slice (0.7.0) straight after 0.6.1, or bundle 0.6.1 into it.
