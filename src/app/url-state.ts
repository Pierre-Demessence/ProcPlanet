import type { PlanetSettings } from '@/planet/settings';

import { settingsToSearch } from '@/planet/settings';

/** Where the planet's seed and settings live between visits: the address bar, or a stand-in in tests. */
export interface UrlStore {
  replace: (search: string) => void;
  search: () => string;
}

/** The page's own address; writing replaces the history entry so each change does not add a back step. */
export const windowUrl: UrlStore = {
  replace: (search) => {
    window.history.replaceState(null, '', `${window.location.pathname}${search}${window.location.hash}`);
  },
  search: () => window.location.search,
};

/** A store that only remembers, for tests. */
export function memoryUrl(search = ''): UrlStore {
  let current = search;
  return {
    replace: (next) => {
      current = next;
    },
    search: () => current,
  };
}

/** Writes the planet's seed and changed settings, leaving other parameters alone. */
export function writeSettings(store: UrlStore, settings: PlanetSettings): void {
  store.replace(settingsToSearch(settings, store.search()));
}
