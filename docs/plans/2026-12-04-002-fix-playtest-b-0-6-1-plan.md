---
title: "0.6.1 patch: Oliver's 2026-12-04 playtest fixes (implementation plan)"
type: fix
status: completed
date: 2026-12-04
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
origin: docs/plans/2026-12-04-001-fix-playtest-notes-allocation-plan.md (0.6.1 section)
---

# 0.6.1: playtest fixes B

Deepens the 0.6.1 section of the allocation plan. Fixes only (semver patch). Every item has a root cause, a fix and a check.

| # | Bug | Root cause (verified) | Fix | Check |
|---|---|---|---|---|
| 1 | Auto picks Low on a Mac that holds Ultra | Measured once at Medium right after boot with cost ratios; vsync caps fps at the refresh rate so High/Ultra were unreachable | `src/core/autopreset.ts`: wait for boot to settle, measure each preset, step up from Medium, target min(58, refresh-2); re-run on version/adapter change; Settings Re-detect | unit `autopreset.test.ts` (60/120 Hz), autotest `auto_preset_fast_clock`; human: Oliver's [render] auto preset log |
| 1b | Dynamic res drops to x0.60 at a flat 30 fps | A browser cap looks like GPU load | `isSteadyCap`: flat frames at 30 fps or less hold resolution | unit test |
| 2 | Character jitter | Player: grounded vy = -2 m/s pushed into the floor, Rapier returned toi=0 hits and zeroed the move every 2-4 m (frame trace). Anim flipped walk/run on those stalls. Peds/traffic: drawn at the 60 Hz sim position, no interpolation | grounded vy = 0; clip from input intent with a smoothed speed; prev/cur sim snapshots + alpha lerp for peds and traffic | autotest `char_smooth_120hz` (manual loop at 120 Hz; player cv < 0.15, no frozen frames, ped median cv < 0.35) |
| 3 | Minimap wrong way while driving | Car rotation used -heading + PI (sign flipped); arrow maths used the wrong camera sign | `src/ui/minimap-math.ts` heading-up rotation and arrow | unit `minimap.test.ts`, autotest `minimap_heading_up` |
| 4 | Bat can aim | Aim mode ignored the weapon type | camera: no aim while a melee weapon is held | autotest `bat_no_aim` |
| 5 | Police shoot with bats | Player and ped template shared one glTF scene; cops cloned the player's held bat | player uses its own SkeletonUtils clone; cops get a firearm per star level (`COP_WEAPON`) in the hand; melee never shoots | autotest `police_no_bats` (fails on the old code) |
| 6 | Map window bugs | Fixed 1040x640 canvas in an 88vh scrolling panel; wheel handler without preventDefault; one 18% step per wheel event | flex layout + ResizeObserver canvas; non-passive wheel with preventDefault (ctrl+wheel blocked on the whole overlay); `wheelZoomFactor` scales and clamps deltas | unit test, autotest `map_window`; human: Oliver on touchpad |
| 7 | Cars spawning on top | Parked fillers have no collider: a car drives into one, then the filler is swapped for a real car inside it when you get out | `spotOccupied` check before swapping; swap near your car while driving so crashes hit real cars; recycle untouched swaps | autotest `no_cars_on_top` |
| 8 | Dev logs | Channels on, but undiscoverable and [asset] never logged | `DEVLOG` config (all on, every build), boot line listing channels, [asset] per load | boot log |
| 9 | Traffic through parked cars | Two-side parking on 8 m streets overlapped the lanes by ~0.7 m | one-side parking flush with the kerb; per-link lane width + shift in the sim (LF 12) | autotest `narrow_street_parking` (60 s) |
| 10 | One-sided marker rings | Open cylinders with FrontSide neon | `mats.marker` (DoubleSide) | autotest `markers_double_sided` |
| 11 | SSGI off on WebGPU + TSL warnings | SSGINode has getGINode, not getTextureNode; renamed TSL helpers | use getGINode; packNormalToRGB / unpackRGBToNormal | autotest `ultra_fx_all_on` |

Exit: unit tests + full smoke (WebGL2 and WebGPU) green; then publish to Commons and ask Oliver for a [boot]/[render]/[perf] log from his Mac.
