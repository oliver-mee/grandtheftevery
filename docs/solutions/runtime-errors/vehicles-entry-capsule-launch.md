---
title: Entering a car flung it across the map
date: 2026-12-03
last_updated: 2026-12-04
category: docs/solutions/runtime-errors
module: player / vehicles
component: tooling
problem_type: runtime_error
symptoms:
  - Pressing F next to a car launched it 20-40 m with the player inside, then it caught fire and exploded
  - Worse from the passenger side, the bonnet or the boot; fine when standing right at the driver door
root_cause: logic_error
resolution_type: code_fix
severity: critical
tags: [rapier, kinematic, character-controller, vehicles, enter-exit]
---

# Entering a car flung it across the map

## Problem
Oliver's v0.5.0 playtest: getting into a car launched it across the map; it then exploded and killed the player.

## Symptoms
- Car displaced 20-38 m and took 760-1000 damage within a second of pressing F (reproduced by the `enter_ten_cars` autotest on the old code).
- Only when the player was not already at the driver door.

## What Didn't Work
- Suspecting traffic kinematic bodies or overlapping spawns: carjacked and parked cars only showed small settling moves (under 1 m) and drop damage, not launches.

## Solution
- During break-in / entering the player walks a path round the car to the driver door (front or back, via the far corner when starting on the passenger side) instead of lerping straight to it (`planApproach` / `walkApproach` in the player system).
- While entering, the player capsule's collision groups exclude vehicles (`ghost(true)`); restored on exit.
- `findEnterable` now uses distance to the car's box, so any side works.
- Related hardening: new cars spawn with wheels touching the ground (no 0.6 m drop), 1.2 s of damage grace after spawn, and a physics guard that logs and clamps a speed jump over 18 m/s in one step.

## Why This Works
The player is a Rapier kinematic body. Kinematic bodies have infinite mass, so moving the capsule into a dynamic car each step forces the solver to push the car out at whatever speed it takes. Lerping the capsule to the driver door from the other side drove it straight through the car body. Walking round (and ignoring cars meanwhile) means the capsule never overlaps the car.

## Prevention
- Never move a kinematic body through a dynamic one; ghost it or path round.
- Autotest `enter_ten_cars`: 10 cars (driver side, passenger side, front, behind, locked, heavy SUV, bike, damaged, parked filler, carjacked) must move under 0.5 m and take no damage.
- `[physics]` log flags launches, NaN and teleports.

## Related Issues
- src/systems/player/player.ts, src/entities/vehicle.ts, src/systems/vehicles/vehicles.ts, src/systems/vehicles/autotests.ts
- docs/solutions/runtime-errors/kinematic-bodies-launch-cars-unless-teleported.md (same infinite-mass push, from the traffic pool)
- Open follow-up (0.6.1): crashing into a car, or entering a car with a passenger, spawned extra cars on top. Likely a spawn path that ignores occupied space; tracked in the playtest plan.
