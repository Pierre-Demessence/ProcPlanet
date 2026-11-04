import type { CubeSphereGrid } from './grid';

/** Distance reported where no source can be reached, in metres. */
export const FAR_M = 1e9;

export interface DistanceField {
  /** Distance in metres from each cell to its nearest source cell; `FAR_M` when there are no sources. */
  distance: Float32Array;
  /** The nearest source cell of each cell; -1 when there are no sources. */
  source: Int32Array;
}

/**
 * Distance from every cell to the nearest source cell, along the great circle,
 * with the nearest source carried along. Sources spread outward over the
 * four-neighbour graph and each cell keeps the closest source any neighbour
 * offers, measured exactly, so contours come out round instead of diamond-shaped.
 *
 * With `speeds` (per cell, read at the source cells), each cell instead takes
 * the source that reaches it soonest, distance over that source's speed; the
 * distance reported is still to that source. Cells farther than `maxMetres`
 * from every source are left unreached, as if there were no sources.
 */
export function propagateDistance(grid: CubeSphereGrid, sources: ArrayLike<number>, radius: number, speeds?: ArrayLike<number>, maxMetres = Infinity): DistanceField {
  const count = grid.cellCount;
  const directions = grid.directionTable();
  const neighbors = grid.neighborTable();
  const best = new Float64Array(count).fill(FAR_M);
  const distance = new Float32Array(count).fill(FAR_M);
  const source = new Int32Array(count).fill(-1);
  // A cell waits in the queue at most once, so the ring never holds more than the cell count.
  const ring = new Int32Array(count + 1);
  const queued = new Uint8Array(count);
  let head = 0;
  let tail = 0;
  const push = (cell: number): void => {
    ring[tail] = cell;
    tail = tail === count ? 0 : tail + 1;
    queued[cell] = 1;
  };

  for (let k = 0; k < sources.length; k++) {
    const cell = sources[k]!;
    best[cell] = 0;
    distance[cell] = 0;
    source[cell] = cell;
    if (queued[cell] === 0)
      push(cell);
  }

  while (head !== tail) {
    const cell = ring[head]!;
    head = head === count ? 0 : head + 1;
    queued[cell] = 0;
    const from = source[cell]!;
    const sx = directions[from * 3]!;
    const sy = directions[from * 3 + 1]!;
    const sz = directions[from * 3 + 2]!;
    for (let k = 0; k < 4; k++) {
      const next = neighbors[cell * 4 + k]!;
      const dx = directions[next * 3]! - sx;
      const dy = directions[next * 3 + 1]! - sy;
      const dz = directions[next * 3 + 2]! - sz;
      // Chord to arc: 2 asin(chord / 2) stays accurate for the small distances next to a source.
      const metres = 2 * Math.asin(Math.min(1, Math.hypot(dx, dy, dz) / 2)) * radius;
      if (metres > maxMetres)
        continue;
      const key = speeds ? metres / speeds[from]! : metres;
      if (key < best[next]!) {
        best[next] = key;
        distance[next] = metres;
        source[next] = from;
        if (queued[next] === 0)
          push(next);
      }
    }
  }
  return { distance, source };
}

/** Walks the cells within a distance of a cell; keeps its scratch space between walks. */
export class DiscWalker {
  private readonly grid: CubeSphereGrid;
  private readonly queue: Int32Array;
  private readonly seen: Int32Array;
  private stamp = 0;

  constructor(grid: CubeSphereGrid) {
    this.grid = grid;
    this.queue = new Int32Array(grid.cellCount);
    this.seen = new Int32Array(grid.cellCount);
  }

  /** Calls `visit` with every cell whose centre lies within `radiusM` of the centre cell's, and its distance in metres. */
  walk(center: number, radiusM: number, planetRadius: number, visit: (cell: number, distanceM: number) => void): void {
    const directions = this.grid.directionTable();
    const neighbors = this.grid.neighborTable();
    const stamp = ++this.stamp;
    const cx = directions[center * 3]!;
    const cy = directions[center * 3 + 1]!;
    const cz = directions[center * 3 + 2]!;
    let head = 0;
    let tail = 0;
    this.queue[tail++] = center;
    this.seen[center] = stamp;
    while (head < tail) {
      const cell = this.queue[head++]!;
      const dx = directions[cell * 3]! - cx;
      const dy = directions[cell * 3 + 1]! - cy;
      const dz = directions[cell * 3 + 2]! - cz;
      const metres = 2 * Math.asin(Math.min(1, Math.hypot(dx, dy, dz) / 2)) * planetRadius;
      if (metres > radiusM)
        continue;
      visit(cell, metres);
      for (let k = 0; k < 4; k++) {
        const next = neighbors[cell * 4 + k]!;
        if (this.seen[next] !== stamp) {
          this.seen[next] = stamp;
          this.queue[tail++] = next;
        }
      }
    }
  }
}
