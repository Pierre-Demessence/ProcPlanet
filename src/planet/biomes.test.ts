import { describe, expect, it } from 'vitest';

import type { LandSample } from './biomes';

import {
  BIOME_ALPINE,
  BIOME_BARE_ROCK,
  BIOME_BOREAL_FOREST,
  BIOME_COLD_DESERT,
  BIOME_DRY_SHRUBLAND,
  BIOME_HOT_DESERT,
  BIOME_MEDITERRANEAN,
  BIOME_SAVANNA,
  BIOME_TEMPERATE_FOREST,
  BIOME_TEMPERATE_GRASSLAND,
  BIOME_TEMPERATE_RAINFOREST,
  BIOME_TROPICAL_DRY_FOREST,
  BIOME_TROPICAL_RAINFOREST,
  BIOME_TUNDRA,
  biomeName,
  BIOMES,
  classifyLand,
  desertLimitMm,
  STARTER_BIOMES,
} from './biomes';

/** A cell with the same weather around both solstices unless told otherwise; rain is the yearly total. */
function sample(options: { elevation?: number; rainDecember?: number; rainJune?: number; temperatureDecember: number; temperatureJune?: number; yearlyRain?: number }): LandSample {
  const monthly = (options.yearlyRain ?? 0) / 12;
  return {
    elevation: options.elevation ?? 100,
    rainDecember: options.rainDecember ?? monthly,
    rainJune: options.rainJune ?? monthly,
    temperatureDecember: options.temperatureDecember,
    temperatureJune: options.temperatureJune ?? options.temperatureDecember,
  };
}

describe('biome list', () => {
  it('has unique ids and names, and every starter biome is listed', () => {
    expect(new Set(BIOMES.map(biome => biome.id)).size).toBe(BIOMES.length);
    expect(new Set(BIOMES.map(biome => biome.name)).size).toBe(BIOMES.length);
    for (const id of STARTER_BIOMES)
      expect(BIOMES.some(biome => biome.id === id)).toBe(true);
  });

  it('names a biome by its id', () => {
    expect(biomeName(BIOME_SAVANNA)).toBe('Savanna');
    expect(biomeName(250)).toBe('Unknown');
  });
});

describe('classifying dry land', () => {
  it('makes deserts of dry land, hot when the year is warm and cold when it is not', () => {
    expect(classifyLand(sample({ temperatureDecember: 28, yearlyRain: 50 }))).toBe(BIOME_HOT_DESERT);
    expect(classifyLand(sample({ temperatureDecember: 12, yearlyRain: 40 }))).toBe(BIOME_COLD_DESERT);
    expect(classifyLand(sample({ temperatureDecember: 2, temperatureJune: 12, yearlyRain: 30 }))).toBe(BIOME_COLD_DESERT);
  });

  it('asks for more rain to escape the desert in a warmer climate', () => {
    expect(desertLimitMm(30)).toBeGreaterThan(desertLimitMm(10));
    expect(desertLimitMm(10)).toBeGreaterThan(desertLimitMm(-20));
    const rain = (desertLimitMm(10) + desertLimitMm(28)) / 2;
    expect(classifyLand(sample({ temperatureDecember: 10, yearlyRain: rain }))).not.toBe(BIOME_COLD_DESERT);
    expect(classifyLand(sample({ temperatureDecember: 28, yearlyRain: rain }))).toBe(BIOME_HOT_DESERT);
  });

  it('puts dry shrubland between the desert and the grassland', () => {
    const limit = desertLimitMm(15);
    expect(classifyLand(sample({ temperatureDecember: 15, yearlyRain: limit * 1.4 }))).toBe(BIOME_DRY_SHRUBLAND);
    expect(classifyLand(sample({ temperatureDecember: 15, yearlyRain: limit * 2.4 }))).toBe(BIOME_TEMPERATE_GRASSLAND);
    expect(classifyLand(sample({ temperatureDecember: 15, yearlyRain: limit * 4 }))).toBe(BIOME_TEMPERATE_FOREST);
  });

  it('makes tropical rainforest of hot land that is wet all year, and savanna or dry forest of land with a dry season', () => {
    expect(classifyLand(sample({ temperatureDecember: 26, yearlyRain: 2400 }))).toBe(BIOME_TROPICAL_RAINFOREST);
    expect(classifyLand(sample({ rainDecember: 5, rainJune: 220, temperatureDecember: 26, yearlyRain: 0 }))).toBe(BIOME_TROPICAL_DRY_FOREST);
    expect(classifyLand(sample({ rainDecember: 5, rainJune: 100, temperatureDecember: 26, yearlyRain: 0 }))).toBe(BIOME_SAVANNA);
  });

  it('never makes tropical rainforest of land with a yearly mean under 20 degrees', () => {
    for (const mean of [-10, 0, 10, 15, 19.9]) {
      for (const rain of [800, 1500, 3000])
        expect(classifyLand(sample({ temperatureDecember: mean, yearlyRain: rain }))).not.toBe(BIOME_TROPICAL_RAINFOREST);
    }
  });

  it('makes temperate rainforest of cool, very wet land with mild winters', () => {
    expect(classifyLand(sample({ temperatureDecember: 10, yearlyRain: 2200 }))).toBe(BIOME_TEMPERATE_RAINFOREST);
    expect(classifyLand(sample({ temperatureDecember: -2, temperatureJune: 14, yearlyRain: 2200 }))).not.toBe(BIOME_TEMPERATE_RAINFOREST);
  });

  it('makes Mediterranean shrubland of land with a dry summer and a wet winter', () => {
    // June is the warm season: dry. December is the cool one: wet.
    expect(classifyLand(sample({ rainDecember: 90, rainJune: 4, temperatureDecember: 8, temperatureJune: 22, yearlyRain: 0 }))).toBe(BIOME_MEDITERRANEAN);
    // The same rain with the summer wet is ordinary temperate land.
    expect(classifyLand(sample({ rainDecember: 4, rainJune: 90, temperatureDecember: 8, temperatureJune: 22, yearlyRain: 0 }))).not.toBe(BIOME_MEDITERRANEAN);
    // The seasons swap in the southern hemisphere.
    expect(classifyLand(sample({ rainDecember: 4, rainJune: 90, temperatureDecember: 22, temperatureJune: 8, yearlyRain: 0 }))).toBe(BIOME_MEDITERRANEAN);
  });

  it('makes boreal forest of cold land with a warm enough summer and tundra of land without one', () => {
    expect(classifyLand(sample({ temperatureDecember: -18, temperatureJune: 14, yearlyRain: 450 }))).toBe(BIOME_BOREAL_FOREST);
    expect(classifyLand(sample({ temperatureDecember: -12, temperatureJune: 3, yearlyRain: 450 }))).toBe(BIOME_TUNDRA);
  });

  it('puts alpine ground and bare rock above the tree line of a mountain, tundra at low height', () => {
    const cold = { temperatureDecember: -3, temperatureJune: 3, yearlyRain: 800 };
    expect(classifyLand(sample({ ...cold, elevation: 100 }))).toBe(BIOME_TUNDRA);
    expect(classifyLand(sample({ ...cold, elevation: 2500 }))).toBe(BIOME_ALPINE);
    expect(classifyLand(sample({ ...cold, elevation: 2500, temperatureDecember: -12, temperatureJune: -4 }))).toBe(BIOME_BARE_ROCK);
    expect(classifyLand(sample({ ...cold, elevation: 6500, temperatureDecember: 20, temperatureJune: 20 }))).toBe(BIOME_BARE_ROCK);
  });

  it('gives a biome that exists for any climate, with no NaN trouble at the extremes', () => {
    const known = new Set(BIOMES.map(biome => biome.id));
    for (const june of [-60, -20, 0, 10, 30, 45]) {
      for (const december of [-60, -20, 0, 10, 30, 45]) {
        for (const rain of [0, 5, 40, 200, 900, 4000]) {
          for (const elevation of [0, 1500, 4000, 8000])
            expect(known.has(classifyLand({ elevation, rainDecember: rain, rainJune: rain / 2, temperatureDecember: december, temperatureJune: june }))).toBe(true);
        }
      }
    }
  });
});
