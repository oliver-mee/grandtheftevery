---
title: Key taps lost on frames without a physics step
date: 2026-12-03
category: docs/solutions/logic-errors
module: core/input
component: tooling
problem_type: logic_error
symptoms:
  - F (enter car) or Space (jump) sometimes did nothing, more often on fast displays
root_cause: async_timing
resolution_type: code_fix
severity: high
tags: [input, fixed-timestep, 120hz]
---

# Key taps lost on frames without a physics step

## Problem
Edge presses (`pressed()`) were recomputed every rendered frame, but most gameplay reads them inside the 60 Hz fixed step. On a 120 Hz screen about half the frames run no fixed step, so a tap landing on such a frame was cleared before the simulation saw it.

## Symptoms
- An enter-car probe that injected F in real time left the player on foot in 7 of 8 tries in a slow headless browser.

## Solution
Input keeps two sets: frame presses (for per-frame UI/camera logic) and step presses, latched until the game calls `endFixedStep()` after a fixed step. `pressed()` returns the right one depending on `inFixed`.

## Why This Works
A press now survives until the first simulation step after it, however many render frames pass in between, and is cleared right after so it can't fire twice.

## Prevention
- `control_schemes` autotest checks a tap followed by a fixed step still registers.

## Related Issues
- src/core/input.ts, src/core/game.ts (fixedUpdate)
