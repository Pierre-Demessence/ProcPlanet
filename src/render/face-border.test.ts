import { describe, expect, it } from 'vitest';

import { CubeSphereGrid, FACE_COUNT } from '@/planet/grid';

import { buildBorderedFace } from './face-border';

const grid = new CubeSphereGrid(32);
const n = grid.resolution;
const side = n + 2;
const values = Float32Array.from({ length: grid.cellCount }, (_, i) => i);

describe('buildBorderedFace', () => {
  it('copies the face\'s own cells inside the border', () => {
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(grid, face, values);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++)
          expect(texels[(j + 1) * side + i + 1]).toBe(values[grid.cellIndex(face, i, j)]);
      }
    }
  });

  it('fills border texels with the neighbouring face\'s cells', () => {
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(grid, face, values);
      for (let k = 0; k < n; k++) {
        expect(texels[(k + 1) * side]).toBe(values[grid.neighbor(grid.cellIndex(face, 0, k), 1)]);
        expect(texels[(k + 1) * side + side - 1]).toBe(values[grid.neighbor(grid.cellIndex(face, n - 1, k), 0)]);
        expect(texels[k + 1]).toBe(values[grid.neighbor(grid.cellIndex(face, k, 0), 3)]);
        expect(texels[(side - 1) * side + k + 1]).toBe(values[grid.neighbor(grid.cellIndex(face, k, n - 1), 2)]);
      }
    }
  });

  it('gives both faces at an edge the same two cells to blend', () => {
    // Across an edge, one face's border texel is the other face's edge cell.
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(grid, face, values);
      for (let k = 0; k < n; k++) {
        const across = grid.neighbor(grid.cellIndex(face, n - 1, k), 0);
        const other = buildBorderedFace(grid, grid.cellFace(across), values);
        expect(other[(grid.cellJ(across) + 1) * side + grid.cellI(across) + 1]).toBe(texels[(k + 1) * side + side - 1]);
      }
    }
  });

  it('averages the two border neighbours at the corners', () => {
    const texels = buildBorderedFace(grid, 0, values);
    expect(texels[0]).toBe((texels[1]! + texels[side]!) / 2);
    expect(texels[side * side - 1]).toBe((texels[side * side - 2]! + texels[(side - 1) * side - 1]!) / 2);
    expect(Number.isFinite(texels[side - 1])).toBe(true);
    expect(Number.isFinite(texels[(side - 1) * side])).toBe(true);
  });
});
