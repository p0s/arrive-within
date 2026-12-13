#!/usr/bin/env tsx
import { connectScreenshotBrowser } from "./connect-browser";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import JSZip from "jszip";
import sharp from "sharp";

import {
  ROOT,
  assertNarrativeAlternatives,
  assertPlan,
  findCaptureSet,
  isAllowedCaptureRequest,
  loadNarrativeAlternatives,
  loadPlan,
  loadSourceCaptures,
  type DeviceId,
  type LocaleId,
} from "./contracts";
import { normalizeCapturedSurfacePng } from "./captured-surface-png";
import {
  assertUniqueSlideImages,
  validateOpaqueRgbPng,
  validateRenderedScreenshotContent,
  validationText,
  type ImageValidation,
} from "./image-validation";
import { captureStableScreenshot, type StableScreenshot, UnstableSurfaceError } from "./stable-screenshot";
import { validateCaptures } from "./validate-captures";

type Options = {
  device: DeviceId;
  height: number;
  locale: LocaleId;
  narrative: string | null;
  singleSetCandidate: boolean;
  out: string;
  theme: string;
  url: string;
  width: number;
};

type OutputItem = {
  filename: string;
  sha256: string;
  slide: number;
  slideId: string;
  idea: string;
  runtimeSurface: string;
  width: number;
  height: number;
  geometry: Geometry;
  validation: ImageValidation;
};

type Geometry = {
  headlineBounds: { x: number; y: number; width: number; height: number };
  proofBounds: { x: number; y: number; width: number; height: number };
  primaryMockupAnchor: {
    expectedTopPercent: number;
    actualTop: number;
    actualTopPercent: number;
    frameTops: number[];
    maxFrameTopDelta: number;
    tolerancePixels: number;
  };
  headlineToProofGap: number;
  headlineToProofGapRatio: number;
  proofHeight: number;
  proofHeightRatio: number;
  proofLowerEdge: number;
  proofLowerEdgeRatio: number;
};

const CAPTURE_DEVICE_SCALE_FACTOR = 2;

function parseOptions(argv: string[]): Options {
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    if (index < 0 || !argv[index + 1]) throw new Error(`missing ${flag}`);
    return argv[index + 1];
  };
  const device = value("--device");
  const locale = value("--locale");
  const narrativeIndex = argv.indexOf("--narrative");
  const narrative = narrativeIndex >= 0 ? argv[narrativeIndex + 1] : null;
  if (narrativeIndex >= 0 && !narrative) throw new Error("missing --narrative value");
  if (device !== "iphone-6.9" && device !== "ipad-13") throw new Error(`unsupported device ${device}`);
  if (locale !== "en-US" && locale !== "de-DE") throw new Error(`unsupported locale ${locale}`);
  const result: Options = {
    device,
    height: Number(value("--height")),
    locale,
    narrative,
    singleSetCandidate: argv.includes("--single-set-candidate"),
    out: value("--out"),
    theme: value("--theme"),
    url: value("--url"),
    width: Number(value("--width")),
  };
  if (!Number.isInteger(result.width) || !Number.isInteger(result.height) || result.width <= 0 || result.height <= 0) {
    throw new Error("width and height must be positive integers");
  }
  return result;
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "slide";
}

function assertOutputRoot(out: string): string {
  const exportsRoot = path.resolve(ROOT, "exports");
  const resolved = path.resolve(ROOT, out);
  if (!resolved.startsWith(`${exportsRoot}${path.sep}`)) {
    throw new Error(`output must be a locale/device set beneath ${exportsRoot}`);
  }
  return resolved;
}

async function makeContactSheet(items: OutputItem[], root: string): Promise<{ height: number; sha256: string; width: number }> {
  const width = 1440;
  const height = 1890;
  const margin = 30;
  const gap = 30;
  const cellWidth = 440;
  const cellHeight = 900;
  const thumbnails = await Promise.all(
    items.map(async (item, index) => ({
      input: await sharp(await readFile(path.join(root, item.filename)))
        .resize({
          width: cellWidth,
          height: cellHeight,
          fit: "contain",
          background: { r: 244, g: 246, b: 242 },
        })
        .png()
        .toBuffer(),
      left: margin + (index % 3) * (cellWidth + gap),
      top: margin + Math.floor(index / 3) * (cellHeight + gap),
    })),
  );
  const output = path.join(root, "_contact-sheet.jpg");
  const encoded = await sharp({
    create: { width, height, channels: 3, background: { r: 244, g: 246, b: 242 } },
  })
    .composite(thumbnails)
    .jpeg({ chromaSubsampling: "4:4:4", mozjpeg: false, quality: 92 })
    .toBuffer({ resolveWithObject: true });
  await writeFile(output, encoded.data);
  return { height: encoded.info.height, sha256: sha256(encoded.data), width: encoded.info.width };
}

async function makeZip(
  root: string,
  filenames: string[],
  locale: LocaleId,
  device: DeviceId,
  narrative: string | null,
): Promise<string> {
  const zip = new JSZip();
  const fixedDate = new Date("2026-08-09T00:00:00.000Z");
  for (const filename of filenames.sort()) {
    zip.file(filename, await readFile(path.join(root, filename)), { date: fixedDate });
  }
  const narrativeSuffix = narrative ? `-${slug(narrative)}` : "";
  const output = path.join(root, `arrive-within-app-store${narrativeSuffix}-${slug(locale)}-${slug(device)}.zip`);
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
    platform: "UNIX",
  });
  await writeFile(output, buffer);
  return output;
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const plan = await loadPlan();
  assertPlan(plan);
  const alternatives = await loadNarrativeAlternatives();
  assertNarrativeAlternatives(alternatives);
  const narrative = options.narrative
    ? alternatives.narratives.find((candidate) => candidate.id === options.narrative)
    : null;
  if (options.narrative && !narrative) throw new Error(`unknown narrative ${options.narrative}`);
  const slides = narrative?.slides ?? plan.slides;
  const primaryMockupTopPercent = plan.layout_geometry.primary_mockup_top_canvas_height_percent[options.device];
  const primaryMockupTopTolerance = plan.layout_geometry.primary_mockup_top_tolerance_pixels;
  const requiredCaptureIDs = narrative
    ? [...new Set(narrative.slides.flatMap((slide) => slide.capture_ids))]
    : plan.required_capture_ids;
  const outputDevice = plan.devices.find((item) => item.id === options.device);
  if (!outputDevice || outputDevice.width !== options.width || outputDevice.height !== options.height) {
    throw new Error("CLI dimensions do not match the frozen device matrix");
  }

  const captures = await loadSourceCaptures();
  const currentSet = findCaptureSet(captures, options.locale, options.device);
  const companionDevice: DeviceId = options.device === "iphone-6.9" ? "ipad-13" : "iphone-6.9";
  const companionSet = findCaptureSet(captures, options.locale, companionDevice);
  await validateCaptures(captures, captures.sets);

  const target = new URL(options.url);
  if (
    target.protocol !== "http:"
    || target.hostname !== "127.0.0.1"
    || target.username !== ""
    || target.password !== ""
  ) {
    throw new Error("the screenshot studio must use unauthenticated local HTTP on 127.0.0.1");
  }
  if (target.searchParams.get("device") !== options.device || target.searchParams.get("locale") !== options.locale) {
    throw new Error("URL device/locale does not match the requested set");
  }
  if ((target.searchParams.get("narrative") ?? null) !== options.narrative) {
    throw new Error("URL narrative does not match the requested set");
  }

  const root = assertOutputRoot(options.out);
  await mkdir(root, { recursive: true });
  const expectedPngNames = slides.map(
    (slide) => `${String(slide.index).padStart(2, "0")}-${slug(slide.id)}-${slug(options.locale)}-${slug(options.device)}-${options.width}x${options.height}.png`,
  );
  const unexpectedPngs = (await readdir(root)).filter((file) => file.endsWith(".png") && !expectedPngNames.includes(file));
  const reference = new Map<string, string>();
  if (process.argv.includes("--match-candidate")) {
    const manifest = JSON.parse(await readFile(path.join(ROOT, "exports", "_candidate-manifest.json"), "utf8"));
    if (narrative || manifest.sourceRevision !== captures.source_revision ||
        !Array.isArray(manifest.slideGeometryResults) || manifest.slideGeometryResults.length !== plan.expected_final_images) {
      throw new Error("reproduction requires a complete candidate for this exact source");
    }
    for (const row of manifest.slideGeometryResults) {
      if (row.locale !== options.locale || row.device !== options.device) continue;
      if (!expectedPngNames.includes(row.filename) || reference.has(row.filename) ||
          typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256)) {
        throw new Error("invalid or duplicate candidate image identity");
      }
      reference.set(row.filename, row.sha256);
    }
    if (reference.size !== slides.length) throw new Error("incomplete candidate image identities");
  }
  if (unexpectedPngs.length) throw new Error(`refusing output set with stale/unexpected PNGs: ${unexpectedPngs.join(", ")}`);

  // Use the host-verified current renderer; keep the existing reproducibility gate.
  const browser = await connectScreenshotBrowser();
  const items: OutputItem[] = [];
  let blockedExternalRequests = 0;
  let contactSheet = { height: 0, sha256: "", width: 0 };
  try {
    const page = await browser.newPage({
      viewport: { width: options.width + 80, height: options.height + 80 },
      deviceScaleFactor: CAPTURE_DEVICE_SCALE_FACTOR,
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    await page.route("**/*", (route) => {
      const requestUrl = route.request().url();
      if (isAllowedCaptureRequest(requestUrl, target.origin)) {
        return route.continue();
      }
      blockedExternalRequests += 1;
      return route.abort();
    });
    await page.goto(target.href, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important}" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images).map(async (image) => {
          await image.decode();
          if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
            throw new Error(`invalid source capture ${image.currentSrc || image.src}`);
          }
        }),
      );
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    const renderedDeviceScaleFactor = await page.evaluate(() => window.devicePixelRatio);
    if (renderedDeviceScaleFactor !== CAPTURE_DEVICE_SCALE_FACTOR) {
      throw new Error(
        `capture browser DPR must match the verified 2x surface; got ${renderedDeviceScaleFactor}`,
      );
    }
    const mainStatus = await page.locator("main").getAttribute("data-screenshot-status");
    const expectedStatus = narrative ? alternatives.status : plan.status;
    if (mainStatus !== expectedStatus) throw new Error("rendered screenshot page status mismatch");
    if ((await page.locator("main").getAttribute("data-device")) !== options.device) throw new Error("rendered device mismatch");
    if ((await page.locator("main").getAttribute("data-locale")) !== options.locale) throw new Error("rendered locale mismatch");
    if ((await page.locator("main").getAttribute("data-narrative")) !== (options.narrative ?? "current")) {
      throw new Error("rendered narrative mismatch");
    }

    const renderedSlides = page.locator("[data-export-slide]");
    if ((await renderedSlides.count()) !== slides.length) throw new Error("rendered slide count does not match source");
    for (let index = 0; index < slides.length; index += 1) {
      const planned = slides[index];
      const slide = renderedSlides.nth(index);
      const slideId = await slide.getAttribute("data-export-slide");
      if (slideId !== planned.id) throw new Error(`rendered slide ${index + 1} is out of order`);
      const renderedCaptureIDs = await slide.locator("[data-source-capture]").evaluateAll(
        (nodes) => nodes.map((node) => node.getAttribute("data-source-capture")),
      );
      const plannedCaptureIDs: string[] = "capture_ids" in planned && Array.isArray(planned.capture_ids)
        ? planned.capture_ids as string[]
        : [];
      const expectedCaptureIDs = plannedCaptureIDs.map(
        (captureID) => `${options.locale}/${options.device}/${captureID}`,
      );
      if (JSON.stringify(renderedCaptureIDs) !== JSON.stringify(expectedCaptureIDs)) {
        throw new Error(`${planned.id}: rendered source captures do not match the screenshot plan`);
      }
      const anchorAttribute = Number(await slide.getAttribute("data-primary-mockup-anchor-percent"));
      const cssAnchor = await slide.evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--primary-mockup-top").trim(),
      );
      if (anchorAttribute !== primaryMockupTopPercent || Number.parseFloat(cssAnchor) !== primaryMockupTopPercent) {
        throw new Error(`${planned.id}: rendered primary mockup anchor does not match the screenshot plan`);
      }
      const primaryMockups = slide.locator("[data-primary-mockup]");
      const isComparison = planned.composition === "garden-growth" || planned.composition === "garden-growth-day";
      const expectedMockupCount = isComparison ? 2 : 1;
      if (await primaryMockups.count() !== expectedMockupCount) {
        throw new Error(`${planned.id}: expected ${expectedMockupCount} primary mockup frame(s)`);
      }
      const slideTop = (await slide.boundingBox())?.y;
      const primaryMockupFrameTops = await primaryMockups.evaluateAll(
        (elements) => elements.map((element) => {
          const frameTop = element.getBoundingClientRect().top;
          const renderedSlideTop = element.closest("[data-export-slide]")?.getBoundingClientRect().top;
          if (renderedSlideTop === undefined) throw new Error("primary mockup has no slide anchor");
          return frameTop - renderedSlideTop;
        }),
      );
      if (slideTop === undefined || primaryMockupFrameTops.length !== expectedMockupCount) {
        throw new Error(`${planned.id}: primary mockup anchor bounds could not be measured`);
      }
      const expectedMockupTop = options.height * primaryMockupTopPercent / 100;
      const primaryMockupTop = Math.min(...primaryMockupFrameTops);
      const maxFrameTopDelta = Math.max(...primaryMockupFrameTops) - primaryMockupTop;
      const maxAnchorDelta = Math.max(...primaryMockupFrameTops.map((top) => Math.abs(top - expectedMockupTop)));
      if (maxAnchorDelta > primaryMockupTopTolerance || maxFrameTopDelta > primaryMockupTopTolerance) {
        throw new Error(
          `${planned.id}: primary mockup top must match the shared ${primaryMockupTopPercent}% anchor within ${primaryMockupTopTolerance}px; got ${primaryMockupFrameTops.map((top) => top.toFixed(2)).join(", ")}px`,
        );
      }
      const headline = slide.locator("[data-headline]");
      const proof = slide.locator("[data-product-proof]");
      if (
        await slide.locator(":scope > header > *").count() !== 1
        || await headline.count() !== 1
        || await proof.count() !== 1
        || await slide.locator(".product-name, .supporting-copy").count() !== 0
      ) {
        throw new Error(`${planned.id}: slide must contain one tight headline, one tight product proof, and no subtitle layers`);
      }
      const bounds = await slide.boundingBox();
      if (!bounds || Math.round(bounds.width) !== options.width || Math.round(bounds.height) !== options.height) {
        throw new Error(`${planned.id}: slide bounds do not match ${options.width}x${options.height}`);
      }
      const headlineBounds = await headline.boundingBox();
      const proofBounds = await proof.boundingBox();
      if (!headlineBounds || !proofBounds) throw new Error(`${planned.id}: missing headline or product proof bounds`);
      const headlineToProofGap = proofBounds.y - (headlineBounds.y + headlineBounds.height);
      const geometry: Geometry = {
        headlineBounds: {
          x: headlineBounds.x - bounds.x,
          y: headlineBounds.y - bounds.y,
          width: headlineBounds.width,
          height: headlineBounds.height,
        },
        proofBounds: {
          x: proofBounds.x - bounds.x,
          y: proofBounds.y - bounds.y,
          width: proofBounds.width,
          height: proofBounds.height,
        },
        primaryMockupAnchor: {
          expectedTopPercent: primaryMockupTopPercent,
          actualTop: primaryMockupTop,
          actualTopPercent: primaryMockupTop / options.height * 100,
          frameTops: primaryMockupFrameTops,
          maxFrameTopDelta,
          tolerancePixels: primaryMockupTopTolerance,
        },
        headlineToProofGap,
        headlineToProofGapRatio: headlineToProofGap / options.height,
        proofHeight: proofBounds.height,
        proofHeightRatio: proofBounds.height / options.height,
        proofLowerEdge: proofBounds.y + proofBounds.height - bounds.y,
        proofLowerEdgeRatio: (proofBounds.y + proofBounds.height - bounds.y) / options.height,
      };
      if (
        geometry.headlineToProofGapRatio < 0.04
        || geometry.headlineToProofGapRatio > 0.07
        || geometry.proofHeightRatio < 0.6
        || geometry.proofLowerEdgeRatio < 0.94
        || geometry.proofLowerEdgeRatio > 1.04
      ) {
        throw new Error(
          `${planned.id}: geometry must be 4-7% gap, at least 60% proof height, and 94-104% lower edge; got ${(geometry.headlineToProofGapRatio * 100).toFixed(2)}%, ${(geometry.proofHeightRatio * 100).toFixed(2)}%, ${(geometry.proofLowerEdgeRatio * 100).toFixed(2)}%`,
        );
      }
      const filename = expectedPngNames[index];
      const absolute = path.join(root, filename);
      const slideDocumentTop = await slide.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
      await page.evaluate((top) => window.scrollTo(0, top - 40), slideDocumentTop);
      const waitForNextPaint = () => page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      await waitForNextPaint();
      const captureBounds = await slide.boundingBox();
      if (
        !captureBounds
        || Math.round(captureBounds.x) !== 40
        || Math.round(captureBounds.y) !== 40
        || Math.round(captureBounds.width) !== options.width
        || Math.round(captureBounds.height) !== options.height
      ) {
        throw new Error(`${planned.id}: screenshot viewport does not preserve the fixed 40px canvas inset`);
      }
      const captureClip = {
        x: captureBounds.x,
        y: captureBounds.y,
        width: captureBounds.width,
        height: captureBounds.height,
      };
      let stableScreenshot: StableScreenshot;
      try {
        stableScreenshot = await captureStableScreenshot(
          async () => {
            const capture = await page.screenshot({
              clip: captureClip,
              animations: "allow",
              caret: "initial",
              scale: "device",
            });
            return normalizeCapturedSurfacePng(capture, options.width, options.height);
          },
          waitForNextPaint,
          reference.size ? (frame) => sha256(frame) === reference.get(filename) : undefined,
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const message = `${planned.id} (${options.locale}/${options.device}): ${reason}`;
        if (error instanceof UnstableSurfaceError) throw new UnstableSurfaceError(message);
        throw new Error(message, { cause: error });
      }
      await writeFile(absolute, stableScreenshot.image);
      const validation = await validateOpaqueRgbPng(absolute, options.width, options.height);
      const data = await readFile(absolute);
      const renderContent = await validateRenderedScreenshotContent(absolute);
      if (renderContent.status !== "pass") {
        throw new Error(`${planned.id}: rendered screenshot content failed: ${renderContent.errors.join("; ")}`);
      }
      const itemSHA256 = sha256(data);
      assertUniqueSlideImages(
        [
          ...items.map((item) => ({ filename: item.filename, sha256: item.sha256 })),
          { filename, sha256: itemSHA256 },
        ],
        `${options.locale}/${options.device}`,
      );
      items.push({
        filename,
        sha256: itemSHA256,
        slide: planned.index,
        slideId: planned.id,
        idea: planned.idea,
        runtimeSurface: planned.runtime_surface,
        width: options.width,
        height: options.height,
        geometry,
        validation: { ...validation, file: filename, renderContent },
      });
    }
    contactSheet = await makeContactSheet(items, root);
  } finally {
    await browser.close();
    if (blockedExternalRequests !== 0) throw new Error(`blocked ${blockedExternalRequests} attempted external request(s)`);
  }

  if (items.some((item) => item.validation.status !== "pass")) throw new Error("one or more output PNGs failed validation");

  const validation = {
    schemaVersion: 1,
    status: "pass",
    expectedImages: slides.length,
    actualImages: items.length,
    externalRequests: 0,
    results: items.map((item) => ({ ...item.validation, geometry: item.geometry })),
  };
  await writeFile(path.join(root, "_validation.txt"), `${validationText(items.map((item) => item.validation))}\n`);
  await writeFile(path.join(root, "_validation.json"), `${JSON.stringify(validation, null, 2)}\n`);

  const manifest = {
    schemaVersion: 1,
    product: "Arrive Within",
    generatedAt: null,
    generationTimePolicy: "omitted-for-byte-reproducibility",
    locale: options.locale,
    device: options.device,
    theme: options.theme,
    width: options.width,
    height: options.height,
    renderer: "Playwright slide-locator screenshot at device scale with Sharp 0.35.3 Lanczos3 spatial resampling",
    pixelNormalization: "Exact 1x/2x opaque RGB surface; Lanczos3 resampling to the frozen canvas, then each RGB least-significant bit cleared",
    copyState: narrative ? alternatives.status : plan.copy_state,
    narrative: narrative
      ? { id: narrative.id, title: narrative.title, ownerSelection: alternatives.owner_selection }
      : { id: "current", title: "Frozen current narrative", ownerSelection: null },
    humanVisualReview: narrative
      ? {
          state: "pending",
          reviewer: null,
          reviewedAt: null,
          notes: "Non-shipping narrative candidate; inspect every locale/device contact sheet before any selection.",
        }
      : captures.state === "human-reviewed" && captures.human_visual_review
      ? {
          state: "approved",
          reviewer: captures.human_visual_review.reviewer,
          reviewedAt: captures.human_visual_review.reviewed_on,
          notes: captures.human_visual_review.notes,
        }
      : {
          state: "pending",
          reviewer: null,
          reviewedAt: null,
          notes: "Fresh source captures require inspection of every locale/device contact sheet before approval.",
        },
    network: { policy: plan.network_policy, externalRequests: 0 },
    sourceCaptures: {
      state: captures.state,
      method: captures.capture_method,
      test: captures.capture_test,
      statusBarProfile: captures.status_bar_profile,
      sourceRevision: captures.source_revision,
      sourceRevisionKind: captures.source_revision_kind,
      sourceManifestPath: captures.source_manifest_path,
      resultBundle: currentSet.result_bundle,
      safeSyntheticData: captures.safe_synthetic_data,
      setCompleteness: options.singleSetCandidate ? "single-set-candidate-matrix-incomplete" : "full-locale-device-matrix",
      gardenGrowthSources: {
        back: { captureId: "garden-seed", ...currentSet.captures["garden-seed"] },
        front: { captureId: "garden-day", ...currentSet.captures["garden-day"] },
      },
      currentSet,
      companionSet: options.singleSetCandidate ? null : {
        locale: companionSet.locale,
        device: companionSet.device,
        model: companionSet.model,
        os: companionSet.os,
      },
    },
    contactSheet: {
      filename: "_contact-sheet.jpg",
      sha256: contactSheet.sha256,
      width: contactSheet.width,
      height: contactSheet.height,
      encoding: "sharp 0.35.3 JPEG quality 92, 4:4:4 chroma subsampling, no metadata",
    },
    items: items.map(({ validation: _validation, ...item }) => item),
    uploadAuthorization: narrative
      ? "candidate-only-not-selected"
      : options.singleSetCandidate
      ? "candidate-only-incomplete-matrix-not-upload-authorized"
      : plan.upload_authorization,
  };
  await writeFile(path.join(root, "_manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const zipInputs = [
    ...items.map((item) => item.filename),
    "_manifest.json",
    "_validation.txt",
    "_validation.json",
    "_contact-sheet.jpg",
  ];
  const zipPath = await makeZip(root, zipInputs, options.locale, options.device, options.narrative);
  process.stdout.write(
    `Export passed: ${items.length} opaque RGB screenshots for ${options.locale}/${options.device}${options.singleSetCandidate ? " (single-set candidate; full matrix incomplete)" : ""}; ZIP ${path.basename(zipPath)}; human visual review ${manifest.humanVisualReview.state}.\n`,
  );
}

// Only for a source-bound comparison, discard an unstable browser context
// once and render the entire six-slide set again in a fresh one. Both passes
// still require every freshly captured image to match the locked candidate.
main().catch(async (error) => {
  if (!(error instanceof UnstableSurfaceError) || !process.argv.includes("--match-candidate")) throw error;
  console.warn(error.message + ". Rebuilding this set in a fresh browser context.");
  await main();
}).catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
