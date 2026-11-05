import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from '../pipeline';
import type { PlanetData } from '../planet-data';

import { BIOME_ICE, BIOME_LAKE, BIOME_MANGROVE, BIOME_MARSH, BIOME_NONE, BIOME_OCEAN, BIOME_SALT_FLAT, BIOME_SEA_ICE, BIOME_TROPICAL_RAINFOREST, BIOMES, STARTER_BIOMES } from '../biomes';
import { generatePlanet, runPipeline } from '../pipeline';
import { copyLayers, LAYER_NAMES, SURFACE_NONE, SURFACE_WETLAND } from '../planet-data';
import { stageRng } from '../rng';
import { normalizeSettings } from '../settings';
import { biomesStage } from './biomes';

const SEEDS = Array.from({ length: 20 }, (_, k) => k + 1);

const annualTemperature = (data: PlanetData, cell: number): number => (data.layers.temperatureJune[cell]! + data.layers.temperatureDecember[cell]!) / 2;

// Twenty planets at default settings but a coarser grid, to keep the test quick: the climate and the
// biome rules do not depend on the resolution.
let generated: PlanetData[] | null = null;
const planets = (): PlanetData[] => generated ??= SEEDS.map(seed => generatePlanet({ resolution: 64, seed }));

describe('biomes of generated planets (AC10)', () => {
  it('shows every starter biome somewhere across 20 seeds', () => {
    const seen = new Set<number>();
    for (const data of planets()) {
      for (const id of data.layers.biome)
        seen.add(id);
    }
    const missing = STARTER_BIOMES.filter(id => !seen.has(id)).map(id => BIOMES.find(biome => biome.id === id)?.name);
    expect(missing).toEqual([]);
  }, 60_000);

  it('gives no tropical rainforest a yearly mean under 18 degrees, and no ice an above-freezing one', () => {
    for (const [index, data] of planets().entries()) {
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const biome = data.layers.biome[cell]!;
        if (biome === BIOME_TROPICAL_RAINFOREST)
          expect(annualTemperature(data, cell), `seed ${SEEDS[index]}, cell ${cell}`).toBeGreaterThanOrEqual(18);
        else if (biome === BIOME_ICE)
          expect(annualTemperature(data, cell), `seed ${SEEDS[index]}, cell ${cell}`).toBeLessThanOrEqual(0);
      }
    }
  });

  it('classifies every cell, the sea as ocean or sea ice and the land as something else', () => {
    const known = new Set(BIOMES.map(biome => biome.id));
    for (const [index, data] of planets().entries()) {
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const biome = data.layers.biome[cell]!;
        const where = `seed ${SEEDS[index]}, cell ${cell}`;
        expect(biome, where).not.toBe(BIOME_NONE);
        expect(known.has(biome), where).toBe(true);
        const sea = biome === BIOME_OCEAN || biome === BIOME_SEA_ICE;
        expect(sea, where).toBe(data.layers.elevation[cell]! < 0);
      }
    }
  });

  it('follows the special ground: lakes, salt flats, ice, wetlands and sea ice', () => {
    for (const [index, data] of planets().entries()) {
      const { biome, lake, surface } = data.layers;
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const where = `seed ${SEEDS[index]}, cell ${cell}`;
        if (lake[cell] !== 0)
          expect([BIOME_LAKE, BIOME_SALT_FLAT], where).toContain(biome[cell]);
        if (surface[cell] === SURFACE_WETLAND)
          expect([BIOME_MARSH, BIOME_MANGROVE], where).toContain(biome[cell]);
        if (biome[cell] === BIOME_MARSH || biome[cell] === BIOME_MANGROVE)
          expect(surface[cell], where).toBe(SURFACE_WETLAND);
        if (biome[cell] === BIOME_ICE)
          expect(surface[cell], where).not.toBe(SURFACE_NONE);
        if (biome[cell] === BIOME_SEA_ICE)
          expect(data.layers.elevation[cell]!, where).toBeLessThan(0);
      }
    }
  });

  it('puts mangroves on warm coasts only', () => {
    for (const [index, data] of planets().entries()) {
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        if (data.layers.biome[cell] !== BIOME_MANGROVE)
          continue;
        expect(annualTemperature(data, cell), `seed ${SEEDS[index]}, cell ${cell}`).toBeGreaterThanOrEqual(20);
        expect(data.layers.elevation[cell]!, `seed ${SEEDS[index]}, cell ${cell}`).toBeLessThan(100);
      }
    }
  });
});

describe('the biome stage', () => {
  it('is the last stage and fills the planet in face by face while it runs', () => {
    const events: PipelineEvent[] = [];
    const data = runPipeline({ resolution: 32, seed: 3 }, event => events.push(event));
    const stages = events.filter(event => event.type === 'stage-start');
    expect(stages.at(-1)).toMatchObject({ label: 'Biomes', stage: 'biomes' });
    const snapshots = events.filter((event): event is Extract<PipelineEvent, { type: 'snapshot' }> => event.type === 'snapshot' && event.stage === 'biomes');
    expect(snapshots).toHaveLength(6);
    const unset = snapshots.map(snapshot => snapshot.layers.biome!.filter(id => id === BIOME_NONE).length);
    for (let k = 1; k < unset.length; k++)
      expect(unset[k]!).toBeLessThan(unset[k - 1]!);
    expect(unset.at(-1)).toBe(0);
    expect(snapshots.at(-1)!.layers.biome).toEqual(data.layers.biome);
  });

  it('changes no layer other than the biomes, and gives the same biomes when run again', () => {
    const data = runPipeline({ resolution: 32, seed: 5 });
    const others = LAYER_NAMES.filter(name => name !== 'biome');
    const before = copyLayers(data, others);
    const biomes = data.layers.biome.slice();
    biomesStage.run(data, { progress: () => {}, rng: stageRng(5, 'biomes'), settings: normalizeSettings({ resolution: 32, seed: 5 }), snapshot: () => {} });
    for (const name of others)
      expect(data.layers[name], name).toEqual(before[name]);
    expect(data.layers.biome).toEqual(biomes);
    expect(biomes.some(id => id !== BIOME_NONE)).toBe(true);
  });

  it('copes with a planet without land and one without ocean', () => {
    const water = generatePlanet({ oceanCoverage: 100, resolution: 32, seed: 1 });
    expect(water.layers.biome.every(id => id === BIOME_OCEAN || id === BIOME_SEA_ICE)).toBe(true);
    const land = generatePlanet({ oceanCoverage: 0, resolution: 32, seed: 1 });
    expect(land.layers.biome.every(id => id !== BIOME_OCEAN && id !== BIOME_SEA_ICE && id !== BIOME_NONE)).toBe(true);
  });
});
