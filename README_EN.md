<div align="center">

# Parity

**A Local-First, Agent-Driven Invoice & Reimbursement Workbench Built with Rust, Tauri v2, and AG-UI**

*LLM Agents for intent & coordination · Deterministic Rust for every cent · Interactive AG-UI cards instead of walls of text*

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Rust-2024%20Edition-orange.svg" alt="Rust 2024" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8.svg" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19" />
  <img src="https://img.shields.io/badge/Protocol-AG--UI-7C3AED.svg" alt="AG-UI" />
  <img src="https://img.shields.io/badge/Privacy-Local--First-10B981.svg" alt="Local-First" />
</p>

[简体中文](README.md) | **English**

<br />

<img src="docs/assets/parity-demo.webp" alt="Parity Real Workbench Demo (AG-UI Dedup Cards, Cover Sheet Preview, Approval Dry-Run)" width="880" />

</div>

---

## Why Parity?

Monthly expense reimbursement is repetitive and error-prone: hunting for PDFs, OFDs, and cloud download links across emails, pairing ride-hailing invoices with trip itineraries, checking whether a re-issued train ticket was already claimed within the past 180 days, formatting reimbursement cover sheets, laying out printable pages, and submitting approval forms.

**Parity** turns this into a deterministic, human-in-the-loop workflow:

- **Zero LLM Math**: All monetary values are stored and computed in integer cents (`i64`). Deduplication, buyer tax-ID validation, ledger persistence, and PDF export are executed strictly by deterministic Rust tools backed by local SQLite.
- **Cards Over Chat Walls**: Duplicate alerts, expense categorization, missing justification fields, print previews, and approval dry-runs are rendered as clickable **AG-UI cards**.
- **Local-First & Privacy-Safe**: Invoices, ledgers, and personal habit memory stay on your machine. Every external write action requires explicit Dry-Run card confirmation.

---

## Key Features

| Area | Highlights |
|---|---|
| **Multi-Source Ingestion** | Feishu Mail, generic IMAP, and local drag-and-drop. Built-in 12306 OFD/PDF parsing, ride-hailing invoice + itinerary pairing, cloud short-link fetching (with headless SPA fallback), and VLM fallback. |
| **Dual-Layer Deduplication** | Combines invoice-number primary keys with business-fingerprint matching (travel date + train number + route + fare) against historical approvals to catch cross-period re-issued tickets. |
| **Substitute Invoice Verification** | Handles domestic uninvoiced expenses (parking, small purchases, payment screenshots) by strictly isolating normal invoices, uninvoiced expenses, and the substitute pool so regular invoices are never misappropriated. Substitute invoices still pass buyer tax-ID and dedup checks, supporting multi-ticket allocation and AG-UI card confirmation (actual-paid by default or ticket-face, preserving original expense purpose). |
| **AG-UI Desktop Workbench** | Cross-platform Tauri v2 app (Linux / macOS / Windows) featuring a 3-pane workbench and Meta Astryx multi-theme support (Apple HIG themes + P5R editorial theme). |
| **Print-Ready PDF Engine** | Renders standard reimbursement cover sheets with zero LibreOffice dependency and imposes invoices + itineraries 2-up on A4 pages in exact binding order. |
| **Pluggable Connectors & Skills** | Decoupled `InvoiceSource` and `ApprovalProvider` traits, 10 built-in domain skills, and a headless CLI ready for scripts or external agents. |

---

## Architecture

```mermaid
flowchart LR
    Sources["Sources\nFeishu Mail / IMAP / Local Files / Cloud Links"] --> Ingest["crates/ingest\nOFD · PDF · Pairing · VLM Fallback"]
    Ingest --> Core["crates/core\nSQLite Ledger · Integer Cents · Dedup · Rules"]
    Core --> Agent["crates/agent\nState Machine Loop · 10 Skills · Tools"]
    Agent --> UI["apps/desktop\nTauri v2 · React 19 · AG-UI Cards"]
    Agent --> CLI["apps/cli\nHeadless Batch & Atomic Subcommands"]
    Core --> Export["crates/export\nCover Sheets · 2-Up A4 PDF · Excel Summary"]
    Agent --> Connectors["crates/connector-*\nApproval Dry-Run · Mail Sync"]
```

---

## Quick Start

### Download Desktop Installer (Recommended)

Download the prebuilt desktop app from [GitHub Releases](https://github.com/relaxcloud-cn/parity/releases/latest) (macOS Apple Silicon `.dmg`, Windows `.exe`/`.msi`, Linux `.deb`/`.rpm`/`.AppImage`). Each package bundles the embedded local backend and built-in auto-updater.

> **macOS shows `"Parity.app" is damaged and can't be opened`?**
> Open-source builds are currently ad-hoc signed (not Apple-notarized), so macOS Gatekeeper blocks browser-downloaded copies carrying `com.apple.quarantine`. After dragging `Parity.app` into `/Applications`, run:
> ```bash
> xattr -dr com.apple.quarantine /Applications/Parity.app
> ```
> (Prefix with `sudo` if prompted for permissions, or open **System Settings → Privacy & Security** and click **Open Anyway** next to `Parity.app`.)

### Build from Source

#### Prerequisites

- **Rust** 1.85+ (2024 Edition)
- **Bun** 1.1+ (for desktop frontend development)
- **just** ([casey/just](https://github.com/casey/just))

### 1. Clone and Configure Local Templates

```bash
git clone https://github.com/relaxcloud-cn/parity.git
cd parity

cp .env.example .env
cp config/rules.example.yaml config/rules.yaml
```

> `.env` and `config/rules.yaml` are gitignored by default. Never commit real names, tax IDs, or API credentials.

### 2. Install Git Hooks and Run CI Checks

```bash
just setup-hooks
just ci
```

`just ci` runs file-size limits, privacy leak checks, CSS hygiene gates, `cargo fmt`, `cargo clippy -D warnings`, frontend TypeScript/Biome checks, and the full workspace test suite.

### 3. Run the CLI or Desktop App

```bash
# Inspect headless CLI commands
cargo run -p invoice-cli -- --help

# Launch the Tauri desktop workbench in dev mode
cd apps/desktop
bun install
bun run dev
```

---

## Workspace Layout

```text
.
├── Cargo.toml                   # Rust Workspace & strict Clippy/Rust lints
├── justfile                     # Unified task runner (lint / test / ci / setup-hooks)
├── config/rules.example.yaml    # Sanitized config template
├── templates/                   # Blank reimbursement cover-sheet template
├── prompts/                     # Agent system prompt
├── skills/                      # 10 domain skills (12306, ride-hailing, dedup, sheets, etc.)
├── agent-skills/                # External invoice-cli skill package
├── scripts/                     # Automated gates (size, privacy, CSS discipline)
├── crates/
│   ├── core/                    # Domain model, SQLite ledger, dual-layer dedup, rule engine
│   ├── agent/                   # Agent runtime, tool registry, AG-UI event & card protocol
│   ├── ingest/                  # Multi-source parsers (OFD/PDF/short-links/SPA/VLM)
│   ├── connector-feishu/        # Feishu OpenAPI connector (mail sync, history audit, dry-run)
│   ├── connector-mail/          # Standard IMAP mail connector
│   └── export/                  # Excel summary, cover sheets, 2-up A4 printable PDF
├── apps/
│   ├── cli/                     # Headless CLI & atomic tool subcommands
│   └── desktop/                 # Tauri v2 + React 19 + Astryx desktop workbench
└── docs/                        # Architecture, Agent, Workflow, Frontend & Testing docs
```

---

## Documentation

| Document | Description |
|---|---|
| [Architecture](docs/architecture.md) | System overview, crate boundaries, SQLite schema, connectors, and print engine |
| [Agent & Skills Design](docs/agent-design.md) | State-machine loop, read/write isolation, deterministic tools, cards, and skills |
| [Business Workflow](docs/business-workflow.md) | 6-step reimbursement loop, invoice rules, cover-sheet specs, and edge cases |
| [Frontend & AG-UI Design](docs/frontend-agui-design.md) | 3-pane desktop layout, AG-UI event stream, card schemas, and state machines |
| [Development Guidelines](docs/development-guidelines.md) | Coding standards, file/function size caps, privacy red lines, and builds |
| [Testing Guidelines](docs/testing-guidelines.md) | Google-style testing: test behavior, avoid over-mocking, hermetic & deterministic |
| [Lessons Learned](docs/LESSONS.md) | Rule of Two ledger turning past bugs into automated compile/lint/test guards |
| [Demo Video Script](docs/video-script.md) | Storyboard, sanitized demo data, and narration script for the 1080p intro video |

---

## Privacy & Security

- **Sensitive data ignored by default**: `.env`, `config/rules.yaml`, `data/`, `output/`, `*.db`, `*.pdf`, and `*.ofd` are excluded in `.gitignore`.
- **Automated privacy gate**: `just check-privacy` (enforced via pre-commit hooks and GitHub Actions CI) blocks API secrets, real tax IDs, local home paths, and custom `.privacy-blocklist` keywords.
- **Vulnerability reporting**: See [SECURITY.md](SECURITY.md).

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and make sure `just ci` passes before opening a PR.

Licensed under the [MIT License](LICENSE).
