import type { WebGPURenderer } from 'three/webgpu';

import { quatRotate } from '@pierre/ecs/modules/math';
import { FrameStats } from '@pierre/ecs/modules/stats';
import { AnimationFrameTickSource } from '@pierre/ecs/modules/tick';
import { PerspectiveCamera } from 'three/webgpu';

import type { PipelineEvent } from '@/planet/pipeline';
import type { Lake, PlanetLayers } from '@/planet/planet-data';
import type { PlanetSettings } from '@/planet/settings';
import type { Backend } from '@/render/backend';
import type { Lighting, MapMode, Season } from '@/render/globe';
import type { WorkerFactory } from '@/worker/client';

import { CubeSphereGrid } from '@/planet/grid';
import { hashPlanetLayers } from '@/planet/planet-data';
import { normalizeSettings, searchHasSeed, settingsEqual, settingsFromJson, settingsFromSearch, settingsToJson, settingsToSearch } from '@/planet/settings';
import { chooseBackend, detectSupport } from '@/render/backend';
import { Globe } from '@/render/globe';
import { legendFor } from '@/render/palettes';
import { createRenderer } from '@/render/renderer';
import { GenerationClient } from '@/worker/client';
import { createGenerationWorker } from '@/worker/create-worker';

import type { Panel } from './panel';
import type { UrlStore } from './url-state';
import type { WatchAction } from './watch';

import { GlobeCamera } from './globe-camera';
import { createHud, READOUT_HINT } from './hud';
import { assignLook, biomeColorsById, defaultLook, lookFromJson, lookToJson } from './look';
import { createPanel } from './panel';
import { formatReadout, readoutAt } from './readout';
import { windowUrl, writeSettings } from './url-state';
import { STAGE_MAP_MODES, STAGE_MIN_MS, WatchDirector } from './watch';

export interface AppOptions {
  /** `webgl2` forces the fallback, like the `?webgl` URL switch. */
  backend?: 'auto' | 'webgl2';
  /** Starts the generation worker (default: the real one). Tests pass a fake. */
  createWorker?: WorkerFactory;
  /** Draw frames on a loop (default). Tests turn it off and call `renderFrame` themselves. */
  loop?: boolean;
  /** Show the control panel (default). */
  panel?: boolean;
  /** Settings under the ones in the URL; without a seed in either, a random one is picked. */
  settings?: Partial<PlanetSettings>;
  /** Ease the camera zoom (default). Tests turn it off. */
  smoothing?: boolean;
  /** How long watching shows each stage, in milliseconds (default 0.5 s). Tests use 0, which needs no frame loop. */
  stageMinMs?: number;
  /** Where the seed and settings are written (default: the address bar); null keeps them out of the URL. */
  url?: UrlStore | null;
  /** Show each stage as it generates (default). */
  watching?: boolean;
}

export interface App {
  readonly backend: Backend;
  readonly camera: GlobeCamera;
  readonly canvas: HTMLCanvasElement;
  /** Hash of the finished planet's data, for tests to compare planets; empty before the first one. */
  readonly dataHash: string;
  /** Whether a generation is running (or being shown while watching). */
  readonly generating: boolean;
  readonly globe: Globe;
  readonly grid: CubeSphereGrid;
  /** The settings of the planet shown, or being generated. */
  readonly settings: PlanetSettings;
  readonly applySettings: (change: Partial<PlanetSettings>) => void;
  readonly destroy: () => void;
  /** The hover readout's current text. */
  readonly renderer: WebGPURenderer;
  readonly readoutText: () => string;
  /** Draws one frame now. */
  readonly threeCamera: PerspectiveCamera;
  readonly renderFrame: (deltaMs?: number) => void;
  readonly setLighting: (lighting: Lighting) => void;
  readonly setMapMode: (mode: MapMode) => void;
  readonly setSeason: (season: Season) => void;
  /** Resolves once no generation is running. */
  readonly whenIdle: () => Promise<void>;
}

/** Pixels of wheel delta that stand for one text line in browsers that report lines. */
const LINE_HEIGHT_PX = 33;

/**
 * Mounts the globe viewer into a container and generates its first planet.
 * Resolves once that planet is shown (the container then has
 * `data-ready="true"` and its `data-hash`), or to null after showing a notice
 * when the browser cannot draw the globe.
 */
export async function mountApp(container: HTMLElement, options: AppOptions = {}): Promise<App | null> {
  const hud = createHud(container);
  const forceWebGL = options.backend === 'webgl2';
  if (chooseBackend(detectSupport(forceWebGL)) === null) {
    hud.notice('This browser offers neither WebGPU nor WebGL2, so the planet cannot be drawn.');
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'globe-canvas';
  container.prepend(canvas);

  let handle;
  try {
    handle = await createRenderer(canvas, forceWebGL);
  }
  catch (error) {
    canvas.remove();
    hud.notice(`The graphics backend failed to start: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
  const { backend, renderer } = handle;

  const url = options.url === undefined ? windowUrl : options.url;
  const search = url?.search() ?? '';
  let settings = settingsFromSearch(search, options.settings);
  if (!searchHasSeed(search) && options.settings?.seed === undefined)
    settings = { ...settings, seed: randomSeed() };

  let grid = new CubeSphereGrid(settings.resolution);
  const globe = new Globe(grid);
  // Nothing to show until the first planet arrives.
  globe.setVisible(false);

  const camera = new GlobeCamera({
    smoothing: options.smoothing ?? true,
    viewportH: Math.max(1, container.clientHeight),
    viewportW: Math.max(1, container.clientWidth),
  });
  const threeCamera = new PerspectiveCamera();
  const stats = new FrameStats();
  const state = {
    axialTilt: settings.axialTilt,
    lighting: 'sun' as Lighting,
    continentFragmentation: settings.continentFragmentation,
    look: defaultLook(),
    mapMode: 'biomes' as MapMode,
    mountainHeight: settings.mountainHeight,
    oceanCoverage: settings.oceanCoverage,
    plateCount: settings.plateCount,
    rainfallFactor: settings.rainfallFactor,
    reliefExaggeration: 0,
    resolution: settings.resolution,
    season: 'annual' as Season,
    seed: settings.seed,
    showStats: true,
    temperatureOffset: settings.temperatureOffset,
    watching: options.watching ?? true,
  };
  let pointer: { x: number; y: number } | null = null;
  /** The layers on screen, for the hover readout; they fill in as the stages of a watched run arrive. */
  let shown: Partial<PlanetLayers> = {};

  const applyBackground = (): void => {
    globe.setBackground(getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#000000');
  };
  applyBackground();
  const colorScheme = matchMedia('(prefers-color-scheme: dark)');
  colorScheme.addEventListener('change', applyBackground);

  // Every change of what the globe shows goes through here, so the legend always matches it.
  const showMode = (mode: MapMode): void => {
    globe.setMapMode(mode);
    hud.setLegend(legendFor(mode, state.season, biomeColorsById(state.look)));
  };
  const setMapMode = (mode: MapMode): void => {
    state.mapMode = mode;
    showMode(mode);
  };
  const setLighting = (lighting: Lighting): void => {
    state.lighting = lighting;
    globe.setLighting(lighting);
  };
  const setSeason = (season: Season): void => {
    state.season = season;
    globe.setSeason(season);
    showMode(state.mapMode);
  };
  // The look knobs and the biome colours reach the globe and the legend through here.
  const applyLook = (): void => {
    globe.setBiomeColors(biomeColorsById(state.look));
    globe.setReliefShading(state.look.reliefShading);
    globe.setOceanDepth(state.look.oceanDepth);
    showMode(state.mapMode);
  };
  globe.setSeason(state.season);
  applyLook();
  setMapMode(state.mapMode);
  setLighting(state.lighting);

  let panel: Panel | null = null;
  const syncPanel = (): void => {
    state.axialTilt = settings.axialTilt;
    state.continentFragmentation = settings.continentFragmentation;
    state.mountainHeight = settings.mountainHeight;
    state.oceanCoverage = settings.oceanCoverage;
    state.plateCount = settings.plateCount;
    state.rainfallFactor = settings.rainfallFactor;
    state.resolution = settings.resolution;
    state.seed = settings.seed;
    state.temperatureOffset = settings.temperatureOffset;
    panel?.refresh();
  };

  const resize = (): void => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.resize(width, height);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  const updateReadout = (): void => {
    const surface = pointer ? camera.pick(pointer.x, pointer.y) : null;
    hud.readout.textContent = surface ? formatReadout(grid, readoutAt(grid, surface, shown)) : READOUT_HINT;
  };

  const syncThreeCamera = (): void => {
    const { position, rotation } = camera.pose;
    threeCamera.position.set(position.x, position.y, position.z);
    threeCamera.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    threeCamera.fov = (camera.lens.fovY * 180) / Math.PI;
    threeCamera.aspect = camera.lens.viewportW / camera.lens.viewportH;
    threeCamera.near = camera.lens.near;
    threeCamera.far = camera.lens.far;
    threeCamera.updateProjectionMatrix();
    // Under even lighting, relief shades against a light up and to the left of the camera.
    const back = quatRotate(rotation, { x: 0, y: 0, z: 1 });
    const up = quatRotate(rotation, { x: 0, y: 1, z: 0 });
    const right = quatRotate(rotation, { x: 1, y: 0, z: 0 });
    globe.setEvenLightDirection(
      back.x + 0.8 * up.x - 0.5 * right.x,
      back.y + 0.8 * up.y - 0.5 * right.y,
      back.z + 0.8 * up.z - 0.5 * right.z,
    );
  };

  const renderFrame = (deltaMs = 16): void => {
    camera.update(deltaMs);
    syncThreeCamera();
    updateReadout();
    renderer.render(globe.scene, threeCamera);
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0)
      return;
    const rect = canvas.getBoundingClientRect();
    if (camera.beginDrag(event.clientX - rect.left, event.clientY - rect.top)) {
      try {
        canvas.setPointerCapture(event.pointerId);
      }
      catch {
        // A synthetic pointer has nothing to capture; the drag still works.
      }
      canvas.classList.add('dragging');
    }
  };
  const onPointerMove = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    camera.drag(pointer.x, pointer.y);
  };
  const endDrag = (): void => {
    camera.endDrag();
    canvas.classList.remove('dragging');
  };
  const onPointerLeave = (): void => {
    if (!camera.dragging)
      pointer = null;
  };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    camera.zoom(event.deltaMode === 1 ? event.deltaY * LINE_HEIGHT_PX : event.deltaY);
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // Generation: the worker builds the planet; watching replays its stages at a watchable pace.
  const client = new GenerationClient(options.createWorker ?? createGenerationWorker);
  let committed: { hash: string; lakes: readonly Lake[]; layers: PlanetLayers; settings: PlanetSettings } | null = null;
  let director: WatchDirector | null = null;
  let generating = false;
  let idleWaiters: (() => void)[] = [];

  const display = (planet: PlanetSettings, layers: Partial<PlanetLayers>): void => {
    if (grid.resolution !== planet.resolution) {
      grid = new CubeSphereGrid(planet.resolution);
      globe.setGrid(grid);
      shown = {};
    }
    globe.setPlanetSeed(planet.seed);
    globe.setPlanetRadius(planet.radius);
    shown = { ...shown, ...layers };
    globe.setLayers(layers);
    globe.setVisible(true);
  };

  const endGeneration = (): void => {
    generating = false;
    delete container.dataset.generating;
    hud.hideProgress();
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters)
      resolve();
  };

  const finish = (planet: PlanetSettings, layers: PlanetLayers, lakes: readonly Lake[]): void => {
    display(planet, layers);
    showMode(state.mapMode);
    committed = { hash: hashPlanetLayers(layers, lakes), lakes, layers, settings: planet };
    container.dataset.hash = committed.hash;
    container.dataset.ready = 'true';
    endGeneration();
  };

  const fail = (message: string): void => {
    director?.cancel();
    director = null;
    hud.toast(`Generating the planet failed: ${message}`, { alert: true });
    if (committed) {
      // Keep the previous planet, and show its settings again.
      settings = committed.settings;
      display(settings, committed.layers);
      showMode(state.mapMode);
      if (url)
        writeSettings(url, settings);
      syncPanel();
    }
    endGeneration();
  };

  const generate = (next: PlanetSettings): void => {
    settings = next;
    syncPanel();
    if (url)
      writeSettings(url, next);
    director?.cancel();
    generating = true;
    container.dataset.generating = 'true';
    hud.showProgress('Starting', 0);

    const perform = (action: WatchAction): void => {
      if (action.type === 'show-stage') {
        // The first stage starts a new planet: the lakes, rivers and ice of the last one must not show through.
        if (action.stage === 'plates')
          globe.clearWater();
        showMode(STAGE_MAP_MODES[action.stage]);
      }
      else if (action.type === 'apply') {
        display(next, action.layers);
      }
      else {
        finish(next, action.layers, action.lakes);
      }
    };
    const run = state.watching ? new WatchDirector(options.stageMinMs ?? STAGE_MIN_MS, perform) : null;
    director = run;

    let stageLabel = 'Starting';
    client.start(next, {
      onError: fail,
      onEvent: (event: PipelineEvent) => {
        if (event.type === 'progress') {
          hud.showProgress(stageLabel, event.fraction);
          return;
        }
        if (event.type === 'stage-start') {
          stageLabel = event.label;
          hud.showProgress(stageLabel, event.index / event.count);
        }
        if (run)
          run.push(event, performance.now());
        else if (event.type === 'done')
          finish(next, event.layers, event.lakes);
      },
    });
  };

  const applySettings = (change: Partial<PlanetSettings>): void => {
    const next = normalizeSettings({ ...settings, ...change });
    if (settingsEqual(next, settings) && (generating || committed !== null))
      syncPanel();
    else
      generate(next);
  };

  const copySettings = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(settingsToJson(settings));
      hud.toast('Settings copied.');
    }
    catch {
      hud.toast('The clipboard is not available here.', { alert: true });
    }
  };
  const pasteSettings = async (): Promise<void> => {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    }
    catch {
      hud.toast('The clipboard is not available here.', { alert: true });
      return;
    }
    const pasted = settingsFromJson(text);
    if (pasted)
      applySettings(pasted);
    else
      hud.toast('The clipboard does not hold planet settings.', { alert: true });
  };

  const copyLook = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(lookToJson(state.look));
      hud.toast('Look copied.');
    }
    catch {
      hud.toast('The clipboard is not available here.', { alert: true });
    }
  };
  const pasteLook = async (): Promise<void> => {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    }
    catch {
      hud.toast('The clipboard is not available here.', { alert: true });
      return;
    }
    const pasted = lookFromJson(text);
    if (!pasted) {
      hud.toast('The clipboard does not hold a look.', { alert: true });
      return;
    }
    assignLook(state.look, pasted);
    panel?.refresh();
    applyLook();
  };
  const openGallery = (): void => {
    const query = new URLSearchParams(settingsToSearch(settings));
    // The gallery generates many planets, at its own quick resolution whatever the app's; its menu changes it.
    query.delete('res');
    query.set('mode', state.mapMode);
    query.set('light', state.lighting);
    window.open(`gallery.html?${query.toString()}`, '_blank');
  };
  const resetLook = (): void => {
    assignLook(state.look, defaultLook());
    panel?.refresh();
    applyLook();
  };

  if (options.panel !== false) {
    panel = createPanel(state, {
      onCopy: () => void copySettings(),
      onCopyLook: () => void copyLook(),
      // The gallery page exists in development only (it is not part of the build).
      onGallery: import.meta.env.DEV && url === windowUrl ? openGallery : undefined,
      onLook: applyLook,
      onPasteLook: () => void pasteLook(),
      onResetLook: resetLook,
      onLighting: setLighting,
      onMapMode: setMapMode,
      onPaste: () => void pasteSettings(),
      onReliefExaggeration: (factor) => {
        state.reliefExaggeration = factor;
        globe.setReliefExaggeration(factor);
      },
      onRandomize: () => applySettings({ seed: randomSeed() }),
      onSeason: setSeason,
      onSetting: applySettings,
      onShowStats: (show) => {
        hud.stats.hidden = !show;
      },
      onWatching: (watching) => {
        state.watching = watching;
      },
    });
  }

  const ticks = new AnimationFrameTickSource();
  const statusLine = (): string => `${backend === 'webgpu' ? 'WebGPU' : 'WebGL2'} · ${Math.round(stats.fps)} fps · ${stats.avgMs.toFixed(1)} ms`;
  ticks.subscribe(({ deltaMs = 0 }) => {
    if (deltaMs > 0)
      stats.sample(deltaMs);
    director?.tick(performance.now());
    renderFrame(deltaMs || undefined);
    hud.stats.textContent = statusLine();
  });
  if (options.loop !== false)
    ticks.start();

  generate(settings);
  await new Promise<void>((resolve) => {
    if (generating)
      idleWaiters.push(resolve);
    else
      resolve();
  });
  renderFrame();
  hud.stats.textContent = statusLine();

  return {
    backend,
    camera,
    applySettings,
    canvas,
    get dataHash() {
      return committed?.hash ?? '';
    },
    destroy() {
      ticks.stop();
      client.cancel();
      director?.cancel();
      resizeObserver.disconnect();
      colorScheme.removeEventListener('change', applyBackground);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      panel?.destroy();
      globe.dispose();
      void renderer.dispose();
      canvas.remove();
      hud.root.remove();
      delete container.dataset.ready;
      delete container.dataset.generating;
      delete container.dataset.hash;
    },
    get generating() {
      return generating;
    },
    globe,
    get grid() {
      return grid;
    },
    readoutText: () => hud.readout.textContent ?? '',
    renderer,
    renderFrame,
    setLighting,
    setMapMode,
    setSeason,
    get settings() {
      return settings;
    },
    threeCamera,
    whenIdle: async () => generating ? new Promise<void>(resolve => idleWaiters.push(resolve)) : Promise.resolve(),
  };
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}
