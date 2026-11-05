import type { CubeSphereGrid, Vec3 } from '@/planet/grid';
import type { PlanetLayers } from '@/planet/planet-data';

import { BIOME_NONE, biomeName } from '@/planet/biomes';
import { directionToLatLon, FACE_NAMES } from '@/planet/grid';
import { BOUNDARY_NONE, CRUST_CONTINENTAL, SURFACE_GLACIER, SURFACE_ICE_SHEET, SURFACE_NONE, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, SURFACE_WETLAND, UNASSIGNED_PLATE } from '@/planet/planet-data';
import { RIVER_MIN_DISCHARGE } from '@/planet/rivers';
import { BOUNDARY_STYLES } from '@/render/palettes';

/** The layer values under a point, for the layers the planet has so far. */
export interface ReadoutValues {
  /** The biome id (`BIOME_*`). */
  biome?: number;
  boundary?: number;
  crust?: number;
  /** Cubic metres per second leaving the cell downstream; 0 in the sea. */
  discharge?: number;
  /** Square metres that drain through the cell; 0 in the sea. */
  drainageArea?: number;
  /** Metres above (or, negative, below) sea level. */
  elevation?: number;
  /** Id of the lake over the cell; 0 when there is none. */
  lake?: number;
  plate?: number;
  /** Special ground and water cover (`SURFACE_*`). */
  surface?: number;
  /** Millimetres per month. */
  precipitation?: Seasonal<number>;
  /** Degrees Celsius. */
  temperature?: Seasonal<number>;
  wind?: Seasonal<WindVector>;
}

/** A value in each of the two seasons: around the June and the December solstice. */
export interface Seasonal<T> {
  december: T;
  june: T;
}

/** A wind as its eastward and northward speeds, in m/s. */
export interface WindVector {
  east: number;
  north: number;
}

export interface Readout {
  cell: number;
  face: string;
  lat: number;
  lon: number;
  values: ReadoutValues;
}

/** What is under a surface point: its latitude, longitude, face and cell, and the values of the layers given. */
export function readoutAt(grid: CubeSphereGrid, direction: Vec3, layers: Partial<PlanetLayers> = {}): Readout {
  const cell = grid.directionToCell(direction);
  const { lat, lon } = directionToLatLon(direction);
  const values: ReadoutValues = {};
  if (layers.elevation)
    values.elevation = layers.elevation[cell];
  if (layers.biome)
    values.biome = layers.biome[cell];
  if (layers.drainageArea)
    values.drainageArea = layers.drainageArea[cell];
  if (layers.lake)
    values.lake = layers.lake[cell];
  if (layers.discharge)
    values.discharge = layers.discharge[cell];
  if (layers.surface)
    values.surface = layers.surface[cell];
  if (layers.plate)
    values.plate = layers.plate[cell];
  if (layers.crust)
    values.crust = layers.crust[cell];
  if (layers.boundary)
    values.boundary = layers.boundary[cell];
  if (layers.temperatureJune && layers.temperatureDecember)
    values.temperature = { december: layers.temperatureDecember[cell]!, june: layers.temperatureJune[cell]! };
  if (layers.precipitationJune && layers.precipitationDecember)
    values.precipitation = { december: layers.precipitationDecember[cell]!, june: layers.precipitationJune[cell]! };
  if (layers.windEastJune && layers.windNorthJune && layers.windEastDecember && layers.windNorthDecember) {
    values.wind = {
      december: { east: layers.windEastDecember[cell]!, north: layers.windNorthDecember[cell]! },
      june: { east: layers.windEastJune[cell]!, north: layers.windNorthJune[cell]! },
    };
  }
  return { cell, face: FACE_NAMES[grid.cellFace(cell)]!, lat, lon, values };
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Winds slower than this, in m/s, are called calm. */
const CALM = 0.3;

/** A wind in words: its speed and the compass point it comes from. */
export function describeWind(wind: WindVector): string {
  const speed = Math.hypot(wind.east, wind.north);
  if (speed < CALM)
    return 'calm';
  // The bearing the air is going to, clockwise from north; the wind is named for where it comes from.
  const towards = Math.atan2(wind.east, wind.north) * 180 / Math.PI;
  const point = COMPASS[Math.round(((towards + 180) % 360 + 360) % 360 / 45) % 8]!;
  return `${speed.toFixed(1)} m/s from the ${point}`;
}

/** An area in square metres as words, in square kilometres to two significant figures. */
function formatArea(squareMetres: number): string {
  const km2 = squareMetres / 1e6;
  const rounded = km2 >= 100 ? Number(km2.toPrecision(2)) : Math.round(km2);
  return `${rounded.toLocaleString('en-US')} km²`;
}

const SURFACE_NAMES: Readonly<Record<number, string>> = {
  [SURFACE_GLACIER]: 'Glacier',
  [SURFACE_ICE_SHEET]: 'Ice sheet',
  [SURFACE_SALT_FLAT]: 'Salt flat',
  [SURFACE_SEA_ICE]: 'Sea ice',
  [SURFACE_WETLAND]: 'Wetland',
};

/** A discharge in cubic metres per second as words, to two significant figures. */
function formatDischarge(discharge: number): string {
  return `${Number(discharge.toPrecision(2)).toLocaleString('en-US')} m³/s`;
}

/** The layer values as words, so no meaning rests on a colour. */
function formatValues(values: ReadoutValues): string[] {
  const parts: string[] = [];
  if (values.elevation !== undefined) {
    const metres = Math.round(values.elevation);
    parts.push(metres >= 0 ? `Elevation ${metres} m` : `Depth ${-metres} m`);
  }
  if (values.biome !== undefined && values.biome !== BIOME_NONE)
    parts.push(`Biome: ${biomeName(values.biome)}`);
  if (values.plate !== undefined && values.plate !== UNASSIGNED_PLATE)
    parts.push(`Plate ${values.plate}`);
  if (values.crust !== undefined)
    parts.push(values.crust === CRUST_CONTINENTAL ? 'Continental crust' : 'Oceanic crust');
  if (values.boundary !== undefined && values.boundary !== BOUNDARY_NONE)
    parts.push(`Boundary: ${BOUNDARY_STYLES.find(style => style.type === values.boundary)?.name ?? 'unknown'}`);
  if (values.temperature) {
    const { december, june } = values.temperature;
    parts.push(`Temperature ${june.toFixed(1)} °C in June, ${december.toFixed(1)} °C in December (mean ${((june + december) / 2).toFixed(1)} °C)`);
  }
  if (values.precipitation) {
    const { december, june } = values.precipitation;
    parts.push(`Precipitation ${Math.round(june)} mm/month in June, ${Math.round(december)} in December (${Math.round((june + december) * 6)} mm a year)`);
  }
  if (values.lake !== undefined && values.lake > 0)
    parts.push('Under a lake');
  if (values.surface !== undefined && values.surface !== SURFACE_NONE && values.surface in SURFACE_NAMES)
    parts.push(SURFACE_NAMES[values.surface]!);
  if (values.discharge !== undefined && values.discharge >= RIVER_MIN_DISCHARGE && (values.lake ?? 0) === 0)
    parts.push(`River carrying ${formatDischarge(values.discharge)}`);
  if (values.drainageArea !== undefined && values.drainageArea > 0)
    parts.push(`Drains ${formatArea(values.drainageArea)}`);
  if (values.wind)
    parts.push(`Wind ${describeWind(values.wind.june)} in June, ${describeWind(values.wind.december)} in December`);
  return parts;
}

/** The readout as text, with the hemisphere spelled out so no meaning rides on a sign alone. */
export function formatReadout(grid: CubeSphereGrid, readout: Readout): string {
  const lat = `${Math.abs(readout.lat).toFixed(1)}° ${readout.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(readout.lon).toFixed(1)}° ${readout.lon >= 0 ? 'E' : 'W'}`;
  const place = `Lat ${lat} · Lon ${lon} · Face ${readout.face} (${grid.cellI(readout.cell)}, ${grid.cellJ(readout.cell)}) · Cell ${readout.cell}`;
  return [place, ...formatValues(readout.values)].join(' · ');
}
