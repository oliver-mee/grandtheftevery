---
title: Art was built in code even though the PRD said to use CC0 kits
date: 2026-12-04
category: docs/solutions/workflow-issues
module: assets
problem_type: workflow_issue
component: development_workflow
severity: high
applies_when:
  - Adding any model, texture, material, sky, sound or building to the game
  - A download fails and code-built art looks like the quick way round
tags: [assets, reuse-first, kenney, itch, quaternius, 3d-asset-server, kiln]
---

# Art was built in code even though the PRD said to use CC0 kits

## Context
The PRD asked for CC0 kits, but by v0.6.0 an audit found the only third-party asset was the Quaternius animation mannequin. Cars, buildings, props, weapons, sky textures, water and audio were all generated in code, which is why the city looks coded. The drift started when Kenney, itch.io and Poly Pizza returned 403 to the sandbox and the build fell back to code instead of stopping.

## Guidance
- **Public assets first, every time.** Search Oliver's 3D Asset Server MCP first (search_assets, then get_asset, then curl the bundle URL), then the sources and recipes in the brief.
- **Downloads that "fail" usually need the site's own flow, not a different source.** Kenney: GET the page with a cookie jar, read data-download-id, GET kenney.nl/download-link/<id> with the same cookies and Referer to get a signed URL. Free itch.io packs (Quaternius): GET the page for the csrf token, POST <game>/download_url, read data-upload_id, POST <game>/file/<upload_id> with the csrf token to get the file URL. Both work from the sandbox (2026-12-04). Token-gated sources such as Sketchfab go on the missing-assets list and Oliver drops the files in.
- **Kiln** (github.com/instruktlabs/kiln) only when nothing public fits on licence or quality.
- **Never substitute code-built art silently.** A placeholder needs a row in the missing-assets list (PRD §8) and a line under "Custom decisions" in docs/PROGRESS.md.

## Why This Matters
Code-built art costs far more tokens than downloading a kit and still looks worse. Once placeholders ship without a record, nobody knows what is missing.

## When to Apply
- Every asset decision, and every time a download returns 403, 401 or an HTML page instead of a file.

## Examples
- Before: "Kenney 403" led to procedural car meshes and box buildings.
- After: the same pack downloads with the two-step signed-URL flow; anything still missing appears on the tracked list.

## Related
- PRD §0 Reuse first, §3.6, §8; research brief §8 and §10
