import type { CubeSphereGrid } from './grid';

import { FACE_COUNT } from './grid';

/**
 * Moves per-cell values between a grid and a coarser one with the same face
 * layout: area-weighted means going down, bilinear interpolation going up. For
 * work that is too slow on the full grid and whose result is smooth anyway.
 * Between two equal grids both directions copy the values.
 */
export class GridTransfer {
  readonly coarse: CubeSphereGrid;
  readonly fine: CubeSphereGrid;
  /** Whether the two grids are the same size. */
  readonly identity: boolean;
  /** For each fine cell, the coarse cell that contains it. */
  private readonly coarseOf: Int32Array;
  /** Bilinear weights per fine column or row: the coarse index before the fine cell's centre and the share of the one after. */
  private readonly lower: Int32Array;
  private readonly share: Float64Array;
  private readonly weights: Float64Array;

  constructor(fine: CubeSphereGrid, coarse: CubeSphereGrid) {
    if (coarse.resolution > fine.resolution)
      throw new RangeError('The coarse grid cannot be finer than the fine one.');
    this.fine = fine;
    this.coarse = coarse;
    this.identity = fine.resolution === coarse.resolution;
    const n = fine.resolution;
    const nc = coarse.resolution;
    this.coarseOf = new Int32Array(fine.cellCount);
    this.weights = new Float64Array(fine.cellCount);
    for (let cell = 0; cell < fine.cellCount; cell++) {
      const ci = Math.floor(fine.cellI(cell) * nc / n);
      const cj = Math.floor(fine.cellJ(cell) * nc / n);
      this.coarseOf[cell] = coarse.cellIndex(fine.cellFace(cell), ci, cj);
      this.weights[cell] = fine.cellArea(cell);
    }
    this.lower = new Int32Array(n);
    this.share = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const at = (k + 0.5) * nc / n - 0.5;
      const below = Math.floor(at);
      this.lower[k] = below;
      this.share[k] = at - below;
    }
  }

  /** The area-weighted mean of the fine values in each coarse cell. */
  down(values: ArrayLike<number>): Float64Array {
    const count = this.coarse.cellCount;
    const sums = new Float64Array(count);
    const areas = new Float64Array(count);
    for (let cell = 0; cell < this.fine.cellCount; cell++) {
      const target = this.coarseOf[cell]!;
      const weight = this.weights[cell]!;
      sums[target] = sums[target]! + values[cell]! * weight;
      areas[target] = areas[target]! + weight;
    }
    for (let k = 0; k < count; k++)
      sums[k] = sums[k]! / areas[k]!;
    return sums;
  }

  /** Coarse values interpolated to every fine cell centre, across face edges too. */
  up(values: ArrayLike<number>): Float32Array {
    const { coarse, fine } = this;
    const n = fine.resolution;
    const nc = coarse.resolution;
    const result = new Float32Array(fine.cellCount);
    if (this.identity) {
      for (let k = 0; k < result.length; k++)
        result[k] = values[k]!;
      return result;
    }
    for (let face = 0; face < FACE_COUNT; face++) {
      for (let j = 0; j < n; j++) {
        const j0 = this.lower[j]!;
        const fy = this.share[j]!;
        const rowInside = j0 >= 0 && j0 + 1 < nc;
        for (let i = 0; i < n; i++) {
          const i0 = this.lower[i]!;
          const fx = this.share[i]!;
          let a: number;
          let b: number;
          let c: number;
          let d: number;
          if (rowInside && i0 >= 0 && i0 + 1 < nc) {
            const base = coarse.cellIndex(face, i0, j0);
            a = values[base]!;
            b = values[base + 1]!;
            c = values[base + nc]!;
            d = values[base + nc + 1]!;
          }
          else {
            a = coarse.valueAt(values, face, i0, j0);
            b = coarse.valueAt(values, face, i0 + 1, j0);
            c = coarse.valueAt(values, face, i0, j0 + 1);
            d = coarse.valueAt(values, face, i0 + 1, j0 + 1);
          }
          result[fine.cellIndex(face, i, j)] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
        }
      }
    }
    return result;
  }
}
