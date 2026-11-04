// Times the generation pipeline at each grid resolution and logs the results.
// Never asserted: timings depend on the machine. Run with `npm run bench`.
import { existsSync } from 'node:fs';
import process from 'node:process';

const RESOLUTIONS = [256, 512];
const pipelineUrl = new URL('../src/planet/pipeline.ts', import.meta.url);

if (!existsSync(pipelineUrl)) {
  console.log('No pipeline to time yet (src/planet/pipeline.ts is missing).');
  process.exit(0);
}

// Loaded by URL so this script type-checks before the pipeline exists.
const pipeline = await import(pipelineUrl.href) as {
  generatePlanet?: (settings: { resolution: number; seed: string }) => unknown;
};

if (!pipeline.generatePlanet) {
  console.log('src/planet/pipeline.ts does not export generatePlanet yet.');
  process.exit(0);
}

for (const resolution of RESOLUTIONS) {
  const start = performance.now();
  pipeline.generatePlanet({ resolution, seed: 'bench' });
  console.log(`N=${resolution}: ${((performance.now() - start) / 1000).toFixed(2)} s`);
}
