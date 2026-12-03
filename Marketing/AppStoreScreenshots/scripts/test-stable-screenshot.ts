import assert from "node:assert/strict";

import { captureStableScreenshot } from "./stable-screenshot";

async function main(): Promise<void> {
  const transient = Buffer.from("transient-raster");
  const stable = Buffer.from("settled-raster");
  const frames = [transient, transient, Buffer.from("one-off-compositor-frame"), stable, stable, stable, stable];
  let captures = 0;
  let paintWaits = 0;
  const result = await captureStableScreenshot(
    async () => frames[captures++]!,
    async () => { paintWaits += 1; },
  );
  assert.deepEqual(result.image, stable);
  assert.equal(result.attempts, 7);
  assert.equal(captures, 7);
  assert.equal(paintWaits, 6);

  let alternatingIndex = 0;
  const alternating = [transient, stable];
  await assert.rejects(
    captureStableScreenshot(
      async () => alternating[alternatingIndex++ % alternating.length]!,
      async () => {},
    ),
    /did not produce 4 consecutive identical frames within 12 captures/,
  );
  assert.equal(alternatingIndex, 12);

  process.stdout.write("Stable screenshot readiness passed: transient frame skipped; unstable sequence rejected.\n");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
