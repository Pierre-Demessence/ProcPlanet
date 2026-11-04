// Colours, line styles and legends of the map modes. Every colour a legend
// shows is named by a label, and boundary types also differ by line style, so
// no meaning rests on colour alone.

import {
  BOUNDARY_COLLISION,
  BOUNDARY_ISLAND_ARC,
  BOUNDARY_RIDGE,
  BOUNDARY_RIFT,
  BOUNDARY_SUBDUCTION,
  BOUNDARY_TRANSFORM,
} from '@/planet/planet-data';

import type { MapMode } from './globe';

export const ELEVATION_PALETTE = {
  deepOcean: 0x16365F,
  highland: 0x8A7050,
  lowland: 0x5C9A4E,
  shallowOcean: 0x3F8FC4,
  snow: 0xF2F4F6,
};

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

const LEGENDS: Readonly<Record<MapMode, Legend>> = {
  elevation: {
    entries: [
      { label: 'Deep ocean (about 5 km down)', swatch: css(ELEVATION_PALETTE.deepOcean) },
      { label: 'Shallow ocean (down to the coast)', swatch: css(ELEVATION_PALETTE.shallowOcean) },
      { label: 'Lowland (from sea level)', swatch: css(ELEVATION_PALETTE.lowland) },
      { label: 'Highland (about 3 km)', swatch: css(ELEVATION_PALETTE.highland) },
      { label: 'Snow-capped peaks (above 4 km)', swatch: css(ELEVATION_PALETTE.snow) },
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
      { label: 'Darker tint: oceanic crust', swatch: `color-mix(in srgb, ${plateTintCss(5)} ${Math.round(OCEANIC_CRUST_SHADE * 100)}%, black)` },
      { label: 'Grey: not claimed by a plate yet', swatch: css(UNASSIGNED_TINT) },
      ...BOUNDARY_STYLES.map(style => ({ dash: style.dash, label: style.label })),
      { label: 'Arrow: direction of plate motion (longer is faster)', swatch: css(ARROW_COLOR) },
    ],
    title: 'Plates',
  },
};

export function legendFor(mode: MapMode): Legend {
  return LEGENDS[mode];
}
