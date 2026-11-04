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

- **Rivers** come first, and the terrain conforms to them. The M1 drainage graph is the truth: which cell drains into which, how much water passes, where the lakes are and where they spill. Each finer level only decides *where inside a cell* that water runs: the river's course through the cell, meanders, a valley profile carved around the course with the bed always descending, and the tributaries small enough to have been invisible one level up, each joining the existing network at a fixed point (Génevaux et al.'s hydrology-first terrain). The water a finer level adds is never new water: it partitions the runoff the coarse cell already counted. At every level, water never runs uphill, and a river never jumps when the level changes. How this stays consistent across tile borders is Q1, resolved below in "Rivers across levels and tiles".
- **Coastlines** move only by detail smaller than a coarse sample: islands too small to see from further out can appear, but large shapes cannot change.
- **Lakes** keep their planet-scale water level and outlet; finer levels only detail their shores, inside the lake's coarse cells and a one-cell margin. Small lakes (glacial lakes, ponds) appear at finer levels in hollows of the fine terrain that fit inside one stencil (see Q1); a hollow that does not fit is drained instead. Oxbows are decoration on the river primitive, not drainage.
- **Biomes and vegetation**: the climate stays smooth from the planet data; finer levels vary vegetation with local terrain (slope, sun-facing side, altitude, distance to water: forest in valleys, bare ridges, green river banks) within the biome's range.

### Rivers across levels and tiles

The problem (Q1): a stream's water comes from its whole catchment, which can span many tiles; a tile generated alone cannot know it. Computing drainage per tile from the fine heights gives flow directions that agree across borders (the heights are point-wise and deterministic), but the *amount* of water, and so which cells are streams, differs on the two sides of a border, and pits near a border cannot know their spill point. The result is watersheds and broken streams along tile borders, which Undiscovered Worlds' author reports for its regional maps ("linear seams between inland tiles"), and the Minecraft modding community reports for rivers made per chunk without context.

What the literature and working systems do:

- **Génevaux et al. 2013** grow the river network first, globally, as a graph (coast nodes expanded upstream by Horton–Strahler priority on a slope map), then build the terrain *from* the network: Voronoi cells of the river nodes, crest elevations forced above the three rivers around them "so that the water flows down consistently" (their Fig. 11: `crest = max(river elevations) + slope × distance`), river primitives with a profile perpendicular to the curve, carved into terrain primitives. The terrain is a continuous function evaluable at any point, hence "unlimited and locally varying level of detail", and "using noise can produce small local minima, but they remain negligible in the context of large-scale hydrology" (Sec. 6.2). The network growth itself is global; the paper does not refine an existing coarse network, and lists as limitations that the network "can subdivide only upstream; thus our algorithm cannot represent deltas or oxbow lakes" (Sec. 9). A 3,368 km² island is 81,853 primitives in 8 MB; a 30 km² portion needs 2,068 of them (Sec. 8).
- **Dendry (Gaillard et al., I3D 2019)** builds a branching network that is *locally computable*: "it can be evaluated at a spatial position without requiring the knowledge of the context", by placing jittered nodes on a grid per level and connecting each to a lower node of the coarser level, returning the distance to the tree; applied to "terrain heightfields with consistent river networks". About 10 s for 512² on four cores. This is the model for adding tributaries per tile: locality comes from a fixed stencil of neighbouring cells, hierarchy from each level connecting into the previous one.
- **Undiscovered Worlds** (regional maps, Feb–May 2019 posts) copies flow volume and direction from the global cell, draws the main river from the tile edges to a central junction with splines, sets its heights from the global heights ("20 metres" below the tile's base, a constant for the whole world because a varying one made "a river run uphill"), adds tributaries that join the main river at points found along it and whose flow is "added to the existing river all the way downstream until the exit point of the tile", then generates terrain that does not touch points that already have heights, so "the land tends to bulge upwards around the rivers". Lakes are built before rivers from the global lake surface, with tile edges raised above the surface. Its reported troubles are instructive: tributaries plunging to sea level, water flowing uphill after a lake raised a neighbour cell, rivers climbing into lakes, and seams between tiles. The lesson is that heights at the crossing points must come from one shared source and be strictly ordered before any terrain is made.
- **Barnes 2017** (parallel flow accumulation for trillion-cell DEMs, RichDEM) is the exact answer for a *fixed* tiled terrain: each tile computes its local accumulation, a small global graph of border links is solved once, and a final pass adds the offsets. It needs all tiles of a level, so it cannot drive on-demand tiles; its border-link graph is what the hierarchy below replaces with the coarse graph.
- **Schott et al. 2024** (Terrain Amplification using Multi-Scale Erosion, SIGGRAPH) amplifies a coarse terrain into a "hydrologically consistent" fine one by running thermal and stream-power erosion at several scales, offline, over a whole region. That is the heavy alternative for a regional pass (O6), not for tiles.
- **Cortial et al. 2020** (Real-time hyper-amplification of planets) subdivides a planet with "a controlled subdivision process that reproduces landforms and hydrosphere features at multiple scales" on the GPU, producing "valleys, rivers". Only the abstract was reachable in this research; the full method is worth reading before the M2 experiment.

Options for Q1:

- **O4 Overlapping regions** (apron): each tile computes drainage over itself plus a margin of neighbouring samples. Flow directions agree across borders, accumulation does not: a catchment longer than the margin is counted differently on each side, and the margin cannot be made large enough for rivers. Rejected as the mechanism; a one-cell margin survives inside O5.
- **O5 Coarse graph as truth, per-cell constructive refinement (recommended)**: the M1 drainage graph fixes every river crossing between two coarse cells, its elevation and its discharge; each finer level builds the course inside a cell, carves the terrain to it, and adds tributaries that drain the cell's own runoff into the network, all from a fixed 3×3-cell stencil. Nothing is ever simulated across more than that stencil, so a tile's content depends only on its address (the tiling invariant), and two tiles sharing a border compute the same streams because they run the same rule on the same stencil data.
- **O6 Drainage pass at an intermediate level over a large region**: when the camera reaches a level, simulate erosion and drainage over a region of many tiles (Undiscovered Worlds' regional map, Schott et al.'s amplification). Consistent inside the region, but the region's border is a tile border at a bigger scale, so the problem returns one scale up, the region's cost is seconds (a 4,096² region is 16 M cells) and it cannot start before the camera arrives. Rejected for M2; possible later for the ground look of M3, on top of O5.
- Warped or staggered tile borders only move where the problem shows; rejected.

How O5 works, level by level, starting from the M1 grid (a grid of N = 256 cells per face edge is tile level 0 with 256 samples per tile, N = 512 is level 1):

1. **Crossing points belong to edges, not tiles.** Where the coarse graph says cell A drains into its edge neighbour B, the river crosses their shared edge at a position along it hashed from the seed and the unordered pair (A, B). Both cells compute the same point from the same hash. Its elevation is the coarse river elevation of the pair, so the chain of crossings downstream is strictly descending, because the coarse graph is (see "What M1 must provide").
2. **Inside a cell, the course is a curve** from each entry crossing to the exit crossing through one junction point, as in Undiscovered Worlds and Génevaux's junction rule (tributaries join a larger river at a near-right angle). Meanders are added as noise along the curve with an amplitude capped at a fraction of the cell (say a tenth), wider on flat land and for larger discharge, so the course never leaves the cell by more than that margin and the carving stencil stays 3×3. The bed elevation along the curve runs from the entry height to the exit height as a cumulative sum of positive drops, so it descends strictly however the meanders wander. Each finer level keeps the parent's curve and adds smaller meanders to it.
3. **The terrain conforms.** The fine elevation is the smooth interpolation of the coarse one plus noise octaves, then *clamped by the river primitive*: no point may lie below the bed elevation of its nearest point on the curve plus a valley profile growing with the distance to it (Génevaux's river primitive and crest rule). The river is thus the lowest line of its valley and every slope near it faces it. Away from rivers, noise can still make hollows; see step 5.
4. **Tributaries appear per level, Dendry-style.** A level adds stream sources on a jittered grid of its own cells (one hash per fine cell decides whether a source exists there, with a probability from the runoff and the slope, so wet steep land gets more). Each source traces a descending path on the fine field to the nearest point of the existing network, lake or coast within the 3×3 stencil of its coarse cell, and the terrain is carved to that path as in step 3. The catchment of a tributary is the set of fine cells whose descent on the fine field reaches it inside the stencil; its discharge is that area times the runoff of the coarse cell (rain minus evaporation from the M1 climate). The sum over a coarse cell's tributaries equals the cell's own runoff, which the coarse discharge already includes, so the coarse river's discharge at its exit crossing is unchanged. A tributary whose path crosses into the neighbouring coarse cell is fine: its source cell owns it, both tiles enumerate sources in their own cells and in the one-cell margin, and draw every path that enters them.
5. **Hollows become ponds or drains.** After carving, a local Priority-Flood over the stencil fills hollows of the fine field. A hollow entirely inside the stencil becomes a small lake with a level and a spill into the network, carried to finer levels like a coarse lake. A hollow touching the stencil's outer ring cannot know its spill, so it is drained instead: its lowest point becomes a tributary source (step 4), which carves a channel out of it. This keeps every drop of water on a descending path without ever looking beyond the stencil.
6. **Lakes.** A coarse lake is a set of cells with one level and one outlet. The fine terrain inside its cells is kept below the level by a margin; the shoreline is where the fine elevation crosses the level, within the lake's cells plus a one-cell margin, so bays and islands appear but the lake neither leaves its basin nor floods its outlet cell's downstream side. Fine streams entering the lake end at its shore; the outlet river starts at the lake's outlet crossing with the lake's level.

Cost per 256² tile, estimated: the curves are a few dozen segments per coarse cell, so the carve is a distance to a handful of segments per sample, binned by cell, about the price of two to four noise octaves. Tributary tracing and the stencil flood run on the tile plus a one-cell margin, a few passes over the samples. The whole hydrology part should stay under about a third of the tile's noise budget. The river and lake records a tile carries forward to its children are small (curves, junctions, levels), so refining is incremental, not a re-simulation. Measured in the M2 opening experiment, which also answers Q3.

What could break O5:

- **Diagonal flow.** A coarse cell draining to a diagonal neighbour crosses at a corner shared by four cells, which has no owning edge. The M1 graph must drain through edge neighbours only, or record which edge each diagonal step leaves by. Edge-only receivers (the grid's `neighbors4`) are the simpler rule.
- **Ties.** A coarse river crossing a filled pit or a flat runs over equal elevations; the course inside those cells then has no drop to distribute. The M1 fill must leave a strict descent along every receiver chain outside lakes (Priority-Flood with an epsilon gradient, Barnes et al. 2014), so step 2 always has a positive drop.
- **Flat plains versus noise.** On a plain the drop per cell is tiny and the noise octaves large by comparison; the clamp of step 3 keeps the river lowest, but every hollow of the plain then becomes a pond or a drain channel. Expect many ponds on plains, which is what real plains look like; the experiment measures whether it reads well.
- **Big rivers.** At fine levels a river is wider than a sample; the primitive's profile carries width and depth from the discharge (about the square root of it), nothing else changes.
- **Deltas and braids** are not representable in a tree (Génevaux's limitation too); they stay decoration in the river primitive.
- **Cube corners**: a corner cell has three edge neighbours; the crossing rule needs no fourth. The one-cell margin of the stencil must be fetched with the grid's cross-face neighbour tables, never by 2D offsets.

## What M1 must provide

The data O5 reads, per cell of the M1 grid or per river and lake, so M1.6 and M1.7 build it the first time. Items marked *change* differ from the current M1.6 and M1.7 items in [../plans/globe.md](../plans/globe.md) or from the recipe in [planet-generation.md](planet-generation.md).

- **Receiver per land cell**, one of its four edge neighbours, or no receiver for ocean and for lake surfaces drained through their outlet (*change*: the recipe says "its lowest neighbour", which reads as eight; edge-only, or an explicit exit edge per cell).
- **Strict descent**: after the final fill, `elevation[receiver] < elevation[cell]` for every land cell outside a lake; lake cells sit at their lake's level and drain by the lake's outlet (*change*: the plan's AC9 and M1.6 test accept "lower or equal"; the fill must use an epsilon gradient and run after thermal smoothing, as the last step of the erosion stage, so no later smoothing reverses a slope).
- **Ground under lakes**: the elevation layer keeps the real ground; the fill result is the lake's level, not an overwritten elevation (*change*: "Priority-Flood fills pits" must not write the fill back into the elevation layer).
- **Drainage area and discharge for every land cell**, not only river cells: area in m² accumulated down the receivers, discharge in m³/s from runoff (annual precipitation minus evaporation) accumulated the same way; a **runoff layer** per cell so finer levels use the same number. Rivers are the cells above a discharge threshold, as planned.
- **River segments** as (cell, receiver, discharge), as planned, with the Strahler order derivable from the graph; no positions inside cells are stored. One shared pure function in `src/planet/` gives the crossing position of any pair (seed, cell, neighbour), and the globe's river lines pass through those points too (*change* to the M1.7 render item), so the globe and the zoom draw the same river.
- **Lakes** as a table: id, level, outlet cell (none for closed lakes), area, and whether it is closed (salt flat), plus the lake id per cell (*change*: the plan has a per-cell lake level; the table adds the outlet and the closed flag, which the zoom and the biomes both need).
- **Climate per cell as it is**: temperature and precipitation stay smooth fields the fine levels interpolate.
- **Grid alignment**: N stays a power of two times the tile's samples per edge, so a coarse cell is exactly a block of fine samples; the equal-angle projection splits a cell's face-coordinate range in half per level, so children align with the parent without resampling. Rivers and lakes are never bilinearly sampled, only the smooth fields are.

Not needed from M1: positions or meanders, river widths, fine lakes, any per-tile data. The M1 globe drawing rivers as straight lines through the crossing points is enough.

### The experiment that opens M2

A script over the generator's data, no renderer, run as a test: take a seed, pick an area of a few coarse cells with a river junction, a lake and a coast, and refine it three or four levels (39 km samples down to 2.4 km or 610 m) with O5. It proves the levels can agree and measures the cost. Checks, all deterministic:

1. **Address-only content**: each fine tile generated alone equals the same tile generated as part of a 2×2 block, byte for byte (elevation, stream curves, discharge, ponds).
2. **No uphill water**: every curve's bed descends strictly, sampled at every fine cell it crosses; every fine land cell's descent on the fine field reaches a curve, a lake, a pond or the ocean within the stencil.
3. **No contradiction with the parent**: the coarse river passes through the same crossing points at every level; the fine elevation averaged over a coarse cell stays within the noise amplitude of the coarse elevation; each coarse lake keeps its level and its outlet, and its fine area stays within its cells plus the margin; the discharge at each exit crossing equals the coarse discharge within 1%; the tributary catchments inside a coarse cell sum to the cell's area.
4. **No watersheds along tile borders**: the share of fine watershed-boundary cells lying on tile borders is no higher than on the same tiling shifted by half a tile, and streams crossing tile borders exist.
5. **Cost**: time per tile and level, logged; the target is a tile's hydrology under a few milliseconds at 256² on the dev machine, which also decides Q3.
6. **Looks**: an image dump of each level for Pierre, the gallery page's job.

If check 1 or 2 fails, the stencil rule has a hole; if check 4 fails, the stencil is too small; if check 5 fails by more than an order of magnitude, the carve moves to GPU compute (Q3) before anything else.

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

1. Rivers and lakes across levels, the main one. O5 narrows it to three conditions on the M1 data (edge-only receivers, strict descent, ground kept under lakes) and one rule for the fine levels (nothing looks beyond a 3×3 stencil of coarse cells). What remains is whether that rule reads well: the plains may fill with ponds and drain channels, and tributaries bounded by a stencil may look too regular. The experiment opening M2 tests it first, with the checks under "The experiment that opens M2".
2. Cube-face edges: everything computed from 3D positions, and one tested helper for neighbours across faces.
3. Seams and popping: known fixes (skirts, morphing, cross-fades).
4. Tile generation speed during fast zooms: coarse levels first, GPU compute if measurement calls for it.
5. Precision at ground level: a known fix, already done once in ProcUniverse.

## Open questions

- **Q1** How streams and small lakes form over areas larger than a tile without watersheds following tile borders. Recommended: O5, the M1 drainage graph as the truth and a constructive refinement per coarse cell from a 3×3 stencil ("Rivers across levels and tiles"), with the M1 data listed under "What M1 must provide". Decided once the M2 opening experiment passes its checks; O6 stays available for a ground-level erosion look in M3.
- **Q2** Tile size (vertices and texture resolution) and the on-screen error target.
- **Q3** Where per-tile detail runs: CPU workers or GPU compute, decided by measuring tile generation time.
- **Q4** Whether the ocean is part of the terrain tiles or a separate layer.
- **Q5** How far-view colours stay consistent with fine detail: averaging fine detail into coarse textures, or a far palette tuned to match.

## References

- [S2 cell hierarchy](https://s2geometry.io/devguide/s2cell_hierarchy) (Google): the cube-face quadtree over the Earth, and its comparison of projections.
- Proland (Bruneton, Neyret, INRIA): real-time rendering of real-scale planets with procedural refinement on the GPU.
- Filip Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps" (CDLOD), 2009.
- Thatcher Ulrich, "Rendering Massive Terrains using Chunked Level of Detail Control", SIGGRAPH 2002 course.
- Génevaux, Galin, Guérin, Peytavie, Beneš, ["Terrain Generation Using Procedural Models Based on Hydrology"](https://www.cs.purdue.edu/homes/bbenes/papers/Genevaux13ToG.pdf), ACM TOG 32(4), SIGGRAPH 2013: the river network first, crests above rivers, river and terrain primitives in a construction tree.
- Gaillard, Benes, Guérin, Galin, Rohmer, Cani, ["Dendry: A Procedural Model for Dendritic Patterns"](https://www.cs.purdue.edu/cgvlab/www/resources/papers/Gaillard-2019-Dendry_A_Procedural_Model_for_Dendritic_Patterns.pdf), I3D 2019, code at [mgaillard/Noise](https://github.com/mgaillard/Noise): locally computable branching networks, the model for per-tile tributaries.
- Richard Barnes, ["Parallel Non-divergent Flow Accumulation for Trillion Cell Digital Elevation Models on Desktops or Clusters"](https://arxiv.org/abs/1608.04431), Environmental Modelling & Software 2017 (RichDEM): tiled flow accumulation with a global border-link graph.
- Barnes, Lehman, Mulla, "Priority-Flood: An Optimal Depression-Filling and Watershed-Labeling Algorithm", Computers & Geosciences 2014, and "An Efficient Assignment of Drainage Direction Over Flat Surfaces", 2014: the fill with an epsilon gradient that leaves a strict descent.
- Schott, Galin, Guérin, Peytavie, Paris, ["Terrain Amplification using Multi-Scale Erosion"](https://h-schott.github.io/p/mserosion), ACM TOG 43(4), SIGGRAPH 2024, code at [H-Schott/MultiScaleErosion](https://github.com/H-Schott/MultiScaleErosion): a regional erosion pass that keeps the coarse hydrology (O6).
- Cortial, Peytavie, Galin, Guérin, "Real-time hyper-amplification of planets", The Visual Computer 2020: GPU subdivision of a planet with landforms and hydrosphere features at several scales; full text not read yet.
- Undiscovered Worlds posts on regional rivers and lakes: ["Carving the rivers"](https://undiscoveredworlds.blogspot.com/2019/02/carving-rivers.html), ["Creating detail on the regional map"](https://undiscoveredworlds.blogspot.com/2019/02/creating-detail-on-regional-map.html) (Feb 2019), and the May 2019 posts on canyons.
- [Rivers in Minecraft-style chunk generation](https://gist.github.com/alcatrazEscapee/8bd54572c8d3fe070d1ed92704dd6aed): why context-free per-chunk rivers end up cut at chunk borders.
- Rune Skovbo Johansen, ["Fast and Gorgeous Erosion Filter"](https://blog.runevision.com/2026/03/) (2026), with the "Advanced Terrain Erosion Filter" shader on Shadertoy (MPL-2.0).
- Jonathan Hill, [Undiscovered Worlds](https://undiscoveredworlds.blogspot.com): cube-sphere regions generated in background threads, fading in on zoom.
- Eric Bruneton and Fabrice Neyret, "Precomputed Atmospheric Scattering", 2008; Sébastien Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020.
- [CesiumJS](https://cesium.com/platform/cesiumjs/): a real-scale globe in the browser, proof that the precision and streaming problems are solvable on the web.
