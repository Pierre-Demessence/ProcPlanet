import type { CubeSphereGrid, Vec3 } from '@/planet/grid';
import type { PlanetLayers } from '@/planet/planet-data';

import { directionToLatLon, FACE_NAMES } from '@/planet/grid';
import { BOUNDARY_NONE, CRUST_CONTINENTAL, UNASSIGNED_PLATE } from '@/planet/planet-data';
import { BOUNDARY_STYLES } from '@/render/palettes';

/** The layer values under a point, for the layers the planet has so far. */
export interface ReadoutValues {
  boundary?: number;
  crust?: number;
  /** Metres above (or, negative, below) sea level. */
  elevation?: number;
  plate?: number;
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
  if (layers.plate)
    values.plate = layers.plate[cell];
  if (layers.crust)
    values.crust = layers.crust[cell];
  if (layers.boundary)
    values.boundary = layers.boundary[cell];
  return { cell, face: FACE_NAMES[grid.cellFace(cell)]!, lat, lon, values };
}

/** The layer values as words, so no meaning rests on a colour. */
function formatValues(values: ReadoutValues): string[] {
  const parts: string[] = [];
  if (values.elevation !== undefined) {
    const metres = Math.round(values.elevation);
    parts.push(metres >= 0 ? `Elevation ${metres} m` : `Depth ${-metres} m`);
  }
  if (values.plate !== undefined && values.plate !== UNASSIGNED_PLATE)
    parts.push(`Plate ${values.plate}`);
  if (values.crust !== undefined)
    parts.push(values.crust === CRUST_CONTINENTAL ? 'Continental crust' : 'Oceanic crust');
  if (values.boundary !== undefined && values.boundary !== BOUNDARY_NONE)
    parts.push(`Boundary: ${BOUNDARY_STYLES.find(style => style.type === values.boundary)?.name ?? 'unknown'}`);
  return parts;
}

/** The readout as text, with the hemisphere spelled out so no meaning rides on a sign alone. */
export function formatReadout(grid: CubeSphereGrid, readout: Readout): string {
  const lat = `${Math.abs(readout.lat).toFixed(1)}° ${readout.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(readout.lon).toFixed(1)}° ${readout.lon >= 0 ? 'E' : 'W'}`;
  const place = `Lat ${lat} · Lon ${lon} · Face ${readout.face} (${grid.cellI(readout.cell)}, ${grid.cellJ(readout.cell)}) · Cell ${readout.cell}`;
  return [place, ...formatValues(readout.values)].join(' · ');
}
