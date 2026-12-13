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

  // A transient compositor variant can be stable by itself. Verification must
  // observe four matching frames of the candidate within the original budget.
  const reference = (image: Buffer) => image.equals(stable);
  let seen = 0;
  const recovered = await captureStableScreenshot(
    async () => ++seen <= 8 ? transient : stable, async () => {}, reference,
  );
  assert.equal(recovered.attempts, 12);
  assert.deepEqual(recovered.image, stable);
  seen = 0;
  await assert.rejects(captureStableScreenshot(
    async () => ++seen <= 9 ? transient : stable, async () => {}, reference,
  ), /did not produce 4 consecutive identical frames within 12 captures/);
  assert.equal(seen, 12);

  process.stdout.write("Stable screenshot readiness passed: transient frame skipped; unstable sequence rejected.\n");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
