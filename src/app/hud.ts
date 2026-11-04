// The overlay on top of the globe: hover readout, frame stats, the progress
// bar, toasts and notices. Plain DOM text on the theme tokens of style.css.

export const READOUT_HINT = 'Hover the planet to read a point.';

/** How long a toast stays; one that reports a failure stays longer. */
const TOAST_MS = 4000;
const TOAST_ALERT_MS = 9000;

export interface Hud {
  readout: HTMLElement;
  root: HTMLElement;
  stats: HTMLElement;
  /** Hides the progress bar. */
  hideProgress: () => void;
  /** Shows a message in place of the globe. */
  notice: (message: string) => void;
  /** Shows the progress bar: what is being generated and how far it is, 0 to 1. */
  showProgress: (label: string, fraction: number) => void;
  /** Shows a short message that leaves on its own. */
  toast: (message: string, options?: { alert?: boolean }) => void;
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

  const progress = document.createElement('div');
  progress.className = 'hud-progress';
  progress.dataset.testid = 'progress';
  progress.hidden = true;
  const progressLabel = document.createElement('span');
  const progressBar = document.createElement('progress');
  progressBar.max = 1;
  progress.append(progressLabel, progressBar);

  const toasts = document.createElement('div');
  toasts.className = 'hud-toasts';

  root.append(stats, readout, progress, toasts);
  container.append(root);

  return {
    hideProgress() {
      progress.hidden = true;
    },
    notice(message) {
      const notice = document.createElement('div');
      notice.className = 'hud-notice';
      notice.setAttribute('role', 'alert');
      notice.textContent = message;
      root.append(notice);
    },
    readout,
    root,
    showProgress(label, fraction) {
      progress.hidden = false;
      progressLabel.textContent = `${label} ${Math.round(fraction * 100)}%`;
      progressBar.value = fraction;
    },
    stats,
    toast(message, options = {}) {
      const toast = document.createElement('div');
      toast.className = 'hud-toast';
      toast.setAttribute('role', options.alert ? 'alert' : 'status');
      toast.textContent = message;
      toasts.append(toast);
      setTimeout(() => toast.remove(), options.alert ? TOAST_ALERT_MS : TOAST_MS);
    },
  };
}
