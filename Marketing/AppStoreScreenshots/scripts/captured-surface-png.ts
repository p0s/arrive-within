import sharp from "sharp";

import { normalizeOpaqueRgbPng } from "./deterministic-png";

export async function normalizeCapturedSurfacePng(data: Buffer, width: number, height: number): Promise<Buffer> {
  const metadata = await sharp(data).metadata();
  if (
    metadata.format !== "png"
    || metadata.hasAlpha !== false
    || !metadata.width
    || !metadata.height
  ) {
    throw new Error("captured Chromium surface must be an opaque RGB PNG");
  }

  const scaleX = metadata.width / width;
  const scaleY = metadata.height / height;
  if (scaleX !== scaleY || !Number.isInteger(scaleX) || (scaleX !== 1 && scaleX !== 2)) {
    throw new Error(`captured Chromium surface scale ${scaleX}x${scaleY} is not an exact 1x or 2x target`);
  }

  const target = scaleX === 1
    ? data
    : await sharp(data)
      .resize(width, height, { fit: "fill", kernel: "lanczos3", fastShrinkOnLoad: false })
      .png()
      .toBuffer();
  const targetMetadata = await sharp(target).metadata();
  if (
    targetMetadata.width !== width
    || targetMetadata.height !== height
    || targetMetadata.hasAlpha !== false
  ) {
    throw new Error("resampled Chromium surface did not produce the opaque target canvas");
  }

  return normalizeOpaqueRgbPng(target);
}
