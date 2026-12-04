---
title: Police held the player's bat (shared glTF scene)
date: 2026-12-04
category: docs/solutions/logic-errors
module: systems/player, systems/peds, systems/police
problem_type: logic_error
component: rendering
symptoms:
  - "Oliver: police shoot with baseball bats"
root_cause: shared_state
resolution_type: code_fix
severity: medium
tags: [gltf, skeletonutils, clone, weapons, police]
---

# Police held the player's bat

## Problem
Cops fired tracers while holding a bat.

## Root cause
`loadGLB` caches one glTF per file. The player added `gltf.scene` itself to its model, and the ped system used the same `gltf.scene` as its clone template. Combat attaches the held-weapon group to the player's hand bone, so every cop (and ped) cloned after that carried a copy of the player's weapon group, with the bat visible.

## Fix
The player adds its own `SkeletonUtils.clone(gltf.scene)`; the template stays clean. Cops get a firearm per star level in their hand (`COP_WEAPON` in src/data/heat.ts), and a melee weapon never shoots.

## Prevention
- Treat cached glTF scenes as read-only templates: always clone before adding to the scene or attaching children.
- Autotest `police_no_bats` checks each star level for a firearm and no bat geometry in the cop's hierarchy (fails on the old code).
