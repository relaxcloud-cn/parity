# Changelog

All notable changes to **Parity（对数）** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Open-source documentation suite: bilingual `README.md` / `README_EN.md`, `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and GitHub Actions CI & Issue/PR templates.
- Strengthened `scripts/check-privacy.sh` to guard against `pipefail` false negatives and local personal path leaks.
- 1080p product walkthrough video script and sanitized demo storyboard (`docs/video-script.md`).

## [0.1.0] - 2026-12-07

### Added
- **Core Ledger (`crates/core`)**: SQLite-backed local ledger with integer-cent (`i64`) accounting, dual-layer deduplication (invoice number + business fingerprint), and rule/habit memory engine.
- **Multi-Source Ingest (`crates/ingest`)**: 12306 OFD/PDF parser, ride-hailing invoice + itinerary pairing, cloud short-link downloader with headless SPA fallback, and VLM OCR fallback.
- **Agent Runtime & AG-UI (`crates/agent`)**: State-machine agent loop, deterministic financial tools, 10 built-in domain skills, and structured AG-UI confirmation cards.
- **Connectors (`crates/connector-feishu`, `crates/connector-mail`)**: Pure-Rust Feishu OpenAPI connector (paginated mail sync, approval history reconciliation, Dry-Run submission) and generic IMAP mail connector.
- **Print & Export (`crates/export`)**: Zero-LibreOffice standard reimbursement cover-sheet renderer, 2-up A4 binding-order PDF imposition, and Excel summary export.
- **Desktop & CLI (`apps/desktop`, `apps/cli`)**: Tauri v2 + React 19 + Meta Astryx multi-theme 3-pane workbench (Apple HIG & P5R themes) and headless atomic CLI.
