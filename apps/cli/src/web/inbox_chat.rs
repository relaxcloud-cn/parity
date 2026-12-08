use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::Arc;

use axum::Json;
use axum::extract::State;
use axum::response::sse::{Event, KeepAlive, Sse};
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::approval_history_tools::ApprovalHistoryQueryTool;
use invoice_agent::tools::file_tools::InspectFileTool;
use invoice_agent::tools::fx_tools::FxConvertTool;
use invoice_agent::tools::ingest_tools::{FetchUrlTool, LedgerUpsertTool};
use invoice_agent::tools::ledger_tools::{DedupCheckTool, LedgerQueryTool};
use invoice_agent::tools::search_tools::WebSearchTool;
use invoice_agent::tools::{register_mail_sources, register_ocr_fallback_tools};
use invoice_core::db::INBOX_BATCH_ID;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::feishu_cli::build_feishu_connectors;
use crate::mail_accounts_store::{build_generic_mail_sources, mail_accounts_path_from};
use crate::web::batch::snapshot_batch_invoices;
use crate::web::server::ServerState;
use crate::web::stream::{UploadedAttachment, build_prompt_with_attachments};

#[derive(Debug, Deserialize)]
pub struct InboxChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxChatRequest {
    pub messages: Vec<InboxChatMessage>,
    #[serde(default)]
    pub attachments: Vec<UploadedAttachment>,
}

struct InboxSseSink {
    tx: mpsc::UnboundedSender<AgUiEvent>,
    state: ServerState,
}

impl InboxSseSink {
    fn emit_snapshot(&self) {
        let invoices = snapshot_batch_invoices(&self.state.ledger, INBOX_BATCH_ID);
        let _ = self.tx.send(AgUiEvent::StateSnapshot {
            snapshot: json!({ "inboxInvoices": invoices }),
        });
    }
}

impl EventSink for InboxSseSink {
    fn emit(&self, event: AgUiEvent) {
        let _ = self.tx.send(event);
    }
}

fn build_inbox_agent_prompt(state: &ServerState) -> String {
    let cfg = state.current_cfg();
    let memories = state
        .ledger
        .lock()
        .map_or_else(|_| Vec::new(), |g| g.list_memories().unwrap_or_default());
    let mem_block = if memories.is_empty() {
        "（暂无已保存的报销习惯）".to_string()
    } else {
        memories
            .iter()
            .map(|m| format!("- {}: {}", m.key, m.content))
            .collect::<Vec<_>>()
            .join("\n")
    };
    format!(
        "你是「待报销票夹」的日常收票整理助手，只负责帮用户随手收票、解析原件、配对行程单与付款截图、防重核查和补充备注。\n\
当前公司抬头：{}（税号：{}）。\n\
<memory>\n{mem_block}\n</memory>\n\n\
核心规则：\n\
1. **自动收票、智能归类与防重**：用户上传 PDF/OFD/图片、粘贴发票链接或要求同步邮箱时，先用 `inspect_file` / `fetch_url` / 邮箱工具拉取并解析；存入票夹前，结合 `<memory>` 里的报销习惯，并对商户调用 `approval_history_query` 参考历史同类报销的分类（`daily`/`travel`/`entertainment`）、项目名与事由写法——能明确判断归类的（例如历史已有同商户记录、或明确属于常驻地日常工作餐）**直接填入准确 `category` 与规范事由并设为 `confirmed`，不要明明判断出「日常餐饮」却还留成 `needs_review`（待归类）**；只有真正无法判断（如大额餐饮不确定是否招待）才设为 `needs_review`。已成功取回真实 PDF/OFD 原件时，写入原件 `file_path` 即可，不要再把云端短链当成待补传链接。\n\
2. **二维码 / 云端开票链接闭环（强制）**：若上传的图片经扫码得到开票/下载链接，或用户粘贴了开票短链，先尝试 `fetch_url`；如果因域名未在白名单或需人工在网页点击下载而无法自动取回 PDF/OFD，**必须**立即调用 `ledger_upsert` 在票夹中写入一条待补传记录，并把完整的 `https://...` 链接写入 `source_url`（同时填好已识别的商户名、发票号、金额/日期，未识别金额填 `0`），然后用 1-2 句话提示用户直接点击页面上的「打开开票 / 下载窗口」按钮完成下载（桌面端将自动接管下载并归档）。严禁只回文字让用户自己复制短链去外部浏览器打开。\n\
3. **付款截图与行程单配对**：如果用户发来的是付款截图/扣款截图/消费水单，或滴滴配套行程单，先用 `ledger_query` 查看票夹里对应的主票据，再通过 `ledger_upsert(..., id, extra_attachments: [\"data/uploads/...\"])` 或 `taxi_meta.itinerary_pdf_path` 挂到原票据上，绝不新建重复票据，也绝不覆盖主原件 `file_path`。\n\
4. **核查与简洁汇报**：每次整理完，用 2-4 句简洁汇报：新存入/更新了哪几笔、金额合计、是否存在「已报销过（重复）」或「缺行程单/缺付款截图/待下载原件」的提醒。\n\
5. **专注收票整理**：不发起飞书审批、不生成贴票打印包；若用户说可以报销了，提醒他点击左侧「发起报销批次」或「导入当前批次」即可。\n\
6. **专业表达**：严禁暴露内部工具名、英文状态枚举、域名白名单技术细节或本地文件路径（如 `data/uploads/...`）。",
        cfg.company.buyer_name, cfg.company.buyer_tax_id
    )
}

fn build_inbox_tools(state: &ServerState) -> ToolRegistry {
    let cfg = state.current_cfg();
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(LedgerQueryTool::new(Arc::clone(&state.ledger))));
    registry.register(Arc::new(LedgerUpsertTool::new(
        Arc::clone(&state.ledger),
        cfg.clone(),
    )));
    registry.register(Arc::new(DedupCheckTool::new(Arc::clone(&state.ledger))));
    registry.register(Arc::new(ApprovalHistoryQueryTool::new(Arc::clone(
        &state.ledger,
    ))));
    registry.register(Arc::new(InspectFileTool::new(cfg.clone())));
    registry.register(Arc::new(FxConvertTool::new(Arc::clone(&state.ledger))));
    registry.register(Arc::new(WebSearchTool::new()));
    if !cfg.allowed_download_domains.is_empty() {
        registry.register(Arc::new(FetchUrlTool::new(
            cfg.allowed_download_domains.clone(),
            PathBuf::from("data/attachments"),
        )));
    }
    let dotenv = state.dotenv.read().map(|d| d.clone()).unwrap_or_default();
    let (feishu_mail, _) = build_feishu_connectors(&dotenv, &state.feishu_token_path, &cfg);
    let mut mail_sources = Vec::new();
    if let Some(src) = feishu_mail {
        mail_sources.push(src);
    }
    let mail_path = mail_accounts_path_from(&state.feishu_token_path);
    mail_sources.extend(build_generic_mail_sources(&mail_path, &cfg));
    register_mail_sources(&mut registry, mail_sources);
    if state.current_status().vision_support == "unsupported" {
        let ocr: Arc<dyn invoice_ingest::ocr::OcrEngine> = state.ocr_engine.clone();
        register_ocr_fallback_tools(&mut registry, &cfg, ocr);
    }
    registry
}

fn emit_no_llm_notice(tx: &mpsc::UnboundedSender<AgUiEvent>, sink: &InboxSseSink) {
    let msg_id = "inbox_no_llm".to_string();
    let _ = tx.send(AgUiEvent::TextMessageStart {
        message_id: msg_id.clone(),
        role: "assistant".to_string(),
    });
    let _ = tx.send(AgUiEvent::TextMessageContent {
        message_id: msg_id.clone(),
        delta: "当前尚未配置大模型引擎，请先前往左侧「偏好设置」接入模型，即可自动解析和整理票夹。"
            .to_string(),
    });
    let _ = tx.send(AgUiEvent::TextMessageEnd { message_id: msg_id });
    sink.emit_snapshot();
    let _ = tx.send(AgUiEvent::RunFinished {
        run_id: "inbox_no_llm".to_string(),
    });
}

async fn run_inbox_chat_turn(
    state: ServerState,
    tx: mpsc::UnboundedSender<AgUiEvent>,
    prior_messages: Vec<InboxChatMessage>,
    attachments: Vec<UploadedAttachment>,
    last_user: String,
) {
    let sink = InboxSseSink {
        tx: tx.clone(),
        state: state.clone(),
    };
    let Some(llm) = state
        .runtime
        .read()
        .ok()
        .and_then(|g| g.as_ref().map(|rt| rt.llm_client()))
    else {
        emit_no_llm_notice(&tx, &sink);
        return;
    };

    let runtime = AgentRuntime::new(llm, build_inbox_tools(&state));
    let mut session = AgentSession::new(build_inbox_agent_prompt(&state), 12);
    session.thread_id = INBOX_BATCH_ID.to_string();

    let prior_len = prior_messages.len().saturating_sub(1);
    let skip = prior_len.saturating_sub(12);
    for msg in &prior_messages[skip..prior_len] {
        let text = msg.content.trim();
        if text.is_empty() {
            continue;
        }
        if msg.role == "assistant" {
            session.messages.push(Message::assistant(text, Vec::new()));
        } else if msg.role == "user" {
            session.messages.push(Message::user(text));
        }
    }

    let vision_unsupported = state.current_status().vision_support == "unsupported";
    let (prompt, image_paths) = build_prompt_with_attachments(
        &last_user,
        &attachments,
        vision_unsupported,
        &state.ocr_engine,
    )
    .await;

    let started_at = Utc::now();
    let res = runtime
        .start_turn_with_images(&mut session, prompt, image_paths, &sink)
        .await;
    sink.emit_snapshot();

    if let Err(err) = res {
        let _ = tx.send(AgUiEvent::RunError {
            run_id: format!("inbox_{}", started_at.timestamp()),
            message: err.to_string(),
        });
    }
}

pub async fn post_inbox_chat(
    State(state): State<ServerState>,
    Json(req): Json<InboxChatRequest>,
) -> Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>> {
    let (tx, rx) = mpsc::unbounded_channel::<AgUiEvent>();
    let last_user = req
        .messages
        .last()
        .map(|m| m.content.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "请解析刚刚上传的票据或截图并整理入票夹".to_string());

    tokio::spawn(run_inbox_chat_turn(
        state,
        tx,
        req.messages,
        req.attachments,
        last_user,
    ));

    let stream = UnboundedReceiverStream::new(rx).map(|ev| {
        let data = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<_, Infallible>(Event::default().data(data))
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}
