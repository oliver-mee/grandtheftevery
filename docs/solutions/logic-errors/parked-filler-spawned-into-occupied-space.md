---
title: Cars spawned on top of the player's car after a crash
date: 2026-12-04
category: docs/solutions/logic-errors
module: systems/world/citylife, world/world, systems/traffic
problem_type: logic_error
component: physics
symptoms:
  - "Oliver: crashing into a car spawned two more cars on top; entering a car spawned more cars on top"
  - "NPC cars glitch through parked cars downtown"
root_cause: missing_check
resolution_type: code_fix
severity: high
tags: [parked-cars, spawn, overlap, traffic, lanes]
---

# Cars spawned on top after a crash

## Problem
Parked cars are instanced scenery with no collider; one is swapped for a real car when the player walks within 7 m. A car that crashed into (through) a parked car, or a car being entered next to one, ended up inside the filler's spot. Getting out swapped every filler in range into a real car inside the crashed one, so they popped on top. Traffic also drove through the fillers because two-side parking on an 8 m street overlapped both lanes by about 0.7 m.

## Fix
- `spotOccupied` (car-footprint test against physical vehicles and the player) runs before any swap; an occupied spot drops the filler until the player has left and the spot is clear.
- While driving, fillers within 9 m of the player's car become real, so a crash hits a real car. Untouched swapped cars go back to scenery past 80 m (keeps the physics body count bounded).
- Narrow streets: parked cars on one side only, flush with the kerb; the sim reads a per-link lane width and lateral shift (`laneLayout`, link record LF = 12) so both lanes keep a 0.25 m gap.

## Prevention
- Autotests `no_cars_on_top` and `narrow_street_parking`.
- Any new spawn path (jobs, police, garage) should call a free-space check first. Real street types (0.7.0) replace the stopgap.
