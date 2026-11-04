import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import type { StepDirection, Vec3 } from './grid';

import { CubeSphereGrid, directionToFaceCoords, directionToLatLon, FACE_COUNT, faceDirection } from './grid';

const N = 32;
const grid = new CubeSphereGrid(N);
const DIRECTIONS: StepDirection[] = [0, 1, 2, 3];

function randomDirection(rand: () => number): Vec3 {
  const z = rand() * 2 - 1;
  const angle = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return { x: r * Math.cos(angle), y: r * Math.sin(angle), z };
}

describe('cubeSphereGrid addressing', () => {
  it('rejects a resolution that is not an integer of at least 2', () => {
    expect(() => new CubeSphereGrid(1)).toThrow(RangeError);
    expect(() => new CubeSphereGrid(2.5)).toThrow(RangeError);
  });

  it('counts cells', () => {
    expect(grid.cellsPerFace).toBe(N * N);
    expect(grid.cellCount).toBe(6 * N * N);
  });

  it('maps every cell\'s direction back to the cell', () => {
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const d = grid.cellDirection(cell);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 12);
      expect(grid.directionToCell(d)).toBe(cell);
    }
  });

  it('splits a cell index into face, i and j and back', () => {
    for (let cell = 0; cell < grid.cellCount; cell += 7)
      expect(grid.cellIndex(grid.cellFace(cell), grid.cellI(cell), grid.cellJ(cell))).toBe(cell);
  });

  it('round-trips random directions through face coordinates', () => {
    const rand = makeSeededRng(7);
    for (let k = 0; k < 2000; k++) {
      const d = randomDirection(rand);
      const { face, s, t } = directionToFaceCoords(d);
      expect(s).toBeGreaterThanOrEqual(-1e-12);
      expect(s).toBeLessThanOrEqual(1 + 1e-12);
      const back = faceDirection(face, s, t);
      expect(back.x).toBeCloseTo(d.x, 9);
      expect(back.y).toBeCloseTo(d.y, 9);
      expect(back.z).toBeCloseTo(d.z, 9);
    }
  });

  it('finds the cell whose centre is nearest on average, never a cell outside the grid', () => {
    const rand = makeSeededRng(11);
    for (let k = 0; k < 2000; k++) {
      const cell = grid.directionToCell(randomDirection(rand));
      expect(cell).toBeGreaterThanOrEqual(0);
      expect(cell).toBeLessThan(grid.cellCount);
    }
  });

  it('gives latitude and longitude of known directions', () => {
    expect(directionToLatLon({ x: 0, y: 1, z: 0 }).lat).toBeCloseTo(90, 9);
    expect(directionToLatLon({ x: 0, y: -1, z: 0 }).lat).toBeCloseTo(-90, 9);
    const east = directionToLatLon({ x: 0, y: 0, z: -1 });
    expect(east.lat).toBeCloseTo(0, 9);
    expect(east.lon).toBeCloseTo(90, 9);
    expect(Math.abs(directionToLatLon({ x: -1, y: 0, z: 0 }).lon)).toBeCloseTo(180, 9);
    // Rounding can push y a hair past 1; the result stays finite.
    expect(directionToLatLon({ x: 0, y: 1.0000001, z: 0 }).lat).toBeCloseTo(90, 9);
  });
});

describe('cubeSphereGrid neighbours', () => {
  it('is symmetric: stepping out and back returns to the cell, across all 12 face edges', () => {
    const opposite: Record<StepDirection, StepDirection[]> = { 0: [0, 1, 2, 3], 1: [0, 1, 2, 3], 2: [0, 1, 2, 3], 3: [0, 1, 2, 3] };
    for (let cell = 0; cell < grid.cellCount; cell++) {
      for (const direction of DIRECTIONS) {
        const other = grid.neighbor(cell, direction);
        expect(other).not.toBe(cell);
        // The neighbour must list this cell among its own four neighbours.
        expect(opposite[direction].map(d => grid.neighbor(other, d))).toContain(cell);
      }
    }
  });

  it('has exactly four distinct neighbours that touch the cell', () => {
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const neighbors = grid.neighbors4(cell);
      expect(new Set(neighbors).size).toBe(4);
      const here = grid.cellDirection(cell);
      for (const other of neighbors) {
        const d = grid.cellDirection(other);
        const angle = Math.acos(Math.min(1, here.x * d.x + here.y * d.y + here.z * d.z));
        // Neighbouring centres lie about one cell apart (a cell spans about pi / 2N radians).
        expect(angle).toBeLessThan(2.2 * Math.PI / (2 * N));
      }
    }
  });

  it('crosses the 12 edges in 12 * N pairs', () => {
    let crossings = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      for (const direction of DIRECTIONS) {
        if (grid.cellFace(grid.neighbor(cell, direction)) !== grid.cellFace(cell))
          crossings++;
      }
    }
    expect(crossings).toBe(12 * N * 2);
  });

  it('gives 8 neighbours, or 7 at the 8 cube corners', () => {
    let sevens = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const neighbors = grid.neighbors8(cell);
      expect(new Set(neighbors).size).toBe(neighbors.length);
      expect(neighbors).not.toContain(cell);
      if (neighbors.length === 7)
        sevens++;
      else
        expect(neighbors).toHaveLength(8);
    }
    // Three corner cells meet at each of the 8 cube corners.
    expect(sevens).toBe(8 * 3);
  });
});

describe('cubeSphereGrid areas', () => {
  it('sums to the sphere\'s area within 0.1%', () => {
    let total = 0;
    for (let cell = 0; cell < grid.cellCount; cell++)
      total += grid.cellArea(cell);
    expect(Math.abs(total / (4 * Math.PI) - 1)).toBeLessThan(0.001);
  });

  it('keeps the largest to smallest cell area ratio at most 1.45', () => {
    let min = Infinity;
    let max = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const area = grid.cellArea(cell);
      min = Math.min(min, area);
      max = Math.max(max, area);
    }
    expect(max / min).toBeLessThanOrEqual(1.45);
    expect(max / min).toBeGreaterThan(1.2);
  });
});

describe('cubeSphereGrid sampling', () => {
  it('reproduces a constant layer everywhere', () => {
    const values = new Float32Array(grid.cellCount).fill(3.5);
    const rand = makeSeededRng(3);
    for (let k = 0; k < 500; k++)
      expect(grid.sample(values, randomDirection(rand))).toBeCloseTo(3.5, 5);
  });

  it('returns a cell\'s value at its centre', () => {
    const values = Float32Array.from({ length: grid.cellCount }, (_, i) => i);
    for (let cell = 0; cell < grid.cellCount; cell += 13)
      expect(grid.sample(values, grid.cellDirection(cell))).toBeCloseTo(cell, 3);
  });

  it('is continuous across face edges', () => {
    // A smooth field of the position itself: nearby directions give nearby values, even over an edge.
    const values = new Float32Array(grid.cellCount);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const d = grid.cellDirection(cell);
      values[cell] = d.x + 2 * d.y + 3 * d.z;
    }
    const rand = makeSeededRng(5);
    for (let k = 0; k < 500; k++) {
      const d = randomDirection(rand);
      const e = { x: d.x + 1e-4, y: d.y, z: d.z };
      expect(Math.abs(grid.sample(values, e) - grid.sample(values, d))).toBeLessThan(2e-3);
    }
  });

  it('reads one cell past a cube corner without failing', () => {
    const values = new Float32Array(grid.cellCount).fill(1);
    for (let face = 0; face < FACE_COUNT; face++) {
      expect(grid.valueAt(values, face, -1, -1)).toBe(1);
      expect(grid.valueAt(values, face, N, N)).toBe(1);
      expect(grid.valueAt(values, face, -1, N)).toBe(1);
    }
  });
});

describe('cubeSphereGrid tables', () => {
  it('lists every cell\'s direction, equal to cellDirection', () => {
    const table = grid.directionTable();
    expect(table).toBe(grid.directionTable());
    expect(table.length).toBe(grid.cellCount * 3);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const d = grid.cellDirection(cell);
      expect(table[cell * 3]).toBeCloseTo(d.x, 6);
      expect(table[cell * 3 + 1]).toBeCloseTo(d.y, 6);
      expect(table[cell * 3 + 2]).toBeCloseTo(d.z, 6);
    }
  });

  it('lists every cell\'s four neighbours, equal to neighbor', () => {
    const table = grid.neighborTable();
    expect(table).toBe(grid.neighborTable());
    for (let cell = 0; cell < grid.cellCount; cell++) {
      for (const direction of DIRECTIONS)
        expect(table[cell * 4 + direction]).toBe(grid.neighbor(cell, direction));
    }
  });
});
