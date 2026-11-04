import type { CubeSphereGrid, Vec3 } from '@/planet/grid';

import { directionToLatLon, FACE_NAMES } from '@/planet/grid';

export interface Readout {
  cell: number;
  face: string;
  lat: number;
  lon: number;
}

/** What is under a surface point: its latitude, longitude, face and cell. */
export function readoutAt(grid: CubeSphereGrid, direction: Vec3): Readout {
  const cell = grid.directionToCell(direction);
  const { lat, lon } = directionToLatLon(direction);
  return { cell, face: FACE_NAMES[grid.cellFace(cell)]!, lat, lon };
}

/** The readout as text, with the hemisphere spelled out so no meaning rides on a sign alone. */
export function formatReadout(grid: CubeSphereGrid, readout: Readout): string {
  const lat = `${Math.abs(readout.lat).toFixed(1)}° ${readout.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(readout.lon).toFixed(1)}° ${readout.lon >= 0 ? 'E' : 'W'}`;
  return `Lat ${lat} · Lon ${lon} · Face ${readout.face} (${grid.cellI(readout.cell)}, ${grid.cellJ(readout.cell)}) · Cell ${readout.cell}`;
}
