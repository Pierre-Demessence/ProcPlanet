import type { PlanetData } from '../planet-data';
import type { Stage } from './stage';

import { SURFACE_GLACIER, SURFACE_ICE_SHEET, SURFACE_NONE, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, SURFACE_WETLAND } from '../planet-data';

// Water: what the ground sheds as runoff, how much each river carries, which
// lakes keep their water, and the special cover that follows from the climate
// (ice, wetlands, salt flats). It runs after the final climate and reads the
// eroded ground, the receivers the erosion stage left and the final
// temperature and rain. It changes no elevation, receiver or drainage area.

const SECONDS_PER_YEAR = 365.25 * 24 * 3600;
const MONTHS = 12;

/** Open water evaporates this share of the potential evaporation (the usual pan coefficient). */
const LAKE_EVAPORATION_FACTOR = 0.75;
/** Potential evaporation never falls below this, in millimetres a year, even in the polar cold. */
const MIN_POTENTIAL_EVAPORATION_MM = 50;
const MAX_TURC_TEMPERATURE_C = 35;

/** Land at or below this annual mean temperature keeps its ice all year. */
export const ICE_MAX_TEMPERATURE_C = -10;
/** Connected cold land at least this large, in square metres, is an ice sheet; smaller patches are glaciers. */
const ICE_SHEET_MIN_AREA_M2 = 5e11;
/** Sea at or below this annual mean air temperature freezes over. */
export const SEA_ICE_MAX_TEMPERATURE_C = -15;
/** Unfrozen land wetter than this and sloping less than that (rise over run, to its receiver) is a wetland. */
const WETLAND_MAX_SLOPE = 0.0002;
const WETLAND_MIN_RUNOFF_MM = 100;
/** A closed lake under less rain than this a year, in millimetres, dries into a salt flat. */
export const SALT_FLAT_MAX_RAIN_MM = 250;

/**
 * Potential evaporation in millimetres a year at an annual mean temperature
 * (Turc 1954): the most the air can take up, however wet the ground.
 */
export function potentialEvaporation(temperatureC: number): number {
  const t = Math.min(MAX_TURC_TEMPERATURE_C, temperatureC);
  return Math.max(MIN_POTENTIAL_EVAPORATION_MM, 300 + 25 * t + 0.05 * t ** 3);
}

/**
 * Runoff in millimetres a year from the yearly rain and the annual mean
 * temperature (Turc 1954): the rain minus what evaporates, never below zero.
 */
export function runoffOf(rainMm: number, temperatureC: number): number {
  if (rainMm <= 0)
    return 0;
  const limit = potentialEvaporation(temperatureC);
  const evaporated = rainMm <= 0.316 * limit ? rainMm : rainMm / Math.sqrt(0.9 + (rainMm / limit) ** 2);
  return Math.max(0, rainMm - evaporated);
}

export const waterStage: Stage = {
  label: 'Water',
  name: 'water',
  run(data, context) {
    const { grid, layers } = data;
    const { radius } = context.settings;
    const count = grid.cellCount;
    const squareMetres = radius * radius;
    const { elevation, lake, receiver } = layers;

    const rain = new Float32Array(count);
    const temperature = new Float32Array(count);
    for (let cell = 0; cell < count; cell++) {
      rain[cell] = (layers.precipitationJune[cell]! + layers.precipitationDecember[cell]!) / 2 * MONTHS;
      temperature[cell] = (layers.temperatureJune[cell]! + layers.temperatureDecember[cell]!) / 2;
    }

    // Runoff, and the water each cell adds in cubic metres a second. A lake cell adds its rain minus what
    // the lake surface evaporates, which may be negative.
    const lakeCount = data.lakes.length;
    const nodes = count + lakeCount;
    const water = new Float64Array(nodes);
    layers.runoff.fill(0);
    for (let cell = 0; cell < count; cell++) {
      if (elevation[cell]! < 0)
        continue;
      const area = grid.cellArea(cell) * squareMetres;
      const runoff = runoffOf(rain[cell]!, temperature[cell]!);
      layers.runoff[cell] = runoff;
      const id = lake[cell]!;
      const depth = id !== 0 ? rain[cell]! - LAKE_EVAPORATION_FACTOR * potentialEvaporation(temperature[cell]!) : runoff;
      const node = id !== 0 ? count + id - 1 : cell;
      water[node] = water[node]! + depth / 1000 * area / SECONDS_PER_YEAR;
    }
    context.progress(0.2);

    // Discharge down the receivers the erosion stage stored, each lake being one node that hands its net
    // inflow on to its outlet cell. A lake whose evaporation beats its inflow hands on nothing: it is closed.
    const next = new Int32Array(nodes).fill(-1);
    const waiting = new Int32Array(nodes);
    for (let cell = 0; cell < count; cell++) {
      const target = receiver[cell]!;
      if (elevation[cell]! < 0 || lake[cell] !== 0 || target < 0 || elevation[target]! < 0)
        continue;
      next[cell] = lake[target] !== 0 ? count + lake[target]! - 1 : target;
    }
    for (const entry of data.lakes) {
      if (entry.outlet >= 0)
        next[count + entry.id - 1] = entry.outlet;
    }
    for (let node = 0; node < nodes; node++) {
      if (next[node]! >= 0)
        waiting[next[node]!] = waiting[next[node]!]! + 1;
    }
    const queue = new Int32Array(nodes);
    let head = 0;
    let tail = 0;
    for (let node = 0; node < nodes; node++) {
      const isLand = node >= count || elevation[node]! >= 0;
      if (isLand && waiting[node] === 0)
        queue[tail++] = node;
    }
    const carried = new Float64Array(nodes);
    const closed = new Uint8Array(lakeCount + 1);
    while (head < tail) {
      const node = queue[head++]!;
      const total = water[node]!;
      carried[node] = node >= count ? Math.max(0, total) : total;
      if (node >= count && (carried[node] === 0 || data.lakes[node - count]!.outlet < 0))
        closed[node - count + 1] = 1;
      const target = next[node]!;
      if (target < 0)
        continue;
      water[target] = water[target]! + carried[node];
      waiting[target] = waiting[target]! - 1;
      if (waiting[target] === 0)
        queue[tail++] = target;
    }
    data.lakes = data.lakes.map(entry => closed[entry.id] === 1 ? { ...entry, closed: true, outlet: -1 } : entry);
    for (let cell = 0; cell < count; cell++) {
      const id = lake[cell]!;
      layers.discharge[cell] = elevation[cell]! < 0 ? 0 : id > 0 ? (closed[id] === 1 ? 0 : carried[count + id - 1]!) : carried[cell]!;
    }
    context.progress(0.6);
    context.snapshot(['receiver', 'lake', 'runoff', 'discharge']);

    classifySurface(data, radius, rain, temperature);
    context.progress(1);
    context.snapshot(['surface']);
  },
};

/** Writes the `surface` layer: ice, wetlands and salt flats on land, sea ice on the sea. */
function classifySurface(data: PlanetData, radius: number, rain: Float32Array, temperature: Float32Array): void {
  const { grid, layers } = data;
  const { elevation, lake, surface } = layers;
  const count = grid.cellCount;
  const squareMetres = radius * radius;
  const neighbors = grid.neighborTable();
  surface.fill(SURFACE_NONE);

  // Sea ice, and the cold land: connected patches are an ice sheet when large and glaciers when small.
  const cold = new Uint8Array(count);
  for (let cell = 0; cell < count; cell++) {
    if (elevation[cell]! < 0) {
      if (temperature[cell]! <= SEA_ICE_MAX_TEMPERATURE_C)
        surface[cell] = SURFACE_SEA_ICE;
    }
    else if (lake[cell] === 0 && temperature[cell]! <= ICE_MAX_TEMPERATURE_C) {
      cold[cell] = 1;
    }
  }
  const members = new Int32Array(count);
  for (let start = 0; start < count; start++) {
    if (cold[start] !== 1)
      continue;
    let size = 0;
    let area = 0;
    members[size++] = start;
    cold[start] = 2;
    for (let at = 0; at < size; at++) {
      const cell = members[at]!;
      area += grid.cellArea(cell) * squareMetres;
      for (let k = 0; k < 4; k++) {
        const other = neighbors[cell * 4 + k]!;
        if (cold[other] === 1) {
          cold[other] = 2;
          members[size++] = other;
        }
      }
    }
    const kind = area >= ICE_SHEET_MIN_AREA_M2 ? SURFACE_ICE_SHEET : SURFACE_GLACIER;
    for (let at = 0; at < size; at++)
      surface[members[at]!] = kind;
  }

  // Salt flats: the bed of a closed lake under a dry sky.
  const lakeRain = new Float64Array(data.lakes.length + 1);
  const lakeCells = new Int32Array(data.lakes.length + 1);
  for (let cell = 0; cell < count; cell++) {
    if (lake[cell] !== 0) {
      lakeRain[lake[cell]!] = lakeRain[lake[cell]!]! + rain[cell]!;
      lakeCells[lake[cell]!] = lakeCells[lake[cell]!]! + 1;
    }
  }
  for (let cell = 0; cell < count; cell++) {
    const id = lake[cell]!;
    if (id !== 0 && data.lakes[id - 1]!.closed && lakeRain[id]! / lakeCells[id]! < SALT_FLAT_MAX_RAIN_MM)
      surface[cell] = SURFACE_SALT_FLAT;
  }

  // Wetlands: flat, wet, unfrozen ground that drains slowly.
  for (let cell = 0; cell < count; cell++) {
    const target = layers.receiver[cell]!;
    if (surface[cell] !== SURFACE_NONE || elevation[cell]! < 0 || lake[cell] !== 0 || target < 0)
      continue;
    if (temperature[cell]! <= 0 || layers.runoff[cell]! < WETLAND_MIN_RUNOFF_MM)
      continue;
    const width = radius * Math.sqrt(grid.cellArea(cell));
    const drop = elevation[cell]! - Math.max(0, elevation[target]!);
    if (drop / width <= WETLAND_MAX_SLOPE)
      surface[cell] = SURFACE_WETLAND;
  }
}
