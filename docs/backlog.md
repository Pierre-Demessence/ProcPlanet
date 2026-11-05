# Backlog

Next ID: B20

Everything not done yet. One line per item, with a `B<n>` ID that is never
renumbered or reused, and a pointer (file plus function or component name, not
a line number) where relevant. Delete an item in the same commit that
completes it, and bump `Next ID:` when adding one.

## Bugs

## Tech debt

## Ideas

- B12 Active coasts: continental crust is placed independently of the plates (as in the research recipe), so coastal ranges where ocean dives under a continent (boundary type 2, `classifyBoundaries` in `src/planet/stages/tectonics.ts`) are rare, about 1% of boundary cells. If planets lack Andes-like coasts, bias `placeContinents` towards convergent boundaries (M1.9 tuning).
- B14 Climate tuning (M1.9): the climate constants in `src/planet/stages/climate.ts` are first-pass numbers. Across seeds 1 to 20 at 64 cells per face edge, land between 30° and 60° gets about 480 mm a year (Earth: 600 and more) and 16% of the land between 15° and 35° counts as desert (under 250 mm a year; Earth: about 40%); rain on the ocean within 5° of the equator averages about 1300 mm a year. Before the temperature fix of `docs/plans/review-fixes.md` (R1, R2), when the planet ran 4 to 9 °C too cold, these were 340 mm, 28% and 1050 mm. The moisture sweep runs on at most 64 cells per face edge (`CLIMATE_RESOLUTION`); raise it if ranges narrower than about 150 km should cast rain shadows.
- B16 Biome tuning (M1.9): the thresholds in `src/planet/biomes.ts` are first-pass numbers, fitted while the climate ran 4 to 9 °C too cold (see B14 and `docs/plans/review-fixes.md` R1). On the corrected climate (seeds 1 to 20 at 64 cells per face edge) dry shrubland is about 19% of the land, tropical dry forest 18% (9% before the fix), wetlands (marsh and mangrove together) 10% (5% at 256 cells per face edge), hot desert 5%, Mediterranean shrubland 1%, tundra 7% (12% before); judge them in the gallery once the climate is tuned, and retune the biome rules with it.
- B17 The river ribbons (`RIVER_LIFT` in `src/render/globe.ts`) sit just above the unit sphere, so with relief exaggeration above 0 in the elevation mode the raised land hides them. Lift the ribbons with the same radial displacement as the land, or hide them while the exaggeration is on.
- B15 Erosion tuning (M1.9): the constants in `src/planet/stages/erosion.ts` (`EROSIVITY`, `UPLIFT_SHARE`, `MIN_LAKE_DEPTH_M`, `TALUS_SLOPE`) are first-pass numbers; judge valley density, lake count (about 10 to 17 per 256 planet) and the share of land that is lowland on several seeds in the elevation and drainage modes.
- B1 Life at real speed: time controls (pause, real time, faster) so anything visible can happen at planet scale (walking 5 km/h around the equator takes about 11 months, a plane at 900 km/h about 45 hours); only life near the camera is simulated in full, the rest by a coarser, cheaper simulation.
- B2 Shape the world by hand, like WorldBox's god powers and Fantasy World Manager's world editors.
- B3 Civilizations and history, as in Dwarf Fortress and Fantasy World Manager.
- B4 Seasons and moving weather on the globe.
- B5 Watch plates drift over geological time (needs time-stepped tectonics, see D5).
- B6 Other looks: more stylized styles, atmosphere, clouds, water (D1 keeps looks separate from the data).
- B7 A flat atlas map of the whole planet.
- B8 Join ProcUniverse: decide what a detailed planet adds there; the generator's settings would come from ProcUniverse's planet data (star brightness and distance give the temperature, the water state gives the oceans). The self-contained generator keeps it possible.

## Questions

- B9 Where the project goes after M3: a god game, a world to watch, exploration. It decides whether player changes must be stored and how life is simulated.
- B18 Whether two seasons (the solstices, `src/planet/stages/climate.ts`) are enough, or monsoons and Köppen-style climates need four or twelve months; judge it on the climate modes and biomes of several seeds.
- B19 Whether static plates give natural continent outlines, or time-stepped tectonics is needed (see D5 in `docs/decisions.md` and B5); judge it on the plates and elevation modes of several seeds.
- B10 Which hardware the frame-rate budgets target: the dev machine, a mid-range laptop, phones.
