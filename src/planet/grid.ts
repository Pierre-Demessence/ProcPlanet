// The cube-sphere grid (D2): six cube faces projected onto the sphere with the
// equal-angle projection, each an N×N grid of cells. One addressing serves
// simulation, storage, GPU textures and, later, zoom tiles.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A point of the sphere seen from one cube face: `s` and `t` run 0 to 1 along the face's u and v axes. */
export interface FaceCoords {
  face: number;
  s: number;
  t: number;
}

/** Which way to step from a cell: along +u, -u, +v or -v of its face. */
export type StepDirection = 0 | 1 | 2 | 3;

export const FACE_COUNT = 6;

/** Face names, for readouts: the axis the face's normal points along. */
export const FACE_NAMES = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const;

/** Each face's outward normal and its u (right) and v (up) axes, with u × v = normal. */
export const FACE_AXES: readonly { normal: Vec3; u: Vec3; v: Vec3 }[] = [
  { normal: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } },
  { normal: { x: -1, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } },
  { normal: { x: 0, y: 1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } },
  { normal: { x: 0, y: -1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } },
  { normal: { x: 0, y: 0, z: 1 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
  { normal: { x: 0, y: 0, z: -1 }, u: { x: -1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
];

const QUARTER_TURN = Math.PI / 2;

/** The unit direction at face coordinates `(s, t)`, which may lie a little outside 0..1. */
export function faceDirection(face: number, s: number, t: number): Vec3 {
  const axes = FACE_AXES[face]!;
  const a = Math.tan((s - 0.5) * QUARTER_TURN);
  const b = Math.tan((t - 0.5) * QUARTER_TURN);
  const x = axes.normal.x + a * axes.u.x + b * axes.v.x;
  const y = axes.normal.y + a * axes.u.y + b * axes.v.y;
  const z = axes.normal.z + a * axes.u.z + b * axes.v.z;
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
}

/** The face and face coordinates of a direction (need not be unit length). */
export function directionToFaceCoords(direction: Vec3): FaceCoords {
  const ax = Math.abs(direction.x);
  const ay = Math.abs(direction.y);
  const az = Math.abs(direction.z);
  let face: number;
  if (ax >= ay && ax >= az)
    face = direction.x >= 0 ? 0 : 1;
  else if (ay >= az)
    face = direction.y >= 0 ? 2 : 3;
  else
    face = direction.z >= 0 ? 4 : 5;
  const axes = FACE_AXES[face]!;
  const along = dot(direction, axes.normal);
  const a = dot(direction, axes.u) / along;
  const b = dot(direction, axes.v) / along;
  return {
    face,
    s: Math.atan(a) / QUARTER_TURN + 0.5,
    t: Math.atan(b) / QUARTER_TURN + 0.5,
  };
}

/** Latitude and longitude in degrees of a unit direction; +Y is north and longitude grows eastward from +X. */
export function directionToLatLon(direction: Vec3): { lat: number; lon: number } {
  const lat = Math.asin(Math.max(-1, Math.min(1, direction.y)));
  const lon = Math.atan2(-direction.z, direction.x);
  return { lat: lat * 180 / Math.PI, lon: lon * 180 / Math.PI };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function negate(a: Vec3): Vec3 {
  return { x: -a.x, y: -a.y, z: -a.z };
}

/** The 3D direction a step goes in: +u, -u, +v or -v of the face. */
function stepVector(face: number, direction: StepDirection): Vec3 {
  const axes = FACE_AXES[face]!;
  switch (direction) {
    case 0: return axes.u;
    case 1: return negate(axes.u);
    case 2: return axes.v;
    case 3: return negate(axes.v);
  }
}

function sameVector(a: Vec3, b: Vec3): boolean {
  return dot(a, b) > 0.5;
}

/** How leaving a face through one edge lands on the neighbouring face. */
interface EdgeCrossing {
  /** The neighbouring face. */
  face: number;
  /** Whether the index along the edge runs the other way on the neighbouring face. */
  reversed: boolean;
  /** Whether the index along the edge is the neighbouring face's i (otherwise its j). */
  alongIsI: boolean;
  /** Whether the edge cells of the neighbouring face lie at its far end (index N-1) rather than index 0. */
  acrossIsFar: boolean;
}

const EDGE_CROSSINGS: readonly (readonly EdgeCrossing[])[] = FACE_AXES.map((axes, face) => {
  return ([0, 1, 2, 3] as const).map((direction): EdgeCrossing => {
    const outward = stepVector(face, direction);
    const target = FACE_AXES.findIndex(other => sameVector(other.normal, outward));
    const targetAxes = FACE_AXES[target]!;
    // The in-plane axis of this face that runs along the shared edge.
    const along = direction < 2 ? axes.v : axes.u;
    const alongIsI = Math.abs(dot(targetAxes.u, along)) > 0.5;
    const alongAxis = alongIsI ? targetAxes.u : targetAxes.v;
    // The neighbouring face's edge that touches this face is the one facing this face's normal.
    const back = [targetAxes.u, negate(targetAxes.u), targetAxes.v, negate(targetAxes.v)]
      .findIndex(vector => sameVector(vector, axes.normal));
    return {
      acrossIsFar: back % 2 === 0,
      alongIsI,
      face: target,
      reversed: dot(alongAxis, along) < 0,
    };
  });
});

const STEP_DELTAS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Solid angle of the spherical triangle `a b c` (unit vectors). */
function triangleSolidAngle(a: Vec3, b: Vec3, c: Vec3): number {
  const triple = Math.abs(dot(a, cross(b, c)));
  return 2 * Math.atan2(triple, 1 + dot(a, b) + dot(b, c) + dot(c, a));
}

export class CubeSphereGrid {
  readonly cellCount: number;
  readonly cellsPerFace: number;
  /** Cells per face edge (N). */
  readonly resolution: number;
  private areas: Float64Array | null = null;
  private directions: Float32Array | null = null;
  private neighbors: Int32Array | null = null;

  constructor(resolution: number) {
    if (!Number.isInteger(resolution) || resolution < 2)
      throw new RangeError(`Grid resolution must be an integer of at least 2, got ${resolution}`);
    this.resolution = resolution;
    this.cellsPerFace = resolution * resolution;
    this.cellCount = this.cellsPerFace * FACE_COUNT;
  }

  /** Area of a cell on the unit sphere. Cells differ by at most a factor of about 1.41 (the equal-angle projection). */
  cellArea(cell: number): number {
    this.areas ??= this.computeFaceAreas();
    return this.areas[cell % this.cellsPerFace]!;
  }

  /** The unit direction of the centre of a cell. */
  cellDirection(cell: number): Vec3 {
    const n = this.resolution;
    return faceDirection(this.cellFace(cell), (this.cellI(cell) + 0.5) / n, (this.cellJ(cell) + 0.5) / n);
  }

  cellFace(cell: number): number {
    return Math.floor(cell / this.cellsPerFace);
  }

  cellI(cell: number): number {
    return (cell % this.cellsPerFace) % this.resolution;
  }

  cellIndex(face: number, i: number, j: number): number {
    return face * this.cellsPerFace + j * this.resolution + i;
  }

  cellJ(cell: number): number {
    return Math.floor((cell % this.cellsPerFace) / this.resolution);
  }

  /** The cell containing a direction (need not be unit length). */
  directionToCell(direction: Vec3): number {
    const { face, s, t } = directionToFaceCoords(direction);
    const n = this.resolution;
    const i = Math.min(n - 1, Math.max(0, Math.floor(s * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
    return this.cellIndex(face, i, j);
  }

  /**
   * The unit direction of every cell centre, three floats per cell (x, y, z), built once and shared:
   * far cheaper than calling `cellDirection` per cell.
   */
  directionTable(): Float32Array {
    this.directions ??= this.computeDirections();
    return this.directions;
  }

  /**
   * The four edge neighbours of every cell, in the order +u, -u, +v, -v, four ints per cell, built
   * once and shared: the fast way to walk the grid.
   */
  neighborTable(): Int32Array {
    this.neighbors ??= this.computeNeighbors();
    return this.neighbors;
  }

  /** The cells sharing an edge with this one, in the order +u, -u, +v, -v. */
  neighbors4(cell: number): [number, number, number, number] {
    return [this.neighbor(cell, 0), this.neighbor(cell, 1), this.neighbor(cell, 2), this.neighbor(cell, 3)];
  }

  /**
   * The cells sharing an edge or a corner with this one: eight, or seven where
   * three faces meet at a cube corner and one diagonal cell does not exist.
   */
  neighbors8(cell: number): number[] {
    const edge = this.neighbors4(cell);
    // A diagonal cell touches two of the four edge neighbours; counting that
    // also covers the diagonals that cross a cube edge, where the axes turn.
    const touches = new Map<number, number>();
    for (const side of edge) {
      for (const other of this.neighbors4(side))
        touches.set(other, (touches.get(other) ?? 0) + 1);
    }
    const result: number[] = [...edge];
    for (const [other, count] of touches) {
      if (count >= 2 && other !== cell && !edge.includes(other))
        result.push(other);
    }
    return result;
  }

  /** The neighbour one step away, crossing to the next face over a cube edge. */
  neighbor(cell: number, direction: StepDirection): number {
    const n = this.resolution;
    const face = this.cellFace(cell);
    const i = this.cellI(cell);
    const j = this.cellJ(cell);
    const [di, dj] = STEP_DELTAS[direction]!;
    const ni = i + di;
    const nj = j + dj;
    if (ni >= 0 && ni < n && nj >= 0 && nj < n)
      return this.cellIndex(face, ni, nj);
    const crossing = EDGE_CROSSINGS[face]![direction]!;
    const along = direction < 2 ? j : i;
    const alongOnTarget = crossing.reversed ? n - 1 - along : along;
    const across = crossing.acrossIsFar ? n - 1 : 0;
    return crossing.alongIsI
      ? this.cellIndex(crossing.face, alongOnTarget, across)
      : this.cellIndex(crossing.face, across, alongOnTarget);
  }

  /**
   * The value of a per-cell layer at a direction, bilinearly interpolated
   * between cell centres, across face edges included.
   */
  sample(values: ArrayLike<number>, direction: Vec3): number {
    const { face, s, t } = directionToFaceCoords(direction);
    const n = this.resolution;
    const x = s * n - 0.5;
    const y = t * n - 0.5;
    const i0 = Math.floor(x);
    const j0 = Math.floor(y);
    const fx = x - i0;
    const fy = y - j0;
    const bottom = this.valueAt(values, face, i0, j0) * (1 - fx) + this.valueAt(values, face, i0 + 1, j0) * fx;
    const top = this.valueAt(values, face, i0, j0 + 1) * (1 - fx) + this.valueAt(values, face, i0 + 1, j0 + 1) * fx;
    return bottom * (1 - fy) + top * fy;
  }

  /** A layer's value at cell `(i, j)` of a face, with `i` and `j` allowed one cell outside the face. */
  valueAt(values: ArrayLike<number>, face: number, i: number, j: number): number {
    const n = this.resolution;
    const iOut = i < 0 || i >= n;
    const jOut = j < 0 || j >= n;
    if (!iOut && !jOut)
      return values[this.cellIndex(face, i, j)]!;
    // Past a cube corner no cell exists; the nearest edge neighbour stands in.
    const inside = this.cellIndex(face, Math.min(n - 1, Math.max(0, i)), Math.min(n - 1, Math.max(0, j)));
    if (iOut)
      return values[this.neighbor(inside, i < 0 ? 1 : 0)]!;
    return values[this.neighbor(inside, j < 0 ? 3 : 2)]!;
  }

  private computeDirections(): Float32Array {
    const n = this.resolution;
    const table = new Float32Array(this.cellCount * 3);
    const tangents = new Float64Array(n);
    for (let k = 0; k < n; k++)
      tangents[k] = Math.tan(((k + 0.5) / n - 0.5) * QUARTER_TURN);
    for (let face = 0; face < FACE_COUNT; face++) {
      const axes = FACE_AXES[face]!;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const a = tangents[i]!;
          const b = tangents[j]!;
          const x = axes.normal.x + a * axes.u.x + b * axes.v.x;
          const y = axes.normal.y + a * axes.u.y + b * axes.v.y;
          const z = axes.normal.z + a * axes.u.z + b * axes.v.z;
          const length = Math.hypot(x, y, z);
          const at = this.cellIndex(face, i, j) * 3;
          table[at] = x / length;
          table[at + 1] = y / length;
          table[at + 2] = z / length;
        }
      }
    }
    return table;
  }

  private computeNeighbors(): Int32Array {
    const n = this.resolution;
    const table = new Int32Array(this.cellCount * 4);
    for (let face = 0; face < FACE_COUNT; face++) {
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const cell = this.cellIndex(face, i, j);
          const at = cell * 4;
          // Inside the face a neighbour is plain arithmetic; only the edges cross to another face.
          table[at] = i + 1 < n ? cell + 1 : this.neighbor(cell, 0);
          table[at + 1] = i > 0 ? cell - 1 : this.neighbor(cell, 1);
          table[at + 2] = j + 1 < n ? cell + n : this.neighbor(cell, 2);
          table[at + 3] = j > 0 ? cell - n : this.neighbor(cell, 3);
        }
      }
    }
    return table;
  }

  private computeFaceAreas(): Float64Array {
    const n = this.resolution;
    const areas = new Float64Array(this.cellsPerFace);
    // Every face is the same up to rotation, so face 4 stands for all.
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const p00 = faceDirection(4, i / n, j / n);
        const p10 = faceDirection(4, (i + 1) / n, j / n);
        const p11 = faceDirection(4, (i + 1) / n, (j + 1) / n);
        const p01 = faceDirection(4, i / n, (j + 1) / n);
        areas[j * n + i] = triangleSolidAngle(p00, p10, p11) + triangleSolidAngle(p00, p11, p01);
      }
    }
    return areas;
  }
}
