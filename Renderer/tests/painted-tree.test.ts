import { describe, expect, it } from "vitest";
import * as THREE from "three";
import fixture from "../../Shared/fixtures/garden-state-day-2.json";
import { buildMeadow, buildPaintedTree } from "../src/painted-tree";
import { streamCurve, wetGround } from "../src/shore";
import { deriveWorldModel } from "../src/world-model";
import { validateGardenState } from "../src/validation";
import type { GardenState } from "../src/types";

const state = validateGardenState(fixture);
const mature: GardenState = {
  ...state, journeyDay: 30, highestMilestone: 15, microGrowthOrdinal: 1600,
  qualifyingSessionCount: 1600, totalQualifyingSeconds: 480000,
};

function meshes(input: GardenState) {
  const model = deriveWorldModel(input);
  const { wood, canopy } = buildPaintedTree(model);
  const leaves = canopy.getObjectByName("leaf-sprays");
  if (!(leaves instanceof THREE.Mesh)) throw new Error("Missing canopy");
  return [wood, leaves, buildMeadow(model)].map(mesh => mesh.geometry as THREE.BufferGeometry);
}

describe("Twilight tree and meadow", () => {
  it("keeps growth identical across light changes while repainting the leaves", () => {
    const a = meshes({ ...state, localDayPhase: "dusk" });
    const b = meshes({ ...state, localDayPhase: "day" });
    for (const [i, part] of a.entries()) {
      expect(part.getAttribute("position").array).toEqual(b[i]!.getAttribute("position").array);
      expect(part.getAttribute("color").array).not.toEqual(b[i]!.getAttribute("color").array);
    }
  });

  it("renders a distinct shoot before the first practice", () => {
    const seed = meshes({ ...state, highestMilestone: 0, journeyDay: 0,
      microGrowthOrdinal: 0, qualifyingSessionCount: 0, totalQualifyingSeconds: 0 });
    expect(seed[1]!.index!.count).toBeGreaterThan(0);
    // The shoot uses curled surfaces, while the young tree uses textured
    // sprigs. Compare their height above ground, independent of tessellation.
    const sapling = meshes(state)[1]!;
    sapling.computeBoundingBox();
    seed[1]!.computeBoundingBox();
    expect(seed[1]!.boundingBox!.max.y).toBeLessThan(sapling.boundingBox!.max.y);
    expect(seed[1]!.boundingBox!.min.x).toBeLessThan(0);
    expect(seed[1]!.boundingBox!.max.x).toBeGreaterThan(0);
  });

  it("shows earned petals in both quality extremes without changing the tree when a tint is selected", () => {
    for (const qualityHint of ["low", "high"] as const) {
      const bloomState = { ...mature, qualityHint, journeyDay: 18, highestMilestone: 9 };
      const [wood, leaves] = meshes(bloomState);
      const [sameWood, gold] = meshes({ ...bloomState, activeCustomization: { "9": "m09-b" } });
      const [, green] = meshes({ ...bloomState, journeyDay: 17, highestMilestone: 8,
        activeCustomization: { "9": "m09-b" } });
      expect(wood!.getAttribute("position").array).toEqual(sameWood!.getAttribute("position").array);
      expect(leaves!.getAttribute("position").array).toEqual(gold!.getAttribute("position").array);
      expect(leaves!.getAttribute("color").array).not.toEqual(gold!.getAttribute("color").array);
      // Flower tiles occupy the bottom half of the atlas.
      const tiles = (g: THREE.BufferGeometry) => {
        const uv = g.getAttribute("uv");
        expect(uv.count).toBe(g.getAttribute("position").count);
        return Array.from({ length: uv.count / 4 }, (_, i) => uv.getY(i * 4));
      };
      expect(tiles(green!).every(v => v === 0.5)).toBe(true);
      expect(tiles(leaves!)).toContain(0);
      expect(tiles(gold!)).toEqual(tiles(leaves!));
    }
  });

  it("only attaches fruit to the alternate mature sanctuary", () => {
    const harvest = { ...mature, activeCustomization: { "15": "m15-b" } };
    const fruit = (state: GardenState) =>
      buildPaintedTree(deriveWorldModel(state)).canopy.getObjectByName("sanctuary-fruit");
    expect(fruit({ ...harvest, highestMilestone: 14, journeyDay: 29 })).toBeUndefined();
    expect(fruit(mature)).toBeUndefined();
    expect(fruit(harvest)).toBeInstanceOf(THREE.InstancedMesh);
  });

  it("keeps land plants out of the stream and the lanterns on dry ground", () => {
    const initial = wetGround(deriveWorldModel(state));
    for (const center of streamCurve.points) expect(initial(center.x, center.z, 0)).toBe(false);
    for (const gardenSeed of [1, 283641, 424242, 921837]) {
      const model = deriveWorldModel({ ...mature, gardenSeed });
      const wet = wetGround(model);
      for (const center of streamCurve.points) expect(wet(center.x, center.z, 0)).toBe(true);
      for (const p of model.details.filter(d => d.kind === "warm-light")) {
        expect(wet(p.x, p.z, 0.2)).toBe(false);
      }
    }
  });

  it("bounds geometry even for long histories and reduces detail before dropping branches", () => {
    const counts = (["low", "balanced", "high"] as const).map(qualityHint => {
      const parts = meshes({ ...mature, qualityHint });
      for (const part of parts) {
        part.computeBoundingSphere();
        expect(Number.isFinite(part.boundingSphere!.radius)).toBe(true);
        expect(part.getAttribute("position").count).toBe(part.getAttribute("color").count);
        expect(part.index!.array.every(i => i < part.getAttribute("position").count)).toBe(true);
      }
      return parts.reduce((sum, part) => sum + part.index!.count / 3, 0);
    });
    expect(counts[0]).toBeLessThan(counts[1]!);
    expect(counts[1]).toBeLessThan(counts[2]!);
    expect(counts[2]).toBeLessThan(51000);
  });
});
