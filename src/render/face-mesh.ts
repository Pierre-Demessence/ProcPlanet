import type { Vec3 } from '@/planet/grid';

import { FACE_AXES, faceDirection } from '@/planet/grid';

export interface FaceMeshData {
  indices: Uint32Array;
  positions: Float32Array;
  /** dP/ds per vertex, in planet radii: how the surface moves when s grows by 1. */
  tangentsS: Float32Array;
  /** dP/dt per vertex, in planet radii. */
  tangentsT: Float32Array;
  /** Face coordinates (s, t) per vertex, both 0 to 1. */
  uvs: Float32Array;
}

const QUARTER_TURN = Math.PI / 2;

/**
 * The mesh of one cube face on the unit sphere: `segments` × `segments` quads
 * whose vertices sit on the equal-angle grid lines, so quad corners coincide
 * with cell corners. Triangles wind counter-clockwise seen from outside.
 */
export function buildFaceMesh(face: number, segments: number): FaceMeshData {
  const side = segments + 1;
  const positions = new Float32Array(side * side * 3);
  const tangentsS = new Float32Array(side * side * 3);
  const tangentsT = new Float32Array(side * side * 3);
  const uvs = new Float32Array(side * side * 2);
  const axes = FACE_AXES[face]!;

  for (let b = 0; b < side; b++) {
    for (let a = 0; a < side; a++) {
      const vertex = b * side + a;
      const s = a / segments;
      const t = b / segments;
      const p = faceDirection(face, s, t);
      const tanS = Math.tan((s - 0.5) * QUARTER_TURN);
      const tanT = Math.tan((t - 0.5) * QUARTER_TURN);
      const length = Math.hypot(
        axes.normal.x + tanS * axes.u.x + tanT * axes.v.x,
        axes.normal.y + tanS * axes.u.y + tanT * axes.v.y,
        axes.normal.z + tanS * axes.u.z + tanT * axes.v.z,
      );
      // P = Q / |Q|, so dP = (dQ - P (P . dQ)) / |Q|, with dQ along u (for s) or v (for t).
      writeTangent(tangentsS, vertex, axes.u, QUARTER_TURN * (1 + tanS * tanS), p, length);
      writeTangent(tangentsT, vertex, axes.v, QUARTER_TURN * (1 + tanT * tanT), p, length);
      positions.set([p.x, p.y, p.z], vertex * 3);
      uvs.set([s, t], vertex * 2);
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let k = 0;
  for (let b = 0; b < segments; b++) {
    for (let a = 0; a < segments; a++) {
      const v00 = b * side + a;
      const v10 = v00 + 1;
      const v01 = v00 + side;
      const v11 = v01 + 1;
      indices.set([v00, v10, v01, v10, v11, v01], k);
      k += 6;
    }
  }
  return { indices, positions, tangentsS, tangentsT, uvs };
}

function writeTangent(out: Float32Array, vertex: number, axis: Vec3, scale: number, p: Vec3, length: number): void {
  const dx = axis.x * scale;
  const dy = axis.y * scale;
  const dz = axis.z * scale;
  const along = p.x * dx + p.y * dy + p.z * dz;
  out.set([(dx - p.x * along) / length, (dy - p.y * along) / length, (dz - p.z * along) / length], vertex * 3);
}
