mod feishu_cli;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use anyhow::Context;
use chrono::Utc;
use clap::{Parser, Subcommand};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{build_system_prompt, load_skill};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::register_builtin_tools;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, CompanyConfig, UserProfile};
use invoice_core::verifier::verify_invoice;
use invoice_ingest::ofd::parse_ofd_bytes;

use feishu_cli::{build_feishu_connectors, env_or_dotenv, load_dotenv_map, run_feishu_login};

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
    /// Authorize Feishu OAuth locally via browser callback (no `lark-cli` required)
    FeishuLogin {
        #[arg(long, default_value_t = 18725)]
        port: u16,
    },
    /// Run one Agent-Native turn with `OpenAI`-compatible LLM (reads `.env` or env vars)
    Run {
        prompt: String,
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
        && let Ok(cfg) = serde_yaml::from_str::<AppConfig>(&raw)
    {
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
        allowed_download_domains: vec!["jss.com.cn".to_string(), "nuonuo.com".to_string()],
    }
}

fn run_inspect(path: &Path, cfg: &AppConfig) -> anyhow::Result<()> {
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

    let mut active_skills = Vec::new();
    for name in [
        "reconcile-and-pack",
        "railway-12306",
        "ride-hailing-pairing",
        "reimbursement-sheets",
    ] {
        if let Some(s) = load_skill(skills_dir, name) {
            active_skills.push(s);
        }
    }

    let api_key = env_or_dotenv(dotenv, "OPENAI_API_KEY")
        .context("set OPENAI_API_KEY in .env or environment")?;
    let api_base = env_or_dotenv(dotenv, "OPENAI_API_BASE")
        .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
    let model = env_or_dotenv(dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string());

    let (mail_src, appr_prov) = build_feishu_connectors(dotenv, &cli.feishu_token, cfg);
    let llm = Arc::new(OpenAiCompatibleLlm::new(OpenAiConfig {
        api_base,
        api_key,
        model,
    }));
    let mut registry = ToolRegistry::new();
    register_builtin_tools(&mut registry, ledger, cfg, output_dir, mail_src, appr_prov);

    let runtime = AgentRuntime::new(llm, registry);
    let mut session = AgentSession::new(build_system_prompt(&memories, &active_skills), 12);
    let status = runtime
        .start_turn(&mut session, prompt, &StdoutSink)
        .await?;
    eprintln!("Run ended with status: {status:?}");
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    let dotenv = load_dotenv_map(&cli.env_file);
    let cfg = load_config(&cli.config);

    match &cli.command {
        Command::Inspect { path } => run_inspect(path, &cfg),
        Command::FeishuLogin { port } => run_feishu_login(&dotenv, &cli.feishu_token, *port).await,
        Command::Run {
            prompt,
            skills_dir,
            output_dir,
        } => run_agent(prompt, &cli, &dotenv, skills_dir, output_dir.clone(), &cfg).await,
    }
}
