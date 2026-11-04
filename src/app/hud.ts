// The overlay on top of the globe: hover readout, frame stats and notices.
// Plain DOM text on the theme tokens of style.css.

export const READOUT_HINT = 'Hover the planet to read a point.';

export interface Hud {
  readout: HTMLElement;
  root: HTMLElement;
  stats: HTMLElement;
  /** Shows a message in place of the globe. */
  notice: (message: string) => void;
}

export function createHud(container: HTMLElement): Hud {
  const root = document.createElement('div');
  root.className = 'hud';

  const stats = document.createElement('div');
  stats.className = 'hud-stats';
  stats.dataset.testid = 'stats';

  const readout = document.createElement('div');
  readout.className = 'hud-readout';
  readout.dataset.testid = 'readout';
  readout.textContent = READOUT_HINT;

  root.append(stats, readout);
  container.append(root);

  return {
    notice(message) {
      const notice = document.createElement('div');
      notice.className = 'hud-notice';
      notice.setAttribute('role', 'alert');
      notice.textContent = message;
      root.append(notice);
    },
    readout,
    root,
    stats,
  };
}
