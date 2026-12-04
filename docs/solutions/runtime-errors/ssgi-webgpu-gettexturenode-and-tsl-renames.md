---
title: SSGI switched itself off on WebGPU, plus TSL rename warnings
date: 2026-12-04
category: docs/solutions/runtime-errors
module: render/renderer (buildPipeline)
problem_type: runtime_error
component: tooling
symptoms:
  - "[fx] ssgi disabled on webgpu: l.getTextureNode is not a function"
  - "[fx] pipeline ultra on webgpu: ao, ssr, bloom, taa · off: godrays, ssgi"
  - "THREE.TSL: directionToColor() has been renamed to packNormalToRGB() (and colorToDirection() to unpackRGBToNormal())"
root_cause: wrong_api
resolution_type: code_fix
severity: medium
tags: [ssgi, tsl, three-r187, webgpu, post-processing, deprecation]
---

# SSGI switched itself off on WebGPU, plus TSL rename warnings

Status: diagnosed 2026-12-04 from Oliver's Chrome logs and the three.js r187 source. Fix planned for 0.6.1. Not yet fixed.

## Problem
Ultra is meant to add SSGI (bounce light, the "RT look"). On Oliver's Mac it never ran: the effect threw while the pipeline was built and the fault-isolation wrapper turned it off. The console also showed two TSL deprecation warnings every boot.

## Symptoms
- The [fx] line lists ssgi under "off" on Ultra.
- Two THREE.TSL rename warnings at boot.

## What Didn't Work
- Not applicable yet: the cause was read straight from the source.

## Solution (planned)
- The pipeline calls gi.getTextureNode() on the node returned by ssgi(). In three r187 SSGINode has no getTextureNode(); it exposes getGINode() (bounce light, RGB) and getAONode() (occlusion). Use gi.getGINode().rgb for the light term (and optionally getAONode() instead of the separate GTAO pass on Ultra).
- Replace directionToColor with packNormalToRGB and colorToDirection with unpackRGBToNormal (deprecated since r185, same maths).
- After the fix, check the [fx] line reads ssgi as on, and compare Ultra fps on the Mac (SSGI is the most expensive pass).

## Why This Works
Each post node in three's addons has its own output accessors. AO and god rays return a node with getTextureNode(); SSGI splits into two outputs. Calling the wrong accessor throws during graph build, which our tryFx guard catches and logs.

## Prevention
- When upgrading three, grep our post chain for every addon node and check its accessors in the new source.
- Treat THREE.TSL rename warnings as failures in the smoke test's console check (they are cheap to fix and mean an API is going away).
- Autotest: on Ultra, the fx pipeline must report every enabled effect as on.

## Related Issues
- docs/solutions/ui-bugs/render-hdr-sanitise-black-cars.md (same pipeline)
- src/render/renderer.ts
