import { describe, expect, it } from 'vitest';

import type { Vec3 } from './grid';

import { crossingPoint } from './crossing';
import { CubeSphereGrid, faceDirection } from './grid';

const N = 32;
const grid = new CubeSphereGrid(N);

function angle(a: Vec3, b: Vec3): number {
  return Math.acos(Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z)));
}

/** The four corners of a cell, from its own face coordinates. */
function corners(cell: number): Vec3[] {
  const face = grid.cellFace(cell);
  const i = grid.cellI(cell);
  const j = grid.cellJ(cell);
  return [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => faceDirection(face, a! / N, b! / N));
}

/** The two corners two edge neighbours have in common. */
function sharedCorners(a: number, b: number): Vec3[] {
  const other = corners(b);
  return corners(a).filter(corner => other.some(candidate => angle(corner, candidate) < 1e-6));
}

describe('crossing point of a river between two cells', () => {
  const pairs: [number, number][] = [];
  for (let cell = 0; cell < grid.cellCount; cell++) {
    for (const next of grid.neighbors4(cell))
      pairs.push([cell, next]);
  }

  it('is the same whichever cell asks', () => {
    for (const [a, b] of pairs) {
      const forward = crossingPoint(grid, 7, a, b);
      const backward = crossingPoint(grid, 7, b, a);
      expect(forward).toEqual(backward);
      expect(Math.hypot(forward.x, forward.y, forward.z)).toBeCloseTo(1, 12);
    }
  });

  it('lies on the shared edge, between a quarter and three quarters of the way along it', () => {
    for (const [a, b] of pairs) {
      const [from, to] = sharedCorners(a, b);
      expect(from, `cells ${a} and ${b}`).toBeDefined();
      expect(to, `cells ${a} and ${b}`).toBeDefined();
      const point = crossingPoint(grid, 12345, a, b);
      const whole = angle(from!, to!);
      expect(angle(from!, point) + angle(point, to!)).toBeCloseTo(whole, 9);
      const share = angle(from!, point) / whole;
      // The edge is a great-circle arc, so the sum above puts the point on it; the share is measured along it.
      const fromLower = Math.min(share, 1 - share);
      expect(fromLower, `cells ${a} and ${b}`).toBeGreaterThanOrEqual(0.25 - 1e-9);
    }
  });

  it('is checked across all twelve cube edges', () => {
    const edges = new Set<string>();
    for (const [a, b] of pairs) {
      const faceA = grid.cellFace(a);
      const faceB = grid.cellFace(b);
      if (faceA !== faceB)
        edges.add([faceA, faceB].sort().join('-'));
    }
    expect(edges.size).toBe(12);
  });

  it('depends on the seed and the pair, and is spread over the middle half of the edge', () => {
    const [a, b] = pairs[100]!;
    expect(crossingPoint(grid, 1, a, b)).toEqual(crossingPoint(grid, 1, a, b));
    const shares = new Set<string>();
    for (let seed = 0; seed < 20; seed++)
      shares.add(JSON.stringify(crossingPoint(grid, seed, a, b)));
    expect(shares.size).toBeGreaterThan(15);
    const spread = pairs.slice(0, 400).map(([from, to]) => {
      const [c1, c2] = sharedCorners(from, to);
      return angle(c1!, crossingPoint(grid, 3, from, to)) / angle(c1!, c2!);
    });
    expect(Math.min(...spread)).toBeLessThan(0.35);
    expect(Math.max(...spread)).toBeGreaterThan(0.65);
  });

  it('refuses cells that do not share an edge', () => {
    expect(() => crossingPoint(grid, 1, 0, 5)).toThrow(/share an edge/);
  });
});
