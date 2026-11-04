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

  it('with speeds, gives each cell the source that reaches it soonest, and the distance to that source', () => {
    const slow = grid.directionToCell({ x: 1, y: 0, z: 0 });
    const fast = grid.directionToCell({ x: 0, y: 0, z: 1 });
    const speeds = new Float32Array(grid.cellCount);
    speeds[slow] = 1;
    speeds[fast] = 4;
    const field = propagateDistance(grid, [slow, fast], RADIUS, speeds);
    // Nearer the slow source, but the fast one gets there first.
    const between = grid.directionToCell({ x: Math.cos(0.6), y: 0, z: Math.sin(0.6) });
    expect(arc(between, slow)).toBeLessThan(arc(between, fast));
    expect(field.source[between]).toBe(fast);
    expect(field.distance[between]!).toBeCloseTo(arc(between, fast), -3);
    expect(field.source[slow]).toBe(slow);
  });

  it('leaves cells beyond the reach unreached', () => {
    const source = grid.directionToCell({ x: 1, y: 0, z: 0 });
    const field = propagateDistance(grid, [source], RADIUS, undefined, 1_000_000);
    const far = grid.directionToCell({ x: -1, y: 0, z: 0 });
    expect(field.source[far]).toBe(-1);
    expect(field.distance[far]).toBe(FAR_M);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (field.source[cell]! >= 0)
        expect(field.distance[cell]!).toBeLessThanOrEqual(1_000_000);
    }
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
