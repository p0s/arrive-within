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
      expect(g.morphAttributes.position).toBeUndefined();
      expect(g.boundingSphere).not.toBeNull();
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeCloseTo(0);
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
      const position = h.geometry.getAttribute("position") as THREE.BufferAttribute;
      const rest = position.array.slice();
      poseGroundWildlife(pair, atFlick);
      const range = position.updateRanges[0]!;
      expect(range.count).toBe(8 * 12 * 3);
      expect(position.array).not.toEqual(rest);
      for (let i = 0; i < position.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(position, i);
        expect(h.geometry.boundingSphere.containsPoint(point)).toBe(true);
        if (i * 3 < range.start || i * 3 >= range.start + range.count) {
          expect(point.toArray()).toEqual(Array.from(rest.slice(i * 3, i * 3 + 3)));
        }
      }
      expect(h.scale.y).not.toBe(scale.y);
      expect(h.position).toEqual(anchor);
      poseGroundWildlife(pair);
      expect(position.array).toEqual(rest);
      const settledVersion = position.version;
      poseGroundWildlife(pair);
      expect(position.version).toBe(settledVersion);
      expect(h.scale).toEqual(scale);
      expect(h.position).toEqual(anchor);
    }
  });
});
