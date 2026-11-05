import type { SeededRng } from '@pierre/ecs/modules/rng';

import { perlin3D } from '@pierre/ecs/modules/noise';

import type { Vec3 } from '../grid';
import type { PlanetData } from '../planet-data';

import { DiscWalker, propagateDistance } from '../distance';
import {
  BOUNDARY_COLLISION,
  BOUNDARY_ISLAND_ARC,
  BOUNDARY_NONE,
  BOUNDARY_RIDGE,
  BOUNDARY_RIFT,
  BOUNDARY_SUBDUCTION,
  BOUNDARY_TRANSFORM,
  CRUST_CONTINENTAL,
} from '../planet-data';

// The tectonics of static plates: what each boundary does, and the uplift,
// volcanism and ocean-floor age that follow from it. See docs/generation.md.

/** The rigid rotation of one plate. */
export interface PlateMotion {
  /** Denser plates dive under lighter ones where two oceanic plates converge. */
  density: number;
  /** Axis of the rotation (unit vector). */
  pole: Vec3;
  /** Surface speed 90 degrees from the pole, in centimetres per year. */
  speed: number;
}

const BOUNDARY_TYPES = [
  BOUNDARY_COLLISION,
  BOUNDARY_SUBDUCTION,
  BOUNDARY_ISLAND_ARC,
  BOUNDARY_RIDGE,
  BOUNDARY_RIFT,
  BOUNDARY_TRANSFORM,
] as const;
/** Radius, in cells, over which a boundary's direction and approach speed are measured. */
const NORMAL_RADIUS_CELLS = 3;
/** Approach (positive) or separation (negative) speed, in cm/yr, below which plates just slide past each other. */
const SLIDING_BELOW = 1;
/** Oceanic crust older than this stops sinking, in millions of years. */
const MAX_AGE_MYR = 180;
/** A centimetre per year is ten kilometres per million years. */
const KM_PER_MYR_PER_CM_YR = 10;
/** The slowest spreading a ridge is given, so age stays finite. */
const MIN_HALF_RATE = 0.5;
/** Volcanoes in a hotspot chain, the first being the active one. */
const HOTSPOT_CHAIN = 8;
/** Distance between a belt's bumps, in metres. */
const BELT_STEP_M = 60_000;

/** The velocity of a plate at a unit direction, in cm/yr: the pole crossed with the position. */
export function plateVelocity(motion: PlateMotion, p: Vec3): Vec3 {
  return {
    x: motion.speed * (motion.pole.y * p.z - motion.pole.z * p.y),
    y: motion.speed * (motion.pole.z * p.x - motion.pole.x * p.z),
    z: motion.speed * (motion.pole.x * p.y - motion.pole.y * p.x),
  };
}

export interface BoundaryInfo {
  /** Approach speed of the two plates at each boundary cell, in cm/yr (negative when separating). */
  convergence: Float32Array;
  /** 0 for no special role, 1 for the overriding side of a subduction, 2 for the diving side. */
  role: Uint8Array;
}

/**
 * Finds the boundary cells (cells with a neighbour on another plate) and
 * names what each does from the plates' relative motion and the crust on both
 * sides. Writes the `boundary` layer.
 */
export function classifyBoundaries(data: PlanetData, motions: readonly PlateMotion[]): BoundaryInfo {
  const { grid, layers } = data;
  const directions = grid.directionTable();
  const neighbors = grid.neighborTable();
  const convergence = new Float32Array(grid.cellCount);
  const role = new Uint8Array(grid.cellCount);
  const walker = new DiscWalker(grid);
  const normalRadius = NORMAL_RADIUS_CELLS * Math.PI / 2 / grid.resolution;
  const rawConvergence = new Float32Array(grid.cellCount);
  const otherCell = new Int32Array(grid.cellCount).fill(-1);

  for (let cell = 0; cell < grid.cellCount; cell++) {
    const plate = layers.plate[cell]!;
    const ax = directions[cell * 3]!;
    const ay = directions[cell * 3 + 1]!;
    const az = directions[cell * 3 + 2]!;
    let strongest = -1;
    let other = -1;
    for (let k = 0; k < 4; k++) {
      const next = neighbors[cell * 4 + k]!;
      const nextPlate = layers.plate[next]!;
      if (nextPlate === plate)
        continue;
      const bx = directions[next * 3]!;
      const by = directions[next * 3 + 1]!;
      const bz = directions[next * 3 + 2]!;
      // The boundary lies between the two cells; measure the motion there, across it.
      const p = normalize({ x: ax + bx, y: ay + by, z: az + bz });
      // Across is the boundary's direction over a few cells, not the step to this
      // neighbour: on a boundary running diagonally to the grid, the steps
      // alternate between the two grid axes, and a sliding boundary would read
      // as colliding and splitting cell by cell.
      let nx = 0;
      let ny = 0;
      let nz = 0;
      walker.walk(cell, normalRadius, 1, (visited) => {
        const owner = layers.plate[visited]!;
        const side = owner === nextPlate ? 1 : owner === plate ? -1 : 0;
        nx += side * (directions[visited * 3]! - ax);
        ny += side * (directions[visited * 3 + 1]! - ay);
        nz += side * (directions[visited * 3 + 2]! - az);
      });
      if (nx * (bx - ax) + ny * (by - ay) + nz * (bz - az) <= 0) {
        nx = bx - ax;
        ny = by - ay;
        nz = bz - az;
      }
      const along = nx * p.x + ny * p.y + nz * p.z;
      const across = normalize({ x: nx - along * p.x, y: ny - along * p.y, z: nz - along * p.z });
      const va = plateVelocity(motions[plate]!, p);
      const vb = plateVelocity(motions[nextPlate]!, p);
      const approach = (va.x - vb.x) * across.x + (va.y - vb.y) * across.y + (va.z - vb.z) * across.z;
      if (Math.abs(approach) > strongest) {
        strongest = Math.abs(approach);
        rawConvergence[cell] = approach;
        other = next;
      }
    }
    otherCell[cell] = other;
  }

  // The approach speed, averaged along the boundary between the same two
  // plates, so neighbouring boundary cells do not flip between types.
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const other = otherCell[cell]!;
    if (other < 0)
      continue;
    const plate = layers.plate[cell]!;
    const otherPlate = layers.plate[other]!;
    let sum = 0;
    let weight = 0;
    walker.walk(cell, normalRadius, 1, (visited) => {
      const visitedOther = otherCell[visited]!;
      if (visitedOther >= 0 && layers.plate[visited] === plate && layers.plate[visitedOther] === otherPlate) {
        sum += rawConvergence[visited]!;
        weight++;
      }
    });
    convergence[cell] = sum / weight;
  }

  for (let cell = 0; cell < grid.cellCount; cell++) {
    const plate = layers.plate[cell]!;
    const other = otherCell[cell]!;
    if (other < 0) {
      layers.boundary[cell] = BOUNDARY_NONE;
      continue;
    }
    const approach = convergence[cell]!;
    const here = layers.crust[cell]!;
    const there = layers.crust[other]!;
    let type: number;
    if (Math.abs(approach) < SLIDING_BELOW) {
      type = BOUNDARY_TRANSFORM;
    }
    else if (approach > 0) {
      if (here === CRUST_CONTINENTAL && there === CRUST_CONTINENTAL) {
        type = BOUNDARY_COLLISION;
      }
      else if (here === CRUST_CONTINENTAL || there === CRUST_CONTINENTAL) {
        type = BOUNDARY_SUBDUCTION;
        role[cell] = here === CRUST_CONTINENTAL ? 1 : 2;
      }
      else {
        type = BOUNDARY_ISLAND_ARC;
        const otherPlate = layers.plate[other]!;
        const a = motions[plate]!.density;
        const b = motions[otherPlate]!.density;
        const dives = a > b || (a === b && plate > otherPlate);
        role[cell] = dives ? 2 : 1;
      }
    }
    else if (here === CRUST_CONTINENTAL || there === CRUST_CONTINENTAL) {
      type = BOUNDARY_RIFT;
    }
    else {
      type = BOUNDARY_RIDGE;
    }
    layers.boundary[cell] = type;
  }
  return { convergence, role };
}

const gauss = (x: number, width: number): number => Math.exp(-((x / width) ** 2));

/**
 * The tectonic effect at distance `km` from a boundary: height added (m) and
 * volcanism (0 to 1). `diving` marks the side of a subduction that goes under.
 * `minWidthKm` widens the narrow features to what the grid can draw: a ridge
 * narrower than a cell shows the cells' staircase along the boundary.
 */
function boundaryProfile(type: number, diving: boolean, km: number, speed: number, minWidthKm: number): { uplift: number; volcanism: number } {
  const bump = (x: number, width: number): number => gauss(x, Math.hypot(width, minWidthKm));
  switch (type) {
    case BOUNDARY_COLLISION:
      // A range along the suture, on a broader raised plateau that only fast collisions push high.
      return { uplift: 3600 * speed * (0.55 * bump(km, 150) + 0.45 * Math.min(1, speed) * bump(km, 550)), volcanism: 0.04 * bump(km, 300) };
    case BOUNDARY_SUBDUCTION:
      // The trench sits at the foot of the continental slope, so it cuts well below the shelf there.
      if (diving)
        return { uplift: -7000 * Math.min(1, speed) * bump(km, 80), volcanism: 0 };
      return { uplift: 3800 * speed * bump(km - 150, 220), volcanism: bump(km - 170, 90) };
    case BOUNDARY_ISLAND_ARC:
      if (diving)
        return { uplift: -5000 * Math.min(1, speed) * bump(km, 80), volcanism: 0 };
      return { uplift: 5000 * Math.min(speed, 1.2) * bump(km - 130, 90), volcanism: bump(km - 130, 70) };
    case BOUNDARY_RIDGE:
      return { uplift: 500 * bump(km, 60), volcanism: 0.4 * bump(km, 40) };
    case BOUNDARY_RIFT:
      // One valley between raised flanks, not two separate walls.
      return { uplift: -800 * bump(km, 50) + 700 * bump(km - 90, 60), volcanism: 0.6 * bump(km, 70) };
    case BOUNDARY_TRANSFORM:
      return { uplift: -120 * bump(km, 30), volcanism: 0 };
    default:
      return { uplift: 0, volcanism: 0 };
  }
}

/** How far from its boundary a type's profile still matters, in km: three widths past its farthest bump. */
function profileReachKm(type: number, minWidthKm: number): number {
  const past = (offset: number, width: number): number => offset + 3 * Math.hypot(width, minWidthKm);
  switch (type) {
    case BOUNDARY_COLLISION:
      return past(0, 550);
    case BOUNDARY_SUBDUCTION:
      return past(150, 220);
    case BOUNDARY_ISLAND_ARC:
      return past(130, 90);
    case BOUNDARY_RIDGE:
      return past(0, 60);
    case BOUNDARY_RIFT:
      return past(90, 70);
    default:
      return past(0, 30);
  }
}

/** Noise in 0 to 1 that breaks boundary effects up so ranges are not uniform walls. */
function breakup(x: number, y: number, z: number, seed: number): number {
  // The finest layer, a few hundred kilometres across, splits a belt into separate ranges.
  const value = 0.5 * perlin3D(x * 4, y * 4, z * 4, seed) + 0.3 * perlin3D(x * 9, y * 9, z * 9, seed + 1) + 0.25 * perlin3D(x * 22, y * 22, z * 22, seed + 2);
  return Math.min(1, Math.max(0, 0.5 + 0.7 * value));
}

/**
 * Fills the boundary layers: classification, distance to the nearest boundary,
 * uplift and volcanism by boundary type, ocean-floor age from the ridges, and
 * each cell's plate velocity. Needs the `plate` and `crust` layers.
 */
export function buildTectonics(data: PlanetData, motions: readonly PlateMotion[], radius: number, noiseSeed: number): void {
  const { grid, layers } = data;
  const directions = grid.directionTable();
  const { convergence, role } = classifyBoundaries(data, motions);

  const boundaryCells: number[] = [];
  const ridgeCells: number[] = [];
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (layers.boundary[cell] !== BOUNDARY_NONE)
      boundaryCells.push(cell);
    if (layers.boundary[cell] === BOUNDARY_RIDGE)
      ridgeCells.push(cell);
  }

  const toBoundary = propagateDistance(grid, boundaryCells, radius);
  layers.boundaryDistance.set(toBoundary.distance);
  // About one cell: a face edge spans a quarter of a great circle.
  const cellKm = Math.PI / 2 * radius / grid.resolution / 1000;

  const factor = new Float32Array(grid.cellCount);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const x = directions[cell * 3]!;
    const y = directions[cell * 3 + 1]!;
    const z = directions[cell * 3 + 2]!;

    const velocity = plateVelocity(motions[layers.plate[cell]!]!, { x, y, z });
    // East and north as the lat/lon readout defines them (+Y north, longitude from +X towards -Z).
    const lon = Math.atan2(-z, x);
    const lat = Math.asin(Math.min(1, Math.max(-1, y)));
    layers.velocityEast[cell] = -velocity.x * Math.sin(lon) - velocity.z * Math.cos(lon);
    layers.velocityNorth[cell] = -velocity.x * Math.sin(lat) * Math.cos(lon) + velocity.y * Math.cos(lat) + velocity.z * Math.sin(lat) * Math.sin(lon);
    factor[cell] = 0.55 + 0.9 * breakup(x, y, z, noiseSeed);
  }

  // Each boundary type adds its profile by the distance to its own nearest
  // cell, so ground between two boundaries of different kinds feels both, and
  // an effect fades smoothly past the end of its stretch of boundary.
  // Raised ground from different boundaries does not stack (the highest
  // wins); trenches and valleys add up.
  const raised = new Float32Array(grid.cellCount);
  const lowered = new Float32Array(grid.cellCount);
  layers.volcanism.fill(0);
  for (const type of BOUNDARY_TYPES) {
    const sources = boundaryCells.filter(cell => layers.boundary[cell] === type);
    if (sources.length === 0)
      continue;
    const field = propagateDistance(grid, sources, radius, undefined, profileReachKm(type, cellKm) * 1000);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const source = field.source[cell]!;
      if (source < 0)
        continue;
      const sourceRole = role[source]!;
      const diving = layers.plate[cell] === layers.plate[source] ? sourceRole === 2 : sourceRole === 1;
      const speed = Math.min(1.6, Math.max(0.35, Math.abs(convergence[source]!) / 5));
      const profile = boundaryProfile(type, diving, field.distance[cell]! / 1000, speed, cellKm);
      const uplift = profile.uplift * factor[cell]!;
      if (uplift > 0)
        raised[cell] = Math.max(raised[cell]!, uplift);
      else
        lowered[cell] = lowered[cell]! + uplift;
      layers.volcanism[cell] = Math.max(layers.volcanism[cell]!, Math.min(1, profile.volcanism * factor[cell]!));
    }
  }
  for (let cell = 0; cell < grid.cellCount; cell++)
    layers.uplift[cell] = raised[cell]! + lowered[cell]!;

  // Ocean floor is as old as the time its crust took to spread from a ridge at
  // half that ridge's opening speed. Each cell takes the ridge whose crust
  // reaches it first, not the nearest one, so ages meet without a jump where
  // the crust of a fast and a slow ridge meet.
  const halfRate = new Float32Array(grid.cellCount);
  for (const ridge of ridgeCells)
    halfRate[ridge] = Math.max(MIN_HALF_RATE, Math.abs(convergence[ridge]!) / 2);
  const toRidge = propagateDistance(grid, ridgeCells, radius, halfRate);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if (layers.crust[cell] === CRUST_CONTINENTAL) {
      layers.crustAge[cell] = 0;
      continue;
    }
    const ridge = toRidge.source[cell]!;
    if (ridge < 0) {
      // Without any ridge the ocean floor is simply old, a little differently so in places.
      layers.crustAge[cell] = 40 + 100 * breakup(directions[cell * 3]!, directions[cell * 3 + 1]!, directions[cell * 3 + 2]!, noiseSeed + 7);
      continue;
    }
    const age = toRidge.distance[cell]! / 1000 / (KM_PER_MYR_PER_CM_YR * halfRate[ridge]!);
    layers.crustAge[cell] = Math.min(MAX_AGE_MYR, age);
  }
}

function randomDirection(rng: () => number): Vec3 {
  const z = rng() * 2 - 1;
  const angle = rng() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return { x: r * Math.cos(angle), y: z, z: -r * Math.sin(angle) };
}

/**
 * Mantle plumes: each makes a volcano where it is, trailed by a chain of older,
 * lower volcanoes that the plate has carried away from the plume, so they lie
 * downstream, the way the plate moves (Hawaii and the Emperor Seamounts get
 * older towards the north-west, the way the Pacific plate goes).
 */
export function addHotspots(data: PlanetData, motions: readonly PlateMotion[], radius: number, rng: SeededRng, count: number): void {
  const { grid, layers } = data;
  const walker = new DiscWalker(grid);
  for (let n = 0; n < count; n++) {
    let p = randomDirection(rng);
    const motion = motions[layers.plate[grid.directionToCell(p)]!]!;
    const sinTheta = Math.hypot(
      motion.pole.y * p.z - motion.pole.z * p.y,
      motion.pole.z * p.x - motion.pole.x * p.z,
      motion.pole.x * p.y - motion.pole.y * p.x,
    );
    // The chain follows the small circle around the pole, about 180 km between volcanoes.
    const step = sinTheta < 0.1 ? 0 : Math.min(0.1, 180_000 / radius / sinTheta);
    for (let k = 0; k < HOTSPOT_CHAIN; k++) {
      const cell = grid.directionToCell(p);
      const fade = 0.78 ** k;
      const height = (layers.crust[cell] === CRUST_CONTINENTAL ? 1000 : 5200) * fade;
      walker.walk(cell, 200_000, radius, (visited, metres) => {
        const weight = gauss(metres, 70_000 + 20_000 * fade);
        layers.uplift[visited] = layers.uplift[visited]! + height * weight;
        layers.volcanism[visited] = Math.min(1, Math.max(layers.volcanism[visited]!, fade * weight));
      });
      if (step === 0)
        break;
      // A positive turn about the pole is the plate's own motion (its velocity is the pole crossed with the position).
      p = rotateAbout(p, motion.pole, step);
    }
  }
}

/** Rotates a unit vector about a unit axis (Rodrigues' formula). */
function rotateAbout(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dot = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  return normalize({
    x: v.x * cos + (axis.y * v.z - axis.z * v.y) * sin + axis.x * dot * (1 - cos),
    y: v.y * cos + (axis.z * v.x - axis.x * v.z) * sin + axis.y * dot * (1 - cos),
    z: v.z * cos + (axis.x * v.y - axis.y * v.x) * sin + axis.z * dot * (1 - cos),
  });
}

/**
 * Old mountain belts inside continents: low, worn ridges standing for past
 * collisions that static plates cannot make (the Appalachians, the Urals).
 */
export function addOldBelts(data: PlanetData, radius: number, rng: SeededRng, count: number): void {
  const { grid, layers } = data;
  const walker = new DiscWalker(grid);
  const step = BELT_STEP_M / radius;
  for (let n = 0; n < count; n++) {
    // Start well inside a continent, away from the active boundaries.
    let position: Vec3 | null = null;
    for (let attempt = 0; attempt < 80 && position === null; attempt++) {
      const p = randomDirection(rng);
      const cell = grid.directionToCell(p);
      if (layers.crust[cell] === CRUST_CONTINENTAL && layers.boundaryDistance[cell]! > 800_000)
        position = p;
    }
    if (position === null)
      continue;
    // A heading: a random vector with its part along the position removed.
    const heading = randomDirection(rng);
    const along = heading.x * position.x + heading.y * position.y + heading.z * position.z;
    let tangent = normalize({ x: heading.x - along * position.x, y: heading.y - along * position.y, z: heading.z - along * position.z });
    const height = 600 + 500 * rng();
    const steps = 30 + Math.floor(rng() * 40);
    for (let k = 0; k < steps; k++) {
      const cell = grid.directionToCell(position);
      if (layers.crust[cell] === CRUST_CONTINENTAL) {
        const peak = height * Math.sin(Math.PI * (k + 0.5) / steps);
        // The highest value wins, so overlapping bumps along the belt do not stack into a wall.
        walker.walk(cell, 300_000, radius, (visited, metres) => {
          if (layers.crust[visited] === CRUST_CONTINENTAL)
            layers.uplift[visited] = Math.max(layers.uplift[visited]!, peak * gauss(metres, 130_000));
        });
      }
      const next = normalize({
        x: position.x * Math.cos(step) + tangent.x * Math.sin(step),
        y: position.y * Math.cos(step) + tangent.y * Math.sin(step),
        z: position.z * Math.cos(step) + tangent.z * Math.sin(step),
      });
      const forward = normalize({
        x: tangent.x * Math.cos(step) - position.x * Math.sin(step),
        y: tangent.y * Math.cos(step) - position.y * Math.sin(step),
        z: tangent.z * Math.cos(step) - position.z * Math.sin(step),
      });
      // Meander: turn the heading a little around the new position.
      tangent = rotateAbout(forward, next, (rng() - 0.5) * 0.25);
      position = next;
    }
  }
}

function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}
