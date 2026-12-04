---
title: A system that threw mid-run was disabled and later tests still passed
date: 2026-12-04
category: docs/solutions/test-failures
module: core/registry, core/autotests061
problem_type: test_failure
component: testing_framework
symptoms:
  - "Full smoke 75/75 green, but a targeted run showed system errors: citylife 'dlog is not defined', traffic 'offset is out of bounds'"
root_cause: incomplete_check
resolution_type: test_fix
severity: high
tags: [autotest, registry, fault-isolation, smoke]
---

# A system that threw mid-run was disabled, and the suite stayed green

## Problem
The registry isolates faults: a system whose update throws is logged as a [warn] and disabled. Only the `boot` autotest checked `registry.errors`, and it runs first. A 0.6.1 regression (a missing import that only ran when a parked spot was occupied, and a buffer sized on the first render instead of the first fixed step) disabled citylife and traffic part-way through the full suite, and every later test passed without them. The console check missed it because the registry logs a warning, not an error.

## Fix
- `no_system_errors` is registered after every other autotest (src/main.ts) and fails on any registry error at any point of the run.
- The two bugs: the missing import, and the interpolation buffers now resize on the first fixed step too.

## Prevention
- Keep `no_system_errors` last. Treat a registry error like a console error.
