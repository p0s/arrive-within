import * as THREE from "three";
import { describe, expect, it } from "vitest";
import fixture from "../../Shared/fixtures/garden-state-day-2.json";
import { buildGroundWildlife, poseGroundWildlife } from "../src/hares";
import { wetGround } from "../src/shore";
import { GardenStyleMaterialFactory } from "../src/style-material";
import { validateGardenState } from "../src/validation";
import { twilightRefuge } from "../src/visual-directions/twilight-refuge";
import { deriveWorldModel } from "../src/world-model";

const state = validateGardenState(fixture);

function hares(quality: "low" | "high", day = 30) {
  const model = deriveWorldModel({
    ...state, journeyDay: day, highestMilestone: Math.floor(day / 2), qualityHint: quality,
  });
  const styles = new GardenStyleMaterialFactory(twilightRefuge, new THREE.Group(), quality);
  return buildGroundWildlife(model, styles);
}

describe("Sanctuary hares", () => {
  it("adds one complete silhouette per hare only at the sanctuary milestone", () => {
    expect(hares("high", 29).children).toHaveLength(0);
    expect(hares("low").children.map(h => h.name)).toEqual(["hare-seated"]);
    const pair = hares("high");
    expect(pair.children.map(h => h.name)).toEqual(["hare-seated", "hare-grazing"]);
    for (const h of pair.children) {
      if (!(h instanceof THREE.Mesh)) throw new Error("Missing hare mesh");
      const g: THREE.BufferGeometry = h.geometry;
      const p = g.getAttribute("position");
      expect(g.getAttribute("color").count).toBe(p.count);
      expect(g.index!.array.every(i => i < p.count)).toBe(true);
      expect(g.index!.count / 3).toBeLessThan(1500);
      // Bounding boxes expand by the full relative morph range, even
      // though the vertices near the ground never move with the ear.
      const ear = g.morphAttributes.position![0]!;
      expect(ear.count).toBe(p.count);
      for (const amount of [0, 1]) {
        let lowest = Infinity;
        for (let i = 0; i < p.count; i++) {
          lowest = Math.min(lowest, p.getY(i) + amount * ear.getY(i));
        }
        expect(lowest).toBeCloseTo(0);
      }
    }
  });

  it("keeps both profiles facing inward on dry land across seeds", () => {
    const right = new THREE.Vector3(Math.cos(0.585), 0, -Math.sin(0.585));
    for (const gardenSeed of [1, 27, 3141, 283641, 424242, 921837]) {
      const model = deriveWorldModel({
        ...state, gardenSeed, journeyDay: 30, highestMilestone: 15, qualityHint: "high",
      });
      const wet = wetGround(model);
      for (const h of model.groundAnimals) {
        expect(wet(h.x, h.z, 0.29)).toBe(false);
        const facing = new THREE.Vector3(Math.cos(h.rotation), 0, -Math.sin(h.rotation));
        const side = Math.sign(right.dot(new THREE.Vector3(h.x, 0, h.z)));
        expect(side * right.dot(facing)).toBeLessThan(-0.85);
      }
    }
  });

  it("settles breathing and ear motion without displacing the paws", () => {
    const pair = hares("high");
    for (const h of pair.children) {
      if (!(h instanceof THREE.Mesh)) throw new Error("Missing hare mesh");
      const scale = h.scale.clone();
      const anchor = h.position.clone();
      const atFlick = (2 * Math.PI / 0.52 - h.rotation.y * 3) * 1000;
      poseGroundWildlife(pair, atFlick);
      expect(h.morphTargetInfluences![0]).toBeCloseTo(1);
      expect(h.scale.y).not.toBe(scale.y);
      expect(h.position).toEqual(anchor);
      poseGroundWildlife(pair);
      expect(h.morphTargetInfluences![0]).toBe(0);
      expect(h.scale).toEqual(scale);
      expect(h.position).toEqual(anchor);
    }
  });
});
