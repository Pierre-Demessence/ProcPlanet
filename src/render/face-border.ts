import type { CubeSphereGrid } from '@/planet/grid';

/**
 * One face of a per-cell layer as a data texture's texels: N × N cells inside a
 * one-texel border. Each border texel holds the value of the cell across the
 * face edge, so linear filtering at the edge blends the same two cells whichever
 * face draws it and no seam shows. Corner texels, which have no cell, average
 * their two border neighbours. Rows run along v, columns along u.
 */
export function buildBorderedFace(grid: CubeSphereGrid, face: number, values: ArrayLike<number>): Float32Array {
  const n = grid.resolution;
  const side = n + 2;
  const texels = new Float32Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const rowOutside = row === 0 || row === side - 1;
      const colOutside = col === 0 || col === side - 1;
      if (rowOutside && colOutside)
        continue;
      // Cell coordinates may be one past the face on one axis; `valueAt` crosses the edge.
      texels[row * side + col] = grid.valueAt(values, face, col - 1, row - 1);
    }
  }
  const last = side - 1;
  const corners = [
    [0, 1, side],
    [last, last - 1, 2 * side - 1],
    [last * side, last * side + 1, (last - 1) * side],
    [side * side - 1, side * side - 2, last * side - 1],
  ] as const;
  for (const [corner, a, b] of corners)
    texels[corner] = (texels[a]! + texels[b]!) / 2;
  return texels;
}
