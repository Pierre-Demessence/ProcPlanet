# Review fixes

Status: findings of a whole-project review (code, formulas, architecture, design). R1 to R8, R11 and R12 are fixed; R9 and R10 wait for Pierre's decision; the biome and rain thresholds the temperature fix moved wait for the M1.9 tuning (B14, B16). The checklist at the end has the details.

## Goal

Fix what is broken or off without changing what is Pierre's to tune (B14, B15, B16): code that does not do what its docs say, formulas with a wrong sign or scale, and features that silently lose data. New features are out of scope.

## Findings

Each finding says what is wrong, where, how it was checked, and the fix. Severity: high (the planet or a feature is wrong on every run), medium (wrong, but local or in a dev tool), low (cosmetic or latent).

### R1 Yearly temperatures are 4 to 9 °C below their Earth fit (high)

`annualTemperature` in `src/planet/stages/climate.ts` maps the yearly mean sunlight to a sea-level yearly mean through the broken line `ANNUAL_TEMPERATURE`, documented as fitted to Earth (27 °C at the equator, 21 °C at 30°, 9 °C at 45°, -1 °C at 60°, -24 °C at the pole). The line's sunlight values (1, 0.93, 0.79, 0.63, 0.41) are on another scale than its input: `sunlightTables` gives 1 to the equator at an equinox, so at Earth's tilt the yearly means are 0.959 at the equator, 0.843 at 30°, 0.708 at 45°, 0.545 at 60° and 0.398 at the pole. Measured on an all-ocean planet (no currents, no continental swing), the sea-level yearly mean is 23.1 °C at the equator, 13.2 °C at 30°, 3.9 °C at 45° and -9.4 °C at 60°.

Why it matters: the whole planet runs cold between the tropics and the subpolar belt. The air's capacity halves for every 10 °C and evaporation falls with it, so the climate is also drier; this is likely part of B14 (mid-latitude land about 390 mm a year). The biome thresholds of B16 were fitted to this climate (tree line at a 7 °C warmest season, boreal forest under a 7 °C yearly mean, tropical rainforest from 1,000 mm), so they bend around the bug.

Fix: place the broken line's points at the sunlight the documented latitudes get at Earth's tilt, computed with `sunlightTables` itself, so the two scales cannot drift apart again. Then re-measure the biome, ice and rain shares and update the docs and B14 and B16; retuning the thresholds stays with M1.9.

### R2 The stored yearly mean drifts from the fitted one towards the poles (medium)

Each season adds `swing * (sun - annual)` to the fitted yearly mean, but the yearly mean every reader uses (biomes, ice, evaporation, the yearly-mean map modes, the readout) is the mean of the two solstices. In polar night the sunlight is zero for the whole winter, so the two solstices average to more than the year does, and the swing does not cancel: at 23.4° tilt the pole's yearly mean comes out 2.3 °C too warm over the sea and 6.8 °C far inland (4.0 and 12.0 °C at 45° tilt). The equator comes out 0.4 °C too cold over the sea and 1.2 °C inland (1.5 and 4.6 °C at 45° tilt).

Fix: measure each season's swing from the mean of the two solstices' sunlight, so the two seasons average exactly to the fitted yearly mean.

### R3 The worker drops snapshots that carry other layers (high, watching)

`handleRequest` in `src/worker/handler.ts` holds back a snapshot that comes less than 100 ms after the last one posted, and replaces the held one with each newer snapshot. A newer snapshot may carry other layers, and those of the replaced one are lost. Traced with the real pipeline and clock at N = 96, 128 and 256: the water stage's snapshot of `receiver`, `lake`, `runoff` and `discharge` never reaches the page, only its `surface` snapshot does. So while watching, rivers and lakes do not appear during the water stage as `docs/generation.md` says; they appear only at the end. The climate stages' first snapshot (temperature and wind) can be lost the same way on a faster machine. The handler tests only use snapshots of one layer, so they cannot catch it; the page side (`WatchDirector`) already merges snapshots.

Fix: merge held snapshots, the newest copy of each layer winning, and test it with snapshots of different layers.

### R4 Hotspot chains run against the plate's motion (medium)

`addHotspots` in `src/planet/stages/tectonics.ts` steps the chain of older volcanoes with a rotation of `-step` about the plate's pole, which leads upstream of the plate's motion, and `docs/generation.md` says the same. A plume stays put while the plate slides over it, so a volcano built earlier has been carried along with the plate: the older chain lies downstream, in the direction the plate moves (the Hawaiian islands get older to the north-west, the way the Pacific plate moves). Checked: a plate turning so that it moves east gets its older volcanoes 4.9° west of the active one, on average. In the plates mode, the chains point back against the motion arrows.

Fix: step with `+step`, test the chain's direction against the plate velocity, fix the docs.

### R5 The gallery cannot show 256 cells per face edge (medium, dev tool)

`gallerySearch` in `src/gallery/params.ts` builds its query with `settingsToSearch`, which leaves out every setting equal to the app's default; the app's default resolution is 256, the gallery's own is 96 (`GALLERY_RESOLUTION`). Picking 256 in the gallery's Resolution menu writes no `res`, and the page reloads at 96. The panel's "Open gallery (dev)" does the same: from a planet at 256 it opens the gallery at 96, from one at 128 or 512 at that resolution, although the M1.8 plan says it opens "with the current settings".

Fix: the gallery's links always carry the resolution, the app's link to it too.

### R6 Relief shading softens along the cube-face edges (low)

`faceColor` in `src/render/globe.ts` takes the slope as a central difference one cell either side. Within half a cell of a face edge, the outer sample falls past the centre of the one-texel border and the texture clamps it there, so the step is shorter than the one divided by: the slope across the edge is underestimated by up to a quarter. The result is a band one cell wide of softer relief shading along the 12 cube edges, against AC13 (no seam in any map mode); faint, and most visible on ranges zoomed in.

Fix: clamp the two sample positions to the border texel centres and divide by the distance between them.

### R7 The plates legend's oceanic tint is darker than the globe's (low)

The legend draws "Darker tint: oceanic crust" as the plate tint mixed 72% with black in sRGB; the shader multiplies the tint in linear light by `OCEANIC_CRUST_SHADE` (0.72), which is about 86% in sRGB. The legend promises more contrast than the globe shows.

Fix: give the legend swatch the shade the shader applies.

### R8 The WebGL2 probe context is never released (low, latent)

`detectSupport` in `src/render/backend.ts` opens a WebGL2 context on a throwaway canvas and leaves it to the garbage collector. Browsers keep a limited number of live WebGL contexts (16 in Chrome) and drop the oldest past that, which can be the renderer's own in a page that mounts the app many times (the browser tests). Nothing fails today.

Fix: release the probe at once with `WEBGL_lose_context`.

### R9 While watching, the progress bar follows the worker, not the screen (low, design)

`generate` in `src/app/app.ts` labels the progress bar from the worker's events, while watching replays the stages at least 0.5 s each and can run several stages behind the worker. On a fast run the bar reads "Biomes 100%" while the plates are still on screen.

Fix (to decide): label the bar from the stage being shown while watching.

### R10 Determinism holds per JavaScript engine only (architecture, to know)

"Same seed, same planet" rests on the generator's floating-point results being identical. The language leaves `Math.sin`, `cos`, `tan`, `asin`, `atan`, `atan2`, `exp`, `log`, `pow`, `hypot`, `tanh` and `cbrt` to each engine, which may round differently in the last bit, and the generator takes discrete decisions on these values (plate growth order, Priority-Flood order, every threshold). V8 (Chrome, Edge, Node and so the tests) ships its own implementation of each, so the planet is the same everywhere V8 runs it; a URL opened in a browser on another engine may give a different data hash and different detail. Nothing to fix now; it matters before sharing planets across browsers or computing M2 tiles anywhere but where the globe was.

Options: state the guarantee as per engine in `docs/decisions.md`, or give the generator its own implementations of those functions.

### R12 CI fails on most runs, `main` included (high, tooling)

Four of the first five CI runs failed, both on `main` among them, always on one browser test: `switches every map mode and lighting without errors` in `src/app/app.browser.test.ts` timed out at Vitest's 15 s default; the run that passed took it 14.3 s. CI has no GPU and renders WebGL2 in software, beside the generator tests on the same cores: there the test runs about three times slower than on a 4-core machine (4.5 s), and the full-size 800 × 600 canvas frames it draws but never reads made up most of its time. The next heaviest browser test (AC2, same data hash for the same seed) takes 12.2 s there.

Fix: draw that test on a small canvas (its 64 × 64 read-backs, which it checks, keep the same aspect), and give the browser projects a 30 s timeout as the `planet` project has 20 s, so CI's slowness has room without anything skipped.

A second test has the same cause: `keeps drawing frames on its loop and reports the frame rate` gives `vi.waitFor` its default second to see a frame under 2 s right after mounting, while the first frames that draw the globe compile its shaders, about 2 s in software rendering (measured on one core: 2.1 to 2.3 s, then 0.35 s a frame). It failed once on CI, its last frame read at 2083 ms. It now waits up to 10 s; what it checks, a frame under 2 s, is unchanged.

### R11 Small doc mismatches (low)

`docs/generation.md` says half of the rain over land evaporates again; `RECYCLING` in `stages/climate.ts` is 0.6. Its climate figures (27 °C at the equator and so on) are wrong until R1 is fixed.

## Checked and found sound

The cube-sphere maths (face axes, edge crossings, neighbour tables, cell areas, bilinear sampling across edges), the grid transfer, the distance fields, the area quantile, the plate growth, the boundary classification and its sides, the east and north vectors, the Priority-Flood (roots, plain queue, lake levels, outlets as the rim cell at the lake's level), the accumulation through lakes, the acyclic discharge graph of the water stage, the ocean coverage staying exact through erosion and thermal smoothing, the implicit stream-power step, the Turc runoff, the daily sunlight formula, the signs of the coastal currents and monsoons, the stability of the moisture advection, the biome rules, the river crossing points, the camera drag and the ray-sphere pick.

## Checklist

- [x] R12 A small canvas for the map-mode browser test, 30 s for browser tests (the test: 4.5 s to 3.2 s locally).
- [x] R3 Merge held snapshots in the worker; test with snapshots of different layers.
- [x] R4 Hotspot chains downstream of the plate's motion; test; fix `docs/generation.md`.
- [x] R5 Gallery links always carry the resolution; test.
- Decided during the run: "Open gallery (dev)" opens the gallery at its own resolution (96), whatever the app's, instead of carrying the app's resolution. Why: the gallery generates a dozen planets and its default is chosen for speed; before, a planet at 512 opened twelve planets at 512 while one at 256 opened them at 96. Alternative: always carry the app's resolution, as the M1.8 note "with the current settings" reads. Change: `openGallery` in `src/app/app.ts`.
- [x] R1 and R2 Yearly mean temperature on its Earth fit, seasons centred on it; test; re-measure the biome, ice and rain shares; update `docs/generation.md` and B14 and B16 (R11 with it).
- Measured during the run (seeds 1 to 20 at 64 cells per face edge; seeds 1 to 4 at 256 agree): sea-level yearly means by 10° band 26.8, 25.4, 22.8, 17.5, 9.4, 2.4, -8.5, -18.9, -23.2 °C (were 22.7, 20.5, 16.2, 10.1, 3.9, -3.8, -14.0, -20.0, -22.4); ice on land 10% (was 15%), sea ice 6% of the sea (was 9%); land between 30° and 60° 480 mm a year (was 340); land between 15° and 35° under 250 mm a year 16% (was 28%; Earth about 40%); tropical dry forest 18% of the land (was 9%), tundra 7% (was 12%), cold desert 4% (was 9%), hot desert 5% (was 2%). The ice and the mid-latitude rain move towards Earth's; the subtropical deserts move away from it and the biome rules now over-produce tropical dry forest. Both are tuning (B14, B16), left for M1.9. Every test, AC8 and AC10 included, still passes.
- [x] R7 Plates legend shade (the swatch is mixed in linear light, `color-mix(in srgb-linear, …)`).
- [x] R6 Face-edge slope samples.
- Measured during the run (R6): across the middle of the +X/+Y edge, on a steep test ramp under strong shading, the edge rows were 6 to 8 levels (of 255) brighter than their neighbours' trend before, within about 2 after. A few levels remain towards the cube corners, where the grid lines bend across the edge so a border texel does not sit exactly where the shader assumes; no automated test, since at that size the effect is close to the half-float precision of the heights.
- [x] R8 Release the WebGL2 probe.
- [ ] R9 Progress bar while watching (needs a decision).
- [ ] R10 Determinism per engine (needs a decision).
