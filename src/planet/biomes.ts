// Biomes: the kind of ground cover a climate and a place give. The ids are the
// values of the `biome` layer; names are for legends and the hover readout.
// Colours belong to renderers (src/render/palettes.ts), not here.

/** A cell the biome stage has not classified yet, seen while a watched run fills the biomes in. */
export const BIOME_NONE = 0;
export const BIOME_OCEAN = 1;
export const BIOME_SEA_ICE = 2;
export const BIOME_LAKE = 3;
/** Land frozen all year: an ice sheet or a glacier. */
export const BIOME_ICE = 4;
/** The bed of a closed lake in a dry climate. */
export const BIOME_SALT_FLAT = 5;
export const BIOME_TUNDRA = 6;
export const BIOME_BOREAL_FOREST = 7;
export const BIOME_TEMPERATE_FOREST = 8;
export const BIOME_TEMPERATE_RAINFOREST = 9;
export const BIOME_TEMPERATE_GRASSLAND = 10;
export const BIOME_MEDITERRANEAN = 11;
export const BIOME_COLD_DESERT = 12;
export const BIOME_HOT_DESERT = 13;
export const BIOME_DRY_SHRUBLAND = 14;
export const BIOME_SAVANNA = 15;
export const BIOME_TROPICAL_DRY_FOREST = 16;
export const BIOME_TROPICAL_RAINFOREST = 17;
export const BIOME_MARSH = 18;
export const BIOME_MANGROVE = 19;
/** Meadow and scrub above the tree line of a mountain. */
export const BIOME_ALPINE = 20;
/** Peaks too cold and steep for anything to grow. */
export const BIOME_BARE_ROCK = 21;

export interface Biome {
  id: number;
  /** One line on what the biome is, for the legend. */
  name: string;
  description: string;
}

/** Every biome a cell can have, in id order, `BIOME_NONE` excluded. */
export const BIOMES: readonly Biome[] = [
  { description: 'sea, darker where deeper', id: BIOME_OCEAN, name: 'Ocean' },
  { description: 'frozen sea', id: BIOME_SEA_ICE, name: 'Sea ice' },
  { description: 'water on land', id: BIOME_LAKE, name: 'Lake' },
  { description: 'land frozen all year', id: BIOME_ICE, name: 'Ice sheet or glacier' },
  { description: 'dried-out lake bed', id: BIOME_SALT_FLAT, name: 'Salt flat' },
  { description: 'cold, treeless plain', id: BIOME_TUNDRA, name: 'Tundra' },
  { description: 'cold conifer forest', id: BIOME_BOREAL_FOREST, name: 'Boreal forest' },
  { description: 'mild, moist, leafy forest', id: BIOME_TEMPERATE_FOREST, name: 'Temperate forest' },
  { description: 'cool, very wet forest', id: BIOME_TEMPERATE_RAINFOREST, name: 'Temperate rainforest' },
  { description: 'mild, semi-dry plains', id: BIOME_TEMPERATE_GRASSLAND, name: 'Temperate grassland' },
  { description: 'dry summers, wet winters', id: BIOME_MEDITERRANEAN, name: 'Mediterranean shrubland' },
  { description: 'dry and cold', id: BIOME_COLD_DESERT, name: 'Cold desert' },
  { description: 'dry and hot', id: BIOME_HOT_DESERT, name: 'Hot desert' },
  { description: 'semi-dry scrub', id: BIOME_DRY_SHRUBLAND, name: 'Dry shrubland' },
  { description: 'warm grassland with scattered trees', id: BIOME_SAVANNA, name: 'Savanna' },
  { description: 'warm forest with a dry season', id: BIOME_TROPICAL_DRY_FOREST, name: 'Tropical dry forest' },
  { description: 'hot, wet all year', id: BIOME_TROPICAL_RAINFOREST, name: 'Tropical rainforest' },
  { description: 'flat, wet ground', id: BIOME_MARSH, name: 'Marsh' },
  { description: 'tropical tidal swamp', id: BIOME_MANGROVE, name: 'Mangrove' },
  { description: 'above the tree line', id: BIOME_ALPINE, name: 'Alpine' },
  { description: 'too cold for plants', id: BIOME_BARE_ROCK, name: 'Bare rock' },
];

/** The starter biomes of the generation recipe: every one of them appears across a sample of planets. */
export const STARTER_BIOMES: readonly number[] = [
  BIOME_ICE,
  BIOME_TUNDRA,
  BIOME_BOREAL_FOREST,
  BIOME_TEMPERATE_FOREST,
  BIOME_TEMPERATE_RAINFOREST,
  BIOME_TEMPERATE_GRASSLAND,
  BIOME_MEDITERRANEAN,
  BIOME_COLD_DESERT,
  BIOME_HOT_DESERT,
  BIOME_DRY_SHRUBLAND,
  BIOME_SAVANNA,
  BIOME_TROPICAL_DRY_FOREST,
  BIOME_TROPICAL_RAINFOREST,
  BIOME_MARSH,
  BIOME_MANGROVE,
  BIOME_ALPINE,
  BIOME_BARE_ROCK,
];

export function biomeName(id: number): string {
  return BIOMES.find(biome => biome.id === id)?.name ?? 'Unknown';
}

// Thresholds. Rain figures are tuned to this generator's climate, which is drier than Earth's
// (backlog B14), not to textbook values; M1.9 tunes them together with the climate.

/** A warmest season (a three-month mean, so cooler than the hottest month) under this, in degrees, is too cold for trees: tundra, or alpine ground on a mountain. */
export const TREE_LINE_WARM_C = 7;
/** Ground this high above the sea, above the tree line, is alpine or bare rock instead of lowland tundra. */
export const ALPINE_MIN_ELEVATION_M = 1200;
/** Above the tree line, a yearly mean under this leaves only bare rock. */
export const BARE_ROCK_MAX_TEMPERATURE_C = -4;
/** Ground this high is bare rock whatever the climate. */
export const BARE_ROCK_MIN_ELEVATION_M = 5000;
/** Yearly rain in millimetres below which land is a desert: this much at 0 °C, plus more per degree above it. */
const DESERT_BASE_MM = 120;
const DESERT_PER_DEGREE_MM = 7;
/** Land with less than this many times the desert limit of rain is dry shrubland. */
const SHRUBLAND_FACTOR = 2;
/** Mild land with at least this many times the desert limit of rain is forest, with less it is grassland. */
const FOREST_FACTOR = 3;
/** A desert with a yearly mean at or above this is hot. */
export const HOT_DESERT_MIN_TEMPERATURE_C = 18;
/** Tropical land has a coldest season at or above `TROPICAL_MIN_COLD_C` and a yearly mean at or above `TROPICAL_MIN_MEAN_C`. */
const TROPICAL_MIN_COLD_C = 15;
export const TROPICAL_MIN_MEAN_C = 20;
/** A tropical month with less rain than this, in millimetres, is dry. */
const DRY_MONTH_MM = 40;
const RAINFOREST_MIN_MM = 1000;
const TROPICAL_FOREST_MIN_MM = 700;
/** Cool, very wet land with mild winters grows temperate rainforest. */
const TEMPERATE_RAINFOREST_MIN_MM = 1000;
/** Land with a yearly mean under this and a warm summer is boreal forest. */
const BOREAL_MAX_MEAN_C = 7;
/** Mediterranean: a warm-season month under this many millimetres and a small share of the cool-season month's rain. */
const MEDITERRANEAN_DRY_MONTH_MM = 25;
const MEDITERRANEAN_DRY_SHARE = 0.3;
const MEDITERRANEAN_MIN_MEAN_C = 9;
const MEDITERRANEAN_MAX_MEAN_C = 22;
const MEDITERRANEAN_MAX_MM = 900;

/** The climate and ground of one dry-land cell outside special cover (ice, lakes, wetlands). */
export interface LandSample {
  /** Height above sea level, metres. */
  elevation: number;
  /** Millimetres per month around each solstice. */
  rainDecember: number;
  rainJune: number;
  /** Degrees Celsius around each solstice. */
  temperatureDecember: number;
  temperatureJune: number;
}

/** Yearly rain in millimetres under which land of this yearly mean temperature is a desert. */
export function desertLimitMm(meanTemperatureC: number): number {
  return DESERT_BASE_MM + DESERT_PER_DEGREE_MM * Math.max(0, meanTemperatureC);
}

/**
 * The biome of dry land from its two-season climate and its height: a Whittaker-style reading of the
 * yearly mean temperature against the yearly rain, refined by the tree line (altitude), by a dry
 * season (savanna, tropical dry forest) and by a dry summer (Mediterranean).
 */
export function classifyLand(sample: LandSample): number {
  const { elevation, rainDecember, rainJune, temperatureDecember, temperatureJune } = sample;
  const mean = (temperatureJune + temperatureDecember) / 2;
  const warmest = Math.max(temperatureJune, temperatureDecember);
  const coldest = Math.min(temperatureJune, temperatureDecember);
  const rain = (rainJune + rainDecember) * 6;
  const driestMonth = Math.min(rainJune, rainDecember);
  const warmSeasonRain = temperatureJune >= temperatureDecember ? rainJune : rainDecember;
  const coolSeasonRain = temperatureJune >= temperatureDecember ? rainDecember : rainJune;
  const desertLimit = desertLimitMm(mean);

  if (elevation >= BARE_ROCK_MIN_ELEVATION_M)
    return BIOME_BARE_ROCK;
  if (warmest < TREE_LINE_WARM_C) {
    if (rain < desertLimit)
      return BIOME_COLD_DESERT;
    if (elevation >= ALPINE_MIN_ELEVATION_M)
      return mean < BARE_ROCK_MAX_TEMPERATURE_C ? BIOME_BARE_ROCK : BIOME_ALPINE;
    return BIOME_TUNDRA;
  }
  if (rain < desertLimit)
    return mean >= HOT_DESERT_MIN_TEMPERATURE_C ? BIOME_HOT_DESERT : BIOME_COLD_DESERT;
  if (rain < desertLimit * SHRUBLAND_FACTOR)
    return BIOME_DRY_SHRUBLAND;
  if (coldest >= TROPICAL_MIN_COLD_C && mean >= TROPICAL_MIN_MEAN_C) {
    if (rain >= RAINFOREST_MIN_MM && driestMonth >= DRY_MONTH_MM)
      return BIOME_TROPICAL_RAINFOREST;
    return rain >= TROPICAL_FOREST_MIN_MM ? BIOME_TROPICAL_DRY_FOREST : BIOME_SAVANNA;
  }
  if (mean < BOREAL_MAX_MEAN_C)
    return BIOME_BOREAL_FOREST;
  if (mean >= MEDITERRANEAN_MIN_MEAN_C && mean <= MEDITERRANEAN_MAX_MEAN_C && rain <= MEDITERRANEAN_MAX_MM
    && warmSeasonRain < MEDITERRANEAN_DRY_MONTH_MM && warmSeasonRain < coolSeasonRain * MEDITERRANEAN_DRY_SHARE) {
    return BIOME_MEDITERRANEAN;
  }
  if (rain >= TEMPERATE_RAINFOREST_MIN_MM && coldest >= 0 && mean < TROPICAL_MIN_MEAN_C)
    return BIOME_TEMPERATE_RAINFOREST;
  return rain >= desertLimit * FOREST_FACTOR ? BIOME_TEMPERATE_FOREST : BIOME_TEMPERATE_GRASSLAND;
}
