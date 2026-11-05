// Colours, line styles and legends of the map modes. Every colour a legend
// shows is named by a label, and boundary types also differ by line style, so
// no meaning rests on colour alone.

import {
  BIOME_ALPINE,
  BIOME_BARE_ROCK,
  BIOME_BOREAL_FOREST,
  BIOME_COLD_DESERT,
  BIOME_DRY_SHRUBLAND,
  BIOME_HOT_DESERT,
  BIOME_ICE,
  BIOME_LAKE,
  BIOME_MANGROVE,
  BIOME_MARSH,
  BIOME_MEDITERRANEAN,
  BIOME_NONE,
  BIOME_OCEAN,
  BIOME_SALT_FLAT,
  BIOME_SAVANNA,
  BIOME_SEA_ICE,
  BIOME_TEMPERATE_FOREST,
  BIOME_TEMPERATE_GRASSLAND,
  BIOME_TEMPERATE_RAINFOREST,
  BIOME_TROPICAL_DRY_FOREST,
  BIOME_TROPICAL_RAINFOREST,
  BIOME_TUNDRA,
  BIOMES,
} from '@/planet/biomes';
import {
  BOUNDARY_COLLISION,
  BOUNDARY_ISLAND_ARC,
  BOUNDARY_RIDGE,
  BOUNDARY_RIFT,
  BOUNDARY_SUBDUCTION,
  BOUNDARY_TRANSFORM,
} from '@/planet/planet-data';

import type { MapMode, Season } from './globe';

export const ELEVATION_PALETTE = {
  deepOcean: 0x16365F,
  highland: 0x8A7050,
  lowland: 0x5C9A4E,
  shallowOcean: 0x3F8FC4,
  snow: 0xF2F4F6,
};

/** Water and ice in the elevation mode, over the ground colours. */
export const WATER_PALETTE = {
  ice: 0xDCEEFB,
  lake: 0x5FC4E0,
  river: 0x2A6FB5,
  saltFlat: 0xE9DEC6,
  seaIce: 0xC3DAE8,
};

/**
 * Flat stylized colour of each biome in the biomes mode. The ocean entry is the colour of shallow
 * water: the sea darkens towards the depths from it. Biomes are named in the legend and the hover
 * readout, so no meaning rests on colour; the colours still differ in lightness where hues are close.
 */
export const BIOME_COLORS: Readonly<Record<number, number>> = {
  [BIOME_NONE]: 0x808080,
  [BIOME_OCEAN]: 0x3F8FC4,
  [BIOME_SEA_ICE]: 0xC3DAE8,
  [BIOME_LAKE]: 0x5FC4E0,
  [BIOME_ICE]: 0xF4F7FA,
  [BIOME_SALT_FLAT]: 0xE9DEC6,
  [BIOME_TUNDRA]: 0xA7B39A,
  [BIOME_BOREAL_FOREST]: 0x2F5D45,
  [BIOME_TEMPERATE_FOREST]: 0x4E8F3F,
  [BIOME_TEMPERATE_RAINFOREST]: 0x1F6B6B,
  [BIOME_TEMPERATE_GRASSLAND]: 0xA6C25A,
  [BIOME_MEDITERRANEAN]: 0x9C8A3E,
  [BIOME_COLD_DESERT]: 0xB8B0A2,
  [BIOME_HOT_DESERT]: 0xEBD08A,
  [BIOME_DRY_SHRUBLAND]: 0xB08D4A,
  [BIOME_SAVANNA]: 0xD4C250,
  [BIOME_TROPICAL_DRY_FOREST]: 0x7A8F2E,
  [BIOME_TROPICAL_RAINFOREST]: 0x0F7A3E,
  [BIOME_MARSH]: 0x5E9A94,
  [BIOME_MANGROVE]: 0x7B5C8E,
  [BIOME_ALPINE]: 0xC2B8A0,
  [BIOME_BARE_ROCK]: 0x6E6A66,
};

export interface RampStop {
  color: number;
  value: number;
}

/**
 * Colour ramps of the continuous map modes: piecewise linear between stops, in
 * sRGB. Every ramp also changes in lightness (the temperature ramp rises to
 * its pale middle at freezing and falls again), so a reading never rests on
 * hue alone.
 */
/** Surface air temperature in degrees Celsius: dark blue, pale blue at freezing, yellow, orange, dark red. */
export const TEMPERATURE_RAMP: readonly RampStop[] = [
  { color: 0x1B2A6B, value: -40 },
  { color: 0x3F72B8, value: -20 },
  { color: 0xD6ECF7, value: 0 },
  { color: 0xF6E27A, value: 10 },
  { color: 0xF0963C, value: 20 },
  { color: 0xC8402A, value: 30 },
  { color: 0x6E1414, value: 40 },
];
/** Precipitation in millimetres per month: pale sand to dark navy. */
export const PRECIPITATION_RAMP: readonly RampStop[] = [
  { color: 0xF2E6B8, value: 0 },
  { color: 0xD9D58B, value: 10 },
  { color: 0x8CC08F, value: 30 },
  { color: 0x3F9AA6, value: 70 },
  { color: 0x2A5F9E, value: 150 },
  { color: 0x1B2A5E, value: 300 },
];
/** Wind speed in metres per second: near white to dark purple. */
export const WIND_RAMP: readonly RampStop[] = [
  { color: 0xF4F0EA, value: 0 },
  { color: 0xD5C3E0, value: 3 },
  { color: 0x9F7DBF, value: 6 },
  { color: 0x6A3F96, value: 9 },
  { color: 0x331A5E, value: 12 },
];

/**
 * Drainage area as the base-10 logarithm of square kilometres: pale for a hillside to dark blue for the
 * basin of a great river. The area spans five orders of magnitude, hence the log scale.
 */
export const DRAINAGE_RAMP: readonly RampStop[] = [
  { color: 0xF3EBCB, value: 3 },
  { color: 0xB4D6A4, value: 4 },
  { color: 0x4FA9B0, value: 5 },
  { color: 0x2B63A3, value: 6 },
  { color: 0x141F55, value: 7 },
];

/** The colour of a ramp at a value (clamped to the ramp's ends), as red, green and blue in 0 to 255. */
export function rampRgb(ramp: readonly RampStop[], value: number): [number, number, number] {
  const last = ramp.length - 1;
  if (value <= ramp[0]!.value)
    return hexToRgb(ramp[0]!.color);
  if (value >= ramp[last]!.value)
    return hexToRgb(ramp[last]!.color);
  let k = 1;
  while (value > ramp[k]!.value)
    k++;
  const from = ramp[k - 1]!;
  const to = ramp[k]!;
  const share = (value - from.value) / (to.value - from.value);
  const a = hexToRgb(from.color);
  const b = hexToRgb(to.color);
  return [0, 1, 2].map(channel => a[channel]! + (b[channel]! - a[channel]!) * share) as [number, number, number];
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xFF, (hex >> 8) & 0xFF, hex & 0xFF];
}

/** CIE lightness (0 to 100) of an sRGB colour, for checking that a ramp changes in lightness. */
export function lightnessOf([r, g, b]: readonly [number, number, number]): number {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : y * 24389 / 27;
}

/** One tint per cube face, paired with the face name in the hover readout. */
export const FACE_TINTS = [0xD9534F, 0xE08A3C, 0xD8C13B, 0x4FAF5E, 0x3C8FD9, 0x9060C8];

/** Colour of a cell no plate has claimed yet. */
export const UNASSIGNED_TINT = 0x808080;
/** Brightness of oceanic crust in the plates mode, against 1 for continental crust. */
export const OCEANIC_CRUST_SHADE = 0.72;
/** The plates mode's boundary lines, and the arrows that show plate motion. */
export const BOUNDARY_LINE_COLOR = 0x10141A;
export const ARROW_COLOR = 0x10141A;
export const ARROW_OUTLINE_COLOR = 0xFFFFFF;

/** Golden-ratio spacing of hues, so plates with nearby ids still look different. */
const GOLDEN = 0.618034;

/** The cosine palette behind `plateTint`: the same maths runs in the shader. */
export function plateTintRgb(id: number): [number, number, number] {
  const hue = id * GOLDEN + 0.07;
  return [0, 1 / 3, 2 / 3].map(offset => 0.55 + 0.35 * Math.cos(2 * Math.PI * (hue + offset))) as [number, number, number];
}

/** The tint of a plate as a CSS colour. */
export function plateTintCss(id: number): string {
  const [r, g, b] = plateTintRgb(id);
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
}

export interface BoundaryStyle {
  /** On and off lengths in turn, in degrees along the line: the same pattern the shader draws and the legend shows. */
  dash: readonly number[];
  label: string;
  /** Short name, for the hover readout. */
  name: string;
  type: number;
}

/** A line style for each boundary type, so the types are told apart without colour. */
export const BOUNDARY_STYLES: readonly BoundaryStyle[] = [
  { dash: [3], label: 'Continents colliding: mountain belt (solid)', name: 'Collision belt', type: BOUNDARY_COLLISION },
  { dash: [2, 1], label: 'Ocean under continent: coastal range (long dashes)', name: 'Subduction coast', type: BOUNDARY_SUBDUCTION },
  { dash: [0.5, 0.75, 0.5, 0.75], label: 'Ocean under ocean: island arc (dots)', name: 'Island arc', type: BOUNDARY_ISLAND_ARC },
  { dash: [1.5, 0.5, 0.5, 0.5], label: 'Oceans separating: ridge (dash and dot)', name: 'Mid-ocean ridge', type: BOUNDARY_RIDGE },
  { dash: [0.4, 1.6], label: 'Continent splitting: rift (sparse dots)', name: 'Rift', type: BOUNDARY_RIFT },
  { dash: [0.9, 0.9, 0.9, 0.9], label: 'Sliding past: fault (short dashes)', name: 'Fault', type: BOUNDARY_TRANSFORM },
];

/** The length of one repeat of a boundary pattern, in degrees. */
export function dashPeriod(dash: readonly number[]): number {
  return dash.length === 1 ? dash[0]! : dash.reduce((sum, length) => sum + length, 0);
}

/** Whether a position (in degrees, any value) falls on the drawn part of a pattern. */
export function dashIsOn(dash: readonly number[], position: number): boolean {
  if (dash.length === 1)
    return true;
  const period = dashPeriod(dash);
  let at = ((position % period) + period) % period;
  for (let k = 0; k < dash.length; k++) {
    if (at < dash[k]!)
      return k % 2 === 0;
    at -= dash[k]!;
  }
  return false;
}

export interface LegendEntry {
  /** On and off lengths of a line sample; the entry is a line instead of a colour square. */
  dash?: readonly number[];
  label: string;
  /** CSS colour of the swatch. */
  swatch?: string;
}

export interface Legend {
  entries: readonly LegendEntry[];
  title: string;
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** A legend swatch for a ramp value, as a CSS colour. */
function rampSwatch(ramp: readonly RampStop[], value: number): string {
  const [r, g, b] = rampRgb(ramp, value);
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
}

const SEASON_TITLES: Readonly<Record<Season, string>> = {
  annual: 'yearly mean',
  december: 'December',
  june: 'June',
};

/** Temperature legend: each stop of the ramp with its value in words. */
const TEMPERATURE_LABELS = ['-40 °C or colder', '-20 °C: bitter cold', '0 °C: freezing', '10 °C: cool', '20 °C: warm', '30 °C: hot', '40 °C or hotter'];
const PRECIPITATION_LABELS = ['0 mm per month: dry', '10 mm: very dry', '30 mm: dry', '70 mm: moderate', '150 mm: wet', '300 mm or more: soaked'];
const DRAINAGE_LABELS = ['1,000 km² or less: a hillside', '10,000 km²: a stream', '100,000 km²: a river', '1 million km²: a great river', '10 million km² or more: a continental basin'];
const WIND_LABELS = ['0 m/s: calm', '3 m/s: light breeze', '6 m/s: fresh breeze', '9 m/s: strong wind', '12 m/s or more: gale'];

function rampEntries(ramp: readonly RampStop[], labels: readonly string[]): LegendEntry[] {
  return ramp.map((stop, k) => ({ label: labels[k]!, swatch: rampSwatch(ramp, stop.value) }));
}

const LEGENDS: Readonly<Record<Exclude<MapMode, 'biomes'>, Legend>> = {
  drainage: {
    entries: [
      ...rampEntries(DRAINAGE_RAMP, DRAINAGE_LABELS),
      { label: 'Ocean colours: the sea, drained by nothing', swatch: css(ELEVATION_PALETTE.shallowOcean) },
    ],
    title: 'Drainage area',
  },
  elevation: {
    entries: [
      { label: 'Deep ocean (about 5 km down)', swatch: css(ELEVATION_PALETTE.deepOcean) },
      { label: 'Shallow ocean (down to the coast)', swatch: css(ELEVATION_PALETTE.shallowOcean) },
      { label: 'Lowland (from sea level)', swatch: css(ELEVATION_PALETTE.lowland) },
      { label: 'Highland (about 3 km)', swatch: css(ELEVATION_PALETTE.highland) },
      { label: 'Snow-capped peaks (above 4 km)', swatch: css(ELEVATION_PALETTE.snow) },
      { label: 'Lake', swatch: css(WATER_PALETTE.lake) },
      { dash: [3], label: 'River (a wider line carries more water)' },
      { label: 'Ice sheet or glacier (land frozen all year)', swatch: css(WATER_PALETTE.ice) },
      { label: 'Sea ice (frozen sea)', swatch: css(WATER_PALETTE.seaIce) },
      { label: 'Salt flat (dried-out lake bed)', swatch: css(WATER_PALETTE.saltFlat) },
    ],
    title: 'Elevation',
  },
  grid: {
    entries: ['+X', '-X', '+Y', '-Y', '+Z', '-Z'].map((name, face) => ({ label: `Face ${name}`, swatch: css(FACE_TINTS[face]!) })),
    title: 'Grid',
  },
  plates: {
    entries: [
      { label: 'Each tint is one plate (hover for its number)', swatch: plateTintCss(2) },
      { label: 'Brighter tint: continental crust', swatch: plateTintCss(5) },
      // Mixed in linear light, as the shader shades the tint; in sRGB the swatch came out darker than the globe.
      { label: 'Darker tint: oceanic crust', swatch: `color-mix(in srgb-linear, ${plateTintCss(5)} ${Math.round(OCEANIC_CRUST_SHADE * 100)}%, black)` },
      { label: 'Grey: not claimed by a plate yet', swatch: css(UNASSIGNED_TINT) },
      ...BOUNDARY_STYLES.map(style => ({ dash: style.dash, label: style.label })),
      { label: 'Arrow: direction of plate motion (longer is faster)', swatch: css(ARROW_COLOR) },
    ],
    title: 'Plates',
  },
  precipitation: {
    entries: rampEntries(PRECIPITATION_RAMP, PRECIPITATION_LABELS),
    title: 'Precipitation',
  },
  temperature: {
    entries: rampEntries(TEMPERATURE_RAMP, TEMPERATURE_LABELS),
    title: 'Temperature',
  },
  wind: {
    entries: [
      ...rampEntries(WIND_RAMP, WIND_LABELS),
      { label: 'Arrow: direction the wind blows towards (longer is stronger)', swatch: css(ARROW_COLOR) },
    ],
    title: 'Wind',
  },
};

const SEASONAL_MODES: readonly MapMode[] = ['precipitation', 'temperature', 'wind'];

/** The biomes legend: every biome with its colour and a few words on what it is, and the river line. */
function biomesLegend(colors: Readonly<Record<number, number>>): Legend {
  return {
    entries: [
      ...BIOMES.map(biome => ({ label: `${biome.name}: ${biome.description}`, swatch: css(colors[biome.id] ?? BIOME_COLORS[BIOME_NONE]!) })),
      { dash: [3], label: 'River (a wider line carries more water)' },
    ],
    title: 'Biomes',
  };
}

/**
 * The legend of a map mode; the modes that follow the seasons say which one they show. The biomes
 * legend uses the given colours, which the look panel can change.
 */
export function legendFor(mode: MapMode, season: Season = 'annual', biomeColors: Readonly<Record<number, number>> = BIOME_COLORS): Legend {
  if (mode === 'biomes')
    return biomesLegend(biomeColors);
  const legend = LEGENDS[mode];
  return SEASONAL_MODES.includes(mode) ? { ...legend, title: `${legend.title}, ${SEASON_TITLES[season]}` } : legend;
}
