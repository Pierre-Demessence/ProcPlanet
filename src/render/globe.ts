// The planet as six cube-face meshes, drawn by one TSL colour function per map
// mode over per-face data textures. Reads planet data only (AGENTS.md).

import type { Node } from 'three/webgpu';

import { attribute, color, dot, float, Fn, mix, normalize, positionGeometry, positionLocal, select, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { BufferAttribute, BufferGeometry, Color, DataTexture, DataUtils, DoubleSide, HalfFloatType, LinearFilter, Mesh, MeshBasicNodeMaterial, NearestFilter, RedFormat, RGBAFormat, Scene, UnsignedByteType, Vector3 } from 'three/webgpu';

import type { CubeSphereGrid } from '@/planet/grid';
import type { PlanetLayers } from '@/planet/planet-data';

import { BIOME_NONE, BIOME_OCEAN, BIOME_SEA_ICE } from '@/planet/biomes';
import { EARTH_RADIUS_M } from '@/planet/constants';
import { FACE_COUNT } from '@/planet/grid';
import { SURFACE_GLACIER, SURFACE_ICE_SHEET, SURFACE_SALT_FLAT, SURFACE_SEA_ICE, UNASSIGNED_PLATE } from '@/planet/planet-data';
import { riverSegments } from '@/planet/rivers';

import { buildBorderedFace } from './face-border';
import { buildFaceMesh } from './face-mesh';
import {
  ARROW_COLOR,
  ARROW_OUTLINE_COLOR,
  BIOME_COLORS,
  BOUNDARY_LINE_COLOR,
  BOUNDARY_STYLES,
  dashPeriod,
  DRAINAGE_RAMP,
  ELEVATION_PALETTE,
  FACE_TINTS,
  OCEANIC_CRUST_SHADE,
  PRECIPITATION_RAMP,
  TEMPERATURE_RAMP,
  UNASSIGNED_TINT,
  WATER_PALETTE,
  WIND_RAMP,
} from './palettes';
import { buildPlateArrows } from './plate-arrows';
import { buildRiverRibbons } from './rivers';
import { buildWindArrows } from './wind-arrows';

export type MapMode = 'biomes' | 'drainage' | 'elevation' | 'grid' | 'plates' | 'precipitation' | 'temperature' | 'wind';
export type Lighting = 'even' | 'sun';
/** The seasons the climate modes show: around the June solstice, the December one, or the mean of both. */
export type Season = 'annual' | 'december' | 'june';

export const MAP_MODES: readonly { id: MapMode; label: string }[] = [
  { id: 'biomes', label: 'Biomes' },
  { id: 'grid', label: 'Grid (faces and cells)' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'plates', label: 'Plates' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'precipitation', label: 'Precipitation' },
  { id: 'wind', label: 'Wind' },
  { id: 'drainage', label: 'Drainage' },
];

export const SEASONS: readonly { id: Season; label: string }[] = [
  { id: 'annual', label: 'Yearly mean' },
  { id: 'june', label: 'June' },
  { id: 'december', label: 'December' },
];

/** How much of the June and the December values each season shows. */
const SEASON_WEIGHTS: Readonly<Record<Season, readonly [number, number]>> = {
  annual: [0.5, 0.5],
  december: [0, 1],
  june: [1, 0],
};

export const LIGHTINGS: readonly { id: Lighting; label: string }[] = [
  { id: 'sun', label: 'Sun' },
  { id: 'even', label: 'Even' },
];

/** Slots of the biome colour texture: more than the biome ids in use. */
const BIOME_SLOTS = 32;
/** Deep ocean in the biomes mode is the shallow water colour times this. */
const OCEAN_DEEP_SHADE = 0.4;

/** Light left on the night side, as a share of full daylight. */
const NIGHT_AMBIENT = 0.12;
/** Brightness of flat ground under even lighting. */
const EVEN_BASE = 0.9;

const MODE_IDS: Record<MapMode, number> = { biomes: 7, drainage: 6, elevation: 1, grid: 0, plates: 2, precipitation: 4, temperature: 3, wind: 5 };

/** Arrows are drawn as a wide light outline under a darker copy, just above the surface. */
const ARROW_LAYERS = [
  { color: ARROW_OUTLINE_COLOR, lift: 0.0015, widthScale: 2.2 },
  { color: ARROW_COLOR, lift: 0.003, widthScale: 1 },
] as const;

/** Rivers are drawn as a ribbon just above the surface, under the arrows. */
const RIVER_LIFT = 0.002;

/** The grey of unclaimed cells, in the renderer's linear working space. */
const UNASSIGNED_LINEAR = new Color(UNASSIGNED_TINT);

/** Segments per face edge of the face meshes; smooth enough that the silhouette shows no corners. */
const MESH_SEGMENTS = 64;

const CLIMATE_LAYERS = [
  'temperatureJune',
  'temperatureDecember',
  'precipitationJune',
  'precipitationDecember',
  'windEastJune',
  'windNorthJune',
  'windEastDecember',
  'windNorthDecember',
] as const;
type ClimateLayer = typeof CLIMATE_LAYERS[number];

function emptyClimate(): Record<ClimateLayer, Float32Array | null> {
  return Object.fromEntries(CLIMATE_LAYERS.map(name => [name, null])) as Record<ClimateLayer, null>;
}

function createSharedUniforms(sun: Vector3, evenLight: Vector3) {
  return {
    evenLight: uniform(evenLight),
    exaggeration: uniform(0),
    mode: uniform(MODE_IDS.elevation),
    oceanDepth: uniform(5000),
    radius: uniform(EARTH_RADIUS_M),
    relief: uniform(10),
    seasonDecember: uniform(0.5),
    seasonJune: uniform(0.5),
    sun: uniform(sun),
    sunlit: uniform(1),
  };
}

type SharedUniforms = ReturnType<typeof createSharedUniforms>;

export class Globe {
  readonly scene = new Scene();
  private readonly arrowMeshes: Mesh[] = [];
  private readonly background = new Color();
  private biome: Uint8Array | null = null;
  private readonly biomePalette: DataTexture;
  private boundary: Uint8Array | null = null;
  private crust: Uint8Array | null = null;
  private readonly evenLight = new Vector3(0, 1, 0);
  private grid: CubeSphereGrid;
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly meshes: Mesh[] = [];
  private plate: Uint8Array | null = null;
  private readonly shared: SharedUniforms;
  private readonly sun = new Vector3(1, 0.35, 0.6).normalize();
  private readonly tectonicTextures: DataTexture[] = [];
  private readonly textures: DataTexture[] = [];
  private readonly climate: Record<ClimateLayer, Float32Array | null> = emptyClimate();
  private readonly climateTextures: DataTexture[] = [];
  private readonly drainageTextures: DataTexture[] = [];
  private discharge: Float32Array | null = null;
  private elevation: Float32Array | null = null;
  private lakeLayer: Uint32Array | null = null;
  private planetSeed = 0;
  private receiver: Int32Array | null = null;
  private readonly riverMesh: Mesh;
  private surface: Uint8Array | null = null;
  private readonly waterTextures: DataTexture[] = [];
  private season: Season = 'annual';
  private readonly windArrowMeshes: Mesh[] = [];
  private readonly windTextures: DataTexture[] = [];
  private velocityEast: Float32Array | null = null;
  private velocityNorth: Float32Array | null = null;

  constructor(grid: CubeSphereGrid) {
    this.grid = grid;
    this.scene.background = this.background;
    this.shared = createSharedUniforms(this.sun, this.evenLight);
    this.biomePalette = createBiomePalette();
    this.setBiomeColors(BIOME_COLORS);
    for (let face = 0; face < FACE_COUNT; face++) {
      const mesh = new Mesh(createFaceGeometry(face));
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    this.buildFaceMaterials();
    for (const layer of ARROW_LAYERS) {
      const material = new MeshBasicNodeMaterial({ side: DoubleSide });
      material.colorNode = color(layer.color);
      const mesh = new Mesh(emptyArrowGeometry(), material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.arrowMeshes.push(mesh);
      this.scene.add(mesh);
      const windMaterial = new MeshBasicNodeMaterial({ side: DoubleSide });
      windMaterial.colorNode = color(layer.color);
      const windMesh = new Mesh(emptyArrowGeometry(), windMaterial);
      windMesh.visible = false;
      windMesh.frustumCulled = false;
      this.windArrowMeshes.push(windMesh);
      this.scene.add(windMesh);
    }
    const riverMaterial = new MeshBasicNodeMaterial({ side: DoubleSide });
    riverMaterial.colorNode = color(WATER_PALETTE.river).mul(surfaceLight(this.shared));
    this.riverMesh = new Mesh(emptyArrowGeometry(), riverMaterial);
    this.riverMesh.visible = false;
    this.riverMesh.frustumCulled = false;
    this.scene.add(this.riverMesh);
  }

  dispose(): void {
    for (const mesh of this.meshes)
      mesh.geometry.dispose();
    for (const mesh of [...this.arrowMeshes, ...this.windArrowMeshes, this.riverMesh]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicNodeMaterial).dispose();
    }
    this.disposeFaceMaterials();
    this.biomePalette.dispose();
  }

  /** Switches to a grid of another resolution. The data textures are rebuilt empty: upload the layers again. */
  setGrid(grid: CubeSphereGrid): void {
    if (grid.resolution === this.grid.resolution)
      return;
    this.grid = grid;
    this.plate = this.crust = this.boundary = this.velocityEast = this.velocityNorth = null;
    this.elevation = null;
    this.discharge = this.lakeLayer = this.receiver = this.surface = this.biome = null;
    this.rebuildRivers();
    Object.assign(this.climate, emptyClimate());
    for (const mesh of [...this.arrowMeshes, ...this.windArrowMeshes]) {
      mesh.geometry.dispose();
      mesh.geometry = emptyArrowGeometry();
    }
    this.disposeFaceMaterials();
    this.buildFaceMaterials();
  }

  /** Forgets the lakes, rivers, ice, salt flats and biomes, so none of a previous planet shows while a new one is built. */
  clearWater(): void {
    this.discharge = this.lakeLayer = this.receiver = this.surface = this.biome = null;
    this.uploadWater();
    this.rebuildRivers();
  }

  /**
   * The planet's seed, which fixes where each river crosses the edge between two cells. Set it before
   * uploading the layers of a planet: the rivers are built when those arrive.
   */
  setPlanetSeed(seed: number): void {
    this.planetSeed = seed;
  }

  /** The planet's radius in metres: the scene unit is one radius, so heights and slopes are scaled by it. */
  setPlanetRadius(metres: number): void {
    this.shared.radius.value = metres;
  }

  /** Shows or hides the planet, for the time before the first one is generated. */
  setVisible(visible: boolean): void {
    for (const mesh of this.meshes)
      mesh.visible = visible;
  }

  /**
   * Uploads whichever of the layers the globe draws are given: elevation, the plate, crust and
   * boundary layers, the velocities behind the motion arrows, and the temperature, precipitation and
   * wind of both seasons. Layers left out keep what they had.
   */
  setLayers(layers: Partial<PlanetLayers>): void {
    if (layers.elevation)
      this.setElevation(layers.elevation);
    if (layers.plate || layers.crust || layers.boundary) {
      this.plate = layers.plate ?? this.plate;
      this.crust = layers.crust ?? this.crust;
      this.boundary = layers.boundary ?? this.boundary;
      this.uploadTectonics();
    }
    if (layers.plate || layers.velocityEast || layers.velocityNorth) {
      this.velocityEast = layers.velocityEast ?? this.velocityEast;
      this.velocityNorth = layers.velocityNorth ?? this.velocityNorth;
      this.rebuildArrows();
    }
    let climateChanged = false;
    let windChanged = false;
    for (const name of CLIMATE_LAYERS) {
      const layer = layers[name];
      if (!layer)
        continue;
      this.climate[name] = layer;
      if (name.startsWith('wind'))
        windChanged = true;
      else
        climateChanged = true;
    }
    if (layers.drainageArea)
      this.setDrainage(layers.drainageArea);
    if (layers.lake || layers.surface || layers.biome) {
      this.lakeLayer = layers.lake ?? this.lakeLayer;
      this.surface = layers.surface ?? this.surface;
      this.biome = layers.biome ?? this.biome;
      this.uploadWater();
    }
    if (layers.receiver || layers.discharge || layers.lake) {
      this.receiver = layers.receiver ?? this.receiver;
      this.discharge = layers.discharge ?? this.discharge;
      this.rebuildRivers();
    }
    if (climateChanged)
      this.uploadFourLayers(this.climateTextures, ['temperatureJune', 'temperatureDecember', 'precipitationJune', 'precipitationDecember']);
    if (windChanged) {
      this.uploadFourLayers(this.windTextures, ['windEastJune', 'windNorthJune', 'windEastDecember', 'windNorthDecember']);
      this.rebuildWindArrows();
    }
  }

  /** Which season the temperature, precipitation and wind modes show. */
  setSeason(season: Season): void {
    this.season = season;
    const [june, december] = SEASON_WEIGHTS[season];
    this.shared.seasonJune.value = june;
    this.shared.seasonDecember.value = december;
    this.rebuildWindArrows();
  }

  /** Uploads a per-cell elevation layer (metres) into the face textures. */
  setElevation(elevation: Float32Array): void {
    this.elevation = elevation;
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(this.grid, face, elevation);
      const half = this.textures[face]!.image.data as Uint16Array;
      for (let k = 0; k < texels.length; k++)
        half[k] = DataUtils.toHalfFloat(texels[k]!);
      this.textures[face]!.needsUpdate = true;
    }
  }

  /** Uploads the drainage area (m², 0 in the sea) as its logarithm in square kilometres, -1 in the sea. */
  private setDrainage(area: Float32Array): void {
    const logs = Float32Array.from(area, square => square > 0 ? Math.log10(Math.max(1, square / 1e6)) : -1);
    for (let face = 0; face < FACE_COUNT; face++) {
      const texels = buildBorderedFace(this.grid, face, logs);
      const half = this.drainageTextures[face]!.image.data as Uint16Array;
      for (let k = 0; k < texels.length; k++)
        half[k] = DataUtils.toHalfFloat(texels[k]!);
      this.drainageTextures[face]!.needsUpdate = true;
    }
  }

  /** Pushes the land up radially, in elevation mode, by this many times its real height (0 draws a plain sphere). */
  setReliefExaggeration(factor: number): void {
    this.shared.exaggeration.value = factor;
  }

  /** Direction of the light under even lighting, in the planet's frame; it only shades relief. */
  setEvenLightDirection(x: number, y: number, z: number): void {
    this.evenLight.set(x, y, z).normalize();
  }

  setLighting(lighting: Lighting): void {
    this.shared.sunlit.value = lighting === 'sun' ? 1 : 0;
  }

  /** Colours of the biomes mode, by biome id as 0xRRGGBB; ids left out keep their colour. */
  setBiomeColors(colors: Readonly<Record<number, number>>): void {
    const half = this.biomePalette.image.data as Uint16Array;
    for (const [id, hex] of Object.entries(colors)) {
      const slot = Number(id);
      if (slot < 0 || slot >= BIOME_SLOTS)
        continue;
      const rgb = new Color(hex);
      half[slot * 4] = DataUtils.toHalfFloat(rgb.r);
      half[slot * 4 + 1] = DataUtils.toHalfFloat(rgb.g);
      half[slot * 4 + 2] = DataUtils.toHalfFloat(rgb.b);
      half[slot * 4 + 3] = DataUtils.toHalfFloat(1);
    }
    this.biomePalette.needsUpdate = true;
  }

  /** The depth in metres at which the sea reaches its darkest colour in the biomes mode. */
  setOceanDepth(metres: number): void {
    this.shared.oceanDepth.value = Math.max(1, metres);
  }

  setMapMode(mode: MapMode): void {
    this.shared.mode.value = MODE_IDS[mode];
    for (const mesh of this.arrowMeshes)
      mesh.visible = mode === 'plates';
    for (const mesh of this.windArrowMeshes)
      mesh.visible = mode === 'wind';
    this.riverMesh.visible = mode === 'elevation' || mode === 'biomes';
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

      // Plate, boundary type and crust of each cell, as bytes read without blending.
      const tectonics = new DataTexture(new Uint8Array(side * side * 4), side, side, RGBAFormat, UnsignedByteType);
      tectonics.magFilter = NearestFilter;
      tectonics.minFilter = NearestFilter;
      tectonics.generateMipmaps = false;
      tectonics.needsUpdate = true;
      this.tectonicTextures.push(tectonics);

      // Drainage area, read cell by cell: blending a river with its neighbours would invent areas.
      const drainage = new DataTexture(new Uint16Array(side * side), side, side, RedFormat, HalfFloatType);
      drainage.magFilter = NearestFilter;
      drainage.minFilter = NearestFilter;
      drainage.generateMipmaps = false;
      (drainage.image.data as Uint16Array).fill(DataUtils.toHalfFloat(-1));
      drainage.needsUpdate = true;
      this.drainageTextures.push(drainage);

      // Surface cover, lake flag and biome of each cell, read without blending.
      const water = new DataTexture(new Uint8Array(side * side * 4), side, side, RGBAFormat, UnsignedByteType);
      water.magFilter = NearestFilter;
      water.minFilter = NearestFilter;
      water.generateMipmaps = false;
      water.needsUpdate = true;
      this.waterTextures.push(water);

      // Temperature and precipitation, and wind, of both seasons: four half-float channels each.
      for (const textures of [this.climateTextures, this.windTextures]) {
        const texels = new DataTexture(new Uint16Array(side * side * 4), side, side, RGBAFormat, HalfFloatType);
        texels.magFilter = LinearFilter;
        texels.minFilter = LinearFilter;
        texels.generateMipmaps = false;
        texels.needsUpdate = true;
        textures.push(texels);
      }

      const material = new MeshBasicNodeMaterial();
      material.colorNode = faceColor(face, { biomePalette: this.biomePalette, climate: this.climateTextures[face]!, data, drainage, tectonics, water, wind: this.windTextures[face]! }, this.grid.resolution, this.shared);
      material.positionNode = displacedPosition(data, this.grid.resolution, this.shared);
      this.materials.push(material);
      this.meshes[face]!.material = material;
    }
  }

  private disposeFaceMaterials(): void {
    for (const material of this.materials)
      material.dispose();
    for (const data of [...this.textures, ...this.tectonicTextures, ...this.climateTextures, ...this.windTextures, ...this.drainageTextures, ...this.waterTextures])
      data.dispose();
    this.materials.length = 0;
    this.textures.length = 0;
    this.tectonicTextures.length = 0;
    this.climateTextures.length = 0;
    this.windTextures.length = 0;
    this.drainageTextures.length = 0;
    this.waterTextures.length = 0;
  }

  /** The wind of the shown season: the weighted mean of the June and the December wind. */
  private shownWind(): { east: Float32Array; north: Float32Array } | null {
    const { windEastDecember, windEastJune, windNorthDecember, windNorthJune } = this.climate;
    if (!windEastDecember || !windEastJune || !windNorthDecember || !windNorthJune)
      return null;
    const [june, december] = SEASON_WEIGHTS[this.season];
    const east = new Float32Array(windEastJune.length);
    const north = new Float32Array(windEastJune.length);
    for (let cell = 0; cell < east.length; cell++) {
      east[cell] = windEastJune[cell]! * june + windEastDecember[cell]! * december;
      north[cell] = windNorthJune[cell]! * june + windNorthDecember[cell]! * december;
    }
    return { east, north };
  }

  private rebuildWindArrows(): void {
    const wind = this.shownWind();
    for (const [index, layer] of ARROW_LAYERS.entries()) {
      const mesh = this.windArrowMeshes[index]!;
      mesh.geometry.dispose();
      const geometry = emptyArrowGeometry();
      if (wind)
        geometry.setAttribute('position', new BufferAttribute(buildWindArrows(this.grid, wind.east, wind.north, layer), 3));
      mesh.geometry = geometry;
    }
  }

  /** Writes four layers into the channels of each face's RGBA half-float texture, borders included. */
  private uploadFourLayers(textures: DataTexture[], names: readonly ClimateLayer[]): void {
    const side = this.grid.resolution + 2;
    for (let face = 0; face < FACE_COUNT; face++) {
      const half = textures[face]!.image.data as Uint16Array;
      names.forEach((name, channel) => {
        const layer = this.climate[name];
        const texels = layer ? buildBorderedFace(this.grid, face, layer) : null;
        for (let k = 0; k < side * side; k++)
          half[k * 4 + channel] = DataUtils.toHalfFloat(texels ? texels[k]! : 0);
      });
      textures[face]!.needsUpdate = true;
    }
  }

  private rebuildRivers(): void {
    const mesh = this.riverMesh;
    mesh.geometry.dispose();
    const geometry = emptyArrowGeometry();
    if (this.elevation && this.receiver && this.discharge && this.lakeLayer) {
      const segments = riverSegments({ discharge: this.discharge, elevation: this.elevation, lake: this.lakeLayer, receiver: this.receiver });
      geometry.setAttribute('position', new BufferAttribute(buildRiverRibbons(this.grid, this.planetSeed, segments, this.discharge, RIVER_LIFT), 3));
    }
    mesh.geometry = geometry;
  }

  /** Writes the surface cover (red), the lake flag (green) and the biome (blue) of every cell into the face textures. */
  private uploadWater(): void {
    const side = this.grid.resolution + 2;
    const count = this.grid.cellCount;
    const surface = this.surface ?? new Uint8Array(count);
    const lakes = Uint8Array.from(this.lakeLayer ?? new Uint32Array(count), id => id > 0 ? 255 : 0);
    const biome = this.biome ?? new Uint8Array(count).fill(BIOME_NONE);
    for (let face = 0; face < FACE_COUNT; face++) {
      const surfaces = buildBorderedFace(this.grid, face, surface);
      const flags = buildBorderedFace(this.grid, face, lakes);
      const biomes = buildBorderedFace(this.grid, face, biome);
      const bytes = this.waterTextures[face]!.image.data as Uint8Array;
      for (let k = 0; k < side * side; k++) {
        bytes[k * 4] = surfaces[k]!;
        bytes[k * 4 + 1] = flags[k]!;
        bytes[k * 4 + 2] = biomes[k]!;
        bytes[k * 4 + 3] = 255;
      }
      this.waterTextures[face]!.needsUpdate = true;
    }
  }

  private rebuildArrows(): void {
    for (const [index, layer] of ARROW_LAYERS.entries()) {
      const mesh = this.arrowMeshes[index]!;
      mesh.geometry.dispose();
      const geometry = emptyArrowGeometry();
      if (this.plate && this.velocityEast && this.velocityNorth) {
        const positions = buildPlateArrows(this.grid, this.plate, this.velocityEast, this.velocityNorth, layer);
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
      }
      mesh.geometry = geometry;
    }
  }

  private uploadTectonics(): void {
    const side = this.grid.resolution + 2;
    const count = this.grid.cellCount;
    const empty = new Uint8Array(count);
    const plate = this.plate ?? new Uint8Array(count).fill(UNASSIGNED_PLATE);
    for (let face = 0; face < FACE_COUNT; face++) {
      const plates = buildBorderedFace(this.grid, face, plate);
      const boundaries = buildBorderedFace(this.grid, face, this.boundary ?? empty);
      const crusts = buildBorderedFace(this.grid, face, this.crust ?? empty);
      const bytes = this.tectonicTextures[face]!.image.data as Uint8Array;
      for (let k = 0; k < side * side; k++) {
        bytes[k * 4] = plates[k]!;
        bytes[k * 4 + 1] = boundaries[k]!;
        bytes[k * 4 + 2] = crusts[k]!;
        bytes[k * 4 + 3] = 255;
      }
      this.tectonicTextures[face]!.needsUpdate = true;
    }
  }
}

/** A colour (hex, sRGB) as a vec3 in the renderer's linear working space. */
function linearColor(hex: number): Node<'vec3'> {
  const rgb = new Color(hex);
  return vec3(rgb.r, rgb.g, rgb.b);
}

/** The colour of a piecewise linear ramp at a value, as a shader node. */
function rampNode(ramp: readonly { color: number; value: number }[], value: Node<'float'>): Node<'vec3'> {
  let result: Node<'vec3'> = linearColor(ramp[0]!.color);
  for (let k = 1; k < ramp.length; k++) {
    const from = ramp[k - 1]!;
    const to = ramp[k]!;
    result = mix(result, linearColor(to.color), value.sub(from.value).div(to.value - from.value).clamp(0, 1));
  }
  return result;
}

/** One colour per biome id, read without blending: linear red, green, blue as half floats. */
function createBiomePalette(): DataTexture {
  const palette = new DataTexture(new Uint16Array(BIOME_SLOTS * 4), BIOME_SLOTS, 1, RGBAFormat, HalfFloatType);
  palette.magFilter = NearestFilter;
  palette.minFilter = NearestFilter;
  palette.generateMipmaps = false;
  palette.needsUpdate = true;
  return palette;
}

function emptyArrowGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(0), 3));
  return geometry;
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

/** Face coordinate to texel coordinate, past the one-texel border of a face's data texture. */
function texelOf(n: Node<'float'>): (s: Node<'float'>, t: Node<'float'>) => Node<'vec2'> {
  return (s, t) => vec2(s.mul(n).add(1).div(n.add(2)), t.mul(n).add(1).div(n.add(2)));
}

/** The vertex position: on the sphere, or lifted by the land's height in elevation mode. */
function displacedPosition(data: DataTexture, resolution: number, shared: SharedUniforms): Node<'vec3'> {
  return Fn(() => {
    const st = uv();
    // Level 0: a vertex shader has no screen derivatives to pick a level from.
    const height = texture(data, texelOf(float(resolution))(st.x, st.y)).level(float(0)).r;
    const lift = height.max(0).mul(shared.exaggeration).div(shared.radius);
    const lifted = select(shared.mode.equal(MODE_IDS.elevation), lift, float(0));
    return positionGeometry.mul(float(1).add(lifted));
  })();
}

/** The data textures one face's colour function reads. */
interface FaceTextures {
  biomePalette: DataTexture;
  climate: DataTexture;
  data: DataTexture;
  drainage: DataTexture;
  tectonics: DataTexture;
  water: DataTexture;
  wind: DataTexture;
}

/** The TSL colour of one face: base colour of the active map mode times the active lighting. */
function faceColor(face: number, textures: FaceTextures, resolution: number, shared: SharedUniforms): Node<'vec3'> {
  const { biomePalette, climate, data, drainage, tectonics, water, wind } = textures;
  return Fn(() => {
    const normal = normalize(positionLocal);
    const st = uv();
    const n = float(resolution);
    const texel = texelOf(n);
    const height = (s: Node<'float'>, t: Node<'float'>): Node<'float'> => texture(data, texel(s, t)).r;

    const s = st.x;
    const t = st.y;
    const step = float(1).div(n);
    // The border texels hold the cells across the face edges, centred half a cell past them. A sample
    // further out would clamp to them and shorten the step it is divided by, softening the slope across
    // the edge, so samples stop at those centres and the difference is divided by the real distance.
    const first = step.mul(-0.5);
    const last = step.mul(0.5).add(1);
    const sAhead = s.add(step).min(last);
    const sBehind = s.sub(step).max(first);
    const tAhead = t.add(step).min(last);
    const tBehind = t.sub(step).max(first);
    const h = height(s, t);
    const dhds = height(sAhead, t).sub(height(sBehind, t)).div(sAhead.sub(sBehind));
    const dhdt = height(s, tAhead).sub(height(s, tBehind)).div(tAhead.sub(tBehind));

    // Surface gradient from the two tangents (the equal-angle axes are not orthogonal off-centre).
    const tangentS = attribute('tangentS', 'vec3');
    const tangentT = attribute('tangentT', 'vec3');
    const e = dot(tangentS, tangentS);
    const f = dot(tangentS, tangentT);
    const g = dot(tangentT, tangentT);
    const det = e.mul(g).sub(f.mul(f));
    const gradient = tangentS.mul(g.mul(dhds).sub(f.mul(dhdt))).add(tangentT.mul(e.mul(dhdt).sub(f.mul(dhds)))).div(det);
    const slope = gradient.div(shared.radius).mul(shared.relief);
    const tilted = normalize(normal.sub(slope));

    const isElevation = shared.mode.equal(MODE_IDS.elevation);
    const isLand = h.greaterThanEqual(0);
    // Surface cover (red, as a byte) and lake flag (green) of the cell.
    const waterBytes = texture(water, texel(s, t));
    const surfaceId = waterBytes.r.mul(255).round();
    const isLake = waterBytes.g.greaterThan(0.5);
    // Open water is flat, so only dry land (in the relief modes: elevation and the climate modes) tilts the shading normal.
    const hasRelief = isElevation.or(shared.mode.greaterThanEqual(MODE_IDS.temperature));
    const shadingNormal = select(hasRelief.and(isLand).and(waterBytes.g.lessThan(0.5)), tilted, normal);

    const checker = select(
      s.mul(n).floor().add(t.mul(n).floor()).mod(2).lessThan(1),
      float(1),
      float(0.78),
    );
    const gridColor = color(FACE_TINTS[face]).mul(checker);

    const ocean = mix(color(ELEVATION_PALETTE.deepOcean), color(ELEVATION_PALETTE.shallowOcean), smoothstep(-5000, 0, h));
    const land = mix(
      mix(color(ELEVATION_PALETTE.lowland), color(ELEVATION_PALETTE.highland), smoothstep(0, 3000, h)),
      color(ELEVATION_PALETTE.snow),
      smoothstep(3500, 5500, h),
    );
    // Ice and lakes cover the ground; a salt flat is the bed of a dried-out lake.
    const isIce = surfaceId.equal(SURFACE_ICE_SHEET).or(surfaceId.equal(SURFACE_GLACIER));
    const dryLand = select(isIce, color(WATER_PALETTE.ice), land);
    const wetLand = select(isLake, color(WATER_PALETTE.lake), dryLand);
    const landColor = select(surfaceId.equal(SURFACE_SALT_FLAT), color(WATER_PALETTE.saltFlat), wetLand);
    const seaColor = select(surfaceId.equal(SURFACE_SEA_ICE), color(WATER_PALETTE.seaIce), ocean);
    const elevationColor = select(isLand, landColor, seaColor);

    // Plates: one tint per plate (brighter on continental crust), boundary lines in a style per type.
    const bytes = texture(tectonics, texel(s, t));
    const plateId = bytes.r.mul(255).round();
    const boundaryType = bytes.g.mul(255).round();
    const isContinental = bytes.b.mul(255).round().greaterThan(0.5);
    const hue = plateId.mul(0.618034).add(0.07).add(vec3(0, 1 / 3, 2 / 3));
    // The cosine palette is in display (sRGB) values, like the legend's; the shader works in linear light.
    const tint = hue.mul(Math.PI * 2).cos().mul(0.35).add(0.55).pow(2.2);
    const crustShade = select(isContinental, float(1), float(OCEANIC_CRUST_SHADE));
    const plateColor = select(plateId.equal(UNASSIGNED_PLATE), vec3(UNASSIGNED_LINEAR.r, UNASSIGNED_LINEAR.g, UNASSIGNED_LINEAR.b), tint.mul(crustShade));
    // A pattern runs along (s + t) in degrees, so a line is chopped into dashes whichever way it goes.
    const along = s.add(t).mul(90);
    let lineOn: Node<'float'> = float(0);
    for (const style of BOUNDARY_STYLES) {
      let on: Node<'float'> = float(1);
      if (style.dash.length > 1) {
        const at = along.mod(dashPeriod(style.dash));
        on = float(0);
        let start = 0;
        for (const [index, length] of style.dash.entries()) {
          if (index % 2 === 0)
            on = on.add(select(at.greaterThanEqual(start).and(at.lessThan(start + length)), float(1), float(0)));
          start += length;
        }
      }
      lineOn = lineOn.add(select(boundaryType.equal(style.type), on, float(0)));
    }
    const platesColor = mix(plateColor, color(BOUNDARY_LINE_COLOR), lineOn.clamp(0, 1).mul(0.92));

    // Climate: the shown season's temperature, precipitation and wind, through their ramps.
    const climateTexel = texture(climate, texel(s, t));
    const seasonal = (june: Node<'float'>, december: Node<'float'>): Node<'float'> => june.mul(shared.seasonJune).add(december.mul(shared.seasonDecember));
    const temperatureColor = rampNode(TEMPERATURE_RAMP, seasonal(climateTexel.r, climateTexel.g));
    const precipitationColor = rampNode(PRECIPITATION_RAMP, seasonal(climateTexel.b, climateTexel.a));
    const windTexel = texture(wind, texel(s, t));
    const windE = seasonal(windTexel.r, windTexel.b);
    const windN = seasonal(windTexel.g, windTexel.a);
    const windColor = rampNode(WIND_RAMP, windE.mul(windE).add(windN.mul(windN)).sqrt());

    // Drainage: land by the logarithm of the area that drains through it, the sea as in the elevation mode.
    const drained = texture(drainage, texel(s, t)).r;
    const drainageColor = select(drained.lessThan(0), ocean, rampNode(DRAINAGE_RAMP, drained));

    // Biomes: flat colours by biome id, the sea darkening with depth. A land cell not classified yet (a watched
    // run is still filling the biomes in) shows its elevation colour.
    const biomeId = waterBytes.b.mul(255).round();
    const biomeColor = texture(biomePalette, vec2(biomeId.add(0.5).div(BIOME_SLOTS), 0.5)).rgb;
    const shallowSea = texture(biomePalette, vec2((BIOME_OCEAN + 0.5) / BIOME_SLOTS, 0.5)).rgb;
    const sea = mix(shallowSea.mul(OCEAN_DEEP_SHADE), shallowSea, smoothstep(shared.oceanDepth.negate(), 0, h));
    const biomesSea = select(biomeId.equal(BIOME_SEA_ICE), biomeColor, sea);
    const biomesLand = select(biomeId.equal(BIOME_NONE), landColor, biomeColor);
    const biomesColor = select(isLand, biomesLand, biomesSea);

    const base = select(
      shared.mode.equal(MODE_IDS.biomes),
      biomesColor,
      select(
        isElevation,
        elevationColor,
        select(
          shared.mode.equal(MODE_IDS.plates),
          platesColor,
          select(
            shared.mode.equal(MODE_IDS.temperature),
            temperatureColor,
            select(shared.mode.equal(MODE_IDS.precipitation), precipitationColor, select(shared.mode.equal(MODE_IDS.wind), windColor, select(shared.mode.equal(MODE_IDS.drainage), drainageColor, gridColor))),
          ),
        ),
      ),
    );

    return base.mul(surfaceLight(shared, normal, shadingNormal));
  })();
}

/**
 * The light on a point of the surface. Sun: a day side, a night side and a soft twilight band between.
 * Even: flat ground is uniformly lit, and slopes still shade against a light that follows the camera.
 * Without a shading normal the ground is flat, as under a river.
 */
function surfaceLight(shared: SharedUniforms, normal: Node<'vec3'> = normalize(positionLocal), shadingNormal: Node<'vec3'> = normal): Node<'float'> {
  const day = smoothstep(-0.12, 0.2, dot(normal, shared.sun));
  const direct = dot(shadingNormal, shared.sun).clamp(0, 1);
  const sunLight = day.mul(direct.mul(0.55).add(0.45)).mul(1 - NIGHT_AMBIENT).add(NIGHT_AMBIENT);
  const evenLight = dot(shadingNormal, shared.evenLight).sub(dot(normal, shared.evenLight)).mul(0.9).add(EVEN_BASE).clamp(0.45, 1.1);
  return mix(evenLight, sunLight, shared.sunlit);
}
