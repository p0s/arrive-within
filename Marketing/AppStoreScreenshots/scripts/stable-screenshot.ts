const REQUIRED_STABLE_FRAMES = 4;
const MAX_CAPTURE_ATTEMPTS = 12;

export type StableScreenshot = {
  attempts: number;
  image: Buffer;
};

export async function captureStableScreenshot(
  capture: () => Promise<Buffer>,
  waitForNextPaint: () => Promise<void>,
): Promise<StableScreenshot> {
  let previous: Buffer | null = null;
  let consecutiveMatches = 0;

  for (let attempt = 1; attempt <= MAX_CAPTURE_ATTEMPTS; attempt += 1) {
    const current = await capture();
    if (previous && current.equals(previous)) consecutiveMatches += 1;
    else consecutiveMatches = 1;

    if (consecutiveMatches === REQUIRED_STABLE_FRAMES) return { attempts: attempt, image: current };

    previous = current;
    if (attempt < MAX_CAPTURE_ATTEMPTS) await waitForNextPaint();
  }

  throw new Error(
    `screenshot surface did not produce ${REQUIRED_STABLE_FRAMES} consecutive identical frames within ${MAX_CAPTURE_ATTEMPTS} captures`,
  );
}
