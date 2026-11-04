import { WebGPURenderer } from 'three/webgpu';

import type { Backend } from './backend';

export interface RendererHandle {
  backend: Backend;
  renderer: WebGPURenderer;
}

/**
 * Starts the renderer on a canvas: WebGPU where available, the WebGL2 fallback
 * otherwise or when forced. Rejects when neither works; the caller shows a notice.
 */
export async function createRenderer(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<RendererHandle> {
  const renderer = new WebGPURenderer({ antialias: true, canvas, forceWebGL });
  await renderer.init();
  // `backend` is typed loosely; only the WebGPU backend sets this flag.
  const backend: Backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  return { backend, renderer };
}
