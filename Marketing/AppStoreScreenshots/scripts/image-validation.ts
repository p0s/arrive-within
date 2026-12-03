import { readFile } from "node:fs/promises";
import sharp from "sharp";

export type RenderedScreenshotContent = {
  status: "pass" | "fail";
  channelStandardDeviations: [number, number, number];
  entropy: number;
  sharpness: number;
  errors: string[];
};

export type ImageValidation = {
  file: string;
  status: "pass" | "fail";
  width?: number;
  height?: number;
  format?: "png";
  colorType?: number;
  opaqueRgb?: boolean;
  renderContent?: RenderedScreenshotContent;
  errors: string[];
};

export async function validateRenderedScreenshotContent(file: string): Promise<RenderedScreenshotContent> {
  try {
    const { channels, entropy, sharpness } = await sharp(file).stats();
    const measuredChannelStandardDeviations = channels.slice(0, 3).map((channel) => channel.stdev) as [number, number, number];
    const errors: string[] = [];
    if (channels.length !== 3 || !measuredChannelStandardDeviations.every(Number.isFinite)) {
      errors.push("rendered screenshot must contain exactly three readable RGB channels");
    }
    if (measuredChannelStandardDeviations.some((deviation) => deviation <= 2)) {
      errors.push("rendered screenshot is visually empty or lacks RGB detail");
    }
    if (!Number.isFinite(entropy) || entropy <= 0.5) {
      errors.push("rendered screenshot has insufficient pixel entropy");
    }
    if (!Number.isFinite(sharpness) || sharpness <= 0.25) {
      errors.push("rendered screenshot has insufficient edge detail");
    }
    return {
      status: errors.length === 0 ? "pass" : "fail",
      channelStandardDeviations: measuredChannelStandardDeviations.map((value) => Number(value.toFixed(6))) as [number, number, number],
      entropy: Number(entropy.toFixed(6)),
      sharpness: Number(sharpness.toFixed(6)),
      errors,
    };
  } catch (error) {
    return {
      status: "fail",
      channelStandardDeviations: [0, 0, 0],
      entropy: 0,
      sharpness: 0,
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}

export function assertUniqueSlideImages(
  items: readonly { filename: string; sha256: string }[],
  context: string,
): void {
  const seen = new Map<string, string>();
  for (const item of items) {
    const prior = seen.get(item.sha256);
    if (prior) throw new Error(`${context}/${item.filename}: duplicate slide pixels match ${prior}`);
    seen.set(item.sha256, item.filename);
  }
}

export async function validateOpaqueRgbPng(
  file: string,
  expectedWidth?: number,
  expectedHeight?: number,
): Promise<ImageValidation> {
  const errors: string[] = [];
  try {
    const data = await readFile(file);
    if (data.length < 33 || data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("not a readable PNG");
    }
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    const colorType = data.readUInt8(25);
    const hasTransparencyChunk = data.includes(Buffer.from("tRNS"));
    const opaqueRgb = colorType === 2 && !hasTransparencyChunk;
    if (expectedWidth !== undefined && width !== expectedWidth) errors.push(`width ${width}; expected ${expectedWidth}`);
    if (expectedHeight !== undefined && height !== expectedHeight) errors.push(`height ${height}; expected ${expectedHeight}`);
    if (!opaqueRgb) errors.push(`PNG must be opaque RGB color type 2; found color type ${colorType}${hasTransparencyChunk ? " with tRNS" : ""}`);
    return { file, status: errors.length ? "fail" : "pass", width, height, format: "png", colorType, opaqueRgb, errors };
  } catch (error) {
    return { file, status: "fail", errors: [error instanceof Error ? error.message : String(error)] };
  }
}

export function validationText(results: ImageValidation[]): string {
  return results
    .map((result) => {
      const size = result.width && result.height ? `${result.width}x${result.height}` : "unknown-size";
      const details = result.errors.length ? ` - ${result.errors.join("; ")}` : "";
      return `${result.status.toUpperCase()} ${size} ${result.opaqueRgb ? "opaque-rgb" : "invalid-color"} ${result.file}${details}`;
    })
    .join("\n");
}
