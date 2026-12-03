# Contributing

## Workflow
- Work happens on a branch per change and lands through a pull request into `main`.
- Development follows the Compound Engineering loop: plan → work → debug (root-cause, not symptom) → browser test → code review → capture the learning in `docs/solutions/`.
- Never start new work on top of a failing test or console error. Fix it first.

## Versioning (semver)
| Bump | When | Example |
|---|---|---|
| Patch `x.y.Z` | bug fixes only | 0.6.1 |
| Minor `x.Y.0` | new features or systems | 0.7.0 |
| Major `X.0.0` | 1.0.0 = the full spec is complete; later majors break saves or change core gameplay | 1.0.0 |

Every release updates `version.json` (version + What's New notes) and `docs/CHANGELOG.md`. Saves carry the version so old saves can be migrated.

## Testing
- `npm test`: unit tests (city generation, saves, jobs, challenges…)
- `npm run build`: must succeed with no warnings you introduced
- `python3 tools/smoke.py`: boots the built game headless, runs every in-game autotest on WebGL2 and WebGPU, captures screenshots and fails on any console error
- In the browser: `?autotest=all` runs the same autotests; F3 opens the debug overlay

## Performance budget
Medium preset holds 60 fps on a MacBook Air (Apple silicon). Check with `?bench` before and after anything that adds draw calls, lights or post-processing.

## Asset and code rules
- Nothing extracted from GTA game files: no models, textures, map data, handling numbers, audio or names.
- No Rockstar/Take-Two logos, music or place names.
- No code copied from GPL-licensed projects. MIT/Apache/CC0 code and assets are fine when credited in `assets/ASSETS.md`.
- Every product tie-ins sit behind the branding flag (`EVERY_BRANDING=false` at build time or `?branding=off`).
