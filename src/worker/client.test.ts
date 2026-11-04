import { describe, expect, it } from 'vitest';

import type { PipelineEvent } from '@/planet/pipeline';
import type { PlanetLayers } from '@/planet/planet-data';

import { DEFAULT_SETTINGS } from '@/planet/settings';
import { FakeWorker } from '@/test/fake-worker';

import { GenerationClient } from './client';

function setup(): { client: GenerationClient; errors: string[]; events: PipelineEvent[]; workers: FakeWorker[]; start: (seed?: number) => void } {
  const workers: FakeWorker[] = [];
  const client = new GenerationClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const events: PipelineEvent[] = [];
  const errors: string[] = [];
  return {
    client,
    errors,
    events,
    start: (seed = 1) => client.start({ ...DEFAULT_SETTINGS, seed }, { onError: message => errors.push(message), onEvent: event => events.push(event) }),
    workers,
  };
}

const progress: PipelineEvent = { fraction: 0.5, stage: 'relief', type: 'progress' };
const done: PipelineEvent = { lakes: [], layers: { elevation: new Float32Array(1) } as PlanetLayers, type: 'done' };

describe('generationClient', () => {
  it('sends the settings to a new worker and forwards its events', () => {
    const { client, events, start, workers } = setup();
    start(5);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests).toEqual([{ settings: { ...DEFAULT_SETTINGS, seed: 5 }, type: 'generate' }]);
    expect(client.running).toBe(true);
    workers[0]!.reply(progress);
    expect(events).toEqual([progress]);
  });

  it('ends the worker when the planet is done', () => {
    const { client, events, start, workers } = setup();
    start();
    workers[0]!.reply(done);
    expect(events).toEqual([done]);
    expect(workers[0]!.terminated).toBe(true);
    expect(client.running).toBe(false);
  });

  it('cancels the running generation when a new one starts, ignoring what the old worker still says (AC5)', () => {
    const { events, start, workers } = setup();
    start(1);
    start(2);
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    workers[0]!.reply(done);
    expect(events).toEqual([]);
    workers[1]!.reply(done);
    expect(events).toEqual([done]);
  });

  it('reports a worker error message and ends the worker (AC14)', () => {
    const { client, errors, events, start, workers } = setup();
    start();
    workers[0]!.reply({ message: 'boom', type: 'error' });
    expect(errors).toEqual(['boom']);
    expect(events).toEqual([]);
    expect(workers[0]!.terminated).toBe(true);
    expect(client.running).toBe(false);
  });

  it('reports a crashed worker with or without a message', () => {
    const { errors, start, workers } = setup();
    start();
    workers[0]!.crash('Script error');
    start();
    workers[1]!.crash('');
    expect(errors[0]).toBe('Script error');
    expect(errors[1]).toMatch(/stopped unexpectedly/);
  });

  it('cancel stops the worker and silences it', () => {
    const { client, events, start, workers } = setup();
    start();
    client.cancel();
    workers[0]!.reply(progress);
    expect(workers[0]!.terminated).toBe(true);
    expect(events).toEqual([]);
    expect(client.running).toBe(false);
  });
});
