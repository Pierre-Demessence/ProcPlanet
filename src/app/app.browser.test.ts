import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';

import '@/style.css';
import type { PlanetSettings } from '@/planet/settings';

import { BIOME_TUNDRA, BIOMES } from '@/planet/biomes';
import { generatePlanet } from '@/planet/pipeline';
import { hashPlanetLayers } from '@/planet/planet-data';
import { settingsFromSearch } from '@/planet/settings';
import { MAP_MODES } from '@/render/globe';
import { FakeWorker } from '@/test/fake-worker';
import { luminanceSpread, readFrame } from '@/test/read-back';
import { createGenerationWorker } from '@/worker/create-worker';

import type { App, AppOptions } from './app';
import type { UrlStore } from './url-state';

import { mountApp } from './app';
import { MIN_DISTANCE } from './globe-camera';
import { memoryUrl } from './url-state';

// App flows on a small planet (32 cells per face), with camera smoothing, the frame loop and the
// watching pace off so every step is deterministic. Planets come from the real generation worker.

let container: HTMLElement;
let app: App | null = null;
const errors: unknown[] = [];

function onError(event: ErrorEvent): void {
  errors.push(event.error ?? event.message);
}

let url: UrlStore;

/** The hash the generator gives on the main thread, to compare with what the worker delivered. */
function expectedHash(settings: Partial<PlanetSettings>): string {
  const data = generatePlanet({ resolution: 32, ...settings });
  return hashPlanetLayers(data.layers, data.lakes);
}

async function mount(seed = 1, loop = false, panel = false, extra: Partial<AppOptions> = {}): Promise<App> {
  url = extra.url ?? memoryUrl();
  const mounted = await mountApp(container, {
    backend: inject('backend') === 'webgl2' ? 'webgl2' : 'auto',
    loop,
    panel,
    settings: { resolution: 32, seed },
    smoothing: false,
    stageMinMs: 0,
    url,
    ...extra,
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

/** The element of a panel control, found by its label. */
function control(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('.lil-gui .lil-controller')].find(element => element.querySelector('.lil-name')?.textContent === label);
  if (!found)
    throw new Error(`No panel control named "${label}"`);
  return found;
}

function controlSelect(label: string): HTMLSelectElement {
  return control(label).querySelector('select')!;
}

/** Picks the option of a panel select whose text starts with the given words, as a user would. */
function choose(select: HTMLSelectElement, text: string): void {
  const index = [...select.options].findIndex(option => option.text.startsWith(text));
  expect(index).toBeGreaterThanOrEqual(0);
  select.selectedIndex = index;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

/** A worker that answers its request with an error message. */
class ErrorReplyWorker extends FakeWorker {
  override postMessage(message: Parameters<FakeWorker['postMessage']>[0]): void {
    super.postMessage(message);
    queueMicrotask(() => this.reply({ message: 'boom', type: 'error' }));
  }
}

/** A worker that dies with a script error as soon as it is asked to work. */
class CrashedWorker extends FakeWorker {
  override postMessage(message: Parameters<FakeWorker['postMessage']>[0]): void {
    super.postMessage(message);
    queueMicrotask(() => this.crash('worker script error'));
  }
}

/** Records the map modes the globe is told to show from now on. */
function spyOnMapModes(mounted: App): string[] {
  const modes: string[] = [];
  const setMapMode = mounted.globe.setMapMode.bind(mounted.globe);
  vi.spyOn(mounted.globe, 'setMapMode').mockImplementation((mode) => {
    modes.push(mode);
    setMapMode(mode);
  });
  return modes;
}

function pointer(type: string, x: number, y: number): PointerEvent {
  return new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 });
}

beforeEach(() => {
  container = document.createElement('div');
  container.style.cssText = 'position:fixed;top:0;left:0;width:800px;height:600px;';
  document.body.append(container);
  errors.length = 0;
  url = memoryUrl();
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
    expect(mounted.dataHash).toBe(expectedHash({ seed: 1 }));
    expect(container.dataset.hash).toBe(mounted.dataHash);
    expect(container.dataset.generating).toBeUndefined();
    const frame = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 128);
    expect(luminanceSpread(frame)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  it('keeps drawing frames on its loop and reports the frame rate', async () => {
    await mount(1, true);
    const stats = container.querySelector('[data-testid="stats"]')!;
    // The first frames that draw the globe compile its shaders: in software rendering (CI) they take
    // about 2 s, past the default second of waiting, before the loop settles at a few frames a second.
    await vi.waitFor(() => expect(stats.textContent).toMatch(/[1-9]\d* fps/), { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  it('changes the map mode and lighting from the control panel', async () => {
    const mounted = await mount(1, false, true);
    const before = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    choose(controlSelect('Map mode'), 'Grid');
    const after = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    expect(after.pixels).not.toEqual(before.pixels);
    choose(controlSelect('Lighting'), 'Even');
    const even = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    expect(even.pixels).not.toEqual(after.pixels);
    expect(errors).toEqual([]);
  });

  it('shows a notice instead of the globe when no backend is available (AC14)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const result = await mountApp(container, { backend: 'webgl2', loop: false, panel: false, settings: { resolution: 32 }, url });
    expect(result).toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/neither WebGPU nor WebGL2/);
    container.querySelector('.hud')?.remove();
  });

  it('gives the same data hash for the same seed and another for another seed (AC2)', async () => {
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

  it('adds elevation, plate, crust and boundary to the hover readout, in words (AC11, AC15)', async () => {
    const mounted = await mount();
    const rect = mounted.canvas.getBoundingClientRect();
    mounted.canvas.dispatchEvent(pointer('pointermove', rect.left + 400, rect.top + 300));
    mounted.renderFrame();
    expect(mounted.readoutText()).toMatch(/(Elevation|Depth) \d+ m · Biome: [A-Za-z ]+ · Plate \d+ · (Continental|Oceanic) crust/);
  });

  it('shows the legend of the map mode on screen, naming every colour and line (AC11, AC15)', async () => {
    const mounted = await mount();
    const legend = container.querySelector('[data-testid="legend"]')!;
    mounted.setMapMode('elevation');
    expect(legend.textContent).toContain('Elevation');
    expect(legend.textContent).toMatch(/Deep ocean/);
    mounted.setMapMode('plates');
    expect(legend.textContent).toContain('Plates');
    expect(legend.textContent).toMatch(/Continents colliding/);
    // Boundary types show a sample of their line style, not only a colour.
    expect(legend.querySelectorAll('svg line[stroke-dasharray]').length).toBeGreaterThanOrEqual(4);
    expect(legend.querySelectorAll('.hud-legend-row').length).toBeGreaterThan(6);
    expect(errors).toEqual([]);
  });

  it('opens on the biomes mode, names the biome under the cursor and lists every biome in the legend (AC11, AC15)', async () => {
    const mounted = await mount();
    const legend = container.querySelector('[data-testid="legend"]')!;
    expect(legend.textContent).toContain('Biomes');
    for (const biome of BIOMES)
      expect(legend.textContent, biome.name).toContain(biome.name);
    expect(legend.querySelectorAll('svg line').length).toBe(1);
    const rect = mounted.canvas.getBoundingClientRect();
    mounted.canvas.dispatchEvent(pointer('pointermove', rect.left + 400, rect.top + 300));
    mounted.renderFrame();
    expect(mounted.readoutText()).toMatch(/Biome: [A-Z][A-Za-z ]+/);
    expect(errors).toEqual([]);
  });

  it('changes a biome colour from the panel, on the globe and in the legend', async () => {
    const mounted = await mount(1, false, true);
    const setBiomeColors = vi.spyOn(mounted.globe, 'setBiomeColors');
    const picker = control('Tundra').querySelector<HTMLInputElement>('input[type="color"]')!;
    picker.value = '#ff0000';
    picker.dispatchEvent(new Event('input', { bubbles: true }));
    expect(setBiomeColors).toHaveBeenCalled();
    expect(setBiomeColors.mock.calls.at(-1)![0][BIOME_TUNDRA]).toBe(0xFF0000);
    const legend = container.querySelector('[data-testid="legend"]')!;
    const row = [...legend.querySelectorAll<HTMLElement>('.hud-legend-row')].find(element => element.textContent?.startsWith('Tundra'))!;
    expect(row.querySelector<HTMLElement>('.hud-legend-swatch')!.style.background).toBe('rgb(255, 0, 0)');
    mounted.renderFrame();
    expect(errors).toEqual([]);
  });

  it('adds temperature, precipitation and wind of both seasons to the hover readout, in words (AC11, AC15)', async () => {
    const mounted = await mount();
    const rect = mounted.canvas.getBoundingClientRect();
    mounted.canvas.dispatchEvent(pointer('pointermove', rect.left + 400, rect.top + 300));
    mounted.renderFrame();
    expect(mounted.readoutText()).toMatch(/Temperature -?\d+\.\d °C in June, -?\d+\.\d °C in December/);
    expect(mounted.readoutText()).toMatch(/Precipitation \d+ mm\/month in June, \d+ in December \(\d+ mm a year\)/);
    expect(mounted.readoutText()).toMatch(/Wind (calm|\d+\.\d m\/s from the [a-z-]+) in June/);
  });

  it('names the season in the legend of the climate modes and follows the season control (AC11)', async () => {
    const mounted = await mount(1, false, true);
    const legend = container.querySelector('[data-testid="legend"]')!;
    choose(controlSelect('Map mode'), 'Temperature');
    expect(legend.textContent).toContain('Temperature, yearly mean');
    expect(legend.textContent).toMatch(/20 °C: warm/);
    choose(controlSelect('Season (climate modes)'), 'June');
    expect(legend.textContent).toContain('Temperature, June');
    mounted.setSeason('december');
    mounted.setMapMode('wind');
    expect(legend.textContent).toContain('Wind, December');
    expect(legend.textContent).toMatch(/Arrow: direction the wind blows towards/);
    expect(errors).toEqual([]);
  });

  it('regenerates with the temperature, rainfall and tilt settings (AC8)', async () => {
    const mounted = await mount();
    const change = { axialTilt: 40, rainfallFactor: 2, temperatureOffset: -5 };
    mounted.applySettings(change);
    await mounted.whenIdle();
    expect(mounted.dataHash).toBe(expectedHash({ ...change, seed: 1 }));
    expect(new URLSearchParams(url.search()).get('tilt')).toBe('40');
    expect(new URLSearchParams(url.search()).get('rain')).toBe('2');
    expect(new URLSearchParams(url.search()).get('temp')).toBe('-5');
    expect(errors).toEqual([]);
  });

  it('regenerates with the plate, fragmentation and mountain settings (AC7)', async () => {
    const mounted = await mount();
    const change = { continentFragmentation: 1, mountainHeight: 2, plateCount: 5 };
    mounted.applySettings(change);
    await mounted.whenIdle();
    expect(mounted.dataHash).toBe(expectedHash({ ...change, seed: 1 }));
    expect(new URLSearchParams(url.search()).get('plates')).toBe('5');
    expect(errors).toEqual([]);
  });

  it('switches every map mode and lighting without errors', async () => {
    // Every mode and lighting goes through the canvas and a read-back; nothing reads the canvas, so a
    // small one (same aspect) does: in software rendering, full-size frames made up most of the time.
    container.style.width = '200px';
    container.style.height = '150px';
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

describe('generation', () => {
  it('picks a random seed when the URL has none, writes it, and rebuilds the same planet from the written URL (AC5)', async () => {
    const first = await mountApp(container, {
      backend: inject('backend') === 'webgl2' ? 'webgl2' : 'auto',
      loop: false,
      panel: false,
      settings: { resolution: 32 },
      smoothing: false,
      stageMinMs: 0,
      url,
    });
    app = first;
    expect(url.search()).toMatch(/^\?(?=.*seed=\d)(?=.*res=32)/);
    const written = url.search();
    const hash = first!.dataHash;
    unmount();

    const again = await mount(1, false, false, { settings: {}, url: memoryUrl(written) });
    expect(again.settings).toEqual(settingsFromSearch(written));
    expect(again.dataHash).toBe(hash);
  });

  it('regenerates when a setting changes, cancels the run before it and writes the URL (AC5)', async () => {
    const mounted = await mount(1);
    const first = mounted.dataHash;
    mounted.applySettings({ seed: 10 });
    expect(mounted.generating).toBe(true);
    expect(container.dataset.generating).toBe('true');
    expect(container.querySelector('[data-testid="progress"]')).toHaveProperty('hidden', false);
    mounted.applySettings({ oceanCoverage: 40, seed: 11 });
    await mounted.whenIdle();
    expect(mounted.generating).toBe(false);
    expect(mounted.dataHash).toBe(expectedHash({ oceanCoverage: 40, seed: 11 }));
    expect(mounted.dataHash).not.toBe(first);
    expect(new URLSearchParams(url.search()).get('seed')).toBe('11');
    expect(new URLSearchParams(url.search()).get('ocean')).toBe('40');
    expect(settingsFromSearch(url.search())).toEqual(mounted.settings);
    expect(errors).toEqual([]);
  });

  it('randomizes the seed from the panel', async () => {
    const mounted = await mount(1, false, true);
    const before = mounted.dataHash;
    control('Randomize seed').querySelector('button')!.click();
    await mounted.whenIdle();
    expect(mounted.dataHash).not.toBe(before);
    expect(mounted.settings.seed).not.toBe(1);
    expect(new URLSearchParams(url.search()).get('seed')).toBe(String(mounted.settings.seed));
  });

  it('switches resolution and still draws the planet', async () => {
    const mounted = await mount(2);
    mounted.applySettings({ resolution: 64 });
    await mounted.whenIdle();
    expect(mounted.grid.resolution).toBe(64);
    const expected = generatePlanet({ resolution: 64, seed: 2 });
    expect(mounted.dataHash).toBe(hashPlanetLayers(expected.layers, expected.lakes));
    const frame = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 128);
    expect(luminanceSpread(frame)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  it('shows each stage in its map mode while watching, then returns to the chosen mode (AC4)', async () => {
    const mounted = await mount(1);
    mounted.setMapMode('grid');
    const modes = spyOnMapModes(mounted);
    mounted.applySettings({ seed: 2 });
    await mounted.whenIdle();
    expect(modes).toEqual(['plates', 'elevation', 'precipitation', 'elevation', 'precipitation', 'elevation', 'biomes', 'grid']);
  });

  it('applies only the final result when watching is off (AC4)', async () => {
    const mounted = await mount(1, false, false, { watching: false });
    mounted.setMapMode('grid');
    const modes = spyOnMapModes(mounted);
    mounted.applySettings({ seed: 2 });
    await mounted.whenIdle();
    expect(modes).toEqual(['grid']);
    expect(mounted.dataHash).toBe(expectedHash({ seed: 2 }));
  });

  it('shows a message and keeps the previous planet when a generation fails (AC14)', async () => {
    let crash = false;
    const mounted = await mount(1, false, false, { createWorker: () => crash ? new ErrorReplyWorker() : createGenerationWorker() });
    const hash = mounted.dataHash;
    const frameBefore = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    crash = true;
    mounted.applySettings({ seed: 99 });
    await mounted.whenIdle();
    expect(mounted.dataHash).toBe(hash);
    expect(mounted.settings.seed).toBe(1);
    expect(new URLSearchParams(url.search()).get('seed')).toBe('1');
    expect(container.querySelector('.hud-toast[role="alert"]')?.textContent).toContain('boom');
    expect(container.querySelector('[data-testid="progress"]')).toHaveProperty('hidden', true);
    const frameAfter = await readFrame(mounted.renderer, mounted.globe.scene, mounted.threeCamera, 64);
    expect(frameAfter.pixels).toEqual(frameBefore.pixels);
    expect(errors).toEqual([]);
  });

  it('shows a message when the first generation fails, and still mounts', async () => {
    const mounted = await mount(1, false, false, { createWorker: () => new CrashedWorker() });
    expect(mounted.dataHash).toBe('');
    expect(container.dataset.ready).toBeUndefined();
    expect(container.querySelector('.hud-toast[role="alert"]')?.textContent).toContain('worker script error');
  });

  it('clamps out-of-range settings from the URL (AC14)', async () => {
    const mounted = await mount(1, false, false, { settings: {}, url: memoryUrl('?seed=3&res=1&ocean=900') });
    expect(mounted.settings).toMatchObject({ oceanCoverage: 100, resolution: 16, seed: 3 });
    expect(mounted.grid.resolution).toBe(16);
  });
});
