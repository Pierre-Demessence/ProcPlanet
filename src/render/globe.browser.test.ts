import { PerspectiveCamera } from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { CubeSphereGrid } from '@/planet/grid';
import { generatePlanet } from '@/planet/pipeline';
import { luminanceSpread, meanLuminance, readFrame } from '@/test/read-back';

import type { RendererHandle } from './renderer';

import { Globe } from './globe';
import { createRenderer } from './renderer';

// Renderer checks on small synthetic planets, read back through a render target.
// Assertions are tolerant (brightness comparisons), never exact screenshots.

const SIZE = 64;
const grid = new CubeSphereGrid(32);
let handle: RendererHandle;
let canvas: HTMLCanvasElement;
let globe: Globe;

/** A camera looking at the planet's centre from a direction. */
function cameraFrom(x: number, y: number, z: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(40, 1, 0.1, 20);
  camera.position.set(x * 3, y * 3, z * 3);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

async function centreBrightness(from: [number, number, number]): Promise<number> {
  const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(...from), SIZE);
  return meanLuminance(frame, SIZE / 2 - 6, SIZE / 2 - 6, 12, 12);
}

beforeAll(async () => {
  canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  handle = await createRenderer(canvas, inject('backend') === 'webgl2');
  globe = new Globe(grid);
  globe.setBackground('#000000');
  globe.setSunDirection(1, 0, 0);
});

afterAll(() => {
  globe.dispose();
  void handle.renderer.dispose();
});

describe('globe renderer', () => {
  it('runs on the backend the project asks for', () => {
    expect(handle.backend).toBe(inject('backend'));
  });

  it('lights the day side clearly more than the night side, and evenly under even lighting (AC12)', async () => {
    // A uniform ocean world: any brightness difference comes from the lighting alone.
    globe.setElevation(new Float32Array(grid.cellCount).fill(-1000));
    globe.setMapMode('elevation');

    globe.setLighting('sun');
    const day = await centreBrightness([1, 0, 0]);
    const night = await centreBrightness([-1, 0, 0]);
    expect(day).toBeGreaterThan(night * 3);
    expect(day).toBeGreaterThan(40);
    expect(night).toBeGreaterThan(0);

    globe.setLighting('even');
    const evenA = await centreBrightness([1, 0, 0]);
    const evenB = await centreBrightness([-1, 0, 0]);
    expect(evenA).toBeGreaterThan(40);
    expect(Math.abs(evenA - evenB)).toBeLessThan(evenA * 0.05);
  });

  it('keeps relief readable in both lightings', async () => {
    globe.setElevation(generatePlanet({ resolution: 32, seed: 3 }).layers.elevation);
    globe.setMapMode('elevation');
    for (const lighting of ['sun', 'even'] as const) {
      globe.setLighting(lighting);
      const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0.3, 0.5), SIZE);
      expect(luminanceSpread(frame)).toBeGreaterThan(5);
    }
  });

  it('changes colours when the map mode switches', async () => {
    globe.setElevation(generatePlanet({ resolution: 32, seed: 3 }).layers.elevation);
    globe.setLighting('even');
    globe.setMapMode('elevation');
    const elevationFrame = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    globe.setMapMode('grid');
    const gridFrame = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    let differing = 0;
    for (let k = 0; k < elevationFrame.pixels.length; k++) {
      if (Math.abs(elevationFrame.pixels[k]! - gridFrame.pixels[k]!) > 16)
        differing++;
    }
    expect(differing).toBeGreaterThan(SIZE * SIZE / 4);
  });

  it('shows no seam along the face edges of a smooth world (AC13)', async () => {
    // An ocean floor sloping smoothly: ocean colour follows depth, so a seam would show as a line along the cube edges.
    const smooth = new Float32Array(grid.cellCount);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const d = grid.cellDirection(cell);
      smooth[cell] = -3500 + 600 * (d.x + 0.5 * d.y + 0.7 * d.z);
    }
    globe.setElevation(smooth);
    globe.setMapMode('elevation');
    globe.setLighting('even');
    const size = 128;
    // Looking at the +X/+Y/+Z cube corner, where three edges meet; the planet's disc is about 34 px in radius.
    const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 1, 1), size);
    const lum = (col: number, row: number): number => meanLuminance(frame, col, row, 1, 1);
    let worst = 0;
    for (let row = size / 2 - 28; row < size / 2 + 28; row++) {
      for (let col = size / 2 - 28; col < size / 2 + 28; col++) {
        if (Math.hypot(col - size / 2, row - size / 2) > 28)
          continue;
        // A seam is a one-pixel line: a pixel far from the average of its neighbours on both sides.
        const jump = Math.abs(lum(col, row) - (lum(col - 2, row) + lum(col + 2, row)) / 2);
        worst = Math.max(worst, jump);
      }
    }
    expect(worst).toBeLessThan(3);
  });
});
