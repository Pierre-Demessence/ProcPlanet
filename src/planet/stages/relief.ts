import { perlin3D } from '@pierre/ecs/modules/noise';

import type { CubeSphereGrid } from '../grid';
import type { Stage } from './stage';

import { FACE_COUNT } from '../grid';

// Provisional relief: fractal noise continents with the sea level set by
// percentile. M1.4 replaces it with the plates-and-relief stage.

const OCTAVES = 6;
const BASE_FREQUENCY = 1.3;
const GAIN = 0.52;
const LACUNARITY = 2.1;
/** Height of the highest land cell, in metres. */
const MAX_LAND_M = 6000;
/** Depth of the deepest ocean cell, in metres. */
const MAX_DEPTH_M = 5500;
/** Bisection steps for the sea level: past the precision of a float32 noise value. */
const SEA_LEVEL_STEPS = 26;

/**
 * Turns raw noise into elevation in metres with the given share of the area (percent) under water.
 * Land cells get 0 or more and ocean cells less than 0, so the coverage is exact to a cell.
 */
export function shapeRelief(grid: CubeSphereGrid, raw: Float32Array, oceanPercent: number, elevation: Float32Array): void {
  const faceAreas = new Float64Array(grid.cellsPerFace);
  let totalArea = 0;
  for (let k = 0; k < grid.cellsPerFace; k++) {
    faceAreas[k] = grid.cellArea(k);
    totalArea += faceAreas[k]!;
  }
  totalArea *= FACE_COUNT;

  let min = Infinity;
  let max = -Infinity;
  for (const value of raw) {
    if (value < min)
      min = value;
    if (value > max)
      max = value;
  }

  const oceanAreaBelow = (level: number): number => {
    let area = 0;
    for (let face = 0; face < FACE_COUNT; face++) {
      const offset = face * grid.cellsPerFace;
      for (let k = 0; k < grid.cellsPerFace; k++) {
        if (raw[offset + k]! < level)
          area += faceAreas[k]!;
      }
    }
    return area;
  };

  let seaLevel: number;
  if (oceanPercent <= 0) {
    // Nothing lies below the lowest value: all land.
    seaLevel = min;
  }
  else if (oceanPercent >= 100) {
    seaLevel = max + 1;
  }
  else {
    const target = totalArea * oceanPercent / 100;
    let low = min;
    let high = max + 1;
    for (let step = 0; step < SEA_LEVEL_STEPS; step++) {
      const middle = (low + high) / 2;
      if (oceanAreaBelow(middle) < target)
        low = middle;
      else
        high = middle;
    }
    seaLevel = high;
  }

  const landSpan = Math.max(max - seaLevel, 1e-12);
  const oceanSpan = Math.max(seaLevel - min, 1e-12);
  for (let cell = 0; cell < raw.length; cell++) {
    const value = raw[cell]!;
    elevation[cell] = value >= seaLevel
      ? MAX_LAND_M * ((value - seaLevel) / landSpan) ** 1.4
      : -MAX_DEPTH_M * ((seaLevel - value) / oceanSpan);
  }
}

export const reliefStage: Stage = {
  label: 'Relief',
  name: 'relief',
  run(data, context) {
    const { grid, layers } = data;
    const noiseSeed = Math.floor(context.rng() * 0x100000000);

    const directions = new Float32Array(grid.cellCount * 3);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const direction = grid.cellDirection(cell);
      directions[cell * 3] = direction.x;
      directions[cell * 3 + 1] = direction.y;
      directions[cell * 3 + 2] = direction.z;
    }

    // Octaves are added one at a time so that each can be shown while the continents gain detail.
    const raw = new Float32Array(grid.cellCount);
    let amplitude = 1;
    let frequency = BASE_FREQUENCY;
    for (let octave = 0; octave < OCTAVES; octave++) {
      for (let cell = 0; cell < grid.cellCount; cell++) {
        raw[cell] = raw[cell]! + amplitude * perlin3D(
          directions[cell * 3]! * frequency,
          directions[cell * 3 + 1]! * frequency,
          directions[cell * 3 + 2]! * frequency,
          noiseSeed + octave,
        );
      }
      amplitude *= GAIN;
      frequency *= LACUNARITY;
      shapeRelief(grid, raw, context.settings.oceanCoverage, layers.elevation);
      context.snapshot(['elevation']);
      context.progress((octave + 1) / OCTAVES);
    }
  },
};
