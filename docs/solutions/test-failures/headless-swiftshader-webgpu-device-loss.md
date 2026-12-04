---
title: Headless WebGPU (SwiftShader) loses its device seconds after boot
date: 2026-12-03
category: docs/solutions/test-failures
module: tools/smoke.py
problem_type: test_failure
component: testing_framework
symptoms:
  - "Smoke test in webgpu mode logs 'Instance dropped in popErrorScope' a few seconds after boot"
  - The game falls back to WebGL during headless WebGPU runs
root_cause: incomplete_setup
resolution_type: test_fix
severity: medium
tags: [webgpu, swiftshader, headless, playwright, smoke-test, device-lost]
---

# Headless WebGPU (SwiftShader) loses its device seconds after boot

## Problem
In the sandbox, headless Chromium runs WebGPU on SwiftShader (software). It drops the GPU device a few seconds after any three.js WebGPU page starts, even a one-cube test page, so every webgpu smoke run reported a console error unrelated to our code.

## Symptoms
- The console error "Instance dropped in popErrorScope" in webgpu mode only.
- The game's device-lost handler switches to WebGL mid-test.

## What Didn't Work
- Treating it as a game bug: a minimal one-cube three.js page shows the same drop, so it is the environment.

## Solution
- tools/smoke.py keeps a per-mode environment-noise list. In webgpu mode only that exact message is tolerated and reported separately as env_noise; every other console error still fails the run.
- The game's device-lost fallback (switch to WebGL, resume at the same spot) is what the webgpu run actually tests.

## Why This Works
The software adapter is not a real GPU. Whitelisting one exact environment message keeps the zero-console-errors rule meaningful for our own code.

## Prevention
- Keep the allowlist to exact strings, per mode, and review it when Chromium updates.
- Real WebGPU behaviour (frame rate, hangs) is verified on Oliver's Mac from his Chrome console, not headless.

## Related Issues
- docs/solutions/runtime-errors/boot-webgpu-hang-watchdog.md
