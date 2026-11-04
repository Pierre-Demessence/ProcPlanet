import { describe, expect, it } from 'vitest';

import { limitElevation, oceanFloorDepth } from './relief';

describe('oceanFloorDepth', () => {
  it('starts at 2.5 km at the ridge and sinks with age towards, never past, 5.5 km', () => {
    expect(oceanFloorDepth(0)).toBe(2500);
    let last = 2500;
    for (let age = 1; age <= 400; age += 3) {
      const depth = oceanFloorDepth(age);
      expect(depth).toBeGreaterThan(last);
      expect(depth).toBeLessThan(5500);
      last = depth;
    }
    // Earth's typical ocean floor, 80 million years old, lies about 4.4 km down.
    expect(oceanFloorDepth(80)).toBeGreaterThan(4000);
    expect(oceanFloorDepth(80)).toBeLessThan(4800);
  });
});

describe('limitElevation', () => {
  it('keeps zero, the sign and the order of every value, so sea level still decides the coverage', () => {
    let last = -Infinity;
    for (let metres = -30_000; metres <= 30_000; metres += 125) {
      const limited = limitElevation(metres);
      expect(limited).toBeGreaterThan(last);
      expect(Math.sign(limited)).toBe(Math.sign(metres));
      last = limited;
    }
    expect(limitElevation(0)).toBe(0);
  });

  it('leaves ordinary elevations alone and holds extreme ones within about 9 km up and 11 km down', () => {
    expect(limitElevation(1234)).toBe(1234);
    expect(limitElevation(-4000)).toBe(-4000);
    expect(limitElevation(1e6)).toBeLessThanOrEqual(9000);
    expect(limitElevation(-1e6)).toBeGreaterThanOrEqual(-11_000);
  });
});
