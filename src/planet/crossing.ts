import type { CubeSphereGrid, Vec3 } from './grid';

import { faceDirection } from './grid';

// Where a river crosses from one cell into the next. Every river step goes
// between two cells that share an edge, and the crossing point on that edge is
// fixed by the seed and the pair alone, so both cells (and, later, the finer
// zoom levels) agree on it without asking each other.

/** The crossing stays this far from the edge's corners, as a share of its length. */
const MIN_SHARE = 0.25;
const MAX_SHARE = 0.75;

/** A number in [0, 1) from the seed and the ordered pair, mixed like a murmur hash. */
function unitHash(seed: number, low: number, high: number): number {
  let hash = Math.imul((seed >>> 0) ^ 0x9E3779B1, 0x85EBCA6B);
  hash = Math.imul(hash ^ low ^ (hash >>> 15), 0xC2B2AE35);
  hash = Math.imul(hash ^ high ^ (hash >>> 13), 0x27D4EB2F);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85EBCA6B);
  hash ^= hash >>> 13;
  return (hash >>> 0) / 0x100000000;
}

/** The two corners (unit directions) of the edge a cell shares with the neighbour in a direction. */
function edgeCorners(grid: CubeSphereGrid, cell: number, direction: number): [Vec3, Vec3] {
  const n = grid.resolution;
  const face = grid.cellFace(cell);
  const i = grid.cellI(cell);
  const j = grid.cellJ(cell);
  switch (direction) {
    case 0: return [faceDirection(face, (i + 1) / n, j / n), faceDirection(face, (i + 1) / n, (j + 1) / n)];
    case 1: return [faceDirection(face, i / n, j / n), faceDirection(face, i / n, (j + 1) / n)];
    case 2: return [faceDirection(face, i / n, (j + 1) / n), faceDirection(face, (i + 1) / n, (j + 1) / n)];
    default: return [faceDirection(face, i / n, j / n), faceDirection(face, (i + 1) / n, j / n)];
  }
}

/**
 * The point (a unit direction) where a river crosses the edge shared by two
 * edge-neighbour cells. It lies on that edge, between a quarter and three
 * quarters of the way along it, at a place hashed from the seed and the
 * unordered pair, so `(a, b)` and `(b, a)` give the same point.
 */
export function crossingPoint(grid: CubeSphereGrid, seed: number, a: number, b: number): Vec3 {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  const neighbors = grid.neighborTable();
  let direction = -1;
  for (let k = 0; k < 4; k++) {
    if (neighbors[low * 4 + k] === high)
      direction = k;
  }
  if (direction < 0)
    throw new Error(`cells ${a} and ${b} do not share an edge`);
  // The corners always come from the lower cell, so both orders read the same numbers.
  const [from, to] = edgeCorners(grid, low, direction);
  const share = MIN_SHARE + (MAX_SHARE - MIN_SHARE) * unitHash(seed, low, high);
  const angle = Math.acos(Math.min(1, Math.max(-1, from.x * to.x + from.y * to.y + from.z * to.z)));
  const wFrom = Math.sin((1 - share) * angle) / Math.sin(angle);
  const wTo = Math.sin(share * angle) / Math.sin(angle);
  return {
    x: from.x * wFrom + to.x * wTo,
    y: from.y * wFrom + to.y * wTo,
    z: from.z * wFrom + to.z * wTo,
  };
}
