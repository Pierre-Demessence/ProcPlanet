import { describe, expect, it } from 'vitest';

import { CubeSphereGrid } from '@/planet/grid';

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
