import type { PlanetData } from '../planet-data';
import type { Stage } from './stage';

import { accumulateDownstream, settleDrainage } from '../drainage';

// Erosion: rivers cut valleys into the uplifted relief. Stream-power erosion
// (Braun and Willett 2013, as in Cordonnier et al. 2016) lowers each cell
// towards the cell it drains to, the faster the more water passes through it,
// solved implicitly so a large step stays stable. Rain, from the first climate
// pass, weights how much water each cell adds. The drainage graph comes from
// a Priority-Flood (`drainage.ts`) repeated every few steps, so rivers find
// new courses as the ground changes and lakes stay where the ground holds
// water. A light thermal smoothing follows, and the stage ends by settling the
// depressions for good: lakes, a slope for flat ground, and the layers that
// describe where the water goes.

/** Erosion steps, and how often the drainage graph is recomputed. */
export const EROSION_STEPS = 40;
const REFLOOD_EVERY = 5;
/** Every n-th step is shown while watching. */
const SNAPSHOT_EVERY = 8;
/** The tectonic uplift added again during the run, as a share of the uplift layer. The relief already holds it once. */
const UPLIFT_SHARE = 0.2;
/**
 * How much of the height above its receiver a cell sheds in one step when it
 * drains 10,000 km² (`REFERENCE_AREA_M2`) of average rain over a stretch of
 * 40 km (`REFERENCE_LENGTH_M`). It grows with the square root of the water
 * and falls with the distance, as in stream-power erosion with exponents 1/2 and 1.
 */
const EROSIVITY = 0.1;
const REFERENCE_AREA_M2 = 1e10;
const REFERENCE_LENGTH_M = 40_000;
/** Rain weights of a cell against the mean of the land: neither a desert nor a rainforest changes the water by more than this. */
const MIN_RAIN_WEIGHT = 0.15;
const MAX_RAIN_WEIGHT = 3;
/** A depression deeper than this, in metres, is a lake; shallower ones are filled. Tuned in M1.9. */
export const MIN_LAKE_DEPTH_M = 25;
/** Thermal smoothing: slopes (rise over run) steeper than this slump, in a few passes, each moving this share of the excess. */
const TALUS_SLOPE = 0.035;
const THERMAL_PASSES = 3;
const THERMAL_RATE = 0.4;

/** Width of every cell in metres, taken as the side of a square of its area. */
function cellSizes(data: PlanetData, radius: number): Float64Array {
  const sizes = new Float64Array(data.grid.cellCount);
  for (let cell = 0; cell < sizes.length; cell++)
    sizes[cell] = radius * Math.sqrt(data.grid.cellArea(cell));
  return sizes;
}

/** Water each cell adds, in square metres: its area, times how rainy it is against the land's mean. */
function rainWeights(data: PlanetData, sizes: Float64Array): Float64Array {
  const { layers } = data;
  const weights = new Float64Array(sizes.length);
  let rain = 0;
  let landArea = 0;
  for (let cell = 0; cell < sizes.length; cell++) {
    if (layers.elevation[cell]! < 0)
      continue;
    const area = sizes[cell]! * sizes[cell]!;
    weights[cell] = area;
    rain += (layers.precipitationJune[cell]! + layers.precipitationDecember[cell]!) / 2 * area;
    landArea += area;
  }
  const mean = landArea > 0 ? rain / landArea : 0;
  if (mean <= 0)
    return weights;
  for (let cell = 0; cell < sizes.length; cell++) {
    if (weights[cell]! > 0) {
      const share = (layers.precipitationJune[cell]! + layers.precipitationDecember[cell]!) / 2 / mean;
      weights[cell] = weights[cell]! * Math.min(MAX_RAIN_WEIGHT, Math.max(MIN_RAIN_WEIGHT, share));
    }
  }
  return weights;
}

/** Slumps slopes steeper than the talus slope between land cells, from the higher cell to the lower one. */
function smoothThermally(data: PlanetData, sizes: Float64Array): void {
  const { grid, layers } = data;
  const neighbors = grid.neighborTable();
  const { elevation } = layers;
  const change = new Float64Array(grid.cellCount);
  for (let pass = 0; pass < THERMAL_PASSES; pass++) {
    change.fill(0);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (elevation[cell]! < 0)
        continue;
      for (let k = 0; k < 4; k++) {
        const next = neighbors[cell * 4 + k]!;
        if (elevation[next]! < 0)
          continue;
        const excess = elevation[cell]! - elevation[next]! - TALUS_SLOPE * (sizes[cell]! + sizes[next]!) / 2;
        if (excess > 0) {
          const moved = THERMAL_RATE * excess / 2;
          change[cell] = change[cell]! - moved;
          change[next] = change[next]! + moved;
        }
      }
    }
    for (let cell = 0; cell < grid.cellCount; cell++)
      elevation[cell] = elevation[cell]! + change[cell]!;
  }
}

export const erosionStage: Stage = {
  label: 'Erosion',
  name: 'erosion',
  run(data, context) {
    const { grid, layers } = data;
    const { settings } = context;
    const { elevation } = layers;
    const count = grid.cellCount;
    const sizes = cellSizes(data, settings.radius);
    const weights = rainWeights(data, sizes);

    // Tectonic uplift still acting while the rivers cut, per step.
    const uplift = new Float64Array(count);
    for (let cell = 0; cell < count; cell++) {
      if (elevation[cell]! >= 0 && layers.uplift[cell]! > 0)
        uplift[cell] = layers.uplift[cell]! * settings.mountainHeight * UPLIFT_SHARE / EROSION_STEPS;
    }

    let drainage = settleDrainage(grid, elevation, MIN_LAKE_DEPTH_M, settings.radius);
    for (let step = 0; step < EROSION_STEPS; step++) {
      if (step > 0 && step % REFLOOD_EVERY === 0)
        drainage = settleDrainage(grid, elevation, MIN_LAKE_DEPTH_M, settings.radius);
      const { flood, lake } = drainage;
      const { level, order, parent } = flood;
      const { cells: catchment } = accumulateDownstream(flood, weights);

      // Receivers come before the cells that drain into them, so each cell sees its receiver's new height.
      for (let k = 0; k < flood.count; k++) {
        const cell = order[k]!;
        if (elevation[cell]! < 0)
          continue;
        const raised = elevation[cell]! + uplift[cell]!;
        const next = parent[cell]!;
        if (next < 0 || lake[cell] !== 0) {
          elevation[cell] = raised;
          continue;
        }
        // The water in a lake stands at its level; the sea is level 0 whatever its depth.
        const surface = lake[next] !== 0 ? level[next]! : Math.max(0, elevation[next]!);
        if (raised <= surface) {
          elevation[cell] = raised;
          continue;
        }
        const reach = (sizes[cell]! + sizes[next]!) / 2;
        const factor = EROSIVITY * Math.sqrt(catchment[cell]! / REFERENCE_AREA_M2) * REFERENCE_LENGTH_M / reach;
        elevation[cell] = (raised + factor * surface) / (1 + factor);
      }

      context.progress(0.8 * (step + 1) / EROSION_STEPS);
      if ((step + 1) % SNAPSHOT_EVERY === 0 && step + 1 < EROSION_STEPS)
        context.snapshot(['elevation']);
    }

    smoothThermally(data, sizes);
    context.progress(0.9);

    // The final settling, after the last change to the ground, so nothing reverses a slope afterwards.
    drainage = settleDrainage(grid, elevation, MIN_LAKE_DEPTH_M, settings.radius);
    const { cells, lakes: lakeTotals } = accumulateDownstream(drainage.flood, weights.map((_, cell) => elevation[cell]! < 0 ? 0 : sizes[cell]! * sizes[cell]!), drainage);
    data.lakes = drainage.lakes;
    layers.lake.set(drainage.lake);
    for (let cell = 0; cell < count; cell++) {
      const id = drainage.lake[cell]!;
      const onLand = elevation[cell]! >= 0;
      layers.receiver[cell] = onLand && id === 0 ? drainage.flood.parent[cell]! : -1;
      layers.drainageArea[cell] = !onLand ? 0 : id > 0 ? lakeTotals[id]! : cells[cell]!;
    }
    context.progress(1);
    context.snapshot(['elevation', 'drainageArea']);
  },
};
