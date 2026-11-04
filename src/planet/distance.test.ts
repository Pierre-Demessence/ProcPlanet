import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import { DiscWalker, FAR_M, propagateDistance } from './distance';
import { CubeSphereGrid } from './grid';
import { areaQuantile } from './quantile';

const N = 32;
const RADIUS = 6_371_000;
const grid = new CubeSphereGrid(N);

function arc(a: number, b: number): number {
  const d = grid.directionTable();
  const chord = Math.hypot(d[a * 3]! - d[b * 3]!, d[a * 3 + 1]! - d[b * 3 + 1]!, d[a * 3 + 2]! - d[b * 3 + 2]!);
  return 2 * Math.asin(Math.min(1, chord / 2)) * RADIUS;
}

describe('propagateDistance', () => {
  it('measures the great-circle distance to the nearest source, close to the exact nearest', () => {
    const rand = makeSeededRng(3);
    const sources = Array.from({ length: 6 }, () => Math.floor(rand() * grid.cellCount));
    const field = propagateDistance(grid, sources, RADIUS);
    let worst = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const exact = Math.min(...sources.map(source => arc(cell, source)));
      // The field's distance is to a real source, so never below the exact nearest.
      expect(field.distance[cell]!).toBeGreaterThanOrEqual(exact - 100);
      expect(field.distance[cell]!).toBeCloseTo(arc(cell, field.source[cell]!), -2);
      worst = Math.max(worst, field.distance[cell]! - exact);
    }
    // Wrong picks are rare and small next to a cell (about 300 km at this resolution).
    expect(worst).toBeLessThan(300_000);
  });

  it('is zero at the sources and reports far when there are none', () => {
    const field = propagateDistance(grid, [5, 900], RADIUS);
    expect(field.distance[5]).toBe(0);
    expect(field.source[900]).toBe(900);
    const none = propagateDistance(grid, [], RADIUS);
    expect(none.distance[0]).toBe(FAR_M);
    expect(none.source[0]).toBe(-1);
  });

  it('crosses cube edges without a step in the distance', () => {
    const field = propagateDistance(grid, [grid.directionToCell({ x: 1, y: 0, z: 0 })], RADIUS);
    // Around the whole sphere the farthest cell is half a turn away.
    expect(Math.max(...field.distance)).toBeGreaterThan(0.95 * Math.PI * RADIUS);
    expect(Math.max(...field.distance)).toBeLessThan(1.05 * Math.PI * RADIUS);
  });
});

describe('discWalker', () => {
  it('visits exactly the cells within the radius, once each', () => {
    const walker = new DiscWalker(grid);
    for (const center of [0, 777, 3000, grid.cellCount - 1]) {
      const seen = new Map<number, number>();
      walker.walk(center, 1_200_000, RADIUS, (cell, metres) => {
        expect(seen.has(cell)).toBe(false);
        seen.set(cell, metres);
      });
      for (let cell = 0; cell < grid.cellCount; cell++) {
        const inside = arc(cell, center) <= 1_200_000 - 1000;
        if (inside)
          expect(seen.has(cell)).toBe(true);
        if (seen.has(cell))
          expect(arc(cell, center)).toBeLessThanOrEqual(1_200_000 + 1000);
      }
    }
  });
});

describe('areaQuantile', () => {
  it('puts the asked share of the area below the level', () => {
    const rand = makeSeededRng(8);
    const values = Float32Array.from({ length: grid.cellCount }, () => rand() * 100);
    for (const fraction of [0.1, 0.5, 0.7, 0.93]) {
      const level = areaQuantile(grid, values, fraction);
      let below = 0;
      let total = 0;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        total += grid.cellArea(cell);
        if (values[cell]! < level)
          below += grid.cellArea(cell);
      }
      expect(Math.abs(below / total - fraction)).toBeLessThan(0.002);
    }
  });

  it('leaves nothing below at 0 and everything at 1', () => {
    const values = Float32Array.from({ length: grid.cellCount }, (_, cell) => cell);
    expect(values.every(value => value >= areaQuantile(grid, values, 0))).toBe(true);
    expect(values.every(value => value < areaQuantile(grid, values, 1))).toBe(true);
  });
});
