---
name: Grand Theft Every
last_updated: 2026-12-04
---

# Grand Theft Every Strategy

Draft written from the PRD and Oliver's decisions to date; not yet run through the ce-strategy interview with Oliver. Re-run ce-strategy to challenge it.

## Target problem

The Every community has no shared game to play together, and a GTA-style open world is normally a AAA-scale build. Making one in a browser with a small agent-driven team fails if everything is built by hand: it ends up slow to make and looking coded.

## Our approach

Ship a tight, original neon-Miami open world that runs from one Commons link, by reusing open-source code and public assets wherever they exist and building one district at final quality before expanding. Boots and never crashes, then feel, then looks, then feature count.

## Who it's for

**Primary:** Every community members - they're hiring Grand Theft Every to have a fun, good-looking open world they can open in a browser tab and share scores and challenges with each other.

## Key metrics

- **Boots clean** - boots in under 15 s on a MacBook Air, zero console errors in the smoke test.
- **Frame rate** - Medium holds 60 fps on a MacBook Air during the bench drive; Oliver's [perf] logs.
- **Missing-assets list** - count of placeholder or code-built assets left (PRD §8); zero at 1.0.
- **Playtest bug count** - open bugs from Oliver's playtests per release.

## Tracks

### Reuse first

Public assets through the 3D Asset Server and forked open-source systems instead of hand-built art and code.

_Why it serves the approach:_ cheapest path to a game that does not look coded.

### Vertical slice, then rollout

One district at final quality, then the rest of the city.

_Why it serves the approach:_ proves feel and look before more features.

### Stability and feel

Boot reliability, controls, camera, driving, and fixing playtest bugs first.

_Why it serves the approach:_ priorities 1 and 2 come before anything new.

## Not working on

- Multiplayer, online leaderboards, accounts or any backend
- Story missions, a second character, phone UI
- Touch and mobile
- Rockstar IP, or anything from GTA game files

## Marketing

**One-liner:** An original neon-Miami crime sandbox for the Every community, in your browser.
