use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::{Ledger, LedgerEvent};
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::{
    Invoice, InvoiceCategory, InvoiceRole, InvoiceStatus, SubstituteAmountMode, SubstituteMeta,
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 确定性替票冲抵配对工具（严格隔离正常票与替票，默认按实付金额填报、按原消费事由写）
#[derive(Debug)]
pub struct SubstitutePairTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl SubstitutePairTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[derive(Debug, Deserialize)]
struct SubstitutePairArgs {
    #[serde(alias = "expenseId")]
    expense_id: String,
    #[serde(alias = "substituteIds")]
    substitute_ids: Vec<String>,
    #[serde(default, alias = "amountMode")]
    amount_mode: SubstituteAmountMode,
    #[serde(default, alias = "reimburseDescription")]
    reimburse_description: Option<String>,
    #[serde(default)]
    category: Option<InvoiceCategory>,
    #[serde(default, alias = "projectName")]
    project_name: Option<String>,
}

fn tool_err(msg: impl Into<String>) -> AgentError {
    AgentError::ToolExecution {
        tool: "substitute_pair".to_string(),
        message: msg.into(),
    }
}

/// 按所选口径确定性计算每张替票的报销金额（分），杜绝浮点误差
fn allocate_reimburse_cents(
    face_amounts: &[i64],
    actual_paid_cents: i64,
    mode: SubstituteAmountMode,
) -> Vec<i64> {
    if mode == SubstituteAmountMode::TicketFace {
        return face_amounts.to_vec();
    }
    let total_face: i64 = face_amounts.iter().copied().sum();
    let target = actual_paid_cents.min(total_face).max(0);
    let mut remaining = target;
    let mut out = Vec::with_capacity(face_amounts.len());
    for &face in face_amounts {
        let take = face.min(remaining).max(0);
        out.push(take);
        remaining -= take;
    }
    out
}

fn validate_pair_inputs(expense: &Invoice, subs: &[Invoice]) -> Result<(), AgentError> {
    if expense.role != InvoiceRole::UninvoicedExpense {
        return Err(tool_err(format!(
            "expense_id {} 的角色不是 uninvoiced_expense，不能作为待替票支出",
            expense.id
        )));
    }
    if subs.is_empty() {
        return Err(tool_err("至少需要指定 1 张替票"));
    }
    for sub in subs {
        if sub.role != InvoiceRole::Substitute {
            return Err(tool_err(format!(
                "发票「{}」({}) 是正常报销票（非替票），禁止拿正常报销票直接冲抵无票支出；请先由用户确认将其标记为替票。",
                sub.seller_name, sub.id
            )));
        }
        if matches!(
            sub.status,
            InvoiceStatus::SkippedDuplicate | InvoiceStatus::Submitted
        ) {
            return Err(tool_err(format!(
                "替票「{}」({}) 当前状态不可用于冲抵：{:?}",
                sub.seller_name, sub.id, sub.status
            )));
        }
    }
    Ok(())
}

fn load_expense_and_subs(
    guard: &Ledger,
    input: &SubstitutePairArgs,
) -> Result<(Invoice, Vec<Invoice>), AgentError> {
    let exp_uuid =
        Uuid::parse_str(&input.expense_id).map_err(|_| tool_err("invalid expense_id uuid"))?;
    let expense = guard
        .get_invoice(exp_uuid)
        .map_err(|e| tool_err(e.to_string()))?
        .ok_or_else(|| tool_err("expense not found"))?;
    let mut subs = Vec::with_capacity(input.substitute_ids.len());
    for raw_id in &input.substitute_ids {
        let sid = Uuid::parse_str(raw_id).map_err(|_| tool_err("invalid substitute uuid"))?;
        let inv = guard
            .get_invoice(sid)
            .map_err(|e| tool_err(e.to_string()))?
            .ok_or_else(|| tool_err(format!("substitute invoice not found: {raw_id}")))?;
        subs.push(inv);
    }
    validate_pair_inputs(&expense, &subs)?;
    Ok((expense, subs))
}

fn append_pair_event(
    guard: &Ledger,
    expense_id: Uuid,
    updated_ids: &[String],
    mode: SubstituteAmountMode,
    actual_paid_cents: i64,
    total_face_cents: i64,
    total_reimburse_cents: i64,
) {
    let _ = guard.append_event(&LedgerEvent {
        id: Uuid::new_v4(),
        entity_id: expense_id.to_string(),
        event_type: "substitute_paired".to_string(),
        payload_json: json!({
            "substitute_ids": updated_ids,
            "amount_mode": mode,
            "actual_paid_cents": actual_paid_cents,
            "total_face_cents": total_face_cents,
            "total_reimburse_cents": total_reimburse_cents,
        })
        .to_string(),
        created_at: Utc::now(),
    });
}

fn persist_paired_records(
    guard: &Ledger,
    expense: &mut Invoice,
    subs: Vec<Invoice>,
    input: &SubstitutePairArgs,
) -> Result<Value, AgentError> {
    let now = Utc::now();
    let faces: Vec<i64> = subs
        .iter()
        .map(|s| {
            s.substitute_meta
                .as_ref()
                .and_then(|m| m.ticket_face_cents)
                .unwrap_or(s.amount_cents)
        })
        .collect();
    let allocated = allocate_reimburse_cents(&faces, expense.amount_cents, input.amount_mode);
    let total_face_cents: i64 = faces.iter().copied().sum();
    let total_reimburse_cents: i64 = allocated.iter().copied().sum();
    let purpose = input
        .reimburse_description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&expense.description)
        .to_string();
    let target_cat = input.category.unwrap_or(expense.category);
    let target_proj = input
        .project_name
        .clone()
        .or_else(|| expense.project_name.clone());
    let proof = (!expense.file_path.is_empty()).then(|| expense.file_path.clone());

    let mut updated_ids = Vec::with_capacity(subs.len());
    for ((mut sub, &face_cents), &reimburse_cents) in subs.into_iter().zip(&faces).zip(&allocated) {
        sub.amount_cents = reimburse_cents;
        sub.description.clone_from(&purpose);
        sub.category = target_cat;
        sub.project_name.clone_from(&target_proj);
        sub.status = InvoiceStatus::Confirmed;
        sub.substitute_meta = Some(SubstituteMeta {
            target_expense_ids: vec![expense.id.to_string()],
            original_purpose: Some(purpose.clone()),
            actual_paid_cents: Some(expense.amount_cents),
            ticket_face_cents: Some(face_cents),
            amount_mode: input.amount_mode,
            payment_proof_path: proof.clone(),
        });
        guard
            .upsert_invoice(&sub, now)
            .map_err(|e| tool_err(e.to_string()))?;
        updated_ids.push(sub.id.to_string());
    }

    expense.status = InvoiceStatus::Confirmed;
    expense.substitute_meta = Some(SubstituteMeta {
        target_expense_ids: updated_ids.clone(),
        original_purpose: Some(purpose.clone()),
        actual_paid_cents: Some(expense.amount_cents),
        ticket_face_cents: Some(total_face_cents),
        amount_mode: input.amount_mode,
        payment_proof_path: proof,
    });
    guard
        .upsert_invoice(expense, now)
        .map_err(|e| tool_err(e.to_string()))?;
    append_pair_event(
        guard,
        expense.id,
        &updated_ids,
        input.amount_mode,
        expense.amount_cents,
        total_face_cents,
        total_reimburse_cents,
    );
    Ok(json!({
        "expense_id": expense.id.to_string(),
        "substitute_ids": updated_ids,
        "amount_mode": input.amount_mode,
        "actual_paid_yuan": format_yuan_cents(expense.amount_cents),
        "total_face_yuan": format_yuan_cents(total_face_cents),
        "total_reimburse_yuan": format_yuan_cents(total_reimburse_cents),
        "reimburse_description": purpose,
    }))
}

/// 确定性执行替票冲抵落库（供 Agent 工具与前端 `confirm_substitute_pair` 卡片共用）
pub fn execute_substitute_pair(ledger: &Ledger, args: Value) -> Result<Value, AgentError> {
    let input: SubstitutePairArgs =
        serde_json::from_value(args).map_err(|e| tool_err(format!("invalid args: {e}")))?;
    let (mut expense, subs) = load_expense_and_subs(ledger, &input)?;
    persist_paired_records(ledger, &mut expense, subs, &input)
}

#[async_trait]
impl AgentTool for SubstitutePairTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "substitute_pair".to_string(),
            description: "将 1 张或多张已标记为替票（role=substitute）的合规发票绑定冲抵 1 笔无票支出（role=uninvoiced_expense）。默认按原实付金额填报（可选按替票票面），事由自动按原消费事由填写，严禁混用正常报销票。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["expense_id", "substitute_ids"],
                "properties": {
                    "expense_id": { "type": "string", "description": "无票支出记录 UUID" },
                    "substitute_ids": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "用于冲抵的替票 UUID 列表（必须均为 role=substitute）"
                    },
                    "amount_mode": {
                        "type": "string",
                        "enum": ["actual_paid", "ticket_face"],
                        "description": "报销金额口径：actual_paid=按原实付金额填报（默认），ticket_face=按替票票面金额填报"
                    },
                    "reimburse_description": {
                        "type": "string",
                        "description": "可选：覆盖写入贴票单的报销事由（默认使用原无票支出的消费事由）"
                    },
                    "category": {
                        "type": "string",
                        "enum": ["daily", "travel", "entertainment", "needs_review"]
                    },
                    "project_name": { "type": "string" }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let guard = self
            .ledger
            .lock()
            .map_err(|_| tool_err("ledger lock poisoned"))?;
        let result = execute_substitute_pair(&guard, args)?;
        Ok(ToolOutcome::Completed(result))
    }
}
