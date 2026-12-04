# Agent instructions: Grand Theft Every

Read this before any work in this repo. It applies to every agent (Claude Code, Codex, Every Agent, others). `CLAUDE.md` points here.

## What this is
An original open-world crime sandbox that runs in the browser (three.js WebGPU + Rapier, TypeScript, esbuild). Free, non-commercial, GPL-3.0 code. Played from one Commons link.

**Sources of truth (in this repo):**
- [docs/product/PRD.md](docs/product/PRD.md): the build spec. Phases, acceptance tests, rules.
- [docs/research/brief.md](docs/research/brief.md): prior art, asset sources and download recipes, tool chain.
- [STRATEGY.md](STRATEGY.md): what we are building and why, in one page.
- [docs/PROGRESS.md](docs/PROGRESS.md): current state per system, Custom decisions log, Later list. Resume here.
- [docs/plans/](docs/plans/): CE plans, one per release or phase.
- [docs/solutions/](docs/solutions/): solved problems (search before debugging).
- [CONCEPTS.md](CONCEPTS.md): project vocabulary.

The PRD and the research brief moved here from Proof on 2026-12-04. The repo copies win over any older copy.

## Hard rules
1. **Public repo: never commit tokenized links.** No Proof links with `?token=`, no Commons share links (`view_token=`), no API keys. Not in code, docs, the changelog, `version.json`, commit messages or PR bodies. The Commons share link lives only in the Slack build thread and agent memory.
2. **Hosting is Commons only.** Not GitHub Pages, not Vercel. One Commons space, sharing enabled once, never re-enabled (that rotates the link for everyone).
3. **No GTA files, no reverse-engineering code, no Rockstar IP.** Never use, decode or copy anything from GTA game files or from repos derived from them (models, textures, maps, road data, handling values, audio, names). Patterns and general ideas only. No Rockstar/Take-Two names, logos, fonts, music or place names (no "Vice City", no "Leonida" as a place).
4. **Reuse first.** Before writing any system or making any asset, look for an existing one:
   - **Code:** fork or vendor open-source code with its licence notice (MIT, Apache-2.0, BSD, MPL, LGPL and GPL are all fine; the repo is GPL-3.0). bridge-mind/leonida and 2600th/Kinema (both MIT) built their art in code too, so take their **code** for structure and systems, never their art approach. Repos with no licence (e.g. miami-drive) are patterns only.
   - **Assets: public first, through the 3D Asset Server.** Search it first for every model, material, HDRI, sound or pack (`search_assets` → `get_asset` → download `selection.bundleUrl`). Base characters: Quaternius Universal Base Characters + Universal Animation Library; peds and cops from Microsoft Rocketbox or Quaternius bases. Buildings: Quaternius Downtown City MegaKit and other modular kits. Then the sources and download recipes in the brief (§5, §8, §10).
   - **Kiln** ([instruktlabs/kiln](https://github.com/instruktlabs/kiln), code → GLB) only when nothing public fits on licence or quality.
   - **Log every custom decision** (custom code, Kiln model, code-built placeholder) as one line under "Custom decisions" in docs/PROGRESS.md, with the reason. A placeholder also gets a row in the missing-assets list (PRD §8).
   - Every shipped asset gets an `assets/ASSETS.md` row (name, source, author, licence).
5. **TypeScript only for v1.** The Rust/WASM sim was dropped. Revisit WASM only if the bench shows simulation above 2 ms per frame on a MacBook Air.
6. **Never start new work on a failing test or console error.** Fix it first.

## Workflow: Compound Engineering for every phase
Every phase or release runs this loop, in order:
1. **ce-plan**: write or deepen a plan in `docs/plans/YYYY-MM-DD-NNN-<type>-<name>-plan.md`.
2. **ce-work**: implement on a branch; one PR per release.
3. **ce-code-review**: review the diff before asking for merge.
4. **ce-test-browser**: run the in-game autotests and the headless smoke test (`python3 tools/smoke.py`), plus screenshots.
5. **ce-compound**: one `docs/solutions/` write-up per real problem solved (root cause, fix, prevention).

Use **ce-debug** for any bug (root cause, not symptom). Use **ce-brainstorm** only when scope is genuinely open. Search `docs/solutions/` before debugging anything that smells familiar.

## Versioning (semver)
| Bump | When | Example |
|---|---|---|
| Patch `x.y.Z` | bug fixes only | 0.6.1 |
| Minor `x.Y.0` | new features or systems | 0.7.0 |
| Major `X.0.0` | 1.0.0 = the PRD is complete; later majors break saves or change core gameplay | 1.0.0 |

Every release updates `version.json` (version + What's New notes) and `docs/CHANGELOG.md`. Publish patches and minors to Commons without fanfare; announce minor and major versions in the Slack build thread.

## Working habits
- The GitHub repo is the source of record. Push a branch after each working change. The Every Agent durable workspace is a scratch cache: save it after every fix or about every 20 minutes, never only at the end of a phase.
- Merges: Oliver merges, or replies a plain one-word "yes" per PR for the agent to merge. Once the agent auto-merge workflow (PR #6) is on main, agent PRs merge themselves after CI passes.
- Dev logs stay on (`[boot]`, `[perf]`, `[fx]`, `[gpu]`, `[physics]`...). Ask Oliver for his Chrome console output when a bug only shows on his Mac.
- Headless Chromium renders WebGPU with SwiftShader, which drops the device after a few seconds. Real-Mac frame rates come from Oliver's bench numbers, not the sandbox.

## Commands
```bash
npm ci
npm test                 # vitest unit tests
npm run build            # dist/
python3 tools/smoke.py   # headless autotests on WebGL2 and WebGPU (long; run in the background)
```
In the browser: `?autotest=all`, `?bench`, `?perf` (F3), `?renderer=webgl|webgpu`, `?preset=low|medium|high|ultra`.
