# ProcPlanet

ProcPlanet generates an Earth-like planet in the browser and shows it as a 3D globe to turn around and zoom into. A seed and a few settings define the planet, and the same seed always gives the same planet. Its geography is built in the order a real planet's is: plates raise mountains and volcanoes, winds carry ocean moisture inland, rain feeds rivers that carve valleys on their way to the sea, and the climate decides the biomes. Zooming in will reveal detail computed only for the area on screen, eventually down to the ground on a planet of real Earth size.

The look is stylized, in the spirit of RimWorld's world map, and the generator is separate from the renderers, so looks can change without touching generation.

Milestones are in [docs/roadmap.md](docs/roadmap.md): the globe (M1), zooming into tiles (M2), and the ground (M3).

## Features

- A planet from a seed and its settings (ocean coverage, plate count, continent fragmentation, mountain height, temperature offset, rainfall factor, axial tilt, resolution; the radius through the URL or pasted JSON), generated in a worker in a few seconds at the default resolution.
- Generation in stages that can be watched live: plates, relief, climate, erosion, final climate, water, biomes.
- Map modes: biomes (the default look), elevation, plates, temperature, precipitation, wind and drainage, each with a legend and a hover readout; June, December or yearly climate.
- Rivers, lakes, ice sheets, glaciers, sea ice, wetlands and salt flats on the globe.
- Sun or even lighting, optional relief exaggeration, and look knobs (relief shading, ocean depth, biome colours) in the panel.
- Seed and changed settings in the URL, copy and paste of settings as JSON, a WebGL2 fallback.

## Getting started

```sh
npm install
npx playwright install chromium
npm run dev
```

The dev server listens on port 5181. `/gallery.html` shows a grid of small planets for consecutive seeds (`?from=<seed>&count=<n>&mode=<map mode>`, plus the settings keys of the main page), for judging variety; it exists in development only. The address bar holds the seed and every changed setting, so sharing the URL shares the planet. The planet needs WebGPU or WebGL2; add `?webgl` to the URL to force the WebGL2 fallback.

## Scripts

| Script                  | Description                                          |
| ----------------------- | ---------------------------------------------------- |
| `npm run dev`           | Start the Vite dev server.                           |
| `npm run build`         | Type-check, then build for production.               |
| `npm run preview`       | Preview the production build.                        |
| `npm run bench`         | Time the generation pipeline (logged only).          |
| `npm run lint`          | Lint with ESLint.                                    |
| `npm run lint:fix`      | Lint and auto-fix.                                   |
| `npm test`              | Run unit and browser tests once.                     |
| `npm run test:watch`    | Run Vitest in watch mode.                            |
| `npm run test:coverage` | Run the generator tests with the coverage threshold. |

Browser tests run in headless Chromium on the local GPU, once on WebGPU and once on forced WebGL2.

## Stack

TypeScript and Vite, three.js through `three/webgpu` (WebGPU with automatic WebGL2 fallback), the `@pierre/ecs` engine (installed from the sibling `Entity-Cornponent-System-Engine` folder), `lil-gui` for the dev panel, and Vitest with Playwright for tests.

## Inspirations

RimWorld (world map, biomes, world-generation settings), Dwarf Fortress (world generation as a staged physical process, world to local levels), Minecraft (biome variety), Undiscovered Worlds (a globe with detailed regions generated near where the user looks), Google Maps (square tiles over about twenty zoom levels), and ProcUniverse (seed determinism, zoom tiers, the three.js WebGPU stack).

## Dependency updates

[renovate.json](renovate.json) keeps dependencies, Node (`.tool-versions`) and
the `packageManager` pin current, waiting 7 days after each release. It takes effect
once the [Renovate GitHub app](https://github.com/apps/renovate) is installed on
the repository.

Project docs: [docs/decisions.md](docs/decisions.md), [docs/backlog.md](docs/backlog.md) and [docs/roadmap.md](docs/roadmap.md). Agent notes: [AGENTS.md](AGENTS.md).
