import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '@/planet/settings';

import { GALLERY_DEFAULT_COUNT, GALLERY_MAX_COUNT, GALLERY_RESOLUTION, galleryParams, gallerySearch, tileSeed } from './params';

describe('gallery parameters', () => {
  it('default to biomes, even lighting, a dozen planets from seed 1 on a modest grid', () => {
    expect(galleryParams('')).toMatchObject({ count: GALLERY_DEFAULT_COUNT, from: 1, lighting: 'even', mode: 'biomes' });
    expect(galleryParams('').settings.resolution).toBe(GALLERY_RESOLUTION);
  });

  it('take the first seed from `from`, or from the app\'s `seed`, and number the tiles from it', () => {
    expect(galleryParams('?from=40&count=3').from).toBe(40);
    expect(galleryParams('?seed=77').from).toBe(77);
    expect(galleryParams('?from=40&seed=77').from).toBe(40);
    const params = galleryParams('?from=40&count=3');
    expect([0, 1, 2].map(k => tileSeed(params, k))).toEqual([40, 41, 42]);
    expect(tileSeed(galleryParams('?from=4294967295'), 1)).toBe(0);
  });

  it('clamp the count and ignore a mode or lighting it does not know', () => {
    expect(galleryParams('?count=500').count).toBe(GALLERY_MAX_COUNT);
    expect(galleryParams('?count=0').count).toBe(GALLERY_DEFAULT_COUNT);
    expect(galleryParams('?count=abc').count).toBe(GALLERY_DEFAULT_COUNT);
    expect(galleryParams('?mode=plates&light=sun')).toMatchObject({ lighting: 'sun', mode: 'plates' });
    expect(galleryParams('?mode=nope&light=dusk')).toMatchObject({ lighting: 'even', mode: 'biomes' });
    expect(galleryParams('?from=-5').from).toBe(0);
  });

  it('share the app\'s settings keys and clamp them like the app does', () => {
    const { settings } = galleryParams('?ocean=40&plates=500&res=128');
    expect(settings).toMatchObject({ oceanCoverage: 40, plateCount: 40, resolution: 128 });
  });

  it('round-trip every resolution, the app\'s default included', () => {
    for (const resolution of [64, GALLERY_RESOLUTION, 128, DEFAULT_SETTINGS.resolution, 512]) {
      const params = galleryParams(`?res=${resolution}`);
      expect(params.settings.resolution).toBe(resolution);
      expect(galleryParams(gallerySearch(params)).settings.resolution).toBe(resolution);
    }
  });

  it('round-trip through the query string, keeping other parameters', () => {
    const params = galleryParams('?from=9&count=6&mode=wind&light=sun&ocean=55&res=64&webgl');
    const again = galleryParams(gallerySearch(params, '?webgl'));
    expect(again).toEqual(params);
    expect(new URLSearchParams(gallerySearch(params, '?webgl')).has('webgl')).toBe(true);
    expect(new URLSearchParams(gallerySearch(params)).has('seed')).toBe(false);
  });
});
