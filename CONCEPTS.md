# Concepts

Shared vocabulary for Grand Theft Every. Short definitions; the PRD has the full rules.

- **Everglade Bay** - the fictional Florida city the game is set in.
- **Heat** - crime score; stars appear at 20/50/90/140/200 heat and set the police response.
- **WASTED / BUSTED** - death and arrest screens; both respawn the player and cost 10% of cash.
- **Preset** - graphics level (Low, Medium, High, Ultra). **Auto** picks one with a hidden benchmark.
- **Renderer / backend** - WebGPU (default) or WebGL2 (fallback, or forced with ?renderer=webgl).
- **Autotest** - a scripted in-game test run with ?autotest=<name>; the headless smoke test runs them all.
- **Smoke test** - tools/smoke.py: boots the build headless on WebGL2 and WebGPU, runs every autotest, fails on console errors.
- **Bench** - ?bench: a fixed 60 s drive that reports fps for real-hardware checks.
- **Dev logs** - console channels ([boot], [perf], [fx], [gpu], [physics], [asset], [error], [input]) used to debug on Oliver's Mac.
- **Missing-assets list** - the asset guardrail's tracked list of things still placeholder or code-built (PRD §8); must be empty at 1.0.
- **Custom decision** - any custom code, Kiln model or placeholder, logged with a reason in docs/PROGRESS.md.
- **3D Asset Server** - Oliver's connected asset search MCP; first stop for every asset.
- **Kiln** - code-to-GLB model generator; fallback only when nothing public fits.
- **Vertical slice** - Phase 3a: one district at final quality before expanding.
- **Placement list** - JSON list per 200 m chunk of asset id + transform (PRD §3.6b).
- **Commons** - Every's static hosting; one space, one share link, never committed to the repo.
- **EVERY_BRANDING** - build flag that swaps Every product tie-ins for invented brands.
