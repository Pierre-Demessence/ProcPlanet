# Planet generation

How to generate a realistic Earth-like planet at planet scale: the data behind the M1 Globe milestone ([../plans/globe.md](../plans/globe.md)). The generator produces data only; looks come from renderers that read it (see [../decisions.md](../decisions.md), D1). Finer zoom levels refine this data; see [zoom-and-detail.md](zoom-and-detail.md).

"Realistic" means plausible from space: every stage follows the real process it imitates, simplified until it is cheap, and nothing an Earth-trained eye flags as wrong survives (rivers running uphill, rainforest at the poles, mountains scattered in random blobs).

## Pipeline

Each stage reads the previous ones and adds layers to the planet data:

1. Plates and crust
2. Base relief
3. First climate pass
4. Erosion and drainage
5. Final climate pass
6. Water: rivers, lakes, ice
7. Biomes

Climate runs twice because relief and climate depend on each other: rain decides where rivers erode, and erosion reshapes the mountains that decide where rain falls. A first climate pass on the uplifted relief weights erosion; a second pass on the eroded relief gives the final climate. Climate passes are cheap.

## Grid

The planet-wide simulation runs on a fixed grid covering the sphere.

- **O1 Cube-sphere grid (recommended).** The six faces of a cube projected onto the sphere, each an N×N grid, with the same addressing as the zoom tiles, so one system serves simulation, storage, GPU textures and rendering. An equal-angle (tangent) projection keeps cell areas within 1.42× of each other, against 5.2× for the plain (gnomonic) projection. Cells have 4 or 8 neighbours; neighbours across face edges come from one tested helper. Grid-aligned artefacts (rivers favouring 8 directions) are hidden by drawing rivers as smoothed curves and by the meanders finer levels add.
- **O2 Geodesic hexagonal grid** (subdivided icosahedron, as in RimWorld): near-uniform cells with 6 neighbours, but a second grid to keep consistent with the cube-sphere tiles, and hexagons do not subdivide into hexagons.
- **O3 Irregular points** (Fibonacci sphere with Voronoi cells, as in Red Blob Games' planet experiment): no grid artefacts, but irregular neighbourhoods are slower on CPU and GPU and need resampling into tiles.

Resolution lies between 6×256² cells (about 39 km each on Earth, 0.4 M cells) and 6×1024² (about 10 km, 6.3 M cells), set by measured speed (Q1). A globe filling a 1080p screen shows roughly 13 km per pixel at its centre; anything finer than the simulation's cells comes from the zoom levels' detail functions.

## Plates and crust

Earth's surface is a dozen rigid plates drifting a few centimetres a year. Where they converge, crust crumples into mountains, or one plate dives under the other and feeds volcanoes; where they separate, rifts open and new ocean floor forms. Continents are thick, light crust riding on the plates, not the plates themselves: the South American plate is half ocean.

**O4 Static plates (recommended for Globe)**, as in Experilous and Red Blob Games:

- 8 to 20 plates (the fragmentation setting) grown from random seeds by a randomised flood fill, for irregular borders. Each plate gets a rigid rotation about a random pole, which gives every cell a velocity along the surface.
- Continental crust placed independently of the plates, as domain-warped noise regions sized to the land target. Coasts away from boundaries are quiet passive margins (the Atlantic's); boundaries along coasts are active margins (the Pacific's).
- Each boundary cell is classified from the plates' relative velocity (converging, diverging, sliding past) and the crust on each side:

| Boundary | Result | Earth example |
| --- | --- | --- |
| Continent meets continent | Wide, high mountain belt and plateau | Himalaya, Tibet |
| Ocean dives under continent | Coastal range with volcanoes, trench offshore | Andes |
| Ocean dives under ocean | Volcanic island arc, trench | Japan, Mariana Islands |
| Ocean plates separate | Mid-ocean ridge | Mid-Atlantic Ridge |
| Continent splits | Rift valley with lakes and volcanoes | East African Rift |
| Plates slide past | Fault lines, little relief | San Andreas Fault |

- Each boundary type adds an uplift profile by distance to the boundary, scaled by collision speed and broken up by noise so ranges are not uniform walls.
- Hotspots: a few mantle plumes make volcanic islands or plateaus, trailed by a chain of older, lower islands opposite the plate's motion (Hawaii and the Emperor Seamounts).
- Old mountain belts: a few low, eroded ridges inside continents stand in for past collisions that a static model cannot produce (Appalachians, Urals).

**O5 Time-stepped tectonics** (Tectonics.js, Procedural Tectonic Planets, PlaTec): plates move, collide, merge and split over simulated millions of years. More natural continent outlines, and the "watching plates drift" idea, at a much higher cost in complexity and run time. An upgrade if static plates give plate-shaped continents (Q5).

Layers: plate id, crust type, crust age, surface velocity, boundary type and distance, uplift, volcanism.

## Base relief

- **Ocean floor** deepens with crust age: young crust at ridges sits about 2.5 km deep, old crust sinks toward 5 to 6 km (depth ≈ 2,500 m + 350 m × √age in millions of years, Earth's measured relation). Age comes from distance to the nearest ridge over the spreading speed, so ridges show as raised lines across the ocean floor.
- **Continental shelves**: about 100 to 200 m deep, wide on passive margins and narrow on active ones, then a slope down to the abyssal plain.
- **Continental interiors**: a few hundred metres with broad variation (low, flat ancient shields, basins), plus the uplift fields.
- **Detail noise**: domain-warped fBm, with ridged multifractal noise in mountain zones, its amplitude driven by tectonic activity so plains stay flat.
- **Sea level**: the elevation percentile matching the ocean-coverage setting, adjusted again after erosion, so coverage matches the slider exactly.

## Climate

The equator gets the most sunlight and the poles the least; air cools as it rises, so peaks are cold; oceans warm and cool slowly, so coasts are milder than interiors. Earth's spin organises winds into belts: trade winds from the east near the equator, westerlies at mid-latitudes, polar easterlies. Winds take up moisture over warm ocean and drop it as rain where air rises: against mountains, and along the equator. The far side of a range stays dry (a rain shadow), and the belts near 30° latitude, where dry air sinks, hold the great deserts.

**O6 Heuristic transport model (recommended)**, in the spirit of mapgen4, Experilous and Azgaar:

- **Two seasons**, computed at the two solstices. Enough to tell year-round rain from a dry season (rainforest against savanna, Mediterranean climates) and to place seasonal snow; animated seasons can interpolate between them later. Undiscovered Worlds stores January and July the same way.
- **Temperature**: sunlight by latitude and season (axial-tilt setting) plus the global temperature setting; −6.5 °C per km of altitude; oceans damp seasonal swings, and coasts inherit part of that with distance downwind; currents warm the east coasts of continents at mid-latitudes and chill the west coasts, derived from the wind belts.
- **Winds**: three circulation cells per hemisphere, turned by the planet's spin and shifting toward the summer hemisphere; land–sea temperature contrast adds seasonal onshore and offshore winds, the source of monsoons.
- **Moisture and rain**: evaporation over warm water, moisture carried downwind by repeated sweeps over the grid, rain where air rises (windward slopes by their upslope steepness, the equatorial belt) and little where it sinks (the 30° belts, lee sides). Deserts then appear in the subtropics, behind ranges, deep inside continents and along cold-current coasts (Atacama, Namib).

**O7 Atmospheric simulation** (pressure fields and momentum): much heavier, and not needed to look right from space.

Layers per season: temperature, precipitation, wind; plus annual means and seasonality.

## Erosion and drainage

Rain runs downhill, gathers into rivers, and rivers grind down the land they cross, fastest where they are large and steep. Over millions of years that turns lumpy uplift into branching valleys and plains, and it decides where every river goes.

- **O8 Stream-power erosion with tectonic uplift (recommended)**: every cell drains to the lowest of its four edge neighbours (never a diagonal one, so each river step crosses a shared cell edge, which the zoom levels need: see [zoom-and-detail.md](zoom-and-detail.md) "Rivers across levels and tiles"), drainage area accumulates downstream, and elevation drops with (drainage area)^m × slope^n, solved implicitly in O(n) per step (Braun and Willett's FastScape method; Cordonnier et al. apply it to terrain generation from uplift maps). 50 to 200 steps, with the plates' uplift as input and rainfall weighting the drainage. Mountains and river networks come out together, and the drainage graph doubles as the river network.
- **O9 Droplet erosion** (simulated raindrops carrying sediment): good at hillside scale, meaningless on 10 to 40 km cells.
- **O10 Thermal erosion** (slopes steeper than a scree angle collapse): cheap smoothing on top of O8.
- **O11 Erosion-like noise** (Rune Skovbo Johansen's erosion filter, 2026): the look of erosion computed per point with no simulation. Ideal for finer zoom levels, but planet-wide drainage needs real downhill routing.
- **Depressions**: Priority-Flood (Barnes et al.) fills pits so water always finds a way out, and records the lakes, their levels and their outlets. It is the erosion stage's last step, after thermal smoothing, so no later smoothing reverses a slope. Its result is each lake's level, never written into the elevation layer, which keeps the real ground under the lake; outside lakes, flats get an epsilon gradient (Barnes et al. 2014), so every land cell outside a lake drains to a strictly lower cell.

## Water

- **Rivers**: a runoff layer per cell (rainfall minus evaporation), and drainage area and discharge accumulated down the drainage graph for every land cell, not only river cells, so the zoom levels split the same water. A river exists where discharge passes a threshold; its width and depth grow with roughly the square root of discharge. Rivers are stored as a graph of segments (cell, downstream cell, discharge), not only as flags on cells, because the zoom levels refine their paths and add tributaries. Where a river crosses from a cell to its neighbour is one shared function of the seed and the pair of cells, and the globe draws its river lines through those points, so the globe and the zoom draw the same river.
- **Lakes**: filled depressions, stored as a table (id, level, outlet cell, area, closed or not) plus the lake id per cell. Open lakes spill through an outlet river; closed lakes where evaporation beats inflow have no outlet and shrink to a balance level or dry into salt flats (Caspian Sea, Great Salt Lake).
- **Ice**: ice sheets where the yearly mean stays below freezing with enough snowfall; glaciers above the snow line; sea ice where the sea's winter temperature drops below about −2 °C, permanent where its summer one does too.
- **Wetlands**: flat, wet, poorly drained cells by rivers and coasts (deltas, floodplains).

## Biomes

- **O12 Whittaker-style classification (recommended)**: annual mean temperature against annual precipitation, refined by seasonality (a dry season makes savanna, a dry summer makes Mediterranean shrubland), elevation (alpine above the tree line), drainage (marsh, tropical mangroves) and special ground (ice, salt flats, fresh lava, beaches, bare peaks).
- **O13 Köppen climate classes** (about 30 classes from monthly data): richer, but needs more than two seasons (Q2).
- **O14 Holdridge life zones**: more inputs, little visible gain.

Starter biomes: ice sheet, tundra, boreal forest, temperate forest, temperate rainforest, temperate grassland, Mediterranean shrubland, cold desert, hot desert, dry shrubland, savanna, tropical dry forest, tropical rainforest, marsh, mangrove, alpine and bare rock; plus sea ice, lakes and ocean depths.

The generator stops at biome ids and the climate values behind them. Colors belong to renderers, so the same planet can wear different looks; a renderer can draw crisp biome borders or blend them by the continuous climate values.

## Determinism, speed and tests

- **Determinism**: each stage draws from its own RNG stream, seeded by hashing the planet seed with the stage name, so tuning one stage never reshuffles another.
- **Speed**: the whole pipeline in a few seconds on the dev machine, in a worker, reporting progress per stage.
- **Watching**: each stage also emits intermediate states at a capped rate (plates growing, uplift rising, erosion every few steps, moisture sweeps, rivers appearing, biomes filling in), so the globe can play the generation live. Expected order of magnitude at 6×512² (1.6 M cells): plates, relief, climate, water and biomes each well under a second; erosion dominates at roughly 20 to 50 ms per step. Measured in the first slices (Q1, Q4).
- **Tests**: the same seed and settings give the same output hash; ocean coverage within 1% of the setting; every river segment ends in a sea or lake and always descends; temperature falls with altitude and latitude; deserts are more frequent near 25° latitude than at the equator; every starter biome appears across a sample of default-setting seeds.

## Open questions

- **Q1** Simulation grid resolution (39 km to 10 km cells): measured speed against how fine rivers and coasts must be at the globe's closest zoom.
- **Q2** Whether two seasons are enough, or monsoons and Köppen-style climates need four or twelve months.
- **Q3** How rivers draw at globe scale: lines over the surface, or painted into the surface textures.
- **Q4** Erosion budget: steps and grid size for stream-power erosion within a few seconds.
- **Q5** Whether static plates give natural continent outlines, or time-stepped tectonics is needed.

## References

- Andy Gainey, [Procedural Planet Generation](https://experilous.com/1/blog/post/procedural-planet-generation) (Experilous, 2014): plates on a subdivided icosahedron, boundary-driven elevation, air currents and moisture.
- Red Blob Games, [planet generation experiment](https://www.redblobgames.com/x/1843-planet-generation/) (2018) and [mapgen4](https://www.redblobgames.com/maps/mapgen4/) (wind-driven rain and rain shadows).
- Carl Davidson, [Tectonics.js](http://davidson16807.github.io/tectonics.js/): plate tectonics and climate on a globe, in the browser.
- Cortial, Peytavie, Galin, Guérin, "Procedural Tectonic Planets", Computer Graphics Forum, 2019.
- Cordonnier et al., "Large Scale Terrain Generation from Tectonic Uplift and Fluvial Erosion", Computer Graphics Forum, 2016.
- Braun and Willett, "A very efficient O(n), implicit and parallel method to solve the stream power equation governing fluvial incision and landscape evolution", Geomorphology, 2013.
- Barnes, Lehman, Mulla, "Priority-Flood: An optimal depression-filling and watershed-labeling algorithm for digital elevation models", Computers & Geosciences, 2014.
- [WorldEngine](https://github.com/Mindwerks/worldengine): PlaTec plate simulation, erosion and climate, in Python.
- [Azgaar's Fantasy Map Generator](https://azgaar.github.io/Fantasy-Map-Generator/): flat, but thorough climate and rivers, then cultures and states.
- Jonathan Hill, [Undiscovered Worlds](https://undiscoveredworlds.blogspot.com) ([source](https://github.com/JonathanCRH/Undiscovered_Worlds)): seasonal climate, rivers and lakes on a cube-sphere globe.
- Whittaker biome diagram and Köppen climate classification (Wikipedia).
