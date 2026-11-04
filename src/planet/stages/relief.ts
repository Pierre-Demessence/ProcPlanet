import { perlin3D } from '@pierre/ecs/modules/noise';

import type { PlanetData } from '../planet-data';
import type { Stage } from './stage';

import { FAR_M, propagateDistance } from '../distance';
import { CRUST_CONTINENTAL } from '../planet-data';
import { areaQuantile } from '../quantile';

// Relief from the tectonics: ocean floor by crust age, shelves and slopes,
// continental interiors, the uplift of the plate boundaries and noise scaled
// by how active the ground is. Sea level is then set by percentile so the
// ocean covers exactly the share the setting asks for.

/** Depth of the shelf edge, in metres below the (not yet levelled) coast. */
const SHELF_M = -130;
/** The coastal ramp of a piece of continent is at most this share of how far inland the piece reaches. */
const SMALL_PIECE_RAMP = 0.5;
/** The shortest coastal ramp, in metres, so a piece only one cell wide still has one. */
const MIN_RAMP_M = 10_000;
/** Steps in which the uplift rises while watching. */
const RISE_STEPS = 4;
/** Uplift (m) at which the ground counts as fully mountainous for the ridged noise. */
const ACTIVE_UPLIFT_M = 1500;
/** Where the soft limits begin, and how far they let elevation go beyond, in metres. */
const LAND_KNEE_M = 4500;
const LAND_SPAN_M = 4500;
const SEA_KNEE_M = -6000;
const SEA_SPAN_M = 5000;
/** Below this ocean coverage (as a share), the lowest land is squeezed towards sea level; see `heightAboveSea`. */
const LOWLAND_SHARE = 0.1;
/** The factor that ground between sea level and that lowland is squeezed by. */
const DRY_SQUEEZE = 0.1;
/** The sea level of a quick view uses every n-th cell of a face. */
const QUICK_STRIDE = 5;

function smoothstep(low: number, high: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Depth of ocean floor of a given age in metres: 2.5 km at the ridge, sinking towards 5.5 km. */
export function oceanFloorDepth(ageMyr: number): number {
  return 2500 + 3000 * (1 - Math.exp(-350 * Math.sqrt(ageMyr) / 3000));
}

/**
 * Keeps extreme elevations within believable limits without ever reversing
 * their order, so the ocean coverage chosen by sea level stays exact.
 */
export function limitElevation(metres: number): number {
  if (metres > LAND_KNEE_M)
    return LAND_KNEE_M + LAND_SPAN_M * Math.tanh((metres - LAND_KNEE_M) / LAND_SPAN_M);
  if (metres < SEA_KNEE_M)
    return SEA_KNEE_M - SEA_SPAN_M * Math.tanh((SEA_KNEE_M - metres) / SEA_SPAN_M);
  return metres;
}

/**
 * Height above sea level of a raw height. On a nearly dry planet the sea sits
 * in the deepest rifts and trenches, which would lift every plain a kilometre
 * or more, so the ground between sea level and `lowland` (the height that a
 * tenth of the surface lies below) is squeezed to a tenth of its height. The
 * order of heights, and so the ocean coverage, is kept.
 */
export function heightAboveSea(raw: number, seaLevel: number, lowland: number): number {
  if (raw <= seaLevel || lowland <= seaLevel)
    return raw - seaLevel;
  if (raw < lowland)
    return (raw - seaLevel) * DRY_SQUEEZE;
  return (lowland - seaLevel) * DRY_SQUEEZE + raw - lowland;
}

/**
 * For each continental cell, the greatest distance to the coast found anywhere
 * in its piece of continental crust (edge-connected): how far inland the piece reaches.
 */
function deepestInPiece(data: PlanetData, toCoast: Float32Array): Float32Array {
  const { grid, layers } = data;
  const neighbors = grid.neighborTable();
  const depth = new Float32Array(grid.cellCount);
  const seen = new Uint8Array(grid.cellCount);
  const piece: number[] = [];
  for (let start = 0; start < grid.cellCount; start++) {
    if (seen[start] === 1 || layers.crust[start] !== CRUST_CONTINENTAL)
      continue;
    piece.length = 0;
    piece.push(start);
    seen[start] = 1;
    let deepest = 0;
    for (let at = 0; at < piece.length; at++) {
      const cell = piece[at]!;
      deepest = Math.max(deepest, toCoast[cell]!);
      for (let k = 0; k < 4; k++) {
        const next = neighbors[cell * 4 + k]!;
        if (seen[next] === 0 && layers.crust[next] === CRUST_CONTINENTAL) {
          seen[next] = 1;
          piece.push(next);
        }
      }
    }
    for (const cell of piece)
      depth[cell] = deepest;
  }
  return depth;
}

export const reliefStage: Stage = {
  label: 'Relief',
  name: 'relief',
  run(data, context) {
    const { grid, layers } = data;
    const { settings } = context;
    const count = grid.cellCount;
    const directions = grid.directionTable();
    const noiseSeed = Math.floor(context.rng() * 0x100000000);

    // Signed distance to the coast of the continental crust: positive inside, negative outside.
    const edges: number[] = [];
    const neighbors = grid.neighborTable();
    for (let cell = 0; cell < count; cell++) {
      for (let k = 0; k < 4; k++) {
        if (layers.crust[neighbors[cell * 4 + k]!] !== layers.crust[cell]) {
          edges.push(cell);
          break;
        }
      }
    }
    const toCoast = propagateDistance(grid, edges, settings.radius);
    const pieceDepth = deepestInPiece(data, toCoast.distance);
    // Half a cell, in metres: a face edge spans a quarter of a great circle.
    const halfCell = Math.PI / 4 * settings.radius / grid.resolution;
    context.progress(0.1);

    // Where the shape is fixed from the start (base) and where the tectonics and the noise add to it (rise).
    const base = new Float32Array(count);
    const rise = new Float32Array(count);
    for (let cell = 0; cell < count; cell++) {
      const x = directions[cell * 3]!;
      const y = directions[cell * 3 + 1]!;
      const z = directions[cell * 3 + 2]!;
      const continental = layers.crust[cell] === CRUST_CONTINENTAL;
      // The coast lies between the last cells of each crust, half a cell beyond the centre of either.
      const away = (toCoast.distance[cell]! >= FAR_M ? 1e7 : toCoast.distance[cell]!) + halfCell;
      const signed = continental ? away : -away;
      // Quiet (passive) coasts far from boundaries have wide shelves, active ones narrow.
      const passive = smoothstep(0, 600_000, layers.boundaryDistance[cell]!);

      // Broad variation of the interior: shields, basins.
      const interior = 550 + 500 * (0.6 * perlin3D(x * 2, y * 2, z * 2, noiseSeed) + 0.4 * perlin3D(x * 5, y * 5, z * 5, noiseSeed + 1));
      let height: number;
      if (signed >= 0) {
        // A small piece of continent rises over a shorter ramp, so it becomes an island instead of a sunken disc.
        const coastWidth = Math.max(MIN_RAMP_M, Math.min(60_000 + 140_000 * passive, SMALL_PIECE_RAMP * (pieceDepth[cell]! + halfCell)));
        height = SHELF_M + (interior - SHELF_M) * smoothstep(0, coastWidth, signed);
      }
      else {
        const floor = -oceanFloorDepth(layers.crustAge[cell]!);
        const shelfWidth = 20_000 + 100_000 * passive;
        height = SHELF_M + (floor - SHELF_M) * smoothstep(0, 1, (-signed - shelfWidth) / 150_000);
      }

      // Noise: a warped smooth layer everywhere, a ridged one that grows with tectonic activity.
      const wx = x * 3 + 0.6 * perlin3D(x * 1.5, y * 1.5, z * 1.5, noiseSeed + 2);
      const wy = y * 3 + 0.6 * perlin3D(x * 1.5 + 9, y * 1.5, z * 1.5, noiseSeed + 3);
      const wz = z * 3 + 0.6 * perlin3D(x * 1.5, y * 1.5 + 17, z * 1.5, noiseSeed + 4);
      let smooth = 0;
      let amplitude = 1;
      let frequency = 1;
      for (let octave = 0; octave < 3; octave++) {
        smooth += amplitude * perlin3D(wx * frequency, wy * frequency, wz * frequency, noiseSeed + 5 + octave);
        amplitude *= 0.5;
        frequency *= 2.3;
      }
      base[cell] = height + (continental ? 160 : 90) * smooth;

      const uplift = layers.uplift[cell]!;
      const active = Math.min(1, Math.max(0, uplift) / ACTIVE_UPLIFT_M);
      let ridged = 0;
      if (active > 0) {
        amplitude = 1;
        frequency = 1;
        let sum = 0;
        for (let octave = 0; octave < 4; octave++) {
          const ridge = 1 - Math.abs(perlin3D(wx * 2 * frequency, wy * 2 * frequency, wz * 2 * frequency, noiseSeed + 8 + octave));
          sum += amplitude * ridge * ridge;
          amplitude *= 0.5;
          frequency *= 2.1;
        }
        ridged = active * (sum / 1.7 - 0.35) * 1300;
      }
      rise[cell] = uplift > 0 ? (uplift + ridged) * settings.mountainHeight : uplift + ridged;
    }
    context.progress(0.7);

    // The uplift rises step by step while watching; the last step is the exact result.
    const raw = new Float32Array(count);
    const percent = settings.oceanCoverage / 100;
    for (let step = 0; step <= RISE_STEPS; step++) {
      const fraction = step / RISE_STEPS;
      for (let cell = 0; cell < count; cell++)
        raw[cell] = base[cell]! + fraction * rise[cell]!;
      const stride = step === RISE_STEPS ? 1 : QUICK_STRIDE;
      const seaLevel = areaQuantile(grid, raw, percent, stride);
      const lowland = percent < LOWLAND_SHARE ? areaQuantile(grid, raw, LOWLAND_SHARE, stride) : seaLevel;
      for (let cell = 0; cell < count; cell++)
        layers.elevation[cell] = limitElevation(heightAboveSea(raw[cell]!, seaLevel, lowland));
      context.snapshot(['elevation']);
      context.progress(0.7 + 0.3 * fraction);
    }
  },
};
