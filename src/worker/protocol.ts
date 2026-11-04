import type { PipelineEvent } from '@/planet/pipeline';
import type { PlanetSettings } from '@/planet/settings';

/** What the page asks of the generation worker. */
export interface GenerateRequest {
  settings: PlanetSettings;
  type: 'generate';
}

export interface ErrorResponse {
  message: string;
  type: 'error';
}

/** What the worker reports: the pipeline's events, or the reason it failed. */
export type WorkerResponse = ErrorResponse | PipelineEvent;

/** The buffers of a response's layers, to transfer instead of copy. */
export function transferablesOf(response: WorkerResponse): ArrayBuffer[] {
  if (response.type !== 'snapshot' && response.type !== 'done')
    return [];
  return (Object.values(response.layers) as ArrayBufferView[]).map(layer => layer.buffer as ArrayBuffer);
}
