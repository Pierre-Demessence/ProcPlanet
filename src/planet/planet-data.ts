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

/** Special ground and water cover, the value of the `surface` layer. */
export const SURFACE_NONE = 0;
/** Land that stays below freezing all year over a large connected area. */
export const SURFACE_ICE_SHEET = 1;
/** Perennial ice on cold land in a small area, such as a mountain top. */
export const SURFACE_GLACIER = 2;
/** Sea cells that freeze over. */
export const SURFACE_SEA_ICE = 3;
/** Flat, wet, unfrozen land. */
export const SURFACE_WETLAND = 4;
/** The bed of a closed lake in a dry climate. */
export const SURFACE_SALT_FLAT = 5;

/** The type of every per-cell layer. Stages add their layers here and to `LAYER_NAMES`. */
export interface PlanetLayers {
  /** Biome of the cell (`BIOME_*` in `biomes.ts`); `BIOME_NONE` until the biome stage has classified it. */
  biome: Uint8Array;
  /** Boundary type of the cell (`BOUNDARY_*`); `BOUNDARY_NONE` away from plate boundaries. */
  boundary: Uint8Array;
  /** Distance in metres to the nearest plate boundary cell. */
  boundaryDistance: Float32Array;
  /** Age of the ocean floor in millions of years; 0 on continental crust. */
  crustAge: Float32Array;
  /** `CRUST_OCEANIC` or `CRUST_CONTINENTAL`. */
  crust: Uint8Array;
  /**
   * Water that leaves the cell downstream, in cubic metres per second: the runoff of the cell and of
   * everything that drains through it. On land only (0 in the sea). A lake's cells all hold what the
   * lake passes on through its outlet, 0 for a closed lake.
   */
  discharge: Float32Array;
  /**
   * Water that drains through each cell, in square metres: the cell's own area plus everything that
   * flows into it. On land only (0 in the sea). A lake's cells all hold the lake's total, own area
   * and inflow.
   */
  drainageArea: Float32Array;
  /** Height above sea level in metres; negative under water. Under a lake it is the ground, not the water. */
  elevation: Float32Array;
  /** Id (from 1) of the lake covering the cell, 0 when there is none. Ids index `PlanetData.lakes`. */
  lake: Uint32Array;
  /** Plate id of the cell. */
  plate: Uint8Array;
  /** Water the ground sheds instead of keeping, in millimetres a year: the yearly rain minus what evaporates. On land only (0 in the sea). */
  runoff: Float32Array;
  /** Special ground and water cover (`SURFACE_*`); `SURFACE_NONE` elsewhere. */
  surface: Uint8Array;
  /**
   * The edge neighbour a land cell drains to, always strictly lower. -1 for sea cells, for the cells of
   * a lake (they drain through the lake's outlet) and for the cell where the water of a planet without ocean ends.
   */
  receiver: Int32Array;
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
  'receiver',
  'drainageArea',
  'lake',
  'runoff',
  'discharge',
  'surface',
  'biome',
];

/** A lake: a depression the water fills up to its spill height, `level`. */
export interface Lake {
  /** The id in the `lake` layer, from 1. */
  id: number;
  /** Surface of the lake in square metres: the area of its cells. */
  area: number;
  /** Height of the water surface in metres above sea level: where the lake spills over its rim. */
  level: number;
  /** The land cell just outside the lake over which it spills, where the water carries on downstream; -1 for a lake without outlet. */
  outlet: number;
  /**
   * Whether the lake keeps its water: it has no outlet (`outlet` is -1) because it never had one or
   * because evaporation over its surface beats what flows in.
   */
  closed: boolean;
}

/** The generated planet: one typed array per layer, one value per grid cell. */
export interface PlanetData {
  readonly grid: CubeSphereGrid;
  readonly layers: PlanetLayers;
  /** The lakes in id order: the lake with id `k` is `lakes[k - 1]`. */
  lakes: Lake[];
}

export function createPlanetData(grid: CubeSphereGrid): PlanetData {
  const count = grid.cellCount;
  return {
    grid,
    lakes: [],
    layers: {
      biome: new Uint8Array(count),
      boundary: new Uint8Array(count),
      boundaryDistance: new Float32Array(count),
      crust: new Uint8Array(count),
      crustAge: new Float32Array(count),
      discharge: new Float32Array(count),
      drainageArea: new Float32Array(count),
      elevation: new Float32Array(count),
      lake: new Uint32Array(count),
      plate: new Uint8Array(count),
      precipitationDecember: new Float32Array(count),
      precipitationJune: new Float32Array(count),
      receiver: new Int32Array(count),
      runoff: new Float32Array(count),
      surface: new Uint8Array(count),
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

/** One hash over every layer and the lakes table: equal exactly when the planets are byte-identical. */
export function hashPlanetLayers(layers: PlanetLayers, lakes: readonly Lake[]): string {
  const parts = LAYER_NAMES.map(name => `${name}:${hashLayer(layers[name])}`);
  parts.push(`lakes:${hashLayer(new TextEncoder().encode(JSON.stringify(lakes)))}`);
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
