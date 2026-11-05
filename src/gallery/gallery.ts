// The gallery: a grid of small globes for consecutive seeds in one map mode,
// for judging the variety of planets and tuning settings. Development only:
// `gallery.html` is not a Vite entry, so it is never in the build.
//
// One renderer draws every globe in turn into an off-screen canvas and each
// picture is copied to the 2D canvas of its tile, so the page holds one
// graphics context however many planets it shows.

import { PerspectiveCamera, Vector3 } from 'three/webgpu';

import type { Lighting, MapMode } from '@/render/globe';
import type { WorkerFactory } from '@/worker/client';

import { createHud } from '@/app/hud';
import { CubeSphereGrid } from '@/planet/grid';
import { hashPlanetLayers } from '@/planet/planet-data';
import { chooseBackend, detectSupport, wantsWebGL } from '@/render/backend';
import { Globe, LIGHTINGS, MAP_MODES } from '@/render/globe';
import { legendFor } from '@/render/palettes';
import { createRenderer } from '@/render/renderer';
import { GenerationClient } from '@/worker/client';
import { createGenerationWorker } from '@/worker/create-worker';

import type { GalleryParams } from './params';

import { galleryParams, gallerySearch, tileSeed } from './params';

export interface GalleryOptions {
  /** `webgl2` forces the fallback, like the `?webgl` URL switch. */
  backend?: 'auto' | 'webgl2';
  /** How many planets generate at once (default 3). */
  concurrency?: number;
  /** Starts a generation worker (default: the real one). */
  createWorker?: WorkerFactory;
  /** Draw frames on a loop (default). Tests turn it off and call `renderFrame` themselves. */
  loop?: boolean;
  /** Where the page goes when a control that needs new planets changes (default: load the new address). */
  navigate?: (search: string) => void;
  /** The query string (default: the address bar's). */
  search?: string;
}

export interface GalleryTile {
  readonly canvas: HTMLCanvasElement;
  /** The planet's data hash once it is generated, empty before. */
  readonly hash: string;
  readonly ready: boolean;
  readonly seed: number;
}

export interface Gallery {
  readonly canvas: HTMLCanvasElement;
  readonly params: GalleryParams;
  readonly tiles: readonly GalleryTile[];
  readonly destroy: () => void;
  /** Draws the tiles whose picture is out of date and on screen now. */
  readonly renderFrame: () => void;
  /** Resolves once every planet has been generated and drawn. */
  readonly whenReady: () => Promise<void>;
}

/** Pixels of a tile's picture. */
const TILE_PX = 320;
const CAMERA_FOV = 30;
/** Far enough that the whole globe fits the field of view with a small margin. */
const CAMERA_DISTANCE = 1.08 / Math.sin(CAMERA_FOV / 2 * Math.PI / 180);
const DEGREES_PER_PIXEL = 0.4;
const MAX_PITCH = 89;
const START_PITCH = 20;
const DEFAULT_CONCURRENCY = 3;

interface Tile extends GalleryTile {
  caption: HTMLElement;
  ctx: CanvasRenderingContext2D;
  drawnVersion: number;
  globe: Globe;
  hash: string;
  ready: boolean;
}

/** Mounts the gallery into a container and starts generating its planets. Resolves to null after showing a notice when the browser cannot draw. */
export async function mountGallery(container: HTMLElement, options: GalleryOptions = {}): Promise<Gallery | null> {
  const search = options.search ?? window.location.search;
  const params = galleryParams(search);
  const hud = createHud(container);
  hud.stats.hidden = true;
  hud.readout.hidden = true;

  const forceWebGL = options.backend === 'webgl2' || wantsWebGL(search);
  if (chooseBackend(detectSupport(forceWebGL)) === null) {
    hud.notice('This browser offers neither WebGPU nor WebGL2, so the planets cannot be drawn.');
    return null;
  }
  const drawing = document.createElement('canvas');
  drawing.width = TILE_PX;
  drawing.height = TILE_PX;
  let handle;
  try {
    handle = await createRenderer(drawing, forceWebGL);
  }
  catch (error) {
    hud.notice(`The graphics backend failed to start: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
  const { renderer } = handle;
  renderer.setPixelRatio(1);
  renderer.setSize(TILE_PX, TILE_PX, false);

  const background = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#000000';
  const state = { lighting: params.lighting, mode: params.mode, pitch: START_PITCH, yaw: 0 };
  let viewVersion = 1;

  // The page: a bar of controls over a scrolling grid of tiles. The legend sits in the overlay.
  const scroller = document.createElement('div');
  scroller.className = 'gallery-scroll';
  const bar = document.createElement('div');
  bar.className = 'gallery-bar';
  const grid = document.createElement('div');
  grid.className = 'gallery-grid';
  scroller.append(bar, grid);
  container.prepend(scroller);

  const go = (next: GalleryParams): void => {
    const target = gallerySearch(next, search);
    if (options.navigate)
      options.navigate(target);
    else
      window.location.assign(`${window.location.pathname}${target}`);
  };

  const field = <T extends HTMLElement>(label: string, element: T): T => {
    const wrapper = document.createElement('label');
    wrapper.append(`${label} `, element);
    bar.append(wrapper);
    return element;
  };
  const numberInput = (value: number, min: number, max: number): HTMLInputElement => {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);
    return input;
  };
  const select = (entries: readonly { id: string; label: string }[], value: string): HTMLSelectElement => {
    const element = document.createElement('select');
    for (const entry of entries)
      element.append(new Option(entry.label, entry.id, false, entry.id === value));
    return element;
  };

  // Seeds, count and resolution need new planets: they reload the page with the new address.
  const fromInput = field('First seed', numberInput(params.from, 0, 0xFFFFFFFF));
  const countInput = field('Planets', numberInput(params.count, 1, 36));
  // The resolution in the address is always listed, so a value from the URL shows up as it is.
  const resolutions = [...new Set([64, 96, 128, 256, params.settings.resolution])].sort((a, b) => a - b);
  const resolutionInput = field('Resolution', select(resolutions.map(n => ({ id: String(n), label: String(n) })), String(params.settings.resolution)));
  const modeSelect = field('Map mode', select(MAP_MODES, state.mode));
  const lightingSelect = field('Lighting', select(LIGHTINGS, state.lighting));
  const regenerate = (): void => {
    go({ ...params, count: Number(countInput.value), from: Number(fromInput.value), lighting: state.lighting, mode: state.mode, settings: { ...params.settings, resolution: Number(resolutionInput.value) } });
  };
  for (const input of [fromInput, countInput, resolutionInput])
    input.addEventListener('change', regenerate);

  const sharedGrid = new CubeSphereGrid(params.settings.resolution);
  const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 30);
  const right = new Vector3();
  const up = new Vector3();
  const back = new Vector3();

  /** Points the camera at the planet from the view's yaw and pitch, and returns the light directions relative to it. */
  const placeCamera = (): void => {
    const yaw = state.yaw * Math.PI / 180;
    const pitch = state.pitch * Math.PI / 180;
    camera.position.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)).multiplyScalar(CAMERA_DISTANCE);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(right, up, back);
  };

  const tiles: Tile[] = [];
  for (let index = 0; index < params.count; index++) {
    const seed = tileSeed(params, index);
    const element = document.createElement('figure');
    element.className = 'gallery-tile';
    const canvas = document.createElement('canvas');
    canvas.width = TILE_PX;
    canvas.height = TILE_PX;
    canvas.dataset.testid = 'tile';
    const caption = document.createElement('figcaption');
    caption.textContent = `Seed ${seed}: generating`;
    element.append(canvas, caption);
    grid.append(element);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, TILE_PX, TILE_PX);
    const globe = new Globe(sharedGrid);
    globe.setBackground(background);
    globe.setPlanetSeed(seed);
    globe.setPlanetRadius(params.settings.radius);
    tiles.push({ canvas, caption, ctx, drawnVersion: 0, globe, hash: '', ready: false, seed });
  }

  const applyView = (): void => {
    for (const tile of tiles) {
      tile.globe.setMapMode(state.mode);
      tile.globe.setLighting(state.lighting);
    }
    hud.setLegend(legendFor(state.mode));
    viewVersion++;
  };
  applyView();
  modeSelect.addEventListener('change', () => {
    state.mode = modeSelect.value as MapMode;
    applyView();
  });
  lightingSelect.addEventListener('change', () => {
    state.lighting = lightingSelect.value as Lighting;
    applyView();
  });

  const onScreen = (tile: Tile): boolean => {
    const box = scroller.getBoundingClientRect();
    const rect = tile.canvas.getBoundingClientRect();
    return rect.bottom > box.top && rect.top < box.bottom;
  };

  const drawTile = (tile: Tile): void => {
    // The sun comes from the right and a little above the viewer, so every planet shows a day side and a terminator.
    tile.globe.setSunDirection(back.x * 0.8 + right.x * 0.5 + up.x * 0.3, back.y * 0.8 + right.y * 0.5 + up.y * 0.3, back.z * 0.8 + right.z * 0.5 + up.z * 0.3);
    tile.globe.setEvenLightDirection(back.x + 0.8 * up.x - 0.5 * right.x, back.y + 0.8 * up.y - 0.5 * right.y, back.z + 0.8 * up.z - 0.5 * right.z);
    renderer.render(tile.globe.scene, camera);
    // Copied in the same task as the render, before the canvas is presented.
    tile.ctx.drawImage(drawing, 0, 0, TILE_PX, TILE_PX);
    tile.drawnVersion = viewVersion;
  };

  const renderFrame = (): void => {
    placeCamera();
    for (const tile of tiles) {
      if (tile.ready && tile.drawnVersion !== viewVersion && onScreen(tile))
        drawTile(tile);
    }
    if (tiles.every(tile => tile.ready && tile.drawnVersion === viewVersion))
      container.dataset.ready = 'true';
  };

  // Dragging anywhere on the grid turns every planet together.
  let drag: { x: number; y: number } | null = null;
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button === 0)
      drag = { x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!drag)
      return;
    state.yaw -= (event.clientX - drag.x) * DEGREES_PER_PIXEL;
    state.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, state.pitch + (event.clientY - drag.y) * DEGREES_PER_PIXEL));
    drag = { x: event.clientX, y: event.clientY };
    viewVersion++;
  };
  const endDrag = (): void => {
    drag = null;
  };
  grid.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // Generation: a few workers share the queue of tiles.
  const clients: GenerationClient[] = [];
  const queue = [...tiles];
  let waiting: (() => void)[] = [];
  const finishedAll = (): void => {
    if (tiles.every(tile => tile.ready || tile.caption.dataset.failed === 'true')) {
      const waiters = waiting;
      waiting = [];
      for (const resolve of waiters)
        resolve();
    }
  };
  const next = (client: GenerationClient): void => {
    const tile = queue.shift();
    if (!tile) {
      finishedAll();
      return;
    }
    client.start({ ...params.settings, seed: tile.seed }, {
      onError: (message) => {
        tile.caption.textContent = `Seed ${tile.seed}: failed (${message})`;
        tile.caption.dataset.failed = 'true';
        next(client);
      },
      onEvent: (event) => {
        if (event.type !== 'done')
          return;
        tile.globe.setLayers(event.layers);
        tile.hash = hashPlanetLayers(event.layers, event.lakes);
        tile.ready = true;
        tile.caption.textContent = `Seed ${tile.seed}`;
        next(client);
      },
    });
  };
  for (let k = 0; k < (options.concurrency ?? DEFAULT_CONCURRENCY); k++) {
    const client = new GenerationClient(options.createWorker ?? createGenerationWorker);
    clients.push(client);
    next(client);
  }

  let frame = 0;
  const loop = (): void => {
    renderFrame();
    frame = requestAnimationFrame(loop);
  };
  if (options.loop !== false)
    frame = requestAnimationFrame(loop);

  return {
    canvas: drawing,
    destroy() {
      cancelAnimationFrame(frame);
      for (const client of clients)
        client.cancel();
      grid.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      for (const tile of tiles)
        tile.globe.dispose();
      void renderer.dispose();
      scroller.remove();
      hud.root.remove();
      delete container.dataset.ready;
    },
    params,
    renderFrame,
    tiles,
    whenReady: async () => {
      if (!tiles.every(tile => tile.ready || tile.caption.dataset.failed === 'true')) {
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
        });
      }
      renderFrame();
    },
  };
}
