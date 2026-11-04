import { describe, expect, it } from 'vitest';

import { BOUNDARY_NONE, UNASSIGNED_PLATE } from '@/planet/planet-data';

import { MAP_MODES } from './globe';
import { BOUNDARY_STYLES, dashIsOn, dashPeriod, legendFor, plateTintRgb } from './palettes';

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
