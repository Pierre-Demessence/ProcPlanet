import type { PipelineEvent } from '@/planet/pipeline';
import type { PlanetSettings } from '@/planet/settings';

import type { GenerateRequest, WorkerResponse } from './protocol';

/** The part of a Web Worker the client uses, so tests can stand in a fake. */
export interface WorkerLike {
  onerror: ((event: { message?: string }) => void) | null;
  onmessage: ((event: { data: WorkerResponse }) => void) | null;
  postMessage: (message: GenerateRequest) => void;
  terminate: () => void;
}

export type WorkerFactory = () => WorkerLike;

export interface GenerationHandlers {
  onError: (message: string) => void;
  onEvent: (event: PipelineEvent) => void;
}

/**
 * Runs generations in a dedicated worker, one at a time. Starting a new one
 * terminates the running one, which is how a settings change cancels it.
 */
export class GenerationClient {
  private readonly createWorker: WorkerFactory;
  private worker: WorkerLike | null = null;

  constructor(createWorker: WorkerFactory) {
    this.createWorker = createWorker;
  }

  get running(): boolean {
    return this.worker !== null;
  }

  cancel(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  start(settings: PlanetSettings, handlers: GenerationHandlers): void {
    this.cancel();
    const worker = this.createWorker();
    this.worker = worker;
    const finish = (): void => {
      if (this.worker === worker)
        this.worker = null;
      worker.terminate();
    };
    worker.onmessage = (event) => {
      if (this.worker !== worker)
        return;
      const response = event.data;
      if (response.type === 'error') {
        finish();
        handlers.onError(response.message);
        return;
      }
      if (response.type === 'done')
        finish();
      handlers.onEvent(response);
    };
    worker.onerror = (event) => {
      if (this.worker !== worker)
        return;
      finish();
      handlers.onError(event.message === undefined || event.message === '' ? 'The generation worker stopped unexpectedly.' : event.message);
    };
    worker.postMessage({ settings, type: 'generate' });
  }
}
