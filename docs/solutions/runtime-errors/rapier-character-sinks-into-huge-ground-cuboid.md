---
title: Player sank through the ground on one huge collider
date: 2026-12-03
category: docs/solutions/runtime-errors
module: world / physics
problem_type: runtime_error
component: tooling
symptoms:
  - The player capsule slowly sank into the ground or fell through it far from the origin
root_cause: config_error
resolution_type: code_fix
severity: high
tags: [rapier, character-controller, collider, precision, ground]
---

# Player sank through the ground on one huge collider

## Problem
The first ground was a single cuboid about 8 km across. Rapier's kinematic character controller sank into it and could fall through.

## Symptoms
- Capsule sinking into flat ground; snap-to-ground and autostep misbehaving.

## What Didn't Work
- Tuning the controller offset and snap distance did not help while the ground stayed one giant box.

## Solution
- No giant colliders. The ground is built from many moderate boxes: one per road link and junction, one per city block, sand strips, and the sea floor in 800 m tiles (src/world/world.ts, the collider build near the "sea floor" comment).

## Why This Works
Contact and shape-cast maths lose precision on very large shapes (huge half-extents next to a 0.3 m capsule). Moderate tiles keep extents in a range the solver handles well.

## Prevention
- Keep any collider's half-extent at or under about 400 m.
- Autotests player_speeds and jump catch sinking (the player must stay at ground height).

## Related Issues
- docs/solutions/runtime-errors/kinematic-bodies-launch-cars-unless-teleported.md
