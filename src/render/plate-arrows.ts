import type { CubeSphereGrid, Vec3 } from '@/planet/grid';

import { UNASSIGNED_PLATE } from '@/planet/planet-data';

// One arrow per plate, drawn as flat triangles just above the surface, in the
// direction the plate moves. Reads planet data only.

export interface PlateArrowOptions {
  /** Height above the unit sphere. */
  lift: number;
  /** Scale on the arrow's width (the outline is a wider copy). */
  widthScale: number;
}

/** Plates slower than this, in cm/yr, get no arrow. */
const MIN_SPEED = 0.05;

/**
 * Triangles (three floats per vertex, nine per triangle) of one arrow for
 * each plate, at the plate's cell nearest its centre. An arrow is longer for a
 * faster plate.
 */
export function buildPlateArrows(
  grid: CubeSphereGrid,
  plate: Uint8Array,
  velocityEast: Float32Array,
  velocityNorth: Float32Array,
  options: PlateArrowOptions,
): Float32Array {
  const directions = grid.directionTable();
  const sums = new Float64Array(256 * 3);
  const present = new Uint8Array(256);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const id = plate[cell]!;
    if (id === UNASSIGNED_PLATE)
      continue;
    present[id] = 1;
    sums[id * 3] = sums[id * 3]! + directions[cell * 3]!;
    sums[id * 3 + 1] = sums[id * 3 + 1]! + directions[cell * 3 + 1]!;
    sums[id * 3 + 2] = sums[id * 3 + 2]! + directions[cell * 3 + 2]!;
  }
  const lengths = Float64Array.from({ length: 256 }, (_, id) => Math.hypot(sums[id * 3]!, sums[id * 3 + 1]!, sums[id * 3 + 2]!) || 1);

  // The plate's own cell closest to its centre, so the arrow starts on the plate.
  const anchorCell = new Int32Array(256).fill(-1);
  const anchorDot = new Float64Array(256).fill(-2);
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const id = plate[cell]!;
    if (present[id] === 0)
      continue;
    const dot = (directions[cell * 3]! * sums[id * 3]! + directions[cell * 3 + 1]! * sums[id * 3 + 1]! + directions[cell * 3 + 2]! * sums[id * 3 + 2]!) / lengths[id]!;
    if (dot > anchorDot[id]!) {
      anchorDot[id] = dot;
      anchorCell[id] = cell;
    }
  }

  const triangles: number[] = [];
  for (let id = 0; id < 256; id++) {
    const cell = anchorCell[id]!;
    if (cell < 0)
      continue;
    const east = velocityEast[cell]!;
    const north = velocityNorth[cell]!;
    const speed = Math.hypot(east, north);
    if (speed < MIN_SPEED)
      continue;
    const anchor: Vec3 = { x: directions[cell * 3]!, y: directions[cell * 3 + 1]!, z: directions[cell * 3 + 2]! };
    const lon = Math.atan2(-anchor.z, anchor.x);
    const lat = Math.asin(Math.min(1, Math.max(-1, anchor.y)));
    // Unit vectors east and north of the anchor, as the lat/lon readout defines them.
    const eastAxis: Vec3 = { x: -Math.sin(lon), y: 0, z: -Math.cos(lon) };
    const northAxis: Vec3 = { x: -Math.sin(lat) * Math.cos(lon), y: Math.cos(lat), z: Math.sin(lat) * Math.sin(lon) };
    const forward: Vec3 = {
      x: (eastAxis.x * east + northAxis.x * north) / speed,
      y: (eastAxis.y * east + northAxis.y * north) / speed,
      z: (eastAxis.z * east + northAxis.z * north) / speed,
    };
    const side: Vec3 = {
      x: anchor.y * forward.z - anchor.z * forward.y,
      y: anchor.z * forward.x - anchor.x * forward.z,
      z: anchor.x * forward.y - anchor.y * forward.x,
    };

    const length = 0.04 + 0.012 * speed;
    const width = 0.008 * options.widthScale;
    const neck = length * 0.15;
    const outline = options.widthScale > 1 ? 0.004 * (options.widthScale - 1) : 0;
    // Positions in the tangent plane (along, across), in radians, put back on the sphere.
    const point = (along: number, across: number): void => {
      const x = anchor.x + forward.x * along + side.x * across;
      const y = anchor.y + forward.y * along + side.y * across;
      const z = anchor.z + forward.z * along + side.z * across;
      const scale = (1 + options.lift) / Math.hypot(x, y, z);
      triangles.push(x * scale, y * scale, z * scale);
    };
    const tail = -length / 2 - outline;
    const shaftEnd = length / 2 - neck * 2;
    const tip = length / 2 + outline;
    // The shaft, two triangles.
    point(tail, -width / 2);
    point(shaftEnd, -width / 2);
    point(shaftEnd, width / 2);
    point(tail, -width / 2);
    point(shaftEnd, width / 2);
    point(tail, width / 2);
    // The head.
    point(shaftEnd, -width * 1.6);
    point(tip, 0);
    point(shaftEnd, width * 1.6);
  }
  return Float32Array.from(triangles);
}
