import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from './pipeline';
import type { PlanetLayers } from './planet-data';

import { generatePlanet, runPipeline, STAGES } from './pipeline';
import { hashPlanetLayers, LAYER_NAMES, oceanCoverageOf } from './planet-data';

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
      expect(hashPlanetLayers(a.layers)).toBe(hashPlanetLayers(b.layers));
    }
  });

  it('gives another planet for another seed or another setting', () => {
    const hashes = new Set(SEEDS.map(seed => hashPlanetLayers(generatePlanet(small(seed)).layers)));
    expect(hashes.size).toBe(SEEDS.length);
    expect(hashPlanetLayers(generatePlanet(small(1, 60)).layers)).not.toBe(hashPlanetLayers(generatePlanet(small(1, 70)).layers));
  });

  it('does not depend on whether anyone listens to the events', () => {
    const events: PipelineEvent[] = [];
    const watched = runPipeline(small(7), event => events.push(event));
    expect(events.length).toBeGreaterThan(0);
    expect(hashPlanetLayers(watched.layers)).toBe(hashPlanetLayers(generatePlanet(small(7)).layers));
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
        expect(metres).toBeLessThanOrEqual(6000);
        expect(metres).toBeGreaterThanOrEqual(-5500);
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
    expect(events[0]).toMatchObject({ count: STAGES.length, index: 0, stage: 'relief', type: 'stage-start' });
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
    const snapshots = events.flatMap(event => event.type === 'snapshot' ? [event.layers.elevation!] : []);
    expect(snapshots.length).toBeGreaterThan(1);
    expect(snapshots.every(layer => layer.buffer !== done.layers.elevation.buffer)).toBe(true);
    expect(snapshots[0]).not.toEqual(snapshots.at(-1));
    expect(snapshots.at(-1)).toEqual(done.layers.elevation);
  });
});
