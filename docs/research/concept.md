# ProcPlanet concept

The brainstorm behind ProcPlanet: what it is meant to be and what it borrows. The milestones live in [../roadmap.md](../roadmap.md) and the first one's plan in [../plans/globe.md](../plans/globe.md); that plan's first item moves the rest of this file to `README.md`, `AGENTS.md`, `docs/decisions.md` and `docs/backlog.md`, then deletes it.

Technical research beside it:

- [planet-generation.md](planet-generation.md): generating a realistic planet (plates, relief, erosion, climate, water, biomes).
- [zoom-and-detail.md](zoom-and-detail.md): revealing detail on zoom, keeping levels consistent, and what real scale requires.

## The idea

ProcPlanet generates an Earth-like planet in the browser and shows it as a 3D globe to turn around and zoom into. A seed and a few settings define the planet, and the same seed always gives the same planet. Its geography is built in the order a real planet's is: plates raise mountains and volcanoes, winds carry ocean moisture inland, rain feeds rivers that carve valleys on their way to the sea, and the climate decides the biomes. Turning the globe shows a varied, believable world. Zooming in reveals detail computed only for the area on screen, eventually down to the ground on a planet of real Earth size.

## The experience

### Planet view

- The planet opens whole: the furthest zoom-out fits the planet on the screen. Dragging rotates it, the wheel zooms.
- Turning it shows variety: continents and islands, mountain chains where plates collide, volcanic arcs and island chains, rift valleys, deserts around 30° latitude and behind mountain ranges, rainforests near the equator, steppes, boreal forests, tundra, ice caps, rivers, lakes, shallow seas and deep ocean.
- Data comes first and the look second. The generator produces data; renderers turn the same data into different looks, so looks can change or multiply without touching generation, and they are iterated once the data is solid.
- The first look is stylized, in the spirit of RimWorld's world map: clean biome colors, relief shown by shading, oceans shaded by depth, rivers as clear lines that widen downstream. Photo-realism is not a goal: a near-photographic planet that lacks detail falls into an uncanny valley, while a stylized one stays pleasant at any level of detail.
- A star lights the planet from one side: a bright day side, a dark night side and a soft twilight band. A toggle switches to even lighting so the whole globe reads at once.
- Map modes show the data behind the look: elevation, plates and their motion, temperature, rainfall, winds, rivers and drainage, biomes. They are also the main tool for judging the generator.
- Planet settings, like RimWorld's world-generation screen: seed, ocean coverage, temperature, rainfall, axial tilt, how broken up the continents are, mountain height. Defaults give an Earth-like planet; the sliders push toward desert, ocean, ice or hothouse worlds.
- A new planet takes a few seconds, and the generation plays out live on the globe: plates grow, mountains rise along their collisions, erosion carves valleys, rain spreads, rivers appear, biomes fill in. Each stage shows in its own map mode long enough to follow, which makes the wait part of the fun and points at the stage behind any problem. A toggle skips the show and applies the result at once.
- The planet is Earth-sized by default (radius 6,371 km); the radius is a setting.

### Zoom and detail

- Zooming in reveals what is too small to see from further out, computed only for the area on screen. Leaving an area frees it; coming back regenerates it identically.
- Detail comes in levels, each agreeing with the levels above: a river seen from space is still there, in the same place, close up.

| Level | One screen pixel covers | What appears |
| --- | --- | --- |
| Planet | 10 to 40 km | Continents, mountain ranges, climate zones, biomes, large rivers and lakes, ice caps |
| Region | 100 m to 5 km | Hills and valleys, smaller rivers and lakes, detailed coastlines, small islands, patches of forest and grassland |
| Local | 5 to 100 m | Ridges and gullies, streams, cliffs, beaches, vegetation density |
| Ground | under 5 m | Individual trees and rocks, later creatures and buildings |

### Long-term possibilities

None of these is decided.

- **Real scale.** The equator of an Earth-sized planet is 40,075 km long. Detail down to about 1 m takes some twenty zoom levels, about as many as Google Maps has for the real Earth.
- **Life at real speed.** Walking at 5 km/h without stopping takes about 8,000 hours, 11 months, to go around the equator; a plane at 900 km/h takes about 45 hours. With one simulated second per real second, time controls (pause, real time, faster) are what let anything visible happen at planet scale, and only life near the camera can be simulated in full, the rest running as a coarser, cheaper simulation.
- **Other directions:** shaping the world by hand (WorldBox's god powers, Fantasy World Manager's world editors), civilizations and history (Dwarf Fortress, Fantasy World Manager), seasons and moving weather, plugging the planet into ProcUniverse's planetary systems.

## Inspirations

| Source | What ProcPlanet takes from it |
| --- | --- |
| WorldBox, Fantasy World Manager | Worlds that live on their own and invite god-like play, as a long-term direction. Both are flat 2D pixel art; ProcPlanet is a globe. |
| RimWorld | The world map as a globe to turn around; a stylized look that never turns ugly; biomes from temperature, rainfall and elevation; the world-generation settings; a detailed local map generated from the coarse world tile's data. |
| Dwarf Fortress | World generation as a staged physical process (elevation, rainfall, temperature, drainage, volcanism, then erosion carving the rivers); world, region and local levels that agree with each other. |
| Minecraft | Biome variety, and a world that holds up at ground level. |
| ProcUniverse | Seed determinism, zoom tiers with streaming, a floating render origin for huge distances, the Three.js WebGPU stack, the atmosphere glow and cloud shell, and the planet lab: looks tuned by eye with live sliders. |
| Undiscovered Worlds | The closest existing project: a globe whose detailed regional maps are generated in background threads near where the user looks and fade in on zoom. Its author names the cube faces' edges as the hard part. Its near-realistic rendering is the style ProcPlanet steers away from. |
| Google Maps and Earth | Square tiles over about twenty zoom levels, from the whole Earth to a street, loaded only where the user looks. |

RimWorld and Dwarf Fortress already go from coarse to fine, in two discrete steps: pick a world tile, then play on its local map. ProcPlanet makes that continuous, with many levels and one smooth camera zoom.

## Principles

1. **Same seed, same planet.** The seed and settings define everything. Generated data is never saved, since it can always be regenerated; player changes, if they ever exist, are a stored layer on top.
2. **The coarse view is the truth.** Finer levels add detail and never contradict what a coarser level shows.
3. **Only what is on screen is computed.** Cost follows the screen, not the size of the planet.
4. **Plausible from space first.** Real geology and climate inspire each stage, simplified: no climate model, but nothing an Earth-trained eye flags as wrong, such as rivers running uphill, rainforest at the poles or mountains scattered in random blobs.
5. **Tuned by eye.** Every generation and look parameter is a live slider in a dev panel, and the values Pierre settles on become the defaults. ProcUniverse's planet surfaces converged only once its lab existed.
6. **The generator stands alone.** Seed and settings in, planet data out, with no rendering inside: testable without a browser and reusable elsewhere, ProcUniverse included. Renderers read that data and never feed back into it.
7. **Numbers by tests, looks by eye.** Automated tests check what is measurable: the same seed gives the same planet, land coverage matches the setting, rivers only run downhill and end in a sea or lake, air cools with altitude. The look is judged in the browser.

## Tech direction

- TypeScript and Vite, scaffolded with create-corniflex.
- Three.js through `three/webgpu`: WebGPU where available, automatic WebGL2 fallback, shaders written once in TSL, as in ProcUniverse. WebGPU ships in Chrome and Edge, Safari 26, and Firefox on Windows (141) and Apple-silicon macOS (145); Firefox on Linux and Android still relies on the fallback.
- `@pierre/ecs` for the frame loop, input, the orbit camera and screen picking, seeded RNG, noise and the worker pool. Entities matter little in the globe milestone and become central with life.
- Planet generation on the CPU in Web Workers, over typed arrays: deterministic, unit-testable, debuggable. GPU compute replaces it only where measurement shows the CPU is too slow, most likely for per-tile detail during fast zooms.
- `lil-gui` for the dev panel (sliders, map modes, lighting toggle, seed), with settings copied and pasted as JSON.
- Not used: raw WebGPU (no fallback, and it rebuilds what Three.js provides); CesiumJS (a real-scale globe engine, but built around real geodata: WebGL only, latitude/longitude tiles that crowd the poles, little control over looks or simulation); Babylon.js (no gain over Three.js here, and ProcUniverse's code is Three.js).

## Ideas without a milestone

Life at real speed, shaping the world by hand, civilizations, seasons and moving weather, watching plates drift over geological time, iterating on looks (other stylized styles, atmosphere, clouds, water), a flat atlas map of the whole planet, joining ProcUniverse.

## Open questions

- **Q1** Where the project goes after Ground: a god game, a world to watch, exploration. It decides whether player changes must be stored and how life is simulated.
- **Q2** Whether ProcPlanet joins ProcUniverse one day, and what a detailed planet would add there. Undecided; the self-contained generator keeps it possible. If it happens, the generator's settings come from ProcUniverse's planet data: star brightness and distance give the temperature, the water state gives the oceans.
- **Q3** Which hardware the frame-rate budgets target: the dev machine, a mid-range laptop, phones.
- **Q4** Who checks the look in the browser: Pierre only, as in ProcUniverse, or headless screenshots by the agent as well.
