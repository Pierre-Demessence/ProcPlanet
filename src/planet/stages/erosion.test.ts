import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from '../pipeline';
import type { PlanetData } from '../planet-data';

import { generatePlanet, runPipeline } from '../pipeline';
import { oceanCoverageOf } from '../planet-data';

const SEEDS = [1, 2, 3, 4, 5, 6];
const COVERAGES = [0, 30, 70, 100];
const RADIUS_M = 6_371_000;

function planets(): { coverage: number; data: PlanetData; seed: number }[] {
  const list: { coverage: number; data: PlanetData; seed: number }[] = [];
  for (const seed of SEEDS) {
    for (const coverage of COVERAGES)
      list.push({ coverage, data: generatePlanet({ oceanCoverage: coverage, resolution: 32, seed }), seed });
  }
  return list;
}

/** Where the water of a cell ends up: the sea, or the closed lake (no outlet) it runs into. */
function endOf(data: PlanetData, start: number): { lake: number } | { sea: true } {
  const { layers, lakes } = data;
  let cell = start;
  for (let steps = 0; steps <= data.grid.cellCount; steps++) {
    if (layers.elevation[cell]! < 0)
      return { sea: true };
    const id = layers.lake[cell]!;
    if (id > 0) {
      const { outlet } = lakes[id - 1]!;
      if (outlet < 0)
        return { lake: id };
      cell = outlet;
      continue;
    }
    const next = layers.receiver[cell]!;
    if (next < 0)
      throw new Error(`cell ${cell} drains nowhere`);
    cell = next;
  }
  throw new Error(`the water of cell ${start} goes round in a circle`);
}

describe('drainage of generated planets (AC9)', () => {
  const all = planets();

  it('sends every land cell outside a lake to an edge neighbour that is strictly lower, in the stored values', () => {
    for (const { coverage, data, seed } of all) {
      const { grid, layers } = data;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        const next = layers.receiver[cell]!;
        if (layers.elevation[cell]! < 0 || layers.lake[cell] !== 0) {
          expect(next, `seed ${seed}, ${coverage}% ocean, cell ${cell}`).toBe(-1);
          continue;
        }
        expect(grid.neighbors4(cell), `seed ${seed}, ${coverage}% ocean, cell ${cell}`).toContain(next);
        expect(layers.elevation[next]!, `seed ${seed}, ${coverage}% ocean, cell ${cell}`).toBeLessThan(layers.elevation[cell]!);
      }
    }
  });

  it('puts every lake cell under its lake level, with a land outlet beside the lake or none', () => {
    for (const { data, seed } of all) {
      const { grid, lakes, layers } = data;
      lakes.forEach((lake, index) => {
        expect(lake.id).toBe(index + 1);
        expect(lake.area).toBeGreaterThan(0);
        if (lake.outlet >= 0) {
          expect(layers.elevation[lake.outlet]!, `seed ${seed}`).toBeGreaterThanOrEqual(lake.level);
          expect(layers.lake[lake.outlet], `seed ${seed}`).toBe(0);
          expect(grid.neighbors4(lake.outlet).some(cell => layers.lake[cell] === lake.id), `seed ${seed}`).toBe(true);
        }
      });
      for (let cell = 0; cell < grid.cellCount; cell++) {
        const id = layers.lake[cell]!;
        if (id === 0)
          continue;
        expect(id).toBeLessThanOrEqual(lakes.length);
        expect(layers.elevation[cell]!, `seed ${seed}, cell ${cell}`).toBeLessThanOrEqual(lakes[id - 1]!.level);
        expect(layers.elevation[cell]!).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('ends every chain of outlets in the sea or in a closed lake, and only in the lake on a planet without ocean', () => {
    for (const { coverage, data, seed } of all) {
      expect(data.lakes.every(lake => lake.closed === (lake.outlet < 0)), `seed ${seed}, ${coverage}% ocean`).toBe(true);
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const end = endOf(data, cell);
        if ('sea' in end)
          expect(coverage, `seed ${seed}, cell ${cell}`).toBeGreaterThan(0);
        else
          expect(data.lakes[end.lake - 1]!.closed, `seed ${seed}, ${coverage}% ocean, cell ${cell}`).toBe(true);
      }
    }
  });

  it('collects all the land at the river mouths and the lakes without outlet', () => {
    for (const { coverage, data, seed } of all) {
      const { grid, layers, lakes } = data;
      let land = 0;
      let collected = 0;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        if (layers.elevation[cell]! < 0) {
          // The sea drains nothing.
          expect(layers.drainageArea[cell]).toBe(0);
          continue;
        }
        land += grid.cellArea(cell) * RADIUS_M ** 2;
        const next = layers.receiver[cell]!;
        if (next >= 0 && layers.elevation[next]! < 0)
          collected += layers.drainageArea[cell]!;
        // A cell drains at least what flows into it, lakes included.
        if (next >= 0 && layers.elevation[next]! >= 0)
          expect(layers.drainageArea[next]!, `seed ${seed}, cell ${cell}`).toBeGreaterThanOrEqual(layers.drainageArea[cell]! * (1 - 1e-6));
        expect(layers.drainageArea[cell]!).toBeGreaterThan(0);
      }
      // A lake the water stage closed keeps the drainage area it had while it still spilled, so it is also
      // counted in the area of the mouths below it: the sum may exceed the land, but never fall short of it.
      for (const lake of lakes) {
        if (lake.outlet < 0)
          collected += layers.drainageArea[layers.lake.indexOf(lake.id)]!;
      }
      if (land === 0)
        expect(lakes).toHaveLength(0);
      else
        expect(collected / land, `seed ${seed}, ${coverage}% ocean`).toBeGreaterThanOrEqual(1 - 1e-4);
    }
  });

  it('hands a lake and its inflow on to the outlet', () => {
    for (const { data } of all) {
      const { layers, lakes } = data;
      for (const lake of lakes) {
        if (lake.outlet < 0)
          continue;
        const total = layers.drainageArea[layers.lake.indexOf(lake.id)]!;
        expect(layers.drainageArea[lake.outlet]!).toBeGreaterThanOrEqual(total * (1 - 1e-6));
      }
    }
  });

  it('has lakes on generated planets', () => {
    const counts = [1, 2, 3].map(seed => generatePlanet({ resolution: 128, seed }).lakes.length);
    expect(counts.every(count => count > 0)).toBe(true);
  });
});

describe('erosion', () => {
  function reliefAndEroded(seed: number): { eroded: Float32Array; events: PipelineEvent[]; relief: Float32Array } {
    const events: PipelineEvent[] = [];
    const data = runPipeline({ resolution: 64, seed }, event => events.push(event));
    const reliefSnapshots = events.flatMap(event => event.type === 'snapshot' && event.stage === 'relief' && event.layers.elevation ? [event.layers.elevation] : []);
    return { eroded: data.layers.elevation, events, relief: reliefSnapshots.at(-1)! };
  }

  it('leaves the sea alone and never sinks land below sea level, so the ocean coverage is kept', () => {
    for (const seed of SEEDS) {
      const { eroded, relief } = reliefAndEroded(seed);
      for (let cell = 0; cell < eroded.length; cell++) {
        if (relief[cell]! < 0)
          expect(eroded[cell], `seed ${seed}`).toBe(relief[cell]);
        else
          expect(eroded[cell]!, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      }
    }
    for (const coverage of [0, 25, 100])
      expect(Math.abs(oceanCoverageOf(generatePlanet({ oceanCoverage: coverage, resolution: 48, seed: 2 })) - coverage)).toBeLessThan(1);
  });

  it('wears the lowlands down and keeps the high ranges', () => {
    const quantile = (values: Float32Array, share: number): number => {
      const land = values.filter(metres => metres >= 0).sort();
      return land[Math.floor(share * (land.length - 1))]!;
    };
    for (const seed of SEEDS) {
      const { eroded, relief } = reliefAndEroded(seed);
      expect(quantile(eroded, 0.5), `seed ${seed}`).toBeLessThan(quantile(relief, 0.5) * 0.9);
      expect(quantile(eroded, 0.99), `seed ${seed}`).toBeGreaterThan(quantile(relief, 0.99) * 0.6);
      expect(Math.max(...eroded), `seed ${seed}`).toBeLessThan(10_000);
    }
  });

  it('shows the valleys being cut in elevation snapshots, ending with the final elevation and drainage area', () => {
    const { events } = reliefAndEroded(3);
    const eroding = events.filter((event): event is Extract<PipelineEvent, { type: 'snapshot' }> => event.type === 'snapshot' && event.stage === 'erosion');
    expect(eroding.length).toBeGreaterThanOrEqual(4);
    const last = eroding.at(-1)!;
    const done = events.at(-1) as Extract<PipelineEvent, { type: 'done' }>;
    expect(last.layers.elevation).toEqual(done.layers.elevation);
    expect(last.layers.drainageArea).toEqual(done.layers.drainageArea);
    expect(eroding[0]!.layers.elevation).not.toEqual(last.layers.elevation);
  });

  it('runs the climate again on the eroded ground', () => {
    const { events } = reliefAndEroded(3);
    const stages = events.filter(event => event.type === 'stage-start');
    expect(stages.map(event => event.label)).toEqual(['Plates', 'Relief', 'Climate', 'Erosion', 'Final climate', 'Water', 'Biomes']);
  });
});
