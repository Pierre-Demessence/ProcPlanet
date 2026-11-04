import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';

import '@/style.css';
import { MAP_MODES } from '@/render/globe';
import { luminanceSpread, readFrame } from '@/test/read-back';

import type { App } from './app';

import { mountApp } from './app';
import { MIN_DISTANCE } from './globe-camera';

// App flows on a small planet (32 cells per face), with camera smoothing and the frame loop off so every step is deterministic.

let container: HTMLElement;
let app: App | null = null;
const errors: unknown[] = [];

function onError(event: ErrorEvent): void {
  errors.push(event.error ?? event.message);
}

async function mount(seed = 1, loop = false, panel = false): Promise<App> {
  const mounted = await mountApp(container, {
    backend: inject('backend') === 'webgl2' ? 'webgl2' : 'auto',
    loop,
    panel,
    resolution: 32,
    seed,
    smoothing: false,
  });
  if (!mounted)
    throw new Error('The app showed a notice instead of the globe');
  app = mounted;
  return mounted;
}

function unmount(): void {
  app?.destroy();
  app = null;
}

function pointer(type: string, x: number, y: number): PointerEvent {
  return new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 });
}

beforeEach(() => {
  container = document.createElement('div');
  container.style.cssText = 'position:fixed;top:0;left:0;width:800px;height:600px;';
  document.body.append(container);
  errors.length = 0;
  window.addEventListener('error', onError);
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args);
  });
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    errors.push(args);
  });
});

afterEach(() => {
  unmount();
  container.remove();
  window.removeEventListener('error', onError);
  vi.restoreAllMocks();
});

describe('globe viewer', () => {
  it('boots on a fixed seed to a ready, non-uniform frame on the project\'s backend', async () => {
    const mounted = await mount();
    expect(container.dataset.ready).toBe('true');
    expect(mounted.backend).toBe(inject('backend'));
    expect(mounted.dataHash).toMatch(/^[0-9a-f]{8}$/);
    const frame = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 128);
    expect(luminanceSpread(frame)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  it('keeps drawing frames on its loop and reports the frame rate', async () => {
    await mount(1, true);
    const stats = container.querySelector('[data-testid="stats"]')!;
    await vi.waitFor(() => expect(stats.textContent).toMatch(/[1-9]d* fps/));
    expect(errors).toEqual([]);
  });

  it('changes the map mode and lighting from the control panel', async () => {
    const mounted = await mount(1, false, true);
    const before = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    const selects = document.querySelectorAll<HTMLSelectElement>('.lil-gui select');
    expect(selects).toHaveLength(2);
    selects[0]!.value = 'grid';
    selects[0]!.dispatchEvent(new Event('change', { bubbles: true }));
    const after = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    expect(after.pixels).not.toEqual(before.pixels);
    selects[1]!.value = 'even';
    selects[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    const even = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    expect(even.pixels).not.toEqual(after.pixels);
    expect(errors).toEqual([]);
  });

  it('shows a notice instead of the globe when no backend is available (AC14)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const result = await mountApp(container, { backend: 'webgl2', loop: false, panel: false, resolution: 32 });
    expect(result).toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/neither WebGPU nor WebGL2/);
    container.querySelector('.hud')?.remove();
  });

  it('gives the same data hash for the same seed and another for another seed', async () => {
    const first = (await mount(5)).dataHash;
    unmount();
    expect((await mount(5)).dataHash).toBe(first);
    unmount();
    expect((await mount(6)).dataHash).not.toBe(first);
  });

  it('turns when dragged, keeping the grabbed point under the cursor, and zooms within its limits (AC1)', async () => {
    const mounted = await mount();
    const { canvas, camera } = mounted;
    const rect = canvas.getBoundingClientRect();
    const at = (x: number, y: number): { x: number; y: number } => ({ x: rect.left + x, y: rect.top + y });
    const start = at(400, 300);
    const end = at(470, 340);
    const grabbed = camera.pick(400, 300)!;
    const rotationBefore = { ...camera.rotation };

    canvas.dispatchEvent(pointer('pointerdown', start.x, start.y));
    canvas.dispatchEvent(pointer('pointermove', end.x, end.y));
    canvas.dispatchEvent(pointer('pointerup', end.x, end.y));
    mounted.renderFrame();

    expect(camera.rotation).not.toEqual(rotationBefore);
    const under = camera.pick(470, 340)!;
    expect(Math.hypot(under.x - grabbed.x, under.y - grabbed.y, under.z - grabbed.z)).toBeLessThan(1e-6);

    const far = camera.maxDistance;
    expect(camera.distance).toBeCloseTo(far, 6);
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -400 }));
    expect(camera.distance).toBeLessThan(far);
    for (let k = 0; k < 100; k++)
      canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -400 }));
    expect(camera.distance).toBeCloseTo(MIN_DISTANCE, 6);
    for (let k = 0; k < 100; k++)
      canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 400 }));
    expect(camera.distance).toBeCloseTo(far, 6);
    mounted.renderFrame();
    expect(errors).toEqual([]);
  });

  it('names the point under the cursor in the hover readout', async () => {
    const mounted = await mount();
    const rect = mounted.canvas.getBoundingClientRect();
    expect(mounted.readoutText()).toContain('Hover');
    mounted.canvas.dispatchEvent(pointer('pointermove', rect.left + 400, rect.top + 300));
    mounted.renderFrame();
    expect(mounted.readoutText()).toMatch(/Lat \d+\.\d° [NS] · Lon \d+\.\d° [EW] · Face [+-][XYZ] \(\d+, \d+\) · Cell \d+/);
    mounted.canvas.dispatchEvent(pointer('pointermove', rect.left + 2, rect.top + 2));
    mounted.renderFrame();
    expect(mounted.readoutText()).toContain('Hover');
  });

  it('switches every map mode and lighting without errors', async () => {
    const mounted = await mount();
    for (const lighting of ['sun', 'even'] as const) {
      mounted.setLighting(lighting);
      for (const mode of MAP_MODES) {
        mounted.setMapMode(mode.id);
        mounted.renderFrame();
        const frame = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
        expect(luminanceSpread(frame)).toBeGreaterThan(1);
      }
    }
    expect(errors).toEqual([]);
  });
});
