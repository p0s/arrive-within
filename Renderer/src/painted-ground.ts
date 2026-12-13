import * as THREE from "three";
import { makeDeterministicRandom } from "./seeded";
import type { GardenWorldModel } from "./world-model";

// One illustration mapped to the entire clearing. The cylinder cap's U follows
// world Z and V follows X. Keep the light and petal carpet fixed when orbiting.
export function paintClearing(model: GardenWorldModel, radius: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  const quality = model.quality.pixelRatioLimit;
  const size = quality === 1 ? 256 : 512;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Garden ground texture context is unavailable.");
  const rng = makeDeterministicRandom(3149, "meadow-paint");
  const [edge, moss, mossLight, glow, distance] = ({
    dawn:  ["#152942", "#245450", "#8a9e64", "#ffe5a6", "#627379"],
    day:   ["#133f43", "#378660", "#a6c961", "#ffe78f", "#74aca0"],
    dusk:  ["#101f36", "#1b4849", "#78824c", "#ffc36c", "#565774"],
    night: ["#0a1329", "#112e42", "#24606b", "#9ac5e2", "#374565"],
  } as const)[model.dayPhase];
  const unit = size / (2 * radius);
  ctx.setTransform(0, -unit, unit, 0, size / 2, size / 2);
  ctx.fillStyle = edge;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);

  const wash = (x: number, z: number, width: number, height: number, color: string, opacity: number) => {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-0.48);
    ctx.scale(width, height);
    const paint = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    paint.addColorStop(0, color);
    paint.addColorStop(1, color + "00");
    ctx.fillStyle = paint;
    ctx.globalAlpha = opacity;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };

  wash(-0.5, -0.8, 8.8, 7.2, moss, 1);
  wash(-2.8, -5, 12, 3.9, distance, 0.88);
  wash(-1.2, -0.6, 5, 3.2, mossLight, 1);
  wash(2.8, 1.7, 2.3, 1.2, mossLight, 0.52);
  const young = model.trunkHeight < 1.6;
  wash(-0.7, 0, young ? 1.95 : 3.4, young ? 0.82 : 1.52, glow, young ? 0.37 : 0.6);
  for (let i = 0; i < 340; i++) {
    const x = rng.signed(radius);
    const z = rng.signed(radius);
    wash(x, z, rng.range(0.25, 1.1), rng.range(0.055, 0.4), i%3 === 0 ? mossLight : edge, 0.22);
  }
  for (const detail of model.details) {
    if (detail.kind === "warm-light") wash(detail.x, detail.z, 0.95, 0.7, "#ffb153", 0.5);
    if (detail.kind === "stones") wash(detail.x, detail.z, 0.52, 0.34, edge, 0.82);
  }
  wash(0.05, 0, 3.6 * model.trunkRadius, 2.4 * model.trunkRadius, edge, 1);
  for (const hare of model.groundAnimals) {
    wash(hare.x, hare.z, hare.scale * 0.94, hare.scale * 0.44, "#151023", 0.94);
  }
  // Ground flecks carry the shape of the meadow down to grazing angles.
  for (let i = 0; i < size * 12; i++) {
    ctx.globalAlpha = rng.range(0.05, 0.22);
    ctx.fillStyle = i%3 === 0 ? edge : i%4 === 0 ? glow : mossLight;
    ctx.fillRect(rng.signed(radius), rng.signed(radius), rng.range(0.02, 0.14), rng.range(0.02, 0.055));
  }
  const bloom = model.details.find(d => d.kind === "blossoms");
  if (bloom) {
    for (let i = 0; i < size; i++) {
      ctx.fillStyle = i%3 === 0 ? "#fff1d7" : bloom.color;
      ctx.globalAlpha = rng.range(0.28, 0.92);
      const a = rng.next()*Math.PI*2;
      const r = rng.range(0.35, 2.9);
      ctx.beginPath();
      ctx.ellipse(r*Math.cos(a), r*Math.sin(a), rng.range(0.024, 0.068), 0.022, a*17, 0, Math.PI*2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}
