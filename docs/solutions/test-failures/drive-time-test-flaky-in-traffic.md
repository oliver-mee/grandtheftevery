---
title: Corner-to-corner drive test was flaky through traffic
date: 2026-12-03
category: docs/solutions/test-failures
module: world autotests
problem_type: test_failure
component: testing_framework
symptoms:
  - The drive-time autotest measured 5.9 min one run and stalled on debris or traffic in others
root_cause: test_isolation
resolution_type: test_fix
severity: low
tags: [autotest, drive-time, traffic, flaky]
---

# Corner-to-corner drive test was flaky through traffic

## Problem
PRD §8 sets a 4.5 to 5.5 minute corner-to-corner drive. Measured through live traffic, the result swung with traffic and debris, and the test driver got stuck after being knocked off its route.

## Solution
- Measure drive time on empty roads, where it repeats (4.1 min at v0.6.0).
- A second test drives the same route through traffic and only has to get across the city.
- The test driver rejoins its route after being knocked off.

## Why This Works
Separating "how big is the city" from "does the AI cope with traffic" gives one stable number and one robustness check.

## Prevention
- Keep timing tests free of random traffic; give robustness tests pass/fail goals, not timings.

## Related Issues
- docs/solutions/logic-errors/vehicles-props-proximity-break.md (debris that stalled the driver)
