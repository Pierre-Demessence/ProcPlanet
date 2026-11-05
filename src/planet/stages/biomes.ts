import type { Stage } from './stage';

import {
  BIOME_ICE,
  BIOME_LAKE,
  BIOME_MANGROVE,
  BIOME_MARSH,
  BIOME_OCEAN,
  BIOME_SALT_FLAT,
  BIOME_SEA_ICE,
  classifyLand,
  TROPICAL_MIN_MEAN_C,
} from '../biomes';
import { FACE_COUNT } from '../grid';
import { SURFACE_GLACIER, SURFACE_ICE_SHEET, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, SURFACE_WETLAND } from '../planet-data';

// Biomes: the last stage. It reads the final climate, the eroded ground and the
// special cover the water stage left, and writes one biome per cell. It changes
// no other layer.

/** A wetland within this many cell steps of the sea, in a tropical climate, is a mangrove swamp. */
const MANGROVE_COAST_STEPS = 1;

export const biomesStage: Stage = {
  label: 'Biomes',
  name: 'biomes',
  run(data, context) {
    const { grid, layers } = data;
    const neighbors = grid.neighborTable();
    const { biome, elevation, lake, surface } = layers;
    biome.fill(0);

    const nearSea = (cell: number, steps: number): boolean => {
      if (elevation[cell]! < 0)
        return true;
      if (steps === 0)
        return false;
      for (let k = 0; k < 4; k++) {
        if (nearSea(neighbors[cell * 4 + k]!, steps - 1))
          return true;
      }
      return false;
    };

    // Face by face, so a watched run sees the biomes fill the planet in.
    const perFace = grid.cellsPerFace;
    for (let face = 0; face < FACE_COUNT; face++) {
      for (let cell = face * perFace; cell < (face + 1) * perFace; cell++) {
        const june = layers.temperatureJune[cell]!;
        const december = layers.temperatureDecember[cell]!;
        if (elevation[cell]! < 0) {
          biome[cell] = surface[cell] === SURFACE_SEA_ICE ? BIOME_SEA_ICE : BIOME_OCEAN;
        }
        else if (lake[cell] !== 0) {
          biome[cell] = surface[cell] === SURFACE_SALT_FLAT ? BIOME_SALT_FLAT : BIOME_LAKE;
        }
        else if (surface[cell] === SURFACE_ICE_SHEET || surface[cell] === SURFACE_GLACIER) {
          biome[cell] = BIOME_ICE;
        }
        else if (surface[cell] === SURFACE_WETLAND) {
          const tropical = (june + december) / 2 >= TROPICAL_MIN_MEAN_C;
          biome[cell] = tropical && nearSea(cell, MANGROVE_COAST_STEPS) ? BIOME_MANGROVE : BIOME_MARSH;
        }
        else {
          biome[cell] = classifyLand({
            elevation: elevation[cell]!,
            rainDecember: layers.precipitationDecember[cell]!,
            rainJune: layers.precipitationJune[cell]!,
            temperatureDecember: december,
            temperatureJune: june,
          });
        }
      }
      context.progress((face + 1) / FACE_COUNT);
      context.snapshot(['biome']);
    }
  },
};
