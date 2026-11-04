import { describe, expect, it } from 'vitest';

import { FACE_COUNT } from '@/planet/grid';

import { buildFaceMesh } from './face-mesh';

function vertexAt(positions: Float32Array, v: number): number[] {
  return [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
}

describe('buildFaceMesh', () => {
  it('puts vertices on the unit sphere with outward-facing triangles', () => {
    for (let face = 0; face < FACE_COUNT; face++) {
      const mesh = buildFaceMesh(face, 6);
      expect(mesh.positions).toHaveLength(7 * 7 * 3);
      expect(mesh.indices).toHaveLength(6 * 6 * 6);
      for (let v = 0; v < 49; v++) {
        const [x, y, z] = vertexAt(mesh.positions, v) as [number, number, number];
        expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
      }
      for (let k = 0; k < mesh.indices.length; k += 3) {
        const pa = vertexAt(mesh.positions, mesh.indices[k]!) as [number, number, number];
        const pb = vertexAt(mesh.positions, mesh.indices[k + 1]!);
        const pc = vertexAt(mesh.positions, mesh.indices[k + 2]!);
        const e1 = pb.map((x, i) => x - pa[i]!) as [number, number, number];
        const e2 = pc.map((x, i) => x - pa[i]!) as [number, number, number];
        const normal = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] as const;
        expect(normal[0] * pa[0] + normal[1] * pa[1] + normal[2] * pa[2]).toBeGreaterThan(0);
      }
    }
  });

  it('runs the face coordinates from 0 to 1 and gives tangents that follow them', () => {
    const mesh = buildFaceMesh(4, 8);
    expect([mesh.uvs[0], mesh.uvs[1]]).toEqual([0, 0]);
    expect([mesh.uvs.at(-2), mesh.uvs.at(-1)]).toEqual([1, 1]);
    // A finite difference of the position along s matches the analytic tangent at the face centre.
    const fine = buildFaceMesh(4, 1000);
    const at = (a: number, b: number): number[] => vertexAt(fine.positions, b * 1001 + a);
    const numeric = at(501, 500).map((x, i) => (x - at(499, 500)[i]!) / 2e-3);
    const centre = 4 * 9 + 4;
    expect(mesh.tangentsS[centre * 3]).toBeCloseTo(numeric[0]!, 2);
    expect(mesh.tangentsS[centre * 3 + 1]).toBeCloseTo(numeric[1]!, 2);
    expect(mesh.tangentsT[centre * 3 + 1]).toBeGreaterThan(1);
  });
});
