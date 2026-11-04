import type { CubeSphereGrid } from './grid';

import { hashLayer } from './hash';

/** Plate id of a cell no plate has claimed yet, seen while the plates grow. */
export const UNASSIGNED_PLATE = 255;

/** Crust under a cell. */
export const CRUST_OCEANIC = 0;
export const CRUST_CONTINENTAL = 1;

/** What happens along a plate boundary, the value of the `boundary` layer. */
export const BOUNDARY_NONE = 0;
/** Continent meets continent: a wide mountain belt. */
export const BOUNDARY_COLLISION = 1;
/** Ocean dives under a continent: a coastal range with volcanoes and a trench offshore. */
export const BOUNDARY_SUBDUCTION = 2;
/** Ocean dives under ocean: a volcanic island arc and a trench. */
export const BOUNDARY_ISLAND_ARC = 3;
/** Oceanic plates separate: a mid-ocean ridge. */
export const BOUNDARY_RIDGE = 4;
/** A continent splits: a rift valley. */
export const BOUNDARY_RIFT = 5;
/** Plates slide past each other: a fault with little relief. */
export const BOUNDARY_TRANSFORM = 6;

/** The type of every per-cell layer. Stages add their layers here and to `LAYER_NAMES`. */
export interface PlanetLayers {
  /** Boundary type of the cell (`BOUNDARY_*`); `BOUNDARY_NONE` away from plate boundaries. */
  boundary: Uint8Array;
  /** Distance in metres to the nearest plate boundary cell. */
  boundaryDistance: Float32Array;
  /** Age of the ocean floor in millions of years; 0 on continental crust. */
  crustAge: Float32Array;
  /** `CRUST_OCEANIC` or `CRUST_CONTINENTAL`. */
  crust: Uint8Array;
  /** Height above sea level in metres; negative under water. */
  elevation: Float32Array;
  /** Plate id of the cell. */
  plate: Uint8Array;
  /** Precipitation in millimetres per month, averaged over the season around the June and the December solstice. */
  precipitationDecember: Float32Array;
  precipitationJune: Float32Array;
  /** Surface air temperature in degrees Celsius, averaged over the season around the June and the December solstice. */
  temperatureDecember: Float32Array;
  temperatureJune: Float32Array;
  /** Height in metres the tectonics add (mountains, volcanoes) or take away (trenches, rifts). */
  uplift: Float32Array;
  /** Speed of the cell's plate towards the east and the north, in centimetres per year. */
  velocityEast: Float32Array;
  velocityNorth: Float32Array;
  /** How volcanic the cell is, 0 (not at all) to 1. */
  volcanism: Float32Array;
  /** Surface wind towards the east and the north in metres per second, in each season. */
  windEastDecember: Float32Array;
  windEastJune: Float32Array;
  windNorthDecember: Float32Array;
  windNorthJune: Float32Array;
}

export type LayerName = keyof PlanetLayers;

export const LAYER_NAMES: readonly LayerName[] = [
  'elevation',
  'plate',
  'crust',
  'boundary',
  'boundaryDistance',
  'uplift',
  'volcanism',
  'crustAge',
  'velocityEast',
  'velocityNorth',
  'temperatureJune',
  'temperatureDecember',
  'precipitationJune',
  'precipitationDecember',
  'windEastJune',
  'windNorthJune',
  'windEastDecember',
  'windNorthDecember',
];

/** The generated planet: one typed array per layer, one value per grid cell. */
export interface PlanetData {
  readonly grid: CubeSphereGrid;
  readonly layers: PlanetLayers;
}

export function createPlanetData(grid: CubeSphereGrid): PlanetData {
  const count = grid.cellCount;
  return {
    grid,
    layers: {
      boundary: new Uint8Array(count),
      boundaryDistance: new Float32Array(count),
      crust: new Uint8Array(count),
      crustAge: new Float32Array(count),
      elevation: new Float32Array(count),
      plate: new Uint8Array(count),
      precipitationDecember: new Float32Array(count),
      precipitationJune: new Float32Array(count),
      temperatureDecember: new Float32Array(count),
      temperatureJune: new Float32Array(count),
      uplift: new Float32Array(count),
      velocityEast: new Float32Array(count),
      velocityNorth: new Float32Array(count),
      volcanism: new Float32Array(count),
      windEastDecember: new Float32Array(count),
      windEastJune: new Float32Array(count),
      windNorthDecember: new Float32Array(count),
      windNorthJune: new Float32Array(count),
    },
  };
}

/** Copies of the named layers, so a snapshot stays as it was while the stage keeps working. */
export function copyLayers(data: PlanetData, names: readonly LayerName[]): Partial<PlanetLayers> {
  const copy: Record<string, ArrayBufferView> = {};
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
