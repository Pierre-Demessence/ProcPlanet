import { describe, expect, it } from 'vitest';

import type { PlanetLayers } from '@/planet/planet-data';

import { BIOME_ICE, BIOME_TROPICAL_RAINFOREST } from '@/planet/biomes';
import { CubeSphereGrid } from '@/planet/grid';
import { BOUNDARY_ISLAND_ARC, SURFACE_GLACIER, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, UNASSIGNED_PLATE } from '@/planet/planet-data';

import { describeWind, formatReadout, readoutAt } from './readout';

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

describe('climate in the readout (AC11, AC15)', () => {
  const count = grid.cellCount;
  const here = { x: 0.3, y: 0.4, z: 0.8 };
  const fill = (value: number): Float32Array => new Float32Array(count).fill(value);
  const climate: Partial<PlanetLayers> = {
    precipitationDecember: fill(10),
    precipitationJune: fill(60),
    temperatureDecember: fill(-4),
    temperatureJune: fill(16.2),
    windEastDecember: fill(0),
    windEastJune: fill(5),
    windNorthDecember: fill(-3),
    windNorthJune: fill(0),
  };

  it('names temperature, precipitation and wind of both seasons in words and units', () => {
    const text = formatReadout(grid, readoutAt(grid, here, climate));
    expect(text).toContain('Temperature 16.2 °C in June, -4.0 °C in December (mean 6.1 °C)');
    expect(text).toContain('Precipitation 60 mm/month in June, 10 in December (420 mm a year)');
    expect(text).toContain('Wind 5.0 m/s from the west in June, 3.0 m/s from the north in December');
  });

  it('waits for both seasons of a quantity', () => {
    const text = formatReadout(grid, readoutAt(grid, here, { temperatureJune: fill(1) }));
    expect(text).not.toContain('Temperature');
  });

  it('names the compass point the wind comes from, calm included', () => {
    expect(describeWind({ east: 0, north: 4 })).toBe('4.0 m/s from the south');
    expect(describeWind({ east: -3, north: -3 })).toBe('4.2 m/s from the north-east');
    expect(describeWind({ east: 0.1, north: -0.1 })).toBe('calm');
  });
});

describe('drainage in the readout (AC11)', () => {
  const count = grid.cellCount;
  const here = { x: 0.3, y: 0.4, z: 0.8 };

  it('names the area that drains through a land cell and says when it lies under a lake', () => {
    const text = formatReadout(grid, readoutAt(grid, here, {
      drainageArea: new Float32Array(count).fill(1.234e11),
      lake: new Uint32Array(count).fill(2),
    }));
    expect(text).toContain('Drains 120,000 km²');
    expect(text).toContain('Under a lake');
  });

  it('says nothing for the sea', () => {
    const text = formatReadout(grid, readoutAt(grid, here, { drainageArea: new Float32Array(count), lake: new Uint32Array(count) }));
    expect(text).not.toContain('Drains');
    expect(text).not.toContain('lake');
  });
});

describe('water in the readout (AC15)', () => {
  const count = grid.cellCount;
  const here = { x: 0.3, y: 0.4, z: 0.8 };
  const cell = grid.directionToCell(here);

  it('names the kind of ice or salt flat in words', () => {
    for (const [kind, name] of [[SURFACE_GLACIER, 'Glacier'], [SURFACE_SEA_ICE, 'Sea ice'], [SURFACE_SALT_FLAT, 'Salt flat']] as const) {
      const surface = new Uint8Array(count);
      surface[cell] = kind;
      expect(formatReadout(grid, readoutAt(grid, here, { surface }))).toContain(name);
    }
    expect(formatReadout(grid, readoutAt(grid, here, { surface: new Uint8Array(count) }))).not.toMatch(/ice|Glacier|Salt|Wetland/i);
  });

  it('gives the discharge of a river cell, and says nothing for a trickle or a lake', () => {
    const discharge = new Float32Array(count);
    discharge[cell] = 1234;
    expect(formatReadout(grid, readoutAt(grid, here, { discharge }))).toContain('River carrying 1,200 m³/s');
    discharge[cell] = 5;
    expect(formatReadout(grid, readoutAt(grid, here, { discharge }))).not.toContain('River');
    discharge[cell] = 1234;
    expect(formatReadout(grid, readoutAt(grid, here, { discharge, lake: new Uint32Array(count).fill(1) }))).not.toContain('River');
  });
});

describe('biomes in the readout (AC11, AC15)', () => {
  const count = grid.cellCount;
  const here = { x: 0.3, y: 0.4, z: 0.8 };
  const cell = grid.directionToCell(here);

  it('names the biome of the cell in words', () => {
    const biome = new Uint8Array(count);
    biome[cell] = BIOME_TROPICAL_RAINFOREST;
    expect(formatReadout(grid, readoutAt(grid, here, { biome }))).toContain('Biome: Tropical rainforest');
    biome[cell] = BIOME_ICE;
    expect(formatReadout(grid, readoutAt(grid, here, { biome }))).toContain('Biome: Ice sheet or glacier');
  });

  it('says nothing for a cell the biome stage has not reached', () => {
    expect(formatReadout(grid, readoutAt(grid, here, { biome: new Uint8Array(count) }))).not.toContain('Biome');
    expect(formatReadout(grid, readoutAt(grid, here, {}))).not.toContain('Biome');
  });
});
