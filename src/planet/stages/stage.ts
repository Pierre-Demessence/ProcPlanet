import type { SeededRng } from '@pierre/ecs/modules/rng';

import type { LayerName, PlanetData } from '../planet-data';
import type { PlanetSettings } from '../settings';

/** The stages in the order they run. Later items add to this list. */
export type StageName = 'biomes' | 'climate' | 'erosion' | 'plates' | 'relief' | 'water';

export interface StageContext {
  /** This stage's own random stream, seeded by hashing the planet seed with the stage name. */
  readonly rng: SeededRng;
  readonly settings: PlanetSettings;
  /** Reports how far the stage is, 0 to 1. */
  readonly progress: (fraction: number) => void;
  /** Emits copies of the named layers as they are now, for watching the stage work. */
  readonly snapshot: (layers: readonly LayerName[]) => void;
}

export interface Stage {
  readonly name: StageName;
  readonly label: string;
  /** Reads and writes the planet data in place. */
  readonly run: (data: PlanetData, context: StageContext) => void;
}
