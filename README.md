# Arrive Within

Arrive Within is a free, bilingual meditation app for iPhone and iPad. A configurable timer, an open-ended stopwatch, private reflections, and a deterministic living garden all work without an account. Every qualifying practice becomes one immutable event; the same event history always grows the same garden. The repository contains the complete original English/German guided-practice source. Version 1.0.1 build 18 is live on the [App Store](https://apps.apple.com/app/id6800192697).

<p align="center">
  <img src="Marketing/AppStoreScreenshots/exports/en-US/iphone-6.9/01-growth-rhythm-en-us-iphone-6.9-1320x2868.png" width="31%" alt="Arrive Within's private practice rhythm on iPhone">
  &nbsp;
  <img src="Marketing/AppStoreScreenshots/exports/en-US/iphone-6.9/02-growth-take-root-en-us-iphone-6.9-1320x2868.png" width="31%" alt="Arrive Within practice becoming lasting Garden growth">
</p>

[Watch the silent garden-growth film](Marketing/PublicMedia/output/garden-growth-v1.mp4) · [Source](https://github.com/p0s/arrive-within) · [Architecture](docs/architecture/OVERVIEW.md) · [Contributing](CONTRIBUTING.md) · [Privacy](https://plomsen.com/apps/arrive-within/#privacy)

## Project status

The live 1.0.1 listing includes 42 English and 42 German guided meditations, bound transcripts, and one optional non-consumable purchase for four Garden material styles. Its second App Store image still shows two dark Gardens. The current English and German iPhone exports now show a dark Garden behind a light Garden; iPad source capture, the complete 24-image matrix, and human review remain open before any new attachment. The corrected Quiet Threshold B icon is in the current repository; its inclusion in a new distributed build still needs exact archive and storefront proof. C — Twilight Refuge is the only shipping garden; A/B remain non-shipping source references.

Version 1.0.1 is currently available at the country-neutral URL above. Any follow-up version remains a separate candidate until Apple approves it and a storefront readback confirms availability.

## What is here

- Timer, stopwatch, and the inline offline bilingual Guided library are available in the released app.
- Exactly 42 original guided concepts with approved English and German narration, transcripts, and provenance in `Content/guided`.
- A monotonic, persisted session state machine with exact-once completion.
- Permanent deterministic garden progression, a typed Swift/TypeScript bridge, bounded Three.js rendering, recovery, and a native fallback.
- Private text and voice journal paths with recoverable local drafts, on-device transcription, search, edit, complete archive export/restore, and deletion.
- Journey, history, statistics, milestones, selectable variants, reminders, app-local language selection, and adaptive iPad navigation.
- Source for Siri, Shortcuts, Spotlight, and Action button actions in English and German that start a silent or guided practice and pause or resume the live practice; finishing and private data stay in the app. These actions are not in a released build yet (see [ADR-0015](docs/architecture/ADR-0015-siri-practice-actions.md)).
- Local-only protected storage in 1.0 and one public-safe, fail-closed adapter for future private CloudKit work.
- Reproducible website, public-media, app-icon-concept, and 24-image App Store screenshot workstreams.

## Privacy in one paragraph

The app has no account, ads, analytics, attribution, tracking, custom backend, cloud sync, or runtime AI. Product data stays on the device unless the user deliberately shares an export through Apple's system share sheet; a selected restore archive is read locally and is not uploaded. Journal transcription is on device. Read the [published privacy policy](https://plomsen.com/apps/arrive-within/#privacy).

## Build locally

Requirements:

- macOS with Xcode 27.2 or later and its iOS 27 SDK; the app still runs on iOS 18 and later;
- Swift 6 and XcodeGen 2.46 or later;
- Node.js 26.13.0 and pnpm 12.16.1, matching the package manifests;
- XcodeGen, FFmpeg/ffprobe, jq, and verified local Chrome for the complete local gate;
- no paid Apple account for simulator and unsigned local verification.

Install JavaScript dependencies from the pinned lockfiles:

```sh
pnpm --dir Renderer install --frozen-lockfile
pnpm --dir Marketing/AppStoreScreenshots install --frozen-lockfile
```

Browser checks and media exports use a maintained local Chrome instance through the [local verifier interface](Marketing/AppStoreScreenshots/BROWSER.md). Configure it locally before running browser checks; no bundled browser download is required.

Build the renderer before generating the Xcode project, then run the portable checks:

```sh
pnpm --dir Renderer verify
xcodegen generate
swift test --package-path Packages/ArriveWithinCore
python3 scripts/validate_guided_content.py
node scripts/validate_localizations.mjs
```

Open `ArriveWithin.xcodeproj`, select the shared `ArriveWithin` scheme, and run an iPhone or iPad simulator. Version 1.0 is local-only and does not need private credentials.

For the shared iPhone smoke journey, run `./scripts/verify` after project
generation. See [verification commands and acceptance states](docs/qa/VERIFICATION.md)
for offline checks, iPad coverage, reminder recovery, and evidence limits.

The complete local gate is:

```sh
./scripts/check
```

It includes full 84-track source validation and an unsigned iOS build, and therefore requires Xcode. The strict pre-TestFlight package gate is `ARRIVE_WITHIN_GUIDED_GATE=device-candidate ./scripts/check`; the submitted build-16 source passed that gate before archive and upload. Apple approval, public storefront readback, and independent exact-build physical library/audio confirmation remain separate. Simulator UI tests use the repository’s serialized guarded runner; do not start overlapping XCTest or simulator-control processes.

## Safe local configuration

`Config/Base.xcconfig` deliberately contains no team, profile, entitlement, or CloudKit container. Maintainers may copy `Config/Local.example.xcconfig` to ignored `Config/Local.xcconfig` for authorized local signing values only; version 1.0 does not bind the ignored entitlement file. Never commit local configuration, credentials, profiles, model weights, private voice material, or reference assets.

## Contribute to the product

This is the Arrive Within product repository, not a generic starter. Improvements to native behavior, renderer reliability/performance, original art, English/German guidance, localization, accessibility, privacy, and evidence-backed testing are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), then use the focused guides under [`docs/contributing`](docs/contributing/).

## Licenses

Project-owned code, documentation, and build tooling are licensed under [MIT](LICENSE). Covered original media is licensed separately under [CC BY 4.0](docs/legal/MEDIA_LICENSE.md). Bundled and development dependencies retain their own licenses and notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); that notice file is also packaged with the app. These licenses do not grant trademark rights in the Arrive Within name, selected app icon, trade dress, or official identity.
