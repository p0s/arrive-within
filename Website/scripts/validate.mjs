import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  DIST,
  ROOT,
  UNBOUND_PUBLIC_BASE_URL,
  assertRegularFile,
  assertToolchain,
  hashTree,
  hashWebsiteSource,
  listFiles,
  resolvePublicBaseURL,
  sha256,
} from "./lib.mjs";
import { AGENT_SKILLS_INDEX_PATH, CONTENT_SIGNAL, LLMS_TXT_PATH, agentSkillPath, markdownPath, robotsTxt } from "../src/agent-access.mjs";
import { appStoreURL, repositoryURL, siteContent } from "../src/content.mjs";
import { INDEXNOW_KEY } from "../src/indexnow-key.mjs";
import { assertAgentSkillsOutput } from "./agent-skills-check.mjs";
import { assertProductionWranglerConfig } from "./cloudflare-config.mjs";
import { pageMeta } from "./markdown.mjs";
import { assertPublishedMedia, loadMediaCandidate } from "./published-media.mjs";

const expectedRoutes = ["/", "/de", "/support", "/de/support", "/privacy", "/de/privacy", "/open-source", "/de/open-source"];
const routeFiles = {
  "/": "index.html",
  "/de": "de/index.html",
  "/support": "support/index.html",
  "/de/support": "de/support/index.html",
  "/privacy": "privacy/index.html",
  "/de/privacy": "de/privacy/index.html",
  "/open-source": "open-source/index.html",
  "/de/open-source": "de/open-source/index.html",
};
const englishRoutes = { home: "/", support: "/support", privacy: "/privacy", openSource: "/open-source" };

function localTarget(href) {
  const pathOnly = href.split("#", 1)[0].split("?", 1)[0];
  return pathOnly || null;
}

function decodeHtml(value) {
  return value.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
}

function unescapeMarkdown(value) {
  return value.replace(/\\([\\`*_[\]<>#+.)-])/g, "$1");
}

function pageForRoute(route) {
  const page = { "": "home", "/support": "support", "/privacy": "privacy", "/open-source": "openSource" }[route.replace(/^\/de(?=\/|$)/, "").replace(/^\/$/, "")];
  if (!page) throw new Error(`${route}: unknown page route`);
  return page;
}

// The Markdown representation must carry every visible text segment, link,
// and described image of its HTML page; only in-page anchors are omitted.
function assertMarkdownRepresentation({ route, alternate, locale, html, markdown, publicBaseURL, outputFiles }) {
  const counterpart = locale === "en" ? "de" : "en";
  const meta = pageMeta(locale, pageForRoute(route));
  const frontmatter = [
    "---",
    `title: ${JSON.stringify(meta.title)}`,
    `description: ${JSON.stringify(meta.description)}`,
    `url: ${JSON.stringify(`${publicBaseURL}${route}`)}`,
    `language: ${JSON.stringify(locale)}`,
    "alternates:",
    `  ${counterpart}: ${JSON.stringify(`${publicBaseURL}${alternate}`)}`,
    `content_signal: ${JSON.stringify(CONTENT_SIGNAL)}`,
    "---",
    "",
  ].join("\n");
  if (!markdown.startsWith(frontmatter)) throw new Error(`${route}: Markdown frontmatter must bind title, description, canonical URL, language, alternate, and content signal`);
  if (/(^|[^\\])<\/?[a-z][^>]*>/im.test(markdown)) throw new Error(`${route}: Markdown must not contain raw HTML`);
  const readable = unescapeMarkdown(markdown);
  const visible = `${html.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? ""}${html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] ?? ""}`;
  const segments = visible
    .replace(/<a\b[^>]*\bhref="#[^"]*"[^>]*>[\s\S]*?<\/a>/g, " ")
    .replace(/<span class="mode-number">[\s\S]*?<\/span>/g, " ")
    .split(/<[^>]+>/)
    .map((segment) => decodeHtml(segment).trim())
    .filter(Boolean);
  if (segments.length < 8) throw new Error(`${route}: page text extraction found too little content`);
  for (const segment of segments) {
    if (!readable.includes(segment)) throw new Error(`${route}: Markdown is missing page text: ${segment.slice(0, 80)}`);
  }
  for (const [, href] of visible.matchAll(/\bhref="([^"#][^"]*)"/g)) {
    const target = href.startsWith("https://") ? href : `${publicBaseURL}${href}`;
    if (!markdown.includes(`](${target})`)) throw new Error(`${route}: Markdown is missing link ${target}`);
  }
  for (const [tag] of visible.matchAll(/<img\b[^>]*>/g)) {
    const alt = decodeHtml(tag.match(/\balt="([^"]*)"/)?.[1] ?? "");
    const src = tag.match(/\bsrc="([^"]+)"/)?.[1];
    if (alt && !readable.includes(`![${alt}](${publicBaseURL}${src})`)) throw new Error(`${route}: Markdown is missing described image ${src}`);
  }
  for (const [, target] of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (target === repositoryURL || target === appStoreURL) continue;
    const url = new URL(target);
    if (url.origin !== publicBaseURL || url.search || url.hash) throw new Error(`${route}: Markdown has an unapproved link ${target}`);
    if (!expectedRoutes.includes(url.pathname) && !outputFiles.includes(url.pathname.slice(1))) throw new Error(`${route}: Markdown link does not resolve: ${target}`);
  }
}

function inspectPng(file, bytes, size) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    !bytes.subarray(0, 8).equals(signature)
    || bytes.toString("ascii", 12, 16) !== "IHDR"
    || bytes.readUInt32BE(16) !== size
    || bytes.readUInt32BE(20) !== size
    || bytes[24] !== 8
    || bytes[25] !== 2
  ) {
    throw new Error(`${file}: expected an opaque 8-bit RGB ${size}x${size} PNG`);
  }
}

async function main() {
  assertToolchain();
  const publicBaseURL = resolvePublicBaseURL();
  const cloudflareConfig = await readFile(path.join(ROOT, "edge", "wrangler.toml"), "utf8");
  assertProductionWranglerConfig(cloudflareConfig, {
    workerName: "arrivewithin-web",
    customDomains: ["arrivewithin.com", "www.arrivewithin.com"],
  });
  if (resolvePublicBaseURL("") !== UNBOUND_PUBLIC_BASE_URL) {
    throw new Error("empty public-origin input must fail closed to the reserved local origin");
  }
  if (resolvePublicBaseURL("https://release.example.invalid/") !== "https://release.example.invalid") {
    throw new Error("public-origin normalization is not deterministic");
  }
  const credentialBearingOrigin = ["https://fixture:fixture", "release.example.invalid"].join(String.fromCharCode(64));
  for (const invalid of [
    "http://release.example.invalid",
    credentialBearingOrigin,
    "https://release.example.invalid/path",
    "https://release.example.invalid?candidate=1",
    "https://release.example.invalid#candidate",
  ]) {
    let rejected = false;
    try {
      resolvePublicBaseURL(invalid);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error(`unsafe public origin was accepted: ${invalid}`);
  }
  const manifestPath = path.join(DIST, "_build-manifest.json");
  await assertRegularFile(manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const currentSource = await hashWebsiteSource();
  const currentContent = await hashTree(DIST, new Set(["_build-manifest.json"]));
  if (
    manifest.schema_version !== 2 ||
    manifest.generated_at !== null ||
    manifest.generation_time_policy !== "omitted-for-byte-reproducibility" ||
    manifest.source_sha256 !== currentSource.sha256 ||
    manifest.content_sha256 !== currentContent.sha256 ||
    manifest.media_selection !== "previously-public-reviewed-media" ||
    JSON.stringify(manifest.routes) !== JSON.stringify(expectedRoutes) ||
    manifest.deployment_authorization !== "authorized-cloudflare-account-and-owner-domain" ||
    manifest.deployment_performed !== false ||
    manifest.host?.provider !== "Cloudflare Workers Static Assets" ||
    manifest.host?.plan !== "existing-account-plan" ||
    manifest.host?.intended_project !== "arrivewithin-web" ||
    manifest.host?.project_binding !== "production-custom-domains" ||
    manifest.host?.custom_domain !== "arrivewithin.com" ||
    manifest.host?.public_base_url !== publicBaseURL ||
    manifest.host?.public_base_url_state !== (publicBaseURL === UNBOUND_PUBLIC_BASE_URL ? "unbound-local-placeholder" : "deployment-bound") ||
    manifest.external_network_dependencies.length !== 0
  ) {
    throw new Error("website build manifest does not match the current deterministic source/output contract");
  }

  const provenance = JSON.parse(await readFile(path.join(ROOT, "src", "assets", "provenance.json"), "utf8"));
  const publicMediaManifest = JSON.parse(await readFile(path.join(path.resolve(ROOT, ".."), "Marketing", "PublicMedia", "output", "manifest.json"), "utf8"));
  const screenshotsRoot = path.resolve(ROOT, "..", "Marketing", "AppStoreScreenshots");
  const screenshotCaptures = JSON.parse(await readFile(path.join(screenshotsRoot, "source-captures.json"), "utf8"));
  const screenshotManifestPath = path.resolve(screenshotsRoot, screenshotCaptures.source_manifest_path);
  if (!screenshotManifestPath.startsWith(`${screenshotsRoot}${path.sep}`)) throw new Error("App Store screenshot source manifest must remain inside Marketing/AppStoreScreenshots");
  const screenshotManifest = JSON.parse(await readFile(screenshotManifestPath, "utf8"));
  const screenshotCandidate = JSON.parse(await readFile(path.join(screenshotsRoot, "exports", "_candidate-manifest.json"), "utf8"));
  const screenshotAssets = provenance.assets.filter((asset) => asset.source.startsWith("Marketing/AppStoreScreenshots/"));
  const screenshotManifestSha256 = sha256(await readFile(screenshotManifestPath));
  // Website candidates are frozen until their own review. Bind each historical
  // build-19 set to its signed capture revision, manifest and all eight image
  // mappings. Validate today's App Store captures separately, even on that path.
  const pendingDigest = sha256(JSON.stringify([
    provenance.source_revision, provenance.capture_source_manifest_sha256,
    screenshotAssets.map(({ file, source, sha256 }) => [file, source, sha256]),
  ]));
  const frozenUI = new Set([
    "6dfab830f7922db4ff04aab37ad68da62435fc5fbaaab349f34fe632d55d6267", // 9e34fdbc
    "fc311844fd9b5fd8339393d0f1ab985582a3131007bbac374bb792fbd9ee06c8", // bdfcb28c
  ]).has(pendingDigest);
  const currentUI = new Map(screenshotCaptures.sets.flatMap((set) =>
    Object.values(set.captures).map((capture) => ["Marketing/AppStoreScreenshots/" + capture.path, capture.sha256])
  ));
  if (
    provenance.schema_version !== 1 ||
    provenance.assets.length !== 11 ||
    screenshotAssets.length !== 8 ||
    (!frozenUI && provenance.source_revision !== screenshotCaptures.source_revision) ||
    screenshotCaptures.source_manifest_sha256 !== screenshotManifestSha256 ||
    (!frozenUI && provenance.capture_source_manifest_sha256 !== screenshotManifestSha256) ||
    screenshotManifest.source_revision !== screenshotCaptures.source_revision ||
    screenshotCandidate.sourceRevision !== screenshotCaptures.source_revision ||
    screenshotCandidate.status !== "candidate-complete-human-review-pending" ||
    provenance.app_store_ui_review_state !== "pending-owner-visual-review" ||
    !provenance.app_store_ui_next_action.includes("before App Store Connect upload") ||
    provenance.public_media_source_state !== "current-source-renderer-media-generated-review-pending" ||
    provenance.public_media_source_revision !== publicMediaManifest.source.renderer_source_sha256 ||
    provenance.public_media_review_state !== "pending-owner-visual-review" ||
    !provenance.public_media_review.includes("owner visual review is pending") ||
    !provenance.public_media_next_action.includes("before any website deployment")
  ) throw new Error("website asset provenance must bind the current Garden renderer media and review boundary");
  for (const asset of provenance.assets) {
    const canonicalSource = path.join(path.resolve(ROOT, ".."), asset.source);
    const sourceFile = path.join(ROOT, "src", "assets", asset.file);
    const canonicalHash = sha256(await readFile(canonicalSource));
    const isUI = screenshotAssets.includes(asset);
    if (
      (isUI && canonicalHash !== currentUI.get(asset.source))
      || (!(isUI && frozenUI) && canonicalHash !== asset.sha256)
      || sha256(await readFile(sourceFile)) !== asset.sha256
    ) {
      throw new Error(`${asset.file}: website asset hash mismatch`);
    }
    if (
      !asset.alt.trim()
      || (!asset.source.startsWith("Marketing/AppStoreScreenshots/") && !asset.source.startsWith("Marketing/PublicMedia/"))
    ) throw new Error(`${asset.file}: incomplete public provenance`);
  }
  // Candidate originals still bind their canonical app sources. Website output
  // independently binds the exact previously-public reviewed media snapshot.
  assertPublishedMedia(await loadMediaCandidate());

  const brandProvenance = JSON.parse(await readFile(path.join(ROOT, "src", "assets", "brand-provenance.json"), "utf8"));
  if (
    brandProvenance.schema_version !== 1
    || brandProvenance.selection !== "B — Quiet Threshold"
    || brandProvenance.canonical_source !== "Apps/ArriveWithin/Resources/AppIcon.icon"
    || brandProvenance.derived_manifest !== "docs/brand/app-icon-derived/_manifest.json"
    || brandProvenance.assets?.length !== 2
    || !brandProvenance.rights?.includes("trademark rights remain reserved")
  ) {
    throw new Error("website brand provenance does not match the selected Quiet Threshold contract");
  }
  for (const [file, size] of [["brand-icon-40.png", 40], ["brand-icon-180.png", 180]]) {
    const asset = brandProvenance.assets.find((item) => item.file === file);
    if (
      !asset
      || asset.width !== size
      || asset.height !== size
      || asset.color_space !== "RGB"
      || asset.alpha !== false
      || asset.source !== `docs/brand/app-icon-derived/AppIcon-Default-${size}.png`
    ) {
      throw new Error(`${file}: incomplete website brand provenance`);
    }
    const canonical = await readFile(path.join(path.resolve(ROOT, ".."), asset.source));
    const source = await readFile(path.join(ROOT, "src", "assets", file));
    const output = await readFile(path.join(DIST, "assets", file));
    inspectPng(file, source, size);
    if (sha256(canonical) !== asset.sha256 || sha256(source) !== asset.sha256 || sha256(output) !== asset.sha256) {
      throw new Error(`${file}: website brand asset hash mismatch`);
    }
  }

  const outputFiles = await listFiles(DIST);
  const stylesheetVersion = sha256(await readFile(path.join(ROOT, "src", "site.css")));
  const measurementVersion = sha256(await readFile(path.join(ROOT, "src", "measurement.js")));
  if (sha256(await readFile(path.join(DIST, "assets", "measurement.js"))) !== measurementVersion) {
    throw new Error("measurement output differs from reviewed source");
  }
  const sitemap = await readFile(path.join(DIST, "sitemap.xml"), "utf8");
  if (sitemap.includes("www.arrivewithin.com") || !sitemap.includes(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)) {
    throw new Error("sitemap must use the apex origin and the expected XML namespace");
  }
  for (const route of expectedRoutes) {
    if (!sitemap.includes(`<loc>${publicBaseURL}${route}</loc>`)) throw new Error(`sitemap missing canonical URL for ${route}`);
  }
  const robots = await readFile(path.join(DIST, "robots.txt"), "utf8");
  if (robots !== robotsTxt(publicBaseURL) || !robots.includes(`User-agent: *\nContent-Signal: ${CONTENT_SIGNAL}\nAllow: /\nSitemap: ${publicBaseURL}/sitemap.xml\n`)) {
    throw new Error("robots.txt must allow public pages, declare the reviewed Content Signals, and point to the canonical apex sitemap");
  }
  const wellKnownFiles = new Map();
  for (const file of outputFiles.filter((item) => item.startsWith(".well-known/"))) wellKnownFiles.set(file, await readFile(path.join(DIST, file)));
  const skills = assertAgentSkillsOutput({
    files: wellKnownFiles,
    publicBaseURL,
    publicPaths: new Set([...expectedRoutes, ...outputFiles.map((file) => `/${file}`)]),
    sourceText: (claim) => claim.page
      ? unescapeMarkdown(readFileSync(path.join(DIST, markdownPath(englishRoutes[claim.page]).slice(1)), "utf8"))
      : readFileSync(path.join(path.resolve(ROOT, ".."), claim.file), "utf8"),
  });
  const llms = await readFile(path.join(DIST, LLMS_TXT_PATH.slice(1)), "utf8");
  const llmsLinks = [...llms.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]).sort();
  const expectedLlmsLinks = [
    ...expectedRoutes.map((route) => `${publicBaseURL}${markdownPath(route)}`),
    `${publicBaseURL}${AGENT_SKILLS_INDEX_PATH}`,
    ...skills.map(({ name }) => `${publicBaseURL}${agentSkillPath(name)}`),
    repositoryURL,
    appStoreURL,
  ].sort();
  if (
    !llms.startsWith(`# Arrive Within\n\n> ${siteContent.en.home.metaDescription}\n\n`)
    || JSON.stringify(llmsLinks) !== JSON.stringify(expectedLlmsLinks)
    || !llms.includes("## English\n") || !llms.includes("## Deutsch\n") || !llms.includes("## Agent skills\n") || !llms.includes("## Optional\n")
    || !llms.includes(CONTENT_SIGNAL)
  ) {
    throw new Error("llms.txt must summarize the site and link exactly to every Markdown page, the Agent Skills index and skills, the App Store listing, and the public source");
  }
  const notFound = await readFile(path.join(DIST, "404.html"), "utf8");
  if (!notFound.includes('<meta name="robots" content="noindex">') || /rel="(?:canonical|alternate)"|property="og:url"/.test(notFound)) {
    throw new Error("404 page must be noindex and must not claim canonical or language URLs");
  }
  if (!/^[a-f\d]{8,128}$/i.test(INDEXNOW_KEY)) throw new Error("IndexNow key must contain 8 to 128 hexadecimal characters");
  const publicKeyName = `${INDEXNOW_KEY}.txt`;
  if (!outputFiles.includes(publicKeyName) || await readFile(path.join(DIST, publicKeyName), "utf8") !== INDEXNOW_KEY) {
    throw new Error("public IndexNow key file must be served from the website root and contain only its key");
  }
  for (const [route, file] of Object.entries(routeFiles)) {
    if (!outputFiles.includes(file)) throw new Error(`missing output for ${route}`);
    const html = await readFile(path.join(DIST, file), "utf8");
    const expectedLang = route.startsWith("/de") ? "de" : "en";
    if (!html.includes(`rel="stylesheet" href="/assets/site.css?v=${stylesheetVersion}"`)) throw new Error(`${route}: stylesheet must bypass stale immutable browser caches`);
    if (!html.includes(`<html lang="${expectedLang}">`) || !html.includes('<main id="main"') || !html.includes('class="skip-link"')) {
      throw new Error(`${route}: missing language or accessibility landmarks`);
    }
    if (!html.includes(`rel="canonical" href="${publicBaseURL}${route}"`)) throw new Error(`${route}: incorrect canonical URL`);
    if (html.includes("https://www.arrivewithin.com")) throw new Error(`${route}: canonical HTML must not point to www`);
    if (!html.includes(`property="og:image" content="${publicBaseURL}/assets/social-preview.png"`)) throw new Error(`${route}: missing canonical social preview`);
    if (!html.includes(`href="${repositoryURL}"`)) throw new Error(`${route}: missing canonical public repository link`);
    if (route === "/" || route === "/de") {
      const home = siteContent[expectedLang].home;
      if (!html.includes(`<a class="primary-action light" href="${appStoreURL}">${home.primaryAction}</a>`)
          || !html.includes(siteContent[expectedLang].footer.status)
          || /App Store availability has not been announced|Eine Verfügbarkeit im App Store wurde noch nicht angekündigt/.test(html)) {
        throw new Error(`${route}: released availability and exact primary App Store CTA are required`);
      }
      const preview = home.starter.preview;
      if (preview.source !== `Content/guided/G01/script.${expectedLang}.md`) throw new Error(`${route}: unexpected practice preview source`);
      const script = await readFile(path.join(path.resolve(ROOT, ".."), preview.source), "utf8");
      for (const paragraph of preview.paragraphs) {
        if (!script.includes(paragraph) || !html.includes(paragraph)) throw new Error(`${route}: practice preview must match the original script`);
      }
      if (!html.includes('loading="eager" fetchpriority="high"')) throw new Error(`${route}: hero must remain eager and high priority`);
    }
    const counterpart = expectedLang === "en" ? "de" : "en";
    const alternate = expectedLang === "de" ? route.slice(3) || "/" : `/de${route === "/" ? "" : route}`;
    const english = expectedLang === "de" ? route.slice(3) || "/" : route;
    for (const [language, target] of [[expectedLang, route], [counterpart, alternate], ["x-default", english]]) {
      if (!html.includes(`rel="alternate" hreflang="${language}" href="${publicBaseURL}${target}"`)) throw new Error(`${route}: missing reciprocal ${language} alternate`);
    }
    const markdownFile = markdownPath(route).slice(1);
    if (!outputFiles.includes(markdownFile)) throw new Error(`${route}: missing Markdown representation ${markdownFile}`);
    const markdown = await readFile(path.join(DIST, markdownFile), "utf8");
    assertMarkdownRepresentation({ route, alternate, locale: expectedLang, html, markdown, publicBaseURL, outputFiles });
    if (!html.includes('property="og:site_name" content="Arrive Within"') || !html.includes('property="og:image:alt"')) throw new Error(`${route}: incomplete social metadata`);
    if (!html.includes('rel="icon" type="image/png" sizes="40x40" href="/assets/brand-icon-40.png"')) throw new Error(`${route}: missing browser icon`);
    if (!html.includes('rel="apple-touch-icon" sizes="180x180" href="/assets/brand-icon-180.png"')) throw new Error(`${route}: missing Apple touch icon`);
    if ((html.match(/class="brand-mark"/g) ?? []).length !== 2) throw new Error(`${route}: header and footer must use the selected visible brand mark`);
    const measurementTag = `<script type="module" src="/assets/measurement.js?v=${measurementVersion}"></script>`;
    if (html.split(measurementTag).length !== 2) throw new Error(`${route}: exactly one reviewed measurement module is required`);
    if (/<script\b|<iframe\b|<object\b|<embed\b/i.test(html.replace(measurementTag, ""))) throw new Error(`${route}: unreviewed active content is forbidden`);
    const forms = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((match) => match[0]);
    if (forms.length && !["/privacy", "/de/privacy"].includes(route)) throw new Error(`${route}: forms are limited to the privacy preference controls`);
    if (["/privacy", "/de/privacy"].includes(route)) {
      if (forms.length !== 2) throw new Error(`${route}: privacy page must expose exactly two preference forms`);
      const actions = forms.map((form) => form.match(/\baction="([^"]+)"/i)?.[1]).sort();
      if (JSON.stringify(actions) !== JSON.stringify(["/analytics/opt-in", "/analytics/opt-out"])) throw new Error(`${route}: privacy preference form actions are not exact`);
      for (const form of forms) {
        if (!/\bmethod="post"/i.test(form) || !/<button\b[^>]*type="submit"/i.test(form) || /\bon[a-z]+=/i.test(form)) {
          throw new Error(`${route}: privacy preference forms must be no-JS POST controls`);
        }
      }
    }
    if (/google-analytics|googletagmanager|gtag\s*\(|posthog|mixpanel|segment\.io|facebook\.net|doubleclick/i.test(html)) {
      throw new Error(`${route}: analytics or tracking marker found`);
    }
    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      const tag = match[0];
      const src = tag.match(/\bsrc="([^"]+)"/)?.[1];
      const altMatch = tag.match(/\balt="([^"]*)"/);
      const alt = altMatch?.[1];
      const decorative = alt === "" && /\baria-hidden="true"/.test(tag);
      if (!src?.startsWith("/assets/") || !altMatch || (!decorative && !alt.trim())) throw new Error(`${route}: every image needs a local source and an accessible alt contract`);
      if (!outputFiles.includes(src.slice(1))) throw new Error(`${route}: missing image ${src}`);
    }
    for (const match of html.matchAll(/<(?:source|img)\b[^>]*\bsrcset="([^"]+)"[^>]*>/gi)) {
      for (const item of match[1].split(",")) {
        const candidate = item.trim().match(/^(\/assets\/[a-z0-9/.-]+) (\d+)w$/);
        if (!candidate || !outputFiles.includes(candidate[1].slice(1))) throw new Error(`${route}: missing or invalid local responsive image ${item}`);
      }
      if (!/\bsizes="[^"]+"/.test(match[0])) throw new Error(`${route}: responsive images must specify layout sizes`);
    }
    for (const match of html.matchAll(/<video\b[^>]*>[\s\S]*?<\/video>/gi)) {
      const tag = match[0];
      const poster = tag.match(/\bposter="([^"]+)"/)?.[1];
      const source = tag.match(/<source\b[^>]*\bsrc="([^"]+)"/)?.[1];
      const label = tag.match(/\baria-label="([^"]+)"/)?.[1];
      if (!poster?.startsWith("/assets/") || !source?.startsWith("/assets/") || !label?.trim()) throw new Error(`${route}: video needs local poster/source and an accessible label`);
      if (!outputFiles.includes(poster.slice(1)) || !outputFiles.includes(source.slice(1))) throw new Error(`${route}: missing local video media`);
      if (!tag.includes('aria-describedby="garden-film-description"') || !html.includes(`<figcaption id="garden-film-description">${siteContent[expectedLang].home.media.description}</figcaption>`)) throw new Error(`${route}: silent growth film needs its visual text equivalent`);
    }
    for (const match of html.matchAll(/\bhref="([^"]+)"/g)) {
      const href = match[1];
      if (href.startsWith("https://")) {
        if (href !== repositoryURL && href !== appStoreURL && new URL(href).origin !== publicBaseURL) {
          throw new Error(`${route}: unapproved external link ${href}`);
        }
        continue;
      }
      const target = localTarget(href);
      if (!target || target.startsWith("#") || target === "/assets/site.css") continue;
      if (target.startsWith("/assets/")) {
        if (!outputFiles.includes(target.slice(1))) throw new Error(`${route}: missing asset link ${target}`);
      } else if (!expectedRoutes.includes(target) && target !== "/") {
        throw new Error(`${route}: unresolved internal link ${target}`);
      }
    }
  }

  const publicTextFiles = [...Object.values(routeFiles), ...expectedRoutes.map((route) => markdownPath(route).slice(1)), LLMS_TXT_PATH.slice(1), ...wellKnownFiles.keys()];
  const publicText = (await Promise.all(publicTextFiles.map((file) => readFile(path.join(DIST, file), "utf8")))).join("\n");
  for (const token of ["TODO", "TBD", "lorem ipsum", "App Store badge", "Download now"]) {
    if (publicText.toLowerCase().includes(token.toLowerCase())) throw new Error(`website contains forbidden placeholder or release claim: ${token}`);
  }
  const guidedCopy = {
    "/": ["Three quiet ways to begin.", "42 original English or German practices"],
    "/de": ["Drei ruhige Wege zu beginnen.", "42 originalen englischen oder deutschen Meditationen"],
    "/support": ["live 1.0.1 app and 1.0.2 candidate include 42 original guided practices", "packaged for offline playback"],
    "/de/support": ["Die veröffentlichte Version 1.0.1 und die Kandidatin 1.0.2 enthalten 42 originale", "Offline-Wiedergabe"],
  };
  for (const [route, phrases] of Object.entries(guidedCopy)) {
    const html = await readFile(path.join(DIST, routeFiles[route]), "utf8");
    for (const phrase of phrases) {
      if (!html.includes(phrase)) throw new Error(`${route}: current Guided product copy missing: ${phrase}`);
    }
  }
  const privacyEnglish = await readFile(path.join(DIST, routeFiles["/privacy"]), "utf8");
  const privacyGerman = await readFile(path.join(DIST, routeFiles["/de/privacy"]), "utf8");
  for (const phrase of ["No third-party analytics", "Cloudflare edge", "HTTP 200", "ten visible seconds", "not verified people", "no visitor fields", "no account, backend, or cloud sync", "Microphone access", "excluded from backup", "choose a complete archive in Files", "without uploading it", "13-month policy", "30 days after live removal"]) {
    if (!privacyEnglish.includes(phrase)) throw new Error(`English privacy page missing: ${phrase}`);
  }
  for (const phrase of ["Keine Drittanbieter-Analyse", "Cloudflare-Edge", "HTTP 200", "zehn sichtbare Sekunden", "keine verifizierten Personen", "keine Besucherfelder", "weder Konto, Backend noch Cloud-Synchronisierung", "Mikrofonzugriff", "von Backups ausgeschlossen", "vollständiges Archiv auswählen und lokal wiederherstellen", "ohne sie hochzuladen", "13 Monaten", "30 Tagen nach der Entfernung"]) {
    if (!privacyGerman.includes(phrase)) throw new Error(`German privacy page missing: ${phrase}`);
  }
  const generatedHeaders = await readFile(path.join(DIST, "_headers"), "utf8");
  if (!generatedHeaders.includes("/privacy\n  Referrer-Policy: same-origin") || !generatedHeaders.includes("/de/privacy\n  Referrer-Policy: same-origin")) {
    throw new Error("privacy routes must retain the same-origin referrer policy in generated headers");
  }
  const css = await readFile(path.join(DIST, "assets", "site.css"), "utf8");
  if (/@import|url\s*\(\s*["']?https?:/i.test(css)) throw new Error("website CSS may not import external resources");
  for (const required of ["prefers-reduced-motion: no-preference", "prefers-reduced-motion: reduce", ".hero-atmosphere", ".brand-mark"]) {
    if (!css.includes(required)) throw new Error(`website CSS missing visual/accessibility contract: ${required}`);
  }
  const vercel = JSON.parse(await readFile(path.join(ROOT, "vercel.json"), "utf8"));
  const headers = JSON.stringify(vercel.headers);
  for (const required of ["Content-Security-Policy", "Permissions-Policy", "Referrer-Policy", "X-Content-Type-Options"]) {
    if (!headers.includes(required)) throw new Error(`vercel.json missing security header ${required}`);
  }
  if (!headers.includes("media-src 'self'")) throw new Error("vercel.json must allow only same-origin website media");

  for (const required of [
    'name = "arrivewithin-web"',
    "workers_dev = false",
    "preview_urls = false",
    'directory = "../dist"',
    'binding = "ASSETS"',
    'not_found_handling = "404-page"',
    'html_handling = "drop-trailing-slash"',
    'ANALYTICS_SITE_HOSTNAME = "arrivewithin.com"',
  ]) {
    if (!cloudflareConfig.includes(required)) throw new Error(`edge/wrangler.toml missing required setting: ${required}`);
  }
  const domains = [...cloudflareConfig.matchAll(/\[\[routes\]\]\s*\npattern = "([^"]+)"\s*\ncustom_domain = true/g)].map((match) => match[1]);
  if (JSON.stringify(domains) !== JSON.stringify(["arrivewithin.com", "www.arrivewithin.com"])) {
    throw new Error("edge/wrangler.toml must bind exactly the production apex and www custom domains");
  }
  if (!cloudflareConfig.includes('"/*"') || !cloudflareConfig.includes('"!/assets/*"')) {
    throw new Error("edge/wrangler.toml must route document and unknown paths before static assets");
  }
  const workerSource = await readFile(path.join(ROOT, "edge", "worker.mjs"), "utf8");
  for (const required of ["ASSETS.fetch", "observeDocument(request, response, config, context)", "measurementResponse(request, config, context)", "OPT_OUT_PATH", "OPT_IN_PATH", "negotiatedMarkdown(request, url, env.ASSETS)", "withAgentDiscovery(assetResponse, url)"]) {
    if (!workerSource.includes(required)) throw new Error(`edge/worker.mjs missing required behavior: ${required}`);
  }

  const fullHash = await hashTree(DIST);
  process.stdout.write(`Website validation passed: ${expectedRoutes.length} bilingual routes with content-equivalent Markdown, llms.txt, ${skills.length} digest-bound Agent Skills, Content Signals, exact published media, 31 bound responsive images, 2 provenance-bound brand icons, released CTAs, script-bound previews, ${fullHash.files.length} output files; build SHA-256 ${fullHash.sha256}. Pending-review originals are excluded. Production custom-domain configuration is present; this local build is not deployment proof.\n`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
