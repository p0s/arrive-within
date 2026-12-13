import assert from "node:assert/strict";

import sharp from "sharp";

import { normalizeCapturedSurfacePng } from "./captured-surface-png";

async function main(): Promise<void> {
  const highResolution = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 101, g: 151, b: 201 } },
  }).png().toBuffer();
  const first = await normalizeCapturedSurfacePng(highResolution, 2, 2);
  const second = await normalizeCapturedSurfacePng(highResolution, 2, 2);
  const metadata = await sharp(first).metadata();
  const pixels = await sharp(first).raw().toBuffer();
  assert.equal(metadata.width, 2);
  assert.equal(metadata.height, 2);
  assert.equal(metadata.hasAlpha, false);
  assert.deepEqual(second, first);
  assert.ok([...pixels].every((channel) => channel % 2 === 0));

  const targetSize = await sharp({
    create: { width: 2, height: 2, channels: 3, background: { r: 80, g: 120, b: 160 } },
  }).png().toBuffer();
  assert.deepEqual(
    await normalizeCapturedSurfacePng(targetSize, 2, 2),
    await normalizeCapturedSurfacePng(targetSize, 2, 2),
  );

  const translucent = await sharp({
    create: { width: 4, height: 4, channels: 4, background: { r: 101, g: 151, b: 201, alpha: 0.5 } },
  }).png().toBuffer();
  await assert.rejects(normalizeCapturedSurfacePng(translucent, 2, 2), /must be an opaque RGB PNG/);
  await assert.rejects(normalizeCapturedSurfacePng(highResolution, 3, 2), /not an exact 1x or 2x target/);

  process.stdout.write("Captured surface rasterization passed: exact 1x/2x RGB targets; alpha and nonintegral scales rejected.\n");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
