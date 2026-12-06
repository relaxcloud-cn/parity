mod bootstrap;
mod download_window;
mod updater;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use invoice_agent::agui::{AgUiEvent, CardAction, EventSink};
use invoice_core::db::Ledger;
use invoice_core::model::{Invoice, InvoiceCategory, InvoiceStatus};
use serde::Serialize;
use serde_json::json;
use tauri::State;
use tauri::ipc::Channel;

use bootstrap::{DesktopBoot, DesktopStatus, build_desktop_boot};

struct TauriChannelSink {
    channel: Channel<AgUiEvent>,
}

impl EventSink for TauriChannelSink {
    fn emit(&self, event: AgUiEvent) {
        let _ = self.channel.send(event);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InvoiceRowDto {
    id: String,
    service_date: String,
    vendor: String,
    description: String,
    amount_yuan: String,
    category: InvoiceCategory,
    #[serde(skip_serializing_if = "Option::is_none")]
    project_name: Option<String>,
    status: InvoiceStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    invoice_number: Option<String>,
    has_itinerary: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_url: Option<String>,
    has_original_file: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkbenchInitPayload {
    invoices: Vec<InvoiceRowDto>,
    status: DesktopStatus,
}

fn format_cents_yuan(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    format!("{sign}{}.{:02}", abs / 100, abs % 100)
}

fn invoice_to_dto(inv: &Invoice) -> InvoiceRowDto {
    let service_date = inv
        .effective_date()
        .map_or_else(|| "-".to_string(), |d| d.to_string());
    let has_itinerary = inv
        .taxi_meta
        .as_ref()
        .and_then(|m| m.itinerary_pdf_path.as_ref())
        .is_some();

    InvoiceRowDto {
        id: inv.id.to_string(),
        service_date,
        vendor: inv.seller_name.clone(),
        description: inv.description.clone(),
        amount_yuan: format_cents_yuan(inv.amount_cents),
        category: inv.category,
        project_name: inv.project_name.clone(),
        status: inv.status,
        invoice_number: inv.invoice_number.clone(),
        has_itinerary,
        source_url: inv.cloud_download_url(),
        has_original_file: inv.has_original_file(),
    }
}

fn snapshot_invoices(ledger: Option<&Arc<Mutex<Ledger>>>) -> Vec<InvoiceRowDto> {
    let Some(ledger) = ledger else {
        return Vec::new();
    };
    ledger
        .lock()
        .ok()
        .and_then(|g| g.list_invoices(None).ok())
        .map(|list| list.iter().map(invoice_to_dto).collect())
        .unwrap_or_default()
}

fn emit_ledger_snapshot(ledger: Option<&Arc<Mutex<Ledger>>>, sink: &dyn EventSink) {
    let invoices = snapshot_invoices(ledger);
    sink.emit(AgUiEvent::StateSnapshot {
        snapshot: json!({ "invoices": invoices }),
    });
}

#[tauri::command]
fn get_workbench_state(state: State<'_, DesktopBoot>) -> Result<WorkbenchInitPayload, String> {
    Ok(WorkbenchInitPayload {
        invoices: snapshot_invoices(state.ledger.as_ref()),
        status: state.status.clone(),
    })
}

#[tauri::command]
async fn start_turn(
    prompt: String,
    on_event: Channel<AgUiEvent>,
    state: State<'_, DesktopBoot>,
) -> Result<(), String> {
    let sink = TauriChannelSink { channel: on_event };
    let Some(runtime) = &state.runtime else {
        sink.emit(AgUiEvent::TextMessageContent {
            message_id: "msg_no_key".to_string(),
            delta: "未检测到 OPENAI_API_KEY（可在根目录 .env 中配置），请配置后重启应用。"
                .to_string(),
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
    emit_ledger_snapshot(state.ledger.as_ref(), &sink);
    if let Err(err) = res {
        sink.emit(AgUiEvent::RunError {
            run_id: "run_error".to_string(),
            message: err.clone(),
        });
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
async fn submit_card_action(
    action: CardAction,
    on_event: Channel<AgUiEvent>,
    state: State<'_, DesktopBoot>,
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
    emit_ledger_snapshot(state.ledger.as_ref(), &sink);
    if let Err(err) = res {
        sink.emit(AgUiEvent::RunError {
            run_id: "run_error".to_string(),
            message: err.clone(),
        });
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
fn open_invoice_download_window(
    app: tauri::AppHandle,
    url: String,
    invoice_id: String,
) -> Result<(), String> {
    let download_dir = PathBuf::from("data/uploads");
    download_window::open_whitelisted_download_window(&app, &url, invoice_id, download_dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(build_desktop_boot())
        .invoke_handler(tauri::generate_handler![
            get_workbench_state,
            start_turn,
            submit_card_action,
            open_invoice_download_window,
            updater::check_app_update,
            updater::install_app_update
        ])
        .run(tauri::generate_context!());
}
