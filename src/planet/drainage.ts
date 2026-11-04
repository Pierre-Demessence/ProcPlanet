import type { CubeSphereGrid } from './grid';
import type { Lake } from './planet-data';

// Where the water goes. A Priority-Flood (Barnes, Lehman and Mulla 2014) floods
// the land from the sea upwards: every cell is reached from a lower or equal
// neighbour, its `parent`, so following parents always ends in the sea. That
// tree is the drainage graph. A cell that is reached at a higher level than
// its own ground sits in a depression, and the level is the height the water
// would stand at before spilling over the rim.

/**
 * The height step, in metres, given to flat ground and filled depressions so
 * that water always runs down. It is above the Float32 spacing of any height a
 * planet reaches (about 0.001 m at 9 km), so it survives storage in the layer.
 */
export const FLAT_SLOPE_M = 0.01;

/** The result of flooding the land from the sea. */
export interface Flood {
  /** How many cells `order` holds: the land and the sea cells that touch it, or none for a planet without land. */
  count: number;
  /** The cells in the order the flood reached them. A cell always comes after its parent. */
  order: Int32Array;
  /** The neighbour each cell was reached from, which is where it drains; -1 for the roots (the shore sea cells, or the lowest cell of a planet without ocean). */
  parent: Int32Array;
  /** The height the water stands at over each reached cell: its ground, or higher inside a depression. */
  level: Float32Array;
}

/**
 * Floods the land from the sea over the four edge neighbours. On a planet
 * without ocean the flood starts from its lowest cell instead. Ties are broken
 * by the order cells were queued, so the result is deterministic.
 */
export function priorityFlood(grid: CubeSphereGrid, elevation: Float32Array): Flood {
  const count = grid.cellCount;
  const neighbors = grid.neighborTable();
  const level = Float32Array.from(elevation);
  const parent = new Int32Array(count).fill(-1);
  const order = new Int32Array(count);
  const queued = new Uint8Array(count);
  const stamp = new Int32Array(count);
  const heap = new Int32Array(count);
  const plain = new Int32Array(count);
  let heapSize = 0;
  let head = 0;
  let tail = 0;
  let reached = 0;
  let clock = 0;

  const before = (a: number, b: number): boolean => level[a]! < level[b]! || (level[a] === level[b] && stamp[a]! < stamp[b]!);
  const heapPush = (cell: number): void => {
    stamp[cell] = clock++;
    let at = heapSize++;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (!before(cell, heap[up]!))
        break;
      heap[at] = heap[up]!;
      at = up;
    }
    heap[at] = cell;
  };
  const heapPop = (): number => {
    const top = heap[0]!;
    const last = heap[--heapSize]!;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= heapSize)
        break;
      if (child + 1 < heapSize && before(heap[child + 1]!, heap[child]!))
        child++;
      if (!before(heap[child]!, last))
        break;
      heap[at] = heap[child]!;
      at = child;
    }
    heap[at] = last;
    return top;
  };

  // The roots: sea cells next to land.
  let lowest = -1;
  for (let cell = 0; cell < count; cell++) {
    if (elevation[cell]! >= 0) {
      if (lowest < 0 || elevation[cell]! < elevation[lowest]!)
        lowest = cell;
      continue;
    }
    for (let k = 0; k < 4; k++) {
      if (elevation[neighbors[cell * 4 + k]!]! >= 0) {
        queued[cell] = 1;
        heapPush(cell);
        break;
      }
    }
  }
  if (heapSize === 0 && lowest >= 0) {
    queued[lowest] = 1;
    heapPush(lowest);
  }

  for (;;) {
    // Cells no higher than the water already standing take its level and go first.
    let cell: number;
    if (head < tail)
      cell = plain[head++]!;
    else if (heapSize > 0)
      cell = heapPop();
    else
      break;
    order[reached++] = cell;
    const standing = level[cell]!;
    for (let k = 0; k < 4; k++) {
      const next = neighbors[cell * 4 + k]!;
      if (queued[next] === 1 || elevation[next]! < 0)
        continue;
      queued[next] = 1;
      parent[next] = cell;
      if (elevation[next]! <= standing) {
        level[next] = standing;
        stamp[next] = clock++;
        plain[tail++] = next;
      }
      else {
        heapPush(next);
      }
    }
  }
  return { count: reached, level, order, parent };
}

/** The drainage of a planet: the flood, and the lakes found in it. */
export interface Drainage {
  flood: Flood;
  /** Lake id of each cell, 0 outside lakes. */
  lake: Uint32Array;
  lakes: Lake[];
}

/**
 * Floods the land and settles its depressions. A depression deeper than
 * `minLakeDepth` becomes a lake: its cells keep their ground, and the lake
 * records the level and the rim cell it spills over (the outlet). Every
 * shallower depression and every flat is raised in `elevation` to a gentle
 * slope instead (never lowered), so that every land cell outside a lake has a
 * strictly lower neighbour to drain to. On a planet without ocean the lowest
 * cell is a lake without outlet.
 */
export function settleDrainage(grid: CubeSphereGrid, elevation: Float32Array, minLakeDepth: number, radius: number): Drainage {
  const count = grid.cellCount;
  const neighbors = grid.neighborTable();
  const flood = priorityFlood(grid, elevation);
  const { level, order, parent } = flood;
  const rank = new Int32Array(count).fill(-1);
  for (let k = 0; k < flood.count; k++)
    rank[order[k]!] = k;

  // A lake is a connected set of cells under water, all at one level; it needs a deep enough spot.
  const lake = new Uint32Array(count);
  const lakes: Lake[] = [];
  const seen = new Uint8Array(count);
  const members = new Int32Array(count);
  const squareMetres = radius * radius;
  for (let start = 0; start < count; start++) {
    if (seen[start] === 1 || rank[start]! < 0 || !(level[start]! > elevation[start]!))
      continue;
    let size = 0;
    members[size++] = start;
    seen[start] = 1;
    let deepest = 0;
    let first = start;
    let area = 0;
    for (let at = 0; at < size; at++) {
      const cell = members[at]!;
      deepest = Math.max(deepest, level[cell]! - elevation[cell]!);
      area += grid.cellArea(cell) * squareMetres;
      if (rank[cell]! < rank[first]!)
        first = cell;
      for (let k = 0; k < 4; k++) {
        const next = neighbors[cell * 4 + k]!;
        if (seen[next] === 0 && rank[next]! >= 0 && level[next]! > elevation[next]! && level[next] === level[cell]) {
          seen[next] = 1;
          members[size++] = next;
        }
      }
    }
    if (deepest < minLakeDepth)
      continue;
    // The earliest cell of the lake the flood reached came in over the rim: its parent is the outlet.
    const id = lakes.length + 1;
    lakes.push({ area, closed: false, id, level: level[start]!, outlet: parent[first]! });
    for (let at = 0; at < size; at++)
      lake[members[at]!] = id;
  }

  // The lowest cell of a planet without ocean is where the water ends.
  if (flood.count > 0 && elevation[order[0]!]! >= 0) {
    const sink = order[0]!;
    lakes.push({ area: grid.cellArea(sink) * squareMetres, closed: true, id: lakes.length + 1, level: elevation[sink]!, outlet: -1 });
    lake[sink] = lakes.length;
  }

  // Everything else slopes down to its parent.
  for (let k = 0; k < flood.count; k++) {
    const cell = order[k]!;
    const next = parent[cell]!;
    if (lake[cell] !== 0 || next < 0)
      continue;
    const needed = elevation[next]! + FLAT_SLOPE_M;
    if (needed > elevation[cell]!)
      elevation[cell] = needed;
  }
  return { flood, lake, lakes };
}

/**
 * Adds up a per-cell quantity down the flood's tree: each cell ends up with
 * its own value plus that of everything that drains through it. With the
 * lakes given, a lake gathers its cells' values and its inflow into one
 * total and hands it to its outlet cell; without them, lakes are crossed like
 * any other ground. Cells the flood did not reach come out as 0.
 *
 * `cells` holds the sums of the cells outside lakes. `lakes[id]` holds the
 * total of lake `id` (index 0 is unused).
 */
export function accumulateDownstream(flood: Flood, weight: ArrayLike<number>, drainage?: Pick<Drainage, 'lake' | 'lakes'>): { cells: Float64Array; lakes: Float64Array } {
  const { count, order, parent } = flood;
  const cells = new Float64Array(parent.length);
  for (let k = 0; k < count; k++)
    cells[order[k]!] = weight[order[k]!]!;
  const lakeTotals = new Float64Array((drainage?.lakes.length ?? 0) + 1);

  // The lakes that spill over each outlet cell, as a linked list per cell.
  const firstAt = new Int32Array(drainage ? parent.length : 0);
  const nextOf = new Int32Array(lakeTotals.length);
  for (const lake of drainage?.lakes ?? []) {
    if (lake.outlet >= 0) {
      nextOf[lake.id] = firstAt[lake.outlet]!;
      firstAt[lake.outlet] = lake.id;
    }
  }

  for (let k = count - 1; k >= 0; k--) {
    const cell = order[k]!;
    const id = drainage ? drainage.lake[cell]! : 0;
    if (id > 0) {
      lakeTotals[id] = lakeTotals[id]! + cells[cell]!;
      continue;
    }
    if (drainage) {
      for (let lake = firstAt[cell]!; lake > 0; lake = nextOf[lake]!)
        cells[cell] = cells[cell]! + lakeTotals[lake]!;
    }
    const next = parent[cell]!;
    if (next >= 0)
      cells[next] = cells[next]! + cells[cell]!;
  }
  return { cells, lakes: lakeTotals };
}
