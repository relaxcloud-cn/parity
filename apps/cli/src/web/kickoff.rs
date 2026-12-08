use std::sync::{Arc, Mutex};

use chrono::{Datelike, Duration, NaiveDate, Utc};
use invoice_agent::agui::{AgUiCard, CardAction, CardType};
use invoice_agent::tools::config_tools::is_placeholder_config;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, InvoiceStatus, MemoryEntry};
use serde_json::{Value, json};

use crate::settings_store::DesktopStatus;

#[derive(Debug, Clone)]
struct DatePreset {
    id: &'static str,
    label: String,
    start_date: String,
    end_date: String,
    recommended: bool,
}

fn month_bounds(year: i32, month: u32) -> (NaiveDate, NaiveDate) {
    let start = NaiveDate::from_ymd_opt(year, month, 1).unwrap_or(NaiveDate::MIN);
    let (next_y, next_m) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_start = NaiveDate::from_ymd_opt(next_y, next_m, 1).unwrap_or(start);
    let end = next_start - Duration::days(1);
    (start, end)
}

fn prev_month_bounds(today: NaiveDate) -> (NaiveDate, NaiveDate) {
    let (y, m) = if today.month() == 1 {
        (today.year() - 1, 12)
    } else {
        (today.year(), today.month() - 1)
    };
    month_bounds(y, m)
}

fn detect_title_month(title: &str, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    // 识别 "11月" / "2026年11月" 等中文月份，但排除默认标题（当月则交给接续/本月逻辑）
    let chars: Vec<char> = title.chars().collect();
    for (idx, &ch) in chars.iter().enumerate() {
        if ch != '月' || idx == 0 {
            continue;
        }
        let start_idx = idx.saturating_sub(2);
        let digits: String = chars[start_idx..idx]
            .iter()
            .filter(|c| c.is_ascii_digit())
            .collect();
        if let Ok(m) = digits.parse::<u32>()
            && (1..=12).contains(&m)
        {
            if m == today.month() {
                return None;
            }
            let year = if m > today.month() {
                today.year() - 1
            } else {
                today.year()
            };
            return Some(month_bounds(year, m));
        }
    }
    None
}

fn detect_focus_category(title: &str) -> &'static str {
    if title.contains("差旅") || title.contains("出差") {
        "travel"
    } else if title.contains("招待") || title.contains("宴请") {
        "entertainment"
    } else if title.contains("打车") || title.contains("日常") || title.contains("通勤") {
        "daily"
    } else if title.contains("海外") || title.contains("国外") || title.contains("境外") {
        "foreign"
    } else {
        "all"
    }
}

fn extract_project_hints(memories: &[MemoryEntry]) -> Vec<String> {
    let mut hints = Vec::new();
    for mem in memories {
        for part in mem
            .content
            .split(['\n', '；', ';', '，', ','])
            .map(str::trim)
        {
            let candidate = part
                .split(['→', '=', ':', '：'])
                .next_back()
                .map(str::trim)
                .unwrap_or_default();
            if candidate.len() >= 4
                && candidate.len() <= 36
                && candidate.contains("项目")
                && !hints.iter().any(|h: &String| h == candidate)
            {
                hints.push(candidate.to_string());
            }
        }
    }
    hints.truncate(4);
    hints
}

fn inspect_reimbursed_progress(ledger: &Arc<Mutex<Ledger>>) -> (usize, Option<NaiveDate>) {
    let Ok(guard) = ledger.lock() else {
        return (0, None);
    };
    let mut count = 0usize;
    let mut latest: Option<NaiveDate> = None;

    if let Ok(submitted) = guard.list_invoices(Some(InvoiceStatus::Submitted)) {
        count = count.max(submitted.len());
        for inv in submitted {
            if let Some(d) = inv.effective_date() {
                latest = Some(latest.map_or(d, |cur| cur.max(d)));
            }
        }
    }
    if let Ok(approvals) = guard.list_historical_approvals() {
        let active: Vec<_> = approvals
            .into_iter()
            .filter(|a| {
                let s = a.status.to_ascii_uppercase();
                s == "APPROVED" || s == "PENDING"
            })
            .collect();
        count = count.max(active.len());
        if latest.is_none() {
            for appr in active {
                let d = appr.submitted_at.date_naive();
                latest = Some(latest.map_or(d, |cur| cur.max(d)));
            }
        }
    }
    (count, latest)
}

fn build_presets(
    today: NaiveDate,
    last_reimbursed: Option<NaiveDate>,
    title_range: Option<(NaiveDate, NaiveDate)>,
) -> Vec<DatePreset> {
    let mut presets = Vec::new();

    if let Some((t_start, t_end)) = title_range {
        presets.push(DatePreset {
            id: "title_month",
            label: format!("按批次月份（{}月）", t_start.month()),
            start_date: t_start.to_string(),
            end_date: t_end.to_string(),
            recommended: true,
        });
    }

    if let Some(last) = last_reimbursed {
        let next_day = last + Duration::days(1);
        if next_day <= today {
            presets.push(DatePreset {
                id: "since_last",
                label: format!(
                    "接续上次（{:02}-{:02} 至今）",
                    next_day.month(),
                    next_day.day()
                ),
                start_date: next_day.to_string(),
                end_date: today.to_string(),
                recommended: title_range.is_none(),
            });
        }
    }

    let this_month_start = NaiveDate::from_ymd_opt(today.year(), today.month(), 1).unwrap_or(today);
    presets.push(DatePreset {
        id: "this_month",
        label: format!("本月（{}月至今）", today.month()),
        start_date: this_month_start.to_string(),
        end_date: today.to_string(),
        recommended: presets.is_empty(),
    });

    let (prev_start, prev_end) = prev_month_bounds(today);
    presets.push(DatePreset {
        id: "last_month",
        label: format!("上月（{}月全月）", prev_start.month()),
        start_date: prev_start.to_string(),
        end_date: prev_end.to_string(),
        recommended: false,
    });

    let last_30 = today - Duration::days(30);
    presets.push(DatePreset {
        id: "last_30d",
        label: "近 30 天".to_string(),
        start_date: last_30.to_string(),
        end_date: today.to_string(),
        recommended: false,
    });

    presets
}

fn build_opening_message(
    title: &str,
    reimbursed_count: usize,
    last_reimbursed: Option<NaiveDate>,
    has_feishu_mail: bool,
    memory_count: usize,
    profile_incomplete: bool,
) -> String {
    let mut bullets = Vec::new();
    if reimbursed_count > 0 {
        if let Some(last) = last_reimbursed {
            bullets.push(format!(
                "已报销共享台账当前共 **{reimbursed_count} 笔**，最近一笔日期为 **{last}**，核验时将自动联动防重。"
            ));
        } else {
            bullets.push(format!(
                "已报销共享台账当前共 **{reimbursed_count} 笔**，核验时将自动联动防重。"
            ));
        }
    } else {
        bullets.push(
            "已报销共享台账暂无历史记录，可随时在「审批台账」中标记已报销票据沉淀防重底库。"
                .to_string(),
        );
    }

    if has_feishu_mail {
        bullets.push(
            "企业邮箱已连接（默认文件夹 `invoce`），也支持直接拖拽/粘贴本地 PDF、OFD 或图片收据。"
                .to_string(),
        );
    } else {
        bullets.push("当前未连接企业邮箱，可直接拖拽/粘贴本地发票与图片收据，或按需在「偏好设置」中连接飞书。".to_string());
    }

    if memory_count > 0 {
        bullets.push(format!(
            "将继续沿用已保存的 **{memory_count} 条**归类规则。"
        ));
    }
    if profile_incomplete {
        bullets.push("提示：开票抬头与税号尚未完善，国内增值税发票建议先在「偏好设置」补齐（海外收据可跳过）。".to_string());
    }

    format!(
        "已为你建好批次 **「{title}」**，我先核对了一下当前情况：\n- {}\n\n可以在下方卡片直接点选本次报销时间段和收票方式；也可以**跳过卡片**，直接在底部告诉我具体需求或拖入发票/截图。",
        bullets.join("\n- ")
    )
}

/// 为新建报销批次生成零延迟态势感知开场白与 AG-UI `batch_kickoff` 卡片
pub fn build_batch_kickoff(
    title: &str,
    ledger: &Arc<Mutex<Ledger>>,
    cfg: &AppConfig,
    status: &DesktopStatus,
    memories: &[MemoryEntry],
) -> (String, AgUiCard) {
    let today = Utc::now().date_naive();
    let (reimbursed_count, last_reimbursed) = inspect_reimbursed_progress(ledger);
    let title_range = detect_title_month(title, today);
    let focus_category = detect_focus_category(title);
    let project_hints = extract_project_hints(memories);
    let matched_project = project_hints
        .iter()
        .find(|p| title.contains(p.as_str()))
        .cloned()
        .unwrap_or_default();

    let presets = build_presets(today, last_reimbursed, title_range);
    let default_preset = presets
        .iter()
        .find(|p| p.recommended)
        .or_else(|| presets.first());
    let default_start = default_preset.map_or_else(|| today.to_string(), |p| p.start_date.clone());
    let default_end = default_preset.map_or_else(|| today.to_string(), |p| p.end_date.clone());
    let default_source = if status.has_mail_source {
        "mail"
    } else {
        "local"
    };

    let opening = build_opening_message(
        title,
        reimbursed_count,
        last_reimbursed,
        status.has_mail_source,
        memories.len(),
        is_placeholder_config(cfg),
    );

    let presets_json: Vec<Value> = presets
        .into_iter()
        .map(|p| {
            json!({
                "id": p.id,
                "label": p.label,
                "startDate": p.start_date,
                "endDate": p.end_date,
                "recommended": p.recommended,
            })
        })
        .collect();

    let card = AgUiCard {
        card_id: format!("card_kickoff_{}", Utc::now().timestamp_millis()),
        tool_call_id: "batch_kickoff_seed".to_string(),
        card_type: CardType::BatchKickoff,
        title: format!("配置「{title}」核验范围"),
        payload: json!({
            "batchTitle": title,
            "startDate": default_start,
            "endDate": default_end,
            "source": default_source,
            "hasMailSource": status.has_mail_source,
            "hasFeishuMail": status.has_mail_source,
            "mailFolder": "invoce",
            "includeInbox": false,
            "focusCategory": focus_category,
            "projectName": matched_project,
            "projectHints": project_hints,
            "reimbursedCount": reimbursed_count,
            "lastReimbursedDate": last_reimbursed.map(|d| d.to_string()),
            "presets": presets_json,
        }),
    };

    (opening, card)
}

/// 将 `batch_kickoff` 卡片提交转化为结构化分辨率标签与 Agent 首轮指令（跳过则返回 None）
pub fn build_kickoff_action_prompt(action: &CardAction) -> Option<(String, Option<String>)> {
    if action.action == "skip_kickoff" {
        return Some(("已跳过引导，自由对话".to_string(), None));
    }
    if action.action != "start_batch_kickoff" {
        return None;
    }

    let p = &action.payload;
    let start = p
        .get("startDate")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    let end = p
        .get("endDate")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    let source = p.get("source").and_then(Value::as_str).unwrap_or("mail");
    let folder = p
        .get("mailFolder")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("invoce");
    let include_inbox = p
        .get("includeInbox")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let focus = p
        .get("focusCategory")
        .and_then(Value::as_str)
        .unwrap_or("all");
    let project = p
        .get("projectName")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();

    let focus_label = match focus {
        "travel" => "出差差旅（高铁/机票/酒店/异地交通）",
        "daily" => "加班打车 / 市内公务交通",
        "entertainment" => "客户招待（商务餐费/招待）",
        "foreign" => "海外订阅 / 境外收据（自动折算汇率）",
        _ => "全部费用类型（按报销习惯自动分单）",
    };

    if source == "local" {
        let label = format!("{start} ~ {end} · 仅本地上传");
        return Some((label, None));
    }

    let label = format!("{start} ~ {end} · 收票邮箱（{folder}）");
    let inbox_note = if include_inbox {
        "，并顺带检索收件箱（INBOX）防漏归类"
    } else {
        ""
    };
    let project_note = if project.is_empty() {
        String::new()
    } else {
        format!("；本批次关联项目优先归为「{project}」")
    };

    let prompt = format!(
        "请按我刚选定的本批次范围开始核验：\n\
         - 业务消费时间段：{start} 至 {end}（检索邮件时请适当放宽截止日以防跨月补开票漏掉，再按实际消费日期核对）\n\
         - 收票来源：从已连接的收票邮箱 `{folder}` 文件夹同步{inbox_note}\n\
         - 费用侧重：{focus_label}{project_note}\n\
         请先核对已有台账与已报销防重底库，拉取并解析候选票据，给出清晰核验摘要；遇到疑似重复或归类存疑的票据请弹确认卡片。"
    );

    Some((label, Some(prompt)))
}
