use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use invoice_agent::agui::{AgUiEvent, CardAction, EventSink};
use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::build_system_prompt;
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::register_builtin_tools;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, CompanyConfig, UserProfile};
use tauri::State;
use tauri::ipc::Channel;

struct TauriChannelSink {
    channel: Channel<AgUiEvent>,
}

impl EventSink for TauriChannelSink {
    fn emit(&self, event: AgUiEvent) {
        let _ = self.channel.send(event);
    }
}

struct DesktopState {
    runtime: Option<AgentRuntime>,
    session: Mutex<AgentSession>,
}

fn build_desktop_state() -> DesktopState {
    let ledger = Ledger::open_in_memory().ok().map(|l| Arc::new(Mutex::new(l)));
    let cfg = AppConfig {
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
    };

    let runtime = std::env::var("OPENAI_API_KEY").ok().and_then(|api_key| {
        let ledger = ledger?;
        let api_base = std::env::var("OPENAI_API_BASE")
            .unwrap_or_else(|_| "https://api.openai.com/v1".to_string());
        let model = std::env::var("OPENAI_MODEL").unwrap_or_else(|_| "gpt-4o-mini".to_string());
        let llm = Arc::new(OpenAiCompatibleLlm::new(OpenAiConfig {
            api_base,
            api_key,
            model,
        }));
        let mut registry = ToolRegistry::new();
        register_builtin_tools(
            &mut registry,
            ledger,
            &cfg,
            PathBuf::from("output"),
            None,
            None,
        );
        Some(AgentRuntime::new(llm, registry))
    });

    DesktopState {
        runtime,
        session: Mutex::new(AgentSession::new(build_system_prompt(&[], &[]), 12)),
    }
}

#[tauri::command]
async fn start_turn(
    prompt: String,
    on_event: Channel<AgUiEvent>,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let sink = TauriChannelSink { channel: on_event };
    let Some(runtime) = &state.runtime else {
        sink.emit(AgUiEvent::TextMessageContent {
            message_id: "msg_no_key".to_string(),
            delta: "未检测到 OPENAI_API_KEY，请先配置模型 API Key 后重试。".to_string(),
        });
        return Ok(());
    };

    let mut session = state
        .session
        .lock()
        .map_err(|_| "session lock poisoned".to_string())?
        .clone();
    let res = runtime
        .start_turn(&mut session, prompt, &sink)
        .await
        .map_err(|e| e.to_string());
    if let Ok(mut guard) = state.session.lock() {
        *guard = session;
    }
    res.map(|_| ())
}

#[tauri::command]
async fn submit_card_action(
    action: CardAction,
    on_event: Channel<AgUiEvent>,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let sink = TauriChannelSink { channel: on_event };
    let Some(runtime) = &state.runtime else {
        return Err("agent runtime not initialized (missing OPENAI_API_KEY)".to_string());
    };

    let mut session = state
        .session
        .lock()
        .map_err(|_| "session lock poisoned".to_string())?
        .clone();
    let res = runtime
        .resume_with_card_action(&mut session, action, &sink)
        .await
        .map_err(|e| e.to_string());
    if let Ok(mut guard) = state.session.lock() {
        *guard = session;
    }
    res.map(|_| ())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tauri::Builder::default()
        .manage(build_desktop_state())
        .invoke_handler(tauri::generate_handler![start_turn, submit_card_action])
        .run(tauri::generate_context!());
}
