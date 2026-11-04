# Zoom and detail

How ProcPlanet reveals detail when zooming in, computing only what is on screen, from the whole planet down to the ground on an Earth-sized planet: the M2 Zoom and M3 Ground milestones of [../roadmap.md](../roadmap.md), plus the life-at-real-speed idea (B1 in [../backlog.md](../backlog.md)). The planet-wide data it refines comes from [planet-generation.md](planet-generation.md).

## Tiles on a ball

Online maps cut the Earth into square tiles at about twenty zoom levels and load only the tiles on screen. ProcPlanet does the same on a ball, generating tiles instead of downloading them:

- A cube projected onto the sphere gives six curved square faces. Each face is the root tile of its own tree: a tile splits into four children, each with the same number of samples, so each level doubles the detail.
- A tile stays split while its samples would look larger than about a pixel or two on screen, and merges back when they shrink below that, so the screen holds roughly the same number of tiles (tens to a few hundred) at any altitude. Cost follows the screen, not the planet.
- A tile is addressed by face, level and position, like a map tile's z/x/y. Its content depends only on the seed, the settings and that address, so a tile can be dropped and later regenerated identically, on any thread, in any order.

Google's S2 geometry library divides the Earth the same way: six cube faces, four children per cell, thirty levels down to about 1 cm².

Sizes on an Earth-sized planet (radius 6,371 km; a cube face spans about 10,000 km), with 256 samples along a tile edge:

| Level | Tile edge | Sample spacing |
| --- | --- | --- |
| 0 | 10,000 km | 39 km |
| 2 | 2,500 km | 9.8 km |
| 4 | 625 km | 2.4 km |
| 6 | 156 km | 610 m |
| 8 | 39 km | 150 m |
| 10 | 9.8 km | 38 m |
| 12 | 2.4 km | 9.5 m |
| 14 | 610 m | 2.4 m |
| 16 | 150 m | 0.6 m |

Level 16 over the whole planet would hold about 1.7 × 10¹⁵ samples, far beyond any storage, so on-demand generation is the only option at real scale, not an optimisation.

### Tiling options

- **O1 Cube-sphere tiles (recommended)**, with an equal-angle projection (cell areas within 1.42× of each other, against 5.2× for the plain projection). Used by Outerra, SpaceEngine, Proland, Kerbal Space Program and Undiscovered Worlds. Square tiles map directly to GPU textures.
- **O2 Subdivided icosahedron**: twenty triangular roots and more uniform cells, but triangular tiles complicate textures, and RimWorld-style hexagonal cells do not split into hexagons.
- **O3 Latitude/longitude tiles** (Google Maps, CesiumJS): the simplest addressing, but tiles crowd and stretch toward the poles (Google Maps cuts its map at 85° latitude).

A height field, one height per point of the sphere, cannot make caves, overhangs or arches. Volume terrain (Minecraft, No Man's Sky) can, at a far higher cost; caves can come later as separate local features at ground level.

## Keeping levels consistent

The coarse view is the truth: each level only adds detail smaller than its parent's samples and never contradicts what the parent shows. Two kinds of content behave differently.

### Point-wise detail

Content computed at any point of the sphere from that point alone, plus the smooth planet-wide data there:

- **Elevation** at level L is the planet-wide relief, smoothly interpolated, plus noise octaves up to that level's resolution. Each octave's strength comes from the local context in the planet data (rugged in mountains, gentle on plains, smooth on the sea floor) and shrinks with its wavelength. A finer level keeps every octave of the coarser one and only adds smaller ones.
- **Erosion-like detail**, ridges and gullies branching down slopes, from Rune Skovbo Johansen's erosion filter (2026), which evaluates each point in isolation and so suits tiles and GPUs. The reference shader is MPL-2.0: a port keeps that licence for its own file.
- **Objects** at ground level (trees, rocks) scattered with a seeded pattern per cell, their density from the biome. An object's existence depends only on its cell, so it stays put when tiles reload.

Point-wise content is seamless across tile edges and cube faces for free, as long as everything is computed from the 3D position on the sphere, never from a tile's own 2D coordinates. Undiscovered Worlds' author names cube-face edges as the main source of bugs.

### Planet-wide features

Content that depends on far-away places is computed once at planet scale, then refined under constraints:

- **Rivers** come first, and the terrain conforms to them. A planet-scale river is a curve from the drainage graph; each finer level adds meanders within its parent's sample (wider bends on flat land and for wider rivers) and carves a valley profile around the curve, with the bed always descending downstream. Smaller tributaries appear at the level where they become visible, each joining its parent river at a fixed point (Génevaux et al.'s hydrology-first terrain). At every level, water never runs uphill, and a river never jumps when the level changes.
- **Coastlines** move only by detail smaller than a coarse sample: islands too small to see from further out can appear, but large shapes cannot change.
- **Lakes** keep their planet-scale water level; finer levels only detail their shores. Small lakes (glacial lakes, oxbows) appear at finer levels in local hollows.
- **Biomes and vegetation**: the climate stays smooth from the planet data; finer levels vary vegetation with local terrain (slope, sun-facing side, altitude, distance to water: forest in valleys, bare ridges, green river banks) within the biome's range.

Streams and small lakes must form over areas larger than one tile, or watersheds would follow tile borders. How to do that is the main open question (Q1), and the subject of the experiment that opens M2.

## Rendering tiles

- Each tile is a mesh, a grid of vertices displaced by elevation, with color and normal textures at a higher resolution than its vertices. A tile stays visible until all four children are ready: never a hole, only a moment of blur.
- **Seams**: skirts, short walls hanging from tile edges, hide gaps between neighbours of different levels.
- **Popping**: vertices morph toward the next level's shape over a distance band (CDLOD), and textures cross-fade.
- **Culling**: tiles outside the view or below the horizon are skipped.
- **Atmosphere**: ProcUniverse's rim-glow shell suits the globe; seen from the ground, the sky needs a real scattering model (Bruneton, Hillaire) in M3.

## Streaming

- Tile requests are prioritised by on-screen size and closeness to the screen centre, generated in workers (or GPU compute), and returned as transferable typed arrays.
- A memory budget evicts the least recently used tiles; evicted tiles regenerate identically.
- Fast flights from orbit to the ground generate coarse levels first and accept blur while moving.

## Real scale

- **Position precision**: GPUs compute with 32-bit floats, about seven significant digits. At 6,371 km from the planet's centre the smallest step is half a metre, so vertices jitter visibly near the ground. Positions reach the GPU relative to the camera, computed on the CPU in 64-bit (JavaScript numbers already are). ProcUniverse solved the same problem with a floating camera origin ([floating-camera-origin.md](../../../ProcUniverse/docs/plans/done/floating-camera-origin.md), [deep-zoom-precision.md](../../../ProcUniverse/docs/plans/done/deep-zoom-precision.md)).
- **Noise precision**: noise evaluated in 32-bit at planet-sized coordinates loses its fine octaves for the same reason. Fine octaves are evaluated in tile-local coordinates, with the tile origin split into an exact integer lattice part and a small remainder computed in 64-bit.
- **Depth precision**: a near plane at one metre and a horizon thousands of kilometres away break a standard depth buffer; a logarithmic depth buffer (supported by Three.js) fixes it.
- **Life**: only what is near the camera is simulated in full; elsewhere a coarse simulation moves groups along routes at average speeds. Details wait until life gets a milestone.

## Risks

1. Rivers and lakes across levels, the main one: the experiment opening M2 tests it first.
2. Cube-face edges: everything computed from 3D positions, and one tested helper for neighbours across faces.
3. Seams and popping: known fixes (skirts, morphing, cross-fades).
4. Tile generation speed during fast zooms: coarse levels first, GPU compute if measurement calls for it.
5. Precision at ground level: a known fix, already done once in ProcUniverse.

## Open questions

- **Q1** How streams and small lakes form over areas larger than a tile without watersheds following tile borders: overlapping regions, regions with warped borders, or a drainage pass at an intermediate level over larger areas.
- **Q2** Tile size (vertices and texture resolution) and the on-screen error target.
- **Q3** Where per-tile detail runs: CPU workers or GPU compute, decided by measuring tile generation time.
- **Q4** Whether the ocean is part of the terrain tiles or a separate layer.
- **Q5** How far-view colours stay consistent with fine detail: averaging fine detail into coarse textures, or a far palette tuned to match.

## References

- [S2 cell hierarchy](https://s2geometry.io/devguide/s2cell_hierarchy) (Google): the cube-face quadtree over the Earth, and its comparison of projections.
- Proland (Bruneton, Neyret, INRIA): real-time rendering of real-scale planets with procedural refinement on the GPU.
- Filip Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps" (CDLOD), 2009.
- Thatcher Ulrich, "Rendering Massive Terrains using Chunked Level of Detail Control", SIGGRAPH 2002 course.
- Génevaux, Galin, Guérin, Peytavie, Beneš, "Terrain Generation Using Procedural Models Based on Hydrology", SIGGRAPH 2013.
- Rune Skovbo Johansen, ["Fast and Gorgeous Erosion Filter"](https://blog.runevision.com/2026/03/) (2026), with the "Advanced Terrain Erosion Filter" shader on Shadertoy (MPL-2.0).
- Jonathan Hill, [Undiscovered Worlds](https://undiscoveredworlds.blogspot.com): cube-sphere regions generated in background threads, fading in on zoom.
- Eric Bruneton and Fabrice Neyret, "Precomputed Atmospheric Scattering", 2008; Sébastien Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020.
- [CesiumJS](https://cesium.com/platform/cesiumjs/): a real-scale globe in the browser, proof that the precision and streaming problems are solvable on the web.
