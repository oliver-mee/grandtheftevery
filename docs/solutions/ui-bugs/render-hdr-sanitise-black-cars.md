---
title: Cars turned black up close (WebGL, Mac)
date: 2026-12-03
last_updated: 2026-12-04
category: docs/solutions/ui-bugs
module: render
component: tooling
problem_type: ui_bug
symptoms:
  - Car paint turned black when the player got near (WebGL, real Mac)
  - "Headless once rendered a fully black Medium frame (AO + TAA) that did not reproduce"
root_cause: logic_error
resolution_type: code_fix
severity: high
tags: [webgl, hdr, nan, taa, bloom, clearcoat, half-float]
---

# Cars turned black up close (WebGL, Mac)

## Problem
Close up, real cars (clear-coat paint, glossy glass) went black on Oliver's Mac. Not reproducible headless.

## Solution
- The HDR scene colour is clamped to [0, 60000] before any post pass (`?nosanitize` turns it off for comparison).
- Clear-coat and glass roughness floor of 0.12-0.14 (was 0.05-0.08).
- Autotest `car_closeup_not_black`: close-up render at Medium noon, Medium night and Low night; the car region must not be mostly black.

## Why This Works
A near-mirror GGX lobe under a close light can exceed half-float range (65504). Inf then turns into NaN in AO, bloom and the TAA history and shows as black that spreads and sticks. Clamping (max/min also flush NaN on GPUs with IEEE fmax) and a roughness floor remove the overflow. Likely cause. Black cars were not reported in Oliver's 2026-12-04 playtest on v0.6.0, which supports it; still worth a hand check on WebGL.

## Prevention
- Keep roughness floors on very glossy materials; keep the sanitise step first in the post chain.

## Related Issues
- src/render/renderer.ts (buildPipeline), src/render/carmesh.ts, src/systems/vehicles/autotests.ts
