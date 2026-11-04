import type { Camera3D, CameraPose, Ray3 } from '@pierre/ecs/modules/camera-3d';
import type { Quat, Vec3 } from '@pierre/ecs/modules/math';

import { makeCamera3D, screenPointToRay, smoothingBlend } from '@pierre/ecs/modules/camera-3d';
import { clamp, quatFromAxisAngle, quatMul, quatNormalize, quatRotate, vec3Cross, vec3Dot, vec3Length, vec3Normalize } from '@pierre/ecs/modules/math';

/** Nearest the camera gets, in planet radii from the centre. */
export const MIN_DISTANCE = 1.1;

/** Share of the screen's shorter side the whole planet fills at the farthest zoom. */
const FIT_MARGIN = 1.1;
/** Zoom per wheel pixel: the camera's height above the surface grows by this exponent of the delta. */
const ZOOM_PER_PIXEL = 0.0015;
/** Zoom easing speed, per second. */
const ZOOM_SMOOTHING = 12;
/** Surface height at the nearest zoom, in planet radii. */
const SURFACE = 1;

export interface GlobeCameraOptions {
  /** Ease the zoom (default) or jump straight to the target; tests turn it off. */
  smoothing?: boolean;
  viewportH: number;
  viewportW: number;
}

/**
 * The camera of the globe view: it circles the planet at the origin, looking at
 * its centre. Dragging keeps the grabbed surface point under the cursor, so the
 * planet turns like a ball and nothing special happens over the poles; the wheel
 * zooms between the whole planet and MIN_DISTANCE radii.
 */
export class GlobeCamera {
  /** Camera distance from the planet's centre, in radii. */
  distance: number;
  readonly lens: Camera3D;
  /** Orientation of the camera; it sits on its own +Z axis looking back at the origin. */
  rotation: Quat;
  private grabbed: Vec3 | null = null;
  private readonly smoothing: boolean;
  private targetDistance: number;

  constructor(options: GlobeCameraOptions) {
    this.lens = makeCamera3D({ fovY: (40 * Math.PI) / 180, viewportH: options.viewportH, viewportW: options.viewportW });
    this.smoothing = options.smoothing ?? true;
    this.distance = this.maxDistance;
    this.targetDistance = this.distance;
    // Start looking slightly down on the northern hemisphere.
    this.rotation = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.35);
    this.updateClipPlanes();
  }

  /** Farthest zoom: the whole planet fits the shorter side of the screen with a margin. */
  get maxDistance(): number {
    const aspect = this.lens.viewportW / this.lens.viewportH;
    const half = Math.atan(Math.tan(this.lens.fovY / 2) * Math.min(1, aspect));
    return Math.max(MIN_DISTANCE + 0.5, 1 / Math.sin(half / FIT_MARGIN));
  }

  get pose(): CameraPose {
    return { position: quatRotate(this.rotation, { x: 0, y: 0, z: this.distance }), rotation: this.rotation };
  }

  get dragging(): boolean {
    return this.grabbed !== null;
  }

  beginDrag(x: number, y: number): boolean {
    this.grabbed = this.pick(x, y);
    return this.grabbed !== null;
  }

  /** Turns the planet so the grabbed point sits under the cursor again; ignored while the cursor is off the planet. */
  drag(x: number, y: number): void {
    const grabbed = this.grabbed;
    if (!grabbed)
      return;
    const under = this.pick(x, y);
    if (!under)
      return;
    const axis = vec3Cross(under, grabbed);
    const length = vec3Length(axis);
    if (length < 1e-12)
      return;
    const angle = Math.atan2(length, vec3Dot(under, grabbed));
    this.rotation = quatNormalize(quatMul(quatFromAxisAngle(vec3Normalize(axis), angle), this.rotation));
  }

  endDrag(): void {
    this.grabbed = null;
  }

  /** The unit surface point under a screen position (CSS pixels from the top-left), or null when it misses the planet. */
  pick(x: number, y: number): Vec3 | null {
    return raySphere(this.ray(x, y));
  }

  ray(x: number, y: number): Ray3 {
    return screenPointToRay(x, y, this.lens, this.pose);
  }

  resize(width: number, height: number): void {
    const wasFitted = this.targetDistance >= this.maxDistance - 1e-9;
    this.lens.viewportW = width;
    this.lens.viewportH = height;
    const max = this.maxDistance;
    this.targetDistance = wasFitted ? max : clamp(this.targetDistance, MIN_DISTANCE, max);
    this.distance = clamp(this.distance, MIN_DISTANCE, max);
    this.updateClipPlanes();
  }

  /** Eases the zoom toward its target. */
  update(deltaMs: number): void {
    if (this.smoothing)
      this.distance += (this.targetDistance - this.distance) * smoothingBlend(ZOOM_SMOOTHING, deltaMs);
    else
      this.distance = this.targetDistance;
    this.updateClipPlanes();
  }

  /** Zooms by a wheel delta in pixels (positive zooms out); the height above the surface scales, so zooming feels even near the ground. */
  zoom(deltaY: number): void {
    const height = (this.targetDistance - SURFACE) * Math.exp(deltaY * ZOOM_PER_PIXEL);
    this.targetDistance = clamp(SURFACE + height, MIN_DISTANCE, this.maxDistance);
    if (!this.smoothing) {
      this.distance = this.targetDistance;
      this.updateClipPlanes();
    }
  }

  /** Near and far planes hugging the planet, for depth precision at close range. */
  private updateClipPlanes(): void {
    this.lens.near = Math.max(0.005, (this.distance - SURFACE) * 0.5);
    this.lens.far = this.distance + 2;
  }
}

/** Where a ray first meets the unit sphere, or null. */
export function raySphere(ray: Ray3): Vec3 | null {
  const b = vec3Dot(ray.origin, ray.dir);
  const c = vec3Dot(ray.origin, ray.origin) - 1;
  const discriminant = b * b - c;
  if (discriminant < 0)
    return null;
  const t = -b - Math.sqrt(discriminant);
  if (t < 0)
    return null;
  return { x: ray.origin.x + t * ray.dir.x, y: ray.origin.y + t * ray.dir.y, z: ray.origin.z + t * ray.dir.z };
}
