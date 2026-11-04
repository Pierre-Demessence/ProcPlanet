import type { SeededRng } from '@pierre/ecs/modules/rng';

import { perlin3D } from '@pierre/ecs/modules/noise';

import type { CubeSphereGrid } from '../grid';
import type { PlanetData } from '../planet-data';
import type { Stage, StageContext } from './stage';
import type { PlateMotion } from './tectonics';

import { CRUST_CONTINENTAL, CRUST_OCEANIC, UNASSIGNED_PLATE } from '../planet-data';
import { areaQuantile } from '../quantile';
import { addHotspots, addOldBelts, buildTectonics } from './tectonics';

// Static plates: plates grown from random seeds, rigid motions, continental
// crust placed independently of them, then the tectonics along the boundaries.

/** Snapshots shown while the plates grow. */
const GROWTH_SNAPSHOTS = 10;
/** Best-of-n placement of plate seeds: a few tries each, keeping the one farthest from the others. */
const SEED_CANDIDATES = 3;
/** Continental crust covers this much more of the surface than the land above sea level: the submerged shelves. */
const SHELF_SHARE = 0.06;

/** The share of the surface (0 to 1) that continental crust covers for an ocean coverage in percent. */
export function continentalShare(oceanCoverage: number): number {
  const land = (100 - oceanCoverage) / 100;
  return land <= 0 ? 0 : Math.min(1, land + SHELF_SHARE);
}

function randomUnit(rng: () => number): { x: number; y: number; z: number } {
  const z = rng() * 2 - 1;
  const angle = rng() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return { x: r * Math.cos(angle), y: z, z: -r * Math.sin(angle) };
}

/** A pole, a speed (mostly slow, a few fast) and a density for each plate. */
export function makePlateMotions(count: number, rng: () => number): PlateMotion[] {
  const motions: PlateMotion[] = [];
  for (let k = 0; k < count; k++) {
    const pole = randomUnit(rng);
    const speed = 1 + 9 * rng() ** 2;
    motions.push({ density: rng(), pole, speed });
  }
  return motions;
}

/** A binary min-heap of (key, cell, owner) entries on typed arrays. */
class GrowthHeap {
  private cells: Int32Array;
  private keys: Float64Array;
  private owners: Uint8Array;
  size = 0;

  constructor(capacity: number) {
    this.keys = new Float64Array(capacity);
    this.cells = new Int32Array(capacity);
    this.owners = new Uint8Array(capacity);
  }

  push(key: number, cell: number, owner: number): void {
    if (this.size === this.keys.length)
      this.grow();
    let at = this.size++;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (this.keys[parent]! <= key)
        break;
      this.keys[at] = this.keys[parent]!;
      this.cells[at] = this.cells[parent]!;
      this.owners[at] = this.owners[parent]!;
      at = parent;
    }
    this.keys[at] = key;
    this.cells[at] = cell;
    this.owners[at] = owner;
  }

  /** Removes the smallest entry and returns it through `out`. */
  pop(out: { cell: number; key: number; owner: number }): void {
    out.key = this.keys[0]!;
    out.cell = this.cells[0]!;
    out.owner = this.owners[0]!;
    const last = --this.size;
    const key = this.keys[last]!;
    const cell = this.cells[last]!;
    const owner = this.owners[last]!;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= last)
        break;
      if (child + 1 < last && this.keys[child + 1]! < this.keys[child]!)
        child++;
      if (this.keys[child]! >= key)
        break;
      this.keys[at] = this.keys[child]!;
      this.cells[at] = this.cells[child]!;
      this.owners[at] = this.owners[child]!;
      at = child;
    }
    this.keys[at] = key;
    this.cells[at] = cell;
    this.owners[at] = owner;
  }

  private grow(): void {
    const capacity = this.keys.length * 2;
    const keys = new Float64Array(capacity);
    const cells = new Int32Array(capacity);
    const owners = new Uint8Array(capacity);
    keys.set(this.keys);
    cells.set(this.cells);
    owners.set(this.owners);
    this.keys = keys;
    this.cells = cells;
    this.owners = owners;
  }
}

/**
 * Grows the plates from random seed cells by a flood fill whose steps cost more
 * or less from place to place (smooth noise), so borders wander instead of
 * running straight, and faster-growing plates end up larger. Writes `plate`.
 */
export function growPlates(data: PlanetData, count: number, rng: SeededRng, noiseSeed: number, onProgress: (done: number) => void = () => {}): void {
  const { grid, layers } = data;
  const directions = grid.directionTable();
  const neighbors = grid.neighborTable();
  layers.plate.fill(UNASSIGNED_PLATE);

  // Seeds: of a few random candidates, the one farthest from the seeds so far.
  const seeds: number[] = [];
  const taken = new Set<number>();
  for (let plate = 0; plate < count; plate++) {
    let bestCell = -1;
    let bestSeparation = -1;
    for (let attempt = 0; attempt < SEED_CANDIDATES; attempt++) {
      const direction = randomUnit(rng);
      const cell = grid.directionToCell(direction);
      if (taken.has(cell))
        continue;
      let nearest = 2;
      for (const other of seeds) {
        const chord = Math.hypot(
          directions[cell * 3]! - directions[other * 3]!,
          directions[cell * 3 + 1]! - directions[other * 3 + 1]!,
          directions[cell * 3 + 2]! - directions[other * 3 + 2]!,
        );
        nearest = Math.min(nearest, chord);
      }
      if (nearest > bestSeparation) {
        bestSeparation = nearest;
        bestCell = cell;
      }
    }
    if (bestCell < 0) {
      // Every candidate was taken: the first free cell.
      bestCell = 0;
      while (taken.has(bestCell))
        bestCell++;
    }
    taken.add(bestCell);
    seeds.push(bestCell);
  }

  const weights = Array.from({ length: count }, () => 0.45 + 1.1 * rng());

  // Cost of entering each cell: about 1, varying smoothly.
  const cost = new Float32Array(grid.cellCount);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const x = directions[cell * 3]!;
    const y = directions[cell * 3 + 1]!;
    const z = directions[cell * 3 + 2]!;
    const value = 1 + 0.5 * perlin3D(x * 3, y * 3, z * 3, noiseSeed) + 0.25 * perlin3D(x * 8, y * 8, z * 8, noiseSeed + 1);
    cost[cell] = Math.max(0.25, value);
  }

  const best = new Float64Array(grid.cellCount).fill(Infinity);
  const heap = new GrowthHeap(grid.cellCount);
  seeds.forEach((cell, plate) => {
    best[cell] = 0;
    heap.push(0, cell, plate);
  });
  const entry = { cell: 0, key: 0, owner: 0 };
  let assigned = 0;
  let nextReport = 1;
  while (heap.size > 0) {
    heap.pop(entry);
    if (layers.plate[entry.cell] !== UNASSIGNED_PLATE)
      continue;
    layers.plate[entry.cell] = entry.owner;
    assigned++;
    if (assigned >= grid.cellCount * nextReport / GROWTH_SNAPSHOTS) {
      onProgress(assigned / grid.cellCount);
      nextReport++;
    }
    for (let k = 0; k < 4; k++) {
      const next = neighbors[entry.cell * 4 + k]!;
      if (layers.plate[next] !== UNASSIGNED_PLATE)
        continue;
      const reach = entry.key + cost[next]! / weights[entry.owner]!;
      if (reach < best[next]!) {
        best[next] = reach;
        heap.push(reach, next, entry.owner);
      }
    }
  }
}

/**
 * Places continental crust as warped fractal noise, independent of the plates,
 * covering the share the ocean-coverage setting needs. More fragmentation
 * means higher frequency, so more and smaller continents. Writes `crust`.
 */
export function placeContinents(grid: CubeSphereGrid, crust: Uint8Array, oceanCoverage: number, fragmentation: number, noiseSeed: number): void {
  const directions = grid.directionTable();
  const frequency = 0.8 + 1.7 * fragmentation;
  const gain = 0.4 + 0.2 * fragmentation;
  const values = new Float32Array(grid.cellCount);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const x = directions[cell * 3]! * frequency;
    const y = directions[cell * 3 + 1]! * frequency;
    const z = directions[cell * 3 + 2]! * frequency;
    // Domain warp: push the sample point around with low-frequency noise.
    const wx = x + 0.5 * perlin3D(x * 1.7 + 11, y * 1.7, z * 1.7, noiseSeed + 1);
    const wy = y + 0.5 * perlin3D(x * 1.7, y * 1.7 + 23, z * 1.7, noiseSeed + 2);
    const wz = z + 0.5 * perlin3D(x * 1.7, y * 1.7, z * 1.7 + 37, noiseSeed + 3);
    let sum = 0;
    let amplitude = 1;
    let octaveFrequency = 1;
    for (let octave = 0; octave < 5; octave++) {
      sum += amplitude * perlin3D(wx * octaveFrequency, wy * octaveFrequency, wz * octaveFrequency, noiseSeed + 4 + octave);
      amplitude *= gain;
      octaveFrequency *= 2.1;
    }
    values[cell] = sum;
  }
  const share = continentalShare(oceanCoverage);
  const threshold = areaQuantile(grid, values, 1 - share);
  for (let cell = 0; cell < grid.cellCount; cell++)
    crust[cell] = values[cell]! >= threshold ? CRUST_CONTINENTAL : CRUST_OCEANIC;
}

/** The layers that show the plates working, in plates mode. */
const WATCHED = ['plate', 'crust', 'boundary', 'velocityEast', 'velocityNorth'] as const;

export const platesStage: Stage = {
  label: 'Plates',
  name: 'plates',
  run(data: PlanetData, context: StageContext) {
    const { grid, layers } = data;
    const { rng, settings } = context;
    const noiseSeed = Math.floor(rng() * 0x100000000);
    const motions = makePlateMotions(settings.plateCount, rng);

    // Start from a blank slate on screen, so nothing of an earlier planet shows through.
    layers.plate.fill(UNASSIGNED_PLATE);
    context.snapshot(WATCHED);

    growPlates(data, settings.plateCount, rng, noiseSeed, (done) => {
      context.snapshot(['plate']);
      context.progress(0.5 * done);
    });

    placeContinents(grid, layers.crust, settings.oceanCoverage, settings.continentFragmentation, noiseSeed + 100);
    context.progress(0.6);

    buildTectonics(data, motions, settings.radius, noiseSeed + 200);
    context.progress(0.85);

    addHotspots(data, motions, settings.radius, rng, 2 + Math.round(settings.plateCount / 6));
    addOldBelts(data, settings.radius, rng, 1 + Math.floor(rng() * 3));
    context.snapshot(WATCHED);
    context.progress(1);
  },
};
