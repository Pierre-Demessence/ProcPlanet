// The overlay on top of the globe: hover readout, frame stats, the progress
// bar, legend, toasts and notices. Plain DOM text on the theme tokens of style.css.

import type { Legend, LegendEntry } from '@/render/palettes';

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
  /** Shows the legend of the map mode on screen: what every colour and line style means. */
  setLegend: (legend: Legend) => void;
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

  const legend = document.createElement('div');
  legend.className = 'hud-legend';
  legend.dataset.testid = 'legend';

  const toasts = document.createElement('div');
  toasts.className = 'hud-toasts';

  root.append(stats, readout, progress, legend, toasts);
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
    setLegend(next) {
      const title = document.createElement('div');
      title.className = 'hud-legend-title';
      title.textContent = next.title;
      legend.replaceChildren(title, ...next.entries.map(legendRow));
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

/** Pixels of a legend line sample per degree of its pattern. */
const DASH_PX_PER_DEGREE = 10;
const SVG = 'http://www.w3.org/2000/svg';

function legendRow(entry: LegendEntry): HTMLElement {
  const row = document.createElement('div');
  row.className = 'hud-legend-row';
  if (entry.dash) {
    // A sample of the line, drawn with the same pattern as on the globe.
    const sample = document.createElementNS(SVG, 'svg');
    sample.setAttribute('width', '36');
    sample.setAttribute('height', '8');
    sample.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(SVG, 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('x2', '36');
    line.setAttribute('y1', '4');
    line.setAttribute('y2', '4');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '3');
    if (entry.dash.length > 1)
      line.setAttribute('stroke-dasharray', entry.dash.map(length => length * DASH_PX_PER_DEGREE).join(' '));
    sample.append(line);
    row.append(sample);
  }
  else {
    const swatch = document.createElement('span');
    swatch.className = 'hud-legend-swatch';
    swatch.style.background = entry.swatch ?? 'transparent';
    row.append(swatch);
  }
  const label = document.createElement('span');
  label.textContent = entry.label;
  row.append(label);
  return row;
}
