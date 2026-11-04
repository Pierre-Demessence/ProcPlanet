import type { PipelineEvent } from '@/planet/pipeline';

import { runPipeline } from '@/planet/pipeline';

import type { GenerateRequest, WorkerResponse } from './protocol';

import { transferablesOf } from './protocol';

/** Snapshots are posted at most this often, about ten a second. */
export const SNAPSHOT_INTERVAL_MS = 100;
/** Progress is posted at most this often. */
export const PROGRESS_INTERVAL_MS = 50;

/** What the handler needs from its surroundings, so it runs against a fake in tests. */
export interface WorkerHost {
  now: () => number;
  post: (response: WorkerResponse, transfer: Transferable[]) => void;
}

type RunPipeline = (settings: GenerateRequest['settings'], emit: (event: PipelineEvent) => void) => unknown;

/**
 * Handles one request: runs the pipeline and posts its events, thinned to the
 * snapshot and progress rates. The newest snapshot held back is posted when the
 * next stage starts, so a stage's last state is not lost. A failure is posted as an error.
 */
export function handleRequest(request: unknown, host: WorkerHost, run: RunPipeline = runPipeline): void {
  if (!isGenerateRequest(request)) {
    host.post({ message: 'The generation worker got a message it does not understand.', type: 'error' }, []);
    return;
  }
  const send = (response: WorkerResponse): void => host.post(response, transferablesOf(response));
  let lastSnapshotAt = Number.NEGATIVE_INFINITY;
  let lastProgressAt = Number.NEGATIVE_INFINITY;
  let held: PipelineEvent | null = null;
  try {
    run(request.settings, (event) => {
      const now = host.now();
      switch (event.type) {
        case 'snapshot':
          if (now - lastSnapshotAt >= SNAPSHOT_INTERVAL_MS) {
            held = null;
            lastSnapshotAt = now;
            send(event);
          }
          else {
            held = event;
          }
          break;
        case 'progress':
          if (now - lastProgressAt >= PROGRESS_INTERVAL_MS) {
            lastProgressAt = now;
            send(event);
          }
          break;
        case 'stage-start':
          if (held) {
            send(held);
            held = null;
            lastSnapshotAt = now;
          }
          send(event);
          break;
        case 'done':
          held = null;
          send(event);
          break;
      }
    });
  }
  catch (error) {
    send({ message: error instanceof Error ? error.message : String(error), type: 'error' });
  }
}

function isGenerateRequest(request: unknown): request is GenerateRequest {
  return typeof request === 'object' && request !== null
    && (request as { type?: unknown }).type === 'generate'
    && typeof (request as { settings?: unknown }).settings === 'object';
}
