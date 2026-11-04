import type { PlanetLayers } from './planet-data';

/**
 * A land cell is part of a river from this discharge up, in cubic metres per
 * second. Absolute, not relative to the cell size, so a finer grid finds the
 * same rivers. On a 256 grid (cells about 40 km wide) about 5% of the land
 * cells are river cells; M1.9 judges the density.
 */
export const RIVER_MIN_DISCHARGE = 200;

/** One river step: the water of `cell` flows into `receiver`, across their shared edge. */
export interface RiverSegment {
  cell: number;
  /** Cubic metres per second leaving `cell`. */
  discharge: number;
  receiver: number;
}

/**
 * The river segments of a planet: every land cell outside a lake that drains
 * to a neighbour and carries at least `RIVER_MIN_DISCHARGE`, in cell order.
 * Nothing is stored inside a cell, so a segment says only which two cells it
 * joins; where it crosses their edge is `crossingPoint`'s answer. The Strahler
 * order, if needed, follows from the receivers.
 */
export function riverSegments(layers: Pick<PlanetLayers, 'discharge' | 'elevation' | 'lake' | 'receiver'>, minDischarge = RIVER_MIN_DISCHARGE): RiverSegment[] {
  const segments: RiverSegment[] = [];
  const { discharge, elevation, lake, receiver } = layers;
  for (let cell = 0; cell < receiver.length; cell++) {
    if (receiver[cell]! < 0 || lake[cell] !== 0 || elevation[cell]! < 0 || discharge[cell]! < minDischarge)
      continue;
    segments.push({ cell, discharge: discharge[cell]!, receiver: receiver[cell]! });
  }
  return segments;
}
