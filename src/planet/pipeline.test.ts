import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from './pipeline';
import type { PlanetLayers } from './planet-data';

import { generatePlanet, runPipeline, STAGES } from './pipeline';
import { BOUNDARY_COLLISION, BOUNDARY_ISLAND_ARC, BOUNDARY_NONE, BOUNDARY_RIDGE, BOUNDARY_RIFT, BOUNDARY_TRANSFORM, CRUST_OCEANIC, hashPlanetLayers, LAYER_NAMES, oceanCoverageOf, UNASSIGNED_PLATE } from './planet-data';

const SEEDS = [1, 2, 3, 12345, 0xFFFFFFFF];

function small(seed: number, oceanCoverage = 70): Parameters<typeof generatePlanet>[0] {
  return { oceanCoverage, resolution: 32, seed };
}

describe('determinism (AC2)', () => {
  it('gives byte-identical data, layer by layer, for the same seed and settings', () => {
    for (const seed of SEEDS) {
      const a = generatePlanet(small(seed));
      const b = generatePlanet(small(seed));
      for (const name of LAYER_NAMES)
        expect(new Uint8Array(a.layers[name].buffer)).toEqual(new Uint8Array(b.layers[name].buffer));
      expect(hashPlanetLayers(a.layers, a.lakes)).toBe(hashPlanetLayers(b.layers, b.lakes));
      expect(a.lakes).toEqual(b.lakes);
    }
  });

  it('gives another planet for another seed or another setting', () => {
    const hashOf = (settings: Parameters<typeof generatePlanet>[0]): string => {
      const data = generatePlanet(settings);
      return hashPlanetLayers(data.layers, data.lakes);
    };
    const hashes = new Set(SEEDS.map(seed => hashOf(small(seed))));
    expect(hashes.size).toBe(SEEDS.length);
    expect(hashOf(small(1, 60))).not.toBe(hashOf(small(1, 70)));
  });

  it('does not depend on whether anyone listens to the events', () => {
    const events: PipelineEvent[] = [];
    const watched = runPipeline(small(7), event => events.push(event));
    expect(events.length).toBeGreaterThan(0);
    const silent = generatePlanet(small(7));
    expect(hashPlanetLayers(watched.layers, watched.lakes)).toBe(hashPlanetLayers(silent.layers, silent.lakes));
  });

  it('clamps settings it is given', () => {
    const data = generatePlanet({ oceanCoverage: 900, resolution: 1, seed: 1 });
    expect(data.grid.resolution).toBe(16);
    expect(oceanCoverageOf(data)).toBe(100);
  });
});

describe('ocean coverage (AC6)', () => {
  it('lands within one percentage point of the setting for several seeds, 0% and 100% included', () => {
    for (const seed of SEEDS) {
      for (const coverage of [0, 1, 20, 50, 70, 99, 100]) {
        const data = generatePlanet(small(seed, coverage));
        expect(Math.abs(oceanCoverageOf(data) - coverage)).toBeLessThan(1);
      }
    }
  });

  it('is exact at the extremes', () => {
    const allLand = generatePlanet(small(4, 0));
    expect(Math.min(...allLand.layers.elevation)).toBeGreaterThanOrEqual(0);
    const allSea = generatePlanet(small(4, 100));
    expect(Math.max(...allSea.layers.elevation)).toBeLessThan(0);
  });

  it('keeps every value finite and within the relief range, at the poles too', () => {
    for (const coverage of [0, 50, 100]) {
      for (const metres of generatePlanet(small(9, coverage)).layers.elevation) {
        expect(Number.isFinite(metres)).toBe(true);
        expect(metres).toBeLessThanOrEqual(10_000);
        expect(metres).toBeGreaterThanOrEqual(-11_000);
      }
    }
  });
});

describe('events', () => {
  function collect(): PipelineEvent[] {
    const events: PipelineEvent[] = [];
    runPipeline(small(5), event => events.push(event));
    return events;
  }

  it('run in order: each stage starts, reports snapshots and progress, and the run ends with done', () => {
    const events = collect();
    expect(events[0]).toMatchObject({ count: STAGES.length, index: 0, stage: 'plates', type: 'stage-start' });
    expect(events.filter(event => event.type === 'stage-start').map(event => event.stage)).toEqual(['plates', 'relief', 'climate', 'erosion', 'climate', 'water', 'biomes']);
    expect(events.at(-1)?.type).toBe('done');
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    const startAt = events.findIndex(event => event.type === 'stage-start');
    const firstSnapshot = events.findIndex(event => event.type === 'snapshot');
    expect(firstSnapshot).toBeGreaterThan(startAt);
  });

  it('report progress that never goes back and ends at 1', () => {
    const fractions = collect().flatMap(event => event.type === 'progress' ? [event.fraction] : []);
    expect(fractions.length).toBeGreaterThan(1);
    for (let k = 1; k < fractions.length; k++)
      expect(fractions[k]).toBeGreaterThanOrEqual(fractions[k - 1]!);
    expect(fractions.at(-1)).toBe(1);
  });

  it('give snapshots that are copies, the last one equal to the final layer', () => {
    const events = collect();
    const done = events.at(-1) as { layers: PlanetLayers; type: 'done' };
    const snapshots = events.flatMap(event => event.type === 'snapshot' && event.layers.elevation ? [event.layers.elevation] : []);
    expect(snapshots.length).toBeGreaterThan(1);
    expect(snapshots.every(layer => layer.buffer !== done.layers.elevation.buffer)).toBe(true);
    expect(snapshots[0]).not.toEqual(snapshots.at(-1));
    expect(snapshots.at(-1)).toEqual(done.layers.elevation);
  });

  it('show the plates growing, then the tectonic layers, before the relief begins', () => {
    const events = collect();
    const plateSnapshots = events.flatMap(event => event.type === 'snapshot' && event.stage === 'plates' ? [event.layers] : []);
    expect(plateSnapshots.length).toBeGreaterThan(3);
    // The first one is blank, the last one complete.
    expect(plateSnapshots[0]!.plate!.every(id => id === UNASSIGNED_PLATE)).toBe(true);
    expect(plateSnapshots.at(-1)!.plate!.includes(UNASSIGNED_PLATE)).toBe(false);
    expect(plateSnapshots.at(-1)!.boundary).toBeDefined();
    const firstRelief = events.findIndex(event => event.type === 'snapshot' && event.stage === 'relief');
    const lastPlates = events.findLastIndex(event => event.type === 'snapshot' && event.stage === 'plates');
    expect(lastPlates).toBeLessThan(firstRelief);
  });

  it('show the mountains rising in the relief stage', () => {
    const elevations = collect().flatMap(event => event.type === 'snapshot' && event.layers.elevation ? [event.layers.elevation] : []);
    expect(elevations.length).toBeGreaterThanOrEqual(4);
    const peak = (layer: Float32Array): number => layer.reduce((max, value) => Math.max(max, value), -Infinity);
    expect(peak(elevations.at(-1)!)).toBeGreaterThan(peak(elevations[0]!) + 1000);
  });
});

describe('climate events', () => {
  it('show the rain filling in during the climate stage, ending on the final precipitation', () => {
    const events: PipelineEvent[] = [];
    const data = runPipeline(small(5), event => events.push(event));
    const rain = events.flatMap(event => event.type === 'snapshot' && event.stage === 'climate' && event.layers.precipitationJune ? [event.layers.precipitationJune] : []);
    expect(rain.length).toBeGreaterThanOrEqual(5);
    const total = (layer: Float32Array): number => layer.reduce((sum, value) => sum + value, 0);
    expect(total(rain[0]!)).toBe(0);
    expect(total(rain.at(-2)!)).toBeGreaterThan(0);
    expect(rain.at(-1)).toEqual(data.layers.precipitationJune);
  });
});

describe('tectonic layers', () => {
  it('give finite values, at the poles and under extreme settings too', () => {
    const settingsList = [
      { continentFragmentation: 0, oceanCoverage: 0, plateCount: 2 },
      { continentFragmentation: 1, oceanCoverage: 100, plateCount: 40 },
      { continentFragmentation: 1, mountainHeight: 2, oceanCoverage: 50, plateCount: 40 },
      { continentFragmentation: 0.5, mountainHeight: 0.25, oceanCoverage: 70, plateCount: 14 },
    ];
    for (const settings of settingsList) {
      const data = generatePlanet({ ...settings, resolution: 32, seed: 3 });
      for (const name of LAYER_NAMES)
        expect(data.layers[name].every(Number.isFinite), `${name} for ${JSON.stringify(settings)}`).toBe(true);
    }
  });

  it('use every plate asked for and leave no cell unclaimed', () => {
    for (const plateCount of [2, 14, 40]) {
      const { plate } = generatePlanet({ plateCount, resolution: 32, seed: 5 }).layers;
      expect(new Set(plate).size).toBe(plateCount);
    }
  });

  it('show most boundary types across the seeds', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      for (const type of generatePlanet(small(seed)).layers.boundary)
        seen.add(type);
    }
    // Subduction at a coast needs a coast on a boundary, which is rarer than the others.
    for (const type of [BOUNDARY_NONE, BOUNDARY_COLLISION, BOUNDARY_ISLAND_ARC, BOUNDARY_RIDGE, BOUNDARY_RIFT, BOUNDARY_TRANSFORM])
      expect(seen.has(type), `type ${type}`).toBe(true);
  });

  it('keep land mostly low, with a thin share of high mountains (sanity band)', () => {
    for (const seed of SEEDS) {
      const { elevation } = generatePlanet({ resolution: 64, seed }).layers;
      const land = elevation.filter(metres => metres >= 0);
      const high = land.filter(metres => metres > 3000).length / land.length;
      const mid = land.filter(metres => metres > 1000).length / land.length;
      expect(high, `seed ${seed}`).toBeLessThan(0.2);
      expect(mid, `seed ${seed}`).toBeGreaterThan(0.03);
      expect(mid, `seed ${seed}`).toBeLessThan(0.6);
    }
  });

  it('keep snow-capped heights to a few percent of the land at default settings', () => {
    for (const seed of [1, 2, 3]) {
      const { grid, layers } = generatePlanet({ resolution: 128, seed });
      let land = 0;
      let high = 0;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        if (layers.elevation[cell]! < 0)
          continue;
        land += grid.cellArea(cell);
        if (layers.elevation[cell]! >= 3500)
          high += grid.cellArea(cell);
      }
      expect(high / land, `seed ${seed}`).toBeLessThan(0.04);
    }
  });

  it('keep the plains of a planet without ocean low', () => {
    for (const seed of [1, 2, 3]) {
      const { elevation } = generatePlanet({ oceanCoverage: 0, resolution: 64, seed }).layers;
      expect(elevation.filter(metres => metres >= 1000).length / elevation.length, `seed ${seed}`).toBeLessThan(0.3);
    }
  });

  it('age the ocean floor without jumps between neighbouring cells', () => {
    for (const seed of [1, 2, 3]) {
      const { grid, layers } = generatePlanet({ resolution: 128, seed });
      const neighbors = grid.neighborTable();
      let jump = 0;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        for (let k = 0; k < 4; k++) {
          const next = neighbors[cell * 4 + k]!;
          if (layers.crust[cell] === CRUST_OCEANIC && layers.crust[next] === CRUST_OCEANIC)
            jump = Math.max(jump, Math.abs(layers.crustAge[cell]! - layers.crustAge[next]!));
        }
      }
      // About the age of one cell's width of slow spreading; where the nearest ridge changed, ages jumped by 100 million years and more.
      expect(jump, `seed ${seed}`).toBeLessThan(40);
    }
  });
});
