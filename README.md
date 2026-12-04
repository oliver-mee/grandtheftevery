# Grand Theft Every

An original open-world crime sandbox that runs entirely in the browser. Set in **Everglade Bay**, a made-up Florida city. Free, non-commercial and made for the Every community.

> Not affiliated with or endorsed by Rockstar Games or Take-Two Interactive. All city names, brands and art are original.

## Stack
- **Rendering:** Three.js (WebGPU, with automatic WebGL2 fallback)
- **Physics:** Rapier (`@dimforge/rapier3d-compat`, single-threaded)
- **Simulation:** TypeScript batch sim for traffic and pedestrians (one call per fixed tick over typed arrays).
- **Audio:** Tone.js (music, radio and SFX are generated live)
- **Build:** esbuild bundle → static `dist/` (no server needed)
- **Tests:** Vitest unit tests + a headless Playwright smoke test that runs the in-game autotests on WebGL2 and WebGPU

## Getting started
```bash
nvm use            # Node 22
npm ci
npm test           # unit tests
npm run build      # outputs dist/
npx serve dist     # open http://localhost:3000
```

## Handy URL parameters
| Param | Effect |
|---|---|
| `renderer=webgl` / `renderer=webgpu` | Force a graphics backend |
| `preset=low\|medium\|high\|ultra` | Force a graphics preset |
| `bench` (or `bench=60`) | Run the benchmark drive |
| `seed=<n>` | Generate the city from a different seed |
| `branding=off` | Swap Every product tie-ins for invented brands |
| `perf` | Open the F3 debug overlay on start |
| `nofx` | Disable advanced post-processing |

## Layout
```
src/
  core/      game loop, events, system registry, saves, debug harness
  render/    renderer, presets, post-processing
  world/     seeded city generation
  systems/   player, vehicles, traffic, peds, police, combat, jobs, safehouse, audio...
  data/      tuning tables (vehicles, weapons, heat, economy, text)
  ui/        menus, HUD, map
assets/           source + dist assets, ASSETS.md credits
tests/            Vitest unit tests
tools/            build script, smoke/screenshot tools
docs/             CHANGELOG, PROGRESS, solutions (learnings)
```

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md) for the versioning, testing and asset rules.

## Credits
Third-party code and assets are listed in `assets/ASSETS.md` and shown in the in-game Credits screen.
