export type Backend = 'webgl2' | 'webgpu';

export interface BackendSupport {
  /** The `?webgl` switch: use the WebGL2 fallback even where WebGPU exists. */
  forceWebGL: boolean;
  hasWebGL2: boolean;
  hasWebGPU: boolean;
}

/** Whether the URL asks for the WebGL2 fallback (`?webgl`, with or without a value). */
export function wantsWebGL(search: string): boolean {
  const value = new URLSearchParams(search).get('webgl');
  return value !== null && value !== '0' && value !== 'false';
}

/** The backend to expect given what the browser offers, or `null` when it offers neither. */
export function chooseBackend(support: BackendSupport): Backend | null {
  if (support.hasWebGPU && !support.forceWebGL)
    return 'webgpu';
  return support.hasWebGL2 ? 'webgl2' : null;
}

/** What the current browser offers. WebGPU is judged by the API's presence; a missing adapter falls back at start-up. */
export function detectSupport(forceWebGL: boolean): BackendSupport {
  const canvas = document.createElement('canvas');
  const probe = canvas.getContext('webgl2');
  // Released at once: browsers keep only a few WebGL contexts alive and drop the oldest past that.
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  return {
    forceWebGL,
    hasWebGL2: probe !== null,
    hasWebGPU: typeof navigator !== 'undefined' && 'gpu' in navigator,
  };
}
