# M1 Globe

Status: M1.4 done and committed; next open item M1.5 Climate.

## Goal

Turn a seed into a believable Earth-like planet within a few seconds and show it whole on a globe to turn and zoom: plates, mountains, erosion, climate, rivers, ice and biomes appear live while it generates, every data layer has a map mode, and a first stylized look shows it lit by a sun or evenly.

## Acceptance criteria

- AC1 WHEN the app loads, THE SYSTEM SHALL show the whole planet fitting the screen; dragging turns it like a ball, free over the poles, and the wheel zooms between that view and 1.1 planet radii. Check: browser test (drag and wheel move the view, zoom stops at both limits); Pierre's look.
- AC2 The same seed and settings give byte-identical planet data. Check: unit test hashing every layer.
- AC3 WHEN generating at default settings with watching off, THE SYSTEM SHALL finish within 5 s on the dev machine while the globe keeps rendering and responding. Check: benchmark test logging the duration (not asserted in CI); Pierre's look.
- AC4 WHEN watching is on, THE SYSTEM SHALL show each stage as it runs, in that stage's map mode, for at least 0.5 s, then return to the chosen map mode. Check: unit test on the event sequence; Pierre's look.
- AC5 WHEN the seed or a setting changes, THE SYSTEM SHALL cancel a running generation, regenerate, and write the seed and changed settings to the URL; loading that URL rebuilds the same planet. Without a seed in the URL, a random one is picked and written. Check: unit test of the URL round trip; browser test that mounting the app from the written URL gives the same data hash; Pierre's look.
- AC6 Ocean coverage lands within 1 percentage point of the setting, 0% and 100% included. Check: unit test over several seeds and coverages.
- AC7 Colliding continents raise wide mountain belts; ocean diving under a continent raises a coastal range with volcanoes; ocean–ocean convergence raises an island arc; diverging oceanic plates raise a ridge. Check: unit tests on synthetic two-plate set-ups.
- AC8 Temperature falls with latitude and by about 6.5 °C per km of altitude; a ridge across the wind leaves its windward side wetter than its lee; deserts are more frequent between 15° and 35° latitude than within 10° of the equator. Check: unit tests on synthetic set-ups and generated planets.
- AC9 Every river segment runs to a lower or equal cell and ends in the ocean or a lake; no undrained pit remains outside lakes; closed lakes in dry climates become salt flats. Check: unit tests.
- AC10 Across 20 seeds at default settings every starter biome appears, no tropical rainforest has an annual mean below 18 °C, and no ice sheet has one above 0 °C. Check: unit test.
- AC11 Map modes: biomes (the default look), elevation, plates, temperature and precipitation (June, December, annual), wind, drainage. Each has a legend, and hovering a point shows its latitude, longitude and main layer values. Check: browser test cycling every mode without errors; Pierre's look.
- AC12 Sun lighting gives a day side, a night side and a soft twilight band; even lighting lights the whole globe; relief stays readable in both. Check: browser test (sunlit: the day side is clearly brighter than the night side; even: both sides within a small margin); Pierre's look.
- AC13 No seam shows along cube-face edges in any map mode. Check: unit test that face border texels equal the neighbouring face's values; Pierre's look.
- AC14 Out-of-range settings from the URL are clamped; a failed generation shows a message and keeps the previous planet; `?webgl` forces the WebGL2 fallback; without WebGPU or WebGL2 a notice replaces the globe. Check: unit tests; Pierre's look.
- AC15 No meaning relies on color alone: legends name every color, the hover readout names the biome and values, plate boundary types differ by line style. Check: review.
- AC16 Lint, build, unit tests, browser tests on both backends and the coverage threshold pass. Check: `npm run lint`, `npm run build`, `npm test`, `npm run test:coverage`.

## Design

Generation follows [../research/planet-generation.md](../research/planet-generation.md) with its recommended options: cube-sphere grid (O1), static plates (O4), heuristic two-season climate (O6), stream-power erosion with uplift plus thermal smoothing and Priority-Flood (O8, O10), Whittaker-style biomes (O12). Stage order: plates, relief, climate (first pass), erosion, climate (final), water, biomes.

- **`src/planet/`, the generator**: pure TypeScript over typed arrays; never imports the DOM or three.js, only `@pierre/ecs` RNG and noise; runs in the worker and in unit tests.
  - `grid.ts`: cube-sphere grid with the equal-angle projection, N×N cells per face (N = 256 by default, 512 as an option, 32 to 64 in tests): cell to unit vector and back, 4- and 8-neighbours across face edges, cell area, bilinear sampling at any direction.
  - `settings.ts`: `PlanetSettings` (seed, resolution, radius, ocean coverage, plate count, continent fragmentation, mountain height, temperature offset, rainfall factor, axial tilt) with defaults, clamping and URL encoding.
  - `planet-data.ts`: one typed array per layer and cell (elevation in metres, plate, crust, boundary type and distance, uplift, volcanism, temperature, precipitation and wind per season, drainage receiver, discharge, lake level, ice, biome) plus the river segments.
  - `stages/`: one module per stage, each taking the data and a context (settings, its own RNG stream seeded by hashing the seed with the stage name, `emit` for snapshots).
  - `pipeline.ts`: runs the stages and emits stage-start, progress, snapshot and done events.
- **`src/worker/`**: a dedicated generation worker posting events with transferred copies of the changed layers, snapshots capped near 10 per second; a settings change terminates it and starts a new one. The engine's `worker-pool` returns one result per job, which suits M2's tile jobs rather than this event stream.
- **`src/render/`**: three.js `three/webgpu` with TSL, reading planet data only. Six face meshes; per-face data textures with a one-texel border copied from neighbouring faces; one TSL color function per map mode; river lines widening with discharge; the sun as a directional light with an even-lighting switch; optional radial relief exaggeration. The scene unit is the planet radius; data stays in metres. ProcUniverse's `src/render/three/` (`planet-material.ts`, `atmosphere-material.ts`) shows working TSL patterns; current APIs are checked with context7.
- **`src/app/`**: wiring on `@pierre/ecs` (frame loop, input, `camera-3d` picking, stats); a globe camera that keeps the grabbed point under the cursor and zooms smoothly; the lil-gui panel (seed and randomize, settings, map mode, season, lighting, watching, relief exaggeration, look knobs, copy and paste of settings as JSON); the HUD (progress bar with stage name, legend, hover readout, notices) on the theme tokens of `style.css`; URL state.
- **Watching**: stages emit intermediate snapshots (plates growing, uplift rising, erosion every few steps, moisture sweeps, rivers appearing, biomes filling in). Each stage shows in its map mode (plates; elevation for relief and erosion; precipitation for climate; drainage for water; biomes) for at least 0.5 s. Watching off applies only the final result.
- **First look**: the biomes map mode with flat stylized biome colors, gentle relief shading, ocean shaded by depth and river lines. Palettes live in `src/render/palettes.ts`; continuous modes use color-blind-safe ramps that also change in lightness.
- **Edge cases**: 0% ocean (no moisture source, so deserts are fine) and 100% (no land); no NaN at the poles or where winds flip at the equator; cube-face edges; settings changed mid-generation; worker errors.
- **Testing**, all in Vitest and run by `npm test`:
  - Unit tests, the backbone, in the Node environment: grid maths through seeded random sweeps; settings and URL; each stage's rules on small synthetic worlds (two-plate set-ups, a ridge across the wind, a closed basin in a dry climate); whole-pipeline invariants over a fixed list of seeds (determinism, coverage, river, lake and biome rules, sanity bands such as the share of land that is desert or mountain); worker message handling against a fake worker; palettes (continuous ramps monotonic in lightness, a legend label for every color). `npm run test:coverage` fails below 90% of lines in `src/planet`.
  - Browser tests (Vitest browser mode with Playwright, headless Chromium on the local GPU), run once on WebGPU and once on forced WebGL2: renderer checks on small synthetic planets, read back through a render target with tolerant assertions only (colors of known regions in even lighting, day brighter than night, a map-mode switch changing colors), never exact screenshot comparison; app flows (boot to a ready planet, seed to URL and back to the same data hash, every map mode and lighting without errors or WebGPU validation messages, watching on and off, the real worker end to end).
  - Reliability rules: the app exposes a readiness signal and the planet's data hash to tests; camera smoothing and watching pace are off in tests; no fixed sleeps; failure screenshots are kept in a gitignored folder for diagnosis. In CI, without a GPU, browser tests run on WebGL2 with software rendering, or are limited to local runs if that proves unreliable.
  - No separate end-to-end suite: the app-flow browser tests cover those paths in the same runner. Agents never drive the running app by hand; they read failure screenshots. Pierre judges looks, helped by the gallery page (M1.8). `npm run bench` times the pipeline (logged, never asserted).
- **Dependencies, approved with this plan**: runtime `three` (newest the 7-day release gate allows: 0.186.1 today, 0.187.0 from 6 November), `lil-gui`, `@pierre/ecs` as `file:../Entity-Cornponent-System-Engine`; dev `@types/three` and create-corniflex's Vitest browser mode with Playwright.

## Checklist

### M1.1 Scaffold and docs

- [x] Scaffold here with `npx S:/Dev/Web/Packages/create-corniflex . --overwrite --browser-tests --yes`, install, add the dependencies above; app name ProcPlanet; dev server on port 5181 (ProcUniverse uses 5180).
- [x] `AGENTS.md`: commands, layout (above), docs map, invariants (same seed, same planet; `src/planet` never imports the DOM or three.js; renderers read planet data only), engine notes (search `engine-api.md` before writing a helper; engine gaps are reported, not patched), the testing rules of the Design's Testing part.
- [x] Test set-up: generator tests in the Node environment; browser projects for WebGPU and forced WebGL2; the coverage threshold; a gitignored folder for failure screenshots; a `bench` script.
- [x] `docs/decisions.md`: D1 data separate from looks, stylized first (not photo-realism: uncanny valley); D2 one cube-sphere grid for simulation, storage and tiles (not hexagons, irregular points or latitude/longitude); D3 three.js `three/webgpu` (not raw WebGPU, CesiumJS, Babylon.js); D4 generation on the CPU in a worker (GPU compute only where measured too slow); D5 static plates first (time-stepped tectonics later).
- [x] `docs/backlog.md`: the concept's ideas without a milestone and its open questions; `README.md`: description and run instructions; delete `docs/research/concept.md` and repoint the other research docs' links to it.
- Visible after: nothing: tooling and docs only.
- Needs you: nothing.
- Decided during the run: CI runs `npm test -- --project "!browser-webgpu"`, so the GitHub runner (no GPU) runs the unit tests and the WebGL2 browser project only. Why: the WebGPU project needs a real GPU adapter, and the plan allows limiting it to local runs. Alternative: run both and accept software-WebGPU flakiness. Change: edit the `npm test` line of `.github/workflows/ci.yml`.
- Decided during the run: the unit tests split into a `planet` project (Node environment: `src/planet`, `src/worker`) and a `unit` project (jsdom: the rest); `npm run test:coverage` runs only `planet` with a 90% line threshold on `src/planet/**`. Why: the generator must never touch the DOM, and browser coverage would mix in the renderer. Alternative: one jsdom project. Change: `vite.config.ts`.
- Decided during the run: browser projects use Playwright's `channel: 'chromium'` (new headless mode, real Chromium with GPU access) with `--enable-unsafe-webgpu`, and `src/test/backend.browser.test.ts` checks that each project really has its backend. Why: the old headless shell has no WebGPU. Alternative: the default headless shell, WebGL2 only. Change: `provider` in `vite.config.ts`.
- Decided during the run: `npm run bench` is a script that prints a notice until `src/planet/pipeline.ts` exports `generatePlanet`; M1.3 and M1.6 adapt its call to the real pipeline. The sample example module and tests of the scaffold are removed, and `server.strictPort` is on so the dev server never silently moves off port 5181.

### M1.2 Globe viewer

- [x] `grid.ts` with tests at N = 32: every cell's direction maps back to it; neighbour relations are symmetric across all 12 face edges; total area matches the sphere within 0.1%; largest to smallest cell area at most 1.45.
- [x] Face meshes and bordered data textures (test: border texels equal the neighbouring face's), with placeholder map modes "grid" (face tints and a cell checker) and "noise" (3D fBm, land above zero).
- [x] Globe camera (AC1), sun and even lighting, stats overlay, hover readout of latitude, longitude, face and cell.
- [x] Renderer start-up with WebGPU, WebGL2 fallback, `?webgl` and the no-GPU notice; panel with map mode and lighting.
- [x] Test hooks (readiness signal, data hash) and a render-target read-back helper; browser tests: the app boots on a fixed seed, the frame is not uniform, drag and wheel move the view within the zoom limits, map modes and lighting switch without errors, and sunlit and even lighting meet AC12.
- Visible after: a sunlit placeholder planet that turns, zooms, switches lighting and names the point under the cursor.
- Needs you: try rotating, zooming and both lightings (at the end).
- Decided during the run: pointer drag and wheel are handled with DOM events on the canvas, not the engine's input module; the frame loop (`AnimationFrameTickSource`), camera-3d picking (`screenPointToRay`), `FrameStats`, math and noise come from `@pierre/ecs`. Why: dragging needs the pointer position on every move and the wheel delta, which the action-level input module does not give. Alternative: `PointerProvider` plus per-frame polling. Change: `src/app/app.ts`.
- Decided during the run: the stats overlay is a DOM text line fed by the engine's `FrameStats`, not the engine's `drawStatsOverlay`. Why: that overlay hard-codes its colours, and the project's UI uses the theme tokens. Alternative: a 2D canvas over the globe. Change: `src/app/hud.ts`, `src/app/app.ts`.
- Decided during the run: the globe is shaded by custom TSL on `MeshBasicNodeMaterial` (sun direction uniform, a smooth twilight band, relief from the data texture's gradient, even lighting that shades slopes against a light following the camera) instead of three.js lights. Why: the twilight band and a uniform even look need control that standard lights do not give. Alternative: `MeshStandardNodeMaterial` with a directional light plus an ambient light. Change: `faceColor` in `src/render/globe.ts`.
- Decided during the run: elevation data textures are half-float with linear filtering (about 1 m resolution at sea level, 8 m at 8 km), not float32. Why: linear filtering of float32 needs an optional feature on both backends; half-float is filterable everywhere. Alternative: float32 with nearest filtering and manual interpolation. Change: `Globe` constructor in `src/render/globe.ts`.
- Decided during the run: `.vitest` is added to `.gitignore` and `lil-gui`, `three/tsl`, `three/webgpu` to `optimizeDeps.include` in `vite.config.ts`. Why: Vitest 5 writes failure screenshots to `.vitest/attachments`, and unlisted dependencies made Vite reload mid-run. Alternative: none worth it. Change: those two files.

### M1.3 Generation pipeline

- [x] `settings.ts` with tested clamping and URL round trip; `planet-data.ts`; per-stage RNG streams; `pipeline.ts` with a provisional relief stage (fBm continents, sea level by percentile) that M1.4 replaces.
- [x] Worker, snapshots, cancellation and error handling (AC5, AC14); progress bar; watching and its toggle (AC4); seed field and randomize; copy and paste of settings JSON.
- [x] Tests for AC2, AC4 and AC6.
- Visible after: a new seed rebuilds the planet live behind a progress bar; the URL reproduces it.
- Needs you: nothing.
- Decided during the run: watching is on by default, with each stage held 0.5 s (`STAGE_MIN_MS` in `src/app/watch.ts`); `WatchDirector` replays the worker's events at that pace and merges waiting snapshots. Why: the plan says stages show for at least 0.5 s and AC3 names "watching off" as the fast case, so the default is the showpiece. Alternative: off by default. Change: `watching` in `mountApp`'s state (`src/app/app.ts`).
- Decided during the run: the seed is an unsigned 32-bit number; the URL carries the seed always and every other setting only when it differs from its default (keys `res`, `ocean`, `plates`, `frag`, `mountains`, `temp`, `rain`, `tilt`, `radius`); URL values override the app's own options, and other parameters such as `webgl` are kept. Why: short, stable URLs and numeric seeds the noise functions take directly. Alternative: text seeds, or writing every setting. Change: `src/planet/settings.ts`.
- Decided during the run: all ten settings exist in `settings.ts` with ranges, clamping and URL keys now, but the panel shows only seed, ocean coverage, resolution and watching until the stage that uses each other setting lands (M1.4 and M1.5); the provisional relief reads only the ocean coverage. The planet radius has no consumer yet (B11).
- Decided during the run: one worker per generation, terminated when it finishes, fails or is replaced. The handler posts snapshots at most every 100 ms and holds the newest back until the next stage starts, so a stage's last state is not lost. Why: terminating is the plan's cancellation and the simplest way to make it certain. Alternative: reuse one worker with cooperative cancellation. Change: `src/worker/client.ts`.
- Decided during the run: a failed generation toasts the error, restores the previous planet and its settings (panel and URL included); a first-ever failure leaves the globe hidden with the toast. The provisional relief adds noise octaves one at a time and snapshots after each, so watching shows continents gaining detail. The map mode `noise` is renamed `elevation` and `placeholder.ts` is removed.
- Decided during the run: `npm run bench` runs `scripts/bench.ts` with `jiti` (already a dev dependency) because plain Node cannot load the extensionless TypeScript imports, and Vitest 5 offered no `bench` function. First timings, default settings, provisional relief: N=256 about 0.4 s, N=512 about 1.5 s (M1.6 re-times the full pipeline).

### M1.4 Plates and relief

- [x] Plates stage: flood-fill growth, rigid rotations, continental crust regions, boundary classification, uplift profiles, hotspot chains, old belts, crust age.
- [x] Relief stage: ocean floor by crust age, shelves and slopes, interiors, ridged and domain-warped noise scaled by tectonic activity, sea level by percentile; relief exaggeration slider.
- [x] Plates mode (plate tints, boundary lines styled per type, motion arrows) and elevation mode, with legends; settings for plate count, continent fragmentation, mountain height and ocean coverage.
- [x] Tests for AC6 and AC7; `docs/generation.md` gains its plates and relief sections.
- Visible after: continents with mountain belts along collisions, island arcs and ocean ridges; watching shows plates growing and mountains rising.
- Needs you: look at a few seeds in the plates and elevation modes (at the end).
- Decided during the run: the plate motion arrows are flat triangles in the scene (`src/render/plate-arrows.ts`), one per plate at the plate's cell nearest its centre, built from two per-cell layers `velocityEast` and `velocityNorth` (cm/yr); a pale wider copy sits under a dark one so they read on every tint. Why: pipeline events carry per-cell layers only, and the arrows need nothing else. Alternative: plate poles in `PlanetData` beside the layers, or arrows drawn in the shader. Change: `plate-arrows.ts` and `ARROW_LAYERS` in `globe.ts`.
- Decided during the run: boundary line styles are dash patterns (on and off lengths in degrees along the line) defined once in `src/render/palettes.ts`; the plates shader chops the one-to-two-cell-wide boundary lines by `(s + t) * 90` degrees on the face, and the legend draws the same pattern as an SVG sample, so a style is told by its pattern and not by colour. Why: AC15. Alternative: colour-coded lines with labels only. Change: `BOUNDARY_STYLES`.
- Decided during the run: relief exaggeration is a panel slider (0 to 50, default 0, so the planet is a plain sphere) that lifts land radially by vertex displacement in the elevation mode only, sampling the elevation texture in the vertex stage; sea floor stays flat and the plates and grid modes ignore it. Why: arrows and boundary lines sit on the sphere, and a flat default keeps picking exact. Alternative: default on, or also in the other modes. Change: `displacedPosition` in `globe.ts`, the `reliefExaggeration` state in `app.ts`.
- Decided during the run: elevation is the raw height in metres (ocean floor by crust age, shelf and slope from the distance to the continental crust edge, interior noise, uplift, ridged noise) minus a sea level found by area-weighted percentile, then limited by a strictly increasing soft curve (about 9 km up, 11 km down) so the coverage stays exact at 0% and 100%. Why: the coverage setting then decides sea level alone and the structure keeps its metres. Alternative: remap land and ocean separately as the provisional relief did. Change: `reliefStage` and `limitElevation` in `stages/relief.ts`.
- Decided during the run: continental crust covers the land share plus 6% (the submerged shelves) and is placed independently of the plates, as the research recipe says; all strengths (uplift profiles, noise amplitudes, speeds) are first-pass numbers for M1.9 to tune, and the subduction-coast rarity this causes is B12. Alternative: crust biased towards convergent boundaries. Change: `continentalShare` in `stages/plates.ts`, `boundaryProfile` in `stages/tectonics.ts`.
- Decided during the run: `PlanetLayers` now holds ten layers (elevation, plate, crust, boundary, boundaryDistance, uplift, volcanism, crustAge, velocityEast, velocityNorth) and the `done` event and the data hash carry all of them, so AC2 covers every one; the first plates snapshot is a blank slate (unclaimed plates, no boundaries) so nothing of the earlier planet shows through while watching. Why: later stages need them all in the worker, and the page keeps them for the readout and tests. Alternative: send only the layers the page draws. Change: `LAYER_NAMES` in `planet-data.ts`.
- Decided during the run: the control panel's plate count, continent fragmentation and mountain height regenerate when the slider is released (`onFinishChange`), like ocean coverage; the hover readout adds elevation or depth in metres, plate number, crust and boundary type by name, for the layers on screen. The M1.2 map-mode and lighting panel test set a select's `value` to an id that matches no option (the options carry the labels), so it passed by accident; it now picks the option by its text. Timing at default settings: the whole pipeline takes 1.5 s at N=256 (plates 0.9 s, relief 0.6 s) and 6.2 s at N=512; M1.6 re-times and picks the default.
- Revised after Pierre's first look: plates grow by nearest seed between noise-warped positions (the grid flood fill gave straight, polygon borders); crust specks are dropped and small continental pieces rise as islands (they were round shallow discs); a boundary's direction is measured over three cells and its approach speed averaged along it (diagonal boundaries flipped type cell by cell); each boundary type adds its own profile by distance to its own cells, raised ground by maximum (one nearest cell of any type made cliffs and step fans); profiles are at least a cell wide; collision belts are narrower and lower; ocean-floor age comes from the ridge reached soonest; below 10% ocean the lowest land is squeezed towards sea level (was B13). Details in `docs/generation.md`. Timing now about 2.2 s at N=256 and 9 s at N=512 (was 1.5 s and 6.2 s), mostly the border warp noise and the per-type distance fields; M1.6 re-times.

### M1.5 Climate

- [ ] Climate stage for June and December: temperature (latitude and tilt, altitude, ocean damping, coastal currents), wind belts shifting with the season plus monsoon winds, moisture carried downwind and rain where air rises.
- [ ] Temperature, precipitation and wind modes with the season selector; settings for temperature offset, rainfall factor and axial tilt.
- [ ] Tests for AC8; `docs/generation.md` climate section.
- Visible after: temperature, rain and wind modes; deserts in the subtropics and behind mountain ranges.
- Needs you: look at the climate modes on a few seeds (at the end).

### M1.6 Erosion and drainage

- [ ] Erosion stage: stream-power erosion with uplift, drainage weighted by the first climate pass, thermal smoothing, Priority-Flood; the final climate pass on the eroded relief.
- [ ] Drainage mode (flow accumulation on a log scale); watching shows erosion steps.
- [ ] Time the whole pipeline with `npm run bench` at N = 256 and 512, record the times here, and pick the default resolution and step count that meet AC3.
- [ ] Tests: drainage always descends or ends in a pit flagged as a lake; AC2 still holds; `docs/generation.md` erosion section.
- Visible after: mountains carved into branching valleys, visibly while watching; the drainage mode.
- Needs you: nothing.

### M1.7 Water

- [ ] Water stage: rivers (discharge, threshold, segment graph), lakes (levels, outlets, salt flats for closed dry basins), ice sheets, glaciers, sea ice, wetlands.
- [ ] River lines; lakes, ice and salt flats drawn in the elevation and biomes modes.
- [ ] Tests for AC9; `docs/generation.md` water section.
- Visible after: rivers, lakes, ice caps and sea ice on the globe.
- Needs you: nothing.

### M1.8 Biomes and the first look

- [ ] Biome stage with the starter biomes of the research doc: temperature and precipitation, refined by seasonality, altitude, drainage and special ground.
- [ ] Biomes mode as the default look (stylized palette, relief shading, ocean depth, rivers); legend naming every biome; biome name in the hover readout; palette colors and look knobs in the panel.
- [ ] Gallery: a dev-only `gallery.html` (never in the build, like ProcUniverse's `lab.html`) showing a grid of small globes for consecutive seeds in a chosen map mode, with the current settings, for judging variety and tuning.
- [ ] Tests for AC10; `docs/generation.md` biomes section.
- Visible after: the planet opens on its stylized biome view; the gallery page shows many seeds side by side.
- Needs you: look at the gallery and at a few seeds in every map mode (at the end).

### M1.9 Tuned defaults

- [ ] Pierre tunes settings, palette and watching pace in the panel and pastes the copied JSON; it becomes the defaults. Final pass over every acceptance criterion; README feature list.
- [ ] Delete `docs/research/planet-generation.md`, moving its open questions to the backlog.
- Visible after: the tuned defaults.
- Needs you: tune in the panel and paste the settings JSON (stops the run).
