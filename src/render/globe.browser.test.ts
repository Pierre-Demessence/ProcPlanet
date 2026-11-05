import { PerspectiveCamera } from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { BIOME_HOT_DESERT, BIOME_NONE, BIOME_OCEAN, BIOME_SAVANNA, BIOME_SEA_ICE, BIOME_TEMPERATE_FOREST, BIOME_TROPICAL_RAINFOREST, BIOME_TUNDRA } from '@/planet/biomes';
import { CubeSphereGrid } from '@/planet/grid';
import { generatePlanet } from '@/planet/pipeline';
import { luminanceSpread, meanLuminance, readFrame } from '@/test/read-back';

import type { RendererHandle } from './renderer';

import { Globe } from './globe';
import { BIOME_COLORS } from './palettes';
import { createRenderer } from './renderer';

// Renderer checks on small synthetic planets, read back through a render target.
// Assertions are tolerant (brightness comparisons), never exact screenshots.

const SIZE = 64;
const grid = new CubeSphereGrid(32);
let handle: RendererHandle;
let canvas: HTMLCanvasElement;
let globe: Globe;

/** A camera looking at the planet's centre from a direction. */
function cameraFrom(x: number, y: number, z: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(40, 1, 0.1, 20);
  camera.position.set(x * 3, y * 3, z * 3);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

async function centreBrightness(from: [number, number, number]): Promise<number> {
  const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(...from), SIZE);
  return meanLuminance(frame, SIZE / 2 - 6, SIZE / 2 - 6, 12, 12);
}

beforeAll(async () => {
  canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  handle = await createRenderer(canvas, inject('backend') === 'webgl2');
  globe = new Globe(grid);
  globe.setBackground('#000000');
  globe.setSunDirection(1, 0, 0);
});

afterAll(() => {
  globe.dispose();
  void handle.renderer.dispose();
});

describe('globe renderer', () => {
  it('runs on the backend the project asks for', () => {
    expect(handle.backend).toBe(inject('backend'));
  });

  it('lights the day side clearly more than the night side, and evenly under even lighting (AC12)', async () => {
    // A uniform ocean world: any brightness difference comes from the lighting alone.
    globe.setElevation(new Float32Array(grid.cellCount).fill(-1000));
    globe.setMapMode('elevation');

    globe.setLighting('sun');
    const day = await centreBrightness([1, 0, 0]);
    const night = await centreBrightness([-1, 0, 0]);
    expect(day).toBeGreaterThan(night * 3);
    expect(day).toBeGreaterThan(40);
    expect(night).toBeGreaterThan(0);

    globe.setLighting('even');
    const evenA = await centreBrightness([1, 0, 0]);
    const evenB = await centreBrightness([-1, 0, 0]);
    expect(evenA).toBeGreaterThan(40);
    expect(Math.abs(evenA - evenB)).toBeLessThan(evenA * 0.05);
  });

  it('keeps relief readable in both lightings', async () => {
    globe.setElevation(generatePlanet({ resolution: 32, seed: 3 }).layers.elevation);
    globe.setMapMode('elevation');
    for (const lighting of ['sun', 'even'] as const) {
      globe.setLighting(lighting);
      const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0.3, 0.5), SIZE);
      expect(luminanceSpread(frame)).toBeGreaterThan(5);
    }
  });

  it('changes colours when the map mode switches', async () => {
    globe.setElevation(generatePlanet({ resolution: 32, seed: 3 }).layers.elevation);
    globe.setLighting('even');
    globe.setMapMode('elevation');
    const elevationFrame = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    globe.setMapMode('grid');
    const gridFrame = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    let differing = 0;
    for (let k = 0; k < elevationFrame.pixels.length; k++) {
      if (Math.abs(elevationFrame.pixels[k]! - gridFrame.pixels[k]!) > 16)
        differing++;
    }
    expect(differing).toBeGreaterThan(SIZE * SIZE / 4);
  });

  it('shows no seam along the face edges of a smooth world (AC13)', async () => {
    // An ocean floor sloping smoothly: ocean colour follows depth, so a seam would show as a line along the cube edges.
    const smooth = new Float32Array(grid.cellCount);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const d = grid.cellDirection(cell);
      smooth[cell] = -3500 + 600 * (d.x + 0.5 * d.y + 0.7 * d.z);
    }
    globe.setElevation(smooth);
    globe.setMapMode('elevation');
    globe.setLighting('even');
    const size = 128;
    // Looking at the +X/+Y/+Z cube corner, where three edges meet; the planet's disc is about 34 px in radius.
    const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 1, 1), size);
    const lum = (col: number, row: number): number => meanLuminance(frame, col, row, 1, 1);
    let worst = 0;
    for (let row = size / 2 - 28; row < size / 2 + 28; row++) {
      for (let col = size / 2 - 28; col < size / 2 + 28; col++) {
        if (Math.hypot(col - size / 2, row - size / 2) > 28)
          continue;
        // A seam is a one-pixel line: a pixel far from the average of its neighbours on both sides.
        const jump = Math.abs(lum(col, row) - (lum(col - 2, row) + lum(col + 2, row)) / 2);
        worst = Math.max(worst, jump);
      }
    }
    expect(worst).toBeLessThan(3);
  });
});

describe('plates mode', () => {
  /** A world split in two plates by the plane x = 0, with the given crust and a boundary line along the split. */
  function splitWorld(options: { boundary: number; crust: number }): void {
    const plate = new Uint8Array(grid.cellCount);
    const crust = new Uint8Array(grid.cellCount).fill(options.crust);
    const boundary = new Uint8Array(grid.cellCount);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      const { x } = grid.cellDirection(cell);
      plate[cell] = x > 0 ? 0 : 1;
      if (Math.abs(x) < 0.04)
        boundary[cell] = options.boundary;
    }
    globe.setLayers({ boundary, crust, elevation: new Float32Array(grid.cellCount).fill(-1000), plate });
    globe.setMapMode('plates');
    globe.setLighting('even');
  }

  const centre = (frame: Awaited<ReturnType<typeof readFrame>>, col: number, row: number): number[] => {
    const at = (row * frame.width + col) * 4;
    return [frame.pixels[at]!, frame.pixels[at + 1]!, frame.pixels[at + 2]!];
  };

  it('gives each plate a tint of its own and shows continental crust brighter than oceanic', async () => {
    splitWorld({ boundary: 0, crust: 1 });
    const east = centre(await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), SIZE), SIZE / 2, SIZE / 2);
    const west = centre(await readFrame(handle.renderer, globe.scene, cameraFrom(-1, 0, 0), SIZE), SIZE / 2, SIZE / 2);
    expect(Math.hypot(...east.map((value, k) => value - west[k]!))).toBeGreaterThan(30);

    splitWorld({ boundary: 0, crust: 0 });
    const oceanic = centre(await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), SIZE), SIZE / 2, SIZE / 2);
    const sum = (rgb: number[]): number => rgb[0]! + rgb[1]! + rgb[2]!;
    expect(sum(east)).toBeGreaterThan(sum(oceanic) * 1.1);
  });

  it('draws boundary lines in a style per type: solid is unbroken, dashes are broken', async () => {
    const size = 256;
    const darkShare = async (type: number): Promise<number> => {
      splitWorld({ boundary: type, crust: 1 });
      // Seen from +Z the split is the vertical line through the middle.
      const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), size);
      let dark = 0;
      let rows = 0;
      for (let row = size / 2 - 50; row < size / 2 + 50; row++) {
        const line = meanLuminance(frame, size / 2, row, 1, 1);
        // The plates on either side have tints of their own; the line is dark against both.
        const beside = Math.min(meanLuminance(frame, size / 2 - 14, row, 1, 1), meanLuminance(frame, size / 2 + 14, row, 1, 1));
        rows++;
        if (line < beside * 0.5)
          dark++;
      }
      return dark / rows;
    };
    const solid = await darkShare(1);
    const dashed = await darkShare(2);
    expect(solid).toBeGreaterThan(0.9);
    expect(dashed).toBeGreaterThan(0.3);
    expect(dashed).toBeLessThan(0.85);
  });

  it('shows motion arrows in plates mode only', async () => {
    const size = 256;
    splitWorld({ boundary: 0, crust: 1 });
    const speed = new Float32Array(grid.cellCount).fill(6);
    globe.setLayers({ velocityEast: speed, velocityNorth: new Float32Array(grid.cellCount) });
    const withArrows = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    globe.setLayers({ velocityEast: new Float32Array(grid.cellCount), velocityNorth: new Float32Array(grid.cellCount) });
    const without = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    let differing = 0;
    for (let k = 0; k < withArrows.pixels.length; k++) {
      if (Math.abs(withArrows.pixels[k]! - without.pixels[k]!) > 30)
        differing++;
    }
    expect(differing).toBeGreaterThan(20);

    globe.setLayers({ velocityEast: speed });
    globe.setMapMode('elevation');
    const elevation = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    globe.setMapMode('plates');
    expect(elevation.pixels).not.toEqual(withArrows.pixels);
  });
});

describe('relief exaggeration', () => {
  it('lifts the land off the sphere, so the outline grows, and not the sea', async () => {
    const size = 128;
    const elevation = new Float32Array(grid.cellCount);
    for (let cell = 0; cell < grid.cellCount; cell++)
      elevation[cell] = grid.cellDirection(cell).x > 0.5 ? 6000 : -2000;
    globe.setLayers({ elevation });
    globe.setMapMode('elevation');
    globe.setLighting('even');
    globe.setReliefExaggeration(0);
    // Seen from +Y the raised cap sits on the right-hand edge of the disc.
    const flat = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 1, 0), size);
    globe.setReliefExaggeration(50);
    const lifted = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 1, 0), size);
    globe.setReliefExaggeration(0);
    const filled = (frame: typeof flat, from: number, to: number): number => {
      let count = 0;
      for (let row = 0; row < size; row++) {
        for (let col = from; col < to; col++) {
          if (meanLuminance(frame, col, row, 1, 1) > 12)
            count++;
        }
      }
      return count;
    };
    // Planet pixels on the cap's side of the picture grow; those on the sea's side do not.
    expect(filled(lifted, size / 2, size)).toBeGreaterThan(filled(flat, size / 2, size));
    expect(filled(lifted, 0, size / 2)).toBe(filled(flat, 0, size / 2));
  });
});

describe('climate modes', () => {
  const fill = (value: (x: number) => number): Float32Array => Float32Array.from({ length: grid.cellCount }, (_, cell) => value(grid.cellDirection(cell).x));

  /** A flat sea world whose eastern hemisphere (x > 0) is hot, wet and windy in June and cold, dry and calm in December, and the western one the reverse. */
  function climateWorld(): void {
    globe.setLayers({
      elevation: new Float32Array(grid.cellCount).fill(-1000),
      precipitationDecember: fill(x => x > 0 ? 0 : 300),
      precipitationJune: fill(x => x > 0 ? 300 : 0),
      temperatureDecember: fill(x => x > 0 ? -30 : 35),
      temperatureJune: fill(x => x > 0 ? 35 : -30),
      windEastDecember: fill(x => x > 0 ? 0 : 8),
      windEastJune: fill(x => x > 0 ? 8 : 0),
      windNorthDecember: new Float32Array(grid.cellCount),
      windNorthJune: new Float32Array(grid.cellCount),
    });
    globe.setLighting('even');
  }

  const centre = async (from: [number, number, number], size = SIZE): Promise<number[]> => {
    const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(...from), size);
    const at = ((size / 2) * frame.width + size / 2) * 4;
    return [frame.pixels[at]!, frame.pixels[at + 1]!, frame.pixels[at + 2]!];
  };
  const distance = (a: number[], b: number[]): number => Math.hypot(...a.map((value, k) => value - b[k]!));

  it('colours the temperature by its ramp and follows the season (AC11)', async () => {
    climateWorld();
    globe.setMapMode('temperature');
    globe.setSeason('june');
    const juneEast = await centre([1, 0, 0]);
    const juneWest = await centre([-1, 0, 0]);
    expect(distance(juneEast, juneWest)).toBeGreaterThan(60);
    // Hot is red, cold is blue.
    expect(juneEast[0]).toBeGreaterThan(juneEast[2]!);
    expect(juneWest[2]).toBeGreaterThan(juneWest[0]!);

    globe.setSeason('december');
    const decemberWest = await centre([-1, 0, 0]);
    expect(distance(decemberWest, juneEast)).toBeLessThan(12);

    // The yearly mean averages the two: east and west look alike.
    globe.setSeason('annual');
    expect(distance(await centre([1, 0, 0]), await centre([-1, 0, 0]))).toBeLessThan(12);
  });

  it('shows wetter ground darker in the precipitation mode', async () => {
    climateWorld();
    globe.setMapMode('precipitation');
    globe.setSeason('june');
    const wet = await centre([1, 0, 0]);
    const dry = await centre([-1, 0, 0]);
    const sum = (rgb: number[]): number => rgb[0]! + rgb[1]! + rgb[2]!;
    expect(sum(wet)).toBeLessThan(sum(dry) * 0.5);
  });

  it('draws wind arrows over the speed colours in wind mode only', async () => {
    const size = 256;
    climateWorld();
    globe.setSeason('june');
    globe.setMapMode('wind');
    const withArrows = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    globe.setLayers({ windEastJune: new Float32Array(grid.cellCount).fill(0.1) });
    const calm = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    const differing = (a: typeof withArrows, b: typeof withArrows): number => a.pixels.reduce((count, value, k) => count + (Math.abs(value - b.pixels[k]!) > 30 ? 1 : 0), 0);
    // The speed colours change as well as the arrows disappear: a lot of pixels differ.
    expect(differing(withArrows, calm)).toBeGreaterThan(200);

    climateWorld();
    globe.setMapMode('temperature');
    const temperature = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    globe.setMapMode('wind');
    const wind = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 0, 0), size);
    expect(differing(temperature, wind)).toBeGreaterThan(200);
  });

  it('shows no seam along the face edges in a smooth temperature field (AC13)', async () => {
    const size = 128;
    globe.setLayers({
      elevation: new Float32Array(grid.cellCount).fill(-1000),
      temperatureDecember: Float32Array.from({ length: grid.cellCount }, (_, cell) => 20 * grid.cellDirection(cell).y),
      temperatureJune: Float32Array.from({ length: grid.cellCount }, (_, cell) => 20 * grid.cellDirection(cell).y),
    });
    globe.setMapMode('temperature');
    globe.setSeason('annual');
    globe.setLighting('even');
    const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(1, 1, 1), size);
    const lum = (col: number, row: number): number => meanLuminance(frame, col, row, 1, 1);
    let worst = 0;
    for (let row = size / 2 - 28; row < size / 2 + 28; row++) {
      for (let col = size / 2 - 28; col < size / 2 + 28; col++) {
        if (Math.hypot(col - size / 2, row - size / 2) > 28)
          continue;
        worst = Math.max(worst, Math.abs(lum(col, row) - (lum(col - 2, row) + lum(col + 2, row)) / 2));
      }
    }
    expect(worst).toBeLessThan(4);
  });
});

describe('drainage mode', () => {
  const centre = async (from: [number, number, number]): Promise<number[]> => {
    const frame = await readFrame(handle.renderer, globe.scene, cameraFrom(...from), SIZE);
    const at = ((SIZE / 2) * frame.width + SIZE / 2) * 4;
    return [frame.pixels[at]!, frame.pixels[at + 1]!, frame.pixels[at + 2]!];
  };
  const brightness = (rgb: number[]): number => rgb[0]! + rgb[1]! + rgb[2]!;

  /** Flat land whose eastern hemisphere drains a continental basin and whose western one a hillside, with sea at the south pole. */
  function drainageWorld(): void {
    const area = Float32Array.from({ length: grid.cellCount }, (_, cell) => grid.cellDirection(cell).x > 0 ? 2e13 : 5e8);
    const elevation = Float32Array.from({ length: grid.cellCount }, (_, cell) => grid.cellDirection(cell).y < -0.9 ? -500 : 100);
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (elevation[cell]! < 0)
        area[cell] = 0;
    }
    globe.setLayers({ drainageArea: area, elevation });
    globe.setLighting('even');
    globe.setMapMode('drainage');
  }

  it('draws a bigger basin darker than a hillside, and the sea in the ocean colours (AC11)', async () => {
    drainageWorld();
    const basin = await centre([1, 0, 0]);
    const hillside = await centre([-1, 0, 0]);
    expect(brightness(basin)).toBeLessThan(brightness(hillside) * 0.5);
    // The sea is blue, not on the land ramp.
    const sea = await centre([0, -1, 0]);
    expect(sea[2]).toBeGreaterThan(sea[0]!);
    expect(sea).not.toEqual(hillside);
  });
});

describe('water and ice in the elevation mode', () => {
  const count = grid.cellCount;
  type Pixels = Awaited<ReturnType<typeof readFrame>>;

  const brightness = async (): Promise<number> => meanLuminance(await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE), SIZE / 2 - 6, SIZE / 2 - 6, 12, 12);
  const differing = (a: Pixels, b: Pixels): number => a.pixels.reduce((sum, value, k) => sum + (Math.abs(value - b.pixels[k]!) > 30 ? 1 : 0), 0);

  function flatWorld(metres: number, layers: Partial<Parameters<Globe['setLayers']>[0]> = {}): void {
    globe.clearWater();
    globe.setLayers({ elevation: new Float32Array(count).fill(metres), lake: new Uint32Array(count), surface: new Uint8Array(count), ...layers });
    globe.setMapMode('elevation');
    globe.setLighting('even');
  }

  it('shows ice on land and sea ice on the sea paler than the ground and water they cover', async () => {
    flatWorld(200);
    const ground = await brightness();
    flatWorld(200, { surface: new Uint8Array(count).fill(1) });
    expect(await brightness()).toBeGreaterThan(ground * 1.15);
    flatWorld(-3000);
    const sea = await brightness();
    flatWorld(-3000, { surface: new Uint8Array(count).fill(3) });
    expect(await brightness()).toBeGreaterThan(sea * 1.5);
  });

  it('colours a lake and a salt flat differently from the ground and from each other', async () => {
    flatWorld(200);
    const before = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    flatWorld(200, { lake: new Uint32Array(count).fill(1) });
    const lake = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    flatWorld(200, { lake: new Uint32Array(count).fill(1), surface: new Uint8Array(count).fill(5) });
    const salt = await readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), SIZE);
    expect(differing(before, lake)).toBeGreaterThan(SIZE * SIZE / 4);
    expect(differing(lake, salt)).toBeGreaterThan(SIZE * SIZE / 4);
  });

  it('draws rivers in the elevation mode only, and forgets them when cleared', async () => {
    const size = 256;
    const receiver = Int32Array.from({ length: count }, (_, cell) => grid.neighbor(cell, 0));
    const rivers = (discharge: number): Partial<Parameters<Globe['setLayers']>[0]> => ({ discharge: new Float32Array(count).fill(discharge), receiver });
    const frame = async (): Promise<Pixels> => readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), size);

    flatWorld(100, rivers(0));
    const dry = await frame();
    flatWorld(100, rivers(1e5));
    const wet = await frame();
    expect(differing(dry, wet)).toBeGreaterThan(100);

    globe.setMapMode('plates');
    const hidden = await frame();
    globe.setMapMode('elevation');
    globe.clearWater();
    globe.setLayers({ elevation: new Float32Array(count).fill(100) });
    const cleared = await frame();
    expect(differing(cleared, dry)).toBe(0);
    globe.setMapMode('plates');
    expect(differing(await frame(), hidden)).toBe(0);
  });
});

describe('biomes mode', () => {
  const count = grid.cellCount;
  const size = 64;
  type Pixels = Awaited<ReturnType<typeof readFrame>>;

  /** A flat world of one height and one biome everywhere, in even lighting. */
  function biomeWorld(metres: number, biome: number): void {
    globe.clearWater();
    globe.setLayers({ biome: new Uint8Array(count).fill(biome), elevation: new Float32Array(count).fill(metres), lake: new Uint32Array(count), surface: new Uint8Array(count) });
    globe.setMapMode('biomes');
    globe.setLighting('even');
  }

  const frame = async (): Promise<Pixels> => readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), size);
  const centre = async (): Promise<number[]> => {
    const shot = await frame();
    const at = ((size / 2) * shot.width + size / 2) * 4;
    return [shot.pixels[at]!, shot.pixels[at + 1]!, shot.pixels[at + 2]!];
  };
  const distance = (a: number[], b: number[]): number => Math.hypot(...a.map((value, k) => value - b[k]!));
  const sum = (rgb: number[]): number => rgb[0]! + rgb[1]! + rgb[2]!;

  it('colours the land by biome: a rainforest is green, a hot desert is sand', async () => {
    biomeWorld(200, BIOME_TROPICAL_RAINFOREST);
    const forest = await centre();
    biomeWorld(200, BIOME_HOT_DESERT);
    const desert = await centre();
    expect(distance(forest, desert)).toBeGreaterThan(80);
    expect(forest[1]).toBeGreaterThan(forest[0]!);
    expect(forest[1]).toBeGreaterThan(forest[2]!);
    expect(desert[0]).toBeGreaterThan(desert[2]! + 40);
  });

  it('shows the elevation colours on land the biome stage has not reached yet', async () => {
    biomeWorld(200, BIOME_NONE);
    const unclassified = await centre();
    globe.setMapMode('elevation');
    const elevation = await centre();
    expect(distance(unclassified, elevation)).toBeLessThan(12);
    biomeWorld(200, BIOME_SAVANNA);
    expect(distance(await centre(), elevation)).toBeGreaterThan(40);
  });

  it('darkens the sea with depth, and shows sea ice paler than the sea', async () => {
    biomeWorld(-50, BIOME_OCEAN);
    const shallow = await centre();
    biomeWorld(-6000, BIOME_OCEAN);
    const deep = await centre();
    expect(sum(shallow)).toBeGreaterThan(sum(deep) * 1.5);
    biomeWorld(-6000, BIOME_SEA_ICE);
    expect(sum(await centre())).toBeGreaterThan(sum(deep) * 2);
    // The depth range is a look knob: the same water is darker when the range is shorter.
    biomeWorld(-1500, BIOME_OCEAN);
    const before = await centre();
    globe.setOceanDepth(1500);
    const after = await centre();
    globe.setOceanDepth(5000);
    expect(sum(after)).toBeLessThan(sum(before));
  });

  it('takes the biome colours from the palette it is given', async () => {
    biomeWorld(200, BIOME_TUNDRA);
    const before = await centre();
    globe.setBiomeColors({ [BIOME_TUNDRA]: 0xFF0000 });
    const after = await centre();
    globe.setBiomeColors({ [BIOME_TUNDRA]: BIOME_COLORS[BIOME_TUNDRA]! });
    expect(after[0]).toBeGreaterThan(after[1]! + 100);
    expect(distance(before, after)).toBeGreaterThan(80);
    expect(distance(await centre(), before)).toBeLessThan(3);
  });

  it('draws rivers in the biomes mode as in the elevation mode, and not in the plates mode', async () => {
    const receiver = Int32Array.from({ length: count }, (_, cell) => grid.neighbor(cell, 0));
    const rivers = (discharge: number): void => {
      biomeWorld(100, BIOME_TEMPERATE_FOREST);
      globe.setLayers({ discharge: new Float32Array(count).fill(discharge), receiver });
    };
    const bigFrame = async (): Promise<Pixels> => readFrame(handle.renderer, globe.scene, cameraFrom(0, 0, 1), 256);
    const differing = (a: Pixels, b: Pixels): number => a.pixels.reduce((total, value, k) => total + (Math.abs(value - b.pixels[k]!) > 30 ? 1 : 0), 0);
    rivers(0);
    const dry = await bigFrame();
    rivers(1e5);
    const wet = await bigFrame();
    expect(differing(dry, wet)).toBeGreaterThan(100);
    globe.setMapMode('plates');
    const plates = await bigFrame();
    globe.clearWater();
    globe.setLayers({ elevation: new Float32Array(count).fill(100) });
    expect(differing(await bigFrame(), plates)).toBe(0);
  });
});
