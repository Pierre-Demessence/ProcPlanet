import type { SeededRng } from '@pierre/ecs/modules/rng';

import { makeSeededRng } from '@pierre/ecs/modules/rng';

/**
 * A 32-bit seed for one stage: the planet seed hashed with the stage name
 * (FNV-1a), so tuning one stage never reshuffles another.
 */
export function stageSeed(seed: number, stage: string): number {
  let hash = 0x811C9DC5;
  for (let shift = 0; shift < 32; shift += 8)
    hash = Math.imul(hash ^ ((seed >>> shift) & 0xFF), 0x01000193);
  for (let k = 0; k < stage.length; k++)
    hash = Math.imul(hash ^ stage.charCodeAt(k), 0x01000193);
  return hash >>> 0;
}

/** The random stream of one stage. */
export function stageRng(seed: number, stage: string): SeededRng {
  return makeSeededRng(stageSeed(seed, stage));
}
