---
title: Loading hung forever on WebGPU (real Mac)
date: 2026-12-03
last_updated: 2026-12-04
category: docs/solutions/runtime-errors
module: core/boot
problem_type: runtime_error
component: tooling
symptoms:
  - "Loading stuck at about 35% after the [traffic] log line on WebGPU; ?renderer=webgl loaded fine"
root_cause: async_timing
resolution_type: code_fix
severity: critical
tags: [webgpu, boot, watchdog, compileAsync, loading]
---

# Loading hung forever on WebGPU (real Mac)

## Problem
On Oliver's Mac (Chrome, real GPU) loading never finished on WebGPU. Headless SwiftShader WebGPU always loaded, so it could not be reproduced here.

## Symptoms
- Bar frozen around 35%; last console line was the traffic sim choice.

## What Didn't Work
- Reproducing headless with the device-lost fallback disabled: every system initialised in under a second and shader precompile took about 2 s.

## Solution
- Boot is a list of steps with expected durations (`BootTracker`), logged as `[boot] <step> start/done in N ms (p%)`, with a paint between steps so the bar and the "elapsed · left" line really move.
- Every step races a watchdog (`guard`). A stuck step is named on screen and in the console; on WebGPU the game reloads with `?renderer=webgl&fallback=<step>` after a short countdown (or straight away via "Retry with WebGL"), and Auto stays on WebGL on that device (`gpuStuck`).
- Shader precompile (`compileAsync`) no longer blocks boot: it is raced against 12 s and the rest compiles on demand.

## Why This Works
After initAll the only WebGPU-specific await was the full-scene `compileAsync`; the 35% screen is consistent with the bar update to 85% never being composited while the GPU process compiles pipelines. Whatever the exact stall, nothing can hold boot any more and the step that stalls is now named. Root cause remains unconfirmed until a run on the Mac shows the `[boot]` lines.

## Prevention
- Smoke runner `WATCHDOG` check: `?renderer=webgpu&bootstall=peds&bootwatchdog=2500` must end on WebGL with `fallback=peds`.
- Unit tests for progress/ETA/guard; `boot_progress` autotest: no single step moves the bar 50% or more.

## Update 2026-12-04: WebGPU now works on the Mac
- Since v0.6.0 the game boots on WebGPU on Oliver's M-series Mac (Chrome, Apple Metal-3 adapter) and runs Ultra at about 92 fps. The watchdog has not had to fire in his logs, so the hang most likely was the blocking shader precompile, which no longer holds boot.
- Workaround if it ever comes back: open the game with ?renderer=webgl (or pick WebGL in Settings > Graphics). The watchdog does this by itself for a stuck step.
- WebGPU stays the default renderer (PRD §3.1). Remaining WebGPU issues are separate: SSGI and the auto preset (see below).

## Related Issues
- docs/solutions/test-failures/headless-swiftshader-webgpu-device-loss.md (why headless could not reproduce it)
- docs/solutions/performance-issues/auto-preset-picks-low-on-fast-macs.md
- docs/solutions/runtime-errors/ssgi-webgpu-gettexturenode-and-tsl-renames.md
- src/core/boot.ts, src/core/game.ts (boot, step, bootStuck), src/ui/ui.ts (bootInfo, bootStuck), src/render/renderer.ts (decideBackend)
