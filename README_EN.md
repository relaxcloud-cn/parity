<div align="center">
  <img src="docs/assets/parity-logo.svg" alt="Parity" width="88" />

  <h1>Parity（对数）</h1>
  <p><b>A local-first, deterministic expense &amp; invoice agent workbench</b><br/>Turns "find → pair → dedupe → paste → print → submit" into a stream of one-click confirmation cards.</p>

  <p>
    <a href="https://github.com/relaxcloud-cn/parity/releases/latest"><img src="https://img.shields.io/github/v/release/relaxcloud-cn/parity?label=Release&color=10B981&sort=semver" alt="Latest Release" /></a>
    <a href="https://github.com/relaxcloud-cn/parity/actions/workflows/ci.yml"><img src="https://github.com/relaxcloud-cn/parity/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981.svg" alt="MIT License" /></a>
    <a href="https://github.com/relaxcloud-cn/parity/stargazers"><img src="https://img.shields.io/github/stars/relaxcloud-cn/parity?style=flat&label=Stars&color=0EA5E9" alt="Stars" /></a>
    <img src="https://img.shields.io/github/downloads/relaxcloud-cn/parity/total?style=flat&label=Downloads&color=F59E0B" alt="Downloads" />
  </p>

  <p>
    <a href="https://github.com/relaxcloud-cn/parity/releases/latest"><img src="https://img.shields.io/badge/%E2%9A%93%20Download-v0.2.1-10B981?style=for-the-badge" alt="Download" /></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/%E2%9A%80%20Start%20in%2030s-0EA5E9?style=for-the-badge" alt="Quick Start" /></a>
    <a href="#features"><img src="https://img.shields.io/badge/%E2%9C%A8%20Full%20Feature%20Tour-7C3AED?style=for-the-badge" alt="Features" /></a>
    <a href="README.md"><img src="https://img.shields.io/badge/%F0%9F%87%A8%F0%9F%87%B3%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-F59E0B?style=for-the-badge" alt="简体中文" /></a>
  </p>
</div>

---

## The 30-second version

<table>
<tr>
<td width="50%" valign="top"><b>Month-end, today</b><br/><br/>Dig through mail for PDFs and OFD files → click every cloud invoice link → manually pair ride-hailing invoices with trip itineraries → worry about a re-issued train ticket being reimbursed twice → paste tickets onto templates → impose pages → fill the approval form by hand.<br/><br/>3 hours, 5 revisions, 1 rejection from finance.</td>
<td width="50%" valign="top"><b>With Parity</b><br/><br/>Drop files into the <b>Inbox</b> → promote them into a batch in one click → the agent runs deterministic checks (dedupe, buyer tax ID, substitute isolation) → anything ambiguous becomes a card you click once → generate 1:1 cover sheets + 2-up A4 imposition → submit after a Dry-Run review.<br/><br/>30 minutes, zero revisions, fully auditable.</td>
</tr>
</table>

**Three non-negotiable guarantees**

1. **No LLM arithmetic.** Every amount is an integer `i64` in minor units. Deduplication, buyer-tax-ID validation, aggregation and page imposition run as deterministic Rust tools backed by a local SQLite ledger.
2. **No silent writes.** External write actions (approval submission, mail sends) must clear a Dry-Run confirmation card backed by a one-shot token.
3. **No data egress by default.** Originals, the ledger and your habit memory live on your machine. Parity only talks to the network when you configure a provider or explicitly pull mail / links.

---

## Product tour

<img src="docs/assets/parity-demo.webp" alt="Parity three-pane workbench: invoice list, AG-UI cards, invoice actions and print" width="880" />

<table>
<tr>
<td width="50%" valign="top"><img src="docs/assets/parity-inbox-light.webp" alt="Inbox (Apple HIG theme)" /><br/><sub><b>Inbox</b> — drop anything in, keep normal / substitute / pending-receipt separate, promote to a batch at month end</sub></td>
<td width="50%" valign="top"><img src="docs/assets/parity-inbox-p5r.webp" alt="Inbox (P5R theme)" /><br/><sub><b>The same screen in P5R</b> — 5 themes × light/dark, every card follows the active theme</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/parity-habit-memory.webp" alt="Expense habit memory" /><br/><sub><b>Habit memory</b> — the agent distills your home city, project mapping and expense policy in the background</sub></td>
<td width="50%" valign="top"><img src="docs/assets/parity-mcp-market.webp" alt="MCP marketplace" /><br/><sub><b>MCP extensions</b> — plug in maps, calendars or a knowledge base with a single API key</sub></td>
</tr>
</table>

<p align="center"><img src="docs/assets/parity-themes.webp" alt="Themes: Apple HIG light, graphite, warm paper, sage, P5R" width="760" /></p>

> The desktop UI currently ships in Simplified Chinese. The CLI, the JSON tool schemas and the architecture are language-neutral — see the [English-friendly surfaces](#faq) below.

---

<a id="features"></a>

## Feature tour

### Ingest — drop it in, keep working
- **Inbox**: PDF / OFD / images land in a triage queue split into *normal · substitute · pending-receipt*, promoted into a batch when the month closes.
- **Many sources**: generic IMAP / POP3 mail, local folders, drag & drop, and cloud invoice short links (with a headless-browser fallback for SPA-only issuers).
- **China e-invoice support out of the box**: 12306 OFD/PDF parsing, ride-hailing invoice + itinerary pairing, local OCR and a multimodal VLM fallback — shipped as ready-to-use connectors and skill packs, not as a hard dependency.

### Verify — ask less, but never mis-compute
- **Two-layer dedupe**: a strong primary key (invoice number / e-ticket number) plus a *business fingerprint* (travel date + train number + origin + destination + fare) matched against your local historical-approval ledger. This is what catches re-issued rail tickets reimbursed months later.
- **Deterministic validation**: buyer name, tax ID, amount and date consistency are judged by a Rust verifier, not by a model.
- **Substitute isolation**: normal invoices, uninvoiced expenses and substitute invoices live in three strictly separated pools, so a legitimate invoice can never be silently used to cover an expense with no receipt. Substitutes still pass buyer and dedupe checks and support multi-invoice allocation.

### Record — configure once
- **Habit memory**: the agent distills home city, office location, project attribution, overtime-taxi and FX rules into *proposed* memories you approve with one click.
- **Foreign receipts & FX**: receipts and card statements without a CN VAT invoice or 18-digit tax ID are still bookable. 16 built-in currencies (plus any 3-letter ISO code) are converted to CNY, and the rate plus the conversion note are persisted for audit.
- **Any model, one protocol**: 27 provider presets (OpenAI / Anthropic / Gemini / DeepSeek / Qwen / Zhipu / Kimi / Doubao / SiliconFlow / OpenRouter / Ollama / LM Studio / llama.cpp…) behind an OpenAI-compatible interface. Keys are stored locally only.

### Deliver — print-ready
- **1:1 cover sheets** rendered without LibreOffice, grouped by expense type into the standard travel / daily / entertainment sheets.
- **2-up A4 imposition** of invoices and itineraries in exact binding order, ready to send to the printer.
- **Dry-Run submission**: the approval packet is reviewed card-by-card (attachments, amounts, business justification) before a single byte leaves the machine.

### Extend — drive it from other tools
- **Streamable HTTP MCP client** with a built-in marketplace (Amap, Baidu Maps, calendar / knowledge base) plus custom servers — add a key and the workbench can call external tools.
- **25 atomic CLI tools + 10 domain skills**: `invoice-cli tool list` exposes every tool's JSON Schema for scripts, CI and external agents. The 10 domain skills ship as Markdown playbooks in `skills/` and are embedded in the binary, so packaged installs get them out of the box.
- **Headless CLI**: batch processing, reconciliation and print-packet rendering all run in CI.

---

## How it compares

| | Spreadsheet by hand | Paste it into ChatGPT / Claude | Traditional expense SaaS | **Parity** |
|---|---|---|---|---|
| Money precision | Floating-point cells, drifts at month end | The model hallucinates totals | Vendor-side math, black-box rules | Integer-cent `i64` + deterministic Rust tools |
| Duplicate claims | Purely human vigilance | Warns, never blocks | Rigid rules | Strong key + business fingerprint, catches re-issued tickets |
| Expenses without a receipt | Buried in a notes column | Mixed in with real invoices | Rejected outright | Three isolated pools; substitutes still validated |
| Data custody | Sheet goes to the cloud | Content goes to the cloud | Everything goes to the cloud | Local-first: originals and ledger stay on your disk |
| External writes | — | Executes immediately | Submits automatically | Dry-Run card + one-shot token required |
| Extensibility | Macros and manual work | Prompt wording | Closed | MCP (Streamable HTTP) + 25 atomic tools + 10 skills |

---

## FAQ

**Q1. Are my real invoices and tax IDs sent to an LLM or a third-party server?**
By default, **no**. Originals, the SQLite ledger and your habit memory are written only to your disk. There are exactly three possible network paths, and all of them are opt-in: ① the model provider you configured, used only so the agent can interpret your natural-language instructions; ② the mailbox or cloud invoice links you explicitly pull; ③ the optional VLM fallback, which only sends an invoice image to the single provider you picked when local OCR failed. Amount arithmetic, dedupe decisions and aggregation always run locally in Rust and never pass through a model. **To run fully offline, point Parity at Ollama or LM Studio.**

**Q2. We don't use Feishu — can we still use it?**
Yes. Feishu is an *optional* connector. What ships enabled: generic IMAP / POP3 ingestion, local folders, drag & drop, and a fully local mode that only does verification, cover sheets and print packets. Feishu adds mail sync, historical-approval reconciliation and Dry-Run submission on top; leaving it unconfigured changes nothing in the core workflow.

**Q3. Does it handle non-Chinese receipts and foreign currencies?**
Yes. Overseas hotels, ride-hailing, airline tickets and SaaS subscriptions usually arrive as a receipt or card statement with no CN VAT invoice and no 18-digit tax ID — Parity does not block them. Register them as `vendor_kind=foreign_receipt`, convert at a reference rate, and confirm the rate through a card when it looks unusual.

**Q4. Do I need an account? Where does the data live?**
No account, no cloud, no Docker. The packaged app keeps its runtime directory in the OS app-data folder (macOS `~/Library/Application Support/dev.invoiceagent.desktop/`, Windows `%APPDATA%\dev.invoiceagent.desktop\`, Linux `~/.local/share/dev.invoiceagent.desktop/`); a source checkout uses `data/` inside the repo. Delete that folder and you have uninstalled Parity completely.

**Q5. Can I use it as a headless tool — no agent, no chat?**
Yes. Every deterministic capability is exposed as an atomic CLI tool (`invoice-cli tool list`): `ledger_upsert`, `dedup_check`, `render_print_packet`, `substitute_pair`, `fx_convert` and more, each with a published JSON Schema.

---

<a id="quick-start"></a>

## Quick start

### A. For users: download → configure a model → collect → print

**① Grab an installer** (the local backend and the auto-updater are bundled — no Docker, no cloud account)

| Platform | Package |
|---|---|
| macOS (Apple Silicon) | `.dmg` |
| Windows (x64) | `.msi` / `.exe` |
| Linux (x64) | `.deb` / `.rpm` / `.AppImage` |

> **macOS says "Parity.app is damaged and can't be opened"?**
> Open-source builds are ad-hoc signed (no Apple notarization), so Gatekeeper quarantines browser downloads. Drag `Parity.app` into `/Applications` and run:
> ```bash
> xattr -dr com.apple.quarantine /Applications/Parity.app
> ```
> (Or cancel and use **System Settings → Privacy & Security → Open Anyway**.)

**② Point it at a model (~30 seconds)**
Settings → Model configuration → pick a provider → paste an API key → save. Keys stay on this machine; Ollama or LM Studio gives you a fully offline setup.

**③ Collect → verify → print → submit**
- Drop PDFs / OFD files / screenshots into the **Inbox**, or connect an IMAP account and pull in one click;
- At month end, tick the invoices you want → *promote into a batch*; the agent verifies deterministically and raises cards only where a human decision is genuinely needed;
- *Generate cover sheets & print packet* → 1:1 sheets + 2-up A4 imposition, ready to print;
- When an approval is needed, review the Dry-Run card first, then submit.

### B. For developers: run it from source

**Prerequisites**: Rust 1.85+ (2024 Edition) · Bun 1.1+ · [just](https://github.com/casey/just)

```bash
git clone https://github.com/relaxcloud-cn/parity.git
cd parity
cp .env.example .env
cp config/rules.example.yaml config/rules.yaml
```

> `.env` and `config/rules.yaml` are gitignored. **Never commit real names, tax IDs or API keys.**

**① Start the local backend** (shared by the desktop app and the web UI — without it the UI stays in demo mode)

```bash
cargo run -p invoice-cli -- serve --addr 127.0.0.1:1421
```

**② Start the frontend workbench**

```bash
cd apps/desktop
bun install
bun run dev          # → http://localhost:1420
```

**③ (Optional) run the full desktop shell**

```bash
cargo install tauri-cli --version '^2'
cd apps/desktop/src-tauri && cargo tauri dev
```

**④ Run the gates**

```bash
just setup-hooks
just ci      # file size + privacy scan + zero hand-written CSS + README media links + rustfmt + clippy -D warnings + web lint + full test suite
```

---

## Architecture

<details>
<summary><b>Show the architecture diagram</b></summary>

```mermaid
flowchart LR
    Sources["Sources\nIMAP / POP3 / Feishu Mail / Files / Cloud Links"] --> Ingest["crates/ingest\nOFD·PDF·Itinerary Pairing·OCR·VLM"]
    Ingest --> Core["crates/core\nSQLite Ledger · Integer Cents · Dedup · Rules"]
    Core --> Agent["crates/agent\nState-Machine Loop · 10 Skills · Deterministic Tools · MCP"]
    Agent --> UI["apps/desktop\nTauri v2 · React 19 · AG-UI Cards"]
    Agent --> CLI["apps/cli\nHeadless Batch & 25 Atomic Tools"]
    Core --> Export["crates/export\nCover Sheets · 2-Up A4 PDF · Excel Summary"]
    Agent --> Connectors["crates/connector-*\nFeishu Dry-Run Approval · Generic Mail"]
```

</details>

## Repository layout

<details>
<summary><b>Show the tree</b></summary>

```text
.
├── Cargo.toml                   # Rust workspace + global Clippy / lint red lines
├── justfile                     # Task runner (lint / test / ci / setup-hooks)
├── config/rules.example.yaml    # Sanitized config template
├── templates/                   # Blank reimbursement cover-sheet baseline
├── prompts/                     # Agent system prompt
├── skills/                      # 10 domain skills (rail, ride-hailing, dedup, sheets, …)
├── agent-skills/                # invoice-cli skill package for external agents
├── scripts/                     # Automated gates (size, privacy, CSS discipline, README media links)
├── crates/
│   ├── core/                    # Domain model, SQLite ledger, dual-layer dedup, rule engine
│   ├── agent/                   # Agent runtime, tool registry, AG-UI event & card protocol, MCP client
│   ├── ingest/                  # Multi-source parsers (OFD/PDF/short links/SPA/OCR/VLM)
│   ├── connector-feishu/        # Feishu connector (mail sync, history audit, dry-run submit)
│   ├── connector-mail/          # Generic IMAP / POP3 connector
│   └── export/                  # Excel summary, high-fidelity cover sheets, 2-up A4 PDF
├── apps/
│   ├── cli/                     # Headless CLI & atomic tool subcommands
│   └── desktop/                 # Tauri v2 + React 19 + Astryx cross-platform workbench
└── docs/                        # Architecture, agent, workflow, frontend and testing docs
```

</details>

## Roadmap

| Planned | Details |
|---|---|
| More inbox & expense connectors | Outlook / Gmail / DingTalk / WeCom / self-hosted expense systems |
| More receipt parsers | International receipt layouts, hotel folios, card statements, more itinerary providers |
| Apple Developer ID notarization | Removes the `xattr` step — install and go |
| MCP ecosystem | Official registry sync, one-click install and version upgrades for community servers |
| Visual rule editor | Turn YAML rules and approval templates into forms |

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/architecture.md) | System overview, crate boundaries, SQLite schema, connectors, print engine |
| [Agent & Skill Design](docs/agent-design.md) | State-machine loop, read/write isolation, deterministic tools, cards, skills |
| [Business Workflow](docs/business-workflow.md) | The six-step reimbursement loop, invoice rules, cover-sheet specs, edge cases |
| [Frontend & AG-UI Design](docs/frontend-agui-design.md) | Three-pane layout, AG-UI event protocol, card schemas, state machines |
| [Development Guidelines](docs/development-guidelines.md) | Coding standards, file/function size caps, privacy red lines, cross-platform builds |
| [Testing Guidelines](docs/testing-guidelines.md) | Google-style testing: behavior over implementation, hermetic and deterministic |
| [Lessons Learned](docs/LESSONS.md) | The Rule of Two ledger that turns past bugs into compile-time or lint guards |
| [Demo Media Script](docs/video-script.md) | The sanitized dataset and shot list behind the README media |

## Privacy & security

- **Sensitive data ignored by default**: `.env`, `config/rules.yaml`, `data/`, `output/`, `*.db`, `*.pdf` and `*.ofd` are excluded in `.gitignore`.
- **Automated privacy gate**: `just check-privacy` (enforced by pre-commit hooks and GitHub Actions) blocks API secrets, real tax IDs, local home paths and custom `.privacy-blocklist` keywords.
- **Vulnerability reporting**: see [SECURITY.md](SECURITY.md).

## Contributing & license

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and make sure `just ci` passes before opening a PR.

<p align="center">
  <img src="https://img.shields.io/badge/Rust-2024%20Edition-orange.svg" alt="Rust 2024" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8.svg" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB.svg" alt="React 19" />
  <img src="https://img.shields.io/badge/Protocol-AG--UI-7C3AED.svg" alt="AG-UI" />
  <img src="https://img.shields.io/badge/Privacy-Local--First-10B981.svg" alt="Local-First" />
</p>

Licensed under the [MIT License](LICENSE).
