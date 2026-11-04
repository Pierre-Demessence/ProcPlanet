// The planet as six cube-face meshes, drawn by one TSL colour function per map
// mode over per-face data textures. Reads planet data only (AGENTS.md).

import type { Node } from 'three/webgpu';

import { attribute, color, dot, float, Fn, mix, normalize, positionLocal, select, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { BufferAttribute, BufferGeometry, Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, Mesh, MeshBasicNodeMaterial, RedFormat, Scene, Vector3 } from 'three/webgpu';

import type { CubeSphereGrid } from '@/planet/grid';

import { EARTH_RADIUS_M } from '@/planet/constants';
import { FACE_COUNT } from '@/planet/grid';

import { buildBorderedFace } from './face-border';
import { buildFaceMesh } from './face-mesh';

export type MapMode = 'grid' | 'elevation';
export type Lighting = 'even' | 'sun';

export const MAP_MODES: readonly { id: MapMode; label: string }[] = [
  { id: 'grid', label: 'Grid (faces and cells)' },
  { id: 'elevation', label: 'Elevation' },
];

export const LIGHTINGS: readonly { id: Lighting; label: string }[] = [
  { id: 'sun', label: 'Sun' },
  { id: 'even', label: 'Even' },
];

/** One tint per face, paired with the face name in the hover readout (colour never carries meaning alone). */
const FACE_TINTS = [0xD9534F, 0xE08A3C, 0xD8C13B, 0x4FAF5E, 0x3C8FD9, 0x9060C8];

const PALETTE = {
  deepOcean: 0x16365F,
  highland: 0x8A7050,
  lowland: 0x5C9A4E,
  shallowOcean: 0x3F8FC4,
  snow: 0xF2F4F6,
};

/** Light left on the night side, as a share of full daylight. */
const NIGHT_AMBIENT = 0.12;
/** Brightness of flat ground under even lighting. */
const EVEN_BASE = 0.9;

const MODE_IDS: Record<MapMode, number> = { elevation: 1, grid: 0 };

/** Segments per face edge of the face meshes; smooth enough that the silhouette shows no corners. */
const MESH_SEGMENTS = 64;

function createSharedUniforms(sun: Vector3, evenLight: Vector3) {
  return {
    evenLight: uniform(evenLight),
    mode: uniform(MODE_IDS.elevation),
    relief: uniform(10),
    sun: uniform(sun),
    sunlit: uniform(1),
  };
}

type SharedUniforms = ReturnType<typeof createSharedUniforms>;

export class Globe {
  readonly scene = new Scene();
  private readonly background = new Color();
  private grid: CubeSphereGrid;
  private readonly evenLight = new Vector3(0, 1, 0);
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly shared: SharedUniforms;
  private readonly sun = new Vector3(1, 0.35, 0.6).normalize();
  private readonly textures: DataTexture[] = [];

  constructor(grid: CubeSphereGrid) {
    this.grid = grid;
    this.scene.background = this.background;
    this.shared = createSharedUniforms(this.sun, this.evenLight);
    for (let face = 0; face < FACE_COUNT; face++) {
      const mesh = new Mesh(createFaceGeometry(face));
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    this.buildFaceMaterials();
  }

  dispose(): void {
    for (const mesh of this.meshes)
      mesh.geometry.dispose();
    this.disposeFaceMaterials();
  }

  /** Switches to a grid of another resolution. The data textures are rebuilt empty: upload the layers again. */
  setGrid(grid: CubeSphereGrid): void {
    if (grid.resolution === this.grid.resolution)
      return;
    this.grid = grid;
    this.disposeFaceMaterials();
    this.buildFaceMaterials();
  }

  /** Shows or hides the planet, for the time before the first one is generated. */
  setVisible(visible: boolean): void {
    for (const mesh of this.meshes)
      mesh.visible = visible;
  }

  /** Uploads a per-cell elevation layer (metres) into the face textures. */
  setElevation(elevation: Float32Array): void {
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(this.grid, face, elevation);
      const half = this.textures[face]!.image.data as Uint16Array;
      for (let k = 0; k < texels.length; k++)
        half[k] = DataUtils.toHalfFloat(texels[k]!);
      this.textures[face]!.needsUpdate = true;
    }
  }

  /** Direction of the light under even lighting, in the planet's frame; it only shades relief. */
  setEvenLightDirection(x: number, y: number, z: number): void {
    this.evenLight.set(x, y, z).normalize();
  }

  setLighting(lighting: Lighting): void {
    this.shared.sunlit.value = lighting === 'sun' ? 1 : 0;
  }

  setMapMode(mode: MapMode): void {
    this.shared.mode.value = MODE_IDS[mode];
  }

  /** Background behind the planet, as a CSS colour. */
  setBackground(css: string): void {
    this.background.set(css);
  }

  /** How strongly slopes darken or brighten the shading; raw slopes are tiny, so this exaggerates them. */
  setReliefShading(strength: number): void {
    this.shared.relief.value = strength;
  }

  /** Direction of the sun, in the planet's frame. */
  setSunDirection(x: number, y: number, z: number): void {
    this.sun.set(x, y, z).normalize();
  }

  private buildFaceMaterials(): void {
    const side = this.grid.resolution + 2;
    for (let face = 0; face < FACE_COUNT; face++) {
      const data = new DataTexture(new Uint16Array(side * side), side, side, RedFormat, HalfFloatType);
      data.magFilter = LinearFilter;
      data.minFilter = LinearFilter;
      data.generateMipmaps = false;
      data.needsUpdate = true;
      this.textures.push(data);

      const material = new MeshBasicNodeMaterial();
      material.colorNode = faceColor(face, data, this.grid.resolution, this.shared);
      this.materials.push(material);
      this.meshes[face]!.material = material;
    }
  }

  private disposeFaceMaterials(): void {
    for (const material of this.materials)
      material.dispose();
    for (const data of this.textures)
      data.dispose();
    this.materials.length = 0;
    this.textures.length = 0;
  }
}

function createFaceGeometry(face: number): BufferGeometry {
  const mesh = buildFaceMesh(face, MESH_SEGMENTS);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
  geometry.setAttribute('tangentS', new BufferAttribute(mesh.tangentsS, 3));
  geometry.setAttribute('tangentT', new BufferAttribute(mesh.tangentsT, 3));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  return geometry;
}

/** The TSL colour of one face: base colour of the active map mode times the active lighting. */
function faceColor(face: number, data: DataTexture, resolution: number, shared: SharedUniforms): Node<'vec3'> {
  return Fn(() => {
    const normal = normalize(positionLocal);
    const st = uv();
    const n = float(resolution);
    // Face coordinate to texel coordinate, past the one-texel border.
    const texel = (s: Node<'float'>, t: Node<'float'>): Node<'vec2'> =>
      vec2(s.mul(n).add(1).div(n.add(2)), t.mul(n).add(1).div(n.add(2)));
    const height = (s: Node<'float'>, t: Node<'float'>): Node<'float'> => texture(data, texel(s, t)).r;

    const s = st.x;
    const t = st.y;
    const step = float(1).div(n);
    const h = height(s, t);
    const dhds = height(s.add(step), t).sub(height(s.sub(step), t)).div(step.mul(2));
    const dhdt = height(s, t.add(step)).sub(height(s, t.sub(step))).div(step.mul(2));

    // Surface gradient from the two tangents (the equal-angle axes are not orthogonal off-centre).
    const tangentS = attribute('tangentS', 'vec3');
    const tangentT = attribute('tangentT', 'vec3');
    const e = dot(tangentS, tangentS);
    const f = dot(tangentS, tangentT);
    const g = dot(tangentT, tangentT);
    const det = e.mul(g).sub(f.mul(f));
    const gradient = tangentS.mul(g.mul(dhds).sub(f.mul(dhdt))).add(tangentT.mul(e.mul(dhdt).sub(f.mul(dhds)))).div(det);
    const slope = gradient.div(EARTH_RADIUS_M).mul(shared.relief);
    const tilted = normalize(normal.sub(slope));

    const isElevation = shared.mode.equal(MODE_IDS.elevation);
    const isLand = h.greaterThanEqual(0);
    // Open water is flat, so only land (in the relief modes) tilts the shading normal.
    const shadingNormal = select(isElevation.and(isLand), tilted, normal);

    const checker = select(
      s.mul(n).floor().add(t.mul(n).floor()).mod(2).lessThan(1),
      float(1),
      float(0.78),
    );
    const gridColor = color(FACE_TINTS[face]).mul(checker);

    const ocean = mix(color(PALETTE.deepOcean), color(PALETTE.shallowOcean), smoothstep(-5000, 0, h));
    const land = mix(
      mix(color(PALETTE.lowland), color(PALETTE.highland), smoothstep(0, 3000, h)),
      color(PALETTE.snow),
      smoothstep(3500, 5500, h),
    );
    const elevationColor = select(isLand, land, ocean);
    const base = select(isElevation, elevationColor, gridColor);

    // Sun: a day side, a night side and a soft twilight band between.
    const day = smoothstep(-0.12, 0.2, dot(normal, shared.sun));
    const direct = dot(shadingNormal, shared.sun).clamp(0, 1);
    const sunLight = day.mul(direct.mul(0.55).add(0.45)).mul(1 - NIGHT_AMBIENT).add(NIGHT_AMBIENT);
    // Even: flat ground is uniformly lit; slopes still shade against a light that follows the camera.
    const evenLight = dot(shadingNormal, shared.evenLight).sub(dot(normal, shared.evenLight)).mul(0.9).add(EVEN_BASE).clamp(0.45, 1.1);
    const light = mix(evenLight, sunLight, shared.sunlit);

    return base.mul(light);
  })();
}
