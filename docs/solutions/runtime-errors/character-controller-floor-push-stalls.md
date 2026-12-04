---
title: Player stalled for a frame every few metres (character jitter)
date: 2026-12-04
category: docs/solutions/runtime-errors
module: systems/player
problem_type: runtime_error
component: physics
symptoms:
  - "Oliver (v0.6.0, 120 Hz Mac): characters jitter when walking and running"
  - "Frame trace at a simulated 120 Hz: speedNow drops to ~0.01 m/s for one step every 2-4 m on flat ground; walk/run clip flips"
root_cause: wrong_api
resolution_type: code_fix
severity: high
tags: [rapier, character-controller, jitter, interpolation, animation]
---

# Player stalled for a frame every few metres

## Problem
Walking felt juddery. The camera and model were already interpolated, so the cause was in the movement itself.

## Investigation
An autotest drives the game loop by hand at 120 Hz (`runAtHz` in src/core/autotests061.ts) and records the rendered position each frame. A probe (`?cctrace`) logged each stalled step: one collision with the ground slab, normal (0, 1, 0), toi 0, and computed movement (0, 0, 0) for a desired move of (0, -0.033, 0.083).

## Root cause
While grounded the player still asked to move down at 2 m/s. Inside the controller's offset, Rapier hits the floor at toi 0 and returns no movement at all for that step, horizontal included. The animation picked walk or run from the measured speed of that step, so each stall also flipped the clip.

## Fix
- Grounded means vy = 0 (snap-to-ground keeps the feet down on slopes and kerbs). Trace after: 0 stalled frames, cv 0.000.
- The clip follows the input (idle / walk / run / sprint) with a smoothed speed only for "walking into a wall".
- Peds and traffic cars render interpolated between the previous and current sim step (they moved every other frame at 120 Hz: cv 1.0 before, 0.1 after).

## Prevention
- Autotest `char_smooth_120hz` fails on frozen frames, uneven steps or clip flips.
- Never push a kinematic character into the ground; let snap-to-ground do it.
