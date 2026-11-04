import type { WorkerLike } from './client';

/** Starts the real generation worker. Vite bundles the worker file named in the `URL`. */
export function createGenerationWorker(): WorkerLike {
  // `WorkerLike` narrows the DOM's loosely typed `Worker` to the messages this worker speaks.
  return new Worker(new URL('./generation.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}
