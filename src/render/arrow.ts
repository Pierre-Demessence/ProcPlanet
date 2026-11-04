import type { Vec3 } from '@/planet/grid';

// One flat arrow, as triangles just above the surface. Shared by the plate
// motion arrows and the wind arrows.

export interface ArrowOptions {
  /** Height above the unit sphere. */
  lift: number;
  /** Scale on the arrow's width (the outline is a wider copy). */
  widthScale: number;
}

/**
 * Appends the triangles (three floats per vertex, nine per triangle) of an
 * arrow centred on `anchor` and pointing the way `east` and `north` (any
 * unit) say. `length` and `width` are in radians of the unit sphere.
 */
export function pushArrow(triangles: number[], anchor: Vec3, east: number, north: number, length: number, width: number, options: ArrowOptions): void {
  const speed = Math.hypot(east, north);
  const lon = Math.atan2(-anchor.z, anchor.x);
  const lat = Math.asin(Math.min(1, Math.max(-1, anchor.y)));
  // Unit vectors east and north of the anchor, as the lat/lon readout defines them.
  const eastAxis: Vec3 = { x: -Math.sin(lon), y: 0, z: -Math.cos(lon) };
  const northAxis: Vec3 = { x: -Math.sin(lat) * Math.cos(lon), y: Math.cos(lat), z: Math.sin(lat) * Math.sin(lon) };
  const forward: Vec3 = {
    x: (eastAxis.x * east + northAxis.x * north) / speed,
    y: (eastAxis.y * east + northAxis.y * north) / speed,
    z: (eastAxis.z * east + northAxis.z * north) / speed,
  };
  const side: Vec3 = {
    x: anchor.y * forward.z - anchor.z * forward.y,
    y: anchor.z * forward.x - anchor.x * forward.z,
    z: anchor.x * forward.y - anchor.y * forward.x,
  };

  const halfWidth = width * options.widthScale / 2;
  const neck = length * 0.15;
  const outline = options.widthScale > 1 ? 0.004 * (options.widthScale - 1) : 0;
  // Positions in the tangent plane (along, across), in radians, put back on the sphere.
  const point = (along: number, across: number): void => {
    const x = anchor.x + forward.x * along + side.x * across;
    const y = anchor.y + forward.y * along + side.y * across;
    const z = anchor.z + forward.z * along + side.z * across;
    const scale = (1 + options.lift) / Math.hypot(x, y, z);
    triangles.push(x * scale, y * scale, z * scale);
  };
  const tail = -length / 2 - outline;
  const shaftEnd = length / 2 - neck * 2;
  const tip = length / 2 + outline;
  // The shaft, two triangles.
  point(tail, -halfWidth);
  point(shaftEnd, -halfWidth);
  point(shaftEnd, halfWidth);
  point(tail, -halfWidth);
  point(shaftEnd, halfWidth);
  point(tail, halfWidth);
  // The head.
  point(shaftEnd, -halfWidth * 3.2);
  point(tip, 0);
  point(shaftEnd, halfWidth * 3.2);
}
