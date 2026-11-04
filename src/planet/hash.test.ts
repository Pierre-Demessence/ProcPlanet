import { describe, expect, it } from 'vitest';

import { hashLayer } from './hash';

describe('hashLayer', () => {
  it('gives the same hash for the same bytes and another for a changed one', () => {
    const a = Float32Array.from([1, 2, 3]);
    const b = Float32Array.from([1, 2, 3]);
    const c = Float32Array.from([1, 2, 3.0001]);
    expect(hashLayer(a)).toBe(hashLayer(b));
    expect(hashLayer(a)).not.toBe(hashLayer(c));
    expect(hashLayer(a)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('hashes only the viewed bytes of a shared buffer', () => {
    const buffer = new Float32Array([9, 1, 2, 9]);
    expect(hashLayer(buffer.subarray(1, 3))).toBe(hashLayer(Float32Array.from([1, 2])));
  });

  it('hashes an empty layer', () => {
    expect(hashLayer(new Float32Array(0))).toBe('811c9dc5');
  });
});
