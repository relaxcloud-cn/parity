mod agents;
mod atomic_cli;
mod feishu_cli;
mod mail_accounts_store;
mod settings_store;
mod web;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use anyhow::Context;
use chrono::Utc;
use clap::{Parser, Subcommand};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{PromptCapabilities, discover_skill_catalog};
use invoice_agent::telemetry::TelemetrySink;
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::{
    register_builtin_tools, register_mail_sources, register_ocr_fallback_tools,
};
use invoice_agent::truncate::ArtifactStore;
use invoice_core::db::Ledger;
use invoice_core::model::{
    AppConfig, CompanyConfig, UserProfile, default_allowed_download_domains,
};
use invoice_core::verifier::verify_invoice;
use invoice_ingest::ofd::parse_ofd_bytes;

use atomic_cli::{AtomicCliEnv, BatchCommand, ToolCommand, run_batch_command, run_tool_command};
use feishu_cli::{build_feishu_connectors, env_or_dotenv, load_dotenv_map, run_feishu_login};
use web::{WebServerConfig, run_web_server};

#[derive(Parser, Debug)]
#[command(
    name = "invoice-cli",
    about = "Invoice Agent headless CLI for testing, inspection & real Agent runs"
)]
struct Cli {
    /// Path to config yaml (defaults to config/rules.yaml or fallback example)
    #[arg(long, default_value = "config/rules.yaml")]
    config: PathBuf,

    /// Path to `SQLite` ledger database
    #[arg(long, default_value = "data/ledger.db")]
    db: PathBuf,

    /// Path to local `.env` file
    #[arg(long, default_value = ".env")]
    env_file: PathBuf,

    /// Path to local Feishu OAuth token file
    #[arg(long, default_value = "data/feishu_token.json")]
    feishu_token: PathBuf,

    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand, Debug)]
enum Command {
    /// Deterministically parse & verify a local OFD invoice file (zero LLM cost)
    Inspect { path: PathBuf },
    /// Authorize Feishu OAuth via Device Flow QR code (zero callback URL needed)
    FeishuLogin,
    /// Run one Agent-Native turn with `OpenAI`-compatible LLM (reads `.env` or env vars)
    Run {
        prompt: String,
        #[arg(long, default_value = "skills")]
        skills_dir: PathBuf,
        #[arg(long, default_value = "output")]
        output_dir: PathBuf,
    },
    /// Manage reimbursement batches in the local `SQLite` ledger (JSON output)
    Batch {
        #[command(subcommand)]
        command: BatchCommand,
    },
    /// Discover schemas and invoke deterministic atomic tools directly (JSON output)
    Tool {
        #[command(subcommand)]
        command: ToolCommand,
        #[arg(long, default_value = "output")]
        output_dir: PathBuf,
    },
    /// Start local HTTP/NDJSON bridge so the web UI connects to real ledger, Feishu & LLM
    Serve {
        #[arg(long, default_value = "127.0.0.1:1421")]
        addr: String,
        #[arg(long, default_value = "skills")]
        skills_dir: PathBuf,
        #[arg(long, default_value = "output")]
        output_dir: PathBuf,
    },
}

struct StdoutSink;

impl EventSink for StdoutSink {
    fn emit(&self, event: AgUiEvent) {
        if let Ok(line) = serde_json::to_string(&event) {
            println!("{line}");
        }
    }
}

fn load_config(path: &Path) -> AppConfig {
    if let Ok(raw) = std::fs::read_to_string(path)
        && let Ok(mut cfg) = serde_yaml::from_str::<AppConfig>(&raw)
    {
        if cfg.allowed_download_domains.is_empty() {
            cfg.allowed_download_domains = default_allowed_download_domains();
        }
        return cfg;
    }
    AppConfig {
        profile: UserProfile {
            name: "张三".to_string(),
            department: "技术部".to_string(),
            title: "工程师".to_string(),
        },
        company: CompanyConfig {
            buyer_name: "示例科技有限公司".to_string(),
            buyer_tax_id: "91110000XXXXXXXXXX".to_string(),
        },
        allowed_download_domains: default_allowed_download_domains(),
        workflow: invoice_core::model::WorkflowPreferences::default(),
    }
}

fn run_inspect(path: &Path, cfg: &AppConfig) -> anyhow::Result<()> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
        let t0 = std::time::Instant::now();
        let engine = invoice_ingest::ocr::RapidOcrEngine::new("data/models/ocr");
        let text = invoice_ingest::ocr::recognize_image_or_pdf(&engine, path)?;
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "mode": "local_ocr",
                "engine": invoice_ingest::ocr::OcrEngine::name(&engine),
                "elapsed_ms": u64::try_from(t0.elapsed().as_millis()).unwrap_or(u64::MAX),
                "text": text,
            }))?
        );
        return Ok(());
    }
    let bytes =
        std::fs::read(path).with_context(|| format!("failed to read {}", path.display()))?;
    let parsed = parse_ofd_bytes(&bytes, "cli_local", path.display().to_string(), Utc::now())?;
    let issues = verify_invoice(&parsed.invoice, &cfg.company, parsed.net_amount_cents);
    println!(
        "{}",
        serde_json::to_string_pretty(&serde_json::json!({
            "invoice": parsed.invoice,
            "net_amount_cents": parsed.net_amount_cents,
            "verification_issues": issues,
        }))?
    );
    Ok(())
}

async fn run_agent(
    prompt: &str,
    cli: &Cli,
    dotenv: &HashMap<String, String>,
    skills_dir: &Path,
    output_dir: PathBuf,
    cfg: &AppConfig,
) -> anyhow::Result<()> {
    if let Some(parent) = cli.db.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let ledger = Arc::new(Mutex::new(Ledger::open(&cli.db)?));
    let memories = ledger
        .lock()
        .map_err(|_| anyhow::anyhow!("ledger lock poisoned"))?
        .list_memories()?;

    let skill_catalog = discover_skill_catalog(skills_dir);

    let api_key = env_or_dotenv(dotenv, "OPENAI_API_KEY")
        .context("set OPENAI_API_KEY in .env or environment")?;
    let api_base = env_or_dotenv(dotenv, "OPENAI_API_BASE")
        .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
    let model = env_or_dotenv(dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string());

    let (feishu_mail, raw_appr_prov) = build_feishu_connectors(dotenv, &cli.feishu_token, cfg);
    let appr_prov = if cfg.workflow.use_feishu_approval {
        raw_appr_prov
    } else {
        None
    };
    let mut mail_sources = Vec::new();
    if let Some(src) = feishu_mail {
        mail_sources.push(src);
    }
    let mail_path = mail_accounts_store::mail_accounts_path_from(&cli.feishu_token);
    mail_sources.extend(mail_accounts_store::build_generic_mail_sources(
        &mail_path, cfg,
    ));

    let caps = PromptCapabilities {
        has_feishu_mail: !mail_sources.is_empty(),
        has_feishu_approval: appr_prov.is_some(),
        enable_substitute_invoices: cfg.workflow.enable_substitute_invoices,
        need_paper_sheet: cfg.workflow.need_paper_sheet,
    };
    let vision_support = invoice_agent::vision::parse_vision_override(
        env_or_dotenv(dotenv, "OPENAI_SUPPORTS_VISION").as_deref(),
    )
    .unwrap_or_else(|| invoice_agent::vision::infer_vision_support(&model));
    let llm = Arc::new(
        OpenAiCompatibleLlm::new(OpenAiConfig {
            api_base,
            api_key,
            model,
        })
        .with_vision_support(vision_support),
    );
    let mut registry = ToolRegistry::new();
    register_builtin_tools(&mut registry, ledger, cfg, output_dir, None, appr_prov);
    register_mail_sources(&mut registry, mail_sources);
    if vision_support == invoice_agent::vision::VisionSupport::Unsupported {
        let ocr = Arc::new(invoice_ingest::ocr::RapidOcrEngine::new("data/models/ocr"));
        register_ocr_fallback_tools(&mut registry, cfg, ocr);
    }

    let telemetry = Arc::new(TelemetrySink::new(
        "data/logs/invoice-agent.jsonl",
        "data/traces",
    ));
    let runtime = AgentRuntime::new(llm, registry)
        .with_telemetry(Arc::clone(&telemetry))
        .with_artifact_store(Arc::new(ArtifactStore::new("data/artifacts")));
    let mut session = AgentSession::new(
        agents::build_reimbursement_agent_prompt(&memories, &skill_catalog, caps),
        agents::MAIN_AGENT_MAX_STEPS,
    );
    let status = runtime
        .start_turn(&mut session, prompt, &StdoutSink)
        .await?;
    eprintln!(
        "Run ended: {status:?}\nTrace: {}\nLog  : {}",
        telemetry.trace_path(&session.run_id).display(),
        telemetry.log_path().display()
    );
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    let dotenv = load_dotenv_map(&cli.env_file);
    let cfg = load_config(&cli.config);

    match &cli.command {
        Command::Inspect { path } => run_inspect(path, &cfg),
        Command::FeishuLogin => run_feishu_login(&dotenv, &cli.feishu_token).await,
        Command::Run {
            prompt,
            skills_dir,
            output_dir,
        } => run_agent(prompt, &cli, &dotenv, skills_dir, output_dir.clone(), &cfg).await,
        Command::Batch { command } => run_batch_command(command, &cli.db),
        Command::Tool {
            command,
            output_dir,
        } => {
            let env = AtomicCliEnv {
                db_path: &cli.db,
                config_path: &cli.config,
                feishu_token_path: &cli.feishu_token,
                output_dir,
                dotenv: &dotenv,
                cfg: &cfg,
            };
            run_tool_command(command, &env).await
        }
        Command::Serve {
            addr,
            skills_dir,
            output_dir,
        } => {
            run_web_server(
                WebServerConfig {
                    addr: addr.clone(),
                    db_path: cli.db.clone(),
                    env_file: cli.env_file.clone(),
                    config_path: cli.config.clone(),
                    feishu_token_path: cli.feishu_token.clone(),
                    skills_dir: skills_dir.clone(),
                    output_dir: output_dir.clone(),
                },
                &dotenv,
                &cfg,
            )
            .await
        }
    }
}
