import { describe, expect, it } from 'vitest';

import { stageRng, stageSeed } from './rng';

describe('stage streams', () => {
  it('give the same stream for the same seed and stage', () => {
    const a = stageRng(42, 'relief');
    const b = stageRng(42, 'relief');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('differ between stages and between seeds', () => {
    expect(stageSeed(42, 'relief')).not.toBe(stageSeed(42, 'plates'));
    expect(stageSeed(42, 'relief')).not.toBe(stageSeed(43, 'relief'));
    expect(stageSeed(0, 'relief')).not.toBe(stageSeed(0xFFFFFFFF, 'relief'));
  });

  it('give unsigned 32-bit seeds', () => {
    for (let seed = 0; seed < 100; seed++) {
      const value = stageSeed(seed * 40_000_003, 'relief');
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(2 ** 32);
    }
  });
});
