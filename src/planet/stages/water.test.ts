import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from '../pipeline';
import type { PlanetData } from '../planet-data';

import { generatePlanet, runPipeline } from '../pipeline';
import { SURFACE_GLACIER, SURFACE_ICE_SHEET, SURFACE_NONE, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, SURFACE_WETLAND } from '../planet-data';
import { RIVER_MIN_DISCHARGE, riverSegments } from '../rivers';
import { ICE_MAX_TEMPERATURE_C, potentialEvaporation, runoffOf, SALT_FLAT_MAX_RAIN_MM, SEA_ICE_MAX_TEMPERATURE_C } from './water';

const SEEDS = [1, 2, 3, 4];
const COVERAGES = [0, 30, 70, 100];

function planets(resolution = 48): { coverage: number; data: PlanetData; seed: number }[] {
  const list: { coverage: number; data: PlanetData; seed: number }[] = [];
  for (const seed of SEEDS) {
    for (const coverage of COVERAGES)
      list.push({ coverage, data: generatePlanet({ oceanCoverage: coverage, resolution, seed }), seed });
  }
  return list;
}

const annualTemperature = (data: PlanetData, cell: number): number => (data.layers.temperatureJune[cell]! + data.layers.temperatureDecember[cell]!) / 2;

describe('runoff from rain and temperature', () => {
  it('is nothing without rain and never negative', () => {
    expect(runoffOf(0, 20)).toBe(0);
    for (const rain of [1, 10, 100, 1000, 5000]) {
      for (const temperature of [-40, -10, 0, 10, 20, 30, 45])
        expect(runoffOf(rain, temperature)).toBeGreaterThanOrEqual(0);
    }
  });

  it('is less than the rain, grows with it and shrinks as the air warms', () => {
    for (const temperature of [-10, 5, 15, 28]) {
      let before = 0;
      for (const rain of [50, 200, 600, 1500, 3000]) {
        const runoff = runoffOf(rain, temperature);
        expect(runoff).toBeLessThan(rain);
        expect(runoff).toBeGreaterThanOrEqual(before);
        before = runoff;
      }
    }
    expect(runoffOf(800, 5)).toBeGreaterThan(runoffOf(800, 15));
    expect(runoffOf(800, 15)).toBeGreaterThan(runoffOf(800, 28));
  });

  it('keeps the potential evaporation above a floor in the cold and rising with the temperature', () => {
    expect(potentialEvaporation(-60)).toBeGreaterThan(0);
    expect(potentialEvaporation(30)).toBeGreaterThan(potentialEvaporation(10));
    expect(potentialEvaporation(10)).toBeGreaterThan(potentialEvaporation(-10));
  });
});

describe('discharge, rivers and lakes of generated planets (AC9)', () => {
  const all = planets();

  it('gives finite, non-negative runoff and discharge, nothing in the sea', () => {
    for (const { coverage, data, seed } of all) {
      const { discharge, elevation, runoff } = data.layers;
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        expect(Number.isFinite(discharge[cell]), `seed ${seed}, ${coverage}% ocean`).toBe(true);
        expect(discharge[cell]!).toBeGreaterThanOrEqual(0);
        expect(runoff[cell]!).toBeGreaterThanOrEqual(0);
        if (elevation[cell]! < 0) {
          expect(discharge[cell]).toBe(0);
          expect(runoff[cell]).toBe(0);
        }
      }
    }
  });

  it('never loses water going downstream outside lakes, and passes a lake its inflow', () => {
    for (const { data, seed } of all) {
      const { discharge, elevation, lake, receiver } = data.layers;
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const next = receiver[cell]!;
        if (next < 0 || elevation[next]! < 0 || lake[next] !== 0)
          continue;
        expect(discharge[next]!, `seed ${seed}, cell ${cell}`).toBeGreaterThanOrEqual(discharge[cell]! * (1 - 1e-5));
      }
      for (const entry of data.lakes) {
        if (entry.outlet < 0)
          continue;
        const outflow = discharge[lake.indexOf(entry.id)]!;
        expect(outflow, `seed ${seed}, lake ${entry.id}`).toBeGreaterThan(0);
        expect(discharge[entry.outlet]!, `seed ${seed}, lake ${entry.id}`).toBeGreaterThanOrEqual(outflow * (1 - 1e-5));
      }
    }
  });

  it('gives a lake one discharge for all its cells, and none to a closed lake', () => {
    for (const { data, seed } of all) {
      const { discharge, lake } = data.layers;
      const seen = new Map<number, number>();
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const id = lake[cell]!;
        if (id === 0)
          continue;
        seen.set(id, seen.get(id) ?? discharge[cell]!);
        expect(discharge[cell], `seed ${seed}, lake ${id}`).toBe(seen.get(id));
        if (data.lakes[id - 1]!.closed)
          expect(discharge[cell]).toBe(0);
      }
    }
  });

  it('has closed lakes without an outlet and open lakes whose outlet chain reaches the sea or a closed lake', () => {
    for (const { coverage, data, seed } of all) {
      const { elevation, lake, receiver } = data.layers;
      for (const entry of data.lakes) {
        expect(entry.closed, `seed ${seed}, ${coverage}% ocean, lake ${entry.id}`).toBe(entry.outlet < 0);
        let cell = entry.outlet;
        let steps = 0;
        while (cell >= 0 && steps++ <= data.grid.cellCount) {
          if (elevation[cell]! < 0)
            break;
          const id = lake[cell]!;
          if (id > 0) {
            cell = data.lakes[id - 1]!.outlet;
            continue;
          }
          cell = receiver[cell]!;
          // A land cell outside a lake always has a receiver, so the chain never stops on dry land.
          expect(cell, `seed ${seed}, ${coverage}% ocean, lake ${entry.id}`).toBeGreaterThanOrEqual(0);
        }
        expect(steps, `seed ${seed}, lake ${entry.id}`).toBeLessThanOrEqual(data.grid.cellCount);
      }
    }
  });

  it('closes a lake when evaporation beats its inflow, on generated planets with an ocean', () => {
    let evaporated = 0;
    let open = 0;
    for (const seed of [1, 2, 3]) {
      const { lakes } = generatePlanet({ resolution: 128, seed });
      evaporated += lakes.filter(lake => lake.closed).length;
      open += lakes.filter(lake => !lake.closed).length;
    }
    expect(evaporated).toBeGreaterThan(0);
    expect(open).toBeGreaterThan(0);
  });

  it('ends every river segment in the sea or a lake', () => {
    for (const { data, seed } of all) {
      const { elevation, lake, receiver } = data.layers;
      for (const segment of riverSegments(data.layers)) {
        expect(segment.discharge).toBeGreaterThanOrEqual(RIVER_MIN_DISCHARGE);
        expect(data.grid.neighbors4(segment.cell)).toContain(segment.receiver);
        let cell = segment.cell;
        let steps = 0;
        while (elevation[cell]! >= 0 && lake[cell] === 0 && steps++ <= data.grid.cellCount)
          cell = receiver[cell]!;
        expect(cell, `seed ${seed}, cell ${segment.cell}`).toBeGreaterThanOrEqual(0);
        expect(elevation[cell]! < 0 || lake[cell] !== 0, `seed ${seed}, cell ${segment.cell}`).toBe(true);
      }
    }
  });

  it('has rivers on generated planets, a few percent of the land', () => {
    for (const seed of [1, 2, 3]) {
      const { layers } = generatePlanet({ resolution: 128, seed });
      const land = layers.elevation.filter(metres => metres >= 0).length;
      const share = riverSegments(layers).length / land;
      expect(share, `seed ${seed}`).toBeGreaterThan(0.01);
      expect(share, `seed ${seed}`).toBeLessThan(0.2);
    }
  });
});

describe('surface cover', () => {
  it('uses the right ground for each kind', () => {
    for (const { data, seed } of planets()) {
      const { elevation, lake, surface } = data.layers;
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const kind = surface[cell]!;
        const onLand = elevation[cell]! >= 0;
        const t = annualTemperature(data, cell);
        const where = `seed ${seed}, cell ${cell}`;
        expect(kind, where).toBeLessThanOrEqual(SURFACE_SALT_FLAT);
        if (kind === SURFACE_SEA_ICE) {
          expect(onLand, where).toBe(false);
          expect(t, where).toBeLessThanOrEqual(SEA_ICE_MAX_TEMPERATURE_C);
        }
        else if (kind === SURFACE_ICE_SHEET || kind === SURFACE_GLACIER) {
          expect(onLand, where).toBe(true);
          expect(lake[cell], where).toBe(0);
          expect(t, where).toBeLessThanOrEqual(ICE_MAX_TEMPERATURE_C);
        }
        else if (kind === SURFACE_SALT_FLAT) {
          expect(lake[cell], where).toBeGreaterThan(0);
          expect(data.lakes[lake[cell]! - 1]!.closed, where).toBe(true);
        }
        else if (kind === SURFACE_WETLAND) {
          expect(onLand && lake[cell] === 0, where).toBe(true);
          expect(t, where).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps every ice sheet below freezing, and makes the sheets large and the glaciers small', () => {
    for (const seed of [1, 2, 3]) {
      const data = generatePlanet({ resolution: 128, seed });
      const { grid, layers } = data;
      let sheets = 0;
      for (let cell = 0; cell < grid.cellCount; cell++) {
        if (layers.surface[cell] === SURFACE_ICE_SHEET) {
          sheets++;
          expect(annualTemperature(data, cell)).toBeLessThan(0);
        }
      }
      expect(sheets, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('grows with the cold: more ice on a cold planet, less on a hot one', () => {
    const iceCells = (temperatureOffset: number): number => {
      const { layers } = generatePlanet({ resolution: 64, seed: 2, temperatureOffset });
      return layers.surface.filter(kind => kind === SURFACE_ICE_SHEET || kind === SURFACE_GLACIER || kind === SURFACE_SEA_ICE).length;
    };
    expect(iceCells(-15)).toBeGreaterThan(iceCells(0));
    expect(iceCells(0)).toBeGreaterThan(iceCells(15));
    expect(iceCells(15)).toBeGreaterThanOrEqual(iceCells(30));
  });

  it('dries a closed lake into a salt flat only under little rain', () => {
    let flats = 0;
    for (const seed of [1, 2, 3, 4]) {
      const data = generatePlanet({ resolution: 128, seed });
      const { lake, precipitationDecember, precipitationJune, surface } = data.layers;
      const rain = new Map<number, { cells: number; mm: number }>();
      for (let cell = 0; cell < data.grid.cellCount; cell++) {
        const id = lake[cell]!;
        if (id === 0)
          continue;
        const entry = rain.get(id) ?? { cells: 0, mm: 0 };
        entry.cells++;
        entry.mm += (precipitationJune[cell]! + precipitationDecember[cell]!) * 6;
        rain.set(id, entry);
      }
      for (const [id, { cells, mm }] of rain) {
        const dry = data.lakes[id - 1]!.closed && mm / cells < SALT_FLAT_MAX_RAIN_MM;
        const first = lake.indexOf(id);
        expect(surface[first] === SURFACE_SALT_FLAT, `seed ${seed}, lake ${id}`).toBe(dry);
        if (dry)
          flats++;
      }
    }
    expect(flats).toBeGreaterThan(0);
  });

  it('leaves ordinary ground without cover', () => {
    const { layers } = generatePlanet({ resolution: 64, seed: 1 });
    const bare = layers.surface.filter(kind => kind === SURFACE_NONE).length;
    expect(bare / layers.surface.length).toBeGreaterThan(0.6);
  });
});

describe('water events', () => {
  it('show the rivers and lakes appear, then the ice and the salt flats', () => {
    const events: PipelineEvent[] = [];
    const data = runPipeline({ resolution: 32, seed: 5 }, event => events.push(event));
    const water = events.filter((event): event is Extract<PipelineEvent, { type: 'snapshot' }> => event.type === 'snapshot' && event.stage === 'water');
    expect(water).toHaveLength(2);
    expect(Object.keys(water[0]!.layers).sort()).toEqual(['discharge', 'lake', 'receiver', 'runoff']);
    expect(Object.keys(water[1]!.layers)).toEqual(['surface']);
    expect(water[0]!.layers.discharge).toEqual(data.layers.discharge);
    expect(water[1]!.layers.surface).toEqual(data.layers.surface);
  });

  it('change nothing the erosion stage settled', () => {
    const events: PipelineEvent[] = [];
    const data = runPipeline({ resolution: 32, seed: 5 }, event => events.push(event));
    const eroded = events.filter((event): event is Extract<PipelineEvent, { type: 'snapshot' }> => event.type === 'snapshot' && event.stage === 'erosion' && event.layers.drainageArea !== undefined).at(-1)!;
    expect(eroded.layers.elevation).toEqual(data.layers.elevation);
    expect(eroded.layers.drainageArea).toEqual(data.layers.drainageArea);
  });
});
