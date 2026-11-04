import { fbm3D } from '@pierre/ecs/modules/noise';

import type { CubeSphereGrid } from './grid';

/** Highest placeholder peak, in metres. */
export const PLACEHOLDER_MAX_ELEVATION_M = 6000;
/** Deepest placeholder ocean floor, in metres. */
export const PLACEHOLDER_MIN_ELEVATION_M = -5000;

/**
 * Stand-in relief for the viewer: 3D fractal noise per cell, in metres, with
 * land above zero. The generation pipeline (M1.3) replaces it.
 */
export function placeholderElevation(grid: CubeSphereGrid, seed: number): Float32Array {
  const elevation = new Float32Array(grid.cellCount);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const d = grid.cellDirection(cell);
    const noise = fbm3D(d.x, d.y, d.z, { frequency: 1.6, octaves: 6, seed });
    // Noise is in [-1, 1]; shifted a little down so that oceans cover a bit over half.
    const height = Math.max(-1, Math.min(1, noise * 1.8 - 0.1));
    elevation[cell] = height >= 0 ? height * PLACEHOLDER_MAX_ELEVATION_M : height * -PLACEHOLDER_MIN_ELEVATION_M;
  }
  return elevation;
}
