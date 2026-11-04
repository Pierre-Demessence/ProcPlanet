import { describe, expect, it } from 'vitest';

import type { PlanetLayers } from '@/planet/planet-data';

import { CubeSphereGrid } from '@/planet/grid';
import { BOUNDARY_ISLAND_ARC, UNASSIGNED_PLATE } from '@/planet/planet-data';

import { formatReadout, readoutAt } from './readout';

const grid = new CubeSphereGrid(32);

describe('readout', () => {
  it('names latitude, longitude, face and cell of a point', () => {
    const readout = readoutAt(grid, { x: 0, y: 1, z: 0 });
    expect(readout.face).toBe('+Y');
    expect(readout.lat).toBeCloseTo(90, 6);
    expect(grid.cellFace(readout.cell)).toBe(2);
  });

  it('spells out the hemispheres', () => {
    const south = formatReadout(grid, readoutAt(grid, { x: 1, y: -0.5, z: 0.2 }));
    expect(south).toMatch(/Lat \d+\.\d° S/);
    expect(south).toMatch(/Lon \d+\.\d° [EW]/);
    expect(south).toMatch(/Face [+-][XYZ]/);
    expect(south).toMatch(/Cell \d+/);
    expect(formatReadout(grid, readoutAt(grid, { x: 1, y: 0.5, z: -0.2 }))).toMatch(/° N · Lon \d+\.\d° E/);
  });
});

describe('readout values', () => {
  const count = grid.cellCount;
  const here = { x: 0.3, y: 0.4, z: 0.8 };
  const cell = grid.directionToCell(here);

  function layers(overrides: Partial<PlanetLayers> = {}): Partial<PlanetLayers> {
    return {
      boundary: new Uint8Array(count),
      crust: new Uint8Array(count).fill(1),
      elevation: new Float32Array(count).fill(1234.4),
      plate: new Uint8Array(count).fill(7),
      ...overrides,
    };
  }

  it('names elevation, plate and crust in words', () => {
    const text = formatReadout(grid, readoutAt(grid, here, layers()));
    expect(text).toContain('Elevation 1234 m');
    expect(text).toContain('Plate 7');
    expect(text).toContain('Continental crust');
    expect(text).not.toContain('Boundary');
  });

  it('says depth under water, oceanic crust, and the boundary type by name', () => {
    const boundary = new Uint8Array(count);
    boundary[cell] = BOUNDARY_ISLAND_ARC;
    const text = formatReadout(grid, readoutAt(grid, here, layers({
      boundary,
      crust: new Uint8Array(count),
      elevation: new Float32Array(count).fill(-3500),
    })));
    expect(text).toContain('Depth 3500 m');
    expect(text).toContain('Oceanic crust');
    expect(text).toContain('Boundary: Island arc');
  });

  it('leaves out layers the planet does not have yet, and unclaimed plates', () => {
    const text = formatReadout(grid, readoutAt(grid, here, { plate: new Uint8Array(count).fill(UNASSIGNED_PLATE) }));
    expect(text).not.toContain('Plate');
    expect(text).not.toContain('Elevation');
    expect(formatReadout(grid, readoutAt(grid, here))).toMatch(/Cell \d+$/);
  });
});
