import type { CubeSphereGrid } from './grid';

import { hashLayer } from './hash';

/** The type of every per-cell layer. Stages add their layers here and to `LAYER_NAMES`. */
export interface PlanetLayers {
  /** Height above sea level in metres; negative under water. */
  elevation: Float32Array;
}

export type LayerName = keyof PlanetLayers;

export const LAYER_NAMES: readonly LayerName[] = ['elevation'];

/** The generated planet: one typed array per layer, one value per grid cell. */
export interface PlanetData {
  readonly grid: CubeSphereGrid;
  readonly layers: PlanetLayers;
}

export function createPlanetData(grid: CubeSphereGrid): PlanetData {
  return { grid, layers: { elevation: new Float32Array(grid.cellCount) } };
}

/** Copies of the named layers, so a snapshot stays as it was while the stage keeps working. */
export function copyLayers(data: PlanetData, names: readonly LayerName[]): Partial<PlanetLayers> {
  const copy: Partial<PlanetLayers> = {};
  for (const name of names)
    copy[name] = data.layers[name].slice();
  return copy;
}

/** One hash over every layer: equal exactly when the planets are byte-identical. */
export function hashPlanetLayers(layers: PlanetLayers): string {
  const parts = LAYER_NAMES.map(name => `${name}:${hashLayer(layers[name])}`);
  return hashLayer(new TextEncoder().encode(parts.join('|')));
}

/** Share of the surface under water, in percent (cells weighted by area). */
export function oceanCoverageOf(data: PlanetData): number {
  const { grid, layers } = data;
  let ocean = 0;
  let total = 0;
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const area = grid.cellArea(cell);
    total += area;
    if (layers.elevation[cell]! < 0)
      ocean += area;
  }
  return total === 0 ? 0 : 100 * ocean / total;
}
