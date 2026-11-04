import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from './grid';
import { GridTransfer } from './grid-transfer';

const fine = new CubeSphereGrid(32);
const coarse = new CubeSphereGrid(8);

describe('grid transfer', () => {
  it('copies values between equal grids', () => {
    const same = new GridTransfer(fine, fine);
    const values = Float32Array.from({ length: fine.cellCount }, (_, cell) => Math.sin(cell));
    expect(same.identity).toBe(true);
    expect(same.up(same.down(values))).toEqual(values);
  });

  it('averages fine cells into the coarse cell that contains them, and keeps a constant constant', () => {
    const transfer = new GridTransfer(fine, coarse);
    expect(transfer.identity).toBe(false);
    for (const value of transfer.down(new Float32Array(fine.cellCount).fill(7)))
      expect(value).toBeCloseTo(7, 9);
    // One fine cell of a coarse cell's 16: its share of the area-weighted mean.
    const values = new Float32Array(fine.cellCount);
    values[fine.cellIndex(2, 5, 6)] = 16;
    const target = coarse.cellIndex(2, 1, 1);
    const down = transfer.down(values);
    expect(down[target]).toBeGreaterThan(0.8);
    expect(down[target]).toBeLessThan(1.2);
    expect(down.reduce((count, value, cell) => count + (cell !== target && value !== 0 ? 1 : 0), 0)).toBe(0);
  });

  it('interpolates a smooth field to the fine grid within a small error, across face edges too', () => {
    const transfer = new GridTransfer(fine, coarse);
    const smooth = (cell: number, grid: CubeSphereGrid): number => {
      const d = grid.cellDirection(cell);
      return d.x + 0.5 * d.y - 0.3 * d.z;
    };
    const coarseValues = Float32Array.from({ length: coarse.cellCount }, (_, cell) => smooth(cell, coarse));
    const up = transfer.up(coarseValues);
    let worst = 0;
    for (let cell = 0; cell < fine.cellCount; cell++)
      worst = Math.max(worst, Math.abs(up[cell]! - smooth(cell, fine)));
    expect(worst).toBeLessThan(0.05);
  });

  it('refuses a coarse grid finer than the fine one', () => {
    expect(() => new GridTransfer(coarse, fine)).toThrow(RangeError);
  });
});
