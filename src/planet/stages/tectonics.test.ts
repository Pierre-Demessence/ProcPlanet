import type { SeededRng } from '@pierre/ecs/modules/rng';

import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import type { PlanetData } from '../planet-data';
import type { StageContext } from './stage';
import type { PlateMotion } from './tectonics';

import { CubeSphereGrid } from '../grid';
import {
  BOUNDARY_COLLISION,
  BOUNDARY_ISLAND_ARC,
  BOUNDARY_RIDGE,
  BOUNDARY_RIFT,
  BOUNDARY_SUBDUCTION,
  BOUNDARY_TRANSFORM,
  createPlanetData,
  CRUST_CONTINENTAL,
  CRUST_OCEANIC,
} from '../planet-data';
import { normalizeSettings } from '../settings';
import { reliefStage } from './relief';
import { addHotspots, addOldBelts, buildTectonics, classifyBoundaries, plateVelocity } from './tectonics';

// Synthetic two-plate worlds: the sphere split by the plane x = 0. The plates
// turn in opposite senses about the z axis, so along the boundary the
// northern half (y > 0) converges and the southern half (y < 0) diverges.

const N = 64;
const RADIUS = 6_371_000;
const grid = new CubeSphereGrid(N);
const directions = grid.directionTable();

const MOTIONS: PlateMotion[] = [
  { density: 0.2, pole: { x: 0, y: 0, z: 1 }, speed: 5 },
  { density: 0.8, pole: { x: 0, y: 0, z: -1 }, speed: 5 },
];

function world(crustEast: number, crustWest: number, oceanCoverage = 50): PlanetData {
  const data = createPlanetData(grid);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const east = directions[cell * 3]! > 0;
    data.layers.plate[cell] = east ? 0 : 1;
    data.layers.crust[cell] = east ? crustEast : crustWest;
  }
  buildTectonics(data, MOTIONS, RADIUS, 12345);
  const context: StageContext = {
    progress: () => {},
    rng: makeSeededRng(5),
    settings: normalizeSettings({ oceanCoverage, resolution: N }),
    snapshot: () => {},
  };
  reliefStage.run(data, context);
  return data;
}

const latitude = (cell: number): number => directions[cell * 3 + 1]!;
const north = (cell: number): boolean => latitude(cell) > 0.3;
const south = (cell: number): boolean => latitude(cell) < -0.3;
const east = (cell: number): boolean => directions[cell * 3]! > 0;

function cellsWhere(predicate: (cell: number) => boolean): number[] {
  const cells: number[] = [];
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (predicate(cell))
      cells.push(cell);
  }
  return cells;
}

function mean(data: PlanetData, cells: number[]): number {
  return cells.reduce((sum, cell) => sum + data.layers.elevation[cell]!, 0) / cells.length;
}

describe('boundary types and relief on synthetic two-plate worlds (AC7)', () => {
  it('raises a wide mountain belt where continents collide, and a rift where they split', () => {
    const data = world(CRUST_CONTINENTAL, CRUST_CONTINENTAL);
    const { boundary, boundaryDistance } = data.layers;
    const boundaryNorth = cellsWhere(cell => boundary[cell] !== 0 && north(cell));
    const boundarySouth = cellsWhere(cell => boundary[cell] !== 0 && south(cell));
    expect(boundaryNorth.length).toBeGreaterThan(20);
    expect(boundaryNorth.every(cell => boundary[cell] === BOUNDARY_COLLISION)).toBe(true);
    expect(boundarySouth.every(cell => boundary[cell] === BOUNDARY_RIFT)).toBe(true);

    const belt = cellsWhere(cell => north(cell) && boundaryDistance[cell]! < 400_000);
    const plains = cellsWhere(cell => boundaryDistance[cell]! > 3_000_000);
    expect(mean(data, belt) - mean(data, plains)).toBeGreaterThan(1500);
    // Wide: still raised 600 km from the boundary.
    const flank = cellsWhere(cell => north(cell) && boundaryDistance[cell]! > 550_000 && boundaryDistance[cell]! < 650_000);
    expect(mean(data, flank) - mean(data, plains)).toBeGreaterThan(500);
    // The rift is a hollow in the middle.
    const hollow = cellsWhere(cell => south(cell) && boundaryDistance[cell]! < 30_000);
    const shoulders = cellsWhere(cell => south(cell) && boundaryDistance[cell]! > 90_000 && boundaryDistance[cell]! < 130_000);
    expect(mean(data, hollow)).toBeLessThan(mean(data, shoulders) - 500);
  });

  it('raises a coastal range with volcanoes where ocean dives under a continent', () => {
    const data = world(CRUST_CONTINENTAL, CRUST_OCEANIC);
    const { boundary, boundaryDistance, volcanism } = data.layers;
    const margin = cellsWhere(cell => boundary[cell] !== 0 && north(cell));
    expect(margin.length).toBeGreaterThan(20);
    expect(margin.every(cell => boundary[cell] === BOUNDARY_SUBDUCTION)).toBe(true);

    const far = cellsWhere(cell => east(cell) && boundaryDistance[cell]! > 3_000_000);
    const range = cellsWhere(cell => east(cell) && north(cell) && boundaryDistance[cell]! > 100_000 && boundaryDistance[cell]! < 250_000);
    expect(mean(data, range) - mean(data, far)).toBeGreaterThan(1500);
    expect(Math.max(...range.map(cell => volcanism[cell]!))).toBeGreaterThan(0.3);

    // Offshore, a trench.
    const trench = cellsWhere(cell => !east(cell) && north(cell) && boundaryDistance[cell]! < 60_000);
    const floor = cellsWhere(cell => !east(cell) && north(cell) && boundaryDistance[cell]! > 500_000 && boundaryDistance[cell]! < 900_000);
    expect(mean(data, trench)).toBeLessThan(mean(data, floor) - 1000);
  });

  it('raises an island arc where ocean dives under ocean', () => {
    const data = world(CRUST_OCEANIC, CRUST_OCEANIC);
    const { boundary, boundaryDistance } = data.layers;
    expect(cellsWhere(cell => boundary[cell] !== 0 && north(cell)).every(cell => boundary[cell] === BOUNDARY_ISLAND_ARC)).toBe(true);
    const arc = cellsWhere(cell => north(cell) && boundaryDistance[cell]! > 90_000 && boundaryDistance[cell]! < 170_000);
    const floor = cellsWhere(cell => north(cell) && boundaryDistance[cell]! > 1_500_000 && boundaryDistance[cell]! < 2_500_000);
    // Only one side overrides, so the arc stands on one side and a trench lies on the other.
    expect(Math.max(...arc.map(cell => data.layers.elevation[cell]!)) - mean(data, floor)).toBeGreaterThan(2500);
    const trench = cellsWhere(cell => north(cell) && boundaryDistance[cell]! < 60_000);
    expect(Math.min(...trench.map(cell => data.layers.elevation[cell]!))).toBeLessThan(mean(data, floor) - 1000);
  });

  it('raises a ridge on the ocean floor where oceanic plates separate, and ages the floor away from it', () => {
    const data = world(CRUST_OCEANIC, CRUST_OCEANIC);
    const { boundary, boundaryDistance, crustAge } = data.layers;
    const ridge = cellsWhere(cell => boundary[cell] !== 0 && south(cell));
    expect(ridge.length).toBeGreaterThan(20);
    expect(ridge.every(cell => boundary[cell] === BOUNDARY_RIDGE)).toBe(true);

    const crest = cellsWhere(cell => south(cell) && boundaryDistance[cell]! < 50_000);
    const flank = cellsWhere(cell => south(cell) && boundaryDistance[cell]! > 1_800_000 && boundaryDistance[cell]! < 2_600_000);
    expect(mean(data, crest) - mean(data, flank)).toBeGreaterThan(1000);
    const ages = (cells: number[]): number => cells.reduce((sum, cell) => sum + crustAge[cell]!, 0) / cells.length;
    expect(ages(flank)).toBeGreaterThan(ages(crest) + 20);
  });
});

describe('boundaries that do not follow the grid', () => {
  it('reads plates sliding past each other along a boundary diagonal to the grid as sliding, cell after cell', () => {
    // The plane y + z = 0 crosses the faces +X and -X diagonally to their grid.
    const n = { x: 0, y: Math.SQRT1_2, z: Math.SQRT1_2 };
    const data = createPlanetData(grid);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      data.layers.plate[cell] = directions[cell * 3 + 1]! * n.y + directions[cell * 3 + 2]! * n.z > 0 ? 0 : 1;
      data.layers.crust[cell] = CRUST_OCEANIC;
    }
    // Opposite turns about the boundary's own axis: the plates slide along it.
    classifyBoundaries(data, [{ density: 0.2, pole: n, speed: 5 }, { density: 0.8, pole: { x: 0, y: -n.y, z: -n.z }, speed: 5 }]);
    const diagonal = cellsWhere(cell => data.layers.boundary[cell] !== 0 && Math.abs(directions[cell * 3]!) > 0.8);
    expect(diagonal.length).toBeGreaterThan(20);
    expect(diagonal.every(cell => data.layers.boundary[cell] === BOUNDARY_TRANSFORM)).toBe(true);
  });

  it('lets a mountain belt reach ground that lies nearer to another kind of boundary', () => {
    const data = world(CRUST_CONTINENTAL, CRUST_CONTINENTAL);
    const { boundary, uplift } = data.layers;
    const collision = cellsWhere(cell => boundary[cell] === BOUNDARY_COLLISION);
    const sliding = cellsWhere(cell => boundary[cell] === BOUNDARY_TRANSFORM);
    expect(sliding.length).toBeGreaterThan(0);
    const nearest = (cell: number, sources: number[]): number => Math.min(...sources.map(source => Math.hypot(
      directions[cell * 3]! - directions[source * 3]!,
      directions[cell * 3 + 1]! - directions[source * 3 + 1]!,
      directions[cell * 3 + 2]! - directions[source * 3 + 2]!,
    ))) * RADIUS;
    // Ground nearest a sliding boundary, but within reach of the collision just north of it.
    const between = cellsWhere(cell => east(cell) && boundary[cell] === 0 && Math.abs(latitude(cell)) < 0.3).filter((cell) => {
      const toCollision = nearest(cell, collision);
      return toCollision < 400_000 && nearest(cell, sliding) < toCollision;
    });
    expect(between.length).toBeGreaterThan(0);
    // Taken from the nearest boundary alone, this ground would get only the sliding boundary's slight dip.
    expect(between.reduce((sum, cell) => sum + uplift[cell]!, 0) / between.length).toBeGreaterThan(100);
  });
});

describe('tectonic layers', () => {
  it('keeps the plates\' velocity consistent with the pole, east and north spelling the same vector', () => {
    const data = world(CRUST_CONTINENTAL, CRUST_OCEANIC);
    for (let cell = 0; cell < grid.cellCount; cell += 37) {
      const speed = Math.hypot(data.layers.velocityEast[cell]!, data.layers.velocityNorth[cell]!);
      const p = { x: directions[cell * 3]!, y: directions[cell * 3 + 1]!, z: directions[cell * 3 + 2]! };
      const expected = MOTIONS[data.layers.plate[cell]!]!.speed * Math.hypot(p.x, p.y);
      expect(speed).toBeCloseTo(expected, 3);
    }
  });

  it('trails a hotspot\'s older volcanoes downstream, the way the plate carried them', () => {
    // One plate turning about the north pole: at (1, 0, 0) it moves towards -z, east.
    const data = createPlanetData(grid);
    const motion: PlateMotion = { density: 0.5, pole: { x: 0, y: 1, z: 0 }, speed: 5 };
    const plume = { x: 1, y: 0, z: 0 };
    const velocity = plateVelocity(motion, plume);
    // The first two draws place the plume: the height 0.5 * 2 - 1 = 0, the angle 0, so (1, 0, 0).
    const draws = [0.5, 0];
    const rng: SeededRng = Object.assign(() => draws.shift() ?? 0.5, { state: 0 });
    addHotspots(data, [motion], RADIUS, rng, 1);
    let downstream = 0;
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const dx = directions[cell * 3]! - plume.x;
      const dy = directions[cell * 3 + 1]! - plume.y;
      const dz = directions[cell * 3 + 2]! - plume.z;
      // Past the active volcano's own reach, every raised cell belongs to an older one.
      if (data.layers.uplift[cell]! <= 0 || Math.hypot(dx, dy, dz) * RADIUS < 300_000)
        continue;
      expect(dx * velocity.x + dy * velocity.y + dz * velocity.z, `cell ${cell}`).toBeGreaterThan(0);
      downstream++;
    }
    expect(downstream).toBeGreaterThan(5);
  });

  it('adds hotspot chains and old belts without touching anything but uplift and volcanism', () => {
    const data = world(CRUST_CONTINENTAL, CRUST_OCEANIC);
    const before = data.layers.uplift.slice();
    const boundaryBefore = data.layers.boundary.slice();
    addHotspots(data, MOTIONS, RADIUS, makeSeededRng(2), 4);
    addOldBelts(data, RADIUS, makeSeededRng(3), 3);
    expect(data.layers.boundary).toEqual(boundaryBefore);
    expect(data.layers.uplift).not.toEqual(before);
    expect(data.layers.uplift.every(Number.isFinite)).toBe(true);
    // Hotspots only add height; old belts only on continents.
    expect(Math.max(...data.layers.uplift)).toBeGreaterThanOrEqual(Math.max(...before));
  });
});
