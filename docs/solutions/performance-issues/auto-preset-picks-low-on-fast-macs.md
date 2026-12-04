---
title: Auto graphics preset picked Low on a Mac that runs Ultra at about 92 fps
date: 2026-12-04
category: docs/solutions/performance-issues
module: core/game (autoBenchmark), render/renderer
problem_type: performance_issue
component: tooling
symptoms:
  - "Chrome log on Oliver's M-series Mac: [boot] renderer webgpu · adapter (apple · metal-3) · preset low (auto)"
  - "After switching to Ultra by hand: [perf] fps 90-98 avg, 1% low 57-60, draws 200-400, webgpu/ultra x1.00"
root_cause: logic_error
resolution_type: code_fix
severity: high
tags: [presets, auto-detect, benchmark, vsync, webgpu, apple-silicon]
---

# Auto graphics preset picked Low on a Mac that runs Ultra at about 92 fps

Status: diagnosed 2026-12-04 from Oliver's Chrome logs and the code. Fix planned for 0.6.1 (see the playtest plan in docs/plans). Not yet fixed.

## Problem
First launch with Auto ran a 5 second hidden benchmark and chose Low on Oliver's Mac. The same machine holds Ultra at 90+ fps, so players with good hardware start on the worst look.

## Symptoms
- Boot log says preset low (auto) on an Apple Metal-3 adapter.
- Manual Ultra then logs 90-98 fps average with 1% lows near 58.

## What Didn't Work
- Nothing tried yet; this write-up records the diagnosis so the fix is not guessed.

## Solution (planned)
The current logic (autoBenchmark in src/core/game.ts) forces Medium, counts frames for 5 s from the moment boot ends, then picks the highest preset where fps / cost >= 58 with cost = low 0.6, medium 1, high 1.5, ultra 2.2. Three faults:
1. **The display caps the measurement.** requestAnimationFrame never exceeds the refresh rate, so fps at Medium is at most 60 on a 60 Hz screen and 120 on ProMotion. High needs 87 fps and Ultra needs 128 fps at Medium under these ratios, so Auto can never pick High or Ultra on a 60 Hz display, and never Ultra on any Mac.
2. **It measures while boot work is still running.** On-demand shader compilation and streaming right after boot drop frames, so a fast GPU can read below 58 at Medium and fall to Low.
3. **It runs once, forever.** The pick is saved (autoPicked) and never re-measured, even after a version or GPU change.

Fix: wait until boot settles (shaders compiled, first chunks streamed), then measure at the candidate preset itself, stepping up from Medium while the measured 1% low holds at least min(58, refresh rate - 2). Keep the pick if the next step fails. Re-run on version or adapter change and from a Settings "Re-detect" button. Log every step as [render] auto preset with the numbers.

## Why This Works
Measuring at the real preset removes the cost-ratio guess and the vsync ceiling; waiting for boot to settle removes compile stalls from the sample.

## Prevention
- Unit test the picker with fake frame timings: 60 Hz and 120 Hz caps must still allow High/Ultra when frame time has headroom.
- Autotest: with a mocked fast frame clock, Auto must not choose Low.
- Ask for the Chrome console from a real Mac after any change to presets.

## Related Issues
- Dynamic resolution also dropped to x0.60 while the frame rate sat at a flat 30.0 fps (Chrome capping the tab, for example in energy saver). Dynamic resolution should ignore a steady browser cap instead of lowering resolution. Tracked in the same plan.
- docs/solutions/runtime-errors/boot-webgpu-hang-watchdog.md (the boot steps the benchmark must wait for)
