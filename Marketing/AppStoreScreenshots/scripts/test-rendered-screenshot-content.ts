import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";

import { assertUniqueSlideImages, validateRenderedScreenshotContent } from "./image-validation";

async function main(): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "arrive-screenshot-content-"));
  try {
    const blank = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 242, g: 240, b: 236 } },
    }).png().toBuffer();
    const pixels = Buffer.alloc(64 * 64 * 3);
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const darkShape = (x >= 12 && x <= 48 && y >= 12 && y <= 28)
          || (x >= 22 && x <= 42 && y >= 29 && y <= 52);
        const index = (y * 64 + x) * 3;
        pixels[index] = darkShape ? 10 : 242;
        pixels[index + 1] = darkShape ? 35 : 240;
        pixels[index + 2] = darkShape ? 27 : 236;
      }
    }
    const rendered = await sharp(pixels, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
    const blankPath = path.join(directory, "blank.png");
    const renderedPath = path.join(directory, "rendered.png");
    await Promise.all([writeFile(blankPath, blank), writeFile(renderedPath, rendered)]);

    const blankCheck = await validateRenderedScreenshotContent(blankPath);
    assert.equal(blankCheck.status, "fail");
    assert.match(blankCheck.errors.join("; "), /visually empty/);

    const renderedCheck = await validateRenderedScreenshotContent(renderedPath);
    assert.equal(renderedCheck.status, "pass", renderedCheck.errors.join("; "));
    assert.equal(renderedCheck.entropy, Number(renderedCheck.entropy.toFixed(6)));
    assert.equal(renderedCheck.sharpness, Number(renderedCheck.sharpness.toFixed(6)));
    assert.ok(renderedCheck.channelStandardDeviations.every((value) => value === Number(value.toFixed(6))));
    assertUniqueSlideImages([
      { filename: "01.png", sha256: "first" },
      { filename: "02.png", sha256: "second" },
    ], "en-US/iphone-6.9");
    assert.throws(
      () => assertUniqueSlideImages([
        { filename: "01.png", sha256: "same" },
        { filename: "02.png", sha256: "same" },
      ], "en-US/iphone-6.9"),
      /duplicate slide pixels match 01.png/,
    );

    process.stdout.write("Rendered screenshot content passed: blank and duplicate slides rejected; visible RGB content accepted.\n");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
