use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::{ApprovalProvider, HistoricalApproval, InvoiceStatus};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::agui::{AgUiCard, CardType};
use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};
use crate::tools::card_binding::bind_card_invoice_ids;
use crate::tools::card_normalize::normalize_card_payload;

#[derive(Debug, Default)]
pub struct ShowCardTool {
    ledger: Option<Arc<Mutex<Ledger>>>,
}

impl ShowCardTool {
    pub fn with_ledger(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self {
            ledger: Some(ledger),
        }
    }
}

#[async_trait]
impl AgentTool for ShowCardTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "show_card".to_string(),
            description: "发射 AG-UI 可点击交互卡片并挂起等待用户决策。\
                重要规则：\
                (A) 调用本工具前，先用 1 句正式、精炼的财务综述交代全局结论（例如“共核验 7 份票据：排除 4 份重复，余 3 份待确认归类，合计 ¥754.10”），严禁输出长篇表格、口语感叹或过渡废话；\
                (B) 有多张疑似重复票或待归类票时，必须用 items 数组合并到 1 张卡片中一次性给用户批量确认，禁止逐笔弹卡；\
                (C) 严禁自行编造或猜测 invoiceId / UUID！在 classify_confirm / duplicate_alert / approval_confirm 中可省略 invoiceId，只需传入准确的 invoiceNumber 或 amountYuan + vendor，工具会自动从本批次台账精确绑定真实票据 ID；\
                (D) 当未连接飞书邮箱或审批服务且用户明确要求同步/提单时，可发射 feishu_auth 卡片引导扫码授权。\
                card_type 取值及 payload 必填字段：\
                1) approval_confirm: { \"totalYuan\": \"221.90\", \"items\": [{ \"invoiceNumber\": \"可选\", \"title\": \"日期 · 商户 · 摘要\", \"amountYuan\": \"100.00\" }] }；\
                2) duplicate_alert: 批量 { \"items\": [{ \"invoiceNumber\": \"可选\", \"vendor\", \"amountYuan\", \"title\", \"candidateDate\", \"candidateSummary\", \"matchedApprovalId\", \"matchedTitle\", \"matchedReason\" }] }（单笔可平铺同字段）；\
                3) classify_confirm: 批量 { \"items\": [{ \"invoiceNumber\": \"可选\", \"suggestedCategory\": \"daily|travel|entertainment\", \"projectName\": \"可选，差旅必填\", \"date\", \"vendor\", \"amountYuan\", \"description\" }] }（单笔可平铺同字段）；\
                4) print_packet: { \"totalYuan\", \"dailyCount\", \"travelCount\", \"entertainmentCount\" }；\
                5) batch_kickoff: { \"startDate\", \"endDate\", \"source\": \"mail|local\", \"defaultFolder\", \"focusCategory\" }；\
                6) feishu_auth: { \"failedTool\", \"scopeLabel\", \"reason\", \"errorCode\", \"autoStartQr\": true }；\
                7) fx_confirm: { \"vendor\", \"serviceDate\", \"currency\", \"foreignAmount\", \"rate\", \"rateDate\", \"source\", \"cnyYuan\", \"cnyCents\" }；\
                8) substitute_match: { \"expenseId\", \"originalDate\", \"originalPurpose\", \"originalCategory\", \"projectName\", \"actualPaidYuan\", \"actualPaidCents\", \"candidates\": [{ \"id\", \"vendor\", \"date\", \"invoiceNumber\", \"faceYuan\", \"faceCents\" }] }"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["card_id", "card_type", "title", "payload"],
                "properties": {
                    "card_id": { "type": "string" },
                    "card_type": {
                        "type": "string",
                        "enum": ["profile_setup", "batch_kickoff", "feishu_auth", "fx_confirm", "approval_confirm", "duplicate_alert", "classify_confirm", "print_packet", "substitute_match"]
                    },
                    "title": { "type": "string" },
                    "payload": { "type": "object" }
                }
            }),
            permission: ToolPermission::HitlCard,
        }
    }

    async fn execute(
        &self,
        tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let card_type: CardType = serde_json::from_value(
            args.get("card_type").cloned().unwrap_or(Value::Null),
        )
        .map_err(|e| AgentError::ToolExecution {
            tool: "show_card".to_string(),
            message: format!("invalid card_type: {e}"),
        })?;
        let card_id = args
            .get("card_id")
            .and_then(Value::as_str)
            .unwrap_or("card_auto")
            .to_string();
        let title = args
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("请确认")
            .to_string();
        let raw_payload = args.get("payload").cloned().unwrap_or_else(|| json!({}));
        let mut payload = normalize_card_payload(card_type, raw_payload);
        if let Some(ref ledger) = self.ledger
            && let Ok(guard) = ledger.lock()
        {
            let batch_invs = match ctx.batch_id() {
                Some(bid) => guard.list_invoices_by_batch(bid, None).unwrap_or_default(),
                None => guard.list_invoices(None).unwrap_or_default(),
            };
            bind_card_invoice_ids(card_type, &mut payload, &batch_invs);
        }

        Ok(ToolOutcome::SuspendForCard(AgUiCard {
            card_id,
            tool_call_id: tool_call_id.to_string(),
            card_type,
            title,
            payload,
        }))
    }
}

pub struct ApprovalSubmitTool {
    ledger: Arc<Mutex<Ledger>>,
    provider: Arc<dyn ApprovalProvider>,
}

impl std::fmt::Debug for ApprovalSubmitTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalSubmitTool")
            .field("provider", &self.provider.name())
            .finish_non_exhaustive()
    }
}

impl ApprovalSubmitTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, provider: Arc<dyn ApprovalProvider>) -> Self {
        Self { ledger, provider }
    }
}

#[async_trait]
impl AgentTool for ApprovalSubmitTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_submit".to_string(),
            description: "向外部飞书审批系统批量提交已确认发票（自动上传发票附件，必须持一次性 approval_card_token）"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["approval_card_token"],
                "properties": {
                    "invoice_ids": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "待合并提交的发票 UUID 列表（推荐批量合单提交）"
                    },
                    "invoice_id": { "type": "string", "description": "单笔提交时的发票 UUID（兼容旧调用）" },
                    "form_json": { "type": "string", "description": "可选：按 approval_template_inspect 控件结构映射好的飞书 form JSON 字符串；留空则由后端自动映射并上传附件" },
                    "approval_card_token": { "type": "string" }
                }
            }),
            permission: ToolPermission::ExternalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let ids = extract_submit_invoice_ids(&args)?;
        let form_override = args.get("form_json").and_then(Value::as_str);

        let mut invoices = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            let mut list = Vec::with_capacity(ids.len());
            for id in &ids {
                let inv = guard
                    .get_invoice(*id)
                    .map_err(|e| AgentError::ToolExecution {
                        tool: "approval_submit".to_string(),
                        message: e.to_string(),
                    })?
                    .ok_or_else(|| AgentError::ToolExecution {
                        tool: "approval_submit".to_string(),
                        message: format!("invoice not found: {id}"),
                    })?;
                list.push(inv);
            }
            list
        };

        let instance_code = self
            .provider
            .submit_batch_approval(&invoices, form_override, false)
            .await
            .map_err(|e| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: e.to_string(),
            })?;

        let now = Utc::now();
        let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
        if let Ok(guard) = self.ledger.lock() {
            for inv in &mut invoices {
                inv.status = InvoiceStatus::Submitted;
                inv.approval_instance_id = Some(instance_code.clone());
                let _ = guard.upsert_invoice(inv, now);
            }
            let summary = invoices
                .iter()
                .map(|i| i.description.as_str())
                .collect::<Vec<_>>()
                .join("；");
            let first_inv_no = (invoices.len() == 1)
                .then(|| invoices[0].invoice_number.clone())
                .flatten();
            let first_fp = (invoices.len() == 1).then(|| invoices[0].business_fingerprint.clone());
            let _ = guard.upsert_historical_approval(&HistoricalApproval {
                instance_id: instance_code.clone(),
                provider: "feishu".to_string(),
                title: format!("飞书报销审批（共 {} 笔）", invoices.len()),
                status: "PENDING".to_string(),
                submitted_at: now,
                amount_cents: total_cents,
                invoice_number: first_inv_no,
                business_fingerprint: first_fp,
                summary,
            });
        }

        Ok(ToolOutcome::Completed(json!({
            "submitted_count": invoices.len(),
            "invoice_ids": ids.iter().map(Uuid::to_string).collect::<Vec<_>>(),
            "total_cents": total_cents,
            "instance_code": instance_code,
        })))
    }
}

fn extract_submit_invoice_ids(args: &Value) -> Result<Vec<Uuid>, AgentError> {
    let mut raw_ids: Vec<&str> = Vec::new();
    if let Some(arr) = args.get("invoice_ids").and_then(Value::as_array) {
        for v in arr {
            if let Some(s) = v.as_str() {
                raw_ids.push(s);
            }
        }
    }
    if raw_ids.is_empty()
        && let Some(single) = args.get("invoice_id").and_then(Value::as_str)
    {
        raw_ids.push(single);
    }
    if raw_ids.is_empty() {
        return Err(AgentError::ToolExecution {
            tool: "approval_submit".to_string(),
            message: "missing invoice_ids or invoice_id".to_string(),
        });
    }
    raw_ids
        .into_iter()
        .map(|s| {
            Uuid::parse_str(s).map_err(|e| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: format!("invalid uuid {s}: {e}"),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_approval_confirm_handles_snake_case_and_computes_exact_total() {
        let raw = json!({
            "items": [
                {
                    "invoice_id": "inv-1",
                    "service_date": "2026-12-01",
                    "seller_name": "示例出行",
                    "description": "打车费",
                    "amount_cents": 12190
                },
                {
                    "invoice_id": "inv-2",
                    "title": "铁路电子客票",
                    "amount_yuan": "100.00"
                }
            ]
        });

        let normalized = normalize_card_payload(CardType::ApprovalConfirm, raw);
        assert_eq!(normalized["totalYuan"], "221.90");
        let items = normalized["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0]["id"], "inv-1");
        assert_eq!(items[0]["title"], "2026-12-01 · 示例出行 · 打车费");
        assert_eq!(items[0]["amountYuan"], "121.90");
        assert_eq!(items[1]["id"], "inv-2");
        assert_eq!(items[1]["title"], "铁路电子客票");
        assert_eq!(items[1]["amountYuan"], "100.00");
    }
}
