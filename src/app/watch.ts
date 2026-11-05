import type { Lake, PlanetLayers } from '@/planet/planet-data';
import type { StageName } from '@/planet/stages/stage';
import type { MapMode } from '@/render/globe';

/** The map mode that shows each stage's work. */
export const STAGE_MAP_MODES: Readonly<Record<StageName, MapMode>> = {
  biomes: 'biomes',
  climate: 'precipitation',
  erosion: 'elevation',
  plates: 'plates',
  relief: 'elevation',
  water: 'elevation',
};

/** How long each stage stays on screen while watching, so a fast stage can still be seen. */
export const STAGE_MIN_MS = 500;

/** The events watching plays back: the pipeline's, as the page receives them. */
export type WatchEvent<Stage extends string = StageName>
  = | { type: 'done'; lakes: Lake[]; layers: PlanetLayers }
    | { type: 'snapshot'; stage: Stage; layers: Partial<PlanetLayers> }
    | { type: 'stage-start'; stage: Stage };

/** What to do on screen, in order. */
export type WatchAction<Stage extends string = StageName>
  = | { type: 'apply'; layers: Partial<PlanetLayers> }
    | { type: 'finish'; lakes: Lake[]; layers: PlanetLayers }
    | { type: 'show-stage'; stage: Stage };

/**
 * Plays a run's events at a watchable pace: a stage appears when it starts
 * and the next one waits until it has been shown for `minStageMs`, so the
 * run is replayed on screen even when the worker finished it long before.
 * Snapshots of a stage that wait are merged, since only the latest matters.
 */
export class WatchDirector<Stage extends string = StageName> {
  private readonly minStageMs: number;
  private readonly perform: (action: WatchAction<Stage>) => void;
  private queue: WatchEvent<Stage>[] = [];
  private shownSince: number | null = null;

  constructor(minStageMs: number, perform: (action: WatchAction<Stage>) => void) {
    this.minStageMs = minStageMs;
    this.perform = perform;
  }

  /** Whether events are still waiting to be shown. */
  get pending(): boolean {
    return this.queue.length > 0;
  }

  /** Drops what is waiting, for a cancelled run. */
  cancel(): void {
    this.queue = [];
    this.shownSince = null;
  }

  push(event: WatchEvent<Stage>, now: number): void {
    const last = this.queue.at(-1);
    if (event.type === 'snapshot' && last?.type === 'snapshot' && last.stage === event.stage)
      this.queue[this.queue.length - 1] = { ...event, layers: { ...last.layers, ...event.layers } };
    else
      this.queue.push(event);
    this.tick(now);
  }

  /** Plays whatever is due; call it every frame while events wait. */
  tick(now: number): void {
    while (this.queue.length > 0) {
      const event = this.queue[0]!;
      if (event.type !== 'snapshot') {
        if (this.shownSince !== null && now - this.shownSince < this.minStageMs)
          return;
        this.shownSince = event.type === 'done' ? null : now;
      }
      this.queue.shift();
      if (event.type === 'snapshot')
        this.perform({ layers: event.layers, type: 'apply' });
      else if (event.type === 'stage-start')
        this.perform({ stage: event.stage, type: 'show-stage' });
      else
        this.perform({ lakes: event.lakes, layers: event.layers, type: 'finish' });
    }
  }
}
