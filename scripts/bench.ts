// Times the generation pipeline at each grid resolution and logs the results.
// Never asserted: timings depend on the machine. Run with `npm run bench`.
import { generatePlanet } from '../src/planet/pipeline';

const RESOLUTIONS = [256, 512];

for (const resolution of RESOLUTIONS) {
  const start = performance.now();
  generatePlanet({ resolution, seed: 1 });
  console.log(`N=${resolution}: ${((performance.now() - start) / 1000).toFixed(2)} s`);
}
