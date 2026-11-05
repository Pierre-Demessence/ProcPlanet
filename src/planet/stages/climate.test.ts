import { describe, expect, it } from 'vitest';

import type { SettingName } from '../settings';

import { CubeSphereGrid, directionToLatLon } from '../grid';
import { generatePlanet } from '../pipeline';
import { createPlanetData, LAYER_NAMES } from '../planet-data';
import { stageRng } from '../rng';
import { normalizeSettings } from '../settings';
import { annualTemperature, beltEast, beltNorth, climateStage, LAPSE_RATE, risingAir, sinkingAir, sunlightTables } from './climate';

const grid = new CubeSphereGrid(48);
const DEEP_SEA = -3000;

type Climate = ReturnType<typeof createPlanetData>['layers'];

/** Latitude and longitude of every cell of the test grid, in degrees. */
const coordinates = Array.from({ length: grid.cellCount }, (_, cell) => directionToLatLon(grid.cellDirection(cell)));

/** Runs the climate stage alone on a hand-made elevation. */
function climateOf(elevation: (lat: number, lon: number, cell: number) => number, settings: Partial<Record<SettingName, number>> = {}): Climate {
  const data = createPlanetData(grid);
  for (let cell = 0; cell < grid.cellCount; cell++)
    data.layers.elevation[cell] = elevation(coordinates[cell]!.lat, coordinates[cell]!.lon, cell);
  climateStage.run(data, {
    progress: () => {},
    rng: stageRng(1, 'climate'),
    settings: normalizeSettings({ resolution: grid.resolution, ...settings }),
    snapshot: () => {},
  });
  return data.layers;
}

/** The mean of a layer over the cells inside a window of latitude and longitude. */
function meanOver(values: Float32Array, inside: (lat: number, lon: number, cell: number) => boolean): number {
  let sum = 0;
  let count = 0;
  for (let cell = 0; cell < grid.cellCount; cell++) {
    const { lat, lon } = coordinates[cell]!;
    if (inside(lat, lon, cell)) {
      sum += values[cell]!;
      count++;
    }
  }
  expect(count).toBeGreaterThan(0);
  return sum / count;
}

function annual(layers: Climate, name: 'precipitation' | 'temperature'): Float32Array {
  const june = layers[`${name}June`];
  const december = layers[`${name}December`];
  return june.map((value, cell) => (value + december[cell]!) / 2);
}

describe('temperature (AC8)', () => {
  const sea = climateOf(() => DEEP_SEA);

  it('falls from the equator towards the poles, in the annual mean', () => {
    const mean = annual(sea, 'temperature');
    const bands = [[0, 15], [30, 45], [60, 75], [80, 90]].map(([low, high]) => meanOver(mean, lat => Math.abs(lat) >= low! && Math.abs(lat) < high!));
    for (let k = 1; k < bands.length; k++)
      expect(bands[k]!).toBeLessThan(bands[k - 1]! - 3);
    expect(bands[0]).toBeGreaterThan(20);
    expect(bands[3]).toBeLessThan(-10);
  });

  it('gives Earth\'s yearly means at sea level for Earth\'s tilt: 27 °C at the equator, 21 at 30°, 9 at 45°, -1 at 60°', () => {
    const mean = annual(sea, 'temperature');
    for (const [latitude, expected] of [[0, 27], [30, 21], [45, 9], [60, -1]] as const) {
      const band = meanOver(mean, lat => Math.abs(Math.abs(lat) - latitude) < 2);
      expect(Math.abs(band - expected), `${latitude}°: ${band.toFixed(1)} °C`).toBeLessThan(1);
    }
  });

  it('keeps the yearly mean on that curve however far the seasons swing: inland it differs from the sea by its height only', () => {
    // Land without sea swings three times as much as the sea; the mean of the two seasons must not move with it.
    const land = annual(climateOf(() => 100), 'temperature');
    const mean = annual(sea, 'temperature');
    for (let cell = 0; cell < grid.cellCount; cell++)
      expect(land[cell]! - mean[cell]!, `cell ${cell}`).toBeCloseTo(-LAPSE_RATE * 0.1, 2);
  });

  it('is warmer in the summer hemisphere: the north in June, the south in December', () => {
    const north = (lat: number): boolean => lat > 40 && lat < 70;
    const south = (lat: number): boolean => lat < -40 && lat > -70;
    expect(meanOver(sea.temperatureJune, north)).toBeGreaterThan(meanOver(sea.temperatureJune, south) + 5);
    expect(meanOver(sea.temperatureDecember, south)).toBeGreaterThan(meanOver(sea.temperatureDecember, north) + 5);
  });

  it('swings less over the sea than over land far from it', () => {
    const land = climateOf(() => 100);
    const swing = (layers: Climate): number => Math.abs(meanOver(layers.temperatureJune, lat => lat > 45 && lat < 65) - meanOver(layers.temperatureDecember, lat => lat > 45 && lat < 65));
    expect(swing(land)).toBeGreaterThan(swing(sea) * 1.8);
  });

  it(`drops ${LAPSE_RATE} degrees per kilometre of height on land`, () => {
    const flat = climateOf(() => 100);
    const peak = (lat: number, lon: number): boolean => Math.abs(lat - 20) < 10 && Math.abs(lon) < 10;
    const raised = climateOf((lat, lon) => peak(lat, lon) ? 3100 : 100);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const { lat, lon } = coordinates[cell]!;
      const drop = flat.temperatureJune[cell]! - raised.temperatureJune[cell]!;
      expect(drop).toBeCloseTo(peak(lat, lon) ? LAPSE_RATE * 3 : 0, 3);
    }
  });

  it('shifts by the temperature setting', () => {
    const warm = climateOf(() => DEEP_SEA, { temperatureOffset: 10 });
    for (let cell = 0; cell < grid.cellCount; cell += 17)
      expect(warm.temperatureJune[cell]! - sea.temperatureJune[cell]!).toBeCloseTo(10, 3);
  });

  it('is warmer at the equator the less the planet is tilted, and the seasons swing more with a big tilt', () => {
    const upright = climateOf(() => 100, { axialTilt: 0 });
    const tilted = climateOf(() => 100, { axialTilt: 45 });
    const swing = (layers: Climate): number => Math.abs(meanOver(layers.temperatureJune, lat => lat > 50 && lat < 70) - meanOver(layers.temperatureDecember, lat => lat > 50 && lat < 70));
    expect(swing(upright)).toBeLessThan(0.5);
    expect(swing(tilted)).toBeGreaterThan(swing(climateOf(() => 100)));
  });

  it('warms the east coasts and cools the west coasts of subtropical continents (currents)', () => {
    // A continent from lon 0 to 60 and lat -50 to 50; the sea elsewhere.
    const continent = (lat: number, lon: number): number => Math.abs(lat) < 50 && lon > 0 && lon < 60 ? 100 : DEEP_SEA;
    const layers = climateOf(continent);
    const mean = annual(layers, 'temperature');
    const subtropical = (lat: number): boolean => Math.abs(lat) > 10 && Math.abs(lat) < 35;
    const eastCoast = meanOver(mean, (lat, lon) => subtropical(lat) && lon > 55 && lon <= 60);
    const westCoast = meanOver(mean, (lat, lon) => subtropical(lat) && lon >= 0 && lon < 5);
    expect(eastCoast).toBeGreaterThan(westCoast + 1);
  });
});

describe('sunlight', () => {
  it('gives the equator 1 at an equinox and nothing in polar night', () => {
    const tables = sunlightTables(0);
    expect(tables.annual[180]).toBeCloseTo(1, 6);
    const tilted = sunlightTables(23.4);
    expect(tilted.june[0]).toBe(0);
    expect(tilted.june[360]).toBeGreaterThan(1);
  });

  it('maps more sunlight to warmer, continuously', () => {
    let previous = -Infinity;
    for (let sun = 0; sun <= 1.3; sun += 0.01) {
      expect(annualTemperature(sun)).toBeGreaterThan(previous);
      previous = annualTemperature(sun);
    }
  });
});

describe('wind', () => {
  const sea = climateOf(() => DEEP_SEA);
  const annualEast = annual({ ...sea, temperatureJune: sea.windEastJune, temperatureDecember: sea.windEastDecember }, 'temperature');

  it('blows the trades from the east, the westerlies from the west and the polar easterlies from the east', () => {
    const band = (low: number, high: number): number => meanOver(annualEast, lat => Math.abs(lat) >= low && Math.abs(lat) < high);
    expect(band(5, 25)).toBeLessThan(-1.5);
    expect(band(35, 60)).toBeGreaterThan(2);
    expect(band(65, 85)).toBeLessThan(-1);
  });

  it('blows towards the thermal equator, which follows the sun between the hemispheres', () => {
    // 5 degrees north of the equator: south of the June thermal equator, north of the December one.
    const nearEquator = (lat: number): boolean => lat > 3 && lat < 7;
    expect(meanOver(sea.windNorthJune, nearEquator)).toBeGreaterThan(0.3);
    expect(meanOver(sea.windNorthDecember, nearEquator)).toBeLessThan(-0.3);
  });

  it('has smooth circulation belts: zero where cells meet and no jumps', () => {
    for (const edge of [0, 30, 60, 90])
      expect(Math.hypot(beltEast(edge), beltNorth(edge))).toBeLessThan(1e-9);
    for (let distance = -90; distance < 90; distance += 0.5) {
      expect(Math.abs(beltEast(distance + 0.5) - beltEast(distance))).toBeLessThan(0.4);
      expect(Math.abs(beltNorth(distance + 0.5) - beltNorth(distance))).toBeLessThan(0.4);
    }
  });

  it('reverses with the season towards a heated continent: onshore in summer, offshore in winter (monsoon)', () => {
    // A tropical continent from lat 10 to 40 and lon 0 to 60.
    const layers = climateOf((lat, lon) => lat > 10 && lat < 40 && lon > 0 && lon < 60 ? 100 : DEEP_SEA);
    const seasonal = (inside: (lat: number, lon: number) => boolean): number =>
      meanOver(layers.windNorthJune, inside) - meanOver(layers.windNorthDecember, inside);
    const southOfCoast = seasonal((lat, lon) => lat > 4 && lat <= 9 && lon > 10 && lon < 50);
    const awayAtSea = seasonal((lat, lon) => lat > 4 && lat <= 9 && lon > -150 && lon < -100);
    // The land is to the north: the June-minus-December push towards it is stronger than at open sea.
    expect(southOfCoast).toBeGreaterThan(awayAtSea + 0.8);
  });
});

describe('precipitation (AC8)', () => {
  /** Land from lon 0 to 50 with a ridge across it at lon 20 to 30, in the westerlies' latitudes. */
  const ridge = (_lat: number, lon: number): number => {
    if (lon < 0 || lon > 50)
      return DEEP_SEA;
    return 150 + 3000 * Math.max(0, 1 - Math.abs(lon - 25) / 5);
  };
  const layers = climateOf(ridge);
  const rain = annual(layers, 'precipitation');
  const westerlies = (lat: number): boolean => Math.abs(lat) > 35 && Math.abs(lat) < 55;

  it('leaves the windward side of a ridge across the wind wetter than its lee', () => {
    const windward = meanOver(rain, (lat, lon) => westerlies(lat) && lon > 8 && lon <= 25);
    const lee = meanOver(rain, (lat, lon) => westerlies(lat) && lon > 28 && lon < 45);
    expect(windward).toBeGreaterThan(lee * 1.8);
  });

  it('is drier without the ridge: the ridge itself is what dries the lee', () => {
    const plain = annual(climateOf((_lat, lon) => lon < 0 || lon > 50 ? DEEP_SEA : 150), 'precipitation');
    const lee = (lat: number, lon: number): boolean => westerlies(lat) && lon > 28 && lon < 45;
    expect(meanOver(rain, lee)).toBeLessThan(meanOver(plain, lee));
  });

  it('puts rain in the tropical belt and the storm tracks and keeps the sinking belts dry, over the sea', () => {
    const sea = annual(climateOf(() => DEEP_SEA), 'precipitation');
    const band = (low: number, high: number): number => meanOver(sea, lat => Math.abs(lat) >= low && Math.abs(lat) < high);
    expect(band(0, 8)).toBeGreaterThan(band(22, 32) * 2);
    expect(band(40, 60)).toBeGreaterThan(band(22, 32));
  });

  it('scales with the rainfall setting', () => {
    const wet = climateOf(ridge, { rainfallFactor: 2 });
    for (let cell = 0; cell < grid.cellCount; cell += 13)
      expect(wet.precipitationJune[cell]!).toBeCloseTo(layers.precipitationJune[cell]! * 2, 3);
  });

  it('is zero on a world without sea, where no moisture can come from', () => {
    const dry = climateOf(() => 100);
    expect(Math.max(...dry.precipitationJune)).toBe(0);
    expect(Math.max(...dry.precipitationDecember)).toBe(0);
  });

  it('keeps the belts of rising and sinking air where the circulation puts them', () => {
    expect(risingAir(0)).toBeGreaterThan(0.99);
    expect(risingAir(50)).toBeGreaterThan(1);
    expect(risingAir(28)).toBeLessThan(0.2);
    expect(sinkingAir(28)).toBeGreaterThan(0.99);
    expect(sinkingAir(0)).toBeLessThan(0.01);
  });
});

describe('deserts on generated planets (AC8)', () => {
  it('are more frequent between 15 and 35 degrees of latitude than within 10 of the equator', () => {
    const share = { subtropics: [0, 0], tropics: [0, 0] };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { grid: world, layers } = generatePlanet({ resolution: 64, seed });
      for (let cell = 0; cell < world.cellCount; cell++) {
        if (layers.elevation[cell]! < 0)
          continue;
        const lat = Math.abs(directionToLatLon(world.cellDirection(cell)).lat);
        const bucket = lat < 10 ? share.tropics : lat >= 15 && lat < 35 ? share.subtropics : null;
        if (!bucket)
          continue;
        bucket[0] = bucket[0]! + 1;
        // Under 250 mm a year.
        if ((layers.precipitationJune[cell]! + layers.precipitationDecember[cell]!) * 6 < 250)
          bucket[1] = bucket[1]! + 1;
      }
    }
    const frequency = (bucket: number[]): number => bucket[1]! / bucket[0]!;
    expect(frequency(share.subtropics)).toBeGreaterThan(frequency(share.tropics) + 0.05);
  });
});

describe('climate layers', () => {
  it('stay finite and in range at the poles and under extreme settings', () => {
    const extremes = [
      { axialTilt: 0, oceanCoverage: 0 },
      { axialTilt: 60, oceanCoverage: 100, rainfallFactor: 3, temperatureOffset: 30 },
      { axialTilt: 60, oceanCoverage: 50, rainfallFactor: 0.25, temperatureOffset: -30 },
      { axialTilt: 23.4, oceanCoverage: 70 },
    ];
    for (const settings of extremes) {
      const { layers } = generatePlanet({ ...settings, resolution: 32, seed: 2 });
      for (const name of LAYER_NAMES)
        expect(layers[name].every(Number.isFinite), `${name} for ${JSON.stringify(settings)}`).toBe(true);
      expect(Math.min(...layers.temperatureJune)).toBeGreaterThanOrEqual(-70);
      expect(Math.max(...layers.temperatureJune)).toBeLessThanOrEqual(60);
      expect(Math.min(...layers.precipitationJune)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...layers.precipitationJune)).toBeLessThan(3000);
      expect(Math.max(...layers.windEastJune.map(Math.abs))).toBeLessThan(15);
    }
  });
});
