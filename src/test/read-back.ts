import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';

import { RenderTarget } from 'three/webgpu';

export interface Frame {
  height: number;
  /** RGBA bytes, 4 per pixel. */
  pixels: Uint8Array;
  width: number;
}

/** Renders a scene through a camera into an off-screen target and reads the pixels back. */
export async function readFrame(renderer: WebGPURenderer, scene: Scene, camera: Camera, size: number): Promise<Frame> {
  const target = new RenderTarget(size, size);
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size);
    const frame = { height: size, pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: size };
    preview(frame);
    return frame;
  }
  finally {
    renderer.setRenderTarget(null);
    target.dispose();
  }
}

/** Mean brightness (0 to 255) of a rectangle of the frame. */
export function meanLuminance(frame: Frame, x: number, y: number, width: number, height: number): number {
  let sum = 0;
  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      const at = (row * frame.width + col) * 4;
      sum += 0.2126 * frame.pixels[at]! + 0.7152 * frame.pixels[at + 1]! + 0.0722 * frame.pixels[at + 2]!;
    }
  }
  return sum / (width * height);
}

/** Standard deviation of the brightness over the whole frame; 0 means a flat, uniform picture. */
export function luminanceSpread(frame: Frame): number {
  const count = frame.width * frame.height;
  const values = new Float64Array(count);
  let mean = 0;
  for (let k = 0; k < count; k++) {
    values[k] = 0.2126 * frame.pixels[k * 4]! + 0.7152 * frame.pixels[k * 4 + 1]! + 0.0722 * frame.pixels[k * 4 + 2]!;
    mean += values[k]! / count;
  }
  let variance = 0;
  for (const value of values)
    variance += (value - mean) ** 2 / count;
  return Math.sqrt(variance);
}

/** Draws the last frame into the page so the failure screenshot of a test shows what was rendered. */
function preview(frame: Frame): void {
  let canvas = document.querySelector<HTMLCanvasElement>('#read-back-preview');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'read-back-preview';
    canvas.style.cssText = 'position:fixed;top:0;left:0;width:256px;height:256px;image-rendering:pixelated;';
    document.body.append(canvas);
  }
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(frame.pixels), frame.width, frame.height), 0, 0);
}
