import * as THREE from "three";
import type { GardenWorldModel } from "./world-model";

export const streamCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-5.9, 0.04, 2.92),
  new THREE.Vector3(-4.48, 0.042, 2.56),
  new THREE.Vector3(-3.12, 0.043, 2.86),
  new THREE.Vector3(-1.62, 0.046, 2.34),
  new THREE.Vector3(-0.34, 0.048, 2.53),
  new THREE.Vector3(0.86, 0.049, 1.7),
  new THREE.Vector3(1.82, 0.048, 1.08),
  new THREE.Vector3(2.58, 0.046, 0.28),
  new THREE.Vector3(3.16, 0.044, -0.68),
  new THREE.Vector3(3.58, 0.043, -1.52),
]);
export const streamWidth = (progress: number): number =>
  0.61 + Math.sin(progress * Math.PI) * 0.34 + Math.sin(progress * 8.2 + 0.8) * 0.065;

export function wetGround(model: GardenWorldModel): (x: number, z: number, padding: number) => boolean {
  const pond = model.details.find(d => d.kind === "pond");
  const stream = model.details.find(d => d.kind === "stream");
  // Sample the same curve, rotation and width as the water ribbon. A small
  // overlap at each station covers the space between neighboring samples.
  const stations = stream ? streamCurve.getPoints(64).map((p, i) => {
    p.applyAxisAngle(THREE.Object3D.DEFAULT_UP, stream.rotation * 0.18);
    return { x: p.x, z: p.z, width: 0.36 * streamWidth(i / 64) + 0.035 };
  }) : [];
  return (x, z, padding) => {
    if (pond) {
      const r = 1.45 * pond.scale * 1.073;
      const u = (x - pond.x) / (r * 1.18 + padding);
      const v = (z - pond.z) / (r * 0.76 + padding);
      if (u*u + v*v <= 1) return true;
    }
    return stations.some(p => (x-p.x)**2 + (z-p.z)**2 < (p.width + padding)**2);
  };
}
