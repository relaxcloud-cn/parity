use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use chrono::{DateTime, Utc};
use invoice_agent::agui::AgUiEvent;
use invoice_core::db::{DailyUsageBucket, Ledger, UsageRunRecord};
use serde::Serialize;

use crate::web::server::ServerState;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveRunSnapshot {
    pub active: bool,
    pub run_id: Option<String>,
    pub thread_id: Option<String>,
    pub model: String,
    pub prompt_preview: String,
    pub current_phase: String,
    pub tool_calls: Vec<String>,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub started_at: Option<DateTime<Utc>>,
    pub elapsed_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummaryDto {
    pub today_tokens: i64,
    pub last_30d_tokens: i64,
    pub total_runs: i64,
    pub avg_duration_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageOverviewPayload {
    pub live_run: LiveRunSnapshot,
    pub summary: UsageSummaryDto,
    pub daily_heatmap: Vec<DailyUsageBucket>,
    pub recent_runs: Vec<UsageRunRecord>,
}

pub fn begin_live_run(
    live: &Arc<Mutex<LiveRunSnapshot>>,
    thread_id: &str,
    model: &str,
    prompt: &str,
) -> DateTime<Utc> {
    let now = Utc::now();
    let preview: String = prompt.chars().take(60).collect();
    if let Ok(mut guard) = live.lock() {
        *guard = LiveRunSnapshot {
            active: true,
            run_id: None,
            thread_id: Some(thread_id.to_string()),
            model: model.to_string(),
            prompt_preview: preview,
            current_phase: "正在分析指令与上下文".to_string(),
            tool_calls: Vec::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            started_at: Some(now),
            elapsed_ms: 0,
        };
    }
    now
}

fn phase_for_tool(tool_name: &str) -> String {
    match tool_name {
        "mail_search" => "检索企业邮箱",
        "mail_read" => "读取邮件与附件",
        "dedup_check" => "核验历史重复报销",
        "ledger_query" => "查询本地台账",
        "ledger_upsert" => "登记票据台账",
        "inspect_file" => "解析票据明细",
        "fetch_url" => "获取电子发票文件",
        "render_print_packet" => "生成报销贴票单",
        "approval_submit" => "组装报销审批单",
        "memory_save" | "config_update" => "更新报销配置与规则",
        "load_skill" => "加载专业核验剧本",
        "run_skill_script" => "运行确定性核验脚本",
        "ocr_image" => "识别票据图片文字",
        "show_card" => "等待人工确认卡片",
        _ => "执行核验步骤",
    }
    .to_string()
}

pub fn update_live_run_from_event(live: &Arc<Mutex<LiveRunSnapshot>>, event: &AgUiEvent) {
    let Ok(mut guard) = live.lock() else {
        return;
    };
    if let Some(start) = guard.started_at {
        guard.elapsed_ms = (Utc::now() - start).num_milliseconds().max(0);
    }
    match event {
        AgUiEvent::RunStarted { run_id, .. } => {
            guard.run_id = Some(run_id.clone());
        }
        AgUiEvent::ToolCallStart { tool_name, .. } => {
            guard.current_phase = phase_for_tool(tool_name);
            guard.tool_calls.push(tool_name.clone());
        }
        AgUiEvent::TextMessageStart { .. } => {
            guard.current_phase = "正在生成核验结论".to_string();
        }
        AgUiEvent::TextMessageContent { delta, .. } => {
            let est = u64::try_from(delta.chars().count())
                .unwrap_or(0)
                .div_ceil(3);
            guard.completion_tokens = guard.completion_tokens.saturating_add(est);
            guard.total_tokens = guard.prompt_tokens.saturating_add(guard.completion_tokens);
        }
        AgUiEvent::UsageUpdate { step_usage, .. } => {
            guard.prompt_tokens = guard.prompt_tokens.saturating_add(step_usage.prompt_tokens);
            guard.completion_tokens = step_usage.completion_tokens;
            guard.total_tokens = guard.prompt_tokens.saturating_add(guard.completion_tokens);
        }
        _ => {}
    }
}

pub fn finish_live_run(
    live: &Arc<Mutex<LiveRunSnapshot>>,
    ledger: &Arc<Mutex<Ledger>>,
    status: &str,
    started_at: DateTime<Utc>,
) {
    let ended_at = Utc::now();
    let duration_ms = (ended_at - started_at).num_milliseconds().max(0);
    let rec = live.lock().ok().map(|mut guard| {
        guard.active = false;
        guard.elapsed_ms = duration_ms;
        guard.current_phase = if status == "completed" {
            "已完成".to_string()
        } else {
            "已暂停/结束".to_string()
        };
        UsageRunRecord {
            run_id: guard
                .run_id
                .clone()
                .unwrap_or_else(|| format!("run_{}", ended_at.timestamp_millis())),
            thread_id: guard.thread_id.clone().unwrap_or_default(),
            model: guard.model.clone(),
            status: status.to_string(),
            prompt_tokens: i64::try_from(guard.prompt_tokens).unwrap_or(i64::MAX),
            completion_tokens: i64::try_from(guard.completion_tokens).unwrap_or(i64::MAX),
            total_tokens: i64::try_from(guard.total_tokens).unwrap_or(i64::MAX),
            tool_calls_count: i64::try_from(guard.tool_calls.len()).unwrap_or(0),
            duration_ms,
            started_at,
            ended_at,
        }
    });
    if let Some(rec) = rec
        && let Ok(guard) = ledger.lock()
    {
        let _ = guard.upsert_usage_run(&rec);
    }
}

pub async fn get_usage_overview(State(state): State<ServerState>) -> Json<UsageOverviewPayload> {
    let mut live_run = state
        .live_run
        .lock()
        .map_or_else(|_| LiveRunSnapshot::default(), |g| g.clone());
    if live_run.active
        && let Some(start) = live_run.started_at
    {
        live_run.elapsed_ms = (Utc::now() - start).num_milliseconds().max(0);
    }

    let (daily_heatmap, recent_runs) = state.ledger.lock().map_or_else(
        |_| (Vec::new(), Vec::new()),
        |g| {
            (
                g.aggregate_daily_usage(370).unwrap_or_default(),
                g.list_recent_usage_runs(30).unwrap_or_default(),
            )
        },
    );

    let today = Utc::now().format("%Y-%m-%d").to_string();
    let today_tokens = daily_heatmap
        .iter()
        .find(|b| b.date == today)
        .map_or(0, |b| b.total_tokens);
    let last_30d_tokens: i64 = daily_heatmap.iter().map(|b| b.total_tokens).sum();
    let total_runs: i64 = daily_heatmap.iter().map(|b| b.runs).sum();
    let avg_duration_ms = if recent_runs.is_empty() {
        0
    } else {
        let sum: i64 = recent_runs.iter().map(|r| r.duration_ms).sum();
        sum / i64::try_from(recent_runs.len()).unwrap_or(1)
    };

    Json(UsageOverviewPayload {
        live_run,
        summary: UsageSummaryDto {
            today_tokens,
            last_30d_tokens,
            total_runs,
            avg_duration_ms,
        },
        daily_heatmap,
        recent_runs,
    })
}
