---
title: Cars knocked over lamps they never touched
date: 2026-12-03
category: docs/solutions/logic-errors
module: citylife / props
component: tooling
problem_type: logic_error
symptoms:
  - Street lamps fell over as cars drove past them, leaving debris in the lane
  - The corner-to-corner test driver ground to a halt on debris for minutes
root_cause: logic_error
resolution_type: code_fix
severity: medium
tags: [props, vehicles, debris, drive-time]
---

# Cars knocked over lamps they never touched

## Problem
Any breakable prop within 2.3 m of a moving car's centre broke, whether or not the car reached it. Lamps 1 m onto the pavement fell into the road from cars in the kerb lane, and the debris then stopped traffic and the test driver.

## Solution
The check now uses the car's own footprint: a prop breaks only if it lies within the car's half length + 0.25 m along its heading and half width + 0.25 m across it.

## Why This Works
A 2.3 m circle is wider than a car (about 0.95 m half width), so it reached 1.35 m past the doors. The footprint test matches what the collider can actually touch.

## Prevention
- The drive_time autotest (empty roads) fails if the route takes over 6 min; the debris made it 8.8 min.

## Related Issues
- src/systems/world/citylife.ts, src/systems/vehicles/autotests.ts, src/systems/vehicles/autopilot.ts
