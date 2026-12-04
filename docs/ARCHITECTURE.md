# Architecture

## Boot
`main.ts` → `Game`: settings + save → renderer (WebGPU or WebGL2) → physics (Rapier) → city generation → system registry `initAll` → shader precompile → title screen. Each step reports progress to the loading screen.

## Systems
Each gameplay feature is an isolated system registered with the core registry (init / update / dispose). A crash in one system is caught and logged without taking the game down. `?systems=a,b` boots a subset for debugging.

## Simulation
Fixed-tick simulation (physics, traffic, peds, police) is decoupled from rendering. Traffic and pedestrians run as one TypeScript batch call per tick over typed arrays (src/systems/traffic/sim.ts). The Rust/WASM twin was removed in 2026-12 (TypeScript was faster on real hardware).

## Data
Tuning lives in `src/data/` tables (vehicles, weapons, heat, economy, presets, text). All player-facing names are in one text table, so renaming the city or a brand is a single change.

## Saves
Autosave to local storage every 60 s, plus export/import to a file. Saves are versioned and validated; damaged saves fall back to the last good copy.

## Publishing
`npm run build` produces a static `dist/` that is published as a static site. No backend.
