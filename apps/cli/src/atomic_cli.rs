use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use anyhow::{Context, bail};
use chrono::{Datelike, Utc};
use clap::Subcommand;
use invoice_agent::runtime::AgentSession;
use invoice_agent::tool::{ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry};
use invoice_agent::tools::{
    register_builtin_tools, register_config_tools, register_mail_sources,
    register_ocr_fallback_tools,
};
use invoice_core::db::{Ledger, WorkbenchSessionRecord};
use invoice_core::model::AppConfig;
use invoice_ingest::ocr::RapidOcrEngine;
use serde::Serialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::feishu_cli::build_feishu_connectors;
use crate::mail_accounts_store::{build_generic_mail_sources, mail_accounts_path_from};

#[derive(Subcommand, Debug)]
pub enum BatchCommand {
    /// List reimbursement batches in the local `SQLite` ledger as JSON
    List,
    /// Create a new reimbursement batch and return its threadId as JSON
    Create {
        /// Optional human-readable batch title (defaults to current year/month)
        #[arg(long)]
        title: Option<String>,
    },
}

#[derive(Subcommand, Debug)]
pub enum ToolCommand {
    /// List deterministic atomic tools available to external agents
    List {
        /// Only show read-only tools (excludes `LocalWrite` and `ExternalWrite`)
        #[arg(long)]
        read_only: bool,
    },
    /// Print the full JSON Schema and permission metadata of a single tool
    Schema { name: String },
    /// Execute a deterministic atomic tool directly and print JSON to stdout
    Call {
        /// Tool name from `invoice-cli tool list`
        name: String,
        /// Explicit batch/thread ID for batch-scoped tools
        #[arg(long)]
        batch: Option<String>,
        /// Tool arguments as inline JSON object
        #[arg(long)]
        args: Option<String>,
        /// Read tool arguments JSON from a file path
        #[arg(long)]
        args_file: Option<PathBuf>,
        /// Read tool arguments JSON from stdin
        #[arg(long)]
        stdin: bool,
        /// Enforce read-only mode (reject `LocalWrite` and `ExternalWrite` tools)
        #[arg(long)]
        read_only: bool,
    },
}

#[derive(Debug)]
pub struct AtomicCliEnv<'a> {
    pub db_path: &'a Path,
    pub config_path: &'a Path,
    pub feishu_token_path: &'a Path,
    pub output_dir: &'a Path,
    pub dotenv: &'a HashMap<String, String>,
    pub cfg: &'a AppConfig,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ToolListItem {
    name: String,
    permission: ToolPermission,
    callable: bool,
    description: String,
}

fn open_ledger(db_path: &Path) -> anyhow::Result<Arc<Mutex<Ledger>>> {
    if let Some(parent) = db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    Ok(Arc::new(Mutex::new(Ledger::open(db_path)?)))
}

fn default_batch_title() -> String {
    let now = Utc::now();
    format!("{}年{}月报销", now.year(), now.month())
}

pub fn run_batch_command(cmd: &BatchCommand, db_path: &Path) -> anyhow::Result<()> {
    let ledger = open_ledger(db_path)?;
    let out = execute_batch_command(cmd, &ledger)?;
    println!("{}", serde_json::to_string_pretty(&out)?);
    Ok(())
}

pub fn execute_batch_command(
    cmd: &BatchCommand,
    ledger: &Arc<Mutex<Ledger>>,
) -> anyhow::Result<Value> {
    match cmd {
        BatchCommand::List => {
            let sessions = ledger
                .lock()
                .map_err(|_| anyhow::anyhow!("ledger lock poisoned"))?
                .list_workbench_sessions()?;
            Ok(json!({ "ok": true, "batches": sessions }))
        }
        BatchCommand::Create { title } => {
            let now = Utc::now();
            let resolved_title = title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map_or_else(default_batch_title, ToString::to_string);
            let session = AgentSession::new(String::new(), 12);
            let thread_id = session.thread_id.clone();
            let record = WorkbenchSessionRecord {
                thread_id: thread_id.clone(),
                title: resolved_title.clone(),
                status: "active".to_string(),
                agent_session_json: serde_json::to_string(&session)?,
                timeline_json: "[]".to_string(),
                created_at: now,
                updated_at: now,
            };
            ledger
                .lock()
                .map_err(|_| anyhow::anyhow!("ledger lock poisoned"))?
                .upsert_workbench_session(&record)?;
            Ok(json!({
                "ok": true,
                "batch": {
                    "threadId": thread_id,
                    "title": resolved_title,
                    "status": "active",
                    "createdAt": now.to_rfc3339(),
                }
            }))
        }
    }
}

pub fn build_atomic_registry(env: &AtomicCliEnv<'_>) -> anyhow::Result<ToolRegistry> {
    let ledger = open_ledger(env.db_path)?;
    let (feishu_mail, appr_prov) =
        build_feishu_connectors(env.dotenv, env.feishu_token_path, env.cfg);
    let mut mail_sources = Vec::new();
    if let Some(src) = feishu_mail {
        mail_sources.push(src);
    }
    let mail_path = mail_accounts_path_from(env.feishu_token_path);
    mail_sources.extend(build_generic_mail_sources(&mail_path, env.cfg));

    let mut registry = ToolRegistry::new();
    register_builtin_tools(
        &mut registry,
        Arc::clone(&ledger),
        env.cfg,
        env.output_dir.to_path_buf(),
        None,
        appr_prov,
    );
    register_mail_sources(&mut registry, mail_sources);
    let ocr = Arc::new(RapidOcrEngine::new("data/models/ocr"));
    register_ocr_fallback_tools(&mut registry, env.cfg, ocr);
    register_config_tools(
        &mut registry,
        ledger,
        Arc::new(Mutex::new(env.cfg.clone())),
        env.config_path.to_path_buf(),
    );
    Ok(registry)
}

fn is_read_only_permission(permission: ToolPermission) -> bool {
    matches!(
        permission,
        ToolPermission::ReadOnly | ToolPermission::ExternalRead
    )
}

fn is_cli_callable(permission: ToolPermission, read_only: bool) -> bool {
    match permission {
        ToolPermission::ReadOnly | ToolPermission::ExternalRead => true,
        ToolPermission::LocalWrite => !read_only,
        ToolPermission::HitlCard | ToolPermission::ExternalWrite => false,
    }
}

pub fn list_tools_json(registry: &ToolRegistry, read_only: bool) -> Value {
    let tools: Vec<ToolListItem> = registry
        .specs()
        .into_iter()
        .filter(|s| s.permission != ToolPermission::HitlCard)
        .filter(|s| !read_only || is_read_only_permission(s.permission))
        .map(|s| ToolListItem {
            name: s.name,
            permission: s.permission,
            callable: is_cli_callable(s.permission, read_only),
            description: s.description,
        })
        .collect();
    json!({ "ok": true, "readOnly": read_only, "tools": tools })
}

pub fn tool_schema_json(registry: &ToolRegistry, name: &str) -> anyhow::Result<Value> {
    let spec = registry
        .specs()
        .into_iter()
        .find(|s| s.name == name && s.permission != ToolPermission::HitlCard)
        .ok_or_else(|| anyhow::anyhow!("tool '{name}' not found or not exposed in atomic CLI"))?;
    Ok(json!({
        "ok": true,
        "name": spec.name,
        "permission": spec.permission,
        "callable": is_cli_callable(spec.permission, false),
        "description": spec.description,
        "parametersSchema": spec.parameters_schema,
    }))
}

fn parse_tool_args(
    args: Option<&str>,
    args_file: Option<&Path>,
    use_stdin: bool,
) -> anyhow::Result<Value> {
    let raw = if let Some(inline) = args {
        inline.to_string()
    } else if let Some(path) = args_file {
        std::fs::read_to_string(path)
            .with_context(|| format!("failed to read args file {}", path.display()))?
    } else if use_stdin {
        let mut buf = String::new();
        std::io::stdin()
            .read_to_string(&mut buf)
            .context("failed to read JSON arguments from stdin")?;
        buf
    } else {
        return Ok(json!({}));
    };

    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(json!({}));
    }
    let parsed: Value = serde_json::from_str(trimmed).context("arguments must be valid JSON")?;
    if !parsed.is_object() {
        bail!("tool arguments must be a JSON object");
    }
    Ok(parsed)
}

pub async fn execute_tool_call(
    registry: &ToolRegistry,
    name: &str,
    batch: Option<&str>,
    arguments: Value,
    read_only: bool,
) -> anyhow::Result<Value> {
    let spec = registry
        .specs()
        .into_iter()
        .find(|s| s.name == name)
        .ok_or_else(|| anyhow::anyhow!("tool '{name}' not found"))?;

    match spec.permission {
        ToolPermission::HitlCard => {
            bail!("tool '{name}' is an interactive UI card tool and cannot be called from CLI");
        }
        ToolPermission::ExternalWrite => {
            bail!(
                "tool '{name}' requires human confirmation via the desktop AG-UI card; direct CLI execution is blocked"
            );
        }
        ToolPermission::LocalWrite if read_only => {
            bail!("tool '{name}' requires write access but --read-only is enabled");
        }
        ToolPermission::ReadOnly | ToolPermission::ExternalRead | ToolPermission::LocalWrite => {}
    }

    let base_ctx = ToolContext::new();
    let ctx = match batch.map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => base_ctx.with_batch_id(id),
        None => base_ctx,
    };
    let call = ToolCall {
        id: format!("cli_{}", Uuid::new_v4().simple()),
        name: name.to_string(),
        arguments,
    };
    match registry.dispatch(&call, &ctx).await? {
        ToolOutcome::Completed(result) => Ok(json!({
            "ok": true,
            "tool": name,
            "batchId": batch,
            "result": result,
        })),
        ToolOutcome::SuspendForCard(card) => Ok(json!({
            "ok": false,
            "tool": name,
            "batchId": batch,
            "error": "tool requested interactive UI card",
            "card": card,
        })),
    }
}

pub async fn run_tool_command(cmd: &ToolCommand, env: &AtomicCliEnv<'_>) -> anyhow::Result<()> {
    let registry = build_atomic_registry(env)?;
    let out = match cmd {
        ToolCommand::List { read_only } => list_tools_json(&registry, *read_only),
        ToolCommand::Schema { name } => tool_schema_json(&registry, name)?,
        ToolCommand::Call {
            name,
            batch,
            args,
            args_file,
            stdin,
            read_only,
        } => {
            let parsed_args = parse_tool_args(args.as_deref(), args_file.as_deref(), *stdin)?;
            execute_tool_call(&registry, name, batch.as_deref(), parsed_args, *read_only).await?
        }
    };
    println!("{}", serde_json::to_string_pretty(&out)?);
    Ok(())
}

#[cfg(test)]
#[path = "atomic_cli_tests.rs"]
mod tests;
