import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from '@/planet/grid';
import { UNASSIGNED_PLATE } from '@/planet/planet-data';

import { buildPlateArrows } from './plate-arrows';

const grid = new CubeSphereGrid(16);
const directions = grid.directionTable();
const OPTIONS = { lift: 0.002, widthScale: 1 };
/** Two triangles of shaft and one of head, three floats a vertex. */
const FLOATS_PER_ARROW = 3 * 9;

/** Two plates split by x = 0; the eastern one moves with the given east and north speeds. */
function twoPlates(east: number, north: number): { plate: Uint8Array; velocityEast: Float32Array; velocityNorth: Float32Array } {
  const plate = new Uint8Array(grid.cellCount);
  const velocityEast = new Float32Array(grid.cellCount);
  const velocityNorth = new Float32Array(grid.cellCount);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const onFirst = directions[cell * 3]! > 0;
    plate[cell] = onFirst ? 0 : 1;
    velocityEast[cell] = onFirst ? east : 0;
    velocityNorth[cell] = onFirst ? north : 0;
  }
  return { plate, velocityEast, velocityNorth };
}

function arrowsFor(east: number, north: number): Float32Array {
  const { plate, velocityEast, velocityNorth } = twoPlates(east, north);
  return buildPlateArrows(grid, plate, velocityEast, velocityNorth, OPTIONS);
}

describe('buildPlateArrows', () => {
  it('draws one arrow for each moving plate, on the sphere just above the surface', () => {
    const { plate, velocityEast, velocityNorth } = twoPlates(3, 1);
    // The western plate is at rest: no arrow.
    const positions = buildPlateArrows(grid, plate, velocityEast, velocityNorth, OPTIONS);
    expect(positions.length).toBe(FLOATS_PER_ARROW);
    for (let k = 0; k < positions.length; k += 3)
      expect(Math.hypot(positions[k]!, positions[k + 1]!, positions[k + 2]!)).toBeCloseTo(1.002, 5);
  });

  it('points the arrow the way the plate moves', () => {
    // At the centre of the +X hemisphere east is -Z and north is +Y.
    const eastward = arrowsFor(3, 0);
    const northward = arrowsFor(0, 3);
    // Vertex 7 is the tip, vertex 0 the tail.
    const tip = (positions: Float32Array): number[] => [positions[21]!, positions[22]!, positions[23]!];
    const tail = (positions: Float32Array): number[] => [positions[0]!, positions[1]!, positions[2]!];
    const along = (positions: Float32Array): number[] => tip(positions).map((value, k) => value - tail(positions)[k]!);
    expect(along(eastward)[2]).toBeLessThan(-0.03);
    expect(Math.abs(along(eastward)[1]!)).toBeLessThan(0.02);
    expect(along(northward)[1]).toBeGreaterThan(0.03);
    expect(Math.abs(along(northward)[2]!)).toBeLessThan(0.02);
  });

  it('makes a faster plate\'s arrow longer', () => {
    const length = (speed: number): number => {
      const positions = arrowsFor(speed, 0);
      return Math.hypot(positions[21]! - positions[0]!, positions[22]! - positions[1]!, positions[23]! - positions[2]!);
    };
    expect(length(8)).toBeGreaterThan(length(1) * 1.2);
  });

  it('skips plates that are not claimed yet or do not move', () => {
    const { plate, velocityEast, velocityNorth } = twoPlates(0, 0);
    expect(buildPlateArrows(grid, plate, velocityEast, velocityNorth, OPTIONS)).toHaveLength(0);
    plate.fill(UNASSIGNED_PLATE);
    velocityEast.fill(5);
    expect(buildPlateArrows(grid, plate, velocityEast, velocityNorth, OPTIONS)).toHaveLength(0);
  });
});
