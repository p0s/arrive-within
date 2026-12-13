import * as THREE from "three";
import type { GardenStyleMaterialFactory } from "./style-material";
import type { GardenGroundAnimal, GardenWorldModel } from "./world-model";

// Shape the silhouette in profile (+X is the nose). The changing centres of
// the horizontal sections give the back, shoulders and jaw a continuous curve.
type Section = [x: number, y: number, z: number, rx: number, rz: number];
type Pigment = (t: number, front: number, side: number) => THREE.Color;

// Only one ear moves. Keep its contiguous vertex range instead of allocating
// a floating-point morph texture for every vertex of each animal.
class HareGeometry extends THREE.BufferGeometry {
  private readonly vertices: THREE.Float32BufferAttribute;
  private readonly rest: Float32Array;
  private weight = 0;

  constructor(positions: number[], private readonly start: number, private readonly delta: number[]) {
    super();
    this.vertices = new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.setAttribute("position", this.vertices);
    this.rest = new Float32Array(positions.slice(start, start + delta.length));
    this.computeBoundingSphere();
    const point = new THREE.Vector3();
    for (let i = 0; i < delta.length; i += 3) {
      point.set(this.rest[i]! + delta[i]!, this.rest[i + 1]! + delta[i + 1]!, this.rest[i + 2]!);
      this.boundingSphere!.expandByPoint(point);
    }
  }

  poseEar(amount: number): void {
    const weight = amount < 0.0001 ? 0 : amount;
    if (this.weight === weight) return;
    this.weight = weight;
    for (let i = 0; i < this.delta.length; i++) {
      this.vertices.array[this.start + i] = this.rest[i]! + weight * this.delta[i]!;
    }
    this.vertices.clearUpdateRanges();
    this.vertices.addUpdateRange(this.start, this.delta.length);
    this.vertices.needsUpdate = true;
  }
}

function hareGeometry(animal: GardenGroundAnimal, model: GardenWorldModel): HareGeometry {
  const seated = animal.pose === "seated";
  const moonlit = model.dayPhase === "night";
  const ink = new THREE.Color(moonlit ? "#352b45" : "#513039");
  const shade = new THREE.Color(moonlit ? "#403958" : "#704442");
  const coat = new THREE.Color(moonlit ? "#928aa9" : seated ? "#d39d6d" : "#bc8160")
    .lerp(new THREE.Color(animal.color), 0.18);
  const light = new THREE.Color(moonlit ? "#e1c8c8" : "#ffdb9e");
  const cream = new THREE.Color(moonlit ? "#d7d2dc" : "#fff1d2");
  const rose = new THREE.Color(moonlit ? "#b57387" : "#e88378");
  const eye = new THREE.Color("#241728");
  const positions: number[] = [], colors: number[] = [], twitch: number[] = [], indices: number[] = [];
  let earStart = 0;
  const segments = model.quality.pixelRatioLimit === 1 ? 8 : 12;

  function surface(sections: Section[], pigment: Pigment, mobileEar = false, sides = segments) {
    const root = sections[0]!;
    if (mobileEar) earStart = positions.length;
    for (const [i, [x, y, z, rx, rz]] of sections.entries()) {
      const start = positions.length / 3;
      const t = i / (sections.length - 1);
      for (let j = 0; j < sides; j++) {
        const angle = j * 2 * Math.PI / sides;
        const front = Math.cos(angle), side = Math.sin(angle);
        const px = x + front * rx;
        positions.push(px, y, z + side * rz);
        pigment(t, front, side).toArray(colors, colors.length);
        // A small swivel about the ear base. The muzzle and paws stay still.
        if (mobileEar) twitch.push((root[1] - y) * 0.24, (px - root[0]) * 0.24, 0);
        if (!i) continue;
        const a = start + j, b = start + (j + 1) % sides;
        if (i > 1) indices.push(a - sides, a, b - sides);
        if (i < sections.length - 1) indices.push(b - sides, a, b);
      }
    }
  }

  function oval(x: number, y: number, z: number, rx: number, ry: number, rz: number,
    bottom: THREE.Color, top: THREE.Color, sides = 8) {
    const sections: Section[] = [];
    // Eyes, nose and catchlights occupy just a few pixels at phone scale.
    const bands = ry < 0.06 ? 4 : 5;
    for (let i = 0; i <= bands; i++) {
      const a = Math.PI * i / bands;
      sections.push([x, y - Math.cos(a) * ry, z, rx * Math.sin(a), rz * Math.sin(a)]);
    }
    surface(sections, t => bottom.clone().lerp(top, t * t), false, sides);
  }

  // A high round haunch with a pale bib continuing up the neck.
  surface(seated ? [
    [-0.14, 0.03, 0, 0, 0], [-0.13, 0.07, 0, 0.31, 0.19],
    [-0.12, 0.18, 0, 0.39, 0.26], [-0.1, 0.32, 0, 0.39, 0.28],
    [-0.06, 0.46, 0, 0.34, 0.25], [0.03, 0.60, 0, 0.26, 0.20],
    [0.1, 0.74, 0, 0.18, 0.16], [0.12, 0.87, 0, 0, 0],
  ] : [
    [-0.12, 0.06, 0, 0, 0], [-0.12, 0.10, 0, 0.38, 0.19],
    [-0.10, 0.21, 0, 0.48, 0.25], [-0.09, 0.33, 0, 0.50, 0.27],
    [-0.11, 0.44, 0, 0.43, 0.24], [-0.18, 0.53, 0, 0.31, 0.18],
    [-0.24, 0.58, 0, 0.17, 0.12], [-0.25, 0.60, 0, 0, 0],
  ], (t, front) => shade.clone().lerp(coat, Math.min(1, 1.18 * t * t + 0.30 * t))
    .lerp(light, Math.max(0, t - 0.68) * 2.6)
    .lerp(cream, Math.max(0, front) ** 5 * 0.87));
  const hip = seated ? -0.24 : -0.32;
  oval(hip - 0.32, 0.26, 0, 0.125, 0.12, 0.122, coat, cream);
  for (const s of [-1, 1]) {
    oval(hip, 0.245, s * 0.145, 0.264, 0.232, 0.16, shade, coat.clone().lerp(light, 0.26), segments);
    oval(hip + 0.12, 0.066, s * 0.173, 0.20, 0.066, 0.1, shade, cream);
    const paw = (seated ? 0.22 : 0.31) + s * 0.035;
    oval(paw - 0.046, 0.21, s * 0.103, 0.088, 0.19, 0.08, coat, cream);
    oval(paw + 0.03, 0.055, s * 0.108, 0.127, 0.055, 0.082, shade, cream);
  }

  const x = seated ? 0.19 : 0.43;
  const y = seated ? 0.805 : 0.302;
  surface([
    [x, y - 0.205, 0, 0, 0], [x + 0.035, y - 0.17, 0, 0.18, 0.14],
    [x + 0.025, y - 0.095, 0, 0.254, 0.207], [x, y, 0, 0.246, 0.212],
    [x - 0.015, y + 0.1, 0, 0.206, 0.184], [x - 0.04, y + 0.177, 0, 0.136, 0.135],
    [x - 0.045, y + 0.205, 0, 0, 0],
  ], (t, front) => shade.clone().lerp(coat, Math.min(1, 1.64 * t))
    .lerp(cream, THREE.MathUtils.clamp((0.43 - t) * 5, 0, 1) * Math.max(0, front))
    .lerp(light, Math.max(0, t - 0.62) * 2.4));
  const muzzle = y - (seated ? 0.066 : 0.128);
  oval(x + 0.19, muzzle, 0, 0.124, 0.11, 0.146, coat, cream);
  oval(x + 0.295, muzzle + 0.02, 0, 0.031, 0.029, 0.046, eye, ink);
  for (const s of [-1, 1]) {
    oval(x + 0.108, y + 0.014, s * 0.179, 0.051, 0.054, 0.031, eye, eye);
    oval(x + 0.12, y + 0.035, s * 0.206, 0.015, 0.015, 0.011, cream, cream, 6);
    // Offset the two ears in profile as well as in depth, so the gap reads
    // from the default camera and remains natural while orbiting.
    const length = seated ? (s > 0 ? 0.59 : 0.53) : (s > 0 ? 0.445 : 0.51);
    const rake = seated ? (s > 0 ? 0.055 : -0.32) : (s > 0 ? -0.47 : -0.125);
    const widths = [0, 0.056, 0.073, 0.082, 0.08, 0.06, 0.036, 0];
    surface(widths.map((w, i): Section => {
      const t = i / (widths.length - 1);
      return [x - 0.055 + rake * t, y + 0.115 + t*length, s*(0.073 + 0.048 * t),
        w*(seated ? 1 : 1.22), w * 0.63];
    }), (t, front, side) => {
      if (t > 0.81) return ink;
      const outer = coat.clone().lerp(light, 0.67);
      const inner = Math.max(0, 0.45*front + 0.89*s*side);
      return outer.lerp(rose, t < 0.21 || t > 0.77 ? 0 : inner ** 2);
    }, seated ? s === -1 : s === 1);
  }

  const geometry = new HareGeometry(positions, earStart, twitch);
  geometry.setIndex(indices);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A complete hare, including its animated ear, costs one draw in Twilight.
export function buildGroundWildlife(model: GardenWorldModel, styles: GardenStyleMaterialFactory): THREE.Group {
  const group = new THREE.Group();
  group.name = "space-iii-grass-wildlife";
  if (!model.groundAnimals.length) return group;
  const material = styles.direction.id === "twilight-refuge"
    ? new THREE.MeshBasicMaterial({ toneMapped: false, fog: false })
    : styles.standard("wildlife");
  material.vertexColors = true;
  for (const animal of model.groundAnimals) {
    const mesh = new THREE.Mesh(hareGeometry(animal, model), material);
    mesh.name = "hare-" + animal.pose;
    mesh.castShadow = true;
    mesh.position.set(animal.x, 0.013, animal.z);
    mesh.rotation.y = animal.rotation;
    mesh.scale.setScalar(animal.scale);
    if (styles.hasInkOutline()) {
      const outline = new THREE.Mesh(mesh.geometry, styles.outline("wildlife"));
      outline.scale.setScalar(1.035);
      mesh.add(outline);
    }
    group.add(mesh);
  }
  return group;
}

export function poseGroundWildlife(group: THREE.Group, now?: number): void {
  for (const hare of group.children) {
    if (!(hare instanceof THREE.Mesh) || !(hare.geometry instanceof HareGeometry)) continue;
    const time = (now ?? 0) * 0.001 + hare.rotation.y * 3;
    const breath = now === undefined ? 0 : Math.sin(time * 1.45) * 0.013;
    hare.scale.y = hare.scale.x * (1 + breath);
    // One small ear flick between long periods of rest.
    hare.geometry.poseEar(now === undefined ? 0 : Math.max(0, Math.cos(time * 0.52)) ** 70);
  }
}
