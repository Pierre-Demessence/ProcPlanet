import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from '@/planet/pipeline';

import { LAYER_NAMES } from '@/planet/planet-data';
import { DEFAULT_SETTINGS } from '@/planet/settings';

import type { WorkerHost } from './handler';
import type { WorkerResponse } from './protocol';

import { handleRequest, PROGRESS_INTERVAL_MS, SNAPSHOT_INTERVAL_MS } from './handler';

interface Posted {
  response: WorkerResponse;
  transfer: Transferable[];
}

/** A host with a clock the test moves and a list of what was posted. */
function fakeHost(): { host: WorkerHost; posted: Posted[]; setNow: (ms: number) => void } {
  let now = 0;
  const posted: Posted[] = [];
  return {
    host: { now: () => now, post: (response, transfer) => posted.push({ response, transfer }) },
    posted,
    setNow: (ms) => {
      now = ms;
    },
  };
}

const request = { settings: { ...DEFAULT_SETTINGS, resolution: 16 }, type: 'generate' } as const;

function snapshot(value: number): PipelineEvent {
  return { layers: { elevation: new Float32Array([value]) }, stage: 'relief', type: 'snapshot' };
}

describe('handleRequest', () => {
  it('runs the real pipeline and ends with the finished layers, transferred', () => {
    const { host, posted } = fakeHost();
    handleRequest(request, host);
    const last = posted.at(-1)!;
    expect(last.response.type).toBe('done');
    expect(last.transfer).toHaveLength(LAYER_NAMES.length);
    expect(posted[0]!.response.type).toBe('stage-start');
  });

  it('posts snapshots at most ten a second and holds the newest back until the next stage starts', () => {
    const { host, posted, setNow } = fakeHost();
    handleRequest(request, host, (_settings, emit) => {
      emit({ count: 2, index: 0, label: 'A', stage: 'relief', type: 'stage-start' });
      emit(snapshot(1));
      setNow(SNAPSHOT_INTERVAL_MS - 1);
      emit(snapshot(2));
      setNow(SNAPSHOT_INTERVAL_MS);
      emit(snapshot(3));
      setNow(SNAPSHOT_INTERVAL_MS + 1);
      emit(snapshot(4));
      emit({ count: 2, index: 1, label: 'B', stage: 'relief', type: 'stage-start' });
      emit(snapshot(5));
    });
    const values = posted.flatMap(({ response }) => response.type === 'snapshot' ? [response.layers.elevation![0]] : []);
    expect(values).toEqual([1, 3, 4]);
    // The held snapshot comes before the next stage-start.
    const kinds = posted.map(({ response }) => response.type);
    expect(kinds).toEqual(['stage-start', 'snapshot', 'snapshot', 'snapshot', 'stage-start']);
  });

  it('thins progress reports', () => {
    const { host, posted, setNow } = fakeHost();
    handleRequest(request, host, (_settings, emit) => {
      for (let step = 0; step <= 10; step++) {
        setNow(step * (PROGRESS_INTERVAL_MS / 2));
        emit({ fraction: step / 10, stage: 'relief', type: 'progress' });
      }
    });
    expect(posted).toHaveLength(6);
  });

  it('posts the error when the pipeline throws (AC14)', () => {
    const { host, posted } = fakeHost();
    handleRequest(request, host, () => {
      throw new Error('boom');
    });
    expect(posted.map(({ response }) => response)).toEqual([{ message: 'boom', type: 'error' }]);
  });

  it('posts an error for a message it does not understand', () => {
    const { host, posted } = fakeHost();
    handleRequest({ type: 'nonsense' }, host);
    handleRequest(null, host);
    expect(posted.map(({ response }) => response.type)).toEqual(['error', 'error']);
  });
});
