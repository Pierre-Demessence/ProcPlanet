// The look knobs of the control panel: how the planet is drawn, as opposed to
// the settings that decide what it is. They are copied and pasted as JSON, so
// a tuned palette can become the defaults.

import { BIOMES } from '@/planet/biomes';
import { BIOME_COLORS } from '@/render/palettes';

export interface Look {
  /** Colour of each biome in the biomes mode as 0xRRGGBB, by biome name. */
  biomeColors: Record<string, number>;
  /** Depth in metres at which the sea in the biomes mode reaches its darkest colour. */
  oceanDepth: number;
  /** How strongly slopes darken or brighten the ground. */
  reliefShading: number;
}

export type LookKnob = 'oceanDepth' | 'reliefShading';

export const LOOK_RANGES: Readonly<Record<LookKnob, { max: number; min: number }>> = {
  oceanDepth: { max: 11000, min: 500 },
  reliefShading: { max: 40, min: 0 },
};

export function defaultLook(): Look {
  return {
    biomeColors: Object.fromEntries(BIOMES.map(biome => [biome.name, BIOME_COLORS[biome.id]!])),
    oceanDepth: 5000,
    reliefShading: 10,
  };
}

/** The biome colours by biome id, as the globe takes them. */
export function biomeColorsById(look: Look): Record<number, number> {
  return Object.fromEntries(BIOMES.map(biome => [biome.id, look.biomeColors[biome.name] ?? BIOME_COLORS[biome.id]!]));
}

/** Copies a look into another one in place, so controls bound to the target's objects stay bound. */
export function assignLook(target: Look, source: Look): void {
  Object.assign(target.biomeColors, source.biomeColors);
  target.oceanDepth = source.oceanDepth;
  target.reliefShading = source.reliefShading;
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0').toUpperCase()}`;

/** The look as JSON: colours as `#RRGGBB` strings by biome name. */
export function lookToJson(look: Look): string {
  return JSON.stringify({
    biomeColors: Object.fromEntries(Object.entries(look.biomeColors).map(([name, color]) => [name, hex(color)])),
    oceanDepth: look.oceanDepth,
    reliefShading: look.reliefShading,
  }, null, 2);
}

function clampKnob(knob: LookKnob, value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return fallback;
  const { max, min } = LOOK_RANGES[knob];
  return Math.min(max, Math.max(min, value));
}

/**
 * A look from JSON text, or null when the text is not a look. Anything missing or out of range falls
 * back to the default (knobs are clamped); unknown biome names and malformed colours are ignored.
 */
export function lookFromJson(text: string): Look | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  }
  catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return null;
  const input = parsed as Record<string, unknown>;
  const look = defaultLook();
  const colors = input.biomeColors;
  if (typeof colors === 'object' && colors !== null) {
    for (const [name, value] of Object.entries(colors)) {
      if (name in look.biomeColors && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
        look.biomeColors[name] = Number.parseInt(value.slice(1), 16);
    }
  }
  look.oceanDepth = clampKnob('oceanDepth', input.oceanDepth, look.oceanDepth);
  look.reliefShading = clampKnob('reliefShading', input.reliefShading, look.reliefShading);
  return look;
}
