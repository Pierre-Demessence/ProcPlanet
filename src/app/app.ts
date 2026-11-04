import type { WebGPURenderer } from 'three/webgpu';

import { quatRotate } from '@pierre/ecs/modules/math';
import { FrameStats } from '@pierre/ecs/modules/stats';
import { AnimationFrameTickSource } from '@pierre/ecs/modules/tick';
import { PerspectiveCamera } from 'three/webgpu';

import type { Backend } from '@/render/backend';
import type { Lighting, MapMode } from '@/render/globe';

import { CubeSphereGrid } from '@/planet/grid';
import { hashLayer } from '@/planet/hash';
import { placeholderElevation } from '@/planet/placeholder';
import { chooseBackend, detectSupport } from '@/render/backend';
import { Globe } from '@/render/globe';
import { createRenderer } from '@/render/renderer';

import { GlobeCamera } from './globe-camera';
import { createHud, READOUT_HINT } from './hud';
import { createPanel } from './panel';
import { formatReadout, readoutAt } from './readout';

export interface AppOptions {
  /** `webgl2` forces the fallback, like the `?webgl` URL switch. */
  backend?: 'auto' | 'webgl2';
  /** Draw frames on a loop (default). Tests turn it off and call `renderFrame` themselves. */
  loop?: boolean;
  /** Show the control panel (default). */
  panel?: boolean;
  /** Cells per face edge (default 256). */
  resolution?: number;
  seed?: number;
  /** Ease the camera zoom (default). Tests turn it off. */
  smoothing?: boolean;
}

export interface App {
  readonly backend: Backend;
  readonly camera: GlobeCamera;
  readonly canvas: HTMLCanvasElement;
  /** Hash of the planet's data, for tests to compare planets. */
  readonly dataHash: string;
  readonly globe: Globe;
  readonly grid: CubeSphereGrid;
  readonly destroy: () => void;
  /** The hover readout's current text. */
  readonly renderer: WebGPURenderer;
  readonly readoutText: () => string;
  /** Draws one frame now. */
  readonly threeCamera: PerspectiveCamera;
  readonly renderFrame: (deltaMs?: number) => void;
  readonly setLighting: (lighting: Lighting) => void;
  readonly setMapMode: (mode: MapMode) => void;
}

const DEFAULT_RESOLUTION = 256;
const DEFAULT_SEED = 1;
/** Pixels of wheel delta that stand for one text line in browsers that report lines. */
const LINE_HEIGHT_PX = 33;

/**
 * Mounts the globe viewer into a container. Resolves once the first frame is
 * drawn (the container then has `data-ready="true"`), or to null after showing
 * a notice when the browser cannot draw the globe.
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

  const grid = new CubeSphereGrid(options.resolution ?? DEFAULT_RESOLUTION);
  const elevation = placeholderElevation(grid, options.seed ?? DEFAULT_SEED);
  const dataHash = hashLayer(elevation);
  const globe = new Globe(grid);
  globe.setElevation(elevation);

  const camera = new GlobeCamera({
    smoothing: options.smoothing ?? true,
    viewportH: Math.max(1, container.clientHeight),
    viewportW: Math.max(1, container.clientWidth),
  });
  const threeCamera = new PerspectiveCamera();
  const stats = new FrameStats();
  const state = { lighting: 'sun' as Lighting, mapMode: 'noise' as MapMode, showStats: true };
  let pointer: { x: number; y: number } | null = null;

  const applyBackground = (): void => {
    globe.setBackground(getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#000000');
  };
  applyBackground();
  const colorScheme = matchMedia('(prefers-color-scheme: dark)');
  colorScheme.addEventListener('change', applyBackground);

  const setMapMode = (mode: MapMode): void => {
    state.mapMode = mode;
    globe.setMapMode(mode);
  };
  const setLighting = (lighting: Lighting): void => {
    state.lighting = lighting;
    globe.setLighting(lighting);
  };
  setMapMode(state.mapMode);
  setLighting(state.lighting);

  const panel = options.panel === false
    ? null
    : createPanel(state, {
        onLighting: setLighting,
        onMapMode: setMapMode,
        onShowStats: (show) => {
          hud.stats.hidden = !show;
        },
      });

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
    hud.readout.textContent = surface ? formatReadout(grid, readoutAt(grid, surface)) : READOUT_HINT;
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

  const ticks = new AnimationFrameTickSource();
  const statusLine = (): string => `${backend === 'webgpu' ? 'WebGPU' : 'WebGL2'} · ${Math.round(stats.fps)} fps · ${stats.avgMs.toFixed(1)} ms`;
  ticks.subscribe(({ deltaMs = 0 }) => {
    if (deltaMs > 0)
      stats.sample(deltaMs);
    renderFrame(deltaMs || undefined);
    hud.stats.textContent = statusLine();
  });
  if (options.loop !== false)
    ticks.start();

  renderFrame();
  hud.stats.textContent = statusLine();
  container.dataset.ready = 'true';

  return {
    backend,
    camera,
    canvas,
    dataHash,
    destroy() {
      ticks.stop();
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
    },
    globe,
    grid,
    readoutText: () => hud.readout.textContent ?? '',
    renderer,
    renderFrame,
    setLighting,
    setMapMode,
    threeCamera,
  };
}
