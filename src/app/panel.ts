import GUI from 'lil-gui';

import type { PlanetSettings } from '@/planet/settings';
import type { Lighting, MapMode, Season } from '@/render/globe';

import { SETTING_RANGES } from '@/planet/settings';
import { LIGHTINGS, MAP_MODES, SEASONS } from '@/render/globe';

export interface PanelState extends Pick<PlanetSettings, 'axialTilt' | 'continentFragmentation' | 'mountainHeight' | 'oceanCoverage' | 'plateCount' | 'rainfallFactor' | 'resolution' | 'seed' | 'temperatureOffset'> {
  lighting: Lighting;
  mapMode: MapMode;
  /** How many times the land's real height it is drawn with (0 draws a plain sphere). */
  reliefExaggeration: number;
  /** The season the temperature, precipitation and wind modes show. */
  season: Season;
  showStats: boolean;
  /** Whether each generation stage is shown as it runs. */
  watching: boolean;
}

export interface PanelHandlers {
  onCopy: () => void;
  onLighting: (lighting: Lighting) => void;
  onMapMode: (mode: MapMode) => void;
  onPaste: () => void;
  onRandomize: () => void;
  onReliefExaggeration: (factor: number) => void;
  onSeason: (season: Season) => void;
  /** A planet setting was edited: regenerate with it. */
  onSetting: (change: Partial<PlanetSettings>) => void;
  onShowStats: (show: boolean) => void;
  onWatching: (watching: boolean) => void;
}

export interface Panel {
  destroy: () => void;
  /** Shows the state's current values, after the app changed them. */
  refresh: () => void;
}

const RESOLUTIONS = [64, 128, 256, 512];

/** The control panel: how the planet looks, and the generator's seed and settings. */
export function createPanel(state: PanelState, handlers: PanelHandlers): Panel {
  const gui = new GUI({ title: 'Planet' });
  gui.add(state, 'mapMode', Object.fromEntries(MAP_MODES.map(mode => [mode.label, mode.id]))).name('Map mode').onChange(handlers.onMapMode);
  gui.add(state, 'season', Object.fromEntries(SEASONS.map(season => [season.label, season.id]))).name('Season (climate modes)').onChange(handlers.onSeason);
  gui.add(state, 'lighting', Object.fromEntries(LIGHTINGS.map(lighting => [lighting.label, lighting.id]))).name('Lighting').onChange(handlers.onLighting);
  gui.add(state, 'reliefExaggeration', 0, 50, 1).name('Relief exaggeration').onChange(handlers.onReliefExaggeration);
  gui.add(state, 'showStats').name('Stats').onChange(handlers.onShowStats);

  const generation = gui.addFolder('Generation');
  const seedRange = SETTING_RANGES.seed;
  const plateRange = SETTING_RANGES.plateCount;
  const fragmentationRange = SETTING_RANGES.continentFragmentation;
  const mountainRange = SETTING_RANGES.mountainHeight;
  const temperatureRange = SETTING_RANGES.temperatureOffset;
  const rainfallRange = SETTING_RANGES.rainfallFactor;
  const tiltRange = SETTING_RANGES.axialTilt;
  generation.add(state, 'seed').name('Seed').min(seedRange.min).max(seedRange.max).step(1).onFinishChange((seed: number) => handlers.onSetting({ seed }));
  generation.add({ randomize: handlers.onRandomize }, 'randomize').name('Randomize seed');
  generation.add(state, 'oceanCoverage', 0, 100, 1).name('Ocean coverage (%)').onFinishChange((oceanCoverage: number) => handlers.onSetting({ oceanCoverage }));
  generation.add(state, 'plateCount', plateRange.min, plateRange.max, 1).name('Plates').onFinishChange((plateCount: number) => handlers.onSetting({ plateCount }));
  generation.add(state, 'continentFragmentation', fragmentationRange.min, fragmentationRange.max, 0.05).name('Continent fragmentation').onFinishChange((continentFragmentation: number) => handlers.onSetting({ continentFragmentation }));
  generation.add(state, 'mountainHeight', mountainRange.min, mountainRange.max, 0.05).name('Mountain height (x)').onFinishChange((mountainHeight: number) => handlers.onSetting({ mountainHeight }));
  generation.add(state, 'temperatureOffset', temperatureRange.min, temperatureRange.max, 0.5).name('Temperature offset (°C)').onFinishChange((temperatureOffset: number) => handlers.onSetting({ temperatureOffset }));
  generation.add(state, 'rainfallFactor', rainfallRange.min, rainfallRange.max, 0.05).name('Rainfall (x)').onFinishChange((rainfallFactor: number) => handlers.onSetting({ rainfallFactor }));
  generation.add(state, 'axialTilt', tiltRange.min, tiltRange.max, 0.5).name('Axial tilt (°)').onFinishChange((axialTilt: number) => handlers.onSetting({ axialTilt }));
  // The current resolution is always listed, so a value from the URL (or a test) shows up as it is.
  const resolutions = [...new Set([...RESOLUTIONS, state.resolution])].sort((a, b) => a - b);
  generation.add(state, 'resolution', resolutions).name('Resolution (cells per face edge)').onChange((resolution: number) => handlers.onSetting({ resolution: Number(resolution) }));
  generation.add(state, 'watching').name('Watch generation').onChange(handlers.onWatching);
  generation.add({ copy: handlers.onCopy }, 'copy').name('Copy settings');
  generation.add({ paste: handlers.onPaste }, 'paste').name('Paste settings');

  return {
    destroy: () => gui.destroy(),
    refresh: () => {
      for (const controller of gui.controllersRecursive())
        controller.updateDisplay();
    },
  };
}
