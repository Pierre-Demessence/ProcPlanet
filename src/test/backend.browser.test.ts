import { expect, inject, it } from 'vitest';

// Guards the test set-up itself: the project named after a backend must have
// that backend, otherwise later renderer tests would fail for the wrong reason.
declare module 'vitest' {
  interface ProvidedContext {
    backend: 'webgl2' | 'webgpu';
  }
}

it('offers WebGL2, the fallback backend', () => {
  const canvas = document.createElement('canvas');

  expect(canvas.getContext('webgl2')).not.toBeNull();
});

it.runIf(inject('backend') === 'webgpu')('offers a WebGPU adapter', async () => {
  const adapter = await navigator.gpu?.requestAdapter();

  expect(adapter).toBeTruthy();
});
