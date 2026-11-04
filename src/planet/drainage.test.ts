import { describe, expect, it } from 'vitest';

import { accumulateDownstream, FLAT_SLOPE_M, priorityFlood, settleDrainage } from './drainage';
import { CubeSphereGrid } from './grid';

const grid = new CubeSphereGrid(24);
const RADIUS = 6_371_000;

/** Elevation of every cell from a function of its y coordinate and the unit direction. */
function world(height: (x: number, y: number, z: number, cell: number) => number): Float32Array {
  const directions = grid.directionTable();
  return Float32Array.from({ length: grid.cellCount }, (_, cell) => height(directions[cell * 3]!, directions[cell * 3 + 1]!, directions[cell * 3 + 2]!, cell));
}

/** Land everywhere except a sea cap around the south pole. */
const southSea = (land: (x: number, y: number, z: number, cell: number) => number) => world((x, y, z, cell) => y < -0.8 ? -200 : land(x, y, z, cell));

function expectDrainsEverywhere(elevation: Float32Array, drainage: ReturnType<typeof settleDrainage>): void {
  const { lake } = drainage;
  const { parent } = drainage.flood;
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (elevation[cell]! < 0 || lake[cell] !== 0)
      continue;
    const next = parent[cell]!;
    expect(next, `cell ${cell}`).toBeGreaterThanOrEqual(0);
    expect(grid.neighbors4(cell)).toContain(next);
    expect(elevation[next]!, `cell ${cell}`).toBeLessThan(elevation[cell]!);
  }
}

describe('priority flood', () => {
  it('reaches every land cell from the sea, each after its parent, which is an edge neighbour', () => {
    const elevation = southSea((x, y, z) => 300 + 200 * Math.sin(5 * x) * Math.cos(4 * z) + 100 * y);
    const flood = priorityFlood(grid, elevation);
    const rank = new Int32Array(grid.cellCount).fill(-1);
    for (let k = 0; k < flood.count; k++)
      rank[flood.order[k]!] = k;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (elevation[cell]! < 0)
        continue;
      const parent = flood.parent[cell]!;
      expect(rank[cell]).toBeGreaterThanOrEqual(0);
      expect(grid.neighbors4(cell)).toContain(parent);
      expect(rank[parent]).toBeLessThan(rank[cell]!);
    }
  });

  it('gives the same flood twice', () => {
    const elevation = southSea((x, _y, z) => 300 + 200 * Math.sin(5 * x) * Math.cos(4 * z));
    const a = priorityFlood(grid, elevation);
    const b = priorityFlood(grid, elevation);
    expect(a.order).toEqual(b.order);
    expect(a.parent).toEqual(b.parent);
  });

  it('does nothing on a planet without land', () => {
    expect(priorityFlood(grid, new Float32Array(grid.cellCount).fill(-10)).count).toBe(0);
  });
});

describe('settling drainage (AC9)', () => {
  it('gives flat ground a slope down to the sea', () => {
    const elevation = southSea(() => 100);
    const drainage = settleDrainage(grid, elevation, 50, RADIUS);
    expect(drainage.lakes).toHaveLength(0);
    expectDrainsEverywhere(elevation, drainage);
    // Raised by a gentle slope only.
    expect(Math.max(...elevation)).toBeLessThan(100 + 1000 * FLAT_SLOPE_M);
  });

  it('fills a shallow pit and turns a deep one into a lake with one level and one outlet', () => {
    const deepCell = grid.directionToCell({ x: 1, y: 0.2, z: 0 });
    const shallowCell = grid.directionToCell({ x: -1, y: 0.2, z: 0 });
    const ground = southSea((_x, y) => 400 + 300 * y);
    const deepRing = [deepCell, ...grid.neighbors4(deepCell)];
    for (const cell of deepRing)
      ground[cell] = ground[cell]! - 300;
    ground[shallowCell] = ground[shallowCell]! - 20;
    const before = ground.slice();
    const drainage = settleDrainage(grid, ground, 50, RADIUS);

    expect(drainage.lakes).toHaveLength(1);
    const lake = drainage.lakes[0]!;
    expect(lake.id).toBe(1);
    for (const cell of deepRing) {
      expect(drainage.lake[cell]).toBe(1);
      // The ground under the lake stays, at or below the level.
      expect(ground[cell]).toBe(before[cell]);
      expect(ground[cell]!).toBeLessThanOrEqual(lake.level);
    }
    expect(drainage.lake[shallowCell]).toBe(0);
    expect(ground[shallowCell]).toBeGreaterThan(before[shallowCell]!);
    // The outlet is a land cell next to the lake, at the lake's level, not under it.
    expect(drainage.lake[lake.outlet]).toBe(0);
    expect(ground[lake.outlet]!).toBeGreaterThanOrEqual(lake.level);
    expect(deepRing.some(cell => grid.neighbors4(cell).includes(lake.outlet))).toBe(true);
    expect(lake.area).toBeGreaterThan(0);
    expectDrainsEverywhere(ground, drainage);
  });

  it('makes the lowest cell of a planet without ocean a lake without outlet', () => {
    const elevation = world((_x, y) => 500 + 800 * (1 - y));
    const drainage = settleDrainage(grid, elevation, 50, RADIUS);
    expect(drainage.lakes).toHaveLength(1);
    expect(drainage.lakes[0]!.outlet).toBe(-1);
    expect(drainage.lake[drainage.flood.order[0]!]).toBe(1);
    expectDrainsEverywhere(elevation, drainage);
  });

  it('leaves the ocean cells and the order of heights alone', () => {
    const elevation = southSea((x, y, z) => 300 + 200 * Math.sin(5 * x) * Math.cos(4 * z) + 100 * y);
    const before = elevation.slice();
    settleDrainage(grid, elevation, 50, RADIUS);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (before[cell]! < 0)
        expect(elevation[cell]).toBe(before[cell]);
      else
        expect(elevation[cell]!).toBeGreaterThanOrEqual(before[cell]!);
    }
  });
});

describe('accumulating downstream', () => {
  const rimmed = (): { drainage: ReturnType<typeof settleDrainage>; elevation: Float32Array } => {
    const centre = grid.directionToCell({ x: 1, y: 0.2, z: 0 });
    const elevation = southSea((_x, y) => 400 + 300 * y);
    for (const cell of [centre, ...grid.neighbors4(centre)])
      elevation[cell] = elevation[cell]! - 300;
    return { drainage: settleDrainage(grid, elevation, 50, RADIUS), elevation };
  };

  it('collects all the land at the river mouths, and the lakes pass their inflow on', () => {
    const { drainage, elevation } = rimmed();
    const ones = Float64Array.from({ length: grid.cellCount }, (_, cell) => elevation[cell]! < 0 ? 0 : 1);
    const { cells, lakes } = accumulateDownstream(drainage.flood, ones, drainage);
    let landCells = 0;
    let mouths = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (elevation[cell]! < 0)
        continue;
      landCells++;
      if (drainage.lake[cell] === 0 && elevation[drainage.flood.parent[cell]!]! < 0)
        mouths += cells[cell]!;
    }
    expect(mouths).toBe(landCells);
    // The outlet carries at least the lake's total.
    const lake = drainage.lakes[0]!;
    expect(lakes[1]).toBeGreaterThan(5);
    expect(cells[lake.outlet]!).toBeGreaterThanOrEqual(lakes[1]! + 1);
  });

  it('crosses lakes like any ground when they are not given', () => {
    const { drainage, elevation } = rimmed();
    const ones = Float64Array.from({ length: grid.cellCount }, (_, cell) => elevation[cell]! < 0 ? 0 : 1);
    const { cells } = accumulateDownstream(drainage.flood, ones);
    let total = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (elevation[cell]! >= 0 && elevation[drainage.flood.parent[cell]!]! < 0)
        total += cells[cell]!;
    }
    expect(total).toBe(ones.reduce((sum, value) => sum + value, 0));
  });
});
