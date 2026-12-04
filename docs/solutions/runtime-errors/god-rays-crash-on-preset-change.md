---
title: God rays crashed when the preset changed
date: 2026-12-03
category: docs/solutions/runtime-errors
module: render/renderer
problem_type: runtime_error
component: tooling
symptoms:
  - Switching to a preset with god rays threw while the post pipeline was rebuilt
root_cause: async_timing
resolution_type: code_fix
severity: medium
tags: [godrays, shadow-map, post-processing, presets]
---

# God rays crashed when the preset changed

## Problem
The god rays pass reads the sun's shadow map. Right after a preset change the shadow map has not been rendered yet, so building the pass failed.

## Solution
- If the sun has no shadow map yet, skip god rays, log "godrays waiting for the sun shadow map", and rebuild the pipeline once the map exists (src/render/renderer.ts, the rebuildPending flag).

## Why This Works
The shadow map is created lazily on the first shadow render. Waiting one frame removes the race.

## Prevention
- Autotest presets cycles every preset at runtime and must log no errors.

## Related Issues
- docs/solutions/runtime-errors/ssgi-webgpu-gettexturenode-and-tsl-renames.md
