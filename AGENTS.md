# AGENTS.md

Agent operating notes for **ProcPlanet**: a seeded, Earth-like planet generated in the browser and shown as a 3D globe (Vite + TypeScript strict, three.js `three/webgpu`, `@pierre/ecs`). What it is meant to be: [README.md](README.md) and [docs/decisions.md](docs/decisions.md).

## Commands

- Dev server: `npm run dev` (port 5181; ProcUniverse uses 5180)
- Build: `npm run build` (runs `tsc -b`, then `vite build`)
- Lint: `npm run lint` / `npm run lint:fix`
- Test: `npm test` runs every Vitest project; `npm run test:watch`
- Coverage: `npm run test:coverage` (generator project only; fails below 90% of lines in `src/planet`)
- Bench: `npm run bench` times the generation pipeline at N = 256 and 512 (logged, never asserted)
- Browser tests need Chromium once: `npx playwright install chromium`

Run lint, test and build before considering work done.

## Layout

Folders appear as the work in [docs/plans/globe.md](docs/plans/globe.md) lands.

- `src/planet/`: the generator. Pure TypeScript over typed arrays: `grid.ts` (cube-sphere, with shared direction and neighbour tables), `grid-transfer.ts` (values between a grid and a coarser one), `distance.ts` and `quantile.ts` (distance fields, area-weighted levels), `drainage.ts` (Priority-Flood, lakes, accumulation down the drainage tree), `biomes.ts` (biome ids, names, the dry-land classifier), `settings.ts`, `planet-data.ts`, `stages/` (one module per stage), `pipeline.ts`.
- `src/worker/`: the dedicated generation worker (`generation.worker.ts`), its message `protocol.ts`, the testable `handler.ts` (snapshot and progress throttling) and the page-side `client.ts` (one worker per generation, terminated to cancel).
- `src/render/`: three.js with TSL: face meshes, per-face data textures, one color function per map mode, palettes.
- `src/app/`: wiring on `@pierre/ecs` (frame loop, input, camera, picking), the lil-gui panel, the HUD, URL state, the look knobs (`look.ts`: biome colours and shading, copied as JSON).
- `src/gallery/`: the development gallery page (`gallery.html`, a grid of small globes for consecutive seeds in one map mode). `gallery.html` is not a Vite entry, so the build never includes it; open `/gallery.html` on the dev server, or the panel's "Open gallery (dev)" with the current settings.
- `src/test/`: helpers shared by tests (backend selection, read-back).
- `scripts/`: scripts run with `jiti` (`bench.ts`), which loads the extensionless TypeScript imports that plain Node does not.
- `src/style.css`: global styles and color tokens (`--color-bg`, `--color-text`, `--color-muted`, `--color-accent`), light and dark.
- `index.html`: Vite entry; `%APP_NAME%` is replaced from `brand.json` at build time.

Docs map:

- [docs/roadmap.md](docs/roadmap.md): milestones M1 to M3.
- [docs/plans/](docs/plans/): the plan in progress, deleted when finished.
- [docs/generation.md](docs/generation.md): how each generation stage works, as built.
- [docs/decisions.md](docs/decisions.md): why the architecture is what it is.
- [docs/backlog.md](docs/backlog.md): everything not done.
- [docs/research/](docs/research/): `planet-generation.md` (the M1 recipe) and `zoom-and-detail.md` (M2 and M3), until decided and deleted.

## Invariants

- **Same seed, same planet.** Seed plus settings fully define the planet; generated data is never stored. Each stage draws from its own RNG stream, seeded by hashing the seed with the stage name.
- **`src/planet/` never imports the DOM or three.js**, only `@pierre/ecs` RNG and noise. It runs in the worker and in Node unit tests.
- **Renderers read planet data only** and never feed back into generation.
- **Data stays in metres**; the scene unit is the planet radius.
- The app name comes from `brand.json`; never hard-code it in `index.html`.

## Conventions

- Colors come from the tokens in `src/style.css`, which follow the OS dark mode; never hard-code a color in the UI. Never carry meaning by color alone: pair it with text, a shape or a line style.
- Import from `@/…` instead of long relative paths.
- Co-locate tests with source as `<name>.test.ts`; browser tests are `<name>.browser.test.ts`.
- 2-space indent, single quotes, semicolons (enforced by ESLint).
- ESLint (`@antfu/eslint-config`) sorts interface members with `id` and `name` first, and imports as one flat list; a comment line starts a new sorting partition.
- three.js APIs change between releases: check the current ones with context7 before writing TSL or renderer code. ProcUniverse's `src/render/three/` (`S:/Dev/Web/Games/ProcUniverse`) shows working TSL patterns.

## Engine

`@pierre/ecs` is installed as `file:../Entity-Cornponent-System-Engine`. Search its catalog, `../Entity-Cornponent-System-Engine/docs/agent/engine-api.md`, before writing a helper (RNG, noise, camera-3d picking, math, worker-pool). Engine gaps are reported to the user, never patched from here: never edit the engine repository.

## Testing

- **Unit tests are the backbone** (Vitest, `planet` project, Node environment): grid maths through seeded random sweeps; settings and URL; each stage's rules on small synthetic worlds; whole-pipeline invariants over a fixed list of seeds; worker message handling against a fake worker; palettes.
- **Browser tests** (Vitest browser mode with Playwright, headless Chromium on the local GPU) run in two projects, `browser-webgpu` and `browser-webgl2`; a test reads its backend with `inject('backend')`. They use tolerant read-back assertions on small synthetic planets (colors of known regions, day brighter than night, a map-mode switch changing colors), never exact screenshot comparison, and cover the app flows (boot, seed to URL and back to the same data hash, every map mode and lighting, watching, the real worker).
- **Reliability:** the app exposes a readiness signal and the planet's data hash to tests; camera smoothing and watching pace are off in tests; no fixed sleeps. Failed browser tests keep screenshots in the gitignored `.vitest/attachments/`; `src/test/read-back.ts` draws each read-back frame into the page, so the screenshot shows what was rendered.
- **CI** has no GPU: it runs every project except `browser-webgpu`, so browser tests run on WebGL2 with software rendering. It checks the game out into `procplanet/` and the engine into `Entity-Cornponent-System-Engine/` beside it, pinned by `ref:` in `.github/workflows/ci.yml`; bump that ref when the game needs a newer engine commit.
- **Agents never drive the running app by hand** (no dev server plus browser sessions): they read failure screenshots. Pierre judges looks; the gallery page helps.
