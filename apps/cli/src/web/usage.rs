use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use chrono::{DateTime, Utc};
use invoice_agent::agui::AgUiEvent;
use invoice_agent::llm::TokenUsage;
use invoice_core::db::{DailyUsageBucket, Ledger, UsageRunRecord};
use serde::Serialize;

use crate::settings_store::DesktopStatus;
use crate::web::server::ServerState;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveRunSnapshot {
    pub active: bool,
    pub agent_id: String,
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
    pub error_runs: i64,
    pub avg_duration_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentNodeTelemetry {
    pub id: String,
    pub name: String,
    pub role: String,
    pub status: String,
    pub current_phase: String,
    pub runs: i64,
    pub errors: i64,
    pub total_tokens: i64,
    pub avg_duration_ms: i64,
    pub last_active_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceChannelTelemetry {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub status: String,
    pub status_label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRunItemDto {
    pub run_id: String,
    pub thread_id: String,
    pub agent_id: String,
    pub agent_name: String,
    pub model: String,
    pub status: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
    pub tool_calls_count: i64,
    pub duration_ms: i64,
    pub started_at: DateTime<Utc>,
    pub ended_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageOverviewPayload {
    pub live_run: LiveRunSnapshot,
    pub summary: UsageSummaryDto,
    pub agents: Vec<AgentNodeTelemetry>,
    pub channels: Vec<ServiceChannelTelemetry>,
    pub daily_heatmap: Vec<DailyUsageBucket>,
    pub recent_runs: Vec<UsageRunItemDto>,
}

fn classify_agent_from_thread(thread_id: &str) -> (&'static str, &'static str) {
    if thread_id.starts_with("habit_coach") {
        ("habit_coach", "报销政策顾问")
    } else if thread_id.starts_with("habit_distiller") {
        ("habit_distiller", "台账巡检员")
    } else {
        ("invoice_auditor", "票据审单员")
    }
}

pub fn begin_live_run(
    live: &Arc<Mutex<LiveRunSnapshot>>,
    thread_id: &str,
    model: &str,
    prompt: &str,
) -> DateTime<Utc> {
    let now = Utc::now();
    let preview: String = prompt.chars().take(60).collect();
    let (agent_id, _) = classify_agent_from_thread(thread_id);
    if let Ok(mut guard) = live.lock() {
        *guard = LiveRunSnapshot {
            active: true,
            agent_id: agent_id.to_string(),
            run_id: None,
            thread_id: Some(thread_id.to_string()),
            model: model.to_string(),
            prompt_preview: preview,
            current_phase: "正在分析业务指令".to_string(),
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
        "load_skill" => "加载专业核验规范",
        "run_skill_script" => "执行预审校验",
        "ocr_image" => "识别票面文字",
        "show_card" => "等待人工确认",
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
    let rec = live.lock().ok().and_then(|mut guard| {
        guard.active = false;
        guard.elapsed_ms = duration_ms;
        guard.current_phase = if status == "completed" {
            "已完成".to_string()
        } else {
            "已结束".to_string()
        };
        // 过滤无推理调用的本地卡片保存回执，避免污染运行明细
        if guard.prompt_tokens == 0 && guard.tool_calls.is_empty() && status == "completed" {
            return None;
        }
        Some(UsageRunRecord {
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
        })
    });
    if let Some(rec) = rec
        && let Ok(guard) = ledger.lock()
    {
        let _ = guard.upsert_usage_run(&rec);
    }
}

/// 记录规则顾问智能体、习惯沉淀智能体等协同智能体的运行开销
pub fn record_agent_run_usage(
    ledger: &Arc<Mutex<Ledger>>,
    thread_id: &str,
    model: &str,
    status: &str,
    usage: TokenUsage,
    steps: usize,
    started_at: DateTime<Utc>,
) {
    if usage.total_tokens == 0 && status == "completed" {
        return;
    }
    let ended_at = Utc::now();
    let rec = UsageRunRecord {
        run_id: format!("{thread_id}_{}", ended_at.timestamp_millis()),
        thread_id: thread_id.to_string(),
        model: model.to_string(),
        status: status.to_string(),
        prompt_tokens: i64::try_from(usage.prompt_tokens).unwrap_or(i64::MAX),
        completion_tokens: i64::try_from(usage.completion_tokens).unwrap_or(i64::MAX),
        total_tokens: i64::try_from(usage.total_tokens).unwrap_or(i64::MAX),
        tool_calls_count: i64::try_from(steps).unwrap_or(0),
        duration_ms: (ended_at - started_at).num_milliseconds().max(0),
        started_at,
        ended_at,
    };
    if let Ok(guard) = ledger.lock() {
        let _ = guard.upsert_usage_run(&rec);
    }
}

/// 便捷记录协同智能体的单轮会话开销
pub fn record_state_agent_run(
    state: &ServerState,
    thread_id: &str,
    ok: bool,
    session: &invoice_agent::runtime::AgentSession,
    started_at: DateTime<Utc>,
) {
    let status = if ok { "completed" } else { "error" };
    record_agent_run_usage(
        &state.ledger,
        thread_id,
        &state.current_model(),
        status,
        session.usage,
        session.step_count,
        started_at,
    );
}

fn build_agent_nodes(
    live_run: &LiveRunSnapshot,
    distiller_running: bool,
    runs: &[UsageRunItemDto],
) -> Vec<AgentNodeTelemetry> {
    let specs = [
        (
            "invoice_auditor",
            "票据审单员",
            "票据解析 · 重复核验 · 归类贴票",
        ),
        (
            "habit_coach",
            "报销政策顾问",
            "规则问询 · 习惯调整 · 口径确认",
        ),
        (
            "habit_distiller",
            "台账巡检员",
            "历史台账巡检 · 复用习惯提炼",
        ),
    ];

    specs
        .into_iter()
        .map(|(id, name, role)| {
            let mut count = 0i64;
            let mut errors = 0i64;
            let mut total_tokens = 0i64;
            let mut dur_sum = 0i64;
            let mut last_active: Option<DateTime<Utc>> = None;
            for r in runs.iter().filter(|r| r.agent_id == id) {
                count += 1;
                if r.status != "completed" {
                    errors += 1;
                }
                total_tokens += r.total_tokens;
                dur_sum += r.duration_ms;
                if last_active.is_none_or(|prev| r.ended_at > prev) {
                    last_active = Some(r.ended_at);
                }
            }
            let is_running = (live_run.active && live_run.agent_id == id)
                || (id == "habit_distiller" && distiller_running);
            let current_phase = if live_run.active && live_run.agent_id == id {
                live_run.current_phase.clone()
            } else if id == "habit_distiller" && distiller_running {
                "正在巡检历史报销台账".to_string()
            } else {
                "就绪待命".to_string()
            };
            AgentNodeTelemetry {
                id: id.to_string(),
                name: name.to_string(),
                role: role.to_string(),
                status: if is_running { "running" } else { "idle" }.to_string(),
                current_phase,
                runs: count,
                errors,
                total_tokens,
                avg_duration_ms: if count > 0 { dur_sum / count } else { 0 },
                last_active_at: last_active,
            }
        })
        .collect()
}

fn build_service_channels(
    status: &DesktopStatus,
    live_run: &LiveRunSnapshot,
) -> Vec<ServiceChannelTelemetry> {
    let llm_status = if !status.has_llm {
        ("unconfigured", "未配置")
    } else if live_run.active {
        ("active", "响应中")
    } else {
        ("ready", "已就绪")
    };
    let feishu_status = if status.has_feishu_mail && status.has_feishu_approval {
        ("ready", "邮箱与审批已连接")
    } else if status.has_feishu_mail {
        ("ready", "企业邮箱已连接")
    } else {
        ("standby", "按需授权")
    };
    let ocr_status = if status.vision_support == "unsupported" {
        ("ready", "离线识别已启用")
    } else {
        ("standby", "视觉引擎直读")
    };

    vec![
        ServiceChannelTelemetry {
            id: "llm_engine".to_string(),
            name: "智能核验引擎".to_string(),
            subtitle: if status.llm_model.is_empty() {
                "请在偏好设置中完成配置".to_string()
            } else {
                status.llm_model.clone()
            },
            status: llm_status.0.to_string(),
            status_label: llm_status.1.to_string(),
        },
        ServiceChannelTelemetry {
            id: "feishu_service".to_string(),
            name: "企业邮箱与审批服务".to_string(),
            subtitle: "按需同步收票与报销审批单".to_string(),
            status: feishu_status.0.to_string(),
            status_label: feishu_status.1.to_string(),
        },
        ServiceChannelTelemetry {
            id: "ocr_engine".to_string(),
            name: "票面文字识别引擎".to_string(),
            subtitle: "图片与扫描件离线解析保障".to_string(),
            status: ocr_status.0.to_string(),
            status_label: ocr_status.1.to_string(),
        },
    ]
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

    let (daily_heatmap, raw_runs) = state.ledger.lock().map_or_else(
        |_| (Vec::new(), Vec::new()),
        |g| {
            (
                g.aggregate_daily_usage(370).unwrap_or_default(),
                g.list_recent_usage_runs(60).unwrap_or_default(),
            )
        },
    );

    let recent_runs: Vec<UsageRunItemDto> = raw_runs
        .into_iter()
        .filter(|r| !(r.prompt_tokens == 0 && r.tool_calls_count == 0 && r.status == "completed"))
        .map(|r| {
            let (agent_id, agent_name) = classify_agent_from_thread(&r.thread_id);
            UsageRunItemDto {
                run_id: r.run_id,
                thread_id: r.thread_id,
                agent_id: agent_id.to_string(),
                agent_name: agent_name.to_string(),
                model: r.model,
                status: r.status,
                prompt_tokens: r.prompt_tokens,
                completion_tokens: r.completion_tokens,
                total_tokens: r.total_tokens,
                tool_calls_count: r.tool_calls_count,
                duration_ms: r.duration_ms,
                started_at: r.started_at,
                ended_at: r.ended_at,
            }
        })
        .collect();

    let today = Utc::now().format("%Y-%m-%d").to_string();
    let today_tokens = daily_heatmap
        .iter()
        .find(|b| b.date == today)
        .map_or(0, |b| b.total_tokens);
    let last_30d_tokens: i64 = daily_heatmap.iter().map(|b| b.total_tokens).sum();
    let total_runs = i64::try_from(recent_runs.len()).unwrap_or(0);
    let error_runs = i64::try_from(
        recent_runs
            .iter()
            .filter(|r| r.status != "completed")
            .count(),
    )
    .unwrap_or(0);
    let avg_duration_ms = if recent_runs.is_empty() {
        0
    } else {
        let sum: i64 = recent_runs.iter().map(|r| r.duration_ms).sum();
        sum / total_runs.max(1)
    };

    let distiller_running = state.habit_distiller.is_running();
    let agents = build_agent_nodes(&live_run, distiller_running, &recent_runs);
    let channels = build_service_channels(&state.current_status(), &live_run);

    Json(UsageOverviewPayload {
        live_run,
        summary: UsageSummaryDto {
            today_tokens,
            last_30d_tokens,
            total_runs,
            error_runs,
            avg_duration_ms,
        },
        agents,
        channels,
        daily_heatmap,
        recent_runs,
    })
}
