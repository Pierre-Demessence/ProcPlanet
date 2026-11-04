import type { CubeSphereGrid, Vec3 } from '@/planet/grid';

import { UNASSIGNED_PLATE } from '@/planet/planet-data';

import type { ArrowOptions } from './arrow';

import { pushArrow } from './arrow';

// One arrow per plate, drawn as flat triangles just above the surface, in the
// direction the plate moves. Reads planet data only.

export type PlateArrowOptions = ArrowOptions;

/** Plates slower than this, in cm/yr, get no arrow. */
const MIN_SPEED = 0.05;

/**
 * Triangles (three floats per vertex, nine per triangle) of one arrow for
 * each plate, at the plate's cell nearest its centre. An arrow is longer for a
 * faster plate.
 */
export function buildPlateArrows(
  grid: CubeSphereGrid,
  plate: Uint8Array,
  velocityEast: Float32Array,
  velocityNorth: Float32Array,
  options: PlateArrowOptions,
): Float32Array {
  const directions = grid.directionTable();
  const sums = new Float64Array(256 * 3);
  const present = new Uint8Array(256);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const id = plate[cell]!;
    if (id === UNASSIGNED_PLATE)
      continue;
    present[id] = 1;
    sums[id * 3] = sums[id * 3]! + directions[cell * 3]!;
    sums[id * 3 + 1] = sums[id * 3 + 1]! + directions[cell * 3 + 1]!;
    sums[id * 3 + 2] = sums[id * 3 + 2]! + directions[cell * 3 + 2]!;
  }
  const lengths = Float64Array.from({ length: 256 }, (_, id) => Math.hypot(sums[id * 3]!, sums[id * 3 + 1]!, sums[id * 3 + 2]!) || 1);

  // The plate's own cell closest to its centre, so the arrow starts on the plate.
  const anchorCell = new Int32Array(256).fill(-1);
  const anchorDot = new Float64Array(256).fill(-2);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const id = plate[cell]!;
    if (present[id] === 0)
      continue;
    const dot = (directions[cell * 3]! * sums[id * 3]! + directions[cell * 3 + 1]! * sums[id * 3 + 1]! + directions[cell * 3 + 2]! * sums[id * 3 + 2]!) / lengths[id]!;
    if (dot > anchorDot[id]!) {
      anchorDot[id] = dot;
      anchorCell[id] = cell;
    }
  }

  const triangles: number[] = [];
  for (let id = 0; id < 256; id++) {
    const cell = anchorCell[id]!;
    if (cell < 0)
      continue;
    const east = velocityEast[cell]!;
    const north = velocityNorth[cell]!;
    const speed = Math.hypot(east, north);
    if (speed < MIN_SPEED)
      continue;
    const anchor: Vec3 = { x: directions[cell * 3]!, y: directions[cell * 3 + 1]!, z: directions[cell * 3 + 2]! };
    pushArrow(triangles, anchor, east, north, 0.04 + 0.012 * speed, 0.008, options);
  }
  return Float32Array.from(triangles);
}
