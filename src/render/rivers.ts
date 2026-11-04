import type { CubeSphereGrid, Vec3 } from '@/planet/grid';
import type { RiverSegment } from '@/planet/rivers';

import { crossingPoint } from '@/planet/crossing';
import { RIVER_MIN_DISCHARGE } from '@/planet/rivers';

// Rivers as ribbons just above the surface. Each river cell draws a line from
// its centre through the crossing point on the edge it shares with its
// receiver to the receiver's centre, so both ends of an edge agree on where the
// river passes. The ribbon widens with the discharge. Reads planet data only.

/** Width in radians of the unit sphere of the thinnest river, and how fast width grows with discharge (as a power of it). */
const MIN_WIDTH = 0.0016;
const MAX_WIDTH = 0.009;
const WIDTH_EXPONENT = 0.22;

/** The width of a river ribbon, in radians of the unit sphere, for a discharge in cubic metres per second. */
export function riverWidth(discharge: number): number {
  return Math.min(MAX_WIDTH, MIN_WIDTH * (Math.max(discharge, RIVER_MIN_DISCHARGE) / RIVER_MIN_DISCHARGE) ** WIDTH_EXPONENT);
}

/** The three points of a river step: the centre of the cell, the crossing point, the centre of the receiver. */
export function riverPolyline(grid: CubeSphereGrid, seed: number, segment: RiverSegment): [Vec3, Vec3, Vec3] {
  return [
    grid.cellDirection(segment.cell),
    crossingPoint(grid, seed, segment.cell, segment.receiver),
    grid.cellDirection(segment.receiver),
  ];
}

/**
 * Triangles (nine floats each) of a ribbon for every segment. A ribbon is as
 * wide at a cell's centre as that cell's own river, so tributaries narrow
 * into the main stem where they join it. `discharge` is the per-cell layer.
 */
export function buildRiverRibbons(grid: CubeSphereGrid, seed: number, segments: readonly RiverSegment[], discharge: ArrayLike<number>, lift: number): Float32Array {
  const triangles: number[] = [];
  for (const segment of segments) {
    const points = riverPolyline(grid, seed, segment);
    const start = riverWidth(segment.discharge);
    const end = riverWidth(Math.max(segment.discharge, discharge[segment.receiver] ?? 0));
    pushRibbon(triangles, points, [start, (start + end) / 2, end], lift);
  }
  return Float32Array.from(triangles);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/** The two edges of the ribbon at a point: left and right of the line, back on the sphere. */
function edgesAt(point: Vec3, ahead: Vec3, behind: Vec3, width: number, lift: number): [number[], number[]] {
  const side = cross(point, sub(ahead, behind));
  const length = Math.hypot(side.x, side.y, side.z) || 1;
  const half = width / 2 / length;
  const place = (sign: number): number[] => {
    const x = point.x + sign * side.x * half;
    const y = point.y + sign * side.y * half;
    const z = point.z + sign * side.z * half;
    const scale = (1 + lift) / Math.hypot(x, y, z);
    return [x * scale, y * scale, z * scale];
  };
  return [place(1), place(-1)];
}

function pushRibbon(triangles: number[], points: readonly [Vec3, Vec3, Vec3], widths: readonly [number, number, number], lift: number): void {
  const edges = points.map((point, k) => edgesAt(point, points[Math.min(2, k + 1)]!, points[Math.max(0, k - 1)]!, widths[k]!, lift));
  for (let k = 0; k < 2; k++) {
    const [leftA, rightA] = edges[k]!;
    const [leftB, rightB] = edges[k + 1]!;
    triangles.push(...leftA, ...rightA, ...leftB, ...rightA, ...rightB, ...leftB);
  }
}
