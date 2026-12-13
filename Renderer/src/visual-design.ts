import type { GardenDayPhase } from "./types";
import type { GardenFeature, GardenWorldModel } from "./world-model";

export type GardenVisualDirectionID =
  | "verdant-atelier"
  | "paper-sanctuary"
  | "twilight-refuge"
  | "hand-drawn"
  | "stop-motion"
  | "crochet"
  | "claymation";

export type GardenMaterialTreatment =
  | "natural"
  | "inked-paper"
  | "miniature-stop-motion"
  | "crochet-yarn"
  | "clay";

export type GardenMaterialRole =
  | "canopy"
  | "trunk"
  | "ground"
  | "grass"
  | "water"
  | "pavilion"
  | "path"
  | "rock"
  | "wildlife"
  | "celestial";

export type GardenSurfacePattern =
  | "natural-grain"
  | "paper-hatch"
  | "miniature-paper-set"
  | "braided-yarn"
  | "fingerprint-clay";

export type GardenEdgeMode = "none" | "ink-outline" | "faceted-edge";

export type GardenGeometryTreatment =
  | "organic"
  | "cel-stepped"
  | "faceted-miniature"
  | "rounded-inflated"
  | "moulded-clay";

export interface GardenMaterialRoleProfile {
  roughness: number;
  flatShading: boolean;
  textureScale: number;
  textureOpacity: number;
}

export interface GardenStyleProfile {
  surfacePattern: GardenSurfacePattern;
  edgeMode: GardenEdgeMode;
  shadingBands: number;
  geometryTreatment: GardenGeometryTreatment;
  detailDensity: number;
  motionCadence: {
    framesPerSecond: number;
    propJitter: number;
    inkWobble: number;
    squashStretch: number;
  };
  skyAccents: {
    horizonTint: string;
    celestialTint: string;
    strength: number;
  };
  waterAccents: {
    tint: string;
    opacity: number;
    rippleScale: number;
  };
  seeds: {
    texture: number;
    motion: number;
    geometry: number;
  };
  materialRoles: Record<GardenMaterialRole, GardenMaterialRoleProfile>;
}

export interface GardenStyleProfileOptions {
  surfacePattern: GardenSurfacePattern;
  edgeMode: GardenEdgeMode;
  shadingBands: number;
  geometryTreatment: GardenGeometryTreatment;
  detailDensity: number;
  motionCadence: GardenStyleProfile["motionCadence"];
  skyAccents: GardenStyleProfile["skyAccents"];
  waterAccents: GardenStyleProfile["waterAccents"];
  seeds: GardenStyleProfile["seeds"];
  materialRoles?: Partial<Record<GardenMaterialRole, Partial<GardenMaterialRoleProfile>>>;
}

export type FoliageForm = "painted-botanical" | "paper-relief" | "twilight-silhouette";

export interface GardenVisualDirection {
  id: GardenVisualDirectionID;
  name: string;
  meaning: string;
  foliageForm: FoliageForm;
  palette: {
    skyTint: string;
    groundTint: string;
    foliageTint: string;
    accentTint: string;
    detailTint: string;
    influence: number;
    skyInfluence?: number;
    groundInfluence?: number;
    foliageInfluence?: number;
    accentInfluence?: number;
    trunk: string;
  };
  lighting: {
    hemisphereSky: string;
    hemisphereGround: string;
    hemisphereIntensity: number;
    sunTint: string;
    sunIntensityScale: number;
    exposure: number;
    fogNear: number;
    fogFar: number;
    fillColor: string;
    fillIntensity: number;
    fillPosition: readonly [number, number, number];
  };
  composition: {
    cameraDistanceScale: number;
    cameraHeightOffset: number;
    targetHeightOffset: number;
    groundLayers: number;
    canopyScale: readonly [number, number, number];
    particleSize: number;
    particleOpacity: number;
    waterOpacity: number;
  };
  motion: {
    canopyAmplitude: number;
    particleSpeed: number;
    framesPerSecond?: number;
  };
  material?: {
    treatment: GardenMaterialTreatment;
    roughness: number;
    flatShading: boolean;
    textureScale: number;
    outlineColor?: string;
    outlineScale?: number;
  };
  styleProfile?: GardenStyleProfile;
  detailOverrides: Partial<Record<GardenFeature, string>>;
}

export interface ResolvedVisualModel {
  dayPhase: GardenDayPhase;
  skyTopColor: string;
  skyColor: string;
  skyLowerColor: string;
  fogColor: string;
  celestialGlowColor: string;
  celestialGlowStrength: number;
  starOpacity: number;
  moonOpacity: number;
  groundColor: string;
  trunkColor: string;
  accentColor: string;
  foliageColors: string[];
  hemisphereSkyColor: string;
  hemisphereGroundColor: string;
  hemisphereIntensity: number;
  sunColor: string;
  sunIntensity: number;
  fillColor: string;
  fillIntensity: number;
  exposure: number;
}

interface GardenPhasePalette {
  skyTop: string;
  skyHorizon: string;
  skyLower: string;
  fog: string;
  glow: string;
  illuminationScale: number;
  ambientScale: number;
  fillScale: number;
  exposureScale: number;
  celestialOpacity: number;
  groundTarget: string;
  groundBlend: number;
  foliageTarget: string;
  foliageBlend: number;
  trunkTarget: string;
  trunkBlend: number;
}

const gardenPhasePalettes: Record<GardenDayPhase, GardenPhasePalette> = {
  dawn: {
    skyTop: "#5e73a2",
    skyHorizon: "#ffccac",
    skyLower: "#435e70",
    fog: "#68787a",
    glow: "#edb37d",
    illuminationScale: 0.82,
    ambientScale: 0.82,
    fillScale: 0.68,
    exposureScale: 0.96,
    celestialOpacity: 0.14,
    groundTarget: "#657567",
    groundBlend: 0.18,
    foliageTarget: "#6f8268",
    foliageBlend: 0.12,
    trunkTarget: "#69523e",
    trunkBlend: 0.2,
  },
  day: {
    skyTop: "#62b3c8",
    skyHorizon: "#fff4cd",
    skyLower: "#417c7d",
    fog: "#d4e1d3",
    glow: "#f4dca8",
    illuminationScale: 1.52,
    ambientScale: 1.52,
    fillScale: 0.5,
    exposureScale: 1.22,
    celestialOpacity: 0,
    groundTarget: "#94b46b",
    groundBlend: 0.62,
    foliageTarget: "#c0dfa0",
    foliageBlend: 0.9,
    trunkTarget: "#a98258",
    trunkBlend: 0.88,
  },
  dusk: {
    skyTop: "#303771",
    skyHorizon: "#f5907e",
    skyLower: "#343d63",
    fog: "#474f5d",
    glow: "#ffe49c",
    illuminationScale: 0.7,
    ambientScale: 1.03,
    fillScale: 0.78,
    exposureScale: 0.96,
    celestialOpacity: 0.46,
    groundTarget: "#4d866e",
    groundBlend: 0.72,
    foliageTarget: "#5b6d59",
    foliageBlend: 0.1,
    trunkTarget: "#594338",
    trunkBlend: 0.12,
  },
  night: {
    skyTop: "#101740",
    skyHorizon: "#718abd",
    skyLower: "#1c3851",
    fog: "#2c3d47",
    glow: "#9ad5ef",
    illuminationScale: 0.42,
    ambientScale: 0.7,
    fillScale: 1,
    exposureScale: 0.96,
    celestialOpacity: 0.92,
    groundTarget: "#426e72",
    groundBlend: 0.68,
    foliageTarget: "#4b6351",
    foliageBlend: 0.2,
    trunkTarget: "#443b3b",
    trunkBlend: 0,
  },
};

export function resolveVisualModel(
  model: GardenWorldModel,
  direction: GardenVisualDirection,
): ResolvedVisualModel {
  const influence = clamp(direction.palette.influence, 0, 1);
  const profile = styleProfileFor(direction);
  const phase = gardenPhasePalettes[model.dayPhase];
  const baseSkyColor = mixHex(
    model.skyColor,
    direction.palette.skyTint,
    clamp(direction.palette.skyInfluence ?? influence, 0, 1),
  );
  const phaseInfluence = model.dayPhase === "day" ? 0.92 : 0.88;
  const baseSunColor = mixHex(model.sunColor, direction.lighting.sunTint, influence);
  const baseGroundColor = mixHex(
    model.groundColor,
    direction.palette.groundTint,
    clamp(direction.palette.groundInfluence ?? influence, 0, 1),
  );
  const skyAccentStrength = clamp(profile.skyAccents.strength, 0, 1);
  return {
    dayPhase: model.dayPhase,
    skyTopColor: mixHex(
      mixHex(direction.lighting.hemisphereSky, profile.skyAccents.horizonTint, skyAccentStrength * 0.16),
      phase.skyTop,
      phaseInfluence,
    ),
    skyColor: mixHex(
      mixHex(baseSkyColor, profile.skyAccents.horizonTint, skyAccentStrength * 0.18),
      phase.skyHorizon,
      phaseInfluence,
    ),
    skyLowerColor: mixHex(direction.lighting.hemisphereGround, phase.skyLower, phaseInfluence),
    fogColor: mixHex(baseSkyColor, phase.fog, 0.82),
    celestialGlowColor: mixHex(phase.glow, profile.skyAccents.celestialTint, skyAccentStrength * 0.72),
    celestialGlowStrength: (model.dayPhase === "day" ? 0.26 : model.dayPhase === "night" ? 0.1 : 0.2)
      * (1 + skyAccentStrength * 0.08),
    starOpacity: phase.celestialOpacity,
    moonOpacity: model.dayPhase === "dusk" ? 0.88 : Math.max(model.dayPhase === "day" ? 0.025 : 0.18, phase.celestialOpacity),
    groundColor: mixHex(baseGroundColor, phase.groundTarget, phase.groundBlend),
    trunkColor: mixHex(direction.palette.trunk, phase.trunkTarget, phase.trunkBlend),
    accentColor: mixHex(
      model.accentColor,
      direction.palette.accentTint,
      clamp(direction.palette.accentInfluence ?? influence, 0, 1),
    ),
    foliageColors: model.foliage.map((cluster) => {
      const base = mixHex(
        cluster.color,
        direction.palette.foliageTint,
        clamp(direction.palette.foliageInfluence ?? influence, 0, 1),
      );
      return mixHex(base, phase.foliageTarget, phase.foliageBlend);
    }),
    hemisphereSkyColor: mixHex(direction.lighting.hemisphereSky, phase.skyTop, 0.48),
    hemisphereGroundColor: mixHex(direction.lighting.hemisphereGround, phase.skyLower, 0.42),
    hemisphereIntensity: direction.lighting.hemisphereIntensity * phase.ambientScale,
    sunColor: mixHex(baseSunColor, phase.glow, 0.34),
    sunIntensity: model.sunIntensity * direction.lighting.sunIntensityScale * phase.illuminationScale,
    fillColor: mixHex(direction.lighting.fillColor, phase.glow, 0.28),
    fillIntensity: direction.lighting.fillIntensity * phase.fillScale,
    exposure: direction.lighting.exposure * phase.exposureScale,
  };
}

export function resolveDetailColor(
  original: string,
  kind: GardenFeature,
  direction: GardenVisualDirection,
): string {
  const target = direction.detailOverrides[kind] ?? direction.palette.detailTint;
  return mixHex(original, target, clamp(direction.palette.influence * 0.72, 0, 1));
}

const defaultMaterialRoleProfile: GardenMaterialRoleProfile = {
  roughness: 0.96,
  flatShading: true,
  textureScale: 1.8,
  textureOpacity: 0.72,
};

export function createGardenStyleProfile(
  options: GardenStyleProfileOptions,
): GardenStyleProfile {
  const materialRoles = Object.fromEntries(
    (Object.keys(defaultMaterialRoles) as GardenMaterialRole[]).map((role) => [
      role,
      {
        ...defaultMaterialRoleProfile,
        ...defaultMaterialRoles[role],
        ...options.materialRoles?.[role],
      },
    ]),
  ) as Record<GardenMaterialRole, GardenMaterialRoleProfile>;
  return {
    ...options,
    materialRoles,
  };
}

export function styleProfileFor(direction: GardenVisualDirection): GardenStyleProfile {
  return direction.styleProfile ?? createGardenStyleProfile({
    surfacePattern: direction.material?.treatment === "inked-paper"
      ? "paper-hatch"
      : direction.material?.treatment === "miniature-stop-motion"
      ? "miniature-paper-set"
      : direction.material?.treatment === "crochet-yarn"
      ? "braided-yarn"
      : direction.material?.treatment === "clay"
      ? "fingerprint-clay"
      : "natural-grain",
    edgeMode: direction.material?.outlineColor === undefined ? "none" : "ink-outline",
    shadingBands: direction.material?.flatShading === false ? 1 : 2,
    geometryTreatment: direction.material?.treatment === "inked-paper"
      ? "cel-stepped"
      : direction.material?.treatment === "miniature-stop-motion"
      ? "faceted-miniature"
      : direction.material?.treatment === "crochet-yarn"
      ? "rounded-inflated"
      : direction.material?.treatment === "clay"
      ? "moulded-clay"
      : "organic",
    detailDensity: 1,
    motionCadence: {
      framesPerSecond: direction.motion.framesPerSecond ?? 60,
      propJitter: 0,
      inkWobble: 0,
      squashStretch: 0,
    },
    skyAccents: { horizonTint: direction.palette.skyTint, celestialTint: direction.palette.accentTint, strength: 0 },
    waterAccents: { tint: direction.palette.detailTint, opacity: 1, rippleScale: 1 },
    seeds: { texture: 0x51c3d, motion: 0x72f19, geometry: 0xa41e7 },
  });
}

const defaultMaterialRoles: Record<GardenMaterialRole, Partial<GardenMaterialRoleProfile>> = {
  canopy: {},
  trunk: {},
  ground: {},
  grass: {},
  water: { roughness: 0.3, flatShading: false, textureScale: 1.4 },
  pavilion: { roughness: 0.92 },
  path: {},
  rock: {},
  wildlife: { roughness: 0.9, flatShading: false },
  celestial: { roughness: 1, textureOpacity: 0 },
};

export function directionEvidence(direction: GardenVisualDirection): Record<string, unknown> {
  const profile = styleProfileFor(direction);
  return {
    id: direction.id,
    meaning: direction.meaning,
    foliageForm: direction.foliageForm,
    materialTreatment: direction.material?.treatment ?? "natural",
    motionFramesPerSecond: direction.motion.framesPerSecond ?? 60,
    surfacePattern: profile.surfacePattern,
    edgeMode: profile.edgeMode,
    shadingBands: profile.shadingBands,
    geometryTreatment: profile.geometryTreatment,
    detailDensity: profile.detailDensity,
    styleSeeds: profile.seeds,
    groundLayers: direction.composition.groundLayers,
    reducedMotionBehavior: "static-state-with-direct-update",
    bridgeAuthority: "unchanged-garden-state-v1",
  };
}

function mixHex(from: string, to: string, amount: number): string {
  const fromRGB = parseHex(from);
  const toRGB = parseHex(to);
  const channel = (start: number, end: number): string =>
    Math.round(start + (end - start) * amount).toString(16).padStart(2, "0");
  return `#${channel(fromRGB[0], toRGB[0])}${channel(fromRGB[1], toRGB[1])}${channel(fromRGB[2], toRGB[2])}`;
}

function parseHex(value: string): readonly [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`Unsupported visual color: ${value}`);
  return [
    Number.parseInt(value.slice(1, 3), 16),
    Number.parseInt(value.slice(3, 5), 16),
    Number.parseInt(value.slice(5, 7), 16),
  ];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
