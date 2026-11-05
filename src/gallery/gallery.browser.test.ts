import { PerspectiveCamera } from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';

import '@/style.css';

import './gallery.css';

import { BIOME_HOT_DESERT, BIOME_OCEAN } from '@/planet/biomes';
import { CubeSphereGrid } from '@/planet/grid';
import { Globe } from '@/render/globe';
import { createRenderer } from '@/render/renderer';

import type { Gallery } from './gallery';

import { mountGallery } from './gallery';

// The gallery on tiny planets (32 cells per face), drawn through the real worker.

let container: HTMLElement;
let gallery: Gallery | null = null;
const errors: unknown[] = [];

const backend = (): 'auto' | 'webgl2' => inject('backend') === 'webgl2' ? 'webgl2' : 'auto';

beforeEach(() => {
  container = document.createElement('div');
  container.className = 'gallery';
  container.style.cssText = 'position:fixed;top:0;left:0;width:900px;height:700px;';
  document.body.append(container);
  errors.length = 0;
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args);
  });
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    errors.push(args);
  });
});

afterEach(() => {
  gallery?.destroy();
  gallery = null;
  container.remove();
  vi.restoreAllMocks();
});

function pixels(canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number): Uint8ClampedArray {
  return canvas.getContext('2d')!.getImageData(x, y, width, height).data;
}

/** Mean of a colour channel (0 red, 1 green, 2 blue) over a rectangle of a canvas. */
function channel(canvas: HTMLCanvasElement, index: number, x: number, y: number, width: number, height: number): number {
  const data = pixels(canvas, x, y, width, height);
  let sum = 0;
  for (let k = index; k < data.length; k += 4)
    sum += data[k]!;
  return sum / (data.length / 4);
}

describe('gallery', () => {
  it('generates a planet per seed, draws each in its own tile and shows the legend', async () => {
    const mounted = await mountGallery(container, { backend: backend(), concurrency: 2, loop: false, search: '?from=5&count=3&res=32' });
    expect(mounted).not.toBeNull();
    gallery = mounted;
    await gallery!.whenReady();
    expect(gallery!.tiles.map(tile => tile.seed)).toEqual([5, 6, 7]);
    expect(gallery!.tiles.every(tile => tile.ready)).toBe(true);
    expect(new Set(gallery!.tiles.map(tile => tile.hash)).size).toBe(3);
    expect(container.dataset.ready).toBe('true');
    expect(container.querySelectorAll('[data-testid="tile"]')).toHaveLength(3);
    expect(container.textContent).toContain('Seed 6');
    expect(container.querySelector('[data-testid="legend"]')?.textContent).toContain('Tropical rainforest');

    for (const tile of gallery!.tiles) {
      const canvas = tile.canvas;
      // The corner shows the page background, the middle shows the planet.
      const corner = pixels(canvas, 2, 2, 1, 1);
      const middle = pixels(canvas, canvas.width / 2, canvas.height / 2, 1, 1);
      expect(Math.abs(corner[0]! - middle[0]!) + Math.abs(corner[1]! - middle[1]!) + Math.abs(corner[2]! - middle[2]!), `seed ${tile.seed}`).toBeGreaterThan(30);
    }
    expect(errors).toEqual([]);
  });

  it('shows another map mode and lighting when asked, in the tiles and the legend', async () => {
    gallery = await mountGallery(container, { backend: backend(), concurrency: 1, loop: false, search: '?from=1&count=1&res=32' });
    await gallery!.whenReady();
    const tile = gallery!.tiles[0]!;
    const before = pixels(tile.canvas, 0, 0, tile.canvas.width, tile.canvas.height).slice();
    const mode = [...container.querySelectorAll('select')].find(element => [...element.options].some(option => option.value === 'plates'))!;
    mode.value = 'plates';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    gallery!.renderFrame();
    const after = pixels(tile.canvas, 0, 0, tile.canvas.width, tile.canvas.height);
    let differing = 0;
    for (let k = 0; k < before.length; k++) {
      if (Math.abs(before[k]! - after[k]!) > 30)
        differing++;
    }
    expect(differing).toBeGreaterThan(1000);
    expect(container.querySelector('[data-testid="legend"]')?.textContent).toContain('Plates');
    expect(errors).toEqual([]);
  });

  it('turns every planet together when the grid is dragged', async () => {
    gallery = await mountGallery(container, { backend: backend(), concurrency: 2, loop: false, search: '?from=2&count=2&res=32' });
    await gallery!.whenReady();
    const tile = gallery!.tiles[0]!;
    const before = pixels(tile.canvas, 0, 0, tile.canvas.width, tile.canvas.height).slice();
    const grid = container.querySelector('.gallery-grid')!;
    grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 300, clientY: 300 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 380, clientY: 300 }));
    window.dispatchEvent(new PointerEvent('pointerup'));
    gallery!.renderFrame();
    const after = pixels(tile.canvas, 0, 0, tile.canvas.width, tile.canvas.height);
    let differing = 0;
    for (let k = 0; k < before.length; k++) {
      if (Math.abs(before[k]! - after[k]!) > 30)
        differing++;
    }
    expect(differing).toBeGreaterThan(1000);
  });

  it('writes the reload address with the planets and settings it is asked for', async () => {
    const navigate = vi.fn();
    gallery = await mountGallery(container, { backend: backend(), concurrency: 1, loop: false, navigate, search: '?from=3&count=1&res=32&ocean=40' });
    await gallery!.whenReady();
    const count = [...container.querySelectorAll('input')].find(input => input.value === '1')!;
    count.value = '4';
    count.dispatchEvent(new Event('change', { bubbles: true }));
    expect(navigate).toHaveBeenCalledTimes(1);
    const query = new URLSearchParams(navigate.mock.calls[0]![0] as string);
    expect(query.get('count')).toBe('4');
    expect(query.get('from')).toBe('3');
    expect(query.get('res')).toBe('32');
    expect(query.get('ocean')).toBe('40');
  });
});

describe('copying a render into a 2D canvas', () => {
  it('keeps the picture upright and in display colours on both backends', async () => {
    const grid = new CubeSphereGrid(32);
    const drawing = document.createElement('canvas');
    drawing.width = 96;
    drawing.height = 96;
    const handle = await createRenderer(drawing, backend() === 'webgl2');
    handle.renderer.setPixelRatio(1);
    handle.renderer.setSize(96, 96, false);
    const globe = new Globe(grid);
    globe.setBackground('#000000');
    // Land in the north, sea in the south: the north must come out on top.
    const elevation = Float32Array.from({ length: grid.cellCount }, (_, cell) => grid.cellDirection(cell).y > 0 ? 200 : -50);
    const biome = Uint8Array.from({ length: grid.cellCount }, (_, cell) => grid.cellDirection(cell).y > 0 ? BIOME_HOT_DESERT : BIOME_OCEAN);
    globe.setLayers({ biome, elevation });
    globe.setMapMode('biomes');
    globe.setLighting('even');
    const camera = new PerspectiveCamera(30, 1, 0.1, 30);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    handle.renderer.render(globe.scene, camera);
    const copy = document.createElement('canvas');
    copy.width = 96;
    copy.height = 96;
    copy.getContext('2d')!.drawImage(drawing, 0, 0, 96, 96);
    const north = [channel(copy, 0, 44, 30, 8, 8), channel(copy, 1, 44, 30, 8, 8), channel(copy, 2, 44, 30, 8, 8)];
    const south = [channel(copy, 0, 44, 58, 8, 8), channel(copy, 1, 44, 58, 8, 8), channel(copy, 2, 44, 58, 8, 8)];
    // Sand on top (red well above blue), sea below (blue above red), and sRGB: the sand is bright, not linear-dark.
    expect(north[0]!).toBeGreaterThan(north[2]! + 40);
    expect(south[2]!).toBeGreaterThan(south[0]!);
    expect(north[0]!).toBeGreaterThan(205);
    globe.dispose();
    void handle.renderer.dispose();
  });
});
