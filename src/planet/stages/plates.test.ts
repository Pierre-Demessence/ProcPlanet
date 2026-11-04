import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from '../grid';
import { createPlanetData, CRUST_CONTINENTAL, UNASSIGNED_PLATE } from '../planet-data';
import { growPlates, makePlateMotions, placeContinents } from './plates';

const grid = new CubeSphereGrid(32);

function areaShare(inside: (cell: number) => boolean): number {
  let covered = 0;
  let total = 0;
  for (let cell = 0; cell < grid.cellCount; cell++) {
    total += grid.cellArea(cell);
    if (inside(cell))
      covered += grid.cellArea(cell);
  }
  return covered / total;
}

/** The number of pieces a set of cells falls into, joining cells that share an edge. */
function pieces(member: (cell: number) => boolean): number {
  const neighbors = grid.neighborTable();
  const seen = new Uint8Array(grid.cellCount);
  let count = 0;
  for (let start = 0; start < grid.cellCount; start++) {
    if (!member(start) || seen[start] === 1)
      continue;
    count++;
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const cell = stack.pop()!;
      for (let k = 0; k < 4; k++) {
        const next = neighbors[cell * 4 + k]!;
        if (member(next) && seen[next] === 0) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
  }
  return count;
}

describe('growPlates', () => {
  it('claims every cell for one of the asked plates, each plate in one piece', () => {
    for (const count of [2, 7, 14, 40]) {
      const data = createPlanetData(grid);
      growPlates(data, count, makeSeededRng(count), 99);
      const { plate } = data.layers;
      expect(plate.includes(UNASSIGNED_PLATE)).toBe(false);
      expect(new Set(plate).size).toBe(count);
      for (let id = 0; id < count; id++)
        expect(pieces(cell => plate[cell] === id)).toBe(1);
    }
  });

  it('reports its growth as it goes', () => {
    const data = createPlanetData(grid);
    const reports: number[] = [];
    growPlates(data, 10, makeSeededRng(1), 1, done => reports.push(done));
    expect(reports.length).toBeGreaterThanOrEqual(8);
    expect(reports.at(-1)).toBeCloseTo(1, 5);
  });

  it('never squeezes a plate down to a speck, even with many plates', () => {
    const fine = new CubeSphereGrid(128);
    for (let seed = 1; seed <= 8; seed++) {
      const data = createPlanetData(fine);
      growPlates(data, 40, makeSeededRng(seed), seed * 7);
      const sizes = Array.from<number>({ length: 40 }).fill(0);
      for (const id of data.layers.plate)
        sizes[id]!++;
      expect(Math.min(...sizes), `seed ${seed}`).toBeGreaterThanOrEqual(10);
    }
  });

  it('gives plates of different sizes', () => {
    const data = createPlanetData(grid);
    growPlates(data, 14, makeSeededRng(4), 4);
    const sizes = [...new Set(data.layers.plate)].map(id => data.layers.plate.filter(value => value === id).length);
    expect(Math.max(...sizes)).toBeGreaterThan(1.5 * Math.min(...sizes));
  });
});

describe('placeContinents', () => {
  it('covers the continental share the ocean coverage needs, area-weighted', () => {
    const crust = new Uint8Array(grid.cellCount);
    for (const [ocean, share] of [[70, 0.36], [50, 0.56], [90, 0.16], [100, 0], [0, 1]] as const) {
      placeContinents(grid, crust, ocean, 0.5, 7);
      expect(Math.abs(areaShare(cell => crust[cell] === CRUST_CONTINENTAL) - share)).toBeLessThan(0.01);
    }
  });

  it('breaks the land into more pieces as fragmentation grows', () => {
    const count = (fragmentation: number): number => {
      const crust = new Uint8Array(grid.cellCount);
      placeContinents(grid, crust, 70, fragmentation, 21);
      return pieces(cell => crust[cell] === CRUST_CONTINENTAL);
    };
    expect(count(1)).toBeGreaterThan(count(0));
  });
});

describe('placeContinents at a finer grid', () => {
  it('leaves no speck of crust smaller than about 50,000 km², continental or oceanic', () => {
    const fine = new CubeSphereGrid(128);
    const crust = new Uint8Array(fine.cellCount);
    placeContinents(fine, crust, 70, 1, 13);
    const neighbors = fine.neighborTable();
    const seen = new Uint8Array(fine.cellCount);
    let smallest = Infinity;
    for (let start = 0; start < fine.cellCount; start++) {
      if (seen[start] === 1)
        continue;
      const kind = crust[start];
      const piece = [start];
      seen[start] = 1;
      let area = 0;
      for (let at = 0; at < piece.length; at++) {
        const cell = piece[at]!;
        area += fine.cellArea(cell);
        for (let k = 0; k < 4; k++) {
          const next = neighbors[cell * 4 + k]!;
          if (seen[next] === 0 && crust[next] === kind) {
            seen[next] = 1;
            piece.push(next);
          }
        }
      }
      smallest = Math.min(smallest, area);
    }
    expect(smallest / (4 * Math.PI)).toBeGreaterThanOrEqual(1e-4);
  });
});

describe('makePlateMotions', () => {
  it('gives each plate a unit pole, a speed in the real range and a density', () => {
    const motions = makePlateMotions(30, makeSeededRng(2));
    expect(motions).toHaveLength(30);
    for (const motion of motions) {
      expect(Math.hypot(motion.pole.x, motion.pole.y, motion.pole.z)).toBeCloseTo(1, 9);
      expect(motion.speed).toBeGreaterThanOrEqual(1);
      expect(motion.speed).toBeLessThanOrEqual(10);
      expect(motion.density).toBeGreaterThanOrEqual(0);
      expect(motion.density).toBeLessThan(1);
    }
  });
});
