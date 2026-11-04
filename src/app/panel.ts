import GUI from 'lil-gui';

import type { Lighting, MapMode } from '@/render/globe';

import { LIGHTINGS, MAP_MODES } from '@/render/globe';

export interface PanelState {
  lighting: Lighting;
  mapMode: MapMode;
  showStats: boolean;
}

export interface PanelHandlers {
  onLighting: (lighting: Lighting) => void;
  onMapMode: (mode: MapMode) => void;
  onShowStats: (show: boolean) => void;
}

/** The control panel: map mode and lighting for now; the generator's settings join it later. */
export function createPanel(state: PanelState, handlers: PanelHandlers): GUI {
  const gui = new GUI({ title: 'Planet' });
  gui.add(state, 'mapMode', Object.fromEntries(MAP_MODES.map(mode => [mode.label, mode.id]))).name('Map mode').onChange(handlers.onMapMode);
  gui.add(state, 'lighting', Object.fromEntries(LIGHTINGS.map(lighting => [lighting.label, lighting.id]))).name('Lighting').onChange(handlers.onLighting);
  gui.add(state, 'showStats').name('Stats').onChange(handlers.onShowStats);
  return gui;
}
