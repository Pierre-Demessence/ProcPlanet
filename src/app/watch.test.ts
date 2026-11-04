import { describe, expect, it } from 'vitest';

import type { PlanetLayers } from '@/planet/planet-data';

import type { WatchAction, WatchEvent } from './watch';

import { STAGE_MIN_MS, WatchDirector } from './watch';

type Stage = 'a' | 'b' | 'c';

const finalLayers = { elevation: new Float32Array([9]) } as PlanetLayers;

function start(stage: Stage): WatchEvent<Stage> {
  return { stage, type: 'stage-start' };
}

function snap(stage: Stage, value: number): WatchEvent<Stage> {
  return { layers: { elevation: new Float32Array([value]) }, stage, type: 'snapshot' };
}

const done: WatchEvent<Stage> = { lakes: [], layers: finalLayers, type: 'done' };

/** A director that logs its actions as short strings. */
function setup(minMs: number): { director: WatchDirector<Stage>; log: string[] } {
  const log: string[] = [];
  const director = new WatchDirector<Stage>(minMs, (action: WatchAction<Stage>) => {
    if (action.type === 'show-stage')
      log.push(`show ${action.stage}`);
    else if (action.type === 'apply')
      log.push(`apply ${action.layers.elevation![0]}`);
    else
      log.push('finish');
  });
  return { director, log };
}

describe('watchDirector (AC4)', () => {
  it('shows each stage in turn, applies its snapshots and finishes with the result', () => {
    const { director, log } = setup(0);
    for (const event of [start('a'), snap('a', 1), snap('a', 2), start('b'), snap('b', 3), done])
      director.push(event, 0);
    expect(log).toEqual(['show a', 'apply 1', 'apply 2', 'show b', 'apply 3', 'finish']);
  });

  it('holds every stage on screen for at least the minimum, however fast the run was', () => {
    const { director, log } = setup(500);
    // The worker finishes everything within 50 ms.
    director.push(start('a'), 0);
    director.push(snap('a', 1), 10);
    director.push(start('b'), 20);
    director.push(snap('b', 2), 30);
    director.push(start('c'), 40);
    director.push(done, 50);
    expect(log).toEqual(['show a', 'apply 1']);

    director.tick(499);
    expect(log).toEqual(['show a', 'apply 1']);
    director.tick(500);
    expect(log).toEqual(['show a', 'apply 1', 'show b', 'apply 2']);
    director.tick(999);
    expect(log).toHaveLength(4);
    director.tick(1000);
    expect(log.slice(4)).toEqual(['show c']);
    director.tick(1499);
    expect(log.at(-1)).toBe('show c');
    director.tick(1500);
    expect(log.at(-1)).toBe('finish');
    expect(director.pending).toBe(false);
  });

  it('times the hold from when a stage was shown, not when it arrived', () => {
    const { director, log } = setup(500);
    director.push(start('a'), 0);
    director.push(start('b'), 100);
    director.tick(500);
    director.tick(900);
    expect(log).toEqual(['show a', 'show b']);
    director.push(done, 900);
    director.tick(999);
    expect(log).toEqual(['show a', 'show b']);
    director.tick(1000);
    expect(log.at(-1)).toBe('finish');
  });

  it('merges snapshots of a stage that wait, keeping the newest', () => {
    const { director, log } = setup(500);
    director.push(start('a'), 0);
    director.push(start('b'), 10);
    for (let value = 1; value <= 5; value++)
      director.push(snap('b', value), 20);
    director.tick(500);
    expect(log).toEqual(['show a', 'show b', 'apply 5']);
  });

  it('plays nothing more after it is cancelled', () => {
    const { director, log } = setup(500);
    director.push(start('a'), 0);
    director.push(start('b'), 10);
    director.cancel();
    director.tick(5000);
    expect(log).toEqual(['show a']);
    director.push(start('c'), 6000);
    expect(log).toEqual(['show a', 'show c']);
  });

  it('defaults to half a second per stage', () => {
    expect(STAGE_MIN_MS).toBe(500);
  });
});
