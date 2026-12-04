---
title: Reassigned kinematic traffic bodies launched nearby cars
date: 2026-12-03
category: docs/solutions/runtime-errors
module: systems/traffic
problem_type: runtime_error
component: tooling
symptoms:
  - Parked or player cars were flung into the air when traffic cars appeared nearby
  - Crash damage spikes with no visible collision
root_cause: logic_error
resolution_type: code_fix
severity: high
tags: [rapier, kinematic, traffic, physics, teleport]
---

# Reassigned kinematic traffic bodies launched nearby cars

## Problem
Traffic near the player uses a small pool of kinematic colliders. When a pool body was reassigned to a different traffic car, it was moved there with setNextKinematicTranslation, which sweeps the body tens of metres in one step and shoves every dynamic body on the way.

## Symptoms
- Cars launched or badly damaged for no visible reason near traffic.

## What Didn't Work
- Capping crash damage alone hid the damage but not the launches.

## Solution
- Assignment changes teleport the body with setTranslation (no sweep); only frame-to-frame following uses setNextKinematicTranslation. Released bodies are parked out of the world (below ground). See src/systems/traffic/traffic.ts (the kinematic pool update and despawn).
- Crash damage is also capped per impact.

## Why This Works
Kinematic bodies have infinite mass. A next-kinematic move is treated as real motion, so a long jump becomes a huge velocity that the solver resolves by pushing dynamic bodies away. A teleport has no velocity.

## Prevention
- Rule: never move a kinematic body more than a few metres with setNextKinematicTranslation; teleport instead.
- The [physics] log flags launches and teleports.

## Related Issues
- docs/solutions/runtime-errors/vehicles-entry-capsule-launch.md (the same infinite-mass push, from the player capsule)
