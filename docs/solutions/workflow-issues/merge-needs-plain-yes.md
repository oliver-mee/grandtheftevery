---
title: Agent merges need a plain one-word "yes" per PR
date: 2026-12-04
category: docs/solutions/workflow-issues
module: release process
problem_type: workflow_issue
component: development_workflow
severity: low
applies_when:
  - The Every Agent is asked to merge a pull request in this repo
tags: [github, merge, approval, slack]
---

# Agent merges need a plain one-word "yes" per PR

## Context
Merging through the Every Agent's GitHub tool was refused several times. The tool only accepts a confirmation that is a plain "yes" reply after a merge preview, one PR per reply. A reply like "Yes merge PR4. if this..." was refused, advance permission in an earlier message did not count, and background runs cannot merge at all.

## Guidance
- When a PR is ready, post the link and a merge preview, and ask Oliver to reply with the single word "yes" for that PR.
- One PR per confirmation. Stacked PRs merge in order (the base PR first).
- Background runs open PRs and list them; merging happens in a live reply, or Oliver merges on GitHub himself.

## Why This Matters
Asking the wrong way costs a full round trip each time.

## When to Apply
- Every merge request handled by the agent.

## Examples
- Works: agent posts the PR link and preview; Oliver replies "yes".
- Refused: "Yes merge PR4. if this passes do 3 too".

## Related
- PR #6 adds a workflow that auto-merges the agent's own PRs after CI passes (same-repo only, never PRs touching .github/). Once it is merged, this one-word "yes" step is only needed for PRs the workflow skips.
- AGENTS.md (Working habits)
