# Decisions

Next ID: D6

Decisions where a reader of the code would ask "why this way and not X?" and
the answer is not in the code, a comment or `AGENTS.md`. A few lines each: the
decision, why, and the rejected alternatives someone would plausibly propose
again. Replace an entry when a decision is reversed; prune it once the code
makes it self-evident.

## D1 Data is separate from looks, and the first look is stylized

The generator produces data only; renderers turn the same data into different looks, so looks can change or multiply without touching generation and are iterated once the data is solid. The first look is stylized (flat biome colors, relief shading, depth-shaded ocean, rivers as lines that widen downstream), in the spirit of RimWorld's world map.

Why: a near-photographic planet that lacks detail falls into an uncanny valley, while a stylized one stays pleasant at any level of detail. Rejected: photo-realism.

## D2 One cube-sphere grid for simulation, storage and tiles

The planet is six cube faces projected onto the sphere (equal-angle), each an N×N grid; the zoom tiles use the same addressing, so one system serves simulation, storage, GPU textures and rendering.

Why: no second grid to keep consistent with the tiles. Rejected: a geodesic hexagonal grid (a second grid, and hexagons do not subdivide into hexagons), irregular points (slower neighbourhoods, resampling into tiles), latitude/longitude (cells crowd the poles).

## D3 three.js `three/webgpu`

WebGPU where available with automatic WebGL2 fallback, shaders written once in TSL; ProcUniverse already uses this stack.

Rejected: raw WebGPU (no fallback, rebuilds what three.js provides), CesiumJS (built around real geodata: WebGL only, latitude/longitude tiles that crowd the poles, little control over looks or simulation), Babylon.js (no gain over three.js here).

## D4 Generation runs on the CPU in a worker

Typed arrays in a dedicated Web Worker: deterministic, unit-testable in Node, debuggable. GPU compute replaces a stage only where measurement shows the CPU is too slow, most likely per-tile detail during fast zooms.

## D5 Static plates first

Plates are fixed rigid rotations over a placed continental crust, as in Experilous and Red Blob Games. Time-stepped tectonics (plates moving, colliding, merging and splitting) come later if static plates give plate-shaped continents; they would also allow watching plates drift.
