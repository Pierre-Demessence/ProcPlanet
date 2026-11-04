import type { CubeSphereGrid } from './grid';

import { FACE_COUNT } from './grid';

/** Bisection steps: far past the precision of a float32 value. */
const STEPS = 32;

/**
 * The level that `fraction` (0 to 1) of the surface area lies below, found by
 * bisection with cells weighted by area. At 0 nothing lies below the level
 * and at 1 everything does. `stride` > 1 looks at every n-th cell of a face
 * only, a quick estimate for views that are replaced by the exact run.
 */
export function areaQuantile(grid: CubeSphereGrid, values: Float32Array, fraction: number, stride = 1): number {
  const perFace = grid.cellsPerFace;
  const areas = new Float64Array(perFace);
  for (let k = 0; k < perFace; k++)
    areas[k] = grid.cellArea(k);

  let min = Infinity;
  let max = -Infinity;
  let total = 0;
  for (let face = 0; face < FACE_COUNT; face++) {
    const offset = face * perFace;
    for (let k = 0; k < perFace; k += stride) {
      const value = values[offset + k]!;
      if (value < min)
        min = value;
      if (value > max)
        max = value;
      total += areas[k]!;
    }
  }
  if (fraction <= 0)
    return min;
  if (fraction >= 1)
    return max + 1;

  const target = total * fraction;
  const areaBelow = (level: number): number => {
    let area = 0;
    for (let face = 0; face < FACE_COUNT; face++) {
      const offset = face * perFace;
      for (let k = 0; k < perFace; k += stride) {
        if (values[offset + k]! < level)
          area += areas[k]!;
      }
    }
    return area;
  };

  let low = min;
  let high = max + 1;
  for (let step = 0; step < STEPS; step++) {
    const middle = (low + high) / 2;
    if (areaBelow(middle) < target)
      low = middle;
    else
      high = middle;
  }
  return high;
}
