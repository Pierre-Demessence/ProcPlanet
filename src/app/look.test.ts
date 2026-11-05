import { describe, expect, it } from 'vitest';

import { BIOME_OCEAN, BIOME_SAVANNA, BIOMES } from '@/planet/biomes';
import { BIOME_COLORS } from '@/render/palettes';

import { assignLook, biomeColorsById, defaultLook, LOOK_RANGES, lookFromJson, lookToJson } from './look';

describe('look', () => {
  it('starts from the palette defaults, one colour for every biome', () => {
    const look = defaultLook();
    expect(Object.keys(look.biomeColors)).toHaveLength(BIOMES.length);
    const byId = biomeColorsById(look);
    for (const biome of BIOMES)
      expect(byId[biome.id]).toBe(BIOME_COLORS[biome.id]);
  });

  it('round-trips through JSON', () => {
    const look = defaultLook();
    look.biomeColors.Savanna = 0x123456;
    look.oceanDepth = 7000;
    look.reliefShading = 3.5;
    expect(lookFromJson(lookToJson(look))).toEqual(look);
    expect(biomeColorsById(lookFromJson(lookToJson(look))!)[BIOME_SAVANNA]).toBe(0x123456);
  });

  it('writes colours as readable #RRGGBB strings by biome name', () => {
    const json = JSON.parse(lookToJson(defaultLook())) as { biomeColors: Record<string, string> };
    expect(json.biomeColors.Ocean).toBe('#3F8FC4');
  });

  it('rejects text that is not a look and ignores what it does not know', () => {
    expect(lookFromJson('not json')).toBeNull();
    expect(lookFromJson('[1,2]')).toBeNull();
    expect(lookFromJson('null')).toBeNull();
    const look = lookFromJson(JSON.stringify({ biomeColors: { Nowhere: '#FFFFFF', Ocean: 'blue', Savanna: '#00ff00' }, extra: 1 }))!;
    expect(look.biomeColors.Nowhere).toBeUndefined();
    expect(biomeColorsById(look)[BIOME_OCEAN]).toBe(BIOME_COLORS[BIOME_OCEAN]);
    expect(biomeColorsById(look)[BIOME_SAVANNA]).toBe(0x00FF00);
  });

  it('clamps the knobs and falls back to the default for junk', () => {
    const look = lookFromJson(JSON.stringify({ oceanDepth: 1e9, reliefShading: -4 }))!;
    expect(look.oceanDepth).toBe(LOOK_RANGES.oceanDepth.max);
    expect(look.reliefShading).toBe(LOOK_RANGES.reliefShading.min);
    expect(lookFromJson(JSON.stringify({ oceanDepth: 'deep' }))!.oceanDepth).toBe(defaultLook().oceanDepth);
  });

  it('assigns in place, keeping the target objects', () => {
    const target = defaultLook();
    const colors = target.biomeColors;
    const source = defaultLook();
    source.biomeColors.Savanna = 0xABCDEF;
    source.oceanDepth = 8000;
    assignLook(target, source);
    expect(target.biomeColors).toBe(colors);
    expect(colors.Savanna).toBe(0xABCDEF);
    expect(target.oceanDepth).toBe(8000);
  });
});
