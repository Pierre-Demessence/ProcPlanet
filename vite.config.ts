import { playwright } from '@vitest/browser-playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const brand = JSON.parse(readFileSync(resolve(import.meta.dirname, 'brand.json'), 'utf8')) as { name: string };

// The new headless mode runs the real Chromium, which can use the GPU; the old
// headless shell has no WebGPU. The flag lets headless Chromium expose WebGPU.
const provider = playwright({
  launchOptions: {
    args: ['--enable-unsafe-webgpu'],
    channel: 'chromium',
  },
});

// One browser project per rendering backend; tests read theirs with `inject('backend')`.
function browserProject(backend: 'webgl2' | 'webgpu') {
  return {
    extends: true as const,
    test: {
      name: `browser-${backend}`,
      include: ['src/**/*.browser.test.ts'],
      provide: { backend },
      // CI renders in software, beside the generator tests: its heaviest browser tests take 12 to 15 s
      // there (3 to 5 s on a 4-core machine), at the 15 s default.
      testTimeout: 30_000,
      browser: {
        enabled: true,
        headless: true,
        instances: [{ browser: 'chromium' as const }],
        provider,
        // Kept out of git (see .gitignore); read after a failure instead of driving the app by hand.
        screenshotDirectory: 'test-failures',
      },
    },
  };
}

export default defineConfig({
  plugins: [
    {
      name: 'inject-brand',
      transformIndexHtml: (html: string) => html.replaceAll('%APP_NAME%', () => brand.name),
    },
  ],
  resolve: {
    // Resolves the `@/*` alias from tsconfig.json `paths`, the single source of truth.
    tsconfigPaths: true,
  },
  // Listed so the browser tests never find them mid-run and reload.
  optimizeDeps: {
    include: ['lil-gui', 'three/tsl', 'three/webgpu'],
  },
  server: {
    // ProcUniverse uses 5180.
    port: 5181,
    strictPort: true,
  },
  test: {
    passWithNoTests: true,
    projects: [
      {
        // The generator and the worker handlers are pure TypeScript over typed arrays: no DOM.
        extends: true,
        test: {
          name: 'planet',
          environment: 'node',
          include: ['src/planet/**/*.test.ts', 'src/worker/**/*.test.ts'],
          // Whole-pipeline tests take several seconds when coverage instruments the code.
          testTimeout: 20_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.browser.test.ts', 'src/planet/**', 'src/worker/**'],
        },
      },
      browserProject('webgpu'),
      browserProject('webgl2'),
    ],
    coverage: {
      // Only the generator is held to a coverage bar; the renderer is covered by browser tests.
      exclude: ['src/**/*.test.ts'],
      include: ['src/planet/**/*.ts'],
      provider: 'v8',
      thresholds: { lines: 90 },
    },
  },
});
