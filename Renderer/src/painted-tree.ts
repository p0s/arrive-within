import * as THREE from "three";
import { wetGround } from "./shore";
import { makeDeterministicRandom } from "./seeded";
import type { GardenWorldModel } from "./world-model";
import type { GardenDayPhase } from "./types";

// Paint once at growth/phase changes. All highlights use fixed world directions,
// so turning the garden never moves the light or changes the identity of a leaf.
const pigments = {
  dawn:  ["#193c48", "#45816c", "#e5cf82", "#382f40", "#d78c58"],
  day:   ["#103e41", "#438653", "#dfeb7f", "#372e39", "#be8451"],
  dusk:  ["#162b48", "#38786c", "#ffcf78", "#2a2038", "#db8250"],
  night: ["#101f3a", "#226067", "#9edbca", "#17182f", "#997454"],
} as const satisfies Record<GardenDayPhase, readonly string[]>;

const { cos, sin, PI } = Math;
const up = new THREE.Vector3(0, 1, 0);
const side = new THREE.Vector3(0.834, 0, -0.552);
const light = new THREE.Vector3(-0.84, 0.42, 0.35).normalize();

// Indexed, double-sided brush shapes share one buffer per independently moving part.
class Brush {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  vertex(point: THREE.Vector3, color: THREE.Color): number {
    this.positions.push(point.x, point.y, point.z);
    this.colors.push(color.r, color.g, color.b);
    return this.positions.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  // A bowed strip with tapered ends, four triangles per blade.
  leaf(origin: THREE.Vector3, axis: THREE.Vector3, breadth: THREE.Vector3,
    base: THREE.Color, tip: THREE.Color): void {
    const bend = axis.length() * 0.15;
    const lower = origin.clone().addScaledVector(axis, 0.31).addScaledVector(up, bend);
    const higher = origin.clone().addScaledVector(axis, 0.69).addScaledVector(up, bend * 0.82);
    const mid = base.clone().lerp(tip, 0.46);
    const a = this.vertex(origin, base);
    const b = this.vertex(lower.clone().addScaledVector(breadth, 0.87), mid);
    const c = this.vertex(higher.clone().addScaledVector(breadth, 0.68), tip);
    const d = this.vertex(origin.clone().add(axis), tip);
    const e = this.vertex(higher.addScaledVector(breadth, -0.82), mid);
    const f = this.vertex(lower.sub(breadth), mid.clone().multiplyScalar(0.74));
    this.indices.push(a, b, f, c, d, e);
    this.quad(b, c, e, f);
  }

  pad(p: THREE.Vector3, r: number, angle: number, base: THREE.Color, lit: THREE.Color): void {
    const center = this.vertex(p, base);
    for (let i = 0; i <= 12; i++) {
      const phi = angle + i * (2*PI - 0.47) / 12;
      const q = p.clone().add(new THREE.Vector3(r*cos(phi), 0.009, r*sin(phi)));
      const edge = this.vertex(q, i % 2 === 0 ? lit : lit.clone().multiplyScalar(0.85));
      if (i) this.indices.push(center, edge - 1, edge);
    }
  }

  private uv: number[] = [];

  sprig(p: THREE.Vector3, dx: THREE.Vector3, dy: THREE.Vector3, tile: number,
    shadow: THREE.Color, lit: THREE.Color): void {
    const a = this.vertex(p.clone().sub(dx).sub(dy), shadow);
    const b = this.vertex(p.clone().add(dx).sub(dy), shadow);
    const c = this.vertex(p.clone().add(dx).add(dy), lit);
    const d = this.vertex(p.clone().sub(dx).add(dy), lit);
    const u = (tile % 2) * 0.5;
    const v = tile < 2 ? 0.5 : 0;
    this.uv.push(u, v, u+0.5, v, u+0.5, v+0.5, u, v+0.5);
    this.quad(a, b, c, d);
  }

  // On the first visit the three leaves fill much of the screen. Give each
  // its own curled surface, folded midrib and narrow backlit margin.
  shoot(p: THREE.Vector3, axis: THREE.Vector3, width: THREE.Vector3,
    root: THREE.Color, blade: THREE.Color, edge: THREE.Color): void {
    const segments = 18;
    const columns = [-1, -0.93, -0.08, -0.025, 0.025, 0.08, 0.93, 1];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const taper = Math.pow(sin(PI * t), 0.8) * (1.17 - 0.24 * t);
      const center = p.clone().addScaledVector(axis, t)
        .addScaledVector(up, sin(PI*t) * 0.063 + sin(2*PI*t) * 0.019);
      const tint = root.clone().lerp(blade, Math.pow(t, 0.86));
      for (const [j, u] of columns.entries()) {
        const pos = center.clone().addScaledVector(width, u * taper)
          .addScaledVector(up, taper * (u*u * 0.026 + u * 0.034 * sin(5*t)));
        const rim = Math.abs(u) === 1 ? 0.98 : Math.abs(u) < 0.03 ? 0.97 : u > 0 ? 0.38 : 0;
        const pigment = tint.clone().multiplyScalar(u < -0.03 ? 0.72 : 1).lerp(edge, rim * (0.58 + 0.42*t));
        const v = this.vertex(pos, pigment);
        if (i && j) this.quad(v - columns.length - 1, v - columns.length, v, v - 1);
      }
    }
  }

  mesh(name: string, atlas?: THREE.Texture): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.uv.length) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: atlas ?? null, alphaTest: atlas ? 0.38 : 0,
      vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false,
    }));
    mesh.name = name;
    mesh.castShadow = true;
    return mesh;
  }
}

export function buildPaintedTree(model: GardenWorldModel, atlas?: THREE.Texture): { wood: THREE.Mesh; canopy: THREE.Group } {
  const [dark, middle, bright, bark, rim] = pigments[model.dayPhase];
  const ink = new THREE.Color(dark);
  const green = new THREE.Color(middle);
  const gold = new THREE.Color(bright);
  const timber = new THREE.Color(bark);
  const glint = new THREE.Color(rim);
  const wood = new Brush();
  const foliage = new Brush();
  const seedling = model.foliage.length === 1;
  const bloom = model.features.includes("blossoms");
  const golden = model.alternateFeatures.includes("blossoms");
  const fruit = model.alternateFeatures.includes("sanctuary");
  const fruitPositions: { p: THREE.Vector3; r: number }[] = [];
  const moonlit = model.dayPhase === "night";
  const flowerShadow = new THREE.Color(moonlit ? "#252344" : golden ? "#603243" : "#5a2c4c");
  const flowerBody = new THREE.Color(moonlit ? (golden ? "#d89366" : "#bd7194")
    : golden ? "#ffac37" : "#ff8970");
  const flowerLight = new THREE.Color(moonlit ? (golden ? "#ffda97" : "#ffd1be")
    : golden ? "#fff385" : "#fff0cc");
  if (model.alternateFeatures.includes("warm-light")) green.lerp(glint, 0.22);
  const h = model.trunkHeight;
  const radius = model.trunkRadius * (seedling ? 0.27 : 0.76);
  const low = model.quality.pixelRatioLimit === 1;
  const spine = (t: number): THREE.Vector3 => new THREE.Vector3(0, h * t, 0)
    .addScaledVector(side, h * (0.08 * sin(t * PI * 2) - 0.018 * t))
    .addScaledVector(new THREE.Vector3(0.55, 0, 0.83), 0.027 * h * sin(t * PI));

  function limb(point: (t: number) => THREE.Vector3, width: number, steps: number, sides: number): void {
    let previous = 0;
    let across = side.clone();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = point(t);
      const tangent = point(Math.min(1, t + 0.01)).sub(point(Math.max(0, t - 0.01))).normalize();
      const normal = tangent.clone().cross(across).normalize();
      across = normal.clone().cross(tangent).normalize();
      const r = width * (1 - t * 0.92 + 0.6 * Math.pow(1 - t, 12));
      let start = 0;
      for (let j = 0; j < sides; j++) {
        const a = j * 2 * PI / sides + 0.45 * t;
        const radial = across.clone().multiplyScalar(cos(a)).addScaledVector(normal, sin(a));
        const shade = Math.pow(Math.max(0, light.dot(radial)), 3);
        const color = (seedling ? green : timber).clone().lerp(seedling ? gold : glint, 0.013 + 0.79 * shade);
        const v = wood.vertex(p.clone().addScaledVector(radial, r * (1 + 0.09 * sin(j * 15))), color);
        if (j === 0) start = v;
        if (i > 0) {
          const next = (j + 1) % sides;
          wood.quad(previous + j, previous + next, start + next, v);
        }
      }
      previous = start;
    }
  }

  limb(spine, radius, 16, 12);
  for (const root of model.details.filter(d => d.kind === "roots")) {
    const end = new THREE.Vector3(root.x, -0.055, root.z).multiplyScalar(0.75);
    const curve = new THREE.QuadraticBezierCurve3(spine(0.09),
      end.clone().multiplyScalar(0.28).setY(0.035), end);
    limb(t => curve.getPoint(t), radius * root.scale * 0.42, 6, 6);
  }

  if (seedling) {
    const phase = model.foliage[0]!.rotation;
    for (const [i, sign] of [-1, 1, -1].entries()) {
      const tilt = i === 2 ? 0.25 : 1;
      const axis = side.clone().multiplyScalar(sign * tilt * (i === 0 ? 0.46 : 0.52))
        .addScaledVector(up, 0.17 + i * 0.115);
      const breadth = side.clone().multiplyScalar(-sign * (i === 2 ? 0.085 : 0.065))
        .addScaledVector(up, i === 2 ? 0.025 : 0.14);
      axis.applyAxisAngle(up, 0.22 * sin(phase + i));
      breadth.applyAxisAngle(up, 0.22 * sin(phase + i) + 0.5);
      foliage.shoot(spine(0.65 + i * 0.16), axis, breadth, ink,
        new THREE.Color(moonlit ? "#79dbcb" : i === 2 ? "#ffd76b" : "#a4d744"), gold);
    }
  } else {
    const forks = new Map<number, THREE.CubicBezierCurve3>();
    for (const [index, cluster] of model.foliage.entries()) {
      const random = makeDeterministicRandom(Math.floor(cluster.rotation * 1e6), "crown");
      const center = new THREE.Vector3(cluster.x, cluster.y, cluster.z);
      const size = cluster.scale;
      // A few secondary crowns fill the air between the first limbs.
      if (index >= 10) {
        center.x *= 0.78;
        center.y += size * random.signed(0.33);
        center.z += size * random.signed(0.4);
      }
      if (index > 0) {
        const parent = forks.get(index % 10);
        const origin = parent?.getPoint(0.72) ?? spine(cluster.y / h * (0.53 + 0.10 * (index % 3)));
        const bend = origin.clone().lerp(center, 0.52).addScaledVector(up, parent ? 0 : -0.074 * h);
        bend.z += random.signed(size * 0.48);
        const fork = new THREE.CubicBezierCurve3(origin, bend,
          center.clone().addScaledVector(up, -size * 0.62), center);
        if (index < 10) forks.set(index, fork);
        if (index < 10 && !low) {
          for (const sign of [-1, 1]) {
            const twig = new THREE.QuadraticBezierCurve3(fork.getPoint(sign === 1 ? 0.65 : 0.49),
              center.clone().addScaledVector(side, sign*size*0.43).addScaledVector(up, -size*0.64),
              center.clone().addScaledVector(side, sign*size*0.72));
            limb(t => twig.getPoint(t), radius * 0.078, 5, 4);
          }
        }
        limb(t => fork.getPoint(t), radius * (parent ? 0.11 : index < 6 ? 0.41 : 0.25), 8, 6);
      }
      // Shade the crown as a group of overlapping lobes. Individual sprays
      // pick up the lobe's light, even as the camera moves around the tree.
      const level = Math.min(1, cluster.y / h);
      const sprigs = low ? 34 : model.quality.pixelRatioLimit === 2 ? 78 : 54;
      const flowering = bloom && (!fruit || index % 3 === 0);
      let fruitAnchor: THREE.Vector3 | undefined;
      for (let i = 0; i < sprigs; i++) {
        const angle = i * 2.399963 + cluster.rotation;
        const y = random.signed();
        const horizontal = Math.sqrt(1 - y * y);
        const n = new THREE.Vector3(horizontal * cos(angle), y, horizontal * sin(angle));
        const scale = size * random.range(0.82, 1.16);
        const p = center.clone().add(new THREE.Vector3(n.x * 0.86, y * 0.68, n.z * 0.77).multiplyScalar(scale));
        const shade = THREE.MathUtils.clamp(0.40 + 0.34 * y + 0.28 * n.dot(light)
          + (level - 0.86) * 0.72 + random.signed(0.085), 0, 1);
        if (fruit && !flowering && i < 34 && (!fruitAnchor || p.y - p.z * 0.45 < fruitAnchor.y - fruitAnchor.z * 0.45)) {
          fruitAnchor = p;
        }
        const petal = y + random.signed(0.38) > -0.72 && flowering;
        const base = petal ? flowerShadow : ink;
        const mid = petal ? flowerBody : green;
        const tip = petal ? flowerLight : gold;
        const color = base.clone().lerp(mid, Math.min(1, shade * 1.9))
          .lerp(tip, Math.pow(shade, 2.5));
        const highlight = color.clone().lerp(tip, 0.28 * shade * shade);
        const shadow = base.clone().lerp(color, 0.42 + shade * 0.25);
        // Crossed planes with a fixed azimuth in world space. Give the low
        // tier broader sprays without changing its tree or blossom placement.
        const yaw = random.signed(1.4) + 0.585;
        const slant = random.signed(1.2);
        const width = scale * (low ? 0.52 : 0.42) * random.range(0.72, 1.26);
        const dx = new THREE.Vector3(cos(yaw), 0, -sin(yaw)).multiplyScalar(width);
        const dy = new THREE.Vector3(sin(yaw) * sin(slant), cos(slant), cos(yaw) * sin(slant))
          .multiplyScalar(width * random.range(0.85, 1.16));
        foliage.sprig(p, dx, dy, (petal ? 2 : 0) + i % 2, shadow, highlight);
      }
      if (fruitAnchor) {
        fruitPositions.push({ p: fruitAnchor, r: size * (0.092 + 0.036 * Math.abs(sin(cluster.rotation))) });
      }
    }
  }
  const canopy = new THREE.Group();
  if (fruitPositions.length) {
    const oranges = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: moonlit ? "#f4ad61" : "#ffad3b", toneMapped: false }),
      fruitPositions.length);
    oranges.name = "sanctuary-fruit";
    const matrix = new THREE.Matrix4();
    fruitPositions.forEach(({ p, r }, i) => {
      matrix.makeScale(r, r * 0.94, r);
      matrix.setPosition(p.x, p.y - r, p.z);
      oranges.setMatrixAt(i, matrix);
    });
    canopy.add(oranges);
  }
  canopy.name = "hero-canopy";
  canopy.add(foliage.mesh("leaf-sprays", seedling ? undefined : atlas));
  return { wood: wood.mesh("hero-trunk-roots-and-branches"), canopy };
}

/** Dense in the distance, sparser around the roots and the path. */
export function buildMeadow(
  model: GardenWorldModel,
  breezeTime = new THREE.Uniform(0),
  wet = wetGround(model),
): THREE.Mesh {
  const blades = new Brush();
  const [dark, mid, bright] = pigments[model.dayPhase];
  const shade = new THREE.Color(dark);
  const green = new THREE.Color(mid);
  const light = new THREE.Color(bright);
  const random = makeDeterministicRandom(181, "meadow");
  const density = model.quality.pixelRatioLimit;
  const mature = model.features.includes("undergrowth");
  for (let i = 0; i < 385 * density; i++) {
    const angle = i * 2.399963;
    const far = i % 4 === 0;
    const distance = far ? random.range(5.45, 6.1) : random.range(0.24, 5.45);
    const x = distance * cos(angle);
    const z = distance * sin(angle);
    if (wet(x, z, 0.22)) continue;
    if (model.features.includes("stones") && Math.abs(z - 0.44*x + 0.28) < 0.46) continue;
    const height = far ? random.range(0.15, 0.43) : random.range(0.04, mature ? 0.185 : 0.13);
    const near = Math.hypot(x + 1.1, z) < 2.3;
    const highlight = far ? 0.006 : random.next() ** 3 * (near ? 0.82 : 0.09);
    const tuft = green.clone().lerp(light, highlight).multiplyScalar(random.range(0.49, 1.12));
    for (let j = 0; j < 6; j++) {
      const a = j * 2.399963 + angle;
      const size = height * random.range(0.48, 1.16);
      const p = new THREE.Vector3(x + random.signed(0.13), 0.012, z + random.signed(0.13));
      const axis = new THREE.Vector3(cos(a) * 0.78, 0.87, sin(a) * 0.78).multiplyScalar(size);
      const width = new THREE.Vector3(-sin(a), 0.08, cos(a)).multiplyScalar(size * (far ? 0.14 : 0.105));
      blades.leaf(p, axis, width, shade, tuft);
    }
  }
  const pond = model.details.find(d => d.kind === "pond");
  if (pond) {
    const reeds = model.alternateFeatures.includes("pond");
    const herb = green.clone().lerp(light, 0.16);
    const waterPlants = makeDeterministicRandom(101, "water-plants");
    for (let i = 0; i < 14; i++) {
      const angle = i * 2.4;
      const r = pond.scale * (reeds ? 1.39 : waterPlants.range(0.75, 1.15));
      const p = new THREE.Vector3(pond.x + r * 1.14 * cos(angle), 0.073, pond.z + r * 0.69 * sin(angle));
      if (reeds) {
        for (let j = 0; j < 7; j++) {
          const a = j * 2.4;
          const dir = new THREE.Vector3(cos(a)*0.14, waterPlants.range(0.17, 0.46), sin(a)*0.14);
          blades.leaf(p, dir, new THREE.Vector3(-sin(a)*0.035, 0, cos(a)*0.035), shade, herb);
        }
      } else {
        blades.pad(p, waterPlants.range(0.087, 0.19), angle, green, herb);
      }
    }
  }
  const meadow = blades.mesh("clearing-grass");
  if (model.features.includes("wind") && meadow.material instanceof THREE.MeshBasicMaterial) {
    // Anchor each blade at ground level. The shared clock resets to zero
    // with the canopy and water whenever Reduce Motion is switched on.
    meadow.material.onBeforeCompile = shader => {
      shader.uniforms.breezeTime = breezeTime;
      shader.uniforms.bend = { value: model.alternateFeatures.includes("wind") ? 0.11 : 0.27 };
      shader.vertexShader = "uniform float breezeTime; uniform float bend;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float gust = sin(breezeTime*1.25 + position.x*1.8 + position.z*1.2);
         float sway = gust * (0.65 + 0.35 * sin(2.8*breezeTime + position.z*2.3));
         transformed.x += sway * bend * max(0.0, position.y - 0.012);`,
      );
    };
  }
  meadow.castShadow = false;
  return meadow;
}
