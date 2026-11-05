import { perlin3D } from '@pierre/ecs/modules/noise';

import type { Stage } from './stage';

import { propagateDistance } from '../distance';
import { CubeSphereGrid } from '../grid';
import { GridTransfer } from '../grid-transfer';

// Climate for the two solstices (June and December), as a heuristic in the
// spirit of mapgen4 and Azgaar's generator: sunlight sets the temperature,
// belts of wind (and monsoons, where land and sea heat up differently) carry
// moisture off the sea, and the air rains it out where it rises: over the
// tropical belt and the polar front, and against slopes. Sinking air and the
// lee of ranges stay dry. The wind and moisture work runs on a coarser grid
// (`CLIMATE_RESOLUTION`) because it sweeps the grid hundreds of times and its
// results are smooth anyway.

/** Cells per face edge of the grid the moisture is swept on. */
export const CLIMATE_RESOLUTION = 64;

/** Degrees Celsius lost per kilometre of height on land. */
export const LAPSE_RATE = 6.5;

const RAD = Math.PI / 180;
const SEASONS = 2;
const JUNE = 0;

/**
 * Earth's sea-level yearly mean temperature by latitude, as (degrees of latitude, °C): the curve the
 * yearly mean is fitted to. `ANNUAL_TEMPERATURE` places each point at the sunlight its latitude gets
 * at Earth's tilt.
 */
const EARTH_YEARLY_MEANS: readonly (readonly [number, number])[] = [[90, -24], [60, -1], [45, 9], [30, 21], [0, 27]];
/** Earth's axial tilt in degrees, the tilt those yearly means belong to. */
const EARTH_TILT = 23.44;
/** Yearly mean in degrees where no sunlight falls at all. */
const SUNLESS_C = -60;
/** Degrees per unit of yearly sunlight above what Earth's equator gets (an upright planet's equator, a strongly tilted one's tropics). */
const HOT_SLOPE = 20;
/** Seasonal swing in degrees per unit of sunlight difference over the sea and, far inland, over land. */
const SWING_SEA = 10;
const SWING_LAND = 30;
/** Distance from the sea at which land has its full continental swing, in metres. */
const CONTINENTAL_M = 2_500_000;
/** The thermal equator follows the sun this far (as a share of the tilt). */
const ITCZ_SHIFT = 0.4;
/** Largest warm or cold anomaly of a coastal current, in degrees. */
const CURRENT_AMPLITUDE = 5;
/** How far a current's effect reaches over the sea and, inland, over land (metres). */
const CURRENT_SEA_M = 1_200_000;
const CURRENT_LAND_M = 800_000;
/** Smooth wobble of the wind belts, in degrees of latitude, and of temperature, in degrees. */
const BELT_WOBBLE = 5;
const TEMPERATURE_WOBBLE = 1.5;

/** Wind: peak speeds of the trades, westerlies and polar easterlies, and the cross-belt drift (m/s). */
const BELT_U = [-5, 7, -3.5] as const;
const BELT_V = [-2.5, 3, -2] as const;
const MONSOON_SPEED = 4;
const MONSOON_SEA_M = 1_000_000;
const MONSOON_LAND_M = 1_800_000;
/** Fastest wind component the moisture sweep allows, for its stability. */
const MAX_WIND = 12;

/** Moisture: the column's capacity in millimetres at 25 °C and its growth per degree. */
const CAPACITY_MM = 40;
const CAPACITY_PER_DEGREE = 0.0693;
/** Evaporation from open sea at 25 °C, in millimetres per second (7 mm a day). */
const EVAPORATION = 7 / 86_400;
/** Its growth per degree: slower than the column's capacity, since cold seas are windier. */
const EVAPORATION_PER_DEGREE = 0.04;
/** Rain rates in 1 / s: a slow drizzle everywhere, the tropical belt and polar front, and per m/s of air pushed up a slope per metre. */
const RAIN_BASE = 1.5e-7;
const RAIN_RISING = 5e-6;
const RAIN_OROGRAPHIC = 4e-4;
/** Rate in 1 / s at which fully sinking air loses its moisture (the subtropical belts). */
const RAIN_SINKING = 3e-6;
/** Share of the rain over land that evaporates again. */
const RECYCLING = 0.6;
const SECONDS_PER_MONTH = 30 * 86_400;
const COURANT = 0.45;
/** Sweeps per coarse cell of resolution, so the air crosses about the same distance whatever the grid. */
const SWEEPS_PER_CELL = 5;
const SNAPSHOTS = 5;

const TEMPERATURE_LAYERS = ['temperatureJune', 'temperatureDecember'] as const;
const PRECIPITATION_LAYERS = ['precipitationJune', 'precipitationDecember'] as const;
const WIND_LAYERS = ['windEastJune', 'windNorthJune', 'windEastDecember', 'windNorthDecember'] as const;

function smoothstep(low: number, high: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/**
 * Sunlight on a latitude (radians) when the sun stands over latitude `declination`,
 * averaged over the day, where the equator at an equinox gets 1.
 */
function daylightMean(latitude: number, declination: number): number {
  const sinLat = Math.sin(latitude);
  const cosLat = Math.cos(latitude);
  const sinDec = Math.sin(declination);
  const cosDec = Math.cos(declination);
  // Half the day's length as an angle: 0 in polar night, pi in polar day.
  const denominator = cosLat * cosDec;
  const cosHalfDay = denominator < 1e-9 ? -Math.sign(sinLat * sinDec) * 2 : -(sinLat * sinDec) / denominator;
  if (cosHalfDay >= 1)
    return 0;
  const halfDay = cosHalfDay <= -1 ? Math.PI : Math.acos(cosHalfDay);
  return halfDay * sinLat * sinDec + denominator * Math.sin(halfDay);
}

/** Entries of a sunlight table: every half degree of latitude from the south pole to the north pole. */
const TABLE_STEP = 0.5;
const TABLE_SIZE = 361;

export interface SunlightTables {
  /** Mean over the year. */
  annual: Float64Array;
  /** At the June solstice; the December one is this table mirrored in latitude. */
  june: Float64Array;
}

export function sunlightTables(axialTilt: number): SunlightTables {
  const tilt = axialTilt * RAD;
  const annual = new Float64Array(TABLE_SIZE);
  const june = new Float64Array(TABLE_SIZE);
  const samples = 24;
  for (let k = 0; k < TABLE_SIZE; k++) {
    const latitude = (-90 + k * TABLE_STEP) * RAD;
    june[k] = daylightMean(latitude, tilt);
    let sum = 0;
    for (let sample = 0; sample < samples; sample++)
      sum += daylightMean(latitude, Math.asin(Math.sin(tilt) * Math.sin(2 * Math.PI * (sample + 0.5) / samples)));
    annual[k] = sum / samples;
  }
  return { annual, june };
}

/** A table's value at a latitude in degrees, interpolated. */
function tableAt(table: Float64Array, latitude: number): number {
  const at = Math.min(TABLE_SIZE - 1, Math.max(0, (latitude + 90) / TABLE_STEP));
  const below = Math.min(TABLE_SIZE - 2, Math.floor(at));
  const share = at - below;
  return table[below]! * (1 - share) + table[below + 1]! * share;
}

/**
 * Sea-level yearly mean temperature against the yearly mean sunlight: the points of a broken line, from
 * no sunlight at all to Earth's equator. They are placed with the sunlight tables themselves, so the
 * line and its input share one scale (equator at the equinox = 1, where Earth's equator gets 0.96 a year).
 */
const ANNUAL_TEMPERATURE: readonly (readonly [number, number])[] = (() => {
  const { annual } = sunlightTables(EARTH_TILT);
  const points: [number, number][] = [[0, SUNLESS_C]];
  for (const [latitude, temperature] of EARTH_YEARLY_MEANS)
    points.push([tableAt(annual, latitude), temperature]);
  return points;
})();

/** Sea-level annual mean temperature for the annual mean sunlight. */
export function annualTemperature(sunlight: number): number {
  const [topSun, topTemperature] = ANNUAL_TEMPERATURE.at(-1)!;
  if (sunlight >= topSun)
    return topTemperature + HOT_SLOPE * (sunlight - topSun);
  for (let k = 1; k < ANNUAL_TEMPERATURE.length; k++) {
    const [upperSun, upperTemp] = ANNUAL_TEMPERATURE[k]!;
    if (sunlight <= upperSun) {
      const [lowerSun, lowerTemp] = ANNUAL_TEMPERATURE[k - 1]!;
      return lowerTemp + (upperTemp - lowerTemp) * (sunlight - lowerSun) / (upperSun - lowerSun);
    }
  }
  return topTemperature;
}

/** Zonal wind (towards the east) of the circulation cells at an angular distance from the thermal equator, in degrees. */
export function beltEast(distance: number): number {
  const a = Math.min(90, Math.abs(distance));
  const band = Math.min(2, Math.floor(a / 30));
  return BELT_U[band]! * Math.sin(6 * (a - 30 * band) * RAD);
}

/** Meridional wind (towards the north) at a signed angular distance from the thermal equator, in degrees. */
export function beltNorth(distance: number): number {
  const a = Math.min(90, Math.abs(distance));
  const band = Math.min(2, Math.floor(a / 30));
  return Math.sign(distance) * BELT_V[band]! * Math.sin(6 * (a - 30 * band) * RAD);
}

/** How strongly air rises at an angular distance from the thermal equator, in degrees: the tropical belt and the storm tracks of the westerlies. */
export function risingAir(distance: number): number {
  const a = Math.abs(distance);
  return Math.max(Math.exp(-((a / 10) ** 2)), 1.4 * Math.exp(-(((a - 50) / 15) ** 2)));
}

/** How strongly air sinks there: the subtropical belts and the poles. */
export function sinkingAir(distance: number): number {
  const a = Math.abs(distance);
  return Math.max(Math.exp(-(((a - 28) / 10) ** 2)), smoothstep(75, 90, a));
}

/** The sign and size of a warm (+) or cold (-) coastal current at a latitude: the subtropical and the subpolar gyre turn opposite ways. */
function gyre(latitude: number): number {
  const a = Math.abs(latitude);
  return a < 45 ? Math.sin(Math.PI * a / 45) : -Math.sin(Math.PI * (a - 45) / 45);
}

interface CoarseGeometry {
  /** Unit vectors east and north at each cell centre, three floats a cell. */
  east: Float64Array;
  /** Dot products of the east and north vectors with the +u and +v steps. */
  eastU: Float64Array;
  eastV: Float64Array;
  latitude: Float64Array;
  north: Float64Array;
  northU: Float64Array;
  northV: Float64Array;
  /** Distance in metres between a cell's neighbours on either side along u and along v. */
  spanU: Float64Array;
  spanV: Float64Array;
}

function coarseGeometry(grid: CubeSphereGrid, radius: number): CoarseGeometry {
  const count = grid.cellCount;
  const directions = grid.directionTable();
  const neighbors = grid.neighborTable();
  const geometry: CoarseGeometry = {
    east: new Float64Array(count * 3),
    eastU: new Float64Array(count),
    eastV: new Float64Array(count),
    latitude: new Float64Array(count),
    north: new Float64Array(count * 3),
    northU: new Float64Array(count),
    northV: new Float64Array(count),
    spanU: new Float64Array(count),
    spanV: new Float64Array(count),
  };
  const step = new Float64Array(3);
  for (let cell = 0; cell < count; cell++) {
    const x = directions[cell * 3]!;
    const y = directions[cell * 3 + 1]!;
    const z = directions[cell * 3 + 2]!;
    const h = Math.max(1e-9, Math.hypot(x, z));
    const e = geometry.east;
    const n = geometry.north;
    e[cell * 3] = z / h;
    e[cell * 3 + 1] = 0;
    e[cell * 3 + 2] = -x / h;
    n[cell * 3] = -y * x / h;
    n[cell * 3 + 1] = h;
    n[cell * 3 + 2] = -y * z / h;
    geometry.latitude[cell] = Math.asin(Math.min(1, Math.max(-1, y))) / RAD;
    for (let axis = 0; axis < 2; axis++) {
      const forward = neighbors[cell * 4 + axis * 2]! * 3;
      const backward = neighbors[cell * 4 + axis * 2 + 1]! * 3;
      for (let k = 0; k < 3; k++)
        step[k] = directions[forward + k]! - directions[backward + k]!;
      const length = Math.hypot(step[0]!, step[1]!, step[2]!) || 1;
      const alongEast = (e[cell * 3]! * step[0]! + e[cell * 3 + 1]! * step[1]! + e[cell * 3 + 2]! * step[2]!) / length;
      const alongNorth = (n[cell * 3]! * step[0]! + n[cell * 3 + 1]! * step[1]! + n[cell * 3 + 2]! * step[2]!) / length;
      if (axis === 0) {
        geometry.spanU[cell] = length * radius;
        geometry.eastU[cell] = alongEast;
        geometry.northU[cell] = alongNorth;
      }
      else {
        geometry.spanV[cell] = length * radius;
        geometry.eastV[cell] = alongEast;
        geometry.northV[cell] = alongNorth;
      }
    }
  }
  return geometry;
}

/** The land cells (or, with `wantLand` false, the sea cells) that have an edge neighbour of the other kind. */
function coastCells(grid: CubeSphereGrid, land: Uint8Array, wantLand: boolean): Int32Array {
  const neighbors = grid.neighborTable();
  const cells: number[] = [];
  for (let cell = 0; cell < grid.cellCount; cell++) {
    if ((land[cell] === 1) !== wantLand)
      continue;
    for (let k = 0; k < 4; k++) {
      if ((land[neighbors[cell * 4 + k]!] === 1) !== wantLand) {
        cells.push(cell);
        break;
      }
    }
  }
  return Int32Array.from(cells);
}

/** East and north components of the unit direction from a cell to another cell, along the surface. */
function headingTo(directions: Float32Array, geometry: CoarseGeometry, from: number, to: number): [number, number] {
  const dx = directions[to * 3]! - directions[from * 3]!;
  const dy = directions[to * 3 + 1]! - directions[from * 3 + 1]!;
  const dz = directions[to * 3 + 2]! - directions[from * 3 + 2]!;
  const e = geometry.east;
  const n = geometry.north;
  const east = e[from * 3]! * dx + e[from * 3 + 1]! * dy + e[from * 3 + 2]! * dz;
  const north = n[from * 3]! * dx + n[from * 3 + 1]! * dy + n[from * 3 + 2]! * dz;
  const length = Math.hypot(east, north);
  return length < 1e-12 ? [0, 0] : [east / length, north / length];
}

/** Everything about the shore that the climate needs, on the coarse grid. */
interface Shore {
  /** Warm (+) or cold (-) anomaly of the coastal currents, in degrees. */
  current: Float64Array;
  /** How far land is from the sea: 0 at the coast, 1 far inland. */
  inland: Float64Array;
  /** Monsoon wind per season (m/s towards the east and north) at full monsoon strength, and the signed strength -1..1 over land that lifts rain. */
  monsoonEast: Float64Array[];
  monsoonLift: Float64Array[];
  monsoonNorth: Float64Array[];
}

function analyseShore(grid: CubeSphereGrid, geometry: CoarseGeometry, land: Uint8Array, radius: number, tables: SunlightTables): Shore {
  const count = grid.cellCount;
  const directions = grid.directionTable();
  const toOcean = propagateDistance(grid, coastCells(grid, land, false), radius);
  const toLand = propagateDistance(grid, coastCells(grid, land, true), radius);
  const reach = (field: { source: Int32Array }, cell: number): boolean => field.source[cell]! >= 0;

  const seaCurrent = new Float64Array(count);
  for (let cell = 0; cell < count; cell++) {
    if (land[cell] === 1 || !reach(toLand, cell))
      continue;
    const [east] = headingTo(directions, geometry, cell, toLand.source[cell]!);
    // Land to the west of the water (an east coast) is warmed in the subtropics and cooled towards the poles; land to the east is the reverse.
    seaCurrent[cell] = -east * CURRENT_AMPLITUDE * gyre(geometry.latitude[cell]!) * Math.exp(-toLand.distance[cell]! / CURRENT_SEA_M);
  }

  const current = new Float64Array(count);
  const inland = new Float64Array(count);
  const monsoonEast = [new Float64Array(count), new Float64Array(count)];
  const monsoonNorth = [new Float64Array(count), new Float64Array(count)];
  const monsoonLift = [new Float64Array(count), new Float64Array(count)];
  for (let cell = 0; cell < count; cell++) {
    const isLand = land[cell] === 1;
    if (!reach(isLand ? toOcean : toLand, cell)) {
      // A world without sea (or without land): nothing to be near.
      inland[cell] = isLand ? 1 : 0;
      continue;
    }
    const distance = isLand ? toOcean.distance[cell]! : toLand.distance[cell]!;
    const source = isLand ? toOcean.source[cell]! : toLand.source[cell]!;
    if (isLand) {
      inland[cell] = smoothstep(0, CONTINENTAL_M, distance);
      current[cell] = seaCurrent[source]! * Math.exp(-distance / CURRENT_LAND_M);
    }
    else {
      current[cell] = seaCurrent[cell]!;
    }
    // Monsoon: in summer the air flows from sea to land and in winter back, strongest in the tropics.
    const [east, north] = headingTo(directions, geometry, cell, source);
    const sign = isLand ? -1 : 1;
    const weight = Math.exp(-distance / (isLand ? MONSOON_LAND_M : MONSOON_SEA_M));
    const latitude = geometry.latitude[cell]!;
    const taper = 1 - smoothstep(30, 55, Math.abs(latitude));
    for (let season = 0; season < SEASONS; season++) {
      const summerHemisphere = season === JUNE ? latitude : -latitude;
      const contrast = (tableAt(tables.june, summerHemisphere) - tableAt(tables.june, -summerHemisphere)) / 2;
      const strength = Math.min(1, Math.max(-1, 6 * contrast)) * taper * weight;
      monsoonEast[season]![cell] = sign * east * strength * MONSOON_SPEED;
      monsoonNorth[season]![cell] = sign * north * strength * MONSOON_SPEED;
      monsoonLift[season]![cell] = isLand ? strength : 0;
    }
  }
  return { current, inland, monsoonEast, monsoonLift, monsoonNorth };
}

/** Everything the moisture sweep needs per cell and season, all fixed while it runs. */
interface SweepSetup {
  /** Courant numbers along u and v, and the cells the air comes from. */
  courantU: Float64Array;
  courantV: Float64Array;
  donorU: Int32Array;
  donorV: Int32Array;
  /** Evaporation per sweep in millimetres over open sea (0 over land) and the column's capacity. */
  capacity: Float64Array;
  evaporation: Float64Array;
  /** Share of the column that sinking air dries out per sweep. */
  dryShare: Float64Array;
  /** Share of the column that rains out per sweep. */
  rainShare: Float64Array;
}

export const climateStage: Stage = {
  label: 'Climate',
  name: 'climate',
  run(data, context) {
    const { grid, layers } = data;
    const { settings } = context;
    const count = grid.cellCount;
    const noiseSeed = Math.floor(context.rng() * 0x100000000);
    const coarse = new CubeSphereGrid(Math.min(grid.resolution, CLIMATE_RESOLUTION));
    const transfer = new GridTransfer(grid, coarse);
    const coarseCount = coarse.cellCount;
    const directions = grid.directionTable();
    const coarseDirections = coarse.directionTable();
    const tilt = settings.axialTilt;
    const tables = sunlightTables(tilt);
    const geometry = coarseGeometry(coarse, settings.radius);

    // The land, its height and the shore on the coarse grid.
    const landShare = transfer.down(Float32Array.from(layers.elevation, metres => metres >= 0 ? 1 : 0));
    const land = Uint8Array.from(landShare, share => share >= 0.5 ? 1 : 0);
    const coarseHeight = transfer.down(Float32Array.from(layers.elevation, metres => Math.max(0, metres)));
    const shore = analyseShore(coarse, geometry, land, settings.radius, tables);
    context.progress(0.1);

    // A smooth wobble, so belts and temperatures are not perfectly straight bands.
    const wobbleCoarse = new Float64Array(coarseCount);
    for (let cell = 0; cell < coarseCount; cell++)
      wobbleCoarse[cell] = perlin3D(coarseDirections[cell * 3]! * 2, coarseDirections[cell * 3 + 1]! * 2, coarseDirections[cell * 3 + 2]! * 2, noiseSeed);
    const wobble = transfer.up(wobbleCoarse);
    const inland = transfer.up(shore.inland);
    const current = transfer.up(shore.current);
    context.progress(0.2);

    // Temperature on the full grid: sunlight by latitude, the swing of the seasons (bigger far from the sea),
    // the coastal currents, the temperature setting, and the lapse rate with height on land.
    const temperatures = TEMPERATURE_LAYERS.map(name => layers[name]);
    const latitudes = new Float32Array(count);
    for (let cell = 0; cell < count; cell++) {
      const latitude = Math.asin(Math.min(1, Math.max(-1, directions[cell * 3 + 1]!))) / RAD;
      latitudes[cell] = latitude;
      const annual = tableAt(tables.annual, latitude);
      const base = annualTemperature(annual) + settings.temperatureOffset + TEMPERATURE_WOBBLE * wobble[cell]!;
      const elevation = layers.elevation[cell]!;
      const onLand = elevation >= 0;
      const swing = SWING_SEA + (SWING_LAND - SWING_SEA) * (onLand ? inland[cell]! : 0);
      const lapse = onLand ? LAPSE_RATE * elevation / 1000 : 0;
      const juneSun = tableAt(tables.june, latitude);
      const decemberSun = tableAt(tables.june, -latitude);
      // Each season swings away from the mean of the two, so the two average to the fitted yearly mean.
      // (From the yearly mean sunlight they would not: polar night is dark the whole winter, so the two
      // solstices get more sunlight on average than the year does, and polar land would come out warm.)
      const middleSun = (juneSun + decemberSun) / 2;
      for (let season = 0; season < SEASONS; season++) {
        const sun = season === JUNE ? juneSun : decemberSun;
        temperatures[season]![cell] = Math.min(60, Math.max(-70, base + swing * (sun - middleSun) + current[cell]! - lapse));
      }
    }
    context.progress(0.3);

    // Wind: the circulation belts, shifted towards the summer hemisphere, plus the monsoons.
    const shift = [ITCZ_SHIFT * tilt, -ITCZ_SHIFT * tilt];
    const monsoonEast = shore.monsoonEast.map(field => transfer.up(field));
    const monsoonNorth = shore.monsoonNorth.map(field => transfer.up(field));
    const windEast = [layers.windEastJune, layers.windEastDecember];
    const windNorth = [layers.windNorthJune, layers.windNorthDecember];
    for (let cell = 0; cell < count; cell++) {
      for (let season = 0; season < SEASONS; season++) {
        const distance = latitudes[cell]! - shift[season]! + BELT_WOBBLE * wobble[cell]!;
        windEast[season]![cell] = beltEast(distance) + monsoonEast[season]![cell]!;
        windNorth[season]![cell] = beltNorth(distance) + monsoonNorth[season]![cell]!;
      }
    }
    context.progress(0.4);
    context.snapshot([...TEMPERATURE_LAYERS, ...PRECIPITATION_LAYERS, ...WIND_LAYERS]);

    // Moisture, swept over the coarse grid.
    const setups: SweepSetup[] = [];
    const surfaceTemperature = temperatures.map(layer => transfer.down(layer));
    const windCoarse = windOnCoarse(coarse, geometry, tilt, wobbleCoarse, shore);
    const neighbors = coarse.neighborTable();
    let minHalfSpan = Infinity;
    for (let cell = 0; cell < coarseCount; cell++)
      minHalfSpan = Math.min(minHalfSpan, geometry.spanU[cell]! / 2, geometry.spanV[cell]! / 2);
    const step = COURANT * minHalfSpan / MAX_WIND;

    for (let season = 0; season < SEASONS; season++) {
      const setup: SweepSetup = {
        capacity: new Float64Array(coarseCount),
        courantU: new Float64Array(coarseCount),
        courantV: new Float64Array(coarseCount),
        donorU: new Int32Array(coarseCount),
        donorV: new Int32Array(coarseCount),
        dryShare: new Float64Array(coarseCount),
        evaporation: new Float64Array(coarseCount),
        rainShare: new Float64Array(coarseCount),
      };
      for (let cell = 0; cell < coarseCount; cell++) {
        const east = windCoarse.east[season]![cell]!;
        const north = windCoarse.north[season]![cell]!;
        const alongU = Math.min(MAX_WIND, Math.max(-MAX_WIND, east * geometry.eastU[cell]! + north * geometry.northU[cell]!));
        const alongV = Math.min(MAX_WIND, Math.max(-MAX_WIND, east * geometry.eastV[cell]! + north * geometry.northV[cell]!));
        setup.courantU[cell] = Math.abs(alongU) * step / (geometry.spanU[cell]! / 2);
        setup.courantV[cell] = Math.abs(alongV) * step / (geometry.spanV[cell]! / 2);
        // The air at a cell comes from the neighbour it blows away from: +u, -u, +v, -v are neighbours 0 to 3.
        setup.donorU[cell] = neighbors[cell * 4 + (alongU > 0 ? 1 : 0)]!;
        setup.donorV[cell] = neighbors[cell * 4 + (alongV > 0 ? 3 : 2)]!;

        const temperature = surfaceTemperature[season]![cell]!;
        const capacity = CAPACITY_MM * Math.exp(CAPACITY_PER_DEGREE * (temperature - 25));
        setup.capacity[cell] = capacity;
        // Air pushed up a slope, from the wind along each axis and the height gradient along it.
        const slopeU = (coarseHeight[neighbors[cell * 4]!]! - coarseHeight[neighbors[cell * 4 + 1]!]!) / geometry.spanU[cell]!;
        const slopeV = (coarseHeight[neighbors[cell * 4 + 2]!]! - coarseHeight[neighbors[cell * 4 + 3]!]!) / geometry.spanV[cell]!;
        const uplift = Math.max(0, alongU * slopeU + alongV * slopeV);
        const distance = geometry.latitude[cell]! - shift[season]! + BELT_WOBBLE * wobbleCoarse[cell]!;
        const rising = risingAir(distance) + (land[cell] === 1 ? 0.3 * Math.max(0, shore.monsoonLift[season]![cell]!) : 0);
        const rate = RAIN_BASE + RAIN_RISING * rising + RAIN_OROGRAPHIC * uplift;
        setup.rainShare[cell] = 1 - Math.exp(-rate * step);
        setup.dryShare[cell] = 1 - Math.exp(-RAIN_SINKING * sinkingAir(distance) * step);
        // Open sea evaporates less as it nears the freezing point.
        setup.evaporation[cell] = land[cell] === 1 ? 0 : EVAPORATION * Math.exp(EVAPORATION_PER_DEGREE * (temperature - 25)) * smoothstep(-8, 0, temperature) * step;
      }
      setups.push(setup);
    }

    const sweeps = SWEEPS_PER_CELL * coarse.resolution;
    const air = setups.map(setup => Float64Array.from(setup.capacity, (capacity, cell) => land[cell] === 1 ? 0 : 0.6 * capacity));
    const next = setups.map(() => new Float64Array(coarseCount));
    const average = setups.map(() => new Float64Array(coarseCount));
    const toMonthlyMm = SECONDS_PER_MONTH * settings.rainfallFactor;
    const publish = (): void => {
      for (let season = 0; season < SEASONS; season++) {
        const layer = layers[PRECIPITATION_LAYERS[season]!];
        const smooth = transfer.up(average[season]!);
        for (let cell = 0; cell < count; cell++)
          layer[cell] = smooth[cell]! * toMonthlyMm;
      }
    };
    for (let sweep = 1; sweep <= sweeps; sweep++) {
      for (let season = 0; season < SEASONS; season++) {
        const setup = setups[season]!;
        const now = air[season]!;
        const after = next[season]!;
        const rainRate = average[season]!;
        for (let cell = 0; cell < coarseCount; cell++) {
          const here = now[cell]!;
          let value = here + setup.courantU[cell]! * (now[setup.donorU[cell]!]! - here) + setup.courantV[cell]! * (now[setup.donorV[cell]!]! - here);
          const capacity = setup.capacity[cell]!;
          value += setup.evaporation[cell]! * Math.max(0, 1 - value / capacity);
          let rain = value * setup.rainShare[cell]!;
          value -= rain + value * setup.dryShare[cell]!;
          if (value > capacity) {
            rain += value - capacity;
            value = capacity;
          }
          if (land[cell] === 1)
            value += RECYCLING * rain;
          after[cell] = value;
          // A running mean over the last dozen sweeps, in millimetres per second.
          rainRate[cell] = rainRate[cell]! + 0.08 * (rain / step - rainRate[cell]!);
        }
      }
      for (let season = 0; season < SEASONS; season++) {
        const swap = air[season]!;
        air[season] = next[season]!;
        next[season] = swap;
      }
      if (sweep % Math.ceil(sweeps / SNAPSHOTS) === 0 && sweep < sweeps) {
        publish();
        context.snapshot(PRECIPITATION_LAYERS);
      }
      context.progress(0.4 + 0.6 * sweep / sweeps);
    }
    publish();
    context.snapshot(PRECIPITATION_LAYERS);
  },
};

/** East and north wind per season on the coarse grid: the belts and the monsoons. */
function windOnCoarse(grid: CubeSphereGrid, geometry: CoarseGeometry, tilt: number, wobble: Float64Array, shore: Shore): { east: Float64Array[]; north: Float64Array[] } {
  const east = [new Float64Array(grid.cellCount), new Float64Array(grid.cellCount)];
  const north = [new Float64Array(grid.cellCount), new Float64Array(grid.cellCount)];
  const shift = [ITCZ_SHIFT * tilt, -ITCZ_SHIFT * tilt];
  for (let cell = 0; cell < grid.cellCount; cell++) {
    for (let season = 0; season < SEASONS; season++) {
      const distance = geometry.latitude[cell]! - shift[season]! + BELT_WOBBLE * wobble[cell]!;
      east[season]![cell] = beltEast(distance) + shore.monsoonEast[season]![cell]!;
      north[season]![cell] = beltNorth(distance) + shore.monsoonNorth[season]![cell]!;
    }
  }
  return { east, north };
}
