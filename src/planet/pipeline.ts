import type { Lake, LayerName, PlanetData, PlanetLayers } from './planet-data';
import type { SettingName } from './settings';
import type { Stage, StageName } from './stages/stage';

import { CubeSphereGrid } from './grid';
import { copyLayers, createPlanetData } from './planet-data';
import { stageRng } from './rng';
import { normalizeSettings } from './settings';
import { biomesStage } from './stages/biomes';
import { climateStage } from './stages/climate';
import { erosionStage } from './stages/erosion';
import { platesStage } from './stages/plates';
import { reliefStage } from './stages/relief';
import { waterStage } from './stages/water';

/** What a run reports while it works. */
export type PipelineEvent
  = | { type: 'stage-start'; stage: StageName; label: string; index: number; count: number }
  /** `fraction` is the progress of the whole run, 0 to 1. */
    | { type: 'progress'; stage: StageName; fraction: number }
    | { type: 'snapshot'; stage: StageName; layers: Partial<PlanetLayers> }
    | { type: 'done'; layers: PlanetLayers; lakes: Lake[] };

/**
 * The climate runs twice: a first pass on the uplifted relief weights the erosion, and a final one
 * on the eroded relief gives the climate the planet keeps. Both draw from the same random stream
 * (the stage name), so the final pass only differs where erosion changed the ground.
 */
const finalClimateStage: Stage = { ...climateStage, label: 'Final climate' };

/** The stages in order. */
export const STAGES: readonly Stage[] = [platesStage, reliefStage, climateStage, erosionStage, finalClimateStage, waterStage, biomesStage];

/**
 * Runs every stage on a new planet and reports events as it goes. Synchronous:
 * it runs in the generation worker, which is terminated to cancel it.
 */
export function runPipeline(input: Partial<Record<SettingName, unknown>>, emit: (event: PipelineEvent) => void = () => {}): PlanetData {
  const settings = normalizeSettings(input);
  const data = createPlanetData(new CubeSphereGrid(settings.resolution));
  STAGES.forEach((stage, index) => {
    emit({ count: STAGES.length, index, label: stage.label, stage: stage.name, type: 'stage-start' });
    stage.run(data, {
      progress: (fraction) => {
        emit({ fraction: (index + Math.min(1, Math.max(0, fraction))) / STAGES.length, stage: stage.name, type: 'progress' });
      },
      rng: stageRng(settings.seed, stage.name),
      settings,
      snapshot: (names: readonly LayerName[]) => {
        emit({ layers: copyLayers(data, names), stage: stage.name, type: 'snapshot' });
      },
    });
  });
  emit({ lakes: data.lakes, layers: data.layers, type: 'done' });
  return data;
}

/** The finished planet for the given settings, without events. */
export function generatePlanet(settings: Partial<Record<SettingName, unknown>>): PlanetData {
  return runPipeline(settings);
}
