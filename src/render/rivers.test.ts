import { describe, expect, it } from 'vitest';

import { crossingPoint } from '@/planet/crossing';
import { generatePlanet } from '@/planet/pipeline';
import { RIVER_MIN_DISCHARGE, riverSegments } from '@/planet/rivers';

import { buildRiverRibbons, riverPolyline, riverWidth } from './rivers';

describe('river lines', () => {
  const seed = 11;
  const data = generatePlanet({ resolution: 64, seed });
  const segments = riverSegments(data.layers);

  it('pass through the crossing point of each cell and its receiver, from one cell centre to the next', () => {
    expect(segments.length).toBeGreaterThan(20);
    for (const segment of segments) {
      const [from, middle, to] = riverPolyline(data.grid, seed, segment);
      expect(from).toEqual(data.grid.cellDirection(segment.cell));
      expect(to).toEqual(data.grid.cellDirection(segment.receiver));
      expect(middle).toEqual(crossingPoint(data.grid, seed, segment.cell, segment.receiver));
      // The same point whichever side asks, so a river and the cell it meets agree.
      expect(middle).toEqual(crossingPoint(data.grid, seed, segment.receiver, segment.cell));
    }
  });

  it('join up: a receiver that carries a river starts the next polyline at the point the last one ended', () => {
    const byCell = new Map(segments.map(segment => [segment.cell, segment]));
    let joined = 0;
    for (const segment of segments) {
      const next = byCell.get(segment.receiver);
      if (!next)
        continue;
      joined++;
      expect(riverPolyline(data.grid, seed, segment)[2]).toEqual(riverPolyline(data.grid, seed, next)[0]);
    }
    expect(joined).toBeGreaterThan(0);
  });

  it('widen with discharge, within limits', () => {
    expect(riverWidth(RIVER_MIN_DISCHARGE)).toBeGreaterThan(0);
    expect(riverWidth(RIVER_MIN_DISCHARGE * 10)).toBeGreaterThan(riverWidth(RIVER_MIN_DISCHARGE));
    expect(riverWidth(RIVER_MIN_DISCHARGE * 100)).toBeGreaterThan(riverWidth(RIVER_MIN_DISCHARGE * 10));
    expect(riverWidth(1e12)).toBeLessThan(0.02);
    expect(riverWidth(0)).toBe(riverWidth(RIVER_MIN_DISCHARGE));
  });

  it('build four triangles per segment, just above the unit sphere', () => {
    const triangles = buildRiverRibbons(data.grid, seed, segments, data.layers.discharge, 0.002);
    expect(triangles).toHaveLength(segments.length * 4 * 9);
    for (let vertex = 0; vertex < triangles.length; vertex += 3)
      expect(Math.hypot(triangles[vertex]!, triangles[vertex + 1]!, triangles[vertex + 2]!)).toBeCloseTo(1.002, 5);
  });
});
