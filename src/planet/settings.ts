import { EARTH_RADIUS_M } from './constants';

/** Everything that, with the seed, fully defines a planet. */
export interface PlanetSettings {
  /** Tilt of the spin axis, in degrees. */
  axialTilt: number;
  /** How broken up the continents are, 0 (few large) to 1 (many small). */
  continentFragmentation: number;
  /** Multiplier on mountain height. */
  mountainHeight: number;
  /** Share of the surface covered by ocean, in percent. */
  oceanCoverage: number;
  plateCount: number;
  /** Planet radius in metres. */
  radius: number;
  /** Multiplier on rainfall. */
  rainfallFactor: number;
  /** Cells per face edge (N). */
  resolution: number;
  /** An unsigned 32-bit integer. */
  seed: number;
  /** Shift of the global temperature, in degrees Celsius. */
  temperatureOffset: number;
}

export type SettingName = keyof PlanetSettings;

export const DEFAULT_SETTINGS: Readonly<PlanetSettings> = {
  axialTilt: 23.4,
  continentFragmentation: 0.5,
  mountainHeight: 1,
  oceanCoverage: 70,
  plateCount: 14,
  radius: EARTH_RADIUS_M,
  rainfallFactor: 1,
  resolution: 256,
  seed: 1,
  temperatureOffset: 0,
};

export const SETTING_RANGES: Readonly<Record<SettingName, { integer: boolean; max: number; min: number }>> = {
  axialTilt: { integer: false, max: 60, min: 0 },
  continentFragmentation: { integer: false, max: 1, min: 0 },
  mountainHeight: { integer: false, max: 2, min: 0.25 },
  oceanCoverage: { integer: false, max: 100, min: 0 },
  plateCount: { integer: true, max: 40, min: 2 },
  radius: { integer: false, max: 2e7, min: 1e6 },
  rainfallFactor: { integer: false, max: 3, min: 0.25 },
  resolution: { integer: true, max: 512, min: 16 },
  seed: { integer: true, max: 0xFFFFFFFF, min: 0 },
  temperatureOffset: { integer: false, max: 30, min: -30 },
};

const SETTING_NAMES = Object.keys(DEFAULT_SETTINGS) as SettingName[];

/** Query parameter of each setting. */
const URL_KEYS: Readonly<Record<SettingName, string>> = {
  axialTilt: 'tilt',
  continentFragmentation: 'frag',
  mountainHeight: 'mountains',
  oceanCoverage: 'ocean',
  plateCount: 'plates',
  radius: 'radius',
  rainfallFactor: 'rain',
  resolution: 'res',
  seed: 'seed',
  temperatureOffset: 'temp',
};

function clampSetting(name: SettingName, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return DEFAULT_SETTINGS[name];
  const range = SETTING_RANGES[name];
  const rounded = range.integer ? Math.round(value) : value;
  return Math.min(range.max, Math.max(range.min, rounded));
}

/** Settings from any partial input: a missing, non-numeric or non-finite value takes the default, and every value is clamped into its range. */
export function normalizeSettings(input: Partial<Record<SettingName, unknown>> = {}): PlanetSettings {
  const settings = { ...DEFAULT_SETTINGS };
  for (const name of SETTING_NAMES)
    settings[name] = clampSetting(name, input[name]);
  return settings;
}

export function settingsEqual(a: PlanetSettings, b: PlanetSettings): boolean {
  return SETTING_NAMES.every(name => a[name] === b[name]);
}

/** Whether a query string carries a seed. */
export function searchHasSeed(search: string): boolean {
  return Number.isFinite(parseNumber(new URLSearchParams(search).get(URL_KEYS.seed)));
}

/** Settings from a query string, over `base`; unreadable parameters are ignored and out-of-range ones clamped. */
export function settingsFromSearch(search: string, base: Partial<Record<SettingName, unknown>> = {}): PlanetSettings {
  const params = new URLSearchParams(search);
  const input: Partial<Record<SettingName, unknown>> = { ...base };
  for (const name of SETTING_NAMES) {
    const value = parseNumber(params.get(URL_KEYS[name]));
    if (Number.isFinite(value))
      input[name] = value;
  }
  return normalizeSettings(input);
}

/**
 * The query string for a planet: the seed and every setting that differs from
 * its default, plus those in `alwaysWrite` whatever their value (for a page whose
 * own defaults are not the app's). Parameters that are not settings (like
 * `webgl`) stay as in `baseSearch`.
 */
export function settingsToSearch(settings: PlanetSettings, baseSearch = '', alwaysWrite: readonly SettingName[] = []): string {
  const params = new URLSearchParams(baseSearch);
  for (const name of SETTING_NAMES) {
    const key = URL_KEYS[name];
    if (name === 'seed' || alwaysWrite.includes(name) || settings[name] !== DEFAULT_SETTINGS[name])
      params.set(key, String(settings[name]));
    else
      params.delete(key);
  }
  return `?${params.toString()}`;
}

/** Settings from the JSON the panel copies; null when the text is not a JSON object. */
export function settingsFromJson(text: string): PlanetSettings | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  }
  catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return null;
  return normalizeSettings(parsed);
}

export function settingsToJson(settings: PlanetSettings): string {
  return JSON.stringify(settings, null, 2);
}

function parseNumber(text: string | null): number {
  return text === null || text.trim() === '' ? Number.NaN : Number(text);
}
