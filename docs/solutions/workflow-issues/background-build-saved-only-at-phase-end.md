---
title: Background build saved only at phase end, so a restart lost work
date: 2026-12-03
category: docs/solutions/workflow-issues
module: build process
problem_type: workflow_issue
component: development_workflow
severity: high
applies_when:
  - A long agent run builds the game in a sandbox that can stop or be cancelled
  - Instructions change mid-run (the run has to be cancelled and restarted)
tags: [background-run, durable-workspace, git, saves, workflow]
---

# Background build saved only at phase end, so a restart lost work

## Context
The first build runs persisted the project to the durable workspace only after a phase was finished. A background run cannot take new instructions, so changing course meant cancelling and restarting it, and anything done since the last phase-end save was lost. The sandbox can also stop on its own.

## Guidance
- The GitHub repo is the source of record: push a branch after every working change.
- Save the durable workspace after every fix or about every 20 minutes, not only at phase end.
- Keep a "Current state (resume here)" section at the top of docs/PROGRESS.md so a restarted run knows where to pick up.
- One branch and one PR per release, so partial work is visible and reviewable.

## Why This Matters
Long runs end unexpectedly. Work that exists only in a sandbox is gone when it stops.

## When to Apply
- Any agent run longer than a few minutes, and always before risky steps (dependency upgrades, big refactors, long headless tests).

## Examples
- Before: phase 6 sources written over an hour, saved only at the end, lost when the run was restarted.
- After: each fix lands as a commit on the release branch, and the workspace is saved alongside.

## Related
- AGENTS.md (Working habits)
