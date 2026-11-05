// The gallery's parameters, read from and written to the query string. Planet
// settings use the app's own keys, so the app can open the gallery with its
// current settings.

import type { PlanetSettings } from '@/planet/settings';
import type { Lighting, MapMode } from '@/render/globe';

import { settingsFromSearch, settingsToSearch } from '@/planet/settings';
import { LIGHTINGS, MAP_MODES } from '@/render/globe';

/** Cells per face edge when the URL names none: quick to generate, enough to judge a planet's look. */
export const GALLERY_RESOLUTION = 96;
export const GALLERY_DEFAULT_COUNT = 12;
export const GALLERY_MAX_COUNT = 36;

export interface GalleryParams {
  /** How many planets to show, on the seeds `from`, `from + 1` and so on. */
  count: number;
  /** The first seed. */
  from: number;
  lighting: Lighting;
  mode: MapMode;
  /** The settings every planet shares; the seed of each tile replaces `settings.seed`. */
  settings: PlanetSettings;
}

const KEYS = ['count', 'from', 'light', 'mode'] as const;

/** The gallery's parameters from a query string: the seeds from `from` (or `seed`), the settings of the app's own keys. */
export function galleryParams(search: string): GalleryParams {
  const query = new URLSearchParams(search);
  const settings = settingsFromSearch(search, { resolution: GALLERY_RESOLUTION });
  const count = Number(query.get('count'));
  const from = query.has('from') ? Number(query.get('from')) : settings.seed;
  const mode = MAP_MODES.find(candidate => candidate.id === query.get('mode'))?.id ?? 'biomes';
  const lighting = LIGHTINGS.find(candidate => candidate.id === query.get('light'))?.id ?? 'even';
  const first = Number.isFinite(from) ? Math.max(0, Math.floor(from)) % 0x100000000 : settings.seed;
  return {
    count: Number.isFinite(count) && count >= 1 ? Math.min(GALLERY_MAX_COUNT, Math.floor(count)) : GALLERY_DEFAULT_COUNT,
    from: first,
    lighting,
    mode,
    settings: { ...settings, seed: first },
  };
}

/** The seed of the k-th tile; wraps around at the top of the seed range. */
export function tileSeed(params: GalleryParams, index: number): number {
  return (params.from + index) % 0x100000000;
}

/** The query string for the given parameters, leaving parameters that are not the gallery's own as in `baseSearch`. */
export function gallerySearch(params: GalleryParams, baseSearch = ''): string {
  // The gallery's default resolution is its own, not the app's, so it is always written: left out, the
  // app's default (256) would read back as the gallery's.
  const query = new URLSearchParams(settingsToSearch(params.settings, baseSearch, ['resolution']));
  for (const key of KEYS)
    query.delete(key);
  // The first seed is `from`, so the app's `seed` key would only repeat it.
  query.delete('seed');
  query.set('from', String(params.from));
  query.set('count', String(params.count));
  query.set('mode', params.mode);
  query.set('light', params.lighting);
  return `?${query.toString()}`;
}
