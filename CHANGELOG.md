# Changelog

All notable changes to **Parity（对数）** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.2] - 2026-12-10

### Added
- Product-grade README suite: value-first hero with logo, live Release / CI / License / Stars / Downloads badges and download CTAs, a screenshot gallery (Inbox, habit memory, MCP marketplace, theme matrix), a "how it compares" table, and an FAQ that answers the privacy, non-Feishu and foreign-currency questions directly.
- `README_EN.md` rewritten as a global-facing narrative (local-first deterministic expense & invoice agent workbench), with China e-invoice support repositioned as an optional ready-to-use connector and skill pack.
- `docs/assets/parity-logo.svg` extracted from the desktop brand mark for documentation use.
- **New automated gate `scripts/check-readme-assets.sh`**: verifies that every local asset path referenced by `README.md` / `README_EN.md` really exists, and that no file under `docs/assets/` is left unreferenced (orphan media = stale media). Wired into `just lint`, the Git `pre-commit` hook and the CI / Release workflows, and recorded as `L-007` in `docs/LESSONS.md`.
- **macOS Developer ID signing and Apple notarization**: added `apps/desktop/src-tauri/entitlements.plist` (XML plist with the hardened-runtime entitlements WKWebView needs), release-workflow steps that import the Developer ID certificate into a CI keychain, prepare notarization credentials (App Store Connect API key or Apple ID + app-specific password), and explicitly verify the stapled ticket with `xcrun stapler validate` - a green build alone does not prove notarization. Builds without Apple secrets still fall back to an unsigned (ad-hoc) bundle, and a new `scripts/check-macos-signing.sh` gate keeps the setup from silently rotting.
- **Runtime assets now ship inside the binary**: the 10 domain skills (`skills/`, 15 files) and the agent system prompt (`prompts/system.md`) are embedded with `include_str!` and materialized into the runtime root at startup, so packaged desktop installs no longer lose the whole skill catalogue (previously `skills/` was absent in packaged builds and the prompt silently fell back to a reduced rule set). Recorded as `L-008` in `docs/LESSONS.md`.

### Changed
- `docs/video-script.md` rewritten to describe the media that actually ships (the real P5R workbench recording plus the new static screenshots) and to drop the retired synthetic 1080p promo video; the README documentation index now points at the media script instead of a stale video storyboard.

### Fixed
- **Packaged desktop installs now ship the domain skills**: `crates/agent::embedded_assets` embeds `skills/` + `prompts/system.md` into the binary; `bootstrap.rs` refreshes them on every packaged start (so app upgrades pick up new skill revisions) while a repository checkout only gets missing files filled in, never overwriting local edits.

## [0.2.1] - 2026-12-09

### Added
- **Inbox role filtering**: the desktop Inbox can now be filtered by invoice role — normal invoice / substitute / pending-receipt — making triage explicit instead of implicit.
- **`rail_route_lookup` native tool**: deterministic rail route lookup without leaving the agent loop.

### Fixed
- **Auto-updater**: read `APP_VERSION` from `package.json` and sanitize release notes before rendering the update banner (recorded as `L-006` in `docs/LESSONS.md`).
- **Chromium CDP ingestion**: extended the headless-browser startup timeout and kept the CI test hermetic.

## [0.2.0] - 2026-12-09

### Added
- **Streamable HTTP MCP client**: remote MCP endpoints, `tools/list` discovery, cached tool registration and a built-in MCP marketplace in settings (Amap / Baidu Maps / calendar & knowledge base presets) plus custom server support.
- **Invoice Inbox**: a dedicated triage queue for incoming invoices with drag & drop, cloud-link assist, QR placeholder merging, quick actions, an invoice context menu and per-role separation of normal / substitute / pending-receipt tickets.
- **Habit memory coaching**: background distillation of reusable expense rules into reviewable memory suggestions, surfaced in a dedicated memory view.
- **Chromium CDP auto-download**: headless-browser fallback for SPA-only cloud invoice issuers, reusing the workbench chat UI for the download flow.
- **Redesigned LLM settings**: a unified provider combobox with vendor logos covering 27 providers, model discovery and endpoint probing.
- **Built-in invoice download window**: billing details are auto-filled from the company profile instead of being copied by hand.

### Changed
- **Expense type vs. description** are now first-class fields, and the print export aligns to the 1/2 A4 imposition layout.
- **Feishu decoupled** from the UI, approval routes and connector registry, so it is now strictly an optional connector.
- **Unified SSE readers, timeline reducer and mail source builder**, plus removal of dead code and decorative effects.

## [0.1.0] - 2026-12-08

### Added
- **Core Ledger (`crates/core`)**: SQLite-backed local ledger with integer-cent (`i64`) accounting, dual-layer deduplication (invoice number + business fingerprint), and rule/habit memory engine.
- **Multi-Source Ingest (`crates/ingest`)**: 12306 OFD/PDF parser, ride-hailing invoice + itinerary pairing, cloud short-link downloader with headless SPA fallback, and VLM OCR fallback.
- **Agent Runtime & AG-UI (`crates/agent`)**: State-machine agent loop, deterministic financial tools, 10 built-in domain skills, and structured AG-UI confirmation cards.
- **Connectors (`crates/connector-feishu`, `crates/connector-mail`)**: Pure-Rust Feishu OpenAPI connector (paginated mail sync, approval history reconciliation, Dry-Run submission) and generic IMAP mail connector.
- **Print & Export (`crates/export`)**: Zero-LibreOffice standard reimbursement cover-sheet renderer, 2-up A4 binding-order PDF imposition, and Excel summary export.
- **Desktop & CLI (`apps/desktop`, `apps/cli`)**: Tauri v2 + React 19 + Meta Astryx multi-theme 3-pane workbench (Apple HIG & P5R themes) and headless atomic CLI.
