import type { WorkerLike } from '@/worker/client';
import type { GenerateRequest, WorkerResponse } from '@/worker/protocol';

/** A stand-in for the generation worker that records what it is sent and lets a test play its replies. */
export class FakeWorker implements WorkerLike {
  onerror: WorkerLike['onerror'] = null;
  onmessage: WorkerLike['onmessage'] = null;
  requests: GenerateRequest[] = [];
  terminated = false;

  /** Delivers a reply from the worker. */
  reply(response: WorkerResponse): void {
    this.onmessage?.({ data: response });
  }

  /** Delivers an uncaught error from the worker. */
  crash(message: string): void {
    this.onerror?.({ message });
  }

  postMessage(message: GenerateRequest): void {
    this.requests.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }
}
