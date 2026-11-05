import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import type { PlanetSettings, SettingName } from './settings';

import { DEFAULT_SETTINGS, normalizeSettings, searchHasSeed, SETTING_RANGES, settingsEqual, settingsFromJson, settingsFromSearch, settingsToJson, settingsToSearch } from './settings';

const NAMES = Object.keys(DEFAULT_SETTINGS) as SettingName[];

function randomSettings(seed: number): PlanetSettings {
  const rng = makeSeededRng(seed);
  const input: Partial<Record<SettingName, number>> = {};
  for (const name of NAMES) {
    const { max, min } = SETTING_RANGES[name];
    input[name] = min + rng() * (max - min);
  }
  return normalizeSettings(input);
}

describe('normalizeSettings', () => {
  it('gives the defaults for no input, and the defaults are inside their ranges', () => {
    expect(normalizeSettings()).toEqual(DEFAULT_SETTINGS);
    for (const name of NAMES) {
      const { max, min } = SETTING_RANGES[name];
      expect(DEFAULT_SETTINGS[name]).toBeGreaterThanOrEqual(min);
      expect(DEFAULT_SETTINGS[name]).toBeLessThanOrEqual(max);
    }
  });

  it('clamps every setting into its range, both ways (AC14)', () => {
    for (const name of NAMES) {
      const { max, min } = SETTING_RANGES[name];
      expect(normalizeSettings({ [name]: max * 10 + 1 })[name]).toBe(max);
      expect(normalizeSettings({ [name]: min - 1000 })[name]).toBe(min);
      expect(normalizeSettings({ [name]: -Infinity })[name]).toBe(DEFAULT_SETTINGS[name]);
    }
  });

  it('replaces values that are not numbers with the default and rounds integer settings', () => {
    expect(normalizeSettings({ oceanCoverage: Number.NaN, resolution: '128', seed: null })).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ plateCount: 7.6, resolution: 100.4, seed: 5.5 })).toMatchObject({ plateCount: 8, resolution: 100, seed: 6 });
  });
});

describe('uRL', () => {
  it('writes only the seed for default settings', () => {
    expect(settingsToSearch(DEFAULT_SETTINGS)).toBe('?seed=1');
  });

  it('round-trips seeded random settings through the query string', () => {
    for (let k = 1; k <= 50; k++) {
      const settings = randomSettings(k);
      const search = settingsToSearch(settings);
      expect(settingsFromSearch(search)).toEqual(settings);
      expect(searchHasSeed(search)).toBe(true);
    }
  });

  it('keeps other parameters such as webgl and drops settings that return to their default', () => {
    const changed = { ...DEFAULT_SETTINGS, oceanCoverage: 40, seed: 77 };
    const search = settingsToSearch(changed, '?webgl');
    expect(new URLSearchParams(search).has('webgl')).toBe(true);
    expect(new URLSearchParams(search).get('ocean')).toBe('40');
    const reverted = settingsToSearch({ ...changed, oceanCoverage: DEFAULT_SETTINGS.oceanCoverage }, search);
    expect(new URLSearchParams(reverted).has('ocean')).toBe(false);
    expect(new URLSearchParams(reverted).has('webgl')).toBe(true);
  });

  it('writes the settings it is told to always write, even at their default', () => {
    const search = new URLSearchParams(settingsToSearch(DEFAULT_SETTINGS, '', ['resolution']));
    expect(search.get('res')).toBe(String(DEFAULT_SETTINGS.resolution));
    expect(search.has('ocean')).toBe(false);
    expect(search.get('seed')).toBe(String(DEFAULT_SETTINGS.seed));
  });

  it('clamps out-of-range values and ignores unreadable ones (AC14)', () => {
    const settings = settingsFromSearch('?seed=9&ocean=250&res=100000&plates=abc&tilt=&rain=-4');
    expect(settings.seed).toBe(9);
    expect(settings.oceanCoverage).toBe(100);
    expect(settings.resolution).toBe(SETTING_RANGES.resolution.max);
    expect(settings.plateCount).toBe(DEFAULT_SETTINGS.plateCount);
    expect(settings.axialTilt).toBe(DEFAULT_SETTINGS.axialTilt);
    expect(settings.rainfallFactor).toBe(SETTING_RANGES.rainfallFactor.min);
  });

  it('reports whether the URL carries a seed, and lets the URL override the base', () => {
    expect(searchHasSeed('')).toBe(false);
    expect(searchHasSeed('?seed=')).toBe(false);
    expect(searchHasSeed('?seed=abc')).toBe(false);
    expect(searchHasSeed('?seed=0')).toBe(true);
    expect(settingsFromSearch('?seed=3', { resolution: 32, seed: 9 })).toMatchObject({ resolution: 32, seed: 3 });
  });
});

describe('jSON', () => {
  it('round-trips and clamps pasted settings', () => {
    const settings = randomSettings(3);
    expect(settingsFromJson(settingsToJson(settings))).toEqual(settings);
    expect(settingsFromJson('{"oceanCoverage": 500}')?.oceanCoverage).toBe(100);
  });

  it('rejects text that is not a settings object', () => {
    expect(settingsFromJson('not json')).toBeNull();
    expect(settingsFromJson('[1,2]')).toBeNull();
    expect(settingsFromJson('null')).toBeNull();
    expect(settingsFromJson('42')).toBeNull();
  });
});

describe('settingsEqual', () => {
  it('compares every setting', () => {
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toBe(true);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, temperatureOffset: 1 })).toBe(false);
  });
});
