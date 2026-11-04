import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from '@/planet/grid';

import { buildWindArrows } from './wind-arrows';

const grid = new CubeSphereGrid(32);
const OPTIONS = { lift: 0.002, widthScale: 1 };
const FLOATS_PER_ARROW = 3 * 9;

const uniform = (value: number): Float32Array => new Float32Array(grid.cellCount).fill(value);

describe('buildWindArrows', () => {
  it('draws a lattice of arrows on the sphere just above the surface', () => {
    const positions = buildWindArrows(grid, uniform(5), uniform(0), OPTIONS);
    // 16 by 16 arrows on each of six faces.
    expect(positions.length).toBe(6 * 16 * 16 * FLOATS_PER_ARROW);
    for (let k = 0; k < positions.length; k += 3)
      expect(Math.hypot(positions[k]!, positions[k + 1]!, positions[k + 2]!)).toBeCloseTo(1.002, 5);
  });

  it('skips calm air', () => {
    expect(buildWindArrows(grid, uniform(0.1), uniform(-0.1), OPTIONS)).toHaveLength(0);
    const east = uniform(0);
    const north = uniform(0);
    east[grid.cellIndex(4, 1, 1)] = 6;
    expect(buildWindArrows(grid, east, north, OPTIONS).length).toBeLessThanOrEqual(2 * FLOATS_PER_ARROW);
  });

  it('points each arrow the way the wind blows and makes a stronger wind longer', () => {
    // Seen from +Z, east is +X and north is +Y.
    const length = (positions: Float32Array): number => Math.hypot(positions[21]! - positions[0]!, positions[22]! - positions[1]!, positions[23]! - positions[2]!);
    const only = (east: number, north: number): Float32Array => {
      const e = uniform(0);
      const n = uniform(0);
      const cell = grid.cellIndex(4, 9, 9);
      e[cell] = east;
      n[cell] = north;
      return buildWindArrows(grid, e, n, OPTIONS);
    };
    const eastward = only(6, 0);
    expect(eastward).toHaveLength(FLOATS_PER_ARROW);
    expect(eastward[21]! - eastward[0]!).toBeGreaterThan(0.03);
    const northward = only(0, 6);
    expect(northward[22]! - northward[1]!).toBeGreaterThan(0.03);
    expect(length(only(10, 0))).toBeGreaterThan(length(only(2, 0)) * 1.2);
  });
});
