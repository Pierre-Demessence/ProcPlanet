# Generation

How the generator in `src/planet/` builds a planet. The reasoning behind the choices and the options not taken are in [research/planet-generation.md](research/planet-generation.md); this doc describes what the code does. Later stages (climate, erosion, water, biomes) add their sections as they land.

A run is a list of stages, each reading the layers before it and writing its own (`pipeline.ts`). Each stage draws from its own random stream, seeded by hashing the planet seed with the stage name, so tuning one stage never reshuffles another. Distances are in metres along the surface, speeds in centimetres per year, heights in metres.

## Plates

Earth's surface is a dozen rigid plates drifting a few centimetres a year. The plates stage (`stages/plates.ts`, `stages/tectonics.ts`) invents such a set, freezes it, and works out what the drift would have built along every boundary. Nothing moves: the plates are a static picture of the result, not a simulation (D5).

1. **Growing the plates.** One seed cell per plate, placed far from the others (best of three random tries). Every cell's position is first pushed around by fractal noise at several scales (typically a few hundred kilometres, at most about a thousand). The plates then spread from cell to cell, and each cell goes to roughly the plate whose seed is nearest between warped positions, so borders wander like coastlines instead of running straight along the grid. Each plate also starts a little late (up to 40% of a typical plate's radius, and at most a quarter of the way to the nearest other seed, so no plate is squeezed down to a speck) and grows a little faster or slower (0.75 to 1.25), so plates end up different sizes without small ones becoming round islands inside big ones. Spreading cell to cell keeps every plate in one piece. While it runs, the `plate` layer is shown filling in; unclaimed cells hold 255.
2. **Motions.** Each plate turns rigidly about a random pole at a speed of 1 to 10 cm/yr (mostly slow), which gives every cell a velocity along the surface (`velocityEast`, `velocityNorth`). Each plate also has a density, used to decide which of two oceanic plates dives.
3. **Continental crust** is placed independently of the plates, as warped fractal noise cut at the level that makes the continental share equal to the land share plus 6% (the submerged shelves). The continent fragmentation setting raises the noise frequency, so there are more and smaller continents. Pieces of either crust smaller than a ten-thousandth of the surface (about 50,000 km² on Earth) join the crust around them: each speck would otherwise get a full shelf and slope and show as a round shallow disc. Coasts away from boundaries are quiet; boundaries along coasts are active, as on Earth, when the two happen to meet.
4. **Boundary types.** A boundary cell has a neighbour on another plate. The relative velocity of the two plates at the boundary, split into the part across it and the part along it, says whether they approach (more than 1 cm/yr), separate, or slide past. "Across" is the boundary's direction measured over the cells within three cells (the other plate's cells on one side, the cell's own on the other), not the step to the neighbour: on a boundary diagonal to the grid the steps alternate between the two grid axes, and plates sliding past would read as colliding and splitting cell by cell. The approach speed is then averaged over the boundary cells within three cells that separate the same two plates. With the crust on both sides:

| Type | Layer value | Result |
| --- | --- | --- |
| Continent meets continent | 1 collision | Wide, high mountain belt and plateau |
| Ocean dives under continent | 2 subduction | Coastal range with volcanoes, trench offshore |
| Ocean dives under ocean | 3 island arc | Volcanic arc on the upper plate, trench on the lower |
| Oceanic plates separate | 4 ridge | Mid-ocean ridge |
| Continent splits | 5 rift | Rift valley with volcanoes |
| Plates slide past | 6 transform | Fault, little relief |

5. **Uplift and volcanism.** Each boundary type adds a height change by the distance to its own nearest cell of that type (`distance.ts` spreads the nearest source outward and measures the true great-circle distance to it), with that cell's approach speed and side. For example a collision adds 3.6 km at 5 cm/yr approach, a range with a 150 km core on a 550 km plateau that only fast collisions raise fully; a subduction raises a range peaking 150 km inland and cuts a trench of up to 7 km on the diving side. Faster approach gives higher ranges. Ground between two boundaries of different kinds feels both, and an effect fades smoothly past the end of its stretch of boundary. Raised ground from different boundaries does not stack (the highest wins), while trenches and valleys add up. Every profile is at least about one cell wide, so narrow features such as ridges and trenches do not show the cells' staircase along a boundary. Noise over three scales (down to a few hundred kilometres) multiplies the profiles by 0.55 to 1.45, so belts break into separate ranges. Volcanism follows the same profiles, the strongest winning. Both are stored (`uplift`, `volcanism`), uplift unscaled by the mountain-height setting.
6. **Hotspots.** A few mantle plumes (2 plus a sixth of the plate count) each raise a volcano, trailed by a chain of older, lower ones opposite the plate's motion along the circle around its pole (Hawaii and the Emperor Seamounts). Continents get a low swell instead.
7. **Old belts.** One to three low, worn ridges meander across continents far from active boundaries, standing for past collisions a static model cannot make (the Appalachians).
8. **Ocean-floor age.** Crust spreads from the ridges at half their opening speed, so its age is the distance to a ridge over that rate, up to 180 million years. Each cell takes the ridge whose crust reaches it first, not the nearest one, so the crust of a fast and a slow ridge meets without a jump in age (and depth). With no ridge at all the floor is simply old (40 to 140 million years).

Layers written: `plate`, `crust`, `boundary`, `boundaryDistance`, `uplift`, `volcanism`, `crustAge`, `velocityEast`, `velocityNorth`.

## Relief

The relief stage (`stages/relief.ts`) turns those layers into elevation, in two parts: a base shape that depends on the crust, and a rise from the tectonics and noise.

- **Ocean floor** deepens with age as 2500 m + 3000 m × (1 − exp(−350 m × √age / 3000 m)): 2.5 km at the ridge, 4.4 km at 80 million years, flattening towards 5.5 km.
- **Coasts.** The signed distance to the edge of the continental crust shapes the margin; the edge lies between the last cells of each crust, half a cell beyond either's centre. From a shelf edge 130 m down, the land rises to its interior within 60 to 200 km, and the ocean falls away over a 150 km slope after a shelf 20 to 120 km wide. Coasts far from any boundary (passive margins) are wider on both counts than those near one (active margins). A small piece of continent rises over at most half the distance it reaches inland, so it becomes an island instead of a sunken bank.
- **Interiors** sit at 550 m ± 500 m of broad, low-frequency variation (shields and basins), plus a warped fractal noise layer of ±160 m on land and ±90 m at sea.
- **Rise.** The uplift, scaled by the mountain-height setting where positive, plus ridged noise (sharp crests) whose strength grows with how mountainous the uplift is, so plains stay flat and ranges get ridges.
- **Sea level** is the elevation percentile that puts exactly the ocean-coverage setting of the surface (area-weighted) under water; all elevation is then measured from it. Below 10% ocean the sea sits in the deepest rifts and trenches, which would lift every plain a kilometre or more, so the ground between sea level and the height a tenth of the surface lies below is squeezed to a tenth of its height (`heightAboveSea`). Extreme heights are limited by a smooth, strictly increasing curve (about 9 km up, 11 km down). Both keep the order of cells and so the exact coverage, at 0% and 100% too.

While watching, the stage shows the base shape and then the rise in four steps. The intermediate sea levels use a sample of the cells; the last is exact.

The elevation layer is the result the renderers read. The relief exaggeration slider is a look setting: it lifts the land radially by that many times its height in the elevation mode and changes no data.
