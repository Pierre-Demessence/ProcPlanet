import { describe, expect, it } from 'vitest';

import { BIOMES } from '@/planet/biomes';
import { BOUNDARY_NONE, UNASSIGNED_PLATE } from '@/planet/planet-data';

import { MAP_MODES } from './globe';
import { BIOME_COLORS, BOUNDARY_STYLES, dashIsOn, dashPeriod, DRAINAGE_RAMP, legendFor, lightnessOf, plateTintRgb, PRECIPITATION_RAMP, rampRgb, TEMPERATURE_RAMP, WIND_RAMP } from './palettes';

describe('legends (AC15)', () => {
  it('give every map mode a title and a label for every colour and line', () => {
    for (const mode of MAP_MODES) {
      const legend = legendFor(mode.id);
      expect(legend.title.length).toBeGreaterThan(0);
      expect(legend.entries.length).toBeGreaterThan(0);
      for (const entry of legend.entries) {
        expect(entry.label.length).toBeGreaterThan(3);
        expect(entry.swatch !== undefined || entry.dash !== undefined).toBe(true);
      }
    }
  });

  it('name every boundary type in the plates legend, each with a line style of its own', () => {
    const entries = legendFor('plates').entries;
    const lines = entries.filter(entry => entry.dash);
    expect(lines).toHaveLength(BOUNDARY_STYLES.length);
    const patterns = lines.map(entry => entry.dash!.join(','));
    expect(new Set(patterns).size).toBe(patterns.length);
    for (const style of BOUNDARY_STYLES)
      expect(entries.some(entry => entry.label === style.label)).toBe(true);
  });

  it('describe the elevation colours from deep ocean to snow, in words', () => {
    const labels = legendFor('elevation').entries.map(entry => entry.label.toLowerCase());
    for (const word of ['deep ocean', 'shallow ocean', 'lowland', 'highland', 'snow'])
      expect(labels.some(label => label.includes(word)), word).toBe(true);
  });

  it('name the water and ice of the elevation mode: lakes, rivers as a line, ice, sea ice and salt flats', () => {
    const entries = legendFor('elevation').entries;
    for (const word of ['lake', 'ice sheet or glacier', 'sea ice', 'salt flat'])
      expect(entries.some(entry => entry.swatch !== undefined && entry.label.toLowerCase().includes(word)), word).toBe(true);
    // A river is told by its line, not by a colour.
    expect(entries.some(entry => entry.dash !== undefined && /river/i.test(entry.label))).toBe(true);
    const swatches = entries.flatMap(entry => entry.swatch === undefined ? [] : [entry.swatch]);
    expect(new Set(swatches).size).toBe(swatches.length);
  });
});

describe('boundary line styles', () => {
  it('cover every boundary type once, each with a name', () => {
    const types = BOUNDARY_STYLES.map(style => style.type).sort();
    expect(types).toEqual([1, 2, 3, 4, 5, 6]);
    expect(types).not.toContain(BOUNDARY_NONE);
    expect(BOUNDARY_STYLES.every(style => style.name.length > 0)).toBe(true);
  });

  it('draw the solid style everywhere and the others only on their on-parts', () => {
    const [solid, ...others] = BOUNDARY_STYLES;
    for (let at = 0; at < 10; at += 0.37)
      expect(dashIsOn(solid!.dash, at)).toBe(true);
    for (const style of others) {
      const period = dashPeriod(style.dash);
      const samples = Array.from({ length: 200 }, (_, k) => dashIsOn(style.dash, k * period / 200));
      expect(samples.some(Boolean)).toBe(true);
      expect(samples.some(on => !on)).toBe(true);
      // A pattern repeats every period.
      expect(dashIsOn(style.dash, 0.1)).toBe(dashIsOn(style.dash, 0.1 + 3 * period));
      // Negative positions fold back in.
      expect(dashIsOn(style.dash, -0.05)).toBe(dashIsOn(style.dash, period - 0.05));
    }
  });
});

describe('plate tints', () => {
  it('stay in range and differ between plates', () => {
    const tints = Array.from({ length: 40 }, (_, id) => plateTintRgb(id));
    for (const tint of tints) {
      for (const channel of tint) {
        expect(channel).toBeGreaterThanOrEqual(0.2);
        expect(channel).toBeLessThanOrEqual(0.9);
      }
    }
    for (let a = 0; a < tints.length; a++) {
      for (let b = a + 1; b < tints.length; b++)
        expect(Math.hypot(...tints[a]!.map((value, k) => value - tints[b]![k]!))).toBeGreaterThan(0.02);
    }
    expect(UNASSIGNED_PLATE).toBeGreaterThan(40);
  });
});

describe('climate ramps', () => {
  const lightness = (ramp: typeof WIND_RAMP): number[] => ramp.map(stop => lightnessOf(rampRgb(ramp, stop.value)));
  const increasing = (values: number[]): boolean => values.every((value, k) => k === 0 || value > values[k - 1]!);

  it('darken steadily with precipitation and wind speed, so no reading rests on hue alone', () => {
    expect(increasing(lightness(PRECIPITATION_RAMP).reverse())).toBe(true);
    expect(increasing(lightness(WIND_RAMP).reverse())).toBe(true);
  });

  it('darken steadily with drainage area, from a hillside to a continental basin', () => {
    expect(increasing(lightness(DRAINAGE_RAMP).reverse())).toBe(true);
    const legend = legendFor('drainage');
    expect(legend.title).toBe('Drainage area');
    expect(legend.entries.filter(entry => /km²/.test(entry.label))).toHaveLength(DRAINAGE_RAMP.length);
  });

  it('brighten from cold to freezing and darken again towards heat, in the temperature ramp', () => {
    const values = lightness(TEMPERATURE_RAMP);
    const peak = TEMPERATURE_RAMP.findIndex(stop => stop.value === 0);
    expect(increasing(values.slice(0, peak + 1))).toBe(true);
    expect(increasing(values.slice(peak).reverse())).toBe(true);
    // Cold ends are blue and hot ends are red: told apart by hue as well.
    const cold = rampRgb(TEMPERATURE_RAMP, -40);
    const hot = rampRgb(TEMPERATURE_RAMP, 40);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    expect(hot[0]).toBeGreaterThan(hot[2]);
  });

  it('interpolates between stops and holds the end colours beyond them', () => {
    expect(rampRgb(WIND_RAMP, -5)).toEqual(rampRgb(WIND_RAMP, 0));
    expect(rampRgb(WIND_RAMP, 99)).toEqual(rampRgb(WIND_RAMP, 12));
    const middle = rampRgb(WIND_RAMP, 1.5);
    const low = rampRgb(WIND_RAMP, 0);
    const high = rampRgb(WIND_RAMP, 3);
    for (let channel = 0; channel < 3; channel++)
      expect(middle[channel]).toBeCloseTo((low[channel]! + high[channel]!) / 2, 6);
  });

  it('are named in the legends with a value for every colour, and the season in the title', () => {
    for (const mode of ['temperature', 'precipitation', 'wind'] as const) {
      const legend = legendFor(mode, 'june');
      expect(legend.title).toContain('June');
      expect(legendFor(mode, 'december').title).toContain('December');
      expect(legendFor(mode).title).toContain('yearly mean');
      expect(legend.entries.filter(entry => /\d/.test(entry.label)).length).toBeGreaterThanOrEqual(5);
      const swatches = legend.entries.map(entry => entry.swatch);
      expect(new Set(swatches).size).toBe(swatches.length);
    }
    expect(legendFor('wind').entries.some(entry => /arrow/i.test(entry.label))).toBe(true);
    // Modes that do not follow the seasons keep their titles.
    expect(legendFor('elevation', 'june').title).toBe('Elevation');
  });
});

describe('biome colours and legend (AC10, AC11, AC15)', () => {
  it('give every biome a colour of its own', () => {
    for (const biome of BIOMES)
      expect(BIOME_COLORS[biome.id], biome.name).toBeDefined();
    const colors = BIOMES.map(biome => BIOME_COLORS[biome.id]);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('name every biome in the legend, with a swatch of its colour, and the river as a line', () => {
    const legend = legendFor('biomes');
    expect(legend.title).toBe('Biomes');
    for (const biome of BIOMES)
      expect(legend.entries.some(entry => entry.swatch !== undefined && entry.label.startsWith(biome.name)), biome.name).toBe(true);
    expect(legend.entries.some(entry => entry.dash !== undefined && /river/i.test(entry.label))).toBe(true);
    const swatches = legend.entries.flatMap(entry => entry.swatch === undefined ? [] : [entry.swatch]);
    expect(new Set(swatches).size).toBe(swatches.length);
  });

  it('draw the legend swatches from the colours it is given', () => {
    const legend = legendFor('biomes', 'annual', { ...BIOME_COLORS, [BIOMES[0]!.id]: 0x112233 });
    expect(legend.entries[0]!.swatch).toBe('#112233');
  });

  it('keep the seasons out of the biomes legend title', () => {
    expect(legendFor('biomes', 'june').title).toBe('Biomes');
  });
});
