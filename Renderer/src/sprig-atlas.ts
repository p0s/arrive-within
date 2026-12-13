import * as THREE from "three";
import { makeDeterministicRandom } from "./seeded";

// A small cutout atlas shared by every sprig of this tree. Two leaf shapes and
// two blossom sprays. Each tile has a transparent gutter for the mip chain.
export function paintSprigAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const brush = canvas.getContext("2d");
  if (!brush) throw new Error("Could not paint garden foliage.");
  const random = makeDeterministicRandom(7142, "sprig-atlas");
  const tone = (v: number) => `rgb(${v},${v},${v})`;
  for (let tile = 0; tile < 4; tile++) {
    brush.save();
    brush.translate(64 + (tile % 2) * 128, 64 + Math.floor(tile / 2) * 128);
    // Several radiating stems break the outer contour at leaf scale. The
    // vertex colours supply the hue and the large-scale lighting.
    for (let k = 0; k < 8; k++) {
      const angle = k * 2.4 + tile;
      const radius = random.range(28, 43);
      brush.save();
      brush.rotate(angle);
      brush.strokeStyle = "#aaa";
      brush.lineWidth = 1.6;
      brush.beginPath();
      brush.moveTo(0, 5);
      brush.quadraticCurveTo(6, -9, 0, -radius);
      brush.stroke();
      for (let j = 0; j < 5; j++) {
        brush.save();
        const sign = j % 2 === 0 ? -1 : 1;
        brush.translate(2, -radius * (0.18 + 0.19 * j));
        brush.rotate(j === 4 ? 0 : sign * random.range(0.55, 1.25));
        const w = random.range(5, 8);
        const l = random.range(13, 20);
        brush.fillStyle = tone(random.range(135, 255));
        brush.beginPath();
        brush.moveTo(0, 0);
        brush.bezierCurveTo(-w, -0.28*l, -w, -0.62*l, 2, -l);
        brush.quadraticCurveTo(w * 1.8, -0.4*l, 0, 0);
        brush.fill();
        brush.restore();
      }
      brush.restore();
    }
    if (tile >= 2) {
      for (let i = 0; i < 15; i++) {
        const angle = i * 2.4;
        const r = 11 * Math.sqrt(i);
        brush.save();
        brush.translate(r * Math.cos(angle), r * Math.sin(angle));
        const size = random.range(4, 8);
        for (let p = 0; p < 5; p++) {
          brush.rotate(Math.PI * 0.4);
          brush.fillStyle = tone(random.range(203, 255));
          brush.beginPath();
          brush.ellipse(0, -size, size * 0.63, size * 0.92, 0, 0, Math.PI * 2);
          brush.fill();
        }
        brush.restore();
      }
    }
    brush.restore();
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.name = "leaf-and-flower-sprays";
  return atlas;
}
