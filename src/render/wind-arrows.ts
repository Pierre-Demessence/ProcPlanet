import type { CubeSphereGrid, Vec3 } from '@/planet/grid';

import type { ArrowOptions } from './arrow';

import { pushArrow } from './arrow';

// The wind as a lattice of arrows just above the surface, pointing the way the
// air goes, longer for a stronger wind. Reads planet data only.

/** Arrows along the edge of a cube face. */
const ARROWS_PER_EDGE = 16;
/** Winds slower than this, in m/s, get no arrow. */
const MIN_SPEED = 0.4;
/** The longest arrow, in radians, so neighbours do not run into each other. */
const MAX_LENGTH = 0.085;

/**
 * Triangles of one arrow for each lattice cell whose wind is not calm. The
 * lattice is a regular pattern of cells on every face.
 */
export function buildWindArrows(grid: CubeSphereGrid, windEast: Float32Array, windNorth: Float32Array, options: ArrowOptions): Float32Array {
  const directions = grid.directionTable();
  const n = grid.resolution;
  const perEdge = Math.min(n, ARROWS_PER_EDGE);
  const triangles: number[] = [];
  for (let face = 0; face < 6; face++) {
    for (let b = 0; b < perEdge; b++) {
      for (let a = 0; a < perEdge; a++) {
        const cell = grid.cellIndex(face, Math.floor((a + 0.5) * n / perEdge), Math.floor((b + 0.5) * n / perEdge));
        const east = windEast[cell]!;
        const north = windNorth[cell]!;
        const speed = Math.hypot(east, north);
        if (speed < MIN_SPEED)
          continue;
        const anchor: Vec3 = { x: directions[cell * 3]!, y: directions[cell * 3 + 1]!, z: directions[cell * 3 + 2]! };
        pushArrow(triangles, anchor, east, north, Math.min(MAX_LENGTH, 0.022 + 0.007 * speed), 0.0055, options);
      }
    }
  }
  return Float32Array.from(triangles);
}
