import { makeSeededRng } from '@pierre/ecs/modules/rng';
import { describe, expect, it } from 'vitest';

import { GlobeCamera, MIN_DISTANCE, raySphere } from './globe-camera';

function makeCamera(width = 800, height = 600): GlobeCamera {
  return new GlobeCamera({ smoothing: false, viewportH: height, viewportW: width });
}

function angleBetween(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.acos(Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
}

describe('globeCamera', () => {
  it('starts with the whole planet fitting the screen', () => {
    for (const [w, h] of [[800, 600], [400, 900], [1600, 300]] as const) {
      const camera = makeCamera(w, h);
      // The rays through the middles of the four sides of the shorter dimension all miss or graze the planet.
      expect(camera.pick(w / 2, h / 2)).not.toBeNull();
      const half = Math.min(w, h) / 2;
      // Just inside the shorter side's edge the planet is still visible; the planet's disc is smaller than the screen.
      expect(camera.pick(w / 2 + half * 0.8, h / 2)).not.toBeNull();
      expect(camera.pick(w / 2 + half * 1.01, h / 2)).toBeNull();
      expect(camera.distance).toBeCloseTo(camera.maxDistance, 9);
    }
  });

  it('keeps the grabbed point under the cursor while dragging, over the poles too', () => {
    const camera = makeCamera();
    const rand = makeSeededRng(21);
    for (let round = 0; round < 40; round++) {
      const x0 = 300 + rand() * 200;
      const y0 = 200 + rand() * 200;
      if (!camera.beginDrag(x0, y0))
        continue;
      const grabbed = camera.pick(x0, y0)!;
      // Drag along a path (mostly vertical, to cross the poles repeatedly).
      let x = x0;
      let y = y0;
      for (let step = 0; step < 10; step++) {
        x = Math.min(500, Math.max(300, x + (rand() - 0.5) * 40));
        y = Math.min(450, Math.max(150, y + (rand() - 0.2) * 60));
        camera.drag(x, y);
        const under = camera.pick(x, y)!;
        expect(angleBetween(under, grabbed)).toBeLessThan(1e-6);
      }
      camera.endDrag();
      expect(camera.dragging).toBe(false);
    }
  });

  it('turns without limit over the north pole', () => {
    const camera = makeCamera();
    camera.beginDrag(400, 100);
    const start = camera.pick(400, 100)!;
    // Drag downwards in several steps, past the point where a pitch-limited camera would stop.
    for (let y = 100; y <= 500; y += 20)
      camera.drag(400, y);
    camera.endDrag();
    expect(camera.pick(400, 500)).not.toBeNull();
    expect(angleBetween(camera.pick(400, 500)!, start)).toBeLessThan(1e-6);
  });

  it('ignores a drag that starts off the planet and a cursor that leaves it', () => {
    const camera = makeCamera();
    expect(camera.beginDrag(2, 2)).toBe(false);
    const before = { ...camera.rotation };
    camera.drag(10, 10);
    expect(camera.rotation).toEqual(before);
    expect(camera.beginDrag(400, 300)).toBe(true);
    camera.drag(2, 2);
    expect(camera.rotation).toEqual(before);
  });

  it('zooms with the wheel between the whole planet and 1.1 radii, stopping at both limits', () => {
    const camera = makeCamera();
    const far = camera.maxDistance;
    camera.zoom(-200);
    expect(camera.distance).toBeLessThan(far);
    for (let k = 0; k < 200; k++)
      camera.zoom(-300);
    expect(camera.distance).toBeCloseTo(MIN_DISTANCE, 9);
    for (let k = 0; k < 200; k++)
      camera.zoom(300);
    expect(camera.distance).toBeCloseTo(far, 9);
  });

  it('eases the zoom when smoothing is on', () => {
    const camera = new GlobeCamera({ smoothing: true, viewportH: 600, viewportW: 800 });
    const start = camera.distance;
    camera.zoom(-500);
    expect(camera.distance).toBe(start);
    camera.update(16);
    expect(camera.distance).toBeLessThan(start);
    for (let k = 0; k < 600; k++)
      camera.update(16);
    expect(camera.distance).toBeLessThan(start * 0.8);
  });

  it('keeps the planet fitted when the window resizes, and stays inside the limits otherwise', () => {
    const camera = makeCamera();
    camera.resize(400, 300);
    expect(camera.distance).toBeCloseTo(camera.maxDistance, 9);
    camera.zoom(-400);
    const zoomed = camera.distance;
    camera.resize(1200, 900);
    expect(camera.distance).toBeLessThanOrEqual(camera.maxDistance);
    expect(camera.distance).toBeGreaterThanOrEqual(MIN_DISTANCE);
    expect(zoomed).toBeGreaterThanOrEqual(MIN_DISTANCE);
  });

  it('keeps the near plane in front of the surface at the closest zoom', () => {
    const camera = makeCamera();
    for (let k = 0; k < 200; k++)
      camera.zoom(-300);
    expect(camera.lens.near).toBeLessThan(camera.distance - 1);
    expect(camera.lens.far).toBeGreaterThan(camera.distance + 1);
  });
});

describe('raySphere', () => {
  it('hits the near side, misses sideways and behind', () => {
    expect(raySphere({ dir: { x: 0, y: 0, z: -1 }, origin: { x: 0, y: 0, z: 3 } })).toEqual({ x: 0, y: 0, z: 1 });
    expect(raySphere({ dir: { x: 0, y: 0, z: -1 }, origin: { x: 2, y: 0, z: 3 } })).toBeNull();
    expect(raySphere({ dir: { x: 0, y: 0, z: 1 }, origin: { x: 0, y: 0, z: 3 } })).toBeNull();
  });
});
