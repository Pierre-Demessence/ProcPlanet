import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from './grid';
import { hashLayer } from './hash';
import { PLACEHOLDER_MAX_ELEVATION_M, PLACEHOLDER_MIN_ELEVATION_M, placeholderElevation } from './placeholder';

const grid = new CubeSphereGrid(16);

describe('placeholderElevation', () => {
  it('is deterministic per seed and differs between seeds', () => {
    expect(hashLayer(placeholderElevation(grid, 1))).toBe(hashLayer(placeholderElevation(grid, 1)));
    expect(hashLayer(placeholderElevation(grid, 1))).not.toBe(hashLayer(placeholderElevation(grid, 2)));
  });

  it('stays within its range and has both land and ocean', () => {
    const elevation = placeholderElevation(grid, 1);
    let land = 0;
    for (const metres of elevation) {
      expect(Number.isFinite(metres)).toBe(true);
      expect(metres).toBeLessThanOrEqual(PLACEHOLDER_MAX_ELEVATION_M);
      expect(metres).toBeGreaterThanOrEqual(PLACEHOLDER_MIN_ELEVATION_M);
      if (metres > 0)
        land++;
    }
    expect(land).toBeGreaterThan(0);
    expect(land).toBeLessThan(elevation.length);
  });
});
